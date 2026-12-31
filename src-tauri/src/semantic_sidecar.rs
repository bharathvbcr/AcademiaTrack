use serde::Serialize;
use std::io::{Read, Write};
use std::net::{SocketAddr, TcpStream, ToSocketAddrs};
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::{Arc, Condvar, Mutex};
use std::time::{Duration, Instant};
use tauri::path::BaseDirectory;
use tauri::{AppHandle, Emitter, Manager, State};

pub const DEFAULT_PORT: u16 = 8765;
pub const SEMANTIC_SIDECAR_STATUS_EVENT: &str = "semantic-sidecar-status";

const STARTUP_TIMEOUT: Duration = Duration::from_secs(20);
const SUPERVISOR_STARTUP_POLL_INTERVAL: Duration = Duration::from_millis(200);
const SUPERVISOR_STEADY_POLL_INTERVAL: Duration = Duration::from_millis(2000);

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum SemanticSidecarPhase {
  Stopped,
  Starting,
  Running,
  External,
  Failed,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
pub struct SemanticSidecarStatus {
  pub phase: SemanticSidecarPhase,
  pub port: u16,
  pub spawned_by_app: bool,
  pub pid: Option<u32>,
  #[serde(skip_serializing_if = "Option::is_none")]
  pub error: Option<String>,
  pub health_enabled: bool,
  pub health_ready: bool,
  /// Token for the process we spawned, so the webview can call it. Absent for
  /// an external sidecar: we did not choose its secret and must not guess one.
  #[serde(skip_serializing_if = "Option::is_none")]
  pub auth_token: Option<String>,
}

impl SemanticSidecarStatus {
  fn stopped(port: u16, error: Option<String>) -> Self {
    Self {
      phase: if error.is_some() {
        SemanticSidecarPhase::Failed
      } else {
        SemanticSidecarPhase::Stopped
      },
      port,
      spawned_by_app: false,
      pid: None,
      error,
      health_enabled: false,
      health_ready: false,
      auth_token: None,
    }
  }
}


/// Bytes of entropy behind the sidecar's per-session token.
const AUTH_TOKEN_BYTES: usize = 32;

/// Generate a fresh auth token for one sidecar process.
///
/// The sidecar fronts a cache that can be both read and poisoned by anything
/// able to reach its port, so the app gives each spawn its own secret rather
/// than relying on the loopback bind alone. Hex keeps it header-safe: the
/// server compares tokens as bytes, but a value that survives latin-1 header
/// encoding unchanged avoids the question entirely.
fn generate_auth_token() -> Option<String> {
  let mut bytes = [0u8; AUTH_TOKEN_BYTES];
  getrandom::fill(&mut bytes).ok()?;
  let mut out = String::with_capacity(AUTH_TOKEN_BYTES * 2);
  for byte in bytes {
    use std::fmt::Write as _;
    let _ = write!(out, "{byte:02x}");
  }
  Some(out)
}

#[derive(Clone, Default)]
struct CancelSignal {
  inner: Arc<(Mutex<bool>, Condvar)>,
}

impl CancelSignal {
  fn new() -> Self {
    Self::default()
  }

  fn cancel(&self) {
    let (lock, cvar) = &*self.inner;
    if let Ok(mut cancelled) = lock.lock() {
      *cancelled = true;
      cvar.notify_all();
    }
  }

  fn is_cancelled(&self) -> bool {
    let (lock, _) = &*self.inner;
    lock.lock().map(|c| *c).unwrap_or(true)
  }

  /// Blocks until cancelled (returns true) or `timeout` elapses (returns false).
  fn wait_timeout(&self, timeout: Duration) -> bool {
    let (lock, cvar) = &*self.inner;
    let Ok(guard) = lock.lock() else {
      return true;
    };
    if *guard {
      return true;
    }
    match cvar.wait_timeout_while(guard, timeout, |cancelled| !*cancelled) {
      Ok((guard, _)) => *guard,
      Err(_) => true,
    }
  }
}

struct SupervisorHandle {
  id: u64,
  port: u16,
  cancel: CancelSignal,
  join_handle: Option<tauri::async_runtime::JoinHandle<()>>,
}

struct SemanticSidecarInner {
  child: Mutex<Option<Child>>,
  port: Mutex<u16>,
  last_error: Mutex<Option<String>>,
  bundled_root: Mutex<Option<PathBuf>>,
  /// Secret handed to the process we spawned. None when no sidecar of ours is
  /// running, including when we attached to an externally started one whose
  /// token we cannot know.
  auth_token: Mutex<Option<String>>,
  last_emitted: Mutex<Option<SemanticSidecarStatus>>,
  supervisor: Mutex<Option<SupervisorHandle>>,
  next_supervisor_id: Mutex<u64>,
}

#[derive(Clone)]
pub struct SemanticSidecarState {
  inner: Arc<SemanticSidecarInner>,
}

impl SemanticSidecarState {
  pub fn new(bundled_root: Option<PathBuf>) -> Self {
    Self {
      inner: Arc::new(SemanticSidecarInner {
        child: Mutex::new(None),
        port: Mutex::new(DEFAULT_PORT),
        last_error: Mutex::new(None),
        bundled_root: Mutex::new(bundled_root),
        auth_token: Mutex::new(None),
        last_emitted: Mutex::new(None),
        supervisor: Mutex::new(None),
        next_supervisor_id: Mutex::new(1),
      }),
    }
  }
}

fn set_last_error(state: &SemanticSidecarState, error: Option<String>) {
  if let Ok(mut slot) = state.inner.last_error.lock() {
    *slot = error;
  }
}

fn read_last_error(state: &SemanticSidecarState) -> Option<String> {
  state.inner.last_error.lock().ok().and_then(|e| e.clone())
}

fn child_exited(child: &mut Child) -> bool {
  matches!(child.try_wait(), Ok(Some(_)))
}

/// Reaps an exited child process and clears its auth token.
/// Returns `true` if a previously running child was found to have exited.
fn reap_child(state: &SemanticSidecarState) -> bool {
  let exited = {
    let Ok(mut guard) = state.inner.child.lock() else {
      return false;
    };
    if let Some(child) = guard.as_mut() {
      if child_exited(child) {
        *guard = None;
        true
      } else {
        false
      }
    } else {
      false
    }
  };

  if exited {
    if let Ok(mut token) = state.inner.auth_token.lock() {
      *token = None;
    }
  }
  exited
}

fn stop_child(state: &SemanticSidecarState) {
  // Drop the token with the process it belonged to. Holding it after the child
  // is gone would let the next status call hand the webview a secret no
  // running server accepts, and would keep a dead secret in memory.
  if let Ok(mut token) = state.inner.auth_token.lock() {
    *token = None;
  }
  // Extract the child and release the mutex before calling kill()/wait() so
  // concurrent status checks never block on process teardown.
  let child = {
    let Ok(mut guard) = state.inner.child.lock() else {
      return;
    };
    guard.take()
  };
  if let Some(mut child) = child {
    let _ = child.kill();
    let _ = child.wait();
  }
}

fn cancel_supervisor(state: &SemanticSidecarState) {
  let handle = {
    let Ok(mut guard) = state.inner.supervisor.lock() else {
      return;
    };
    guard.take()
  };
  if let Some(handle) = handle {
    handle.cancel.cancel();
    if let Some(join_handle) = handle.join_handle {
      join_handle.abort();
    }
  }
}

fn clear_supervisor_if_matches(state: &SemanticSidecarState, id: u64) {
  if let Ok(mut guard) = state.inner.supervisor.lock() {
    if guard.as_ref().is_some_and(|handle| handle.id == id) {
      *guard = None;
    }
  }
}

fn record_status_if_changed(
  state: &SemanticSidecarState,
  status: &SemanticSidecarStatus,
) -> bool {
  let Ok(mut last) = state.inner.last_emitted.lock() else {
    return true;
  };
  if last.as_ref() == Some(status) {
    return false;
  }
  *last = Some(status.clone());
  true
}

fn emit_status_if_changed(
  app: &AppHandle,
  state: &SemanticSidecarState,
  status: &SemanticSidecarStatus,
) {
  if record_status_if_changed(state, status) {
    let _ = app.emit(SEMANTIC_SIDECAR_STATUS_EVENT, status);
  }
}

pub fn shutdown(state: &SemanticSidecarState) {
  cancel_supervisor(state);
  stop_child(state);
}

fn find_python_executable() -> Option<String> {
  for candidate in ["python3", "python"] {
    let ok = Command::new(candidate)
      .arg("--version")
      .stdout(Stdio::null())
      .stderr(Stdio::null())
      .status()
      .map(|status| status.success())
      .unwrap_or(false);
    if ok {
      return Some(candidate.to_string());
    }
  }
  None
}

/// Resolve bundled `semantic_layer` from Tauri resources (production builds).
pub fn resolve_bundled_semantic_root(app: &AppHandle) -> Option<PathBuf> {
  let layer_dir = app
    .path()
    .resolve("semantic_layer", BaseDirectory::Resource)
    .ok()?;
  if layer_dir.join("__init__.py").is_file() {
    return layer_dir.parent().map(|parent| parent.to_path_buf());
  }
  None
}

fn read_bundled_root(state: &SemanticSidecarState) -> Option<PathBuf> {
  state
    .inner
    .bundled_root
    .lock()
    .ok()
    .and_then(|slot| slot.clone())
}

/// Walk upward from candidate directories until we find `semantic_layer/__init__.py`.
pub fn find_semantic_layer_root(bundled_root: Option<&Path>) -> Option<PathBuf> {
  if let Some(root) = bundled_root {
    if root.join("semantic_layer").join("__init__.py").is_file() {
      return Some(root.to_path_buf());
    }
  }
  let mut starts: Vec<PathBuf> = Vec::new();
  if let Ok(cwd) = std::env::current_dir() {
    starts.push(cwd);
  }
  if let Ok(exe) = std::env::current_exe() {
    if let Some(parent) = exe.parent() {
      starts.push(parent.to_path_buf());
    }
  }

  for start in starts {
    let mut dir = start;
    for _ in 0..10 {
      if dir.join("semantic_layer").join("__init__.py").is_file() {
        return Some(dir);
      }
      if !dir.pop() {
        break;
      }
    }
  }
  None
}

fn python_can_run_module(python: &str, root: &Path) -> bool {
  Command::new(python)
    .args(["-c", "import semantic_layer.server"])
    .current_dir(root)
    .stdout(Stdio::null())
    .stderr(Stdio::null())
    .status()
    .map(|status| status.success())
    .unwrap_or(false)
}

fn connect_with_timeout(addr: SocketAddr, timeout: Duration) -> Result<TcpStream, String> {
  let start = Instant::now();
  let attempt_timeout = Duration::from_millis(200).min(timeout);
  loop {
    match TcpStream::connect_timeout(&addr, attempt_timeout) {
      Ok(stream) => return Ok(stream),
      Err(_) if start.elapsed() < timeout => {
        std::thread::sleep(Duration::from_millis(50).min(timeout));
      }
      Err(error) => return Err(error.to_string()),
    }
  }
}

#[derive(Debug, Default)]
struct HealthProbe {
  reachable: bool,
  enabled: bool,
  ready: bool,
}

fn probe_health(host: &str, port: u16, timeout: Duration) -> HealthProbe {
  let addr = format!("{host}:{port}");
  let socket_addr = match addr.to_socket_addrs() {
    Ok(mut addrs) => match addrs.next() {
      Some(addr) => addr,
      None => return HealthProbe::default(),
    },
    Err(_) => return HealthProbe::default(),
  };

  let mut stream = match connect_with_timeout(socket_addr, timeout) {
    Ok(stream) => stream,
    Err(_) => return HealthProbe::default(),
  };

  let _ = stream.set_read_timeout(Some(timeout));
  let _ = stream.set_write_timeout(Some(timeout));

  let request = format!(
    "GET /health HTTP/1.1\r\nHost: {host}\r\nConnection: close\r\n\r\n"
  );
  if stream.write_all(request.as_bytes()).is_err() {
    return HealthProbe {
      reachable: true,
      ..Default::default()
    };
  }

  let mut response = String::new();
  if stream.read_to_string(&mut response).is_err() {
    return HealthProbe {
      reachable: true,
      ..Default::default()
    };
  }

  let body = response
    .split("\r\n\r\n")
    .nth(1)
    .or_else(|| response.split("\n\n").nth(1))
    .unwrap_or("")
    .trim();

  let parsed: serde_json::Value = match serde_json::from_str(body) {
    Ok(value) => value,
    Err(_) => {
      return HealthProbe {
        reachable: true,
        ..Default::default()
      };
    }
  };

  HealthProbe {
    reachable: true,
    enabled: parsed.get("enabled").and_then(|v| v.as_bool()).unwrap_or(false),
    ready: parsed.get("ready").and_then(|v| v.as_bool()).unwrap_or(false),
  }
}

fn resolve_port(requested: Option<u16>, state: &SemanticSidecarState) -> u16 {
  requested.unwrap_or_else(|| {
    state
      .inner
      .port
      .lock()
      .map(|p| *p)
      .unwrap_or(DEFAULT_PORT)
  })
}

fn build_status_with_probe(
  state: &SemanticSidecarState,
  port: u16,
) -> (SemanticSidecarStatus, HealthProbe) {
  let _ = reap_child(state);

  let health = probe_health("127.0.0.1", port, Duration::from_millis(400));
  let mut spawned_by_app = false;
  let mut pid = None;
  let mut phase = SemanticSidecarPhase::Stopped;

  if let Ok(guard) = state.inner.child.lock() {
    if let Some(child) = guard.as_ref() {
      spawned_by_app = true;
      pid = Some(child.id());
      phase = SemanticSidecarPhase::Running;
    }
  }

  if health.reachable && health.enabled {
    if spawned_by_app {
      phase = if health.ready {
        SemanticSidecarPhase::Running
      } else {
        SemanticSidecarPhase::Starting
      };
    } else {
      phase = SemanticSidecarPhase::External;
    }
  } else if spawned_by_app {
    phase = SemanticSidecarPhase::Starting;
  } else if read_last_error(state).is_some() {
    phase = SemanticSidecarPhase::Failed;
  }

  // Only our own process gets a token back. An external sidecar chose its own
  // secret (or none) and handing over ours would just produce 401s.
  let auth_token = if spawned_by_app {
    state
      .inner
      .auth_token
      .lock()
      .ok()
      .and_then(|guard| guard.clone())
  } else {
    None
  };

  let status = SemanticSidecarStatus {
    phase,
    port,
    spawned_by_app,
    pid,
    error: read_last_error(state),
    health_enabled: health.enabled,
    health_ready: health.ready,
    auth_token,
  };
  (status, health)
}

fn build_status(state: &SemanticSidecarState, port: u16) -> SemanticSidecarStatus {
  build_status_with_probe(state, port).0
}

fn evaluate_supervisor_tick(
  state: &SemanticSidecarState,
  port: u16,
  startup_deadline: &mut Option<Instant>,
) -> SemanticSidecarStatus {
  let exited = reap_child(state);
  if exited {
    if read_last_error(state).is_none() {
      let message = if startup_deadline.is_some() {
        "Semantic sidecar exited during startup."
      } else {
        "Semantic sidecar exited unexpectedly."
      };
      set_last_error(state, Some(message.into()));
    }
    *startup_deadline = None;
  }

  let (status, probe) = build_status_with_probe(state, port);
  if status.spawned_by_app {
    if probe.reachable && !probe.enabled {
      stop_child(state);
      let message = "Semantic sidecar started but reported disabled.".to_string();
      set_last_error(state, Some(message.clone()));
      *startup_deadline = None;
      return SemanticSidecarStatus::stopped(port, Some(message));
    }

    if status.health_enabled && status.health_ready {
      *startup_deadline = None;
    } else if let Some(deadline) = *startup_deadline {
      if Instant::now() >= deadline && !probe.reachable {
        stop_child(state);
        let message = format!(
          "Semantic sidecar did not start on port {port} (port may be in use)."
        );
        set_last_error(state, Some(message.clone()));
        *startup_deadline = None;
        return SemanticSidecarStatus::stopped(port, Some(message));
      }
    }
  } else {
    *startup_deadline = None;
  }

  status
}

fn spawn_sidecar(
  state: &SemanticSidecarState,
  port: u16,
) -> Result<(SemanticSidecarStatus, bool), SemanticSidecarStatus> {
  set_last_error(state, None);
  let _ = reap_child(state);

  {
    let guard = state.inner.child.lock().map_err(|_| {
      SemanticSidecarStatus::stopped(port, Some("Sidecar state lock poisoned".into()))
    })?;
    if guard.is_some() {
      drop(guard);
      return Ok((build_status(state, port), false));
    }
  }

  let health = probe_health("127.0.0.1", port, Duration::from_millis(400));
  if health.reachable && health.enabled {
    return Ok((build_status(state, port), false));
  }

  let python = find_python_executable().ok_or_else(|| {
    let status = SemanticSidecarStatus::stopped(
      port,
      Some("Python not found. Install Python 3 and semantic layer dependencies.".into()),
    );
    set_last_error(state, status.error.clone());
    status
  })?;

  let root = find_semantic_layer_root(read_bundled_root(state).as_deref()).ok_or_else(|| {
    let status = SemanticSidecarStatus::stopped(
      port,
      Some(
        "semantic_layer package not found (dev checkout or bundled resources missing)."
          .into(),
      ),
    );
    set_last_error(state, status.error.clone());
    status
  })?;

  if !python_can_run_module(&python, &root) {
    let status = SemanticSidecarStatus::stopped(
      port,
      Some(
        "Python semantic layer dependencies missing. Run: pip install -r requirements-semantic.txt"
          .into(),
      ),
    );
    set_last_error(state, status.error.clone());
    return Err(status);
  }

  // A fresh secret per spawn. If the platform cannot give us entropy we start
  // without one rather than with a guessable token: the socket is still bound
  // to loopback, so this degrades to the previous posture instead of forging a
  // false sense of authentication.
  let auth_token = generate_auth_token();
  if auth_token.is_none() {
    log::warn!("No OS entropy for a sidecar auth token; starting unauthenticated on loopback");
  }

  let mut command = Command::new(&python);
  command
    .arg("-m")
    .arg("semantic_layer.server")
    .current_dir(&root)
    .env("SEMANTIC_ENABLED", "1")
    .env("SEMANTIC_SERVER_HOST", "127.0.0.1")
    .env("SEMANTIC_SERVER_PORT", port.to_string())
    .env("PYTHONPATH", &root)
    .stdout(Stdio::null())
    .stderr(Stdio::null());
  match auth_token.as_deref() {
    Some(token) => {
      command.env("SEMANTIC_AUTH_TOKEN", token);
    }
    // Clear any inherited value so the child cannot silently adopt a token the
    // webview does not know and answer 401 to every request.
    None => {
      command.env_remove("SEMANTIC_AUTH_TOKEN");
    }
  }

  let mut child = command.spawn().map_err(|error| {
    let message = format!("Failed to start semantic sidecar: {error}");
    let status = SemanticSidecarStatus::stopped(port, Some(message.clone()));
    set_last_error(state, Some(message));
    status
  })?;
  let pid = child.id();

  let duplicate_child = {
    let mut guard = state.inner.child.lock().map_err(|_| {
      let _ = child.kill();
      let _ = child.wait();
      SemanticSidecarStatus::stopped(port, Some("Sidecar state lock poisoned".into()))
    })?;
    if guard.is_some() {
      Some(child)
    } else {
      *guard = Some(child);
      None
    }
  };

  if let Some(mut extra) = duplicate_child {
    let _ = extra.kill();
    let _ = extra.wait();
    return Ok((build_status(state, port), false));
  }

  if let Ok(mut guard) = state.inner.auth_token.lock() {
    *guard = auth_token.clone();
  }
  if let Ok(mut stored_port) = state.inner.port.lock() {
    *stored_port = port;
  }

  // Return immediately in `Starting` phase; the background supervisor probes
  // /health off the main thread and pushes the `Running` transition.
  Ok((
    SemanticSidecarStatus {
      phase: SemanticSidecarPhase::Starting,
      port,
      spawned_by_app: true,
      pid: Some(pid),
      error: None,
      health_enabled: false,
      health_ready: false,
      auth_token,
    },
    true,
  ))
}

fn ensure_supervisor_running(
  app: &AppHandle,
  state: &SemanticSidecarState,
  port: u16,
  startup_deadline: Option<Instant>,
) {
  let old_handle = {
    let Ok(mut guard) = state.inner.supervisor.lock() else {
      return;
    };
    if let Some(existing) = guard.as_ref() {
      if !existing.cancel.is_cancelled() && existing.port == port {
        return;
      }
    }
    guard.take()
  };

  if let Some(old) = old_handle {
    old.cancel.cancel();
    if let Some(join_handle) = old.join_handle {
      join_handle.abort();
    }
  }

  let supervisor_id = {
    let Ok(mut next_id) = state.inner.next_supervisor_id.lock() else {
      return;
    };
    let id = *next_id;
    *next_id = next_id.wrapping_add(1);
    id
  };

  let cancel = CancelSignal::new();
  let cancel_loop = cancel.clone();
  let state_loop = state.clone();
  let app_loop = app.clone();

  let join_handle = tauri::async_runtime::spawn(async move {
    let mut deadline = startup_deadline;
    let mut poll_delay = if deadline.is_some() {
      SUPERVISOR_STARTUP_POLL_INTERVAL
    } else {
      SUPERVISOR_STEADY_POLL_INTERVAL
    };

    loop {
      let cancel_wait = cancel_loop.clone();
      let cancelled = tauri::async_runtime::spawn_blocking(move || {
        cancel_wait.wait_timeout(poll_delay)
      })
      .await
      .unwrap_or(true);

      if cancelled || cancel_loop.is_cancelled() {
        break;
      }

      let state_tick = state_loop.clone();
      let tick_result = tauri::async_runtime::spawn_blocking(move || {
        let mut next_deadline = deadline;
        let status = evaluate_supervisor_tick(&state_tick, port, &mut next_deadline);
        (status, next_deadline)
      })
      .await;

      let Ok((status, next_deadline)) = tick_result else {
        break;
      };
      deadline = next_deadline;

      if cancel_loop.is_cancelled() {
        break;
      }

      emit_status_if_changed(&app_loop, &state_loop, &status);

      if matches!(
        status.phase,
        SemanticSidecarPhase::Stopped | SemanticSidecarPhase::Failed
      ) {
        clear_supervisor_if_matches(&state_loop, supervisor_id);
        break;
      }

      poll_delay = match status.phase {
        SemanticSidecarPhase::Starting => SUPERVISOR_STARTUP_POLL_INTERVAL,
        SemanticSidecarPhase::Running | SemanticSidecarPhase::External => {
          SUPERVISOR_STEADY_POLL_INTERVAL
        }
        SemanticSidecarPhase::Stopped | SemanticSidecarPhase::Failed => break,
      };
    }
  });

  if let Ok(mut guard) = state.inner.supervisor.lock() {
    *guard = Some(SupervisorHandle {
      id: supervisor_id,
      port,
      cancel,
      join_handle: Some(join_handle),
    });
  }
}

#[tauri::command]
pub async fn start_semantic_sidecar(
  app: AppHandle,
  state: State<'_, SemanticSidecarState>,
  port: Option<u16>,
) -> Result<SemanticSidecarStatus, String> {
  let state_owned = state.inner().clone();
  let port = resolve_port(port, &state_owned);
  let state_for_spawn = state_owned.clone();

  let outcome = tauri::async_runtime::spawn_blocking(move || spawn_sidecar(&state_for_spawn, port))
    .await
    .unwrap_or_else(|_| {
      Err(SemanticSidecarStatus::stopped(
        port,
        Some("Semantic sidecar start task failed.".into()),
      ))
    });

  let status = match outcome {
    Ok((status, newly_spawned)) => {
      emit_status_if_changed(&app, &state_owned, &status);
      if matches!(
        status.phase,
        SemanticSidecarPhase::Starting
          | SemanticSidecarPhase::Running
          | SemanticSidecarPhase::External
      ) {
        let deadline = if newly_spawned {
          Some(Instant::now() + STARTUP_TIMEOUT)
        } else {
          None
        };
        ensure_supervisor_running(&app, &state_owned, status.port, deadline);
      }
      status
    }
    Err(status) => {
      cancel_supervisor(&state_owned);
      emit_status_if_changed(&app, &state_owned, &status);
      status
    }
  };
  Ok(status)
}

#[tauri::command]
pub async fn stop_semantic_sidecar(
  app: AppHandle,
  state: State<'_, SemanticSidecarState>,
) -> Result<SemanticSidecarStatus, String> {
  let state_owned = state.inner().clone();
  cancel_supervisor(&state_owned);
  let state_for_stop = state_owned.clone();

  let status = tauri::async_runtime::spawn_blocking(move || {
    set_last_error(&state_for_stop, None);
    stop_child(&state_for_stop);
    let port = resolve_port(None, &state_for_stop);
    build_status(&state_for_stop, port)
  })
  .await
  .unwrap_or_else(|_| {
    let port = resolve_port(None, &state_owned);
    SemanticSidecarStatus::stopped(port, None)
  });

  emit_status_if_changed(&app, &state_owned, &status);
  Ok(status)
}

#[tauri::command]
pub async fn get_semantic_sidecar_status(
  state: State<'_, SemanticSidecarState>,
  port: Option<u16>,
) -> Result<SemanticSidecarStatus, String> {
  let state_owned = state.inner().clone();
  let port = resolve_port(port, &state_owned);

  let status = tauri::async_runtime::spawn_blocking(move || build_status(&state_owned, port))
    .await
    .unwrap_or_else(|_| SemanticSidecarStatus::stopped(port, None));
  Ok(status)
}

pub fn init(app: &AppHandle) {
  let bundled_root = resolve_bundled_semantic_root(app);
  app.manage(SemanticSidecarState::new(bundled_root));
}

#[cfg(test)]
mod tests {
  use super::*;

  #[test]
  fn find_semantic_layer_root_from_repo() {
    assert!(find_semantic_layer_root(None).is_some());
  }

  #[test]
  fn find_semantic_layer_root_prefers_bundled_root() {
    let temp = std::env::temp_dir().join(format!(
      "academiatrack_semantic_test_{}",
      std::process::id()
    ));
    let layer = temp.join("semantic_layer");
    std::fs::create_dir_all(&layer).expect("create layer dir");
    std::fs::write(layer.join("__init__.py"), "").expect("write init");
    assert_eq!(
      find_semantic_layer_root(Some(&temp)),
      Some(temp.clone())
    );
    let _ = std::fs::remove_dir_all(&temp);
  }

  #[test]
  fn default_port_is_8765() {
    assert_eq!(DEFAULT_PORT, 8765);
  }

  #[test]
  fn generated_tokens_are_long_and_distinct() {
    let a = generate_auth_token().expect("entropy available");
    let b = generate_auth_token().expect("entropy available");
    // 32 bytes rendered as hex.
    assert_eq!(a.len(), AUTH_TOKEN_BYTES * 2);
    assert!(a.chars().all(|c| c.is_ascii_hexdigit()));
    // Two spawns must not share a secret.
    assert_ne!(a, b, "tokens repeated across calls");
  }

  #[test]
  fn stopped_status_carries_no_token() {
    let status = SemanticSidecarStatus::stopped(8765, None);
    assert!(status.auth_token.is_none());
  }

  #[test]
  fn token_is_omitted_from_json_when_absent() {
    // The webview treats a missing field as "no token"; serializing an explicit
    // null would be equivalent, but keeping it absent matches the other
    // optional fields and keeps the secret out of logs when there is none.
    let status = SemanticSidecarStatus::stopped(8765, None);
    let json = serde_json::to_string(&status).expect("serializable");
    assert!(!json.contains("auth_token"), "{json}");
  }

  #[test]
  fn stopped_status_marks_failed_when_error_present() {
    let status = SemanticSidecarStatus::stopped(8765, Some("boom".into()));
    assert_eq!(status.phase, SemanticSidecarPhase::Failed);
    assert_eq!(status.error.as_deref(), Some("boom"));
  }

  #[test]
  fn health_probe_parses_enabled_flag_when_sidecar_running() {
    let probe = probe_health("127.0.0.1", DEFAULT_PORT, Duration::from_millis(200));
    // When no sidecar is listening this stays default; test only asserts no panic.
    let _ = probe.reachable;
  }

  #[test]
  fn probe_health_enforces_tcp_read_timeout_on_stalled_socket() {
    use std::net::TcpListener;

    let listener = TcpListener::bind("127.0.0.1:0").expect("bind ephemeral port");
    let port = listener.local_addr().expect("local addr").port();

    // Accept the connection and hold it open without sending any response.
    let server = std::thread::spawn(move || {
      if let Ok((_stream, _)) = listener.accept() {
        std::thread::sleep(Duration::from_millis(600));
      }
    });

    let start = Instant::now();
    let probe = probe_health("127.0.0.1", port, Duration::from_millis(120));
    let elapsed = start.elapsed();

    assert!(probe.reachable, "socket accepted the TCP connection");
    assert!(!probe.enabled);
    assert!(!probe.ready);
    assert!(
      elapsed < Duration::from_millis(450),
      "probe_health stalled for {:?} instead of timing out",
      elapsed
    );

    let _ = server.join();
  }

  #[test]
  fn probe_health_parses_ready_json_response() {
    use std::net::TcpListener;

    let listener = TcpListener::bind("127.0.0.1:0").expect("bind ephemeral port");
    let port = listener.local_addr().expect("local addr").port();

    let server = std::thread::spawn(move || {
      if let Ok((mut stream, _)) = listener.accept() {
        let mut buf = [0u8; 512];
        let _ = stream.read(&mut buf);
        let body = r#"{"enabled":true,"ready":true}"#;
        let resp = format!(
          "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
          body.len(),
          body
        );
        let _ = stream.write_all(resp.as_bytes());
      }
    });

    let probe = probe_health("127.0.0.1", port, Duration::from_millis(300));
    assert!(probe.reachable);
    assert!(probe.enabled);
    assert!(probe.ready);

    let _ = server.join();
  }

  #[test]
  fn record_status_if_changed_deduplicates_identical_statuses() {
    let state = SemanticSidecarState::new(None);
    let starting = SemanticSidecarStatus {
      phase: SemanticSidecarPhase::Starting,
      port: 8765,
      spawned_by_app: true,
      pid: Some(1234),
      error: None,
      health_enabled: false,
      health_ready: false,
      auth_token: Some("tok-1".into()),
    };
    let running = SemanticSidecarStatus {
      phase: SemanticSidecarPhase::Running,
      health_enabled: true,
      health_ready: true,
      ..starting.clone()
    };

    assert!(record_status_if_changed(&state, &starting));
    assert!(!record_status_if_changed(&state, &starting));
    assert!(record_status_if_changed(&state, &running));
    assert!(!record_status_if_changed(&state, &running));
  }

  #[test]
  fn evaluate_supervisor_tick_clears_auth_token_when_child_exits() {
    let state = SemanticSidecarState::new(None);
    // Spawn a short-lived process that exits immediately.
    #[cfg(windows)]
    let child = Command::new("cmd")
      .args(["/C", "exit", "1"])
      .stdout(Stdio::null())
      .stderr(Stdio::null())
      .spawn()
      .expect("spawn short-lived process");
    #[cfg(not(windows))]
    let child = Command::new("sh")
      .args(["-c", "exit 1"])
      .stdout(Stdio::null())
      .stderr(Stdio::null())
      .spawn()
      .expect("spawn short-lived process");

    {
      let mut guard = state.inner.child.lock().expect("child lock");
      *guard = Some(child);
    }
    {
      let mut token = state.inner.auth_token.lock().expect("token lock");
      *token = Some("secret-session-token".into());
    }

    // Give the short-lived child a moment to exit.
    std::thread::sleep(Duration::from_millis(50));

    let mut deadline = None;
    // Use an unused ephemeral port so probe_health doesn't match an external server.
    let listener = std::net::TcpListener::bind("127.0.0.1:0").expect("bind port");
    let unused_port = listener.local_addr().expect("addr").port();
    drop(listener);

    let status = evaluate_supervisor_tick(&state, unused_port, &mut deadline);
    assert_eq!(status.phase, SemanticSidecarPhase::Failed);
    assert!(!status.spawned_by_app);
    assert!(status.auth_token.is_none());
    assert!(
      state.inner.auth_token.lock().expect("token lock").is_none(),
      "stale auth token must be cleared on child exit"
    );
  }

  #[test]
  fn cancel_signal_and_shutdown_stop_supervisor_immediately() {
    let state = SemanticSidecarState::new(None);
    let cancel = CancelSignal::new();
    let cancel_for_wait = cancel.clone();

    {
      let mut guard = state.inner.supervisor.lock().expect("supervisor lock");
      *guard = Some(SupervisorHandle {
        id: 1,
        port: DEFAULT_PORT,
        cancel,
        join_handle: None,
      });
    }

    let start = Instant::now();
    let waiter = std::thread::spawn(move || cancel_for_wait.wait_timeout(Duration::from_secs(10)));
    std::thread::sleep(Duration::from_millis(30));
    shutdown(&state);

    let cancelled = waiter.join().expect("join waiter");
    assert!(cancelled, "wait_timeout should report cancellation");
    assert!(
      start.elapsed() < Duration::from_secs(1),
      "shutdown should cancel supervisor wait immediately"
    );
    assert!(
      state.inner.supervisor.lock().expect("supervisor lock").is_none(),
      "supervisor handle should be cleared on shutdown"
    );
  }
}
