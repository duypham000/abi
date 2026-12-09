/**
 * Cross-window App-Lifecycle Sync Bridge.
 *
 * Connects frontend windows to the always-alive Rust `AppSyncCoordinator`:
 * - Single-writer sync lease (`tryAcquireSyncLease` / `releaseSyncLease`)
 * - Canonical app-level progress (`publishSyncProgress` / `getAppSyncProgress` / `subscribeAppSyncProgress`)
 * - Cross-window SQLite cache invalidation (`broadcastCacheInvalidation` / `subscribeCacheInvalidation`)
 * - App-lifecycle background ticker (`subscribeAppSyncTick`)
 *
 * Falls back gracefully to an in-memory lease + `BroadcastChannel` on Web/Mobile.
 */

import { isTauri } from "./sqliteDb";
import { getCurrentWindowLabel } from "./windowLifecycle";

export const SYNC_PROGRESS_EVENT = "tomo:sync-progress";
export const CACHE_UPDATED_EVENT = "tomo:cache-updated";
export const APP_SYNC_TICK_EVENT = "tomo:app-sync-tick";

export interface AppSyncProgressSnapshot {
  active: boolean;
  total: number;
  completed: number;
  currentLabel: string;
  lastCompletedAt: number | null;
  ownerWindow?: string | null;
  appBootId?: string | null;
}

export interface CacheUpdatedPayload {
  keys: string[];
  sourceWindow: string;
  timestamp: number;
}

export interface AppSyncTickPayload {
  reason: string;
  timestamp: number;
}

type ProgressListener = (snapshot: AppSyncProgressSnapshot) => void;
type CacheListener = (payload: CacheUpdatedPayload) => void;
type TickListener = (payload: AppSyncTickPayload) => void;

const progressListeners = new Set<ProgressListener>();
const cacheListeners = new Set<CacheListener>();
const tickListeners = new Set<TickListener>();

let eventsInitialized = false;
let webChannel: BroadcastChannel | null = null;
let webLeaseOwner: string | null = null;
let webLeaseExpiresAt = 0;
let webLastSnapshot: AppSyncProgressSnapshot = {
  active: false,
  total: 0,
  completed: 0,
  currentLabel: "",
  lastCompletedAt: null,
  ownerWindow: null,
  appBootId: "web",
};

function getWebChannel(): BroadcastChannel | null {
  if (typeof window === "undefined" || typeof BroadcastChannel === "undefined") {
    return null;
  }
  if (!webChannel) {
    webChannel = new BroadcastChannel("tomo-app-sync");
    webChannel.onmessage = (ev: MessageEvent<{ type: string; payload: unknown }>) => {
      const msg = ev.data;
      if (!msg || typeof msg !== "object") return;
      if (msg.type === SYNC_PROGRESS_EVENT) {
        const snap = msg.payload as AppSyncProgressSnapshot;
        webLastSnapshot = snap;
        for (const cb of Array.from(progressListeners)) {
          try { cb(snap); } catch { /* isolate */ }
        }
      } else if (msg.type === CACHE_UPDATED_EVENT) {
        const payload = msg.payload as CacheUpdatedPayload;
        for (const cb of Array.from(cacheListeners)) {
          try { cb(payload); } catch { /* isolate */ }
        }
      } else if (msg.type === APP_SYNC_TICK_EVENT) {
        const payload = msg.payload as AppSyncTickPayload;
        for (const cb of Array.from(tickListeners)) {
          try { cb(payload); } catch { /* isolate */ }
        }
      }
    };
  }
  return webChannel;
}

function ensureEventSubscriptions(): void {
  if (eventsInitialized || typeof window === "undefined") return;
  eventsInitialized = true;

  if (isTauri()) {
    void import("@tauri-apps/api/event")
      .then(({ listen }) => {
        void listen<AppSyncProgressSnapshot>(SYNC_PROGRESS_EVENT, (event) => {
          const snap = event.payload;
          if (!snap) return;
          for (const cb of Array.from(progressListeners)) {
            try { cb(snap); } catch { /* isolate */ }
          }
        });
        void listen<CacheUpdatedPayload>(CACHE_UPDATED_EVENT, (event) => {
          const payload = event.payload;
          if (!payload || !Array.isArray(payload.keys)) return;
          for (const cb of Array.from(cacheListeners)) {
            try { cb(payload); } catch { /* isolate */ }
          }
        });
        void listen<AppSyncTickPayload>(APP_SYNC_TICK_EVENT, (event) => {
          const payload = event.payload ?? { reason: "app-ticker", timestamp: Date.now() };
          for (const cb of Array.from(tickListeners)) {
            try { cb(payload); } catch { /* isolate */ }
          }
        });
      })
      .catch(() => {
        // non-fatal
      });
  } else {
    getWebChannel();
  }
}

export async function tryAcquireSyncLease(force = false): Promise<boolean> {
  const windowLabel = getCurrentWindowLabel();
  if (isTauri()) {
    try {
      const { invoke } = await import("@tauri-apps/api/core");
      return await invoke<boolean>("sync_try_acquire_lease", {
        windowLabel,
        force,
      });
    } catch {
      return true;
    }
  }

  const now = Date.now();
  if (webLeaseOwner && webLeaseExpiresAt > now && webLeaseOwner !== windowLabel && !force) {
    return false;
  }
  webLeaseOwner = windowLabel;
  webLeaseExpiresAt = now + 30_000;
  return true;
}

export async function releaseSyncLease(): Promise<void> {
  const windowLabel = getCurrentWindowLabel();
  if (isTauri()) {
    try {
      const { invoke } = await import("@tauri-apps/api/core");
      await invoke("sync_release_lease", { windowLabel });
    } catch {
      // ignore
    }
    return;
  }

  if (webLeaseOwner === windowLabel) {
    webLeaseOwner = null;
    webLeaseExpiresAt = 0;
  }
}

export async function publishSyncProgress(
  snapshot: AppSyncProgressSnapshot
): Promise<void> {
  const payload: AppSyncProgressSnapshot = {
    ...snapshot,
    ownerWindow: snapshot.ownerWindow ?? getCurrentWindowLabel(),
  };

  if (isTauri()) {
    try {
      const { invoke } = await import("@tauri-apps/api/core");
      await invoke("sync_publish_progress", { snapshot: payload });
    } catch {
      // fallback to local listeners if command unavailable
      for (const cb of Array.from(progressListeners)) {
        try { cb(payload); } catch { /* isolate */ }
      }
    }
    return;
  }

  webLastSnapshot = payload;
  getWebChannel()?.postMessage({ type: SYNC_PROGRESS_EVENT, payload });
  for (const cb of Array.from(progressListeners)) {
    try { cb(payload); } catch { /* isolate */ }
  }
}

export async function getAppSyncProgress(): Promise<AppSyncProgressSnapshot | null> {
  if (isTauri()) {
    try {
      const { invoke } = await import("@tauri-apps/api/core");
      return await invoke<AppSyncProgressSnapshot>("sync_get_progress");
    } catch {
      return null;
    }
  }
  return webLastSnapshot;
}

export async function broadcastCacheInvalidation(keys: string[]): Promise<void> {
  if (keys.length === 0) return;
  const sourceWindow = getCurrentWindowLabel();

  if (isTauri()) {
    try {
      const { invoke } = await import("@tauri-apps/api/core");
      await invoke("sync_broadcast_cache_invalidation", {
        keys,
        sourceWindow,
      });
    } catch {
      // non-fatal
    }
    return;
  }

  getWebChannel()?.postMessage({
    type: CACHE_UPDATED_EVENT,
    payload: {
      keys,
      sourceWindow,
      timestamp: Date.now(),
    } satisfies CacheUpdatedPayload,
  });
}

export function subscribeAppSyncProgress(listener: ProgressListener): () => void {
  ensureEventSubscriptions();
  progressListeners.add(listener);
  return () => {
    progressListeners.delete(listener);
  };
}

export function subscribeCacheInvalidation(listener: CacheListener): () => void {
  ensureEventSubscriptions();
  cacheListeners.add(listener);
  return () => {
    cacheListeners.delete(listener);
  };
}

export function subscribeAppSyncTick(listener: TickListener): () => void {
  ensureEventSubscriptions();
  tickListeners.add(listener);
  return () => {
    tickListeners.delete(listener);
  };
}
