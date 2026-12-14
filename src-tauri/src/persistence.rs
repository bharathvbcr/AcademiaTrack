//! Managed Rust persistence writer actor.
//!
//! Serializes all desktop `data.json` writes and post-save `auto-backup.json`
//! copies onto a single background writer thread with a bounded coalescing
//! buffer, monotonic revision ordering, structured Tauri event reporting, and
//! bounded exit draining.

use crate::store::Store;
use chrono::Utc;
use serde::Serialize;
use serde_json::{json, Value};
use std::sync::{Arc, Condvar, Mutex};
use std::thread::{self, JoinHandle};
use std::time::{Duration, Instant};

pub const EVENT_PERSISTENCE_STATUS: &str = "persistence:status";
pub const EVENT_PERSISTENCE_ERROR: &str = "persistence:error";

/// Default short native coalescing window so rapid edits coalesce without
/// delaying persistence for a full second.
pub const DEFAULT_DEBOUNCE: Duration = Duration::from_millis(150);

/// Upper bound on how long app exit waits for pending disk I/O to drain.
pub const DEFAULT_DRAIN_TIMEOUT: Duration = Duration::from_secs(5);

pub type EventSink = Arc<dyn Fn(&str, Value) + Send + Sync>;

pub trait PersistenceBackend: Send + Sync + 'static {
  fn save_raw(&self, data: &Value) -> Result<(), String>;
  fn auto_backup(&self) -> Result<(), String>;
}

impl PersistenceBackend for Store {
  fn save_raw(&self, data: &Value) -> Result<(), String> {
    Store::save_raw(self, data)
  }

  fn auto_backup(&self) -> Result<(), String> {
    Store::auto_backup(self)
  }
}

#[derive(Clone, Debug, Serialize)]
pub struct PersistenceStatusPayload {
  pub status: String,
  pub revision: u64,
  #[serde(skip_serializing_if = "Option::is_none")]
  pub error: Option<String>,
  pub timestamp: String,
}

#[derive(Clone, Debug, Serialize)]
pub struct PersistenceErrorPayload {
  pub operation: String,
  pub revision: u64,
  pub message: String,
  pub timestamp: String,
}

#[derive(Clone, Debug)]
struct PendingSnapshot {
  revision: u64,
  data: Value,
  enqueued_at: Instant,
}

#[derive(Default)]
struct ActorState {
  /// Bounded coalescing slot: holds at most the single newest unsaved snapshot.
  pending: Option<PendingSnapshot>,
  /// Pending backup-only retry for a revision whose `data.json` already saved.
  pending_backup_only_rev: Option<u64>,
  /// Last snapshot whose `data.json` write failed, retained for `retry()`.
  last_failed: Option<PendingSnapshot>,
  /// Revision whose `auto_backup` failed after `data.json` succeeded.
  last_backup_failed_rev: Option<u64>,
  highest_enqueued_rev: u64,
  last_committed_rev: u64,
  in_flight: bool,
  flush_requested: bool,
  shutting_down: bool,
  stopped: bool,
}

pub struct PersistenceActor {
  shared: Arc<(Mutex<ActorState>, Condvar)>,
  worker: Mutex<Option<JoinHandle<()>>>,
}

impl PersistenceActor {
  pub fn new(store: Store, sink: EventSink) -> Result<Self, String> {
    Self::with_backend(Arc::new(store), sink, DEFAULT_DEBOUNCE)
  }

  pub fn with_backend<B: PersistenceBackend>(
    backend: Arc<B>,
    sink: EventSink,
    debounce: Duration,
  ) -> Result<Self, String> {
    let shared = Arc::new((Mutex::new(ActorState::default()), Condvar::new()));
    let worker_shared = Arc::clone(&shared);

    let handle = thread::Builder::new()
      .name("persistence-writer".to_string())
      .spawn(move || {
        worker_loop(worker_shared, backend, sink, debounce);
      })
      .map_err(|error| format!("Failed to spawn persistence writer thread: {error}"))?;

    Ok(Self {
      shared,
      worker: Mutex::new(Some(handle)),
    })
  }

  /// Enqueue a snapshot onto the bounded coalescing buffer without blocking on
  /// disk I/O. If an explicit `revision` is provided and is older than the
  /// highest enqueued or committed revision, the stale snapshot is ignored.
  pub fn enqueue(&self, data: Value, revision: Option<u64>) -> Result<u64, String> {
    let (lock, cvar) = &*self.shared;
    let mut state = lock.lock().map_err(|_| "Persistence state lock poisoned".to_string())?;
    if state.shutting_down || state.stopped {
      return Err("Persistence writer is shutting down".to_string());
    }

    let rev = match revision {
      Some(explicit) => {
        if explicit < state.highest_enqueued_rev || explicit <= state.last_committed_rev {
          return Ok(state.highest_enqueued_rev);
        }
        state.highest_enqueued_rev = explicit;
        explicit
      }
      None => {
        state.highest_enqueued_rev = state.highest_enqueued_rev.saturating_add(1);
        state.highest_enqueued_rev
      }
    };

    state.pending = Some(PendingSnapshot {
      revision: rev,
      data,
      enqueued_at: Instant::now(),
    });
    state.pending_backup_only_rev = None;
    cvar.notify_all();
    Ok(rev)
  }

  /// Re-enqueue the last failed save snapshot (or retry a failed automatic
  /// backup) immediately without waiting for the debounce window.
  pub fn retry(&self) -> Result<bool, String> {
    let (lock, cvar) = &*self.shared;
    let mut state = lock.lock().map_err(|_| "Persistence state lock poisoned".to_string())?;
    if state.shutting_down || state.stopped {
      return Err("Persistence writer is shutting down".to_string());
    }

    if state.pending.is_some() {
      state.flush_requested = true;
      cvar.notify_all();
      return Ok(true);
    }

    if let Some(mut failed) = state.last_failed.clone() {
      failed.enqueued_at = Instant::now();
      state.pending = Some(failed);
      state.flush_requested = true;
      cvar.notify_all();
      return Ok(true);
    }

    if let Some(rev) = state.last_backup_failed_rev {
      state.pending_backup_only_rev = Some(rev);
      state.flush_requested = true;
      cvar.notify_all();
      return Ok(true);
    }

    Ok(false)
  }

  /// Immediately wake the background writer and wait up to `timeout` for any
  /// buffered or in-flight writes to complete without stopping the actor.
  pub fn flush(&self, timeout: Duration) -> Result<(), String> {
    let (lock, cvar) = &*self.shared;
    let deadline = Instant::now() + timeout;
    let mut state = lock.lock().map_err(|_| "Persistence state lock poisoned".to_string())?;
    if state.stopped {
      return Ok(());
    }

    state.flush_requested = true;
    cvar.notify_all();

    while (state.pending.is_some() || state.pending_backup_only_rev.is_some() || state.in_flight)
      && !state.stopped
    {
      let now = Instant::now();
      if now >= deadline {
        return Err("Timed out waiting for persistence flush".to_string());
      }
      let wait_for = deadline.saturating_duration_since(now);
      let (guard, result) = cvar
        .wait_timeout(state, wait_for)
        .map_err(|_| "Persistence state lock poisoned".to_string())?;
      state = guard;
      if result.timed_out()
        && (state.pending.is_some() || state.pending_backup_only_rev.is_some() || state.in_flight)
        && !state.stopped
      {
        return Err("Timed out waiting for persistence flush".to_string());
      }
    }

    Ok(())
  }

  /// Signal shutdown, drain any pending/in-flight writes within `timeout`, and
  /// join the background writer thread if it completes in time. Idempotent.
  pub fn shutdown_and_drain(&self, timeout: Duration) -> Result<(), String> {
    let (lock, cvar) = &*self.shared;
    let deadline = Instant::now() + timeout;

    {
      let mut state = lock.lock().map_err(|_| "Persistence state lock poisoned".to_string())?;
      state.shutting_down = true;
      state.flush_requested = true;
      cvar.notify_all();

      while !state.stopped {
        let now = Instant::now();
        if now >= deadline {
          return Err("Timed out draining pending persistence writes on exit".to_string());
        }
        let wait_for = deadline.saturating_duration_since(now);
        let (guard, result) = cvar
          .wait_timeout(state, wait_for)
          .map_err(|_| "Persistence state lock poisoned".to_string())?;
        state = guard;
        if result.timed_out() && !state.stopped {
          return Err("Timed out draining pending persistence writes on exit".to_string());
        }
      }
    }

    if let Ok(mut worker) = self.worker.lock() {
      if let Some(handle) = worker.take() {
        let _ = handle.join();
      }
    }

    Ok(())
  }
}

fn emit_status(sink: &EventSink, status: &str, revision: u64, error: Option<String>) {
  let payload = PersistenceStatusPayload {
    status: status.to_string(),
    revision,
    error,
    timestamp: Utc::now().to_rfc3339(),
  };
  sink(EVENT_PERSISTENCE_STATUS, json!(payload));
}

fn emit_error(sink: &EventSink, operation: &str, revision: u64, message: &str) {
  let payload = PersistenceErrorPayload {
    operation: operation.to_string(),
    revision,
    message: message.to_string(),
    timestamp: Utc::now().to_rfc3339(),
  };
  sink(EVENT_PERSISTENCE_ERROR, json!(payload));
}

fn worker_loop<B: PersistenceBackend>(
  shared: Arc<(Mutex<ActorState>, Condvar)>,
  backend: Arc<B>,
  sink: EventSink,
  debounce: Duration,
) {
  let (lock, cvar) = &*shared;

  loop {
    enum WorkItem {
      Save(PendingSnapshot),
      BackupOnly(u64),
    }

    let work = {
      let mut state = match lock.lock() {
        Ok(guard) => guard,
        Err(_) => return,
      };

      loop {
        if state.pending.is_none() && state.pending_backup_only_rev.is_none() {
          if state.shutting_down {
            state.stopped = true;
            cvar.notify_all();
            return;
          }
          state.flush_requested = false;
          cvar.notify_all();
          state = match cvar.wait(state) {
            Ok(guard) => guard,
            Err(_) => return,
          };
          continue;
        }

        if let Some(pending) = &state.pending {
          if !state.flush_requested && !state.shutting_down {
            let elapsed = pending.enqueued_at.elapsed();
            if elapsed < debounce {
              let remaining = debounce.saturating_sub(elapsed);
              state = match cvar.wait_timeout(state, remaining) {
                Ok((guard, _)) => guard,
                Err(_) => return,
              };
              continue;
            }
          }
        }

        if let Some(snapshot) = state.pending.take() {
          state.in_flight = true;
          state.pending_backup_only_rev = None;
          break WorkItem::Save(snapshot);
        }

        if let Some(rev) = state.pending_backup_only_rev.take() {
          state.in_flight = true;
          break WorkItem::BackupOnly(rev);
        }
      }
    };

    match work {
      WorkItem::Save(snapshot) => {
        emit_status(&sink, "saving", snapshot.revision, None);
        match backend.save_raw(&snapshot.data) {
          Ok(()) => match backend.auto_backup() {
            Ok(()) => {
              if let Ok(mut state) = lock.lock() {
                state.last_committed_rev = state.last_committed_rev.max(snapshot.revision);
                state.last_failed = None;
                state.last_backup_failed_rev = None;
                state.in_flight = false;
                if state.pending.is_none() && state.pending_backup_only_rev.is_none() {
                  state.flush_requested = false;
                }
                cvar.notify_all();
              }
              emit_status(&sink, "saved", snapshot.revision, None);
            }
            Err(error) => {
              if let Ok(mut state) = lock.lock() {
                state.last_committed_rev = state.last_committed_rev.max(snapshot.revision);
                state.last_failed = None;
                state.last_backup_failed_rev = Some(snapshot.revision);
                state.in_flight = false;
                if state.pending.is_none() && state.pending_backup_only_rev.is_none() {
                  state.flush_requested = false;
                }
                cvar.notify_all();
              }
              emit_error(&sink, "backup", snapshot.revision, &error);
              emit_status(&sink, "backup_error", snapshot.revision, Some(error));
            }
          },
          Err(error) => {
            if let Ok(mut state) = lock.lock() {
              state.last_failed = Some(snapshot.clone());
              state.in_flight = false;
              if state.pending.is_none() && state.pending_backup_only_rev.is_none() {
                state.flush_requested = false;
              }
              cvar.notify_all();
            }
            emit_error(&sink, "save", snapshot.revision, &error);
            emit_status(&sink, "error", snapshot.revision, Some(error));
          }
        }
      }
      WorkItem::BackupOnly(rev) => {
        emit_status(&sink, "saving", rev, None);
        match backend.auto_backup() {
          Ok(()) => {
            if let Ok(mut state) = lock.lock() {
              state.last_backup_failed_rev = None;
              state.in_flight = false;
              if state.pending.is_none() && state.pending_backup_only_rev.is_none() {
                state.flush_requested = false;
              }
              cvar.notify_all();
            }
            emit_status(&sink, "saved", rev, None);
          }
          Err(error) => {
            if let Ok(mut state) = lock.lock() {
              state.last_backup_failed_rev = Some(rev);
              state.in_flight = false;
              if state.pending.is_none() && state.pending_backup_only_rev.is_none() {
                state.flush_requested = false;
              }
              cvar.notify_all();
            }
            emit_error(&sink, "backup", rev, &error);
            emit_status(&sink, "backup_error", rev, Some(error));
          }
        }
      }
    }
  }
}

#[cfg(test)]
mod tests {
  use super::*;
  use crate::store::CURRENT_DATA_VERSION;
  use std::fs;
  use std::path::PathBuf;
  use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};

  static TEST_SEQ: AtomicU64 = AtomicU64::new(0);

  struct TempDir(PathBuf);

  impl TempDir {
    fn new() -> Self {
      let n = TEST_SEQ.fetch_add(1, Ordering::Relaxed);
      let path = std::env::temp_dir().join(format!(
        "academiatrack-persistence-{}-{}",
        std::process::id(),
        n
      ));
      let _ = fs::remove_dir_all(&path);
      fs::create_dir_all(&path).unwrap();
      Self(path)
    }

    fn store(&self) -> Store {
      Store::open(&self.0).unwrap()
    }
  }

  impl Drop for TempDir {
    fn drop(&mut self) {
      let _ = fs::remove_dir_all(&self.0);
    }
  }

  fn doc(label: &str) -> Value {
    json!({
      "version": CURRENT_DATA_VERSION,
      "applications": [{ "id": label, "universityName": label, "programName": "PhD" }],
      "lastUpdated": "2026-12-14T12:00:00Z"
    })
  }

  fn capturing_sink() -> (EventSink, Arc<Mutex<Vec<(String, Value)>>>) {
    let events = Arc::new(Mutex::new(Vec::new()));
    let captured = Arc::clone(&events);
    let sink: EventSink = Arc::new(move |name, payload| {
      captured.lock().unwrap().push((name.to_string(), payload));
    });
    (sink, events)
  }

  struct FaultyBackend {
    store: Store,
    fail_save: AtomicBool,
    fail_backup: AtomicBool,
    save_delay: Mutex<Duration>,
    written_ids: Mutex<Vec<String>>,
  }

  impl FaultyBackend {
    fn new(store: Store) -> Self {
      Self {
        store,
        fail_save: AtomicBool::new(false),
        fail_backup: AtomicBool::new(false),
        save_delay: Mutex::new(Duration::ZERO),
        written_ids: Mutex::new(Vec::new()),
      }
    }
  }

  impl PersistenceBackend for FaultyBackend {
    fn save_raw(&self, data: &Value) -> Result<(), String> {
      let delay = *self.save_delay.lock().unwrap();
      if !delay.is_zero() {
        thread::sleep(delay);
      }
      if self.fail_save.load(Ordering::SeqCst) {
        return Err("Simulated disk full error".to_string());
      }
      self.store.save_raw(data)?;
      if let Some(id) = data["applications"][0]["id"].as_str() {
        self.written_ids.lock().unwrap().push(id.to_string());
      }
      Ok(())
    }

    fn auto_backup(&self) -> Result<(), String> {
      if self.fail_backup.load(Ordering::SeqCst) {
        return Err("Simulated backup permission error".to_string());
      }
      self.store.auto_backup()
    }
  }

  #[test]
  fn immediate_edit_and_shutdown_drain_flushes_latest_revision_within_50ms() {
    let dir = TempDir::new();
    let store = dir.store();
    let (sink, events) = capturing_sink();

    // Use a long debounce (500ms) so without exit drain, the write would drop.
    let actor =
      PersistenceActor::with_backend(Arc::new(store), sink, Duration::from_millis(500)).unwrap();

    actor.enqueue(doc("rev-1"), Some(1)).unwrap();
    actor.enqueue(doc("rev-2"), Some(2)).unwrap();

    // Trigger exit drain immediately (well within 50ms of edit).
    actor.shutdown_and_drain(Duration::from_secs(2)).unwrap();

    let reopened = dir.store();
    let saved = reopened.load_raw().unwrap().unwrap();
    assert_eq!(saved["applications"][0]["id"], "rev-2");

    let backup_path = reopened.root().join(".backup").join("auto-backup.json");
    assert!(backup_path.exists());
    let backup: Value = serde_json::from_slice(&fs::read(backup_path).unwrap()).unwrap();
    assert_eq!(backup["applications"][0]["id"], "rev-2");

    let captured = events.lock().unwrap();
    assert!(captured.iter().any(|(name, payload)| {
      name == EVENT_PERSISTENCE_STATUS
        && payload["status"] == "saved"
        && payload["revision"] == 2
    }));
  }

  #[test]
  fn concurrent_enqueues_write_in_monotonic_revision_order_without_stale_overwrites() {
    let dir = TempDir::new();
    let backend = Arc::new(FaultyBackend::new(dir.store()));
    let (sink, _events) = capturing_sink();
    let actor = Arc::new(
      PersistenceActor::with_backend(Arc::clone(&backend), sink, Duration::from_millis(20))
        .unwrap(),
    );

    // Enqueue a newer revision first, then an older stale revision concurrently.
    actor.enqueue(doc("rev-10"), Some(10)).unwrap();
    actor.enqueue(doc("rev-5-stale"), Some(5)).unwrap();

    let mut handles = Vec::new();
    for rev in [11_u64, 15, 12, 20, 14, 19] {
      let actor = Arc::clone(&actor);
      handles.push(thread::spawn(move || {
        actor.enqueue(doc(&format!("rev-{rev}")), Some(rev)).unwrap();
      }));
    }
    for handle in handles {
      handle.join().unwrap();
    }

    actor.shutdown_and_drain(Duration::from_secs(2)).unwrap();

    let saved = dir.store().load_raw().unwrap().unwrap();
    assert_eq!(saved["applications"][0]["id"], "rev-20");

    // Verify no stale revision was ever written after a newer one.
    let written = backend.written_ids.lock().unwrap();
    let mut prev_num = 0_u64;
    for id in written.iter() {
      let num: u64 = id.strip_prefix("rev-").unwrap().parse().unwrap();
      assert!(num >= prev_num, "stale overwrite detected: {num} after {prev_num}");
      prev_num = num;
    }
  }

  #[test]
  fn injected_io_failures_emit_error_events_and_retry_recovers() {
    let dir = TempDir::new();
    let backend = Arc::new(FaultyBackend::new(dir.store()));
    backend.fail_save.store(true, Ordering::SeqCst);

    let (sink, events) = capturing_sink();
    let actor =
      PersistenceActor::with_backend(Arc::clone(&backend), sink, Duration::from_millis(10))
        .unwrap();

    actor.enqueue(doc("app-1"), Some(1)).unwrap();
    actor.flush(Duration::from_secs(2)).unwrap();

    {
      let captured = events.lock().unwrap();
      assert!(captured.iter().any(|(name, payload)| {
        name == EVENT_PERSISTENCE_ERROR
          && payload["operation"] == "save"
          && payload["message"] == "Simulated disk full error"
      }));
      assert!(captured.iter().any(|(name, payload)| {
        name == EVENT_PERSISTENCE_STATUS && payload["status"] == "error"
      }));
    }

    // Clear save fault, inject backup fault, and retry.
    backend.fail_save.store(false, Ordering::SeqCst);
    backend.fail_backup.store(true, Ordering::SeqCst);
    assert!(actor.retry().unwrap());
    actor.flush(Duration::from_secs(2)).unwrap();

    // data.json is now written, backup failed and emitted backup error.
    assert_eq!(dir.store().load_raw().unwrap().unwrap()["applications"][0]["id"], "app-1");
    {
      let captured = events.lock().unwrap();
      assert!(captured.iter().any(|(name, payload)| {
        name == EVENT_PERSISTENCE_ERROR
          && payload["operation"] == "backup"
          && payload["message"] == "Simulated backup permission error"
      }));
      assert!(captured.iter().any(|(name, payload)| {
        name == EVENT_PERSISTENCE_STATUS && payload["status"] == "backup_error"
      }));
    }

    // Clear backup fault and retry backup.
    backend.fail_backup.store(false, Ordering::SeqCst);
    assert!(actor.retry().unwrap());
    actor.shutdown_and_drain(Duration::from_secs(2)).unwrap();

    let backup_path = dir.store().root().join(".backup").join("auto-backup.json");
    assert!(backup_path.exists());
    let captured = events.lock().unwrap();
    assert!(captured.iter().any(|(name, payload)| {
      name == EVENT_PERSISTENCE_STATUS && payload["status"] == "saved" && payload["revision"] == 1
    }));
  }

  #[test]
  fn exit_drain_bounds_wait_time_when_backend_stalls() {
    let dir = TempDir::new();
    let backend = Arc::new(FaultyBackend::new(dir.store()));
    *backend.save_delay.lock().unwrap() = Duration::from_millis(400);

    let (sink, _events) = capturing_sink();
    let actor =
      PersistenceActor::with_backend(Arc::clone(&backend), sink, Duration::from_millis(5)).unwrap();

    actor.enqueue(doc("slow-1"), Some(1)).unwrap();
    // Give the worker thread a moment to enter save_raw.
    thread::sleep(Duration::from_millis(30));

    let started = Instant::now();
    let result = actor.shutdown_and_drain(Duration::from_millis(80));
    assert!(result.is_err());
    assert!(started.elapsed() < Duration::from_millis(300));
  }
}
