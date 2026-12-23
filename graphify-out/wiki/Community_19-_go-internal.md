# Community 19: go/internal

> 79 nodes · cohesion 0.06

## Key Concepts

- **DocsService** (30 connections) — `go/internal/modules/docs/service/docs_service.go`
- **Doc** (25 connections) — `go/internal/modules/docs/domain/doc.go`
- **DocRepository** (21 connections) — `go/internal/modules/docs/repository/doc_repository.go`
- **docsServiceImpl** (21 connections) — `go/internal/modules/docs/service/docs_service.go`
- **.FindByID()** (16 connections) — `go/internal/modules/docs/repository/doc_repository.go`
- **docRepositoryImpl** (16 connections) — `go/internal/modules/docs/repository/doc_repository.go`
- **DocDto** (15 connections) — `go/internal/modules/docs/dto/doc_dto.go`
- **.SyncFromGit()** (15 connections) — `go/internal/modules/docs/service/docs_service.go`
- **.CreateDoc()** (13 connections) — `go/internal/modules/docs/service/docs_service.go`
- **.UpdateDoc()** (12 connections) — `go/internal/modules/docs/service/docs_service.go`
- **ToDocDto()** (11 connections) — `go/internal/modules/docs/dto/doc_dto.go`
- **.CreateRevision()** (11 connections) — `go/internal/modules/docs/service/docs_service.go`
- **.SyncPushLocal()** (11 connections) — `go/internal/modules/docs/service/docs_service.go`
- **DocStatus** (10 connections) — `go/internal/modules/docs/domain/doc.go`
- **.UpdateDoc()** (10 connections) — `go/internal/modules/docs/repository/doc_repository.go`
- **.FindBySlug()** (9 connections) — `go/internal/modules/docs/repository/doc_repository.go`
- **DocRevisionDto** (7 connections) — `go/internal/modules/docs/dto/doc_dto.go`
- **.CreateDoc()** (7 connections) — `go/internal/modules/docs/repository/doc_repository.go`
- **.CreateDoc()** (7 connections) — `go/internal/modules/docs/service/docs_service.go`
- **.GetDocBySlug()** (7 connections) — `go/internal/modules/docs/service/docs_service.go`
- **.ListDocsWithOptions()** (7 connections) — `go/internal/modules/docs/service/docs_service.go`
- **.mirrorDocToNode()** (7 connections) — `go/internal/modules/docs/service/docs_service.go`
- **.SyncPullRemote()** (7 connections) — `go/internal/modules/docs/service/docs_service.go`
- **generateSlug()** (6 connections) — `go/internal/modules/docs/service/docs_service.go`
- **.DeleteDoc()** (6 connections) — `go/internal/modules/docs/repository/doc_repository.go`
- *... and 54 more nodes in this community*

## Relationships

- [Community 12: go/internal](Community_12-_go-internal.md) (60 shared connections)
- [Community 31: go/internal](Community_31-_go-internal.md) (21 shared connections)
- [Community 14: go/internal](Community_14-_go-internal.md) (21 shared connections)
- [Community 17: go/internal](Community_17-_go-internal.md) (20 shared connections)
- [Community 11: go/internal](Community_11-_go-internal.md) (17 shared connections)
- [Community 33: go/internal](Community_33-_go-internal.md) (13 shared connections)
- [Community 21: go/internal](Community_21-_go-internal.md) (7 shared connections)
- [Community 28: go/internal, go/cmd](Community_28-_go-internal,_go-cmd.md) (2 shared connections)
- [Community 119: go/internal](Community_119-_go-internal.md) (1 shared connections)

## Source Files

- `go/internal/modules/docs/delivery/docs_handler.go`
- `go/internal/modules/docs/domain/doc.go`
- `go/internal/modules/docs/dto/doc_dto.go`
- `go/internal/modules/docs/dto/sync_dto.go`
- `go/internal/modules/docs/repository/doc_repository.go`
- `go/internal/modules/docs/service/docs_service.go`
- `go/internal/modules/docs/service/yjs_service.go`
- `go/internal/modules/github/service/github_service.go`

## Audit Trail

- EXTRACTED: 251 (71%)
- INFERRED: 103 (29%)
- AMBIGUOUS: 0 (0%)

---

*Part of the graphify knowledge wiki. See [index](index.md) to navigate.*