# Community 38: mini-editor/src

> 56 nodes · cohesion 0.08

## Key Concepts

- **now()** (41 connections) — `mini-editor/src/infrastructure/tauri/sqliteDb.ts`
- **syncEngine.ts** (26 connections) — `mini-editor/src/infrastructure/tauri/syncEngine.ts`
- **outboxService.ts** (25 connections) — `mini-editor/src/infrastructure/tauri/outboxService.ts`
- **entityCacheService.ts** (24 connections) — `mini-editor/src/infrastructure/tauri/entityCacheService.ts`
- **ConflictDialog.tsx** (20 connections) — `mini-editor/src/presentation/features/sync/ConflictDialog.tsx`
- **cacheMiddleware.ts** (15 connections) — `mini-editor/src/infrastructure/api/cacheMiddleware.ts`
- **db()** (13 connections) — `mini-editor/src/infrastructure/tauri/entityCacheService.ts`
- **db()** (13 connections) — `mini-editor/src/infrastructure/tauri/outboxService.ts`
- **conflictsSlice.ts** (12 connections) — `mini-editor/src/presentation/store/conflictsSlice.ts`
- **replayOutbox()** (10 connections) — `mini-editor/src/infrastructure/tauri/syncEngine.ts`
- **cacheEntity()** (8 connections) — `mini-editor/src/infrastructure/tauri/entityCacheService.ts`
- **EntityType** (7 connections) — `mini-editor/src/infrastructure/tauri/entityCacheService.ts`
- **markEntityClean()** (6 connections) — `mini-editor/src/infrastructure/tauri/entityCacheService.ts`
- **clearQueueForEntity()** (6 connections) — `mini-editor/src/infrastructure/tauri/outboxService.ts`
- **dequeue()** (6 connections) — `mini-editor/src/infrastructure/tauri/outboxService.ts`
- **cacheMiddleware()** (5 connections) — `mini-editor/src/infrastructure/api/cacheMiddleware.ts`
- **mutationCacheMiddleware()** (5 connections) — `mini-editor/src/infrastructure/api/cacheMiddleware.ts`
- **saveEntityLocally()** (5 connections) — `mini-editor/src/infrastructure/tauri/entityCacheService.ts`
- **softDeleteEntity()** (5 connections) — `mini-editor/src/infrastructure/tauri/entityCacheService.ts`
- **ConflictDialog()** (5 connections) — `mini-editor/src/presentation/features/sync/ConflictDialog.tsx`
- **putEntity()** (5 connections) — `mini-editor/src/presentation/features/sync/ConflictDialog.tsx`
- **encryptIfSecret()** (4 connections) — `mini-editor/src/infrastructure/tauri/entityCacheService.ts`
- **insertLocalEntity()** (4 connections) — `mini-editor/src/infrastructure/tauri/entityCacheService.ts`
- **localId()** (4 connections) — `mini-editor/src/infrastructure/tauri/entityCacheService.ts`
- **promoteLocalEntity()** (4 connections) — `mini-editor/src/infrastructure/tauri/entityCacheService.ts`
- *... and 31 more nodes in this community*

## Relationships

- [Community 42: mini-editor/src, @tauri-apps/plugin-sql](Community_42-_mini-editor-src,_@tauri-apps-plugin-sql.md) (18 shared connections)
- [Community 23: mini-editor/src](Community_23-_mini-editor-src.md) (17 shared connections)
- [Community 62: mini-editor/src](Community_62-_mini-editor-src.md) (11 shared connections)
- [Community 93: mini-editor/src](Community_93-_mini-editor-src.md) (11 shared connections)
- [Community 24: mini-editor/src](Community_24-_mini-editor-src.md) (9 shared connections)
- [Community 16: mini-editor/src](Community_16-_mini-editor-src.md) (9 shared connections)
- [Community 61: mini-editor/src](Community_61-_mini-editor-src.md) (9 shared connections)
- [Community 10: mini-editor/src](Community_10-_mini-editor-src.md) (6 shared connections)
- [Community 60: mini-editor/src](Community_60-_mini-editor-src.md) (5 shared connections)
- [Community 69: mini-editor/src](Community_69-_mini-editor-src.md) (3 shared connections)
- [Community 18: mini-editor/src, @tauri-apps/api](Community_18-_mini-editor-src,_@tauri-apps-api.md) (2 shared connections)
- [Community 27: mini-editor/src](Community_27-_mini-editor-src.md) (1 shared connections)

## Source Files

- `mini-editor/src/infrastructure/api/cacheMiddleware.ts`
- `mini-editor/src/infrastructure/tauri/entityCacheService.ts`
- `mini-editor/src/infrastructure/tauri/outboxService.ts`
- `mini-editor/src/infrastructure/tauri/sqliteDb.ts`
- `mini-editor/src/infrastructure/tauri/syncEngine.ts`
- `mini-editor/src/presentation/features/sync/ConflictDialog.tsx`
- `mini-editor/src/presentation/store/conflictsSlice.ts`

## Audit Trail

- EXTRACTED: 219 (99%)
- INFERRED: 3 (1%)
- AMBIGUOUS: 0 (0%)

---

*Part of the graphify knowledge wiki. See [index](index.md) to navigate.*