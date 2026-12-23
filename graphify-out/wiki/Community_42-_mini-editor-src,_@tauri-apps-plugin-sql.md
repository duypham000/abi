# Community 42: mini-editor/src, @tauri-apps/plugin-sql

> 48 nodes · cohesion 0.09

## Key Concepts

- **miniEditorWorkspaceBridge.ts** (39 connections) — `mini-editor/src/infrastructure/agent/workspace/miniEditorWorkspaceBridge.ts`
- **getDb()** (34 connections) — `mini-editor/src/infrastructure/tauri/sqliteDb.ts`
- **canvasCacheService.ts** (30 connections) — `mini-editor/src/infrastructure/tauri/canvasCacheService.ts`
- **sqliteDb.ts** (27 connections) — `mini-editor/src/infrastructure/tauri/sqliteDb.ts`
- **canvasApi** (25 connections) — `mini-editor/src/infrastructure/api/canvasApi.ts`
- **tombstoneService.ts** (17 connections) — `mini-editor/src/infrastructure/tauri/tombstoneService.ts`
- **kvStore.ts** (15 connections) — `mini-editor/src/infrastructure/tauri/kvStore.ts`
- **canvasDb()** (11 connections) — `mini-editor/src/infrastructure/tauri/canvasCacheService.ts`
- **listCanvasFromSqlite()** (11 connections) — `mini-editor/src/infrastructure/tauri/canvasCacheService.ts`
- **getCanvasFromSqlite()** (10 connections) — `mini-editor/src/infrastructure/tauri/canvasCacheService.ts`
- **clearTombstones()** (9 connections) — `mini-editor/src/infrastructure/tauri/tombstoneService.ts`
- **recordTombstones()** (8 connections) — `mini-editor/src/infrastructure/tauri/tombstoneService.ts`
- **tombstoneDb()** (8 connections) — `mini-editor/src/infrastructure/tauri/tombstoneService.ts`
- **computeCanvasHash()** (7 connections) — `mini-editor/src/core/utils/contentHash.ts`
- **resolveCanvasTarget()** (7 connections) — `mini-editor/src/infrastructure/agent/workspace/agentDeeplink.ts`
- **listWorkspaceContextItems()** (7 connections) — `mini-editor/src/infrastructure/agent/workspace/miniEditorWorkspaceBridge.ts`
- **upsertCanvasFromServerInSqlite()** (7 connections) — `mini-editor/src/infrastructure/tauri/canvasCacheService.ts`
- **kvDb()** (7 connections) — `mini-editor/src/infrastructure/tauri/kvStore.ts`
- **hasTombstone()** (7 connections) — `mini-editor/src/infrastructure/tauri/tombstoneService.ts`
- **createCanvasInSqlite()** (6 connections) — `mini-editor/src/infrastructure/tauri/canvasCacheService.ts`
- **deleteCanvasFromSqlite()** (6 connections) — `mini-editor/src/infrastructure/tauri/canvasCacheService.ts`
- **updateCanvasInSqlite()** (6 connections) — `mini-editor/src/infrastructure/tauri/canvasCacheService.ts`
- **clearAllTombstones()** (6 connections) — `mini-editor/src/infrastructure/tauri/tombstoneService.ts`
- **rowToCanvasDto()** (5 connections) — `mini-editor/src/infrastructure/tauri/canvasCacheService.ts`
- **searchCanvasFromSqlite()** (5 connections) — `mini-editor/src/infrastructure/tauri/canvasCacheService.ts`
- *... and 23 more nodes in this community*

## Relationships

- [Community 23: mini-editor/src](Community_23-_mini-editor-src.md) (26 shared connections)
- [Community 39: mini-editor/src](Community_39-_mini-editor-src.md) (25 shared connections)
- [Community 10: mini-editor/src](Community_10-_mini-editor-src.md) (18 shared connections)
- [Community 38: mini-editor/src](Community_38-_mini-editor-src.md) (18 shared connections)
- [Community 60: mini-editor/src](Community_60-_mini-editor-src.md) (14 shared connections)
- [Community 111: mini-editor/src](Community_111-_mini-editor-src.md) (8 shared connections)
- [Community 71: mini-editor/src](Community_71-_mini-editor-src.md) (8 shared connections)
- [Community 4: mini-editor/src, web/src](Community_4-_mini-editor-src,_web-src.md) (6 shared connections)
- [Community 61: mini-editor/src](Community_61-_mini-editor-src.md) (5 shared connections)
- [Community 16: mini-editor/src](Community_16-_mini-editor-src.md) (4 shared connections)
- [Community 93: mini-editor/src](Community_93-_mini-editor-src.md) (4 shared connections)
- [Community 20: mini-editor/src](Community_20-_mini-editor-src.md) (3 shared connections)

## Source Files

- `@tauri-apps/plugin-sql`
- `mini-editor/src/core/utils/contentHash.ts`
- `mini-editor/src/infrastructure/agent/workspace/agentDeeplink.ts`
- `mini-editor/src/infrastructure/agent/workspace/miniEditorWorkspaceBridge.ts`
- `mini-editor/src/infrastructure/api/canvasApi.ts`
- `mini-editor/src/infrastructure/tauri/canvasCacheService.ts`
- `mini-editor/src/infrastructure/tauri/kvStore.ts`
- `mini-editor/src/infrastructure/tauri/sqliteDb.ts`
- `mini-editor/src/infrastructure/tauri/tombstoneService.ts`

## Audit Trail

- EXTRACTED: 253 (97%)
- INFERRED: 7 (3%)
- AMBIGUOUS: 0 (0%)

---

*Part of the graphify knowledge wiki. See [index](index.md) to navigate.*