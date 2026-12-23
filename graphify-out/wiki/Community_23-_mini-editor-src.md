# Community 23: mini-editor/src

> 65 nodes · cohesion 0.10

## Key Concepts

- **mini-editor/src/infrastructure/api/docsApi.ts** (91 connections) — `mini-editor/src/infrastructure/api/docsApi.ts`
- **docCacheService.ts** (69 connections) — `mini-editor/src/infrastructure/tauri/docCacheService.ts`
- **docsApi** (39 connections) — `mini-editor/src/infrastructure/api/docsApi.ts`
- **saveDocLocally()** (23 connections) — `mini-editor/src/infrastructure/tauri/docCacheService.ts`
- **computeDocRemoteHashSync()** (22 connections) — `mini-editor/src/core/utils/contentHash.ts`
- **cacheDoc()** (21 connections) — `mini-editor/src/infrastructure/tauri/docCacheService.ts`
- **docDb()** (20 connections) — `mini-editor/src/infrastructure/tauri/docCacheService.ts`
- **linkRemoteDocToLocal()** (19 connections) — `mini-editor/src/infrastructure/tauri/docCacheService.ts`
- **normalizeDocStatus()** (19 connections) — `mini-editor/src/infrastructure/tauri/docCacheService.ts`
- **useSyncOnReconnect.ts** (19 connections) — `mini-editor/src/presentation/hooks/useSyncOnReconnect.ts`
- **parseOrHashId()** (18 connections) — `mini-editor/src/core/utils/idUtils.ts`
- **computeDocLocalHashSync()** (15 connections) — `mini-editor/src/core/utils/contentHash.ts`
- **getDocFromSqlite()** (15 connections) — `mini-editor/src/infrastructure/tauri/docCacheService.ts`
- **getDocSyncSnapshot()** (15 connections) — `mini-editor/src/infrastructure/tauri/docCacheService.ts`
- **findLocalDocRow()** (14 connections) — `mini-editor/src/infrastructure/tauri/docCacheService.ts`
- **useGitDocSync.ts** (14 connections) — `mini-editor/src/presentation/features/docs/hooks/useGitDocSync.ts`
- **listDocsFromSqlite()** (13 connections) — `mini-editor/src/infrastructure/tauri/docCacheService.ts`
- **updateDocInSqlite()** (12 connections) — `mini-editor/src/infrastructure/tauri/docCacheService.ts`
- **markRemoteSynced()** (11 connections) — `mini-editor/src/infrastructure/tauri/docCacheService.ts`
- **deduplicateLocalDocs()** (10 connections) — `mini-editor/src/infrastructure/tauri/docCacheService.ts`
- **bumpDocEpoch()** (9 connections) — `mini-editor/src/infrastructure/tauri/docCacheService.ts`
- **computeRowSyncState()** (9 connections) — `mini-editor/src/infrastructure/tauri/docCacheService.ts`
- **markClean()** (9 connections) — `mini-editor/src/infrastructure/tauri/docCacheService.ts`
- **rowToDocDto()** (9 connections) — `mini-editor/src/infrastructure/tauri/docCacheService.ts`
- **mini_editor_src_infrastructure_api_docsapi_useupdatedocmutation** (8 connections)
- *... and 40 more nodes in this community*

## Relationships

- [Community 16: mini-editor/src](Community_16-_mini-editor-src.md) (52 shared connections)
- [Community 4: mini-editor/src, web/src](Community_4-_mini-editor-src,_web-src.md) (29 shared connections)
- [Community 42: mini-editor/src, @tauri-apps/plugin-sql](Community_42-_mini-editor-src,_@tauri-apps-plugin-sql.md) (26 shared connections)
- [Community 60: mini-editor/src](Community_60-_mini-editor-src.md) (17 shared connections)
- [Community 38: mini-editor/src](Community_38-_mini-editor-src.md) (17 shared connections)
- [Community 10: mini-editor/src](Community_10-_mini-editor-src.md) (13 shared connections)
- [Community 20: mini-editor/src](Community_20-_mini-editor-src.md) (12 shared connections)
- [Community 24: mini-editor/src](Community_24-_mini-editor-src.md) (10 shared connections)
- [Community 111: mini-editor/src](Community_111-_mini-editor-src.md) (9 shared connections)
- [Community 62: mini-editor/src](Community_62-_mini-editor-src.md) (8 shared connections)
- [Community 54: mini-editor/src](Community_54-_mini-editor-src.md) (7 shared connections)
- [Community 87: mini-editor/src](Community_87-_mini-editor-src.md) (6 shared connections)

## Source Files

- `mini-editor/src/core/interfaces/docs.ts`
- `mini-editor/src/core/interfaces/search.ts`
- `mini-editor/src/core/utils/contentHash.ts`
- `mini-editor/src/core/utils/idUtils.ts`
- `mini-editor/src/core/utils/yjsUtils.ts`
- `mini-editor/src/infrastructure/agent/workspace/agentDeeplink.ts`
- `mini-editor/src/infrastructure/api/docsApi.ts`
- `mini-editor/src/infrastructure/tauri/docCacheService.ts`
- `mini-editor/src/infrastructure/tauri/syncEngine.ts`
- `mini-editor/src/presentation/features/docs/hooks/useGitDocSync.ts`
- `mini-editor/src/presentation/features/docs/pages/DocSyncMergePage/DocSyncMergePage.tsx`
- `mini-editor/src/presentation/hooks/useSyncOnReconnect.ts`

## Audit Trail

- EXTRACTED: 452 (99%)
- INFERRED: 3 (1%)
- AMBIGUOUS: 0 (0%)

---

*Part of the graphify knowledge wiki. See [index](index.md) to navigate.*