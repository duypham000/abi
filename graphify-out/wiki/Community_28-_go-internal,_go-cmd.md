# Community 28: go/internal, go/cmd

> 63 nodes · cohesion 0.07

## Key Concepts

- **JWTManager** (24 connections) — `go/internal/infrastructure/security/jwt.go`
- **.RegisterRoutes()** (23 connections) — `go/internal/modules/auth/module.go`
- **AuthService** (21 connections) — `go/internal/modules/auth/service/auth_service.go`
- **main()** (19 connections) — `go/cmd/server/main.go`
- **AuthHandler** (17 connections) — `go/internal/modules/auth/delivery/http_handler.go`
- **AuthMiddleware()** (15 connections) — `go/internal/infrastructure/security/middleware.go`
- **InitModuleWithConfig()** (15 connections) — `go/internal/modules/auth/module.go`
- **NewJWTManager()** (14 connections) — `go/internal/infrastructure/security/jwt.go`
- **setupTestServer()** (13 connections) — `go/cmd/server/server_test.go`
- **setupGitHubIntegrationServer()** (12 connections) — `go/cmd/server/github_integration_test.go`
- **setupAuthTestRouter()** (12 connections) — `go/internal/modules/auth/api_key_test.go`
- **TestMCP_AdminAPIKeyAuthAndManagement()** (10 connections) — `go/internal/modules/mcp/server_test.go`
- **.RegisterRoutes()** (10 connections) — `go/internal/modules/mcp/module.go`
- **InitModule()** (9 connections) — `go/internal/modules/auth/module.go`
- **InitModule()** (9 connections) — `go/internal/modules/github/module.go`
- **Module** (8 connections) — `go/internal/modules/auth/module.go`
- **.DeleteAPIKey()** (8 connections) — `go/internal/modules/auth/delivery/http_handler.go`
- **.Login()** (8 connections) — `go/internal/modules/auth/delivery/http_handler.go`
- **.RevokeAPIKey()** (8 connections) — `go/internal/modules/auth/delivery/http_handler.go`
- **.RotateAPIKey()** (8 connections) — `go/internal/modules/auth/delivery/http_handler.go`
- **Module** (8 connections) — `go/internal/modules/github/module.go`
- **InitDB()** (8 connections) — `go/internal/infrastructure/database/database.go`
- **Unauthorized()** (8 connections) — `go/internal/infrastructure/response/response.go`
- **.CreateAPIKey()** (7 connections) — `go/internal/modules/auth/delivery/http_handler.go`
- **.GetMe()** (7 connections) — `go/internal/modules/auth/delivery/http_handler.go`
- *... and 38 more nodes in this community*

## Relationships

- [Community 37: go/internal, go/cmd](Community_37-_go-internal,_go-cmd.md) (34 shared connections)
- [Community 33: go/internal](Community_33-_go-internal.md) (33 shared connections)
- [Community 13: go/internal](Community_13-_go-internal.md) (31 shared connections)
- [Community 70: go/internal](Community_70-_go-internal.md) (28 shared connections)
- [Community 30: go/internal, go/cmd](Community_30-_go-internal,_go-cmd.md) (23 shared connections)
- [Community 43: go/internal](Community_43-_go-internal.md) (13 shared connections)
- [Community 17: go/internal](Community_17-_go-internal.md) (10 shared connections)
- [Community 21: go/internal](Community_21-_go-internal.md) (7 shared connections)
- [Community 14: go/internal](Community_14-_go-internal.md) (6 shared connections)
- [Community 128: go/internal, go/config](Community_128-_go-internal,_go-config.md) (6 shared connections)
- [Community 12: go/internal](Community_12-_go-internal.md) (5 shared connections)
- [Community 35: go/internal](Community_35-_go-internal.md) (4 shared connections)

## Source Files

- `go/cmd/server/github_integration_test.go`
- `go/cmd/server/main.go`
- `go/cmd/server/server_test.go`
- `go/internal/infrastructure/database/database.go`
- `go/internal/infrastructure/response/response.go`
- `go/internal/infrastructure/security/api_key.go`
- `go/internal/infrastructure/security/jwt.go`
- `go/internal/infrastructure/security/jwt_test.go`
- `go/internal/infrastructure/security/middleware.go`
- `go/internal/modules/auth/api_key_test.go`
- `go/internal/modules/auth/delivery/http_handler.go`
- `go/internal/modules/auth/module.go`
- `go/internal/modules/auth/service/auth_service.go`
- `go/internal/modules/github/delivery/github_handler.go`
- `go/internal/modules/github/module.go`
- `go/internal/modules/mcp/http_handler.go`
- `go/internal/modules/mcp/module.go`
- `go/internal/modules/mcp/server_test.go`

## Audit Trail

- EXTRACTED: 274 (80%)
- INFERRED: 68 (20%)
- AMBIGUOUS: 0 (0%)

---

*Part of the graphify knowledge wiki. See [index](index.md) to navigate.*