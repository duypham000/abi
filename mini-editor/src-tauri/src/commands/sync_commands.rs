//! App-lifecycle sync coordinator — owned by the always-alive Rust process.
//!
//! Responsibilities:
//! 1. Single-writer lease (`sync_try_acquire_lease` / `sync_release_lease`) so
//!    across `splash`, `main`, `doc-popup-*`, `panel-popup-*`, and `search-overlay`
//!    at most ONE window runs network sync/preload at any given time.
//! 2. Canonical app-level `PreloadProgressSnapshot` shared across all windows
//!    via `sync_get_progress` and `"tomo:sync-progress"` broadcasts.
//! 3. Cross-window SQLite cache invalidation bus (`"tomo:cache-updated"`).
//! 4. App-lifecycle periodic ticker (`spawn_app_sync_ticker`) emitting
//!    `"tomo:app-sync-tick"` to a single elected window every 5 minutes.

use serde::{Deserialize, Serialize};
use std::sync::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Emitter, Manager, State};

const LEASE_TTL_MS: u64 = 30_000;

fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PreloadProgressSnapshot {
    pub active: bool,
    pub total: u32,
    pub completed: u32,
    pub current_label: String,
    pub last_completed_at: Option<u64>,
    #[serde(default)]
    pub owner_window: Option<String>,
    #[serde(default)]
    pub app_boot_id: Option<String>,
}

impl PreloadProgressSnapshot {
    fn idle(boot_id: &str) -> Self {
        Self {
            active: false,
            total: 0,
            completed: 0,
            current_label: String::new(),
            last_completed_at: None,
            owner_window: None,
            app_boot_id: Some(boot_id.to_string()),
        }
    }
}

#[derive(Debug, Clone)]
struct SyncLease {
    owner_window: String,
    expires_at_ms: u64,
}

struct AppSyncState {
    app_boot_id: String,
    lease: Option<SyncLease>,
    progress: PreloadProgressSnapshot,
}

pub struct AppSyncCoordinator {
    inner: Mutex<AppSyncState>,
}

impl AppSyncCoordinator {
    pub fn new() -> Self {
        let boot_id = uuid::Uuid::new_v4().to_string();
        let progress = PreloadProgressSnapshot::idle(&boot_id);
        Self {
            inner: Mutex::new(AppSyncState {
                app_boot_id: boot_id,
                lease: None,
                progress,
            }),
        }
    }
}

impl Default for AppSyncCoordinator {
    fn default() -> Self {
        Self::new()
    }
}

/// Attempt to acquire the app-wide single-writer sync lease for `window_label`.
/// Returns `true` if acquired (or already owned by the same window), `false` if
/// another window currently holds an unexpired lease (unless `force == Some(true)`).
#[tauri::command]
pub fn sync_try_acquire_lease(
    state: State<'_, AppSyncCoordinator>,
    window_label: String,
    force: Option<bool>,
) -> bool {
    let now = now_ms();
    let force_take = force.unwrap_or(false);
    let Ok(mut guard) = state.inner.lock() else {
        return false;
    };

    if let Some(ref existing) = guard.lease {
        if existing.expires_at_ms > now && existing.owner_window != window_label && !force_take {
            return false;
        }
    }

    guard.lease = Some(SyncLease {
        owner_window: window_label,
        expires_at_ms: now.saturating_add(LEASE_TTL_MS),
    });
    true
}

/// Release the app-wide sync lease held by `window_label`.
#[tauri::command]
pub fn sync_release_lease(state: State<'_, AppSyncCoordinator>, window_label: String) {
    if let Ok(mut guard) = state.inner.lock() {
        if guard
            .lease
            .as_ref()
            .is_some_and(|l| l.owner_window == window_label)
        {
            guard.lease = None;
        }
    }
}

/// Publish updated app-level sync progress, refresh the lease TTL while active,
/// and broadcast `"tomo:sync-progress"` to every open window.
#[tauri::command]
pub fn sync_publish_progress(
    app: AppHandle,
    state: State<'_, AppSyncCoordinator>,
    mut snapshot: PreloadProgressSnapshot,
) {
    let now = now_ms();
    let emitted = {
        let Ok(mut guard) = state.inner.lock() else {
            return;
        };
        snapshot.app_boot_id = Some(guard.app_boot_id.clone());

        if snapshot.active {
            if let Some(ref owner) = snapshot.owner_window {
                guard.lease = Some(SyncLease {
                    owner_window: owner.clone(),
                    expires_at_ms: now.saturating_add(LEASE_TTL_MS),
                });
            }
        }
        guard.progress = snapshot.clone();
        snapshot
    };

    let _ = app.emit("tomo:sync-progress", &emitted);
}

/// Return the current canonical app-level sync progress snapshot.
#[tauri::command]
pub fn sync_get_progress(state: State<'_, AppSyncCoordinator>) -> PreloadProgressSnapshot {
    let Ok(guard) = state.inner.lock() else {
        return PreloadProgressSnapshot::idle("unknown");
    };
    guard.progress.clone()
}

/// Broadcast a coalesced list of updated SQLite `resource_cache` keys to all
/// windows so their L1 in-memory mirrors stay coherent without extra HTTP calls.
#[tauri::command]
pub fn sync_broadcast_cache_invalidation(
    app: AppHandle,
    keys: Vec<String>,
    source_window: String,
) {
    if keys.is_empty() {
        return;
    }
    let _ = app.emit(
        "tomo:cache-updated",
        serde_json::json!({
            "keys": keys,
            "sourceWindow": source_window,
            "timestamp": now_ms(),
        }),
    );
}

/// Background app-lifecycle ticker (desktop only).
/// Every 5 minutes, elects a single live window (preferring `main`, falling back
/// to any non-splash/login window) and emits `"tomo:app-sync-tick"` so stale
/// SQLite caches stay warm throughout the app's lifetime even while `main` is
/// hidden in the system tray.
#[cfg(desktop)]
pub fn spawn_app_sync_ticker(app: AppHandle) {
    std::thread::spawn(move || {
        let interval = std::time::Duration::from_secs(300);
        loop {
            std::thread::sleep(interval);

            let elected = app.get_webview_window("main").or_else(|| {
                app.webview_windows()
                    .into_iter()
                    .find(|(label, _)| label != "splash" && label != "login")
                    .map(|(_, w)| w)
            });

            if let Some(target) = elected {
                let _ = target.emit(
                    "tomo:app-sync-tick",
                    serde_json::json!({
                        "reason": "app-ticker",
                        "timestamp": now_ms(),
                    }),
                );
            }
        }
    });
}
