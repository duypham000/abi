import { useEffect, useState, Suspense } from "react";
import { invoke } from "@tauri-apps/api/core";
import { store } from "@/presentation/store";
import { setUser, LOCAL_USER, decodeUser } from "@/presentation/store/authSlice";
import { setOnline, syncPreloadSnapshot } from "@/presentation/store/appSlice";
import type { AuthUser, UserDto } from "@/core/interfaces/auth";
import {
  getLastAuthedUser,
  hydrateFromStorage,
} from "@/presentation/features/bootstrap/hydrate";
import * as authBridge from "@/infrastructure/tauri/authBridge";
import { registerShortcut } from "@/infrastructure/tauri/shortcutService";
import {
  getAppSyncProgress,
  subscribeAppSyncProgress,
  subscribeAppSyncTick,
  type AppSyncProgressSnapshot,
} from "@/infrastructure/tauri/appSyncBridge";
import {
  getCachedResourceSync,
  initResourceCacheSync,
  RESOURCE_CACHE_KEYS,
} from "@/infrastructure/tauri/resourceCacheService";
import {
  isMainWindow,
  subscribeMainWindowVisibility,
} from "@/infrastructure/tauri/windowLifecycle";
import { ensureAppResourcesFresh } from "@/infrastructure/preload/workspacePreloader";
import { Loading } from "@/presentation/components/ui/Loading/Loading";
import App from "@/App";

const isTauri = () => typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

function mergeWithCachedProfile(decoded: AuthUser): AuthUser {
  const cachedMe = getCachedResourceSync<UserDto>(RESOURCE_CACHE_KEYS.AUTH_ME);
  if (cachedMe?.data && cachedMe.data.email === decoded.email) {
    return {
      ...decoded,
      username: cachedMe.data.username || decoded.username,
      fullName: cachedMe.data.fullName ?? cachedMe.data.full_name,
      createdAt: cachedMe.data.createdAt ?? cachedMe.data.createdDate,
      active: cachedMe.data.active,
    };
  }
  return decoded;
}

export default function MainGate() {
  const [bootReady, setBootReady] = useState(false);

  useEffect(() => {
    let active = true;

    const bootstrap = async () => {
      // 0. Enable cross-window SQLite cache coherency immediately
      initResourceCacheSync();

      // 1. Run local SQLite hydration, Rust sync progress probe, and in-memory
      //    access token peek in parallel (zero network I/O on the critical path).
      const [, liveProgress, peekedToken] = await Promise.all([
        hydrateFromStorage(),
        getAppSyncProgress(),
        authBridge.peekAccessToken(),
      ]);
      if (!active) return;

      // Hydrate canonical app-level preload progress from Rust (fallback SQLite)
      const persistedProgress = getCachedResourceSync<AppSyncProgressSnapshot>(
        RESOURCE_CACHE_KEYS.SYNC_PROGRESS_SNAPSHOT
      )?.data;
      const initialProgress =
        liveProgress && (liveProgress.active || liveProgress.lastCompletedAt)
          ? liveProgress
          : persistedProgress;
      if (initialProgress) {
        store.dispatch(
          syncPreloadSnapshot({
            active: initialProgress.active,
            total: initialProgress.total,
            completed: initialProgress.completed,
            currentLabel: initialProgress.currentLabel,
            lastCompletedAt: initialProgress.lastCompletedAt,
          })
        );
      }

      let resolvedRealUser = false;

      // 2. Check cached in-memory access token (Tauri) or localStorage token (Web)
      if (peekedToken && peekedToken !== "local-standalone-token") {
        const realUser = decodeUser(peekedToken);
        if (realUser) {
          store.dispatch(setUser(mergeWithCachedProfile(realUser)));
          resolvedRealUser = true;
        }
      }

      // 3. In Tauri, if memory token is null (e.g. cold start / Android / autostart),
      //    check whether OS keyring holds a refresh token so we don't fall back to LOCAL_USER.
      if (!resolvedRealUser && isTauri()) {
        const hasSession = await authBridge.isAuthenticated();
        if (hasSession) {
          const cachedUser = await getLastAuthedUser();
          if (cachedUser) {
            store.dispatch(setUser(cachedUser));
            resolvedRealUser = true;
          }
          // Refresh live token in background so API calls have a fresh Bearer token
          void authBridge.getAccessToken().then((freshToken) => {
            if (!active || !freshToken || freshToken === "local-standalone-token") return;
            const decoded = decodeUser(freshToken);
            if (decoded) {
              store.dispatch(setUser(mergeWithCachedProfile(decoded)));
              void ensureAppResourcesFresh({ reason: "auth-changed", forceRemote: true });
            }
          });
        }
      }

      if (!resolvedRealUser) {
        const current = store.getState().auth.user;
        if (!current) {
          store.dispatch(setUser(LOCAL_USER));
        } else if (isTauri()) {
          const hasSession = await authBridge.isAuthenticated();
          if (!hasSession && current.email !== "local@device") {
            store.dispatch(setUser(LOCAL_USER));
          }
        }
      }

      store.dispatch(setOnline(true));
      if (active) {
        setBootReady(true);
      }
    };

    void bootstrap();

    const unlistenAuth = authBridge.onAuthChanged(() => {
      void (async () => {
        const token = await authBridge.peekAccessToken();
        if (token && token !== "local-standalone-token") {
          const decoded = decodeUser(token);
          if (decoded) {
            store.dispatch(setUser(mergeWithCachedProfile(decoded)));
            void ensureAppResourcesFresh({ reason: "auth-changed", forceRemote: true });
            return;
          }
        }
        const hasSession = await authBridge.isAuthenticated();
        if (hasSession) {
          const fresh = await authBridge.getAccessToken();
          if (fresh && fresh !== "local-standalone-token") {
            const decoded = decodeUser(fresh);
            if (decoded) {
              store.dispatch(setUser(mergeWithCachedProfile(decoded)));
              void ensureAppResourcesFresh({ reason: "auth-changed", forceRemote: true });
            }
          }
        }
      })();
    });

    return () => {
      active = false;
      unlistenAuth();
    };
  }, []);

  useEffect(() => {
    if (!bootReady) return;

    let cancelCoord: (() => void) | undefined;
    if (isTauri()) {
      let cancelled = false;
      let raf2 = 0;
      const raf1 = requestAnimationFrame(() => {
        raf2 = requestAnimationFrame(() => {
          if (!cancelled) {
            void invoke("coord_ready").catch(() => {});
          }
        });
      });
      cancelCoord = () => {
        cancelled = true;
        cancelAnimationFrame(raf1);
        cancelAnimationFrame(raf2);
      };

      // Idempotently ensure global shortcuts are registered on desktop in case
      // `coord_ready` dismissed the splash window before it finished registering.
      if (isMainWindow()) {
        const { shortcuts } = store.getState().settings;
        void Promise.allSettled([
          registerShortcut(shortcuts.quickCreateDoc, "quickCreateDoc"),
          registerShortcut(shortcuts.showMainWindow, "showMainWindow"),
          registerShortcut(shortcuts.openSearch, "openSearch"),
        ]);
      }
    }

    // Subscribe every window to canonical App-level sync progress & ticker events
    const unsubProgress = subscribeAppSyncProgress((snapshot) => {
      store.dispatch(
        syncPreloadSnapshot({
          active: snapshot.active,
          total: snapshot.total,
          completed: snapshot.completed,
          currentLabel: snapshot.currentLabel,
          lastCompletedAt: snapshot.lastCompletedAt,
        })
      );
    });

    const unsubAppTick = subscribeAppSyncTick(() => {
      void ensureAppResourcesFresh({ reason: "app-tick" });
    });

    // Trigger non-blocking TTL-aware check once the main thread is idle after
    // first paint so it does not compete with WorkspaceShell/GoldenLayout mount.
    // Protected by Rust single-writer lease + SQLite TTLs (0ms no-op if fresh).
    let cancelIdlePreload: (() => void) | undefined;
    const idleWin = window as unknown as {
      requestIdleCallback?: (cb: () => void, opts?: { timeout?: number }) => number;
      cancelIdleCallback?: (handle: number) => void;
    };
    if (typeof idleWin.requestIdleCallback === "function") {
      const handle = idleWin.requestIdleCallback(
        () => {
          void ensureAppResourcesFresh({ reason: "window-mount" });
        },
        { timeout: 1000 }
      );
      cancelIdlePreload = () => idleWin.cancelIdleCallback?.(handle);
    } else {
      const timer = window.setTimeout(() => {
        void ensureAppResourcesFresh({ reason: "window-mount" });
      }, 300);
      cancelIdlePreload = () => window.clearTimeout(timer);
    }

    // Revalidate stale domains whenever main window wakes up from system tray
    let unsubVisibility: (() => void) | undefined;
    if (isMainWindow()) {
      unsubVisibility = subscribeMainWindowVisibility((visible) => {
        if (visible) {
          void ensureAppResourcesFresh({ reason: "window-shown" });
        }
      });
    }

    return () => {
      cancelCoord?.();
      cancelIdlePreload?.();
      unsubProgress();
      unsubAppTick();
      unsubVisibility?.();
    };
  }, [bootReady]);

  if (!bootReady) {
    return <Loading variant="fullscreen" />;
  }

  return (
    <Suspense fallback={<Loading variant="fullscreen" />}>
      <App />
    </Suspense>
  );
}
