# Community 10: mini-editor/src

> 96 nodes · cohesion 0.05

## Key Concepts

- **isTauri()** (59 connections) — `mini-editor/src/infrastructure/tauri/sqliteDb.ts`
- **workspacePreloader.ts** (50 connections) — `mini-editor/src/infrastructure/preload/workspacePreloader.ts`
- **resourceCacheService.ts** (43 connections) — `mini-editor/src/infrastructure/tauri/resourceCacheService.ts`
- **MainGate.tsx** (42 connections) — `mini-editor/src/presentation/features/bootstrap/MainGate.tsx`
- **appSyncBridge.ts** (31 connections) — `mini-editor/src/infrastructure/tauri/appSyncBridge.ts`
- **mini-editor/src/infrastructure/api/authApi.ts** (22 connections) — `mini-editor/src/infrastructure/api/authApi.ts`
- **hydrate.ts** (22 connections) — `mini-editor/src/presentation/features/bootstrap/hydrate.ts`
- **MainGate()** (22 connections) — `mini-editor/src/presentation/features/bootstrap/MainGate.tsx`
- **ensureAppResourcesFresh()** (21 connections) — `mini-editor/src/infrastructure/preload/workspacePreloader.ts`
- **useBootstrap.ts** (16 connections) — `mini-editor/src/presentation/hooks/useBootstrap.ts`
- **presentation/store/authSlice.ts** (16 connections) — `mini-editor/src/presentation/store/authSlice.ts`
- **mini-editor/src/core/interfaces/auth.ts** (14 connections) — `mini-editor/src/core/interfaces/auth.ts`
- **store** (14 connections) — `mini-editor/src/presentation/store/index.ts`
- **getCachedResourceSync()** (13 connections) — `mini-editor/src/infrastructure/tauri/resourceCacheService.ts`
- **hydrateFromStorage()** (13 connections) — `mini-editor/src/presentation/features/bootstrap/hydrate.ts`
- **getCurrentWindowLabel()** (12 connections) — `mini-editor/src/infrastructure/tauri/windowLifecycle.ts`
- **rcDb()** (10 connections) — `mini-editor/src/infrastructure/tauri/resourceCacheService.ts`
- **preloadAllCachedResources()** (9 connections) — `mini-editor/src/infrastructure/tauri/resourceCacheService.ts`
- **usersApi.ts** (8 connections) — `mini-editor/src/infrastructure/api/usersApi.ts`
- **initResourceCacheSync()** (8 connections) — `mini-editor/src/infrastructure/tauri/resourceCacheService.ts`
- **AuthUser** (7 connections) — `mini-editor/src/core/interfaces/auth.ts`
- **broadcastCacheInvalidation()** (7 connections) — `mini-editor/src/infrastructure/tauri/appSyncBridge.ts`
- **ensureEventSubscriptions()** (7 connections) — `mini-editor/src/infrastructure/tauri/appSyncBridge.ts`
- **publishSyncProgress()** (7 connections) — `mini-editor/src/infrastructure/tauri/appSyncBridge.ts`
- **removeCachedResource()** (7 connections) — `mini-editor/src/infrastructure/tauri/resourceCacheService.ts`
- *... and 71 more nodes in this community*

## Relationships

- [Community 46: mini-editor/src](Community_46-_mini-editor-src.md) (38 shared connections)
- [Community 24: mini-editor/src](Community_24-_mini-editor-src.md) (23 shared connections)
- [Community 42: mini-editor/src, @tauri-apps/plugin-sql](Community_42-_mini-editor-src,_@tauri-apps-plugin-sql.md) (18 shared connections)
- [Community 62: mini-editor/src](Community_62-_mini-editor-src.md) (15 shared connections)
- [Community 69: mini-editor/src](Community_69-_mini-editor-src.md) (15 shared connections)
- [Community 23: mini-editor/src](Community_23-_mini-editor-src.md) (13 shared connections)
- [Community 18: mini-editor/src, @tauri-apps/api](Community_18-_mini-editor-src,_@tauri-apps-api.md) (13 shared connections)
- [Community 49: mini-editor/src](Community_49-_mini-editor-src.md) (9 shared connections)
- [Community 16: mini-editor/src](Community_16-_mini-editor-src.md) (8 shared connections)
- [Community 71: mini-editor/src](Community_71-_mini-editor-src.md) (7 shared connections)
- [Community 38: mini-editor/src](Community_38-_mini-editor-src.md) (6 shared connections)
- [Community 20: mini-editor/src](Community_20-_mini-editor-src.md) (5 shared connections)

## Source Files

- `mini-editor/src/core/interfaces/auth.ts`
- `mini-editor/src/infrastructure/api/authApi.ts`
- `mini-editor/src/infrastructure/api/usersApi.ts`
- `mini-editor/src/infrastructure/preload/workspacePreloader.ts`
- `mini-editor/src/infrastructure/tauri/appSyncBridge.ts`
- `mini-editor/src/infrastructure/tauri/resourceCacheService.ts`
- `mini-editor/src/infrastructure/tauri/sqliteDb.ts`
- `mini-editor/src/infrastructure/tauri/windowLifecycle.ts`
- `mini-editor/src/presentation/features/bootstrap/MainGate.tsx`
- `mini-editor/src/presentation/features/bootstrap/hydrate.ts`
- `mini-editor/src/presentation/features/docs/pages/DocEditorPage/DocEditorPage.tsx`
- `mini-editor/src/presentation/hooks/useBootstrap.ts`
- `mini-editor/src/presentation/store/authSlice.ts`
- `mini-editor/src/presentation/store/index.ts`
- `mini-editor/src/splash/warmSharedResources.ts`

## Audit Trail

- EXTRACTED: 427 (99%)
- INFERRED: 3 (1%)
- AMBIGUOUS: 0 (0%)

---

*Part of the graphify knowledge wiki. See [index](index.md) to navigate.*