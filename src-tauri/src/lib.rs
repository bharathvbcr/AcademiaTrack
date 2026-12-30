mod cli;
mod scheduler;
mod semantic_sidecar;
mod store;

pub use cli::cli_main;

use semantic_sidecar::{
  get_semantic_sidecar_status, init as init_semantic_sidecar, shutdown as shutdown_semantic_sidecar,
  start_semantic_sidecar, stop_semantic_sidecar, SemanticSidecarState,
};
use serde::Serialize;
use serde_json::Value;
use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;
use tauri::{AppHandle, Manager, RunEvent};
use tauri_plugin_dialog::DialogExt;
use tauri_plugin_notification::NotificationExt;

#[derive(Serialize)]
struct BackupInfo {
  filename: String,
  path: String,
  timestamp: String,
  size: u64,
}

#[derive(Serialize)]
struct BackupResult {
  success: bool,
  #[serde(skip_serializing_if = "Option::is_none")]
  error: Option<String>,
  #[serde(skip_serializing_if = "Option::is_none")]
  path: Option<String>,
  #[serde(skip_serializing_if = "Option::is_none")]
  timestamp: Option<String>,
  #[serde(skip_serializing_if = "Option::is_none")]
  data: Option<Value>,
}

#[derive(Serialize)]
struct VersionInfo {
  version: String,
  name: String,
  node: String,
  platform: String,
  arch: String,
}

#[derive(Serialize)]
struct UpdateCheckResult {
  available: bool,
  #[serde(skip_serializing_if = "Option::is_none")]
  version: Option<String>,
  #[serde(skip_serializing_if = "Option::is_none")]
  error: Option<String>,
  #[serde(skip_serializing_if = "Option::is_none")]
  reason: Option<String>,
}

fn path_to_string(path: &Path) -> String {
  path.to_string_lossy().into_owned()
}

fn sanitize_path_segment(value: &str) -> String {
  value
    .chars()
    .map(|ch| match ch {
      '/' | '\\' | ':' | '*' | '?' | '"' | '<' | '>' | '|' => '_',
      _ => ch,
    })
    .collect()
}

fn app_data_dir(app: &AppHandle) -> Result<PathBuf, String> {
  app.path().app_data_dir().map_err(|error| error.to_string())
}

fn open_store(app: &AppHandle) -> Result<store::Store, String> {
  store::Store::open(app_data_dir(app)?)
}

fn ensure_dirs(app: &AppHandle) -> Result<(PathBuf, PathBuf, PathBuf), String> {
  let user_data_path = app_data_dir(app)?;
  let documents_dir = user_data_path.join("documents");
  let backup_dir = user_data_path.join(".backup");

  fs::create_dir_all(&user_data_path).map_err(|error| error.to_string())?;
  fs::create_dir_all(&documents_dir).map_err(|error| error.to_string())?;
  fs::create_dir_all(&backup_dir).map_err(|error| error.to_string())?;

  Ok((user_data_path.join("data.json"), documents_dir, backup_dir))
}

fn assert_within_app_data_dir(base: &Path, path: &Path) -> Result<(), String> {
  // Canonicalize BOTH sides: comparing a canonical target against a
  // non-canonical base produces false results if the base contains symlinks.
  let canonical_base = std::fs::canonicalize(base).map_err(|e| e.to_string())?;
  let canonical = std::fs::canonicalize(path)
    .map_err(|_| "File not found".to_string())?;
  if !canonical.starts_with(&canonical_base) {
    return Err("Access denied: path outside app data".to_string());
  }
  Ok(())
}

fn validate_open_file_path(documents_dir: &Path, file_path: &Path) -> Result<PathBuf, String> {
  let allowed_extensions = ["pdf", "doc", "docx", "txt"];
  let ext = file_path
    .extension()
    .and_then(|e| e.to_str())
    .unwrap_or("")
    .to_lowercase();
  if !allowed_extensions.contains(&ext.as_str()) {
    return Err("File type not allowed".to_string());
  }
  // Canonicalize both sides so symlinks/`..` resolve consistently.
  let canonical_base = std::fs::canonicalize(documents_dir).map_err(|e| e.to_string())?;
  let canonical = std::fs::canonicalize(file_path).map_err(|_| "File not found".to_string())?;
  if !canonical.starts_with(&canonical_base) {
    return Err("Access denied: path outside documents directory".to_string());
  }
  Ok(canonical)
}

fn backup_result_error(error: impl ToString) -> BackupResult {
  BackupResult {
    success: false,
    error: Some(error.to_string()),
    path: None,
    timestamp: None,
    data: None,
  }
}

#[tauri::command]
fn load_document(app: AppHandle) -> Result<store::LoadDocumentResult, String> {
  open_store(&app)?.load_document()
}

#[tauri::command]
fn save_document(
  app: AppHandle,
  request: store::SaveDocumentRequest,
) -> Result<store::SaveDocumentResult, String> {
  open_store(&app)?.save_document(request)
}

#[tauri::command]
fn start_fresh_document(
  app: AppHandle,
  expected_fingerprint: String,
) -> Result<store::LoadDocumentResult, String> {
  open_store(&app)?.start_fresh_document(&expected_fingerprint)
}

#[tauri::command]
fn list_recovery_snapshots(app: AppHandle) -> Vec<store::RecoverySnapshot> {
  let store = match open_store(&app) {
    Ok(store) => store,
    Err(_) => return Vec::new(),
  };
  store.list_recovery_snapshots().unwrap_or_default()
}

#[tauri::command]
fn read_recovery_snapshot(app: AppHandle, filename: String) -> Result<String, String> {
  open_store(&app)?.read_recovery_snapshot(&filename)
}

#[tauri::command]
fn load_data(app: AppHandle) -> Result<Option<Value>, String> {
  open_store(&app)?.load_raw()
}

#[tauri::command]
fn save_data(app: AppHandle, data: Value) -> Result<bool, String> {
  open_store(&app)?.save_raw(&data)?;
  if let Some(alert_scheduler) = app.try_state::<scheduler::AlertScheduler>() {
    alert_scheduler.trigger();
  }
  Ok(true)
}

#[tauri::command]
fn show_notification(app: AppHandle, title: String, body: String) -> Result<bool, String> {
  match scheduler::dispatch_os_notification(&app, &title, &body) {
    Ok(()) => Ok(true),
    Err(error) => {
      let _ = scheduler::record_manual_notification_fallback(&app, &title, &body, &error);
      Err(error)
    }
  }
}

#[tauri::command]
fn check_notification_permission(app: AppHandle) -> Result<String, String> {
  app
    .notification()
    .permission_state()
    .map(|state| scheduler::permission_state_str(state).to_string())
    .map_err(|error| error.to_string())
}

#[tauri::command]
fn request_notification_permission(app: AppHandle) -> Result<String, String> {
  let state = app
    .notification()
    .request_permission()
    .map(|state| scheduler::permission_state_str(state).to_string())
    .map_err(|error| error.to_string())?;
  if let Ok(store) = open_store(&app) {
    if let Ok(alert_state) = store.load_alert_state() {
      let payload = scheduler::build_payload(&alert_state, state.clone());
      scheduler::emit_alerts_updated(&app, &payload);
    }
  }
  Ok(state)
}

#[tauri::command]
fn get_alerts(app: AppHandle) -> Result<scheduler::AlertCenterPayload, String> {
  let state = open_store(&app)?.load_alert_state()?;
  Ok(scheduler::build_payload(
    &state,
    scheduler::current_permission_state(&app),
  ))
}

#[tauri::command]
fn mark_alert_read(app: AppHandle, alert_id: String) -> Result<scheduler::AlertCenterPayload, String> {
  let state = open_store(&app)?.mutate_alert_state(|state| {
    for alert in &mut state.alerts {
      if alert.id == alert_id {
        alert.read = true;
      }
    }
    Ok(state.clone())
  })?;
  let payload = scheduler::build_payload(&state, scheduler::current_permission_state(&app));
  scheduler::emit_alerts_updated(&app, &payload);
  Ok(payload)
}

#[tauri::command]
fn mark_all_alerts_read(app: AppHandle) -> Result<scheduler::AlertCenterPayload, String> {
  let state = open_store(&app)?.mutate_alert_state(|state| {
    for alert in &mut state.alerts {
      if !alert.dismissed {
        alert.read = true;
      }
    }
    Ok(state.clone())
  })?;
  let payload = scheduler::build_payload(&state, scheduler::current_permission_state(&app));
  scheduler::emit_alerts_updated(&app, &payload);
  Ok(payload)
}

#[tauri::command]
fn dismiss_alert(app: AppHandle, alert_id: String) -> Result<scheduler::AlertCenterPayload, String> {
  let state = open_store(&app)?.mutate_alert_state(|state| {
    for alert in &mut state.alerts {
      if alert.id == alert_id {
        alert.read = true;
        alert.dismissed = true;
      }
    }
    Ok(state.clone())
  })?;
  let payload = scheduler::build_payload(&state, scheduler::current_permission_state(&app));
  scheduler::emit_alerts_updated(&app, &payload);
  Ok(payload)
}

#[tauri::command]
fn dismiss_all_alerts(app: AppHandle) -> Result<scheduler::AlertCenterPayload, String> {
  let state = open_store(&app)?.mutate_alert_state(|state| {
    for alert in &mut state.alerts {
      alert.read = true;
      alert.dismissed = true;
    }
    Ok(state.clone())
  })?;
  let payload = scheduler::build_payload(&state, scheduler::current_permission_state(&app));
  scheduler::emit_alerts_updated(&app, &payload);
  Ok(payload)
}

#[tauri::command]
fn set_deadline_notifications_enabled(
  app: AppHandle,
  enabled: bool,
) -> Result<scheduler::AlertCenterPayload, String> {
  let state = open_store(&app)?.mutate_alert_state(|state| {
    state.notifications_enabled = enabled;
    Ok(state.clone())
  })?;
  let payload = scheduler::build_payload(&state, scheduler::current_permission_state(&app));
  scheduler::emit_alerts_updated(&app, &payload);
  if enabled {
    if let Some(alert_scheduler) = app.try_state::<scheduler::AlertScheduler>() {
      alert_scheduler.trigger();
    }
  }
  Ok(payload)
}

#[tauri::command]
fn check_alerts_now(app: AppHandle) -> Result<scheduler::AlertCenterPayload, String> {
  scheduler::evaluate_for_app(&app)
}

#[tauri::command]
async fn select_file(app: AppHandle) -> Result<Option<String>, String> {
  let selected = app
    .dialog()
    .file()
    .add_filter("Documents", &["pdf", "doc", "docx", "txt"])
    .blocking_pick_file();

  selected
    .map(|file_path| {
      file_path
        .into_path()
        .map(|path| path_to_string(&path))
        .map_err(|error| error.to_string())
    })
    .transpose()
}

#[tauri::command]
fn open_file(app: AppHandle, file_path: String) -> Result<(), String> {
  let path = PathBuf::from(&file_path);
  let base = app_data_dir(&app)?.join("documents");
  let canonical = validate_open_file_path(&base, &path)?;

  // Hand the OS the already-validated canonical path (not the original string),
  // closing the TOCTOU window where the original path could be swapped for a
  // symlink between validation and launch. On Windows, canonicalize() yields a
  // `\\?\` verbatim path that explorer.exe mishandles, so strip that prefix.
  #[cfg(target_os = "windows")]
  let target: String = {
    let s = canonical.to_string_lossy();
    s.strip_prefix(r"\\?\").map(str::to_string).unwrap_or_else(|| s.into_owned())
  };
  #[cfg(not(target_os = "windows"))]
  let target: String = canonical.to_string_lossy().into_owned();

  #[cfg(target_os = "windows")]
  let mut command = {
    let mut command = Command::new("explorer");
    command.arg(&target);
    command
  };

  #[cfg(target_os = "macos")]
  let mut command = {
    let mut command = Command::new("open");
    command.arg(&target);
    command
  };

  #[cfg(target_os = "linux")]
  let mut command = {
    let mut command = Command::new("xdg-open");
    command.arg(&target);
    command
  };

  command.spawn().map(|_| ()).map_err(|error| error.to_string())
}

#[tauri::command]
fn copy_document(app: AppHandle, source_path: String, app_id: String, doc_type: String) -> BackupResult {
  match copy_document_impl(&app, &source_path, &app_id, &doc_type) {
    Ok(path) => BackupResult {
      success: true,
      error: None,
      path: Some(path_to_string(&path)),
      timestamp: None,
      data: None,
    },
    Err(error) => backup_result_error(error),
  }
}

fn copy_document_impl(
  app: &AppHandle,
  source_path: &str,
  app_id: &str,
  doc_type: &str,
) -> Result<PathBuf, String> {
  let (_, documents_dir, _) = ensure_dirs(app)?;
  copy_document_to_dir(&documents_dir, Path::new(source_path), app_id, doc_type)
}

fn copy_document_to_dir(
  documents_dir: &Path,
  source_path: &Path,
  app_id: &str,
  doc_type: &str,
) -> Result<PathBuf, String> {
  // Validate the source before copying. Canonicalizing resolves symlinks and
  // `..` segments so a malicious/dangling path cannot read arbitrary files into
  // the documents directory, and the regular-file + extension checks enforce the
  // app's security model (no executables/scripts).
  let canonical_source =
    fs::canonicalize(source_path).map_err(|_| "Source file not found".to_string())?;
  let metadata =
    fs::metadata(&canonical_source).map_err(|_| "Cannot access source file".to_string())?;
  if !metadata.is_file() {
    return Err("Source must be a regular file".to_string());
  }
  let allowed_extensions = ["pdf", "doc", "docx", "txt"];
  let extension = canonical_source
    .extension()
    .and_then(|ext| ext.to_str())
    .unwrap_or("")
    .to_lowercase();
  if !allowed_extensions.contains(&extension.as_str()) {
    return Err("File type not permitted".to_string());
  }

  let safe_app_id = sanitize_path_segment(app_id);
  let safe_doc_type = sanitize_path_segment(doc_type);
  // Reject identifiers that sanitize to nothing: an empty app_id would collapse
  // the per-app subdirectory and let documents from different apps collide.
  if safe_app_id.is_empty() || safe_doc_type.is_empty() {
    return Err("Invalid document identifier".to_string());
  }
  let app_doc_dir = documents_dir.join(safe_app_id);
  fs::create_dir_all(&app_doc_dir).map_err(|error| error.to_string())?;

  let filename = if extension.is_empty() {
    safe_doc_type
  } else {
    format!("{safe_doc_type}.{extension}")
  };
  let destination = app_doc_dir.join(filename);

  fs::copy(&canonical_source, &destination).map_err(|error| error.to_string())?;
  Ok(destination)
}

#[tauri::command]
fn delete_document(app: AppHandle, file_path: String) -> BackupResult {
  let base = match app_data_dir(&app) {
    Ok(base) => base,
    Err(error) => return backup_result_error(error),
  };
  if let Err(error) = delete_document_in_dir(&base, Path::new(&file_path)) {
    return backup_result_error(error);
  }
  BackupResult { success: true, error: None, path: None, timestamp: None, data: None }
}

fn delete_document_in_dir(app_data_dir: &Path, file_path: &Path) -> Result<(), String> {
  assert_within_app_data_dir(app_data_dir, file_path)?;
  delete_document_impl(file_path)
}

fn delete_document_impl(path: &Path) -> Result<(), String> {
  if path.exists() {
    fs::remove_file(path).map_err(|error| error.to_string())?;
  }
  Ok(())
}

#[tauri::command]
fn create_backup(app: AppHandle) -> BackupResult {
  let store = match open_store(&app) {
    Ok(store) => store,
    Err(error) => return backup_result_error(error),
  };
  match store.create_backup() {
    Ok((path, timestamp)) => BackupResult {
      success: true,
      error: None,
      path: Some(path_to_string(&path)),
      timestamp: Some(timestamp),
      data: None,
    },
    Err(error) => backup_result_error(error),
  }
}

fn sort_backup_infos(backups: &mut [BackupInfo]) {
  backups.sort_by(|left, right| right.timestamp.cmp(&left.timestamp));
}

fn list_backups_from_store(store: &store::Store) -> Vec<BackupInfo> {
  let entries = match store.list_backups() {
    Ok(entries) => entries,
    Err(_) => return Vec::new(),
  };
  let mut backups: Vec<BackupInfo> = entries
    .into_iter()
    .map(|entry| BackupInfo {
      path: entry.filename.clone(),
      filename: entry.filename,
      timestamp: entry.timestamp,
      size: entry.size,
    })
    .collect();
  sort_backup_infos(&mut backups);
  backups
}

#[tauri::command]
fn list_backups(app: AppHandle) -> Vec<BackupInfo> {
  let store = match open_store(&app) {
    Ok(store) => store,
    Err(_) => return Vec::new(),
  };
  list_backups_from_store(&store)
}

#[tauri::command]
fn restore_backup(app: AppHandle, filename: String) -> BackupResult {
  let store = match open_store(&app) {
    Ok(store) => store,
    Err(error) => return backup_result_error(error),
  };
  match store.restore_backup(&filename) {
    Ok(data) => BackupResult {
      success: true,
      error: None,
      path: None,
      timestamp: None,
      data: Some(data),
    },
    Err(error) => backup_result_error(error),
  }
}

#[tauri::command]
fn delete_backup(app: AppHandle, filename: String) -> BackupResult {
  let store = match open_store(&app) {
    Ok(store) => store,
    Err(error) => return backup_result_error(error),
  };
  match store.delete_backup(&filename) {
    Ok(()) => BackupResult { success: true, error: None, path: None, timestamp: None, data: None },
    Err(error) => backup_result_error(error),
  }
}

#[tauri::command]
fn auto_backup(app: AppHandle) -> BackupResult {
  let store = match open_store(&app) {
    Ok(store) => store,
    Err(error) => return backup_result_error(error),
  };
  match store.auto_backup() {
    Ok(()) => BackupResult { success: true, error: None, path: None, timestamp: None, data: None },
    Err(error) => backup_result_error(error),
  }
}

#[tauri::command]
fn get_version_info(app: AppHandle) -> VersionInfo {
  VersionInfo {
    version: app.package_info().version.to_string(),
    name: "AcademiaTrack".to_string(),
    node: "Tauri".to_string(),
    platform: std::env::consts::OS.to_string(),
    arch: std::env::consts::ARCH.to_string(),
  }
}

#[tauri::command]
fn check_for_updates() -> UpdateCheckResult {
  UpdateCheckResult {
    available: false,
    version: None,
    error: None,
    reason: Some("Tauri updater is not configured for this build".to_string()),
  }
}

#[tauri::command]
fn download_update() -> BackupResult {
  backup_result_error("Tauri updater is not configured for this build")
}

#[tauri::command]
fn install_update() -> BackupResult {
  backup_result_error("Tauri updater is not configured for this build")
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
  tauri::Builder::default()
    .plugin(tauri_plugin_dialog::init())
    .plugin(tauri_plugin_notification::init())
    .setup(|app| {
      if cfg!(debug_assertions) {
        app.handle().plugin(
          tauri_plugin_log::Builder::default()
            .level(log::LevelFilter::Info)
            .build(),
        )?;
      }

      init_semantic_sidecar(app.handle());
      app.manage(scheduler::AlertScheduler::spawn(app.handle().clone()));
      match app.path().app_data_dir() {
        Ok(dir) => match store::Store::open(dir) {
          Ok(store) => {
            if let Err(error) = store.acquire_desktop_session() {
              eprintln!("AcademiaTrack could not write desktop.lock: {error}");
            }
          }
          Err(error) => eprintln!("AcademiaTrack could not open its data directory: {error}"),
        },
        Err(error) => eprintln!("AcademiaTrack could not resolve its data directory: {error}"),
      }

      // The window is created hidden (`"visible": false`) so we can finish
      // styling it before the first paint, avoiding a flash of the wrong frame.
      //
      // macOS keeps native decorations with a transparent title bar
      // (`titleBarStyle: "Transparent"` + `hiddenTitle`), so the native traffic
      // lights render inset over our custom title bar. Windows and Linux get a
      // borderless window driven by the in-app window controls instead.
      let window = app
        .get_webview_window("main")
        .expect("main window is defined in tauri.conf.json");
      #[cfg(not(target_os = "macos"))]
      window.set_decorations(false)?;
      window.show()?;

      Ok(())
    })
    .invoke_handler(tauri::generate_handler![
      load_document,
      save_document,
      start_fresh_document,
      list_recovery_snapshots,
      read_recovery_snapshot,
      load_data,
      save_data,
      show_notification,
      check_notification_permission,
      request_notification_permission,
      get_alerts,
      mark_alert_read,
      mark_all_alerts_read,
      dismiss_alert,
      dismiss_all_alerts,
      set_deadline_notifications_enabled,
      check_alerts_now,
      select_file,
      open_file,
      copy_document,
      delete_document,
      create_backup,
      list_backups,
      restore_backup,
      delete_backup,
      auto_backup,
      get_version_info,
      check_for_updates,
      download_update,
      install_update,
      start_semantic_sidecar,
      stop_semantic_sidecar,
      get_semantic_sidecar_status,
    ])
    .build(tauri::generate_context!())
    .expect("error while building tauri application")
    .run(|app_handle, event| {
      if let RunEvent::Exit = event {
        if let Some(alert_scheduler) = app_handle.try_state::<scheduler::AlertScheduler>() {
          alert_scheduler.shutdown();
        }
        if let Some(state) = app_handle.try_state::<SemanticSidecarState>() {
          shutdown_semantic_sidecar(&state);
        }
        if let Ok(dir) = app_handle.path().app_data_dir() {
          if let Ok(store) = store::Store::open(dir) {
            store.release_desktop_session();
          }
        }
      }
    });
}

#[cfg(test)]
mod tests {
  use super::*;
  use std::sync::atomic::{AtomicU64, Ordering};

  static TEST_DIR_COUNTER: AtomicU64 = AtomicU64::new(0);

  struct TempTestDir {
    path: PathBuf,
  }

  impl TempTestDir {
    fn new(prefix: &str) -> Self {
      let id = TEST_DIR_COUNTER.fetch_add(1, Ordering::Relaxed);
      let path = std::env::temp_dir().join(format!(
        "academiatrack_lib_test_{prefix}_{}_{}",
        std::process::id(),
        id
      ));
      let _ = fs::remove_dir_all(&path);
      fs::create_dir_all(&path).expect("create temp test dir");
      Self { path }
    }

    fn path(&self) -> &Path {
      &self.path
    }
  }

  impl Drop for TempTestDir {
    fn drop(&mut self) {
      let _ = fs::remove_dir_all(&self.path);
    }
  }

  #[test]
  fn sanitize_path_segment_replaces_unsafe_characters() {
    assert_eq!(sanitize_path_segment("app-123_cv"), "app-123_cv");
    assert_eq!(sanitize_path_segment("../a/b\\c:d*e?f\"g<h>i|j"), ".._a_b_c_d_e_f_g_h_i_j");
    assert_eq!(sanitize_path_segment(""), "");
  }

  #[test]
  fn assert_within_app_data_dir_allows_nested_and_rejects_outside_and_missing() {
    let root = TempTestDir::new("containment");
    let app_data = root.path().join("app_data");
    let nested = app_data.join("documents").join("app-1");
    fs::create_dir_all(&nested).unwrap();

    let inside_file = nested.join("cv.pdf");
    fs::write(&inside_file, b"pdf-bytes").unwrap();

    let outside_file = root.path().join("outside.pdf");
    fs::write(&outside_file, b"secret").unwrap();

    assert!(assert_within_app_data_dir(&app_data, &inside_file).is_ok());

    let missing_err = assert_within_app_data_dir(&app_data, &nested.join("missing.pdf"))
      .expect_err("missing file should fail");
    assert_eq!(missing_err, "File not found");

    let outside_err = assert_within_app_data_dir(&app_data, &outside_file)
      .expect_err("outside path should fail");
    assert_eq!(outside_err, "Access denied: path outside app data");

    let traversal_path = app_data.join("documents").join("..").join("..").join("outside.pdf");
    let traversal_err = assert_within_app_data_dir(&app_data, &traversal_path)
      .expect_err("traversal outside base should fail");
    assert_eq!(traversal_err, "Access denied: path outside app data");
  }

  #[cfg(not(target_os = "windows"))]
  #[test]
  fn symlink_escape_is_rejected_by_containment_and_open_file_guards() {
    use std::os::unix::fs::symlink;

    let root = TempTestDir::new("symlink");
    let app_data = root.path().join("app_data");
    let docs_dir = app_data.join("documents");
    fs::create_dir_all(&docs_dir).unwrap();

    let outside_file = root.path().join("secret.pdf");
    fs::write(&outside_file, b"outside").unwrap();

    let escape_link = docs_dir.join("escape.pdf");
    symlink(&outside_file, &escape_link).unwrap();

    let app_data_err = assert_within_app_data_dir(&app_data, &escape_link)
      .expect_err("symlink pointing outside app data must be denied");
    assert_eq!(app_data_err, "Access denied: path outside app data");

    let open_err = validate_open_file_path(&docs_dir, &escape_link)
      .expect_err("symlink pointing outside documents dir must be denied");
    assert_eq!(open_err, "Access denied: path outside documents directory");
  }

  #[test]
  fn validate_open_file_path_checks_extensions_and_documents_containment() {
    let root = TempTestDir::new("open_file");
    let docs_dir = root.path().join("documents");
    fs::create_dir_all(&docs_dir).unwrap();

    let pdf_upper = docs_dir.join("Resume.PDF");
    fs::write(&pdf_upper, b"pdf").unwrap();
    let txt_file = docs_dir.join("notes.txt");
    fs::write(&txt_file, b"notes").unwrap();
    let script_file = docs_dir.join("evil.sh");
    fs::write(&script_file, b"#!/bin/sh").unwrap();
    let no_ext_file = docs_dir.join("README");
    fs::write(&no_ext_file, b"hi").unwrap();
    let outside_pdf = root.path().join("outside.pdf");
    fs::write(&outside_pdf, b"outside").unwrap();

    let canonical_pdf = validate_open_file_path(&docs_dir, &pdf_upper).expect("PDF allowed");
    assert_eq!(canonical_pdf, fs::canonicalize(&pdf_upper).unwrap());
    assert!(validate_open_file_path(&docs_dir, &txt_file).is_ok());

    assert_eq!(
      validate_open_file_path(&docs_dir, &script_file).unwrap_err(),
      "File type not allowed"
    );
    assert_eq!(
      validate_open_file_path(&docs_dir, &no_ext_file).unwrap_err(),
      "File type not allowed"
    );
    assert_eq!(
      validate_open_file_path(&docs_dir, &docs_dir.join("missing.docx")).unwrap_err(),
      "File not found"
    );
    assert_eq!(
      validate_open_file_path(&docs_dir, &outside_pdf).unwrap_err(),
      "Access denied: path outside documents directory"
    );
  }

  #[test]
  fn copy_document_to_dir_copies_valid_files_and_validates_inputs() {
    let root = TempTestDir::new("copy_doc");
    let docs_dir = root.path().join("documents");
    let source_dir = root.path().join("sources");
    fs::create_dir_all(&source_dir).unwrap();

    let source_pdf = source_dir.join("Statement.PDF");
    fs::write(&source_pdf, b"sop-content").unwrap();

    let copied = copy_document_to_dir(&docs_dir, &source_pdf, "app/1:2", "sop*draft")
      .expect("valid PDF should copy");
    assert_eq!(copied, docs_dir.join("app_1_2").join("sop_draft.pdf"));
    assert_eq!(fs::read(&copied).unwrap(), b"sop-content");

    // Missing source
    assert_eq!(
      copy_document_to_dir(&docs_dir, &source_dir.join("missing.pdf"), "app1", "cv").unwrap_err(),
      "Source file not found"
    );

    // Directory instead of regular file
    assert_eq!(
      copy_document_to_dir(&docs_dir, &source_dir, "app1", "cv").unwrap_err(),
      "Source must be a regular file"
    );

    // Disallowed extension
    let exe_file = source_dir.join("run.exe");
    fs::write(&exe_file, b"mz").unwrap();
    assert_eq!(
      copy_document_to_dir(&docs_dir, &exe_file, "app1", "cv").unwrap_err(),
      "File type not permitted"
    );

    // Empty identifiers
    assert_eq!(
      copy_document_to_dir(&docs_dir, &source_pdf, "", "cv").unwrap_err(),
      "Invalid document identifier"
    );
    assert_eq!(
      copy_document_to_dir(&docs_dir, &source_pdf, "app1", "").unwrap_err(),
      "Invalid document identifier"
    );
  }

  #[test]
  fn delete_document_in_dir_deletes_contained_files_and_blocks_outside_files() {
    let root = TempTestDir::new("delete_doc");
    let app_data = root.path().join("app_data");
    let docs_dir = app_data.join("documents");
    fs::create_dir_all(&docs_dir).unwrap();

    let inside_file = docs_dir.join("cv.pdf");
    fs::write(&inside_file, b"cv").unwrap();

    let outside_file = root.path().join("keep.pdf");
    fs::write(&outside_file, b"keep").unwrap();

    delete_document_in_dir(&app_data, &inside_file).expect("inside file should delete");
    assert!(!inside_file.exists());

    let outside_err = delete_document_in_dir(&app_data, &outside_file)
      .expect_err("outside file must not be deleted");
    assert_eq!(outside_err, "Access denied: path outside app data");
    assert!(outside_file.exists());

    let missing_err = delete_document_in_dir(&app_data, &inside_file)
      .expect_err("already deleted file should report not found");
    assert_eq!(missing_err, "File not found");
  }

  #[test]
  fn sort_backup_infos_and_list_backups_from_store_sort_newest_first() {
    let mut infos = vec![
      BackupInfo {
        filename: "backup-old.json".to_string(),
        path: "backup-old.json".to_string(),
        timestamp: "2026-01-01T10:00:00Z".to_string(),
        size: 10,
      },
      BackupInfo {
        filename: "backup-newest.json".to_string(),
        path: "backup-newest.json".to_string(),
        timestamp: "2026-06-15T12:00:00Z".to_string(),
        size: 30,
      },
      BackupInfo {
        filename: "backup-mid.json".to_string(),
        path: "backup-mid.json".to_string(),
        timestamp: "2026-03-10T08:30:00Z".to_string(),
        size: 20,
      },
    ];

    sort_backup_infos(&mut infos);
    let ordered: Vec<&str> = infos.iter().map(|b| b.filename.as_str()).collect();
    assert_eq!(ordered, vec!["backup-newest.json", "backup-mid.json", "backup-old.json"]);

    // Also verify list_backups_from_store with a real temporary Store
    let root = TempTestDir::new("backups");
    let store = store::Store::open(root.path().to_path_buf()).expect("open store");
    store
      .save_raw(&serde_json::json!({
        "version": 3,
        "applications": [],
        "lastUpdated": "2026-06-01T00:00:00.000Z"
      }))
      .expect("save raw data");
    let _ = store.create_backup().expect("create backup");
    let listed = list_backups_from_store(&store);
    assert_eq!(listed.len(), 1);
    assert_eq!(listed[0].filename, listed[0].path);
    assert!(listed[0].size > 0);
  }

  #[test]
  fn updater_stubs_return_unconfigured_responses() {
    let check = check_for_updates();
    assert!(!check.available);
    assert!(check.version.is_none());
    assert!(check.error.is_none());
    assert_eq!(
      check.reason.as_deref(),
      Some("Tauri updater is not configured for this build")
    );

    let download = download_update();
    assert!(!download.success);
    assert_eq!(
      download.error.as_deref(),
      Some("Tauri updater is not configured for this build")
    );

    let install = install_update();
    assert!(!install.success);
    assert_eq!(
      install.error.as_deref(),
      Some("Tauri updater is not configured for this build")
    );
  }
}
