# Community 76: mini-editor/src

> 31 nodes · cohesion 0.14

## Key Concepts

- **AgentUIMessage** (29 connections) — `mini-editor/src/core/interfaces/agent/message.ts`
- **AgentRuntimeConfig** (23 connections) — `mini-editor/src/core/interfaces/agent/config.ts`
- **httpAgentTransport.ts** (15 connections) — `mini-editor/src/infrastructure/agent/transport/httpAgentTransport.ts`
- **mockAgentTransport.ts** (15 connections) — `mini-editor/src/infrastructure/agent/transport/mockAgentTransport.ts`
- **agentTransportFactory.ts** (10 connections) — `mini-editor/src/infrastructure/agent/transport/agentTransportFactory.ts`
- **HttpAgentTransport** (9 connections) — `mini-editor/src/infrastructure/agent/transport/httpAgentTransport.ts`
- **.createUnderlyingTransport()** (8 connections) — `mini-editor/src/infrastructure/agent/transport/httpAgentTransport.ts`
- **.sendMessages()** (8 connections) — `mini-editor/src/infrastructure/agent/transport/mockAgentTransport.ts`
- **DynamicAgentTransport** (6 connections) — `mini-editor/src/infrastructure/agent/transport/agentTransportFactory.ts`
- **MockAgentTransport** (5 connections) — `mini-editor/src/infrastructure/agent/transport/mockAgentTransport.ts`
- **resolveScenarioRunner()** (5 connections) — `mini-editor/src/infrastructure/agent/transport/mockScenarios/index.ts`
- **createAgentTransport()** (4 connections) — `mini-editor/src/infrastructure/agent/transport/agentTransportFactory.ts`
- **.constructor()** (4 connections) — `mini-editor/src/infrastructure/agent/transport/agentTransportFactory.ts`
- **.reconnectToStream()** (4 connections) — `mini-editor/src/infrastructure/agent/transport/httpAgentTransport.ts`
- **.sendMessages()** (4 connections) — `mini-editor/src/infrastructure/agent/transport/httpAgentTransport.ts`
- **createScenarioReadableStream()** (4 connections) — `mini-editor/src/infrastructure/agent/transport/mockScenarios/streamBuilder.ts`
- **RestoreUndoSnapshot** (4 connections) — `mini-editor/src/presentation/features/agent/store/agentStore.ts`
- **.reconnectToStream()** (3 connections) — `mini-editor/src/infrastructure/agent/transport/agentTransportFactory.ts`
- **.sendMessages()** (3 connections) — `mini-editor/src/infrastructure/agent/transport/agentTransportFactory.ts`
- **resolveApiUrl()** (3 connections) — `mini-editor/src/infrastructure/agent/transport/httpAgentTransport.ts`
- **SessionMetaGetter** (3 connections) — `mini-editor/src/infrastructure/agent/transport/httpAgentTransport.ts`
- **.constructor()** (2 connections) — `mini-editor/src/infrastructure/agent/transport/httpAgentTransport.ts`
- **normalizeHeaders()** (2 connections) — `mini-editor/src/infrastructure/agent/transport/httpAgentTransport.ts`
- **abortableDelay()** (2 connections) — `mini-editor/src/infrastructure/agent/transport/mockAgentTransport.ts`
- **extractMessageFiles()** (2 connections) — `mini-editor/src/infrastructure/agent/transport/mockAgentTransport.ts`
- *... and 6 more nodes in this community*

## Relationships

- [Community 26: mini-editor/src](Community_26-_mini-editor-src.md) (17 shared connections)
- [Community 65: mini-editor/src](Community_65-_mini-editor-src.md) (10 shared connections)
- [Community 9: mini-editor/src](Community_9-_mini-editor-src.md) (6 shared connections)
- [Community 8: mini-editor/src](Community_8-_mini-editor-src.md) (5 shared connections)
- [Community 62: mini-editor/src](Community_62-_mini-editor-src.md) (5 shared connections)
- [Community 64: mini-editor/src](Community_64-_mini-editor-src.md) (4 shared connections)
- [Community 71: mini-editor/src](Community_71-_mini-editor-src.md) (3 shared connections)
- [Community 46: mini-editor/src](Community_46-_mini-editor-src.md) (3 shared connections)
- [Community 77: mini-editor/src](Community_77-_mini-editor-src.md) (3 shared connections)
- [Community 5: mini-editor/src](Community_5-_mini-editor-src.md) (2 shared connections)
- [Community 36: mini-editor/src](Community_36-_mini-editor-src.md) (2 shared connections)
- [Community 7: mini-editor/src](Community_7-_mini-editor-src.md) (1 shared connections)

## Source Files

- `mini-editor/src/core/interfaces/agent/config.ts`
- `mini-editor/src/core/interfaces/agent/message.ts`
- `mini-editor/src/infrastructure/agent/transport/agentTransportFactory.ts`
- `mini-editor/src/infrastructure/agent/transport/httpAgentTransport.ts`
- `mini-editor/src/infrastructure/agent/transport/mockAgentTransport.ts`
- `mini-editor/src/infrastructure/agent/transport/mockScenarios/index.ts`
- `mini-editor/src/infrastructure/agent/transport/mockScenarios/streamBuilder.ts`
- `mini-editor/src/presentation/features/agent/store/agentStore.ts`

## Audit Trail

- EXTRACTED: 124 (98%)
- INFERRED: 2 (2%)
- AMBIGUOUS: 0 (0%)

---

*Part of the graphify knowledge wiki. See [index](index.md) to navigate.*