/**
 * App-Lifecycle TTL-Aware Resource Coordinator
 *
 * Sync & preload lifecycle belongs to the APP PROCESS (not the `main` window):
 * 1. Any open window (`main`, `doc-popup-*`, `panel-popup-*`, `search-overlay`)
 *    can trigger `ensureAppResourcesFresh()` when SQLite caches are stale.
 * 2. Rust `AppSyncCoordinator` grants a single-writer lease so at most ONE
 *    window executes network sync at a time across the entire app.
 * 3. Progress is published to Rust + SQLite (`sync:progress_snapshot`) and
 *    broadcast to ALL windows via `"tomo:sync-progress"`.
 * 4. All fetched data is written to SQLite WAL (`resource_cache`, `docs`, `canvas`)
 *    and broadcast via `"tomo:cache-updated"` so every window shares 100% of
 *    the cache with 0 redundant HTTP calls.
 */

import { store } from "@/presentation/store";
import { syncPreloadSnapshot } from "@/presentation/store/appSlice";
import { decodeUser, setUser } from "@/presentation/store/authSlice";
import type { UserDto } from "@/core/interfaces/auth";
import * as authBridge from "@/infrastructure/tauri/authBridge";
import { isTauri } from "@/infrastructure/tauri/sqliteDb";
import { isAutostartEnabled } from "@/infrastructure/tauri/autostartService";
import {
  publishSyncProgress,
  releaseSyncLease,
  tryAcquireSyncLease,
  type AppSyncProgressSnapshot,
} from "@/infrastructure/tauri/appSyncBridge";
import { getCurrentWindowLabel } from "@/infrastructure/tauri/windowLifecycle";
import { cacheDoc, deduplicateLocalDocs } from "@/infrastructure/tauri/docCacheService";
import {
  getCachedResourceSync,
  isCachedResourceFresh,
  preloadAllCachedResources,
  RESOURCE_CACHE_KEYS,
  RESOURCE_CACHE_TTLS,
  setCachedResource,
} from "@/infrastructure/tauri/resourceCacheService";
import { authApi } from "@/infrastructure/api/authApi";
import { docsApi } from "@/infrastructure/api/docsApi";
import { canvasApi } from "@/infrastructure/api/canvasApi";
import { githubApi } from "@/infrastructure/api/githubApi";

const STEP_TIMEOUT_MS = 8000;

let localSyncInFlight: Promise<void> | null = null;

function withTimeout<T>(promise: Promise<T>, ms: number, fallback: T): Promise<T> {
  return Promise.race([
    promise,
    new Promise<T>((resolve) => setTimeout(() => resolve(fallback), ms)),
  ]);
}

async function hasRealSessionToken(): Promise<string | null> {
  const token = await withTimeout(authBridge.getAccessToken(), 3000, null);
  if (!token || token === "local-standalone-token") return null;
  return token;
}

export type WorkspaceSyncReason =
  | "boot"
  | "window-mount"
  | "window-shown"
  | "app-tick"
  | "auth-changed"
  | "manual";

export interface RunPreloaderOptions {
  reason?: WorkspaceSyncReason;
  forceRemote?: boolean;
}

interface SyncTask {
  id: string;
  label: string;
  run: (token: string | null, forceRemote: boolean) => Promise<void>;
}

async function broadcastProgress(
  snapshot: AppSyncProgressSnapshot,
  persistToSqlite = false
): Promise<void> {
  store.dispatch(
    syncPreloadSnapshot({
      active: snapshot.active,
      total: snapshot.total,
      completed: snapshot.completed,
      currentLabel: snapshot.currentLabel,
      lastCompletedAt: snapshot.lastCompletedAt,
    })
  );
  await publishSyncProgress(snapshot);
  if (persistToSqlite) {
    await setCachedResource(
      RESOURCE_CACHE_KEYS.SYNC_PROGRESS_SNAPSHOT,
      snapshot,
      RESOURCE_CACHE_TTLS.SYNC_PROGRESS_SNAPSHOT
    );
  }
}

/**
 * Revalidate stale app-wide domains based on persisted SQLite WAL TTLs.
 * Protected by the Rust single-writer lease so multiple windows never duplicate work.
 */
export async function ensureAppResourcesFresh(
  opts: RunPreloaderOptions = {}
): Promise<void> {
  const reason: WorkspaceSyncReason = opts.reason ?? "window-mount";
  const forceRemote = Boolean(opts.forceRemote);

  if (localSyncInFlight) {
    if (!forceRemote) return localSyncInFlight;
    await localSyncInFlight.catch(() => undefined);
  }

  localSyncInFlight = (async () => {
    let leaseHeld = false;
    try {
      await preloadAllCachedResources();

      const token = await hasRealSessionToken();
      const tasks: SyncTask[] = [];

      // 1. Auth & Settings
      const needsAuth =
        (Boolean(token) && (forceRemote || !isCachedResourceFresh(RESOURCE_CACHE_KEYS.AUTH_ME))) ||
        (isTauri() && (forceRemote || !isCachedResourceFresh(RESOURCE_CACHE_KEYS.SETTINGS_AUTOSTART)));

      if (needsAuth) {
        tasks.push({
          id: "auth",
          label: "Tài khoản & Cài đặt",
          run: async (activeToken, force) => {
            const subTasks: Promise<unknown>[] = [];

            if (activeToken) {
              const decoded = decodeUser(activeToken);
              if (decoded) {
                const cachedMe = getCachedResourceSync<UserDto>(RESOURCE_CACHE_KEYS.AUTH_ME);
                const current = store.getState().auth.user;
                if (!current || current.email === "local@device") {
                  store.dispatch(
                    setUser(
                      cachedMe?.data && cachedMe.data.email === decoded.email
                        ? {
                            ...decoded,
                            username: cachedMe.data.username || decoded.username,
                            fullName: cachedMe.data.fullName ?? cachedMe.data.full_name,
                            createdAt: cachedMe.data.createdAt ?? cachedMe.data.createdDate,
                            active: cachedMe.data.active,
                          }
                        : decoded
                    )
                  );
                }
              }

              if (force || !isCachedResourceFresh(RESOURCE_CACHE_KEYS.AUTH_ME)) {
                subTasks.push(
                  withTimeout(
                    store
                      .dispatch(
                        authApi.endpoints.getMe.initiate(undefined, {
                          forceRefetch: true,
                        })
                      )
                      .unwrap()
                      .catch(() => null),
                    STEP_TIMEOUT_MS,
                    null
                  )
                );
              }
            }

            if (
              isTauri() &&
              (force || !isCachedResourceFresh(RESOURCE_CACHE_KEYS.SETTINGS_AUTOSTART))
            ) {
              subTasks.push(
                isAutostartEnabled()
                  .then((enabled) =>
                    setCachedResource(
                      RESOURCE_CACHE_KEYS.SETTINGS_AUTOSTART,
                      enabled,
                      RESOURCE_CACHE_TTLS.SETTINGS_AUTOSTART
                    )
                  )
                  .catch(() => undefined)
              );
            }

            await Promise.allSettled(subTasks);
          },
        });
      }

      // 2. Docs
      const needsDocs =
        forceRemote || !isCachedResourceFresh(RESOURCE_CACHE_KEYS.DOCS_LAST_SYNC);

      if (needsDocs) {
        tasks.push({
          id: "docs",
          label: "Tài liệu",
          run: async (activeToken, force) => {
            await withTimeout(
              store
                .dispatch(
                  docsApi.endpoints.listDocs.initiate(
                    { page: 0, size: 20 },
                    { forceRefetch: force || reason === "window-shown" || reason === "app-tick" }
                  )
                )
                .catch(() => null),
              STEP_TIMEOUT_MS,
              null
            );

            if (activeToken && isTauri()) {
              try {
                const pullRes = await withTimeout(
                  store
                    .dispatch(
                      docsApi.endpoints.syncPullRemote.initiate(undefined, {
                        forceRefetch: true,
                      })
                    )
                    .unwrap(),
                  STEP_TIMEOUT_MS,
                  null
                );
                if (pullRes?.items && Array.isArray(pullRes.items) && pullRes.items.length > 0) {
                  for (const doc of pullRes.items) {
                    await cacheDoc(doc);
                  }
                  await deduplicateLocalDocs();
                  store.dispatch(docsApi.util.invalidateTags(["Doc"]));
                }
              } catch {
                // non-fatal offline sync
              }
            }

            await setCachedResource(
              RESOURCE_CACHE_KEYS.DOCS_LAST_SYNC,
              Date.now(),
              RESOURCE_CACHE_TTLS.DOCS_LAST_SYNC
            );
          },
        });
      }

      // 3. Canvas
      const needsCanvas =
        forceRemote || !isCachedResourceFresh(RESOURCE_CACHE_KEYS.CANVAS_LAST_SYNC);

      if (needsCanvas) {
        tasks.push({
          id: "canvas",
          label: "Canvas & Hình thu nhỏ",
          run: async (_activeToken, force) => {
            await withTimeout(
              store
                .dispatch(
                  canvasApi.endpoints.listCanvas.initiate(
                    { page: 0, size: 20 },
                    { forceRefetch: force || reason === "window-shown" || reason === "app-tick" }
                  )
                )
                .catch(() => null),
              STEP_TIMEOUT_MS,
              null
            );

            await setCachedResource(
              RESOURCE_CACHE_KEYS.CANVAS_LAST_SYNC,
              Date.now(),
              RESOURCE_CACHE_TTLS.CANVAS_LAST_SYNC
            );
          },
        });
      }

      // 4. Git & Source Control
      const needsGit =
        Boolean(token) &&
        (forceRemote ||
          !isCachedResourceFresh(RESOURCE_CACHE_KEYS.GITHUB_USER) ||
          !isCachedResourceFresh(RESOURCE_CACHE_KEYS.GITHUB_WORKSPACE_STATUS));

      if (needsGit) {
        tasks.push({
          id: "git",
          label: "Git & Source Control",
          run: async (_activeToken, force) => {
            try {
              const ghUser = await withTimeout(
                store
                  .dispatch(
                    githubApi.endpoints.getGithubUser.initiate(undefined, {
                      forceRefetch:
                        force || !isCachedResourceFresh(RESOURCE_CACHE_KEYS.GITHUB_USER),
                    })
                  )
                  .unwrap()
                  .catch(() => null),
                STEP_TIMEOUT_MS,
                null
              );

              if (ghUser?.connected) {
                const gitSubTasks: Promise<unknown>[] = [];
                if (force || !isCachedResourceFresh(RESOURCE_CACHE_KEYS.GITHUB_REPOS)) {
                  gitSubTasks.push(
                    store.dispatch(
                      githubApi.endpoints.listGithubRepos.initiate(undefined, {
                        forceRefetch: true,
                      })
                    )
                  );
                }
                if (force || !isCachedResourceFresh(RESOURCE_CACHE_KEYS.GITHUB_WORKSPACE_STATUS)) {
                  gitSubTasks.push(
                    store.dispatch(
                      githubApi.endpoints.getWorkspaceStatus.initiate(undefined, {
                        forceRefetch: true,
                      })
                    )
                  );
                }
                if (force || !isCachedResourceFresh(RESOURCE_CACHE_KEYS.GITHUB_WORKSPACE_MANIFEST)) {
                  gitSubTasks.push(
                    store.dispatch(
                      githubApi.endpoints.getWorkspaceManifest.initiate(undefined, {
                        forceRefetch: true,
                      })
                    )
                  );
                }
                if (force || !isCachedResourceFresh(RESOURCE_CACHE_KEYS.GITHUB_DIFF)) {
                  gitSubTasks.push(
                    store.dispatch(
                      githubApi.endpoints.getGitDiff.initiate(undefined, {
                        forceRefetch: true,
                      })
                    )
                  );
                }
                if (force || !isCachedResourceFresh(RESOURCE_CACHE_KEYS.GITHUB_CONFLICTS)) {
                  gitSubTasks.push(
                    store.dispatch(
                      githubApi.endpoints.getConflicts.initiate(undefined, {
                        forceRefetch: true,
                      })
                    )
                  );
                }

                if (gitSubTasks.length > 0) {
                  await withTimeout<unknown>(
                    Promise.allSettled(gitSubTasks),
                    STEP_TIMEOUT_MS,
                    null
                  );
                }
              }
            } catch {
              // non-fatal
            }
          },
        });
      }

      // 5. AI Agent Metadata — always preloaded in background across app lifecycle (TTL-gated SWR)
      const needsAgent =
        forceRemote ||
        !isCachedResourceFresh(RESOURCE_CACHE_KEYS.AGENT_BACKEND_META) ||
        !isCachedResourceFresh(RESOURCE_CACHE_KEYS.AGENT_STATUS) ||
        !isCachedResourceFresh(RESOURCE_CACHE_KEYS.AGENT_USAGE);

      if (needsAgent) {
        tasks.push({
          id: "agent",
          label: "AI Agent & Mô hình",
          run: async (_activeToken, force) => {
            try {
              const { useAgentStore } = await import(
                "@/presentation/features/agent/store/agentStore"
              );
              await useAgentStore.getState().hydrate();
              const reachable = await withTimeout(
                useAgentStore
                  .getState()
                  .refreshBackendMeta({ force })
                  .catch(() => false),
                STEP_TIMEOUT_MS,
                false
              );
              if (
                reachable &&
                (force || !isCachedResourceFresh(RESOURCE_CACHE_KEYS.AGENT_USAGE))
              ) {
                await withTimeout(
                  useAgentStore
                    .getState()
                    .refreshAgentUsage({ force })
                    .catch(() => undefined),
                  STEP_TIMEOUT_MS,
                  undefined
                );
              }
            } catch {
              // non-fatal when agent daemon is offline
            }
          },
        });
      }

      // All domains are fresh in SQLite — 0ms no-op, no lease needed
      if (tasks.length === 0) {
        return;
      }

      // Single-writer lease across all windows (Notion / Tauri v2 pattern)
      leaseHeld = await tryAcquireSyncLease(forceRemote);
      if (!leaseHeld) {
        return;
      }

      const ownerWindow = getCurrentWindowLabel();
      const prevCompletedAt = store.getState().app.preload.lastCompletedAt;

      await broadcastProgress({
        active: true,
        total: tasks.length,
        completed: 0,
        currentLabel: tasks[0].label,
        lastCompletedAt: prevCompletedAt,
        ownerWindow,
      });

      try {
        let completed = 0;
        const remainingLabels = new Set(tasks.map((t) => t.label));

        await Promise.allSettled(
          tasks.map(async (task) => {
            try {
              await task.run(token, forceRemote);
            } finally {
              completed += 1;
              remainingLabels.delete(task.label);
              const nextLabel = remainingLabels.values().next().value ?? "";
              if (completed < tasks.length) {
                void broadcastProgress({
                  active: true,
                  total: tasks.length,
                  completed,
                  currentLabel: nextLabel,
                  lastCompletedAt: prevCompletedAt,
                  ownerWindow,
                });
              }
            }
          })
        );
      } finally {
        await broadcastProgress(
          {
            active: false,
            total: tasks.length,
            completed: tasks.length,
            currentLabel: "",
            lastCompletedAt: Date.now(),
            ownerWindow,
          },
          true
        );
      }
    } finally {
      if (leaseHeld) {
        await releaseSyncLease();
      }
      localSyncInFlight = null;
    }
  })();

  return localSyncInFlight;
}

export async function ensureWorkspaceFresh(
  opts: RunPreloaderOptions = {}
): Promise<void> {
  return ensureAppResourcesFresh(opts);
}

export async function runWorkspacePreloader(
  opts: RunPreloaderOptions = {}
): Promise<void> {
  return ensureAppResourcesFresh(opts);
}
