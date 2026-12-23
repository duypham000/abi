# Community 13: go/internal

> 89 nodes · cohesion 0.05

## Key Concepts

- **UserRepository** (25 connections) — `go/internal/modules/auth/repository/user_repository.go`
- **auth_dto.go** (23 connections) — `go/internal/modules/auth/dto/auth_dto.go`
- **userRepositoryImpl** (21 connections) — `go/internal/modules/auth/repository/user_repository.go`
- **authServiceImpl** (19 connections) — `go/internal/modules/auth/service/auth_service.go`
- **User** (17 connections) — `go/internal/modules/auth/domain/user.go`
- **APIKey** (14 connections) — `go/internal/modules/auth/domain/api_key.go`
- **APIKeyDto** (12 connections) — `go/internal/modules/auth/dto/auth_dto.go`
- **.generateTokenPair()** (11 connections) — `go/internal/modules/auth/service/auth_service.go`
- **TokenResponse** (10 connections) — `go/internal/modules/auth/dto/auth_dto.go`
- **.CreateAPIKey()** (10 connections) — `go/internal/modules/auth/service/auth_service.go`
- **.Register()** (10 connections) — `go/internal/modules/auth/service/auth_service.go`
- **.Login()** (9 connections) — `go/internal/modules/auth/service/auth_service.go`
- **.RefreshToken()** (9 connections) — `go/internal/modules/auth/service/auth_service.go`
- **Role** (8 connections) — `go/internal/modules/auth/domain/user.go`
- **.FindAPIKeyByID()** (8 connections) — `go/internal/modules/auth/repository/user_repository.go`
- **.RotateAPIKey()** (8 connections) — `go/internal/modules/auth/service/auth_service.go`
- **.UpdateAPIKey()** (8 connections) — `go/internal/modules/auth/service/auth_service.go`
- **ToAPIKeyDto()** (7 connections) — `go/internal/modules/auth/dto/auth_dto.go`
- **.FindByID()** (7 connections) — `go/internal/modules/auth/repository/user_repository.go`
- **RefreshToken** (6 connections) — `go/internal/modules/auth/domain/refresh_token.go`
- **APIKeyConfigDto** (6 connections) — `go/internal/modules/auth/dto/auth_dto.go`
- **UserDto** (6 connections) — `go/internal/modules/auth/dto/auth_dto.go`
- **.CreateAPIKey()** (6 connections) — `go/internal/modules/auth/repository/user_repository.go`
- **.FindAPIKeyByHash()** (6 connections) — `go/internal/modules/auth/repository/user_repository.go`
- **.FindByIdentifier()** (6 connections) — `go/internal/modules/auth/repository/user_repository.go`
- *... and 64 more nodes in this community*

## Relationships

- [Community 12: go/internal](Community_12-_go-internal.md) (60 shared connections)
- [Community 28: go/internal, go/cmd](Community_28-_go-internal,_go-cmd.md) (31 shared connections)
- [Community 37: go/internal, go/cmd](Community_37-_go-internal,_go-cmd.md) (19 shared connections)
- [Community 21: go/internal](Community_21-_go-internal.md) (13 shared connections)
- [Community 17: go/internal](Community_17-_go-internal.md) (2 shared connections)
- [Community 30: go/internal, go/cmd](Community_30-_go-internal,_go-cmd.md) (1 shared connections)

## Source Files

- `go/internal/infrastructure/security/api_key.go`
- `go/internal/modules/auth/domain/api_key.go`
- `go/internal/modules/auth/domain/refresh_token.go`
- `go/internal/modules/auth/domain/user.go`
- `go/internal/modules/auth/dto/auth_dto.go`
- `go/internal/modules/auth/repository/user_repository.go`
- `go/internal/modules/auth/service/auth_service.go`

## Audit Trail

- EXTRACTED: 259 (78%)
- INFERRED: 72 (22%)
- AMBIGUOUS: 0 (0%)

---

*Part of the graphify knowledge wiki. See [index](index.md) to navigate.*