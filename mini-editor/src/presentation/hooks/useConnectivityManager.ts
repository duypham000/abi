/**
 * useConnectivityManager — mounts once at app root.
 *
 * Responsibilities:
 * 1. Polls health endpoint every 15 s when offline/connection-lost.
 * 2. On server recovery → transitions to "reconnecting".
 * 3. In "reconnecting" state → replays outbox, triggers git workspace sync,
 *    then marks back "online".
 */

import { useEffect, useRef, useState } from "react";
import { useDispatch, useSelector } from "react-redux";
import type { AppDispatch } from "@/presentation/store";
import {
  selectConnectivity,
  startReconnecting,
  backOnline,
  connectionLost,
} from "@/presentation/store/appSlice";
import { pingServer } from "@/infrastructure/api/sessionBootstrap";
import { replayOutbox } from "@/infrastructure/tauri/syncEngine";
import { isTauri } from "@/infrastructure/tauri/sqliteDb";
import {
  getLastHiddenAt,
  isMainWindow,
  isWindowActive,
  subscribeMainWindowVisibility,
} from "@/infrastructure/tauri/windowLifecycle";
import { cacheDoc } from "@/infrastructure/tauri/docCacheService";
import { syncFoldersWithServer } from "@/infrastructure/tauri/folderService";
import { syncNodesWithServer } from "@/infrastructure/tauri/nodeCacheService";
import { githubApi } from "@/infrastructure/api/githubApi";
import { docsApi } from "@/infrastructure/api/docsApi";

const HEALTH_POLL_INTERVAL_MS = 15_000;
const ONLINE_RECHECK_MS = 60_000; // recheck even when online (detect silent disconnect)
const WAKE_RECHECK_MIN_HIDDEN_MS = 30_000;

export function useConnectivityManager() {
  const dispatch = useDispatch<AppDispatch>();
  const connectivity = useSelector(selectConnectivity);
  const pollingRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const syncRunning = useRef(false);
  const [windowActive, setWindowActive] = useState<boolean>(() => isWindowActive());
  const isMain = isMainWindow();

  // Track main window hide/show so background polling pauses while in tray
  useEffect(() => {
    if (!isMain) return undefined;
    return subscribeMainWindowVisibility((visible) => {
      setWindowActive(visible);
      if (visible) {
        const hiddenAt = getLastHiddenAt();
        const hiddenDuration = hiddenAt ? Date.now() - hiddenAt : 0;
        if (hiddenDuration >= WAKE_RECHECK_MIN_HIDDEN_MS) {
          void pingServer(4000).then((alive) => {
            if (alive && (connectivity === "offline" || connectivity === "connection-lost")) {
              dispatch(startReconnecting());
            } else if (!alive && connectivity === "online") {
              dispatch(connectionLost());
            }
          });
        }
      }
    });
  }, [isMain, connectivity, dispatch]);

  // ── 1. Health polling (main window only, paused while hidden in tray) ─────

  useEffect(() => {
    const clearPoll = () => {
      if (pollingRef.current) {
        clearInterval(pollingRef.current);
        pollingRef.current = null;
      }
    };

    if (!isMain || !windowActive) {
      clearPoll();
      return clearPoll;
    }

    if (connectivity === "offline" || connectivity === "connection-lost") {
      // Fast polling while disconnected
      clearPoll();
      pollingRef.current = setInterval(async () => {
        const alive = await pingServer();
        if (alive) {
          dispatch(startReconnecting());
        }
      }, HEALTH_POLL_INTERVAL_MS);
    } else if (connectivity === "online") {
      // Slow polling while online — detect silent disconnect
      clearPoll();
      pollingRef.current = setInterval(async () => {
        let alive = await pingServer(5000);
        if (!alive) {
          alive = await pingServer(5000);
        }
        if (!alive) {
          dispatch(connectionLost());
        }
      }, ONLINE_RECHECK_MS);
    } else {
      // "reconnecting" — stop polling while sync is running
      clearPoll();
    }

    return clearPoll;
  }, [isMain, windowActive, connectivity, dispatch]);

  // ── 2. Reconnect → sync pipeline ──────────────────────────────────────────

  useEffect(() => {
    if (connectivity !== "reconnecting") return;
    if (syncRunning.current) return;

    let cancelled = false;
    syncRunning.current = true;

    (async () => {
      try {
        // Step 1: Replay local outbox (push offline changes to backend)
        if (isTauri()) {
          await replayOutbox();
        }

        if (cancelled) return;

        // Step 2: Invalidate doc cache so fresh data loads from server
        dispatch(docsApi.util.invalidateTags(["Doc"]));

        // Step 3: Pull latest git changes and sync workspace → DB
        // These are fire-and-forget — don't block returning to online state
        try {
          await dispatch(
            githubApi.endpoints.pullRepo.initiate({} as any)
          );
        } catch {
          // Not fatal — user may not have git configured
        }

        try {
          await dispatch(
            githubApi.endpoints.syncWorkspace.initiate()
          );
        } catch {
          // Not fatal
        }

        // Step 4: Pull updated docs from backend DB into local SQLite cache
        if (isTauri()) {
          try {
            const pullRes = await dispatch(
              docsApi.endpoints.syncPullRemote.initiate(undefined, { forceRefetch: true })
            ).unwrap();
            if (pullRes?.items && Array.isArray(pullRes.items)) {
              for (const doc of pullRes.items) {
                await cacheDoc(doc);
              }
            }
            await syncFoldersWithServer().catch(() => {});
            await syncNodesWithServer().catch(() => {});
            dispatch(docsApi.util.invalidateTags(["Doc"]));
          } catch {
            // Not fatal
          }
        }
      } catch (err) {
        console.warn("[ConnectivityManager] Sync error during reconnect:", err);
      } finally {
        syncRunning.current = false;
        if (!cancelled) {
          dispatch(backOnline());
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [connectivity, dispatch]);
}

