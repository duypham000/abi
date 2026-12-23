# Community 73: node/src, @y/redis

> 32 nodes · cohesion 0.12

## Key Concepts

- **JavaStorage** (13 connections) — `node/src/yjs/javaStorage.js`
- **ref_yjs** (13 connections)
- **worker.js** (12 connections) — `node/src/roles/worker.js`
- **javaStorage.js** (10 connections) — `node/src/yjs/javaStorage.js`
- **reconstruct.js** (7 connections) — `node/src/yjs/reconstruct.js`
- **revisions.js** (7 connections) — `node/src/yjs/revisions.js`
- **utils.js** (7 connections) — `node/src/yjs/utils.js`
- **toBase64()** (7 connections) — `node/src/yjs/utils.js`
- **.persistDoc()** (6 connections) — `node/src/yjs/javaStorage.js`
- **createRevisionCallback()** (5 connections) — `node/src/yjs/revisions.js`
- **fromBase64()** (5 connections) — `node/src/yjs/utils.js`
- **parseRoom()** (5 connections) — `node/src/yjs/utils.js`
- **startReconstructServer()** (4 connections) — `node/src/yjs/reconstruct.js`
- **parseDocId()** (4 connections) — `node/src/yjs/utils.js`
- **extractPlainText()** (3 connections) — `node/src/yjs/javaStorage.js`
- **collect()** (3 connections) — `node/src/yjs/javaStorage.js`
- **.retrieveDoc()** (3 connections) — `node/src/yjs/javaStorage.js`
- **.retrieveStateVector()** (3 connections) — `node/src/yjs/javaStorage.js`
- **._snapshotUrl()** (3 connections) — `node/src/yjs/javaStorage.js`
- **._updateMeta()** (3 connections) — `node/src/yjs/javaStorage.js`
- **._metaUrl()** (2 connections) — `node/src/yjs/javaStorage.js`
- **._stateVectorUrl()** (2 connections) — `node/src/yjs/javaStorage.js`
- **ref_y_redis** (2 connections)
- **keyframeInterval** (1 connections) — `node/src/roles/worker.js`
- **reconstructPort** (1 connections) — `node/src/roles/worker.js`
- *... and 7 more nodes in this community*

## Relationships

- [Community 112: node/src](Community_112-_node-src.md) (3 shared connections)
- [Community 83: node/src](Community_83-_node-src.md) (2 shared connections)
- [Community 103: mini-editor/src](Community_103-_mini-editor-src.md) (1 shared connections)
- [Community 24: mini-editor/src](Community_24-_mini-editor-src.md) (1 shared connections)
- [Community 87: mini-editor/src](Community_87-_mini-editor-src.md) (1 shared connections)
- [Community 23: mini-editor/src](Community_23-_mini-editor-src.md) (1 shared connections)
- [Community 82: node/src](Community_82-_node-src.md) (1 shared connections)
- [Community 104: node/src](Community_104-_node-src.md) (1 shared connections)
- [Community 105: web/src](Community_105-_web-src.md) (1 shared connections)
- [Community 22: web/src](Community_22-_web-src.md) (1 shared connections)
- [Community 84: web/src](Community_84-_web-src.md) (1 shared connections)

## Source Files

- `@y/redis`
- `node/src/roles/worker.js`
- `node/src/yjs/javaStorage.js`
- `node/src/yjs/reconstruct.js`
- `node/src/yjs/revisions.js`
- `node/src/yjs/utils.js`

## Audit Trail

- EXTRACTED: 76 (100%)
- INFERRED: 0 (0%)
- AMBIGUOUS: 0 (0%)

---

*Part of the graphify knowledge wiki. See [index](index.md) to navigate.*