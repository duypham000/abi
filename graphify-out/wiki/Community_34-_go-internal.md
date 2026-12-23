# Community 34: go/internal

> 60 nodes · cohesion 0.07

## Key Concepts

- **groq.go** (23 connections) — `go/internal/modules/stt/provider/groq.go`
- **deepgram.go** (19 connections) — `go/internal/modules/stt/provider/deepgram.go`
- **rotator.go** (19 connections) — `go/internal/modules/stt/service/rotator.go`
- **provider.go** (17 connections) — `go/internal/modules/stt/provider/provider.go`
- **STTService** (15 connections) — `go/internal/modules/stt/service/rotator.go`
- **time.Duration** (13 connections)
- **stt.go** (12 connections) — `go/internal/modules/stt/dto/stt.go`
- **.Transcribe()** (11 connections) — `go/internal/modules/stt/provider/groq.go`
- **.Transcribe()** (11 connections) — `go/internal/modules/stt/service/rotator.go`
- **NewSTTService()** (9 connections) — `go/internal/modules/stt/service/rotator.go`
- **.doTranscribe()** (8 connections) — `go/internal/modules/stt/provider/deepgram.go`
- **NewGroqClient()** (7 connections) — `go/internal/modules/stt/provider/groq.go`
- **TestFailoverOn429AndCooldown()** (7 connections) — `go/internal/modules/stt/service/rotator_test.go`
- **Client** (7 connections) — `go/internal/modules/stt/provider/provider.go`
- **DeepgramClient** (7 connections) — `go/internal/modules/stt/provider/deepgram.go`
- **keySlot** (7 connections) — `go/internal/modules/stt/service/rotator.go`
- **TranscribeOptions** (6 connections) — `go/internal/modules/stt/dto/stt.go`
- **NewDeepgramClient()** (6 connections) — `go/internal/modules/stt/provider/deepgram.go`
- **TestRoundRobinAlternatesProvidersAndKeys()** (6 connections) — `go/internal/modules/stt/service/rotator_test.go`
- **.Transcribe()** (6 connections) — `go/internal/modules/stt/provider/provider.go`
- **.Transcribe()** (6 connections) — `go/internal/modules/stt/provider/deepgram.go`
- **GroqClient** (6 connections) — `go/internal/modules/stt/provider/groq.go`
- **UpstreamResult** (6 connections) — `go/internal/modules/stt/provider/provider.go`
- **STTStatusResponse** (4 connections) — `go/internal/modules/stt/dto/stt.go`
- **TranscriptSegment** (4 connections) — `go/internal/modules/stt/dto/stt.go`
- *... and 35 more nodes in this community*

## Relationships

- [Community 37: go/internal, go/cmd](Community_37-_go-internal,_go-cmd.md) (30 shared connections)
- [Community 35: go/internal](Community_35-_go-internal.md) (12 shared connections)
- [Community 128: go/internal, go/config](Community_128-_go-internal,_go-config.md) (11 shared connections)
- [Community 30: go/internal, go/cmd](Community_30-_go-internal,_go-cmd.md) (6 shared connections)
- [Community 12: go/internal](Community_12-_go-internal.md) (6 shared connections)
- [Community 31: go/internal](Community_31-_go-internal.md) (5 shared connections)
- [Community 3: go/internal](Community_3-_go-internal.md) (3 shared connections)
- [Community 28: go/internal, go/cmd](Community_28-_go-internal,_go-cmd.md) (2 shared connections)
- [Community 53: go/internal](Community_53-_go-internal.md) (2 shared connections)
- [Community 21: go/internal](Community_21-_go-internal.md) (2 shared connections)
- [Community 122: go/config, go/internal](Community_122-_go-config,_go-internal.md) (1 shared connections)

## Source Files

- `go/internal/modules/stt/dto/stt.go`
- `go/internal/modules/stt/provider/deepgram.go`
- `go/internal/modules/stt/provider/groq.go`
- `go/internal/modules/stt/provider/provider.go`
- `go/internal/modules/stt/service/rotator.go`
- `go/internal/modules/stt/service/rotator_test.go`

## Audit Trail

- EXTRACTED: 180 (87%)
- INFERRED: 27 (13%)
- AMBIGUOUS: 0 (0%)

---

*Part of the graphify knowledge wiki. See [index](index.md) to navigate.*