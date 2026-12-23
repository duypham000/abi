# Community 21: go/internal

> 67 nodes · cohesion 0.07

## Key Concepts

- **time.Time** (46 connections)
- **Node** (15 connections) — `go/internal/modules/docs/domain/node.go`
- **NodeDto** (14 connections) — `go/internal/modules/docs/dto/node_dto.go`
- **NodeRepository** (14 connections) — `go/internal/modules/docs/repository/node_repository.go`
- **nodeServiceImpl** (13 connections) — `go/internal/modules/docs/service/node_service.go`
- **.SyncNodes()** (12 connections) — `go/internal/modules/docs/service/node_service.go`
- **.UpdateNode()** (12 connections) — `go/internal/modules/docs/service/node_service.go`
- **nodeRepositoryImpl** (11 connections) — `go/internal/modules/docs/repository/node_repository.go`
- **.ValidateAPIKey()** (10 connections) — `go/internal/modules/auth/service/auth_service.go`
- **ToNodeDto()** (9 connections) — `go/internal/modules/docs/dto/node_dto.go`
- **.List()** (9 connections) — `go/internal/modules/docs/repository/node_repository.go`
- **.CreateNode()** (9 connections) — `go/internal/modules/docs/service/node_service.go`
- **.BatchMoveNodes()** (7 connections) — `go/internal/modules/docs/service/node_service.go`
- **.SyncNodes()** (7 connections) — `go/internal/modules/docs/service/node_service.go`
- **.UpsertFromLegacy()** (7 connections) — `go/internal/modules/docs/service/node_service.go`
- **.GetNodeByID()** (7 connections) — `go/internal/modules/docs/service/node_service.go`
- **.ListNodes()** (7 connections) — `go/internal/modules/docs/service/node_service.go`
- **MigrateLegacyToNodes()** (6 connections) — `go/internal/modules/docs/service/node_migration.go`
- **ComputeNodeHash()** (6 connections) — `go/internal/modules/docs/service/node_service.go`
- **NodeListFilter** (6 connections) — `go/internal/modules/docs/repository/node_repository.go`
- **.BatchSoftDelete()** (6 connections) — `go/internal/modules/docs/repository/node_repository.go`
- **.FindByID()** (6 connections) — `go/internal/modules/docs/repository/node_repository.go`
- **.UpsertBatchLWW()** (6 connections) — `go/internal/modules/docs/repository/node_repository.go`
- **APIKeyClaims** (6 connections) — `go/internal/infrastructure/security/api_key.go`
- **.CreateNode()** (6 connections) — `go/internal/modules/docs/service/node_service.go`
- *... and 42 more nodes in this community*

## Relationships

- [Community 12: go/internal](Community_12-_go-internal.md) (49 shared connections)
- [Community 17: go/internal](Community_17-_go-internal.md) (27 shared connections)
- [Community 31: go/internal](Community_31-_go-internal.md) (20 shared connections)
- [Community 13: go/internal](Community_13-_go-internal.md) (13 shared connections)
- [Community 33: go/internal](Community_33-_go-internal.md) (9 shared connections)
- [Community 11: go/internal](Community_11-_go-internal.md) (7 shared connections)
- [Community 19: go/internal](Community_19-_go-internal.md) (7 shared connections)
- [Community 28: go/internal, go/cmd](Community_28-_go-internal,_go-cmd.md) (7 shared connections)
- [Community 119: go/internal](Community_119-_go-internal.md) (3 shared connections)
- [Community 37: go/internal, go/cmd](Community_37-_go-internal,_go-cmd.md) (2 shared connections)
- [Community 53: go/internal](Community_53-_go-internal.md) (2 shared connections)
- [Community 114: go/internal](Community_114-_go-internal.md) (2 shared connections)

## Source Files

- `go/internal/infrastructure/security/api_key.go`
- `go/internal/infrastructure/security/jwt.go`
- `go/internal/modules/auth/repository/user_repository.go`
- `go/internal/modules/auth/service/auth_service.go`
- `go/internal/modules/docs/domain/node.go`
- `go/internal/modules/docs/dto/node_dto.go`
- `go/internal/modules/docs/repository/node_repository.go`
- `go/internal/modules/docs/service/folder_service.go`
- `go/internal/modules/docs/service/node_migration.go`
- `go/internal/modules/docs/service/node_service.go`

## Audit Trail

- EXTRACTED: 230 (77%)
- INFERRED: 67 (23%)
- AMBIGUOUS: 0 (0%)

---

*Part of the graphify knowledge wiki. See [index](index.md) to navigate.*