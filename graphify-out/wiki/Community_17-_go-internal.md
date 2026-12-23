# Community 17: go/internal

> 80 nodes · cohesion 0.05

## Key Concepts

- **gorm.io/gorm.DB** (31 connections)
- **InitModule()** (29 connections) — `go/internal/modules/docs/module.go`
- **NodeService** (28 connections) — `go/internal/modules/docs/service/node_service.go`
- **CanvasService** (21 connections) — `go/internal/modules/docs/service/canvas_service.go`
- **Module** (19 connections) — `go/internal/modules/docs/module.go`
- **setupTestYjsService()** (13 connections) — `go/internal/modules/docs/service/yjs_service_test.go`
- **setupTestCanvasService()** (12 connections) — `go/internal/modules/docs/service/canvas_service_test.go`
- **RevisionRepository** (11 connections) — `go/internal/modules/docs/repository/revision_repository.go`
- **.SyncFolders()** (10 connections) — `go/internal/modules/docs/service/folder_service.go`
- **DocRevision** (9 connections) — `go/internal/modules/docs/domain/revision.go`
- **setupTestDocsService()** (9 connections) — `go/internal/modules/docs/service/docs_service_test.go`
- **NewYjsService()** (9 connections) — `go/internal/modules/docs/service/yjs_service.go`
- **FolderService** (9 connections) — `go/internal/modules/docs/service/folder_service.go`
- **FolderRepository** (8 connections) — `go/internal/modules/docs/repository/folder_repository.go`
- **.GetRevisionsByDocID()** (8 connections) — `go/internal/modules/docs/repository/revision_repository.go`
- **YjsRepository** (8 connections) — `go/internal/modules/docs/repository/yjs_repository.go`
- **Folder** (7 connections) — `go/internal/modules/docs/domain/folder.go`
- **FolderDto** (7 connections) — `go/internal/modules/docs/dto/folder_dto.go`
- **NewDocRepository()** (7 connections) — `go/internal/modules/docs/repository/doc_repository.go`
- **NewRevisionRepository()** (7 connections) — `go/internal/modules/docs/repository/revision_repository.go`
- **NewDocsService()** (7 connections) — `go/internal/modules/docs/service/docs_service.go`
- **TestNodeService_SyncAndCycleCheck()** (7 connections) — `go/internal/modules/docs/service/node_service_test.go`
- **.SyncFolders()** (7 connections) — `go/internal/modules/docs/service/folder_service.go`
- **folderServiceImpl** (7 connections) — `go/internal/modules/docs/service/folder_service.go`
- **.ListFolders()** (7 connections) — `go/internal/modules/docs/service/folder_service.go`
- *... and 55 more nodes in this community*

## Relationships

- [Community 31: go/internal](Community_31-_go-internal.md) (44 shared connections)
- [Community 11: go/internal](Community_11-_go-internal.md) (31 shared connections)
- [Community 12: go/internal](Community_12-_go-internal.md) (30 shared connections)
- [Community 21: go/internal](Community_21-_go-internal.md) (27 shared connections)
- [Community 19: go/internal](Community_19-_go-internal.md) (20 shared connections)
- [Community 33: go/internal](Community_33-_go-internal.md) (16 shared connections)
- [Community 30: go/internal, go/cmd](Community_30-_go-internal,_go-cmd.md) (16 shared connections)
- [Community 28: go/internal, go/cmd](Community_28-_go-internal,_go-cmd.md) (10 shared connections)
- [Community 14: go/internal](Community_14-_go-internal.md) (8 shared connections)
- [Community 13: go/internal](Community_13-_go-internal.md) (2 shared connections)
- [Community 53: go/internal](Community_53-_go-internal.md) (2 shared connections)
- [Community 37: go/internal, go/cmd](Community_37-_go-internal,_go-cmd.md) (1 shared connections)

## Source Files

- `go/internal/modules/docs/delivery/canvas_handler.go`
- `go/internal/modules/docs/delivery/folder_handler.go`
- `go/internal/modules/docs/delivery/node_handler.go`
- `go/internal/modules/docs/domain/folder.go`
- `go/internal/modules/docs/domain/revision.go`
- `go/internal/modules/docs/domain/yjs.go`
- `go/internal/modules/docs/dto/folder_dto.go`
- `go/internal/modules/docs/module.go`
- `go/internal/modules/docs/repository/canvas_repository.go`
- `go/internal/modules/docs/repository/doc_repository.go`
- `go/internal/modules/docs/repository/folder_repository.go`
- `go/internal/modules/docs/repository/node_repository.go`
- `go/internal/modules/docs/repository/revision_repository.go`
- `go/internal/modules/docs/repository/yjs_repository.go`
- `go/internal/modules/docs/service/canvas_service.go`
- `go/internal/modules/docs/service/canvas_service_test.go`
- `go/internal/modules/docs/service/docs_service.go`
- `go/internal/modules/docs/service/docs_service_test.go`
- `go/internal/modules/docs/service/folder_service.go`
- `go/internal/modules/docs/service/folder_service_test.go`

## Audit Trail

- EXTRACTED: 319 (86%)
- INFERRED: 51 (14%)
- AMBIGUOUS: 0 (0%)

---

*Part of the graphify knowledge wiki. See [index](index.md) to navigate.*