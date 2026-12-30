//! Background deadline & reminder alert scheduler for the Tauri desktop shell.
//!
//! Evaluates `data.json` on startup, after desktop saves, and on an hourly timer.
//! Delivery and read state is persisted in `alerts.json` inside `app_data_dir`
//! so restarts or WebView `localStorage` clears never repeat delivered alerts.

use crate::store::{AlertKind, AlertRecord, AlertState, Store, TERMINAL_STATUSES};
use chrono::{Local, NaiveDate, Utc};
use serde::Serialize;
use serde_json::Value;
use std::sync::{Arc, Condvar, Mutex};
use std::thread::{self, JoinHandle};
use std::time::Duration;
use tauri::{AppHandle, Emitter, Manager};
use tauri_plugin_notification::{NotificationExt, PermissionState};

pub const ALERTS_UPDATED_EVENT: &str = "alerts:updated";
const POLL_INTERVAL: Duration = Duration::from_secs(60 * 60);
const POST_SUBMISSION_STATUSES: &[&str] = &["Submitted", "Interview", "Waitlisted"];
const DEADLINE_THRESHOLDS: &[i64] = &[7, 3, 1, 0];
const INTERVIEW_THRESHOLDS: &[i64] = &[1, 0];

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct PendingAlert {
  pub dedupe_key: String,
  pub application_id: String,
  pub university_name: String,
  pub program_name: String,
  pub kind: AlertKind,
  pub title: String,
  pub body: String,
  pub due_date: String,
  pub days_until: i64,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AlertCenterPayload {
  pub alerts: Vec<AlertRecord>,
  pub unread_count: usize,
  pub notifications_enabled: bool,
  pub permission_state: String,
}

pub fn permission_state_str(state: PermissionState) -> &'static str {
  match state {
    PermissionState::Granted => "granted",
    PermissionState::Denied => "denied",
    PermissionState::Prompt | PermissionState::PromptWithRationale => "prompt",
  }
}

pub fn current_permission_state(app: &AppHandle) -> String {
  match app.notification().permission_state() {
    Ok(state) => permission_state_str(state).to_string(),
    Err(_) => "denied".to_string(),
  }
}

pub fn build_payload(state: &AlertState, permission_state: String) -> AlertCenterPayload {
  let mut active: Vec<AlertRecord> = state
    .alerts
    .iter()
    .filter(|alert| !alert.dismissed)
    .cloned()
    .collect();
  active.sort_by(|left, right| right.created_at.cmp(&left.created_at));
  let unread_count = active.iter().filter(|alert| !alert.read).count();

  AlertCenterPayload {
    alerts: active,
    unread_count,
    notifications_enabled: state.notifications_enabled,
    permission_state,
  }
}

pub fn emit_alerts_updated(app: &AppHandle, payload: &AlertCenterPayload) {
  let _ = app.emit(ALERTS_UPDATED_EVENT, payload);
}

pub fn dispatch_os_notification(app: &AppHandle, title: &str, body: &str) -> Result<(), String> {
  let state = app
    .notification()
    .permission_state()
    .map_err(|error| format!("Could not check notification permission: {error}"))?;

  if state != PermissionState::Granted {
    return Err(format!(
      "OS notification permission is {}",
      permission_state_str(state)
    ));
  }

  let safe_title: String = title.chars().take(256).collect();
  let safe_body: String = body.chars().take(1024).collect();

  app
    .notification()
    .builder()
    .title(safe_title)
    .body(safe_body)
    .show()
    .map_err(|error| error.to_string())
}

pub fn is_terminal_status(status: &str) -> bool {
  TERMINAL_STATUSES.contains(&status)
}

pub fn is_pre_submission_status(status: &str) -> bool {
  let trimmed = status.trim();
  !trimmed.is_empty()
    && !is_terminal_status(trimmed)
    && !POST_SUBMISSION_STATUSES.contains(&trimmed)
}

pub fn parse_local_date(raw: &str) -> Option<NaiveDate> {
  let trimmed = raw.trim();
  if trimmed.len() < 10 {
    return None;
  }
  let prefix = trimmed.get(0..10)?;
  NaiveDate::parse_from_str(prefix, "%Y-%m-%d").ok()
}

fn format_days_phrase(days: i64) -> String {
  match days {
    0 => "today".to_string(),
    1 => "tomorrow".to_string(),
    7 => "in 1 week".to_string(),
    d if d > 0 => format!("in {d} days"),
    d => format!("{} {} overdue", -d, if -d == 1 { "day" } else { "days" }),
  }
}

/// Pure scheduler evaluation across all four date sources using local calendar dates:
/// 1. `deadline`: days 7, 3, 1, 0 for pre-submission statuses.
/// 2. `decisionDeadline`: days 7, 3, 1, 0 for `Accepted`.
/// 3. Incomplete `reminders`: day 0 or overdue (`<= 0`) for non-closed statuses.
/// 4. `facultyContacts[].interviewDate`: days 1, 0 for non-closed statuses.
pub fn evaluate_applications(apps: &[Value], today: NaiveDate) -> Vec<PendingAlert> {
  let mut pending = Vec::new();

  for app in apps {
    let app_id = app
      .get("id")
      .and_then(|v| v.as_str())
      .unwrap_or("")
      .trim();
    if app_id.is_empty() {
      continue;
    }

    let university = app
      .get("universityName")
      .and_then(|v| v.as_str())
      .unwrap_or("Unknown University")
      .trim()
      .to_string();
    let program = app
      .get("programName")
      .and_then(|v| v.as_str())
      .unwrap_or("")
      .trim()
      .to_string();
    let status = app
      .get("status")
      .and_then(|v| v.as_str())
      .unwrap_or("")
      .trim();

    let label = if program.is_empty() {
      university.clone()
    } else {
      format!("{university} ({program})")
    };

    // 1. Application submission deadline (pre-submission statuses only)
    if is_pre_submission_status(status) {
      if let Some(raw_deadline) = app.get("deadline").and_then(|v| v.as_str()) {
        if let Some(date) = parse_local_date(raw_deadline) {
          let diff = (date - today).num_days();
          if DEADLINE_THRESHOLDS.contains(&diff) {
            let due_date = date.format("%Y-%m-%d").to_string();
            let title = if diff == 0 {
              "Application Deadline Today".to_string()
            } else {
              "Upcoming Application Deadline".to_string()
            };
            let body = format!("Application for {label} is due {}!", format_days_phrase(diff));
            pending.push(PendingAlert {
              dedupe_key: format!("deadline:{app_id}:{due_date}:{diff}"),
              application_id: app_id.to_string(),
              university_name: university.clone(),
              program_name: program.clone(),
              kind: AlertKind::Deadline,
              title,
              body,
              due_date,
              days_until: diff,
            });
          }
        }
      }
    }

    // 2. Offer decision deadline (`Accepted` status only)
    if status == "Accepted" {
      if let Some(raw_decision) = app.get("decisionDeadline").and_then(|v| v.as_str()) {
        if let Some(date) = parse_local_date(raw_decision) {
          let diff = (date - today).num_days();
          if DEADLINE_THRESHOLDS.contains(&diff) {
            let due_date = date.format("%Y-%m-%d").to_string();
            let title = if diff == 0 {
              "Offer Decision Due Today".to_string()
            } else {
              "Upcoming Offer Decision Deadline".to_string()
            };
            let body = format!(
              "Offer decision for {label} is due {}!",
              format_days_phrase(diff)
            );
            pending.push(PendingAlert {
              dedupe_key: format!("decision:{app_id}:{due_date}:{diff}"),
              application_id: app_id.to_string(),
              university_name: university.clone(),
              program_name: program.clone(),
              kind: AlertKind::DecisionDeadline,
              title,
              body,
              due_date,
              days_until: diff,
            });
          }
        }
      }
    }

    // Closed applications never trigger reminders or interview alerts.
    if is_terminal_status(status) {
      continue;
    }

    // 3. Incomplete reminders (day 0 or overdue)
    if let Some(reminders) = app.get("reminders").and_then(|v| v.as_array()) {
      for (index, reminder) in reminders.iter().enumerate() {
        let completed = reminder
          .get("completed")
          .and_then(|v| v.as_bool())
          .unwrap_or(false);
        if completed {
          continue;
        }
        let Some(raw_date) = reminder.get("date").and_then(|v| v.as_str()) else {
          continue;
        };
        let Some(date) = parse_local_date(raw_date) else {
          continue;
        };
        let diff = (date - today).num_days();
        if diff > 0 {
          continue;
        }
        let reminder_id = reminder
          .get("id")
          .and_then(|v| v.as_str())
          .map(|s| s.to_string())
          .or_else(|| reminder.get("id").and_then(|v| v.as_i64()).map(|n| n.to_string()))
          .unwrap_or_else(|| index.to_string());
        let text = reminder
          .get("text")
          .and_then(|v| v.as_str())
          .unwrap_or("Application reminder")
          .trim();
        let due_date = date.format("%Y-%m-%d").to_string();
        let title = if diff == 0 {
          "Reminder Due Today".to_string()
        } else {
          "Overdue Reminder".to_string()
        };
        let body = if diff == 0 {
          format!("{university}: {text}")
        } else {
          format!("{university}: {text} ({})", format_days_phrase(diff))
        };
        pending.push(PendingAlert {
          dedupe_key: format!("reminder:{app_id}:{reminder_id}:{due_date}"),
          application_id: app_id.to_string(),
          university_name: university.clone(),
          program_name: program.clone(),
          kind: AlertKind::Reminder,
          title,
          body,
          due_date,
          days_until: diff,
        });
      }
    }

    // 4. Faculty interview dates (days 1 and 0 for non-closed statuses)
    if let Some(contacts) = app.get("facultyContacts").and_then(|v| v.as_array()) {
      for (index, contact) in contacts.iter().enumerate() {
        let Some(raw_interview) = contact.get("interviewDate").and_then(|v| v.as_str()) else {
          continue;
        };
        let Some(date) = parse_local_date(raw_interview) else {
          continue;
        };
        let diff = (date - today).num_days();
        if !INTERVIEW_THRESHOLDS.contains(&diff) {
          continue;
        }
        let contact_id = contact
          .get("id")
          .and_then(|v| v.as_str())
          .map(|s| s.to_string())
          .or_else(|| contact.get("id").and_then(|v| v.as_i64()).map(|n| n.to_string()))
          .unwrap_or_else(|| index.to_string());
        let contact_name = contact
          .get("name")
          .and_then(|v| v.as_str())
          .unwrap_or("Faculty contact")
          .trim();
        let due_date = date.format("%Y-%m-%d").to_string();
        let title = if diff == 0 {
          "Interview Today".to_string()
        } else {
          "Interview Tomorrow".to_string()
        };
        let body = format!(
          "Interview with {contact_name} ({university}) is {}.",
          format_days_phrase(diff)
        );
        pending.push(PendingAlert {
          dedupe_key: format!("interview:{app_id}:{contact_id}:{due_date}:{diff}"),
          application_id: app_id.to_string(),
          university_name: university.clone(),
          program_name: program.clone(),
          kind: AlertKind::Interview,
          title,
          body,
          due_date,
          days_until: diff,
        });
      }
    }
  }

  pending
}

fn extract_applications(raw: Option<Value>) -> Vec<Value> {
  match raw {
    Some(Value::Array(apps)) => apps,
    Some(Value::Object(mut map)) => map
      .remove("applications")
      .and_then(|v| v.as_array().cloned())
      .unwrap_or_default(),
    _ => Vec::new(),
  }
}

/// Evaluates `data.json` against `today` using a caller-provided delivery closure,
/// persisting delivered keys and newly created alerts to `alerts.json`.
pub fn run_evaluation_with_dispatcher<F>(
  store: &Store,
  today: NaiveDate,
  mut dispatch: F,
) -> Result<(AlertState, Vec<AlertRecord>), String>
where
  F: FnMut(&PendingAlert) -> Result<(), String>,
{
  let initial_state = store.load_alert_state()?;
  if !initial_state.notifications_enabled {
    return Ok((initial_state, Vec::new()));
  }

  // Lock-free read of atomically-replaced `data.json` — avoids contending with
  // `data.json.lock` or `desktop.lock`.
  let apps = extract_applications(store.load_raw()?);
  let candidates = evaluate_applications(&apps, today);

  let to_fire: Vec<PendingAlert> = candidates
    .into_iter()
    .filter(|candidate| !initial_state.delivered.contains_key(&candidate.dedupe_key))
    .collect();

  if to_fire.is_empty() {
    return Ok((initial_state, Vec::new()));
  }

  let now = Utc::now().to_rfc3339();
  let mut records_to_store = Vec::with_capacity(to_fire.len());
  for pending in to_fire {
    let delivery = dispatch(&pending);
    let (delivered_os, delivery_error) = match delivery {
      Ok(()) => (true, None),
      Err(error) => (false, Some(error)),
    };
    records_to_store.push(AlertRecord {
      id: pending.dedupe_key.clone(),
      dedupe_key: pending.dedupe_key,
      application_id: pending.application_id,
      university_name: pending.university_name,
      program_name: pending.program_name,
      kind: pending.kind,
      title: pending.title,
      body: pending.body,
      due_date: pending.due_date,
      days_until: pending.days_until,
      created_at: now.clone(),
      delivered_os,
      delivery_error,
      read: false,
      dismissed: false,
    });
  }

  let (updated_state, inserted) = store.mutate_alert_state(|state| {
    let mut inserted = Vec::new();
    for record in records_to_store {
      if state.delivered.contains_key(&record.dedupe_key) {
        continue;
      }
      state
        .delivered
        .insert(record.dedupe_key.clone(), record.created_at.clone());
      state.alerts.push(record.clone());
      inserted.push(record);
    }
    Ok((state.clone(), inserted))
  })?;

  Ok((updated_state, inserted))
}

pub fn evaluate_for_app(app: &AppHandle) -> Result<AlertCenterPayload, String> {
  let dir = app.path().app_data_dir().map_err(|e| e.to_string())?;
  let store = Store::open(dir)?;
  let today = Local::now().date_naive();
  let (state, inserted) = run_evaluation_with_dispatcher(&store, today, |pending| {
    dispatch_os_notification(app, &pending.title, &pending.body)
  })?;
  let payload = build_payload(&state, current_permission_state(app));
  if !inserted.is_empty() {
    emit_alerts_updated(app, &payload);
  }
  Ok(payload)
}

pub fn record_manual_notification_fallback(
  app: &AppHandle,
  title: &str,
  body: &str,
  error: &str,
) -> Result<AlertCenterPayload, String> {
  let dir = app.path().app_data_dir().map_err(|e| e.to_string())?;
  let store = Store::open(dir)?;
  let now = Utc::now();
  let id = format!("system:{}", now.timestamp_nanos_opt().unwrap_or(0));
  let due_date = Local::now().date_naive().format("%Y-%m-%d").to_string();

  let state = store.mutate_alert_state(|state| {
    state.alerts.push(AlertRecord {
      id: id.clone(),
      dedupe_key: id,
      application_id: String::new(),
      university_name: "AcademiaTrack".to_string(),
      program_name: String::new(),
      kind: AlertKind::System,
      title: title.chars().take(256).collect(),
      body: body.chars().take(1024).collect(),
      due_date,
      days_until: 0,
      created_at: now.to_rfc3339(),
      delivered_os: false,
      delivery_error: Some(error.to_string()),
      read: false,
      dismissed: false,
    });
    Ok(state.clone())
  })?;

  let payload = build_payload(&state, current_permission_state(app));
  emit_alerts_updated(app, &payload);
  Ok(payload)
}

#[derive(Default)]
struct SchedulerControl {
  shutdown: bool,
  trigger: bool,
}

pub struct AlertScheduler {
  control: Arc<(Mutex<SchedulerControl>, Condvar)>,
  handle: Mutex<Option<JoinHandle<()>>>,
}

impl AlertScheduler {
  pub fn spawn(app: AppHandle) -> Self {
    Self::spawn_with_runner(POLL_INTERVAL, move || {
      if let Err(error) = evaluate_for_app(&app) {
        log::warn!("Alert scheduler evaluation failed: {error}");
      }
    })
  }

  fn spawn_with_runner<F>(interval: Duration, mut runner: F) -> Self
  where
    F: FnMut() + Send + 'static,
  {
    let control = Arc::new((Mutex::new(SchedulerControl::default()), Condvar::new()));
    let worker_control = Arc::clone(&control);

    let handle = thread::Builder::new()
      .name("academiatrack-alert-scheduler".to_string())
      .spawn(move || {
        // Immediate startup evaluation.
        runner();

        let (lock, condvar) = &*worker_control;
        loop {
          let mut guard = match lock.lock() {
            Ok(guard) => guard,
            Err(poisoned) => poisoned.into_inner(),
          };

          if guard.shutdown {
            break;
          }

          if guard.trigger {
            guard.trigger = false;
            drop(guard);
            runner();
            continue;
          }

          let (mut guard, _) = match condvar.wait_timeout(guard, interval) {
            Ok(res) => res,
            Err(poisoned) => poisoned.into_inner(),
          };

          if guard.shutdown {
            break;
          }

          guard.trigger = false;
          drop(guard);
          runner();
        }
      })
      .ok();

    Self {
      control,
      handle: Mutex::new(handle),
    }
  }

  pub fn trigger(&self) {
    let (lock, condvar) = &*self.control;
    if let Ok(mut guard) = lock.lock() {
      guard.trigger = true;
      condvar.notify_one();
    }
  }

  pub fn shutdown(&self) {
    let (lock, condvar) = &*self.control;
    if let Ok(mut guard) = lock.lock() {
      guard.shutdown = true;
      condvar.notify_all();
    }
    if let Ok(mut slot) = self.handle.lock() {
      if let Some(handle) = slot.take() {
        let _ = handle.join();
      }
    }
  }
}

#[cfg(test)]
mod tests {
  use super::*;
  use serde_json::json;
  use std::sync::atomic::{AtomicUsize, Ordering};
  use std::time::{SystemTime, UNIX_EPOCH};

  struct TempDir(std::path::PathBuf);

  impl TempDir {
    fn new() -> Self {
      static COUNTER: AtomicUsize = AtomicUsize::new(0);
      let stamp = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap()
        .as_nanos();
      let seq = COUNTER.fetch_add(1, Ordering::Relaxed);
      let path = std::env::temp_dir().join(format!(
        "academiatrack-scheduler-test-{}-{stamp}-{seq}",
        std::process::id()
      ));
      std::fs::create_dir_all(&path).unwrap();
      Self(path)
    }

    fn store(&self) -> Store {
      Store::open(&self.0).unwrap()
    }
  }

  impl Drop for TempDir {
    fn drop(&mut self) {
      let _ = std::fs::remove_dir_all(&self.0);
    }
  }

  #[test]
  fn evaluates_deadline_thresholds_including_day_zero_and_skips_closed_or_submitted() {
    let today = NaiveDate::from_ymd_opt(2026, 12, 14).unwrap();
    let apps = vec![
      json!({ "id": "a0", "universityName": "MIT", "programName": "CS", "status": "In Progress", "deadline": "2026-12-14" }),
      json!({ "id": "a1", "universityName": "Stanford", "programName": "CS", "status": "Not Started", "deadline": "2026-12-15" }),
      json!({ "id": "a3", "universityName": "CMU", "programName": "ML", "status": "Pursuing", "deadline": "2026-12-17" }),
      json!({ "id": "a7", "universityName": "Berkeley", "programName": "EECS", "status": "In Progress", "deadline": "2026-12-21" }),
      // Non-threshold days
      json!({ "id": "a2", "universityName": "Cornell", "programName": "CS", "status": "In Progress", "deadline": "2026-12-16" }),
      // Submitted and terminal statuses must be excluded
      json!({ "id": "sub", "universityName": "Yale", "programName": "CS", "status": "Submitted", "deadline": "2026-12-14" }),
      json!({ "id": "acc", "universityName": "Harvard", "programName": "CS", "status": "Accepted", "deadline": "2026-12-14" }),
      json!({ "id": "rej", "universityName": "UCLA", "programName": "CS", "status": "Rejected", "deadline": "2026-12-15" }),
      json!({ "id": "wdr", "universityName": "NYU", "programName": "CS", "status": "Withdrawn", "deadline": "2026-12-14" }),
      json!({ "id": "skp", "universityName": "UT", "programName": "CS", "status": "Skipping", "deadline": "2026-12-14" }),
      json!({ "id": "att", "universityName": "UW", "programName": "CS", "status": "Attending", "deadline": "2026-12-14" }),
    ];

    let alerts = evaluate_applications(&apps, today);
    let ids: Vec<&str> = alerts.iter().map(|a| a.application_id.as_str()).collect();
    assert_eq!(ids, vec!["a0", "a1", "a3", "a7"]);
    assert_eq!(alerts[0].days_until, 0);
    assert_eq!(alerts[0].kind, AlertKind::Deadline);
    assert_eq!(alerts[3].days_until, 7);
  }

  #[test]
  fn evaluates_decision_deadline_only_for_accepted() {
    let today = NaiveDate::from_ymd_opt(2026, 4, 15).unwrap();
    let apps = vec![
      json!({ "id": "acc0", "universityName": "MIT", "programName": "CS", "status": "Accepted", "decisionDeadline": "2026-04-15" }),
      json!({ "id": "acc3", "universityName": "CMU", "programName": "CS", "status": "Accepted", "decisionDeadline": "2026-04-18" }),
      json!({ "id": "sub0", "universityName": "Stanford", "programName": "CS", "status": "Submitted", "decisionDeadline": "2026-04-15" }),
      json!({ "id": "att0", "universityName": "Berkeley", "programName": "CS", "status": "Attending", "decisionDeadline": "2026-04-15" }),
    ];

    let alerts = evaluate_applications(&apps, today);
    assert_eq!(alerts.len(), 2);
    assert!(alerts.iter().all(|a| a.kind == AlertKind::DecisionDeadline));
    assert_eq!(alerts[0].application_id, "acc0");
    assert_eq!(alerts[0].days_until, 0);
    assert_eq!(alerts[1].application_id, "acc3");
    assert_eq!(alerts[1].days_until, 3);
  }

  #[test]
  fn evaluates_incomplete_reminders_and_interviews_excluding_terminal_statuses() {
    let today = NaiveDate::from_ymd_opt(2026, 12, 14).unwrap();
    let apps = vec![
      json!({
        "id": "open",
        "universityName": "MIT",
        "programName": "CS",
        "status": "Interview",
        "reminders": [
          { "id": "r1", "text": "Send writing sample", "date": "2026-12-14", "completed": false },
          { "id": "r2", "text": "Follow up with LOR", "date": "2026-12-12", "completed": false },
          { "id": "r3", "text": "Already done", "date": "2026-12-12", "completed": true },
          { "id": "r4", "text": "Future reminder", "date": "2026-12-15", "completed": false }
        ],
        "facultyContacts": [
          { "id": "f1", "name": "Prof. Ada", "interviewDate": "2026-12-14" },
          { "id": "f2", "name": "Prof. Grace", "interviewDate": "2026-12-15T15:00:00Z" },
          { "id": "f3", "name": "Prof. Alan", "interviewDate": "2026-12-16" }
        ]
      }),
      json!({
        "id": "closed",
        "universityName": "Rejected U",
        "programName": "CS",
        "status": "Rejected",
        "reminders": [
          { "id": "rc1", "text": "Should not fire", "date": "2026-12-14", "completed": false }
        ],
        "facultyContacts": [
          { "id": "fc1", "name": "Prof. Closed", "interviewDate": "2026-12-14" }
        ]
      }),
    ];

    let alerts = evaluate_applications(&apps, today);
    let reminders: Vec<&PendingAlert> = alerts
      .iter()
      .filter(|a| a.kind == AlertKind::Reminder)
      .collect();
    let interviews: Vec<&PendingAlert> = alerts
      .iter()
      .filter(|a| a.kind == AlertKind::Interview)
      .collect();

    assert_eq!(reminders.len(), 2);
    assert_eq!(reminders[0].days_until, 0);
    assert_eq!(reminders[1].days_until, -2);

    assert_eq!(interviews.len(), 2);
    assert_eq!(interviews[0].days_until, 0);
    assert_eq!(interviews[1].days_until, 1);

    assert!(alerts.iter().all(|a| a.application_id == "open"));
  }

  #[test]
  fn deduplicates_across_restarts_and_records_os_delivery_failures() {
    let dir = TempDir::new();
    let store = dir.store();
    let today = NaiveDate::from_ymd_opt(2026, 12, 14).unwrap();

    store
      .save_raw(&json!({
        "version": 3,
        "lastUpdated": "2026-12-14T00:00:00Z",
        "applications": [
          {
            "id": "app-1",
            "universityName": "MIT",
            "programName": "CS PhD",
            "status": "In Progress",
            "deadline": "2026-12-14"
          }
        ]
      }))
      .unwrap();

    // First run: OS delivery fails (e.g. permission denied).
    let (state1, inserted1) = run_evaluation_with_dispatcher(&store, today, |_| {
      Err("OS notification permission is denied".to_string())
    })
    .unwrap();
    assert_eq!(inserted1.len(), 1);
    assert!(!inserted1[0].delivered_os);
    assert_eq!(
      inserted1[0].delivery_error.as_deref(),
      Some("OS notification permission is denied")
    );
    assert_eq!(state1.alerts.len(), 1);

    // Dismiss the alert in the inbox, then simulate an app restart with a fresh Store handle.
    store
      .mutate_alert_state(|s| {
        s.alerts[0].dismissed = true;
        Ok(())
      })
      .unwrap();

    let restarted_store = dir.store();
    let mut dispatch_calls = 0usize;
    let (_state2, inserted2) = run_evaluation_with_dispatcher(&restarted_store, today, |_| {
      dispatch_calls += 1;
      Ok(())
    })
    .unwrap();
    assert_eq!(dispatch_calls, 0);
    assert!(inserted2.is_empty());
  }

  #[test]
  fn respects_notifications_enabled_toggle() {
    let dir = TempDir::new();
    let store = dir.store();
    let today = NaiveDate::from_ymd_opt(2026, 12, 14).unwrap();

    store
      .save_raw(&json!({
        "version": 3,
        "applications": [
          {
            "id": "app-1",
            "universityName": "MIT",
            "programName": "CS PhD",
            "status": "In Progress",
            "deadline": "2026-12-14"
          }
        ]
      }))
      .unwrap();

    store
      .mutate_alert_state(|s| {
        s.notifications_enabled = false;
        Ok(())
      })
      .unwrap();

    let (_state, inserted) = run_evaluation_with_dispatcher(&store, today, |_| Ok(())).unwrap();
    assert!(inserted.is_empty());
  }

  #[test]
  fn background_scheduler_triggers_and_shuts_down_cleanly() {
    let runs = Arc::new(AtomicUsize::new(0));
    let runs_clone = Arc::clone(&runs);

    let scheduler = AlertScheduler::spawn_with_runner(Duration::from_secs(3600), move || {
      runs_clone.fetch_add(1, Ordering::SeqCst);
    });

    // Wait briefly for startup run
    for _ in 0..50 {
      if runs.load(Ordering::SeqCst) >= 1 {
        break;
      }
      thread::sleep(Duration::from_millis(10));
    }
    assert!(runs.load(Ordering::SeqCst) >= 1);

    let before = runs.load(Ordering::SeqCst);
    scheduler.trigger();
    for _ in 0..50 {
      if runs.load(Ordering::SeqCst) > before {
        break;
      }
      thread::sleep(Duration::from_millis(10));
    }
    assert!(runs.load(Ordering::SeqCst) > before);

    // Shutdown must complete promptly (not wait 3600s).
    let started = std::time::Instant::now();
    scheduler.shutdown();
    assert!(started.elapsed() < Duration::from_secs(2));
  }
}
