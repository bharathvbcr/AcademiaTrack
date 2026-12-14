//! Dedicated background persistence worker for desktop Tauri commands.
//!
//! Serializes all desktop `Store` I/O onto a single OS thread so Tauri's main
//! thread and async executor threads never block on disk I/O or lock waits,
//! eliminates intra-process `data.json.lock` contention, coalesces rapid
//! `save_data` bursts into a single latest-value write, runs periodic
//! dirty-tracked automatic backups, and flushes pending writes on exit.

use crate::store::{BackupEntry, Store};
use serde_json::Value;
use std::collections::VecDeque;
use std::path::PathBuf;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{mpsc, Arc, Condvar, Mutex};
use std::thread;
use std::time::{Duration, Instant};
use tokio::sync::oneshot;

pub const DEFAULT_AUTO_BACKUP_INTERVAL: Duration = Duration::from_secs(5 * 60);
pub const DEFAULT_SHUTDOWN_TIMEOUT: Duration = Duration::from_secs(5);

struct PendingSave {
  data: Value,
  waiters: Vec<oneshot::Sender<Result<(), String>>>,
}

enum WorkerCommand {
  LoadData {
    reply: oneshot::Sender<Result<Option<Value>, String>>,
  },
  CreateBackup {
    reply: oneshot::Sender<Result<(PathBuf, String), String>>,
  },
  ListBackups {
    reply: oneshot::Sender<Result<Vec<BackupEntry>, String>>,
  },
  RestoreBackup {
    filename: String,
    reply: oneshot::Sender<Result<Value, String>>,
  },
  DeleteBackup {
    filename: String,
    reply: oneshot::Sender<Result<(), String>>,
  },
  AutoBackup {
    reply: oneshot::Sender<Result<(), String>>,
  },
}

struct WorkerQueue {
  pending_save: Option<PendingSave>,
  commands: VecDeque<WorkerCommand>,
  shutdown: Option<mpsc::Sender<Result<(), String>>>,
  closed: bool,
}

impl WorkerQueue {
  fn new() -> Self {
    Self {
      pending_save: None,
      commands: VecDeque::new(),
      shutdown: None,
      closed: false,
    }
  }

  fn drop_pending_save(&mut self) {
    if let Some(stale) = self.pending_save.take() {
      for waiter in stale.waiters {
        let _ = waiter.send(Ok(()));
      }
    }
  }
}

enum NextWork {
  RestoreBackup {
    filename: String,
    reply: oneshot::Sender<Result<Value, String>>,
  },
  Save(PendingSave),
  Command(WorkerCommand),
  Shutdown(mpsc::Sender<Result<(), String>>),
  AutoBackupTick,
}

#[derive(Clone)]
pub struct PersistenceWorker {
  shared: Arc<(Mutex<WorkerQueue>, Condvar)>,
  #[allow(dead_code)]
  writes_completed: Arc<AtomicUsize>,
  #[allow(dead_code)]
  auto_backups_completed: Arc<AtomicUsize>,
}

pub struct PersistenceWorkerState {
  inner: Result<PersistenceWorker, String>,
}

impl PersistenceWorkerState {
  pub fn ready(worker: PersistenceWorker) -> Self {
    Self { inner: Ok(worker) }
  }

  pub fn failed(error: String) -> Self {
    Self { inner: Err(error) }
  }

  pub fn worker(&self) -> Result<&PersistenceWorker, String> {
    self.inner.as_ref().map_err(Clone::clone)
  }

  pub fn shutdown(&self, timeout: Duration) -> Result<(), String> {
    match &self.inner {
      Ok(worker) => worker.shutdown(timeout),
      Err(error) => Err(error.clone()),
    }
  }
}

impl PersistenceWorker {
  pub fn new(store: Store, auto_backup_interval: Duration) -> Result<Self, String> {
    Self::spawn_with_hook(store, auto_backup_interval, None)
  }

  fn spawn_with_hook(
    store: Store,
    auto_backup_interval: Duration,
    before_save_hook: Option<Arc<dyn Fn() + Send + Sync>>,
  ) -> Result<Self, String> {
    let shared = Arc::new((Mutex::new(WorkerQueue::new()), Condvar::new()));
    let writes_completed = Arc::new(AtomicUsize::new(0));
    let auto_backups_completed = Arc::new(AtomicUsize::new(0));

    let worker_shared = Arc::clone(&shared);
    let worker_writes = Arc::clone(&writes_completed);
    let worker_backups = Arc::clone(&auto_backups_completed);

    thread::Builder::new()
      .name("persistence-worker".to_string())
      .spawn(move || {
        worker_loop(
          store,
          auto_backup_interval,
          worker_shared,
          worker_writes,
          worker_backups,
          before_save_hook,
        );
      })
      .map_err(|error| format!("failed to spawn persistence worker thread: {error}"))?;

    Ok(Self {
      shared,
      writes_completed,
      auto_backups_completed,
    })
  }

  fn enqueue_save(&self, data: Value) -> Result<oneshot::Receiver<Result<(), String>>, String> {
    let (reply_tx, reply_rx) = oneshot::channel();
    let (lock, condvar) = &*self.shared;
    let mut queue = lock
      .lock()
      .map_err(|_| "persistence worker lock poisoned".to_string())?;
    if queue.closed {
      return Err("Persistence worker is shutting down".to_string());
    }
    match &mut queue.pending_save {
      Some(pending) => {
        pending.data = data;
        pending.waiters.push(reply_tx);
      }
      None => {
        queue.pending_save = Some(PendingSave {
          data,
          waiters: vec![reply_tx],
        });
      }
    }
    condvar.notify_one();
    Ok(reply_rx)
  }

  fn enqueue_command(&self, command: WorkerCommand, drop_pending_save: bool) -> Result<(), String> {
    let (lock, condvar) = &*self.shared;
    let mut queue = lock
      .lock()
      .map_err(|_| "persistence worker lock poisoned".to_string())?;
    if queue.closed {
      return Err("Persistence worker is shutting down".to_string());
    }
    if drop_pending_save {
      queue.drop_pending_save();
    }
    queue.commands.push_back(command);
    condvar.notify_one();
    Ok(())
  }

  pub async fn load_data(&self) -> Result<Option<Value>, String> {
    let (reply_tx, reply_rx) = oneshot::channel();
    self.enqueue_command(WorkerCommand::LoadData { reply: reply_tx }, false)?;
    reply_rx
      .await
      .map_err(|_| "persistence worker exited before responding".to_string())?
  }

  pub async fn save_data(&self, data: Value) -> Result<(), String> {
    let reply_rx = self.enqueue_save(data)?;
    reply_rx
      .await
      .map_err(|_| "persistence worker exited before saving".to_string())?
  }

  pub async fn create_backup(&self) -> Result<(PathBuf, String), String> {
    let (reply_tx, reply_rx) = oneshot::channel();
    self.enqueue_command(WorkerCommand::CreateBackup { reply: reply_tx }, false)?;
    reply_rx
      .await
      .map_err(|_| "persistence worker exited before creating backup".to_string())?
  }

  pub async fn list_backups(&self) -> Result<Vec<BackupEntry>, String> {
    let (reply_tx, reply_rx) = oneshot::channel();
    self.enqueue_command(WorkerCommand::ListBackups { reply: reply_tx }, false)?;
    reply_rx
      .await
      .map_err(|_| "persistence worker exited before listing backups".to_string())?
  }

  pub async fn restore_backup(&self, filename: String) -> Result<Value, String> {
    let (reply_tx, reply_rx) = oneshot::channel();
    self.enqueue_command(
      WorkerCommand::RestoreBackup {
        filename,
        reply: reply_tx,
      },
      true,
    )?;
    reply_rx
      .await
      .map_err(|_| "persistence worker exited before restoring backup".to_string())?
  }

  pub async fn delete_backup(&self, filename: String) -> Result<(), String> {
    let (reply_tx, reply_rx) = oneshot::channel();
    self.enqueue_command(
      WorkerCommand::DeleteBackup {
        filename,
        reply: reply_tx,
      },
      false,
    )?;
    reply_rx
      .await
      .map_err(|_| "persistence worker exited before deleting backup".to_string())?
  }

  pub async fn auto_backup(&self) -> Result<(), String> {
    let (reply_tx, reply_rx) = oneshot::channel();
    self.enqueue_command(WorkerCommand::AutoBackup { reply: reply_tx }, false)?;
    reply_rx
      .await
      .map_err(|_| "persistence worker exited before running auto backup".to_string())?
  }

  pub fn shutdown(&self, timeout: Duration) -> Result<(), String> {
    let (done_tx, done_rx) = mpsc::channel();
    {
      let (lock, condvar) = &*self.shared;
      let mut queue = lock
        .lock()
        .map_err(|_| "persistence worker lock poisoned".to_string())?;
      if queue.closed {
        return Ok(());
      }
      queue.closed = true;
      queue.shutdown = Some(done_tx);
      condvar.notify_one();
    }

    match done_rx.recv_timeout(timeout) {
      Ok(result) => result,
      Err(mpsc::RecvTimeoutError::Timeout) => {
        Err(format!("persistence worker shutdown timed out after {timeout:?}"))
      }
      Err(mpsc::RecvTimeoutError::Disconnected) => Ok(()),
    }
  }

  #[cfg(test)]
  pub fn writes_completed(&self) -> usize {
    self.writes_completed.load(Ordering::SeqCst)
  }

  #[cfg(test)]
  pub fn auto_backups_completed(&self) -> usize {
    self.auto_backups_completed.load(Ordering::SeqCst)
  }
}

fn worker_loop(
  store: Store,
  auto_backup_interval: Duration,
  shared: Arc<(Mutex<WorkerQueue>, Condvar)>,
  writes_completed: Arc<AtomicUsize>,
  auto_backups_completed: Arc<AtomicUsize>,
  before_save_hook: Option<Arc<dyn Fn() + Send + Sync>>,
) {
  let mut dirty = false;
  let mut next_backup_at: Option<Instant> = None;

  loop {
    let work = {
      let (lock, condvar) = &*shared;
      let mut queue = match lock.lock() {
        Ok(guard) => guard,
        Err(poisoned) => poisoned.into_inner(),
      };

      loop {
        if matches!(queue.commands.front(), Some(WorkerCommand::RestoreBackup { .. })) {
          queue.drop_pending_save();
          if let Some(WorkerCommand::RestoreBackup { filename, reply }) = queue.commands.pop_front()
          {
            break NextWork::RestoreBackup { filename, reply };
          }
        }

        if let Some(pending) = queue.pending_save.take() {
          break NextWork::Save(pending);
        }

        if let Some(command) = queue.commands.pop_front() {
          break NextWork::Command(command);
        }

        if let Some(shutdown_tx) = queue.shutdown.take() {
          break NextWork::Shutdown(shutdown_tx);
        }

        if dirty {
          let deadline = next_backup_at.unwrap_or_else(|| Instant::now() + auto_backup_interval);
          next_backup_at = Some(deadline);
          let remaining = deadline.saturating_duration_since(Instant::now());
          if remaining.is_zero() {
            break NextWork::AutoBackupTick;
          }
          let (guard, timeout_result) = match condvar.wait_timeout(queue, remaining) {
            Ok(result) => result,
            Err(poisoned) => poisoned.into_inner(),
          };
          queue = guard;
          if timeout_result.timed_out()
            && queue.pending_save.is_none()
            && queue.commands.is_empty()
            && queue.shutdown.is_none()
          {
            break NextWork::AutoBackupTick;
          }
        } else {
          queue = match condvar.wait(queue) {
            Ok(guard) => guard,
            Err(poisoned) => poisoned.into_inner(),
          };
        }
      }
    };

    match work {
      NextWork::RestoreBackup { filename, reply } => {
        let result = store.restore_backup(&filename);
        if result.is_ok() {
          dirty = true;
          if next_backup_at.is_none() {
            next_backup_at = Some(Instant::now() + auto_backup_interval);
          }
        }
        let _ = reply.send(result);
      }
      NextWork::Save(pending) => {
        if let Some(hook) = &before_save_hook {
          hook();
        }
        let result = store.save_raw(&pending.data);
        if result.is_ok() {
          writes_completed.fetch_add(1, Ordering::SeqCst);
          dirty = true;
          if next_backup_at.is_none() {
            next_backup_at = Some(Instant::now() + auto_backup_interval);
          }
        }
        for waiter in pending.waiters {
          let _ = waiter.send(result.clone());
        }
      }
      NextWork::Command(command) => match command {
        WorkerCommand::LoadData { reply } => {
          let _ = reply.send(store.load_raw());
        }
        WorkerCommand::CreateBackup { reply } => {
          let _ = reply.send(store.create_backup());
        }
        WorkerCommand::ListBackups { reply } => {
          let _ = reply.send(store.list_backups());
        }
        WorkerCommand::RestoreBackup { filename, reply } => {
          let result = store.restore_backup(&filename);
          if result.is_ok() {
            dirty = true;
            if next_backup_at.is_none() {
              next_backup_at = Some(Instant::now() + auto_backup_interval);
            }
          }
          let _ = reply.send(result);
        }
        WorkerCommand::DeleteBackup { filename, reply } => {
          let _ = reply.send(store.delete_backup(&filename));
        }
        WorkerCommand::AutoBackup { reply } => {
          let result = store.auto_backup();
          if result.is_ok() {
            auto_backups_completed.fetch_add(1, Ordering::SeqCst);
            dirty = false;
            next_backup_at = None;
          }
          let _ = reply.send(result);
        }
      },
      NextWork::AutoBackupTick => {
        if dirty {
          match store.auto_backup() {
            Ok(()) => {
              auto_backups_completed.fetch_add(1, Ordering::SeqCst);
              dirty = false;
              next_backup_at = None;
            }
            Err(error) => {
              eprintln!("AcademiaTrack automatic backup failed: {error}");
              next_backup_at = Some(Instant::now() + auto_backup_interval);
            }
          }
        }
      }
      NextWork::Shutdown(shutdown_tx) => {
        let mut shutdown_result = Ok(());
        if dirty {
          match store.auto_backup() {
            Ok(()) => {
              auto_backups_completed.fetch_add(1, Ordering::SeqCst);
            }
            Err(error) => {
              eprintln!("AcademiaTrack final automatic backup failed during shutdown: {error}");
              shutdown_result = Err(error);
            }
          }
        }
        store.release_desktop_session();
        let _ = shutdown_tx.send(shutdown_result);
        break;
      }
    }
  }
}

#[cfg(test)]
mod tests {
  use super::*;
  use serde_json::json;
  use std::fs;
  use std::sync::Barrier;

  struct TestDir(PathBuf);

  impl TestDir {
    fn new(name: &str) -> Self {
      let unique = format!(
        "academiatrack-worker-{name}-{}-{}",
        std::process::id(),
        std::time::SystemTime::now()
          .duration_since(std::time::UNIX_EPOCH)
          .unwrap()
          .as_nanos()
      );
      let path = std::env::temp_dir().join(unique);
      fs::create_dir_all(&path).unwrap();
      Self(path)
    }

    fn store(&self) -> Store {
      Store::open(&self.0).unwrap()
    }
  }

  impl Drop for TestDir {
    fn drop(&mut self) {
      let _ = fs::remove_dir_all(&self.0);
    }
  }

  fn doc(version_tag: usize) -> Value {
    json!({
      "version": 3,
      "applications": [
        {
          "id": format!("app-{version_tag}"),
          "universityName": format!("University {version_tag}"),
          "programName": "CS PhD"
        }
      ]
    })
  }

  #[test]
  fn rapid_saves_coalesce_and_persist_only_latest_payload() {
    let dir = TestDir::new("coalesce");
    let store = dir.store();

    // Pause only on the very first save so saves 2..=10 accumulate in the
    // coalescing slot while save 1 is in flight.
    let first_write_started = Arc::new(Barrier::new(2));
    let allow_first_write = Arc::new(Barrier::new(2));
    let hook_calls = Arc::new(AtomicUsize::new(0));

    let started_clone = Arc::clone(&first_write_started);
    let allow_clone = Arc::clone(&allow_first_write);
    let calls_clone = Arc::clone(&hook_calls);

    let worker = PersistenceWorker::spawn_with_hook(
      store,
      Duration::from_secs(300),
      Some(Arc::new(move || {
        if calls_clone.fetch_add(1, Ordering::SeqCst) == 0 {
          started_clone.wait();
          allow_clone.wait();
        }
      })),
    )
    .unwrap();

    let rx_first = worker.enqueue_save(doc(1)).unwrap();
    // Wait until save #1 is actively running in the worker thread.
    first_write_started.wait();

    // Submit 9 rapid subsequent saves while save #1 is paused.
    let mut burst_rxs = Vec::new();
    for i in 2..=10 {
      burst_rxs.push(worker.enqueue_save(doc(i)).unwrap());
    }

    // Resume save #1; saves 2..=10 should coalesce into a single write of doc(10).
    allow_first_write.wait();

    tauri::async_runtime::block_on(async {
      rx_first.await.unwrap().unwrap();
      for rx in burst_rxs {
        rx.await.unwrap().unwrap();
      }
      let persisted = worker.load_data().await.unwrap().unwrap();
      assert_eq!(persisted, doc(10));
    });

    // Save #1 + 1 coalesced write for saves 2..=10 = 2 total disk writes for 10 submissions.
    assert_eq!(worker.writes_completed(), 2);
    worker.shutdown(DEFAULT_SHUTDOWN_TIMEOUT).unwrap();
  }

  #[test]
  fn restore_backup_drops_stale_queued_save() {
    let dir = TestDir::new("restore");
    let store = dir.store();

    let backup_payload = doc(100);
    store.save_raw(&backup_payload).unwrap();
    let (backup_path, _) = store.create_backup().unwrap();
    let backup_filename = backup_path
      .file_name()
      .unwrap()
      .to_string_lossy()
      .into_owned();

    let first_write_started = Arc::new(Barrier::new(2));
    let allow_first_write = Arc::new(Barrier::new(2));
    let hook_calls = Arc::new(AtomicUsize::new(0));

    let started_clone = Arc::clone(&first_write_started);
    let allow_clone = Arc::clone(&allow_first_write);
    let calls_clone = Arc::clone(&hook_calls);

    let worker = PersistenceWorker::spawn_with_hook(
      store,
      Duration::from_secs(300),
      Some(Arc::new(move || {
        if calls_clone.fetch_add(1, Ordering::SeqCst) == 0 {
          started_clone.wait();
          allow_clone.wait();
        }
      })),
    )
    .unwrap();

    // Trigger an in-flight save, then queue a stale save, then request restore_backup.
    let rx_in_flight = worker.enqueue_save(doc(1)).unwrap();
    first_write_started.wait();

    let rx_stale = worker.enqueue_save(doc(999)).unwrap();

    let (restore_tx, restore_rx) = oneshot::channel();
    worker
      .enqueue_command(
        WorkerCommand::RestoreBackup {
          filename: backup_filename,
          reply: restore_tx,
        },
        true,
      )
      .unwrap();

    allow_first_write.wait();

    tauri::async_runtime::block_on(async {
      rx_in_flight.await.unwrap().unwrap();
      // Stale waiter resolves cleanly instead of hanging.
      rx_stale.await.unwrap().unwrap();
      let restored = restore_rx.await.unwrap().unwrap();
      assert_eq!(restored, backup_payload);

      let on_disk = worker.load_data().await.unwrap().unwrap();
      assert_eq!(on_disk, backup_payload);
    });

    // Only the initial in-flight save ran; the stale queued save was dropped.
    assert_eq!(worker.writes_completed(), 1);
    worker.shutdown(DEFAULT_SHUTDOWN_TIMEOUT).unwrap();
  }

  #[test]
  fn shutdown_flushes_pending_write_updates_auto_backup_and_releases_desktop_lock() {
    let dir = TestDir::new("shutdown");
    let store = dir.store();
    store.acquire_desktop_session().unwrap();
    assert!(dir.0.join("desktop.lock").exists());

    let worker = PersistenceWorker::new(store, Duration::from_secs(300)).unwrap();

    let final_payload = doc(42);
    let rx = worker.enqueue_save(final_payload.clone()).unwrap();

    // Immediately shut down while the save may still be pending.
    worker.shutdown(DEFAULT_SHUTDOWN_TIMEOUT).unwrap();

    tauri::async_runtime::block_on(async {
      rx.await.unwrap().unwrap();
    });

    // Verify data.json was flushed.
    let data_bytes = fs::read_to_string(dir.0.join("data.json")).unwrap();
    let data_json: Value = serde_json::from_str(&data_bytes).unwrap();
    assert_eq!(data_json, final_payload);

    // Verify .backup/auto-backup.json was refreshed.
    let backup_bytes = fs::read_to_string(dir.0.join(".backup").join("auto-backup.json")).unwrap();
    let backup_json: Value = serde_json::from_str(&backup_bytes).unwrap();
    assert_eq!(backup_json, final_payload);

    // Verify desktop.lock was released.
    assert!(!dir.0.join("desktop.lock").exists());
  }

  #[test]
  fn periodic_auto_backup_runs_only_when_dirty() {
    let dir = TestDir::new("periodic-backup");
    let store = dir.store();
    let worker = PersistenceWorker::new(store, Duration::from_millis(50)).unwrap();

    // Clean state: wait > 2 intervals and verify no auto-backup runs.
    thread::sleep(Duration::from_millis(120));
    assert_eq!(worker.auto_backups_completed(), 0);
    assert!(!dir.0.join(".backup").join("auto-backup.json").exists());

    // Save once: marks dirty, timer should run auto-backup once and clear dirty flag.
    tauri::async_runtime::block_on(async {
      worker.save_data(doc(7)).await.unwrap();
    });

    thread::sleep(Duration::from_millis(180));
    assert_eq!(worker.auto_backups_completed(), 1);
    assert!(dir.0.join(".backup").join("auto-backup.json").exists());

    // Wait again with no further writes: count should stay at 1.
    thread::sleep(Duration::from_millis(120));
    assert_eq!(worker.auto_backups_completed(), 1);

    worker.shutdown(DEFAULT_SHUTDOWN_TIMEOUT).unwrap();
  }

  #[test]
  fn benchmark_burst_dispatch_latency_and_write_reduction() {
    let burst_size = 50usize;

    // Baseline: synchronous sequential save_raw calls (blocking caller thread).
    let sync_dir = TestDir::new("bench-sync");
    let sync_store = sync_dir.store();
    let sync_start = Instant::now();
    for i in 0..burst_size {
      sync_store.save_raw(&doc(i)).unwrap();
    }
    let sync_blocking_time = sync_start.elapsed();

    // Worker: non-blocking enqueue from caller thread with coalescing.
    let worker_dir = TestDir::new("bench-worker");
    let worker = PersistenceWorker::new(worker_dir.store(), Duration::from_secs(300)).unwrap();
    let enqueue_start = Instant::now();
    let mut rxs = Vec::with_capacity(burst_size);
    for i in 0..burst_size {
      rxs.push(worker.enqueue_save(doc(i)).unwrap());
    }
    let caller_enqueue_time = enqueue_start.elapsed();

    tauri::async_runtime::block_on(async {
      for rx in rxs {
        rx.await.unwrap().unwrap();
      }
      let persisted = worker.load_data().await.unwrap().unwrap();
      assert_eq!(persisted, doc(burst_size - 1));
    });

    let worker_writes = worker.writes_completed();
    assert!(
      worker_writes < burst_size,
      "expected coalescing to reduce disk writes below {burst_size}, got {worker_writes}"
    );
    eprintln!(
      "[benchmark] burst={burst_size}: sync_blocking={sync_blocking_time:?} ({burst_size} writes), \
       worker_enqueue={caller_enqueue_time:?} ({worker_writes} writes)"
    );
    worker.shutdown(DEFAULT_SHUTDOWN_TIMEOUT).unwrap();
  }
}
