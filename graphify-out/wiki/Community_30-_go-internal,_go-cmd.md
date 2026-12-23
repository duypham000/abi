# Community 30: go/internal, go/cmd

> 61 nodes · cohesion 0.08

## Key Concepts

- **testing.T** (66 connections)
- **gemops_client.go** (32 connections) — `go/internal/modules/agent/client/gemops_client.go`
- **agent_service_test.go** (24 connections) — `go/internal/modules/agent/service/agent_service_test.go`
- **.StreamChat()** (24 connections) — `go/internal/modules/agent/service/agent_service.go`
- **gemops_client_test.go** (23 connections) — `go/internal/modules/agent/client/gemops_client_test.go`
- **NewGemOpsClient()** (15 connections) — `go/internal/modules/agent/client/gemops_client.go`
- **NewAgentService()** (12 connections) — `go/internal/modules/agent/service/agent_service.go`
- **setupTestAuthService()** (12 connections) — `go/internal/modules/auth/service/auth_service_test.go`
- **.GetStatus()** (11 connections) — `go/internal/modules/agent/client/gemops_client.go`
- **setupMCPTestRouter()** (11 connections) — `go/internal/modules/mcp/server_test.go`
- **.Info()** (9 connections) — `go/internal/modules/agent/client/gemops_client.go`
- **TestAgentService_SessionsAndResetFlags()** (9 connections) — `go/internal/modules/agent/service/agent_service_test.go`
- **TestStreamChat_CancelOnContextDone()** (8 connections) — `go/internal/modules/agent/service/agent_service_test.go`
- **TestStreamChat_PermissionApprovalAndDeny()** (8 connections) — `go/internal/modules/agent/service/agent_service_test.go`
- **TestStreamChat_TextReasoningToolUsage()** (8 connections) — `go/internal/modules/agent/service/agent_service_test.go`
- **callMCP()** (8 connections) — `go/internal/modules/mcp/server_test.go`
- **setupTestRouter()** (7 connections) — `go/internal/modules/agent/delivery/agent_handler_test.go`
- **newFakeGemOpsServer()** (7 connections) — `go/internal/modules/agent/service/agent_service_test.go`
- **TestStreamChat_UpstreamConflictReturnsError()** (7 connections) — `go/internal/modules/agent/service/agent_service_test.go`
- **github.com/gin-gonic/gin.Engine** (7 connections)
- **fakeGemOpsServer** (7 connections) — `go/internal/modules/agent/service/agent_service_test.go`
- **NewGemOpsClientWithOptions()** (6 connections) — `go/internal/modules/agent/client/gemops_client.go`
- **TestGemOpsClient_AutoDetectsGemOpsWebGatewayPrefixAndAuth()** (6 connections) — `go/internal/modules/agent/client/gemops_client_test.go`
- **TestGemOpsClient_UnixSocketTransport()** (6 connections) — `go/internal/modules/agent/client/gemops_client_test.go`
- **callTool()** (6 connections) — `go/internal/modules/mcp/server_test.go`
- *... and 36 more nodes in this community*

## Relationships

- [Community 3: go/internal](Community_3-_go-internal.md) (42 shared connections)
- [Community 37: go/internal, go/cmd](Community_37-_go-internal,_go-cmd.md) (38 shared connections)
- [Community 28: go/internal, go/cmd](Community_28-_go-internal,_go-cmd.md) (23 shared connections)
- [Community 17: go/internal](Community_17-_go-internal.md) (16 shared connections)
- [Community 35: go/internal](Community_35-_go-internal.md) (13 shared connections)
- [Community 31: go/internal](Community_31-_go-internal.md) (11 shared connections)
- [Community 86: go/internal](Community_86-_go-internal.md) (11 shared connections)
- [Community 12: go/internal](Community_12-_go-internal.md) (8 shared connections)
- [Community 34: go/internal](Community_34-_go-internal.md) (6 shared connections)
- [Community 53: go/internal](Community_53-_go-internal.md) (3 shared connections)
- [Community 43: go/internal](Community_43-_go-internal.md) (2 shared connections)
- [Community 14: go/internal](Community_14-_go-internal.md) (2 shared connections)

## Source Files

- `go/cmd/server/github_integration_test.go`
- `go/cmd/server/server_test.go`
- `go/internal/infrastructure/security/api_key.go`
- `go/internal/modules/agent/client/gemops_client.go`
- `go/internal/modules/agent/client/gemops_client_test.go`
- `go/internal/modules/agent/delivery/agent_handler_test.go`
- `go/internal/modules/agent/service/agent_service.go`
- `go/internal/modules/agent/service/agent_service_test.go`
- `go/internal/modules/auth/service/auth_service_test.go`
- `go/internal/modules/docs/service/canvas_service_test.go`
- `go/internal/modules/docs/service/docs_service_test.go`
- `go/internal/modules/docs/service/yjs_service_test.go`
- `go/internal/modules/mcp/server_test.go`

## Audit Trail

- EXTRACTED: 269 (85%)
- INFERRED: 49 (15%)
- AMBIGUOUS: 0 (0%)

---

*Part of the graphify knowledge wiki. See [index](index.md) to navigate.*