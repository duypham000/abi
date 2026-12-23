# Community 37: go/internal, go/cmd

> 57 nodes · cohesion 0.17

## Key Concepts

- **go_pkg_time** (61 connections)
- **security/api_key.go** (40 connections) — `go/internal/infrastructure/security/api_key.go`
- **go_pkg_strings** (38 connections)
- **main.go** (36 connections) — `go/cmd/server/main.go`
- **mcp/server_test.go** (36 connections) — `go/internal/modules/mcp/server_test.go`
- **jwt.go** (35 connections) — `go/internal/infrastructure/security/jwt.go`
- **jwt_test.go** (34 connections) — `go/internal/infrastructure/security/jwt_test.go`
- **middleware.go** (34 connections) — `go/internal/infrastructure/security/middleware.go`
- **password_test.go** (31 connections) — `go/internal/infrastructure/security/password_test.go`
- **password.go** (29 connections) — `go/internal/infrastructure/security/password.go`
- **api_key_test.go** (28 connections) — `go/internal/modules/auth/api_key_test.go`
- **auth/module.go** (28 connections) — `go/internal/modules/auth/module.go`
- **server/server_test.go** (26 connections) — `go/cmd/server/server_test.go`
- **response/response.go** (26 connections) — `go/internal/infrastructure/response/response.go`
- **auth_service.go** (26 connections) — `go/internal/modules/auth/service/auth_service.go`
- **auth_service_test.go** (26 connections) — `go/internal/modules/auth/service/auth_service_test.go`
- **go_pkg_github_com_gin_gonic_gin** (25 connections)
- **github_integration_test.go** (24 connections) — `go/cmd/server/github_integration_test.go`
- **agent_handler.go** (24 connections) — `go/internal/modules/agent/delivery/agent_handler.go`
- **go_pkg_net_http** (22 connections)
- **agent_handler_test.go** (21 connections) — `go/internal/modules/agent/delivery/agent_handler_test.go`
- **postgres_integration_test.go** (19 connections) — `go/internal/infrastructure/database/postgres_integration_test.go`
- **go_pkg_testing** (19 connections)
- **rotator_test.go** (18 connections) — `go/internal/modules/stt/service/rotator_test.go`
- **agent/module.go** (17 connections) — `go/internal/modules/agent/module.go`
- *... and 32 more nodes in this community*

## Relationships

- [Community 31: go/internal](Community_31-_go-internal.md) (161 shared connections)
- [Community 35: go/internal](Community_35-_go-internal.md) (61 shared connections)
- [Community 30: go/internal, go/cmd](Community_30-_go-internal,_go-cmd.md) (38 shared connections)
- [Community 28: go/internal, go/cmd](Community_28-_go-internal,_go-cmd.md) (34 shared connections)
- [Community 34: go/internal](Community_34-_go-internal.md) (30 shared connections)
- [Community 13: go/internal](Community_13-_go-internal.md) (19 shared connections)
- [Community 122: go/config, go/internal](Community_122-_go-config,_go-internal.md) (12 shared connections)
- [Community 86: go/internal](Community_86-_go-internal.md) (6 shared connections)
- [Community 14: go/internal](Community_14-_go-internal.md) (5 shared connections)
- [Community 33: go/internal](Community_33-_go-internal.md) (5 shared connections)
- [Community 3: go/internal](Community_3-_go-internal.md) (5 shared connections)
- [Community 128: go/internal, go/config](Community_128-_go-internal,_go-config.md) (5 shared connections)

## Source Files

- `go/cmd/server/github_integration_test.go`
- `go/cmd/server/main.go`
- `go/cmd/server/server_test.go`
- `go/internal/infrastructure/database/database.go`
- `go/internal/infrastructure/database/postgres_integration_test.go`
- `go/internal/infrastructure/response/response.go`
- `go/internal/infrastructure/security/api_key.go`
- `go/internal/infrastructure/security/jwt.go`
- `go/internal/infrastructure/security/jwt_test.go`
- `go/internal/infrastructure/security/middleware.go`
- `go/internal/infrastructure/security/password.go`
- `go/internal/infrastructure/security/password_test.go`
- `go/internal/modules/agent/delivery/agent_handler.go`
- `go/internal/modules/agent/delivery/agent_handler_test.go`
- `go/internal/modules/agent/module.go`
- `go/internal/modules/auth/api_key_test.go`
- `go/internal/modules/auth/delivery/http_handler.go`
- `go/internal/modules/auth/domain/api_key.go`
- `go/internal/modules/auth/domain/refresh_token.go`
- `go/internal/modules/auth/domain/user.go`

## Audit Trail

- EXTRACTED: 661 (100%)
- INFERRED: 0 (0%)
- AMBIGUOUS: 0 (0%)

---

*Part of the graphify knowledge wiki. See [index](index.md) to navigate.*