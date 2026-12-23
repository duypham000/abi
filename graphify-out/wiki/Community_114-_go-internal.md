# Community 114: go/internal

> 17 nodes · cohesion 0.29

## Key Concepts

- **ManifestManager** (15 connections) — `go/internal/modules/github/service/manifest_manager.go`
- **WorkspaceManifest** (12 connections) — `go/internal/modules/github/domain/git_models.go`
- **.writeManifestNoLock()** (11 connections) — `go/internal/modules/github/service/manifest_manager.go`
- **.rebuildManifestNoLock()** (7 connections) — `go/internal/modules/github/service/manifest_manager.go`
- **ManifestItem** (6 connections) — `go/internal/modules/github/domain/git_models.go`
- **.getManifestPath()** (6 connections) — `go/internal/modules/github/service/manifest_manager.go`
- **TestNodeGitCodecAndManifestV2()** (5 connections) — `go/internal/modules/github/service/node_git_sync_test.go`
- **.ReadManifest()** (5 connections) — `go/internal/modules/github/service/manifest_manager.go`
- **NewManifestManager()** (4 connections) — `go/internal/modules/github/service/manifest_manager.go`
- **.RebuildManifest()** (4 connections) — `go/internal/modules/github/service/manifest_manager.go`
- **.UpdateItem()** (4 connections) — `go/internal/modules/github/service/manifest_manager.go`
- **.UpdateItemsBatch()** (4 connections) — `go/internal/modules/github/service/manifest_manager.go`
- **RenderTreeMarkdown()** (3 connections) — `go/internal/modules/github/service/node_git_codec.go`
- **.getIndexPath()** (3 connections) — `go/internal/modules/github/service/manifest_manager.go`
- **.RemoveItem()** (3 connections) — `go/internal/modules/github/service/manifest_manager.go`
- **.WriteManifest()** (3 connections) — `go/internal/modules/github/service/manifest_manager.go`
- **.getTreeDocPath()** (2 connections) — `go/internal/modules/github/service/manifest_manager.go`

## Relationships

- [Community 35: go/internal](Community_35-_go-internal.md) (6 shared connections)
- [Community 12: go/internal](Community_12-_go-internal.md) (5 shared connections)
- [Community 119: go/internal](Community_119-_go-internal.md) (3 shared connections)
- [Community 21: go/internal](Community_21-_go-internal.md) (2 shared connections)
- [Community 53: go/internal](Community_53-_go-internal.md) (2 shared connections)
- [Community 30: go/internal, go/cmd](Community_30-_go-internal,_go-cmd.md) (1 shared connections)

## Source Files

- `go/internal/modules/github/domain/git_models.go`
- `go/internal/modules/github/service/manifest_manager.go`
- `go/internal/modules/github/service/node_git_codec.go`
- `go/internal/modules/github/service/node_git_sync_test.go`

## Audit Trail

- EXTRACTED: 36 (62%)
- INFERRED: 22 (38%)
- AMBIGUOUS: 0 (0%)

---

*Part of the graphify knowledge wiki. See [index](index.md) to navigate.*