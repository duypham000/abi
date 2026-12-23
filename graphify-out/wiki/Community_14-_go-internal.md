# Community 14: go/internal

> 89 nodes · cohesion 0.08

## Key Concepts

- **Server** (46 connections) — `go/internal/modules/mcp/server.go`
- **protocol.go** (35 connections) — `go/internal/modules/mcp/protocol.go`
- **encoding/json.RawMessage** (34 connections)
- **textResult()** (27 connections) — `go/internal/modules/mcp/protocol.go`
- **CallToolResult** (27 connections) — `go/internal/modules/mcp/protocol.go`
- **jsonResult()** (26 connections) — `go/internal/modules/mcp/protocol.go`
- **decodeArgs()** (24 connections) — `go/internal/modules/mcp/tools_docs.go`
- **.registerDocsTools()** (18 connections) — `go/internal/modules/mcp/tools_docs.go`
- **.handleCanvasDeleteElements()** (13 connections) — `go/internal/modules/mcp/tools_canvas.go`
- **.handleCanvasUpdateElements()** (13 connections) — `go/internal/modules/mcp/tools_canvas.go`
- **.registerCanvasTools()** (13 connections) — `go/internal/modules/mcp/tools_canvas.go`
- **.dispatch()** (12 connections) — `go/internal/modules/mcp/server.go`
- **.handleCanvasAddElements()** (12 connections) — `go/internal/modules/mcp/tools_canvas.go`
- **InitModule()** (11 connections) — `go/internal/modules/mcp/module.go`
- **.handleCanvasGet()** (11 connections) — `go/internal/modules/mcp/tools_canvas.go`
- **.handleDocsGet()** (11 connections) — `go/internal/modules/mcp/tools_docs.go`
- **.UpdateDoc()** (11 connections) — `go/internal/modules/docs/service/docs_service.go`
- **.handleCanvasCreate()** (10 connections) — `go/internal/modules/mcp/tools_canvas.go`
- **.handleDocsAppendContent()** (10 connections) — `go/internal/modules/mcp/tools_docs.go`
- **.handleDocsCreate()** (10 connections) — `go/internal/modules/mcp/tools_docs.go`
- **.handleDocsPatchContent()** (10 connections) — `go/internal/modules/mcp/tools_docs.go`
- **.handleDocsSetFlags()** (10 connections) — `go/internal/modules/mcp/tools_docs.go`
- **.handleDocsUpdate()** (10 connections) — `go/internal/modules/mcp/tools_docs.go`
- **.handleYjsMintToken()** (10 connections) — `go/internal/modules/mcp/tools_canvas.go`
- **.GetCanvasByID()** (10 connections) — `go/internal/modules/docs/service/canvas_service.go`
- *... and 64 more nodes in this community*

## Relationships

- [Community 12: go/internal](Community_12-_go-internal.md) (33 shared connections)
- [Community 19: go/internal](Community_19-_go-internal.md) (21 shared connections)
- [Community 11: go/internal](Community_11-_go-internal.md) (16 shared connections)
- [Community 31: go/internal](Community_31-_go-internal.md) (14 shared connections)
- [Community 17: go/internal](Community_17-_go-internal.md) (8 shared connections)
- [Community 28: go/internal, go/cmd](Community_28-_go-internal,_go-cmd.md) (6 shared connections)
- [Community 37: go/internal, go/cmd](Community_37-_go-internal,_go-cmd.md) (5 shared connections)
- [Community 33: go/internal](Community_33-_go-internal.md) (4 shared connections)
- [Community 119: go/internal](Community_119-_go-internal.md) (3 shared connections)
- [Community 30: go/internal, go/cmd](Community_30-_go-internal,_go-cmd.md) (2 shared connections)
- [Community 35: go/internal](Community_35-_go-internal.md) (1 shared connections)
- [Community 3: go/internal](Community_3-_go-internal.md) (1 shared connections)

## Source Files

- `go/internal/modules/docs/service/canvas_service.go`
- `go/internal/modules/docs/service/docs_service.go`
- `go/internal/modules/mcp/http_handler.go`
- `go/internal/modules/mcp/module.go`
- `go/internal/modules/mcp/prompts.go`
- `go/internal/modules/mcp/protocol.go`
- `go/internal/modules/mcp/resources.go`
- `go/internal/modules/mcp/server.go`
- `go/internal/modules/mcp/server_test.go`
- `go/internal/modules/mcp/tools_canvas.go`
- `go/internal/modules/mcp/tools_docs.go`

## Audit Trail

- EXTRACTED: 279 (67%)
- INFERRED: 139 (33%)
- AMBIGUOUS: 0 (0%)

---

*Part of the graphify knowledge wiki. See [index](index.md) to navigate.*