package service

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"tomo-backend/internal/modules/agent/client"
	"tomo-backend/internal/modules/agent/dto"
)

// ChunkEmitter sends one AI SDK v6 UIMessageChunk object over SSE.
type ChunkEmitter func(chunk map[string]interface{}) error

// AgentBackend defines the upstream GemOps client contract used by AgentService.
type AgentBackend interface {
	Info() dto.GemOpsTransportInfo
	CheckStatus(ctx context.Context) (bool, int, string)
	GetStatus(ctx context.Context) (*dto.GemOpsStatusResponse, error)
	GetInfo(ctx context.Context) (*dto.GemOpsInfoResponse, error)
	GetUsage(ctx context.Context) (map[string]interface{}, error)
	ListHarnesses(ctx context.Context) (*dto.GemOpsHarnessesResponse, error)
	GetHarness(ctx context.Context, id string) (map[string]interface{}, error)
	GetResolvedHarness(ctx context.Context, id string) (map[string]interface{}, error)
	GetSessionConfig(ctx context.Context) (*dto.GemOpsSessionConfig, error)
	UpdateSessionConfig(ctx context.Context, cfg dto.GemOpsSessionConfig, actor string) (map[string]interface{}, error)
	StartPrompt(ctx context.Context, req dto.GemOpsPromptRequest, actor string) (*dto.GemOpsPromptResponse, error)
	ResolvePermission(ctx context.Context, permID, decision, actor string) (map[string]interface{}, error)
	Cancel(ctx context.Context) (map[string]interface{}, error)
	Reset(ctx context.Context, compact, hard bool, harnessID, conversationID string) (map[string]interface{}, error)
	ListSessions(ctx context.Context) (map[string]interface{}, error)
	DeleteSession(ctx context.Context, conversationID, harnessID string) (map[string]interface{}, error)
	GetAgyConfig(ctx context.Context) (map[string]interface{}, error)
	UpdateAgyConfig(ctx context.Context, settings map[string]interface{}, actor string) (map[string]interface{}, error)
	ListAgyPrompts(ctx context.Context) (map[string]interface{}, error)
	SaveAgyPrompt(ctx context.Context, req dto.GemOpsSavePromptRequest, actor string) (map[string]interface{}, error)
	DeleteAgyPrompt(ctx context.Context, id, actor string) (map[string]interface{}, error)
	RunAgyCommand(ctx context.Context, req dto.GemOpsCustomCommandRequest, actor string) (map[string]interface{}, error)
	ListAgyAccounts(ctx context.Context) (map[string]interface{}, error)
	GetAgyAccountUsage(ctx context.Context, id string) (map[string]interface{}, error)
	CaptureAgyAccount(ctx context.Context, body map[string]interface{}, actor string) (map[string]interface{}, error)
	ImportAgyAccount(ctx context.Context, body map[string]interface{}, actor string) (map[string]interface{}, error)
	StartAgyLogin(ctx context.Context, body map[string]interface{}, actor string) (map[string]interface{}, error)
	GetAgyLoginStatus(ctx context.Context, loginID string) (map[string]interface{}, error)
	CompleteAgyLogin(ctx context.Context, body map[string]interface{}, actor string) (map[string]interface{}, error)
	CancelAgyLogin(ctx context.Context, loginID, actor string) (map[string]interface{}, error)
	ActivateAgyAccount(ctx context.Context, id string, force bool, actor string) (map[string]interface{}, error)
	DeleteAgyAccount(ctx context.Context, id string, force bool, actor string) (map[string]interface{}, error)
	TriggerUpdate(ctx context.Context, req dto.GemOpsUpdateRequest, actor string) (map[string]interface{}, error)
	CreateHarness(ctx context.Context, spec map[string]interface{}, actor string) (map[string]interface{}, error)
	UpdateHarness(ctx context.Context, id string, spec map[string]interface{}, actor string) (map[string]interface{}, error)
	DeleteHarness(ctx context.Context, id, actor string) (map[string]interface{}, error)
	ValidateHarness(ctx context.Context, id string, spec map[string]interface{}) (map[string]interface{}, error)
	EvaluateHarness(ctx context.Context, id string, req map[string]interface{}) (map[string]interface{}, error)
	CloneHarness(ctx context.Context, id string, req dto.GemOpsCloneHarnessRequest, actor string) (map[string]interface{}, error)
	GetHarnessSkill(ctx context.Context, id, name string) (map[string]interface{}, error)
	SaveHarnessSkill(ctx context.Context, id, name string, req dto.GemOpsSaveSkillRequest, actor string) (map[string]interface{}, error)
	DeleteHarnessSkill(ctx context.Context, id, name, actor string) (map[string]interface{}, error)
	ListSecrets(ctx context.Context, scope string) (map[string]interface{}, error)
	SaveSecret(ctx context.Context, req dto.GemOpsSetSecretRequest, actor string) (map[string]interface{}, error)
	DeleteSecret(ctx context.Context, scope, key, actor string) (map[string]interface{}, error)
	SubscribeEvents(ctx context.Context, lastEventID string) (*client.EventStream, error)
	StreamRawEvents(ctx context.Context, lastEventID, rawQuery string) (*http.Response, error)
}

// AgentService bridges Tomo HTTP API requests to gemops-agent.
type AgentService struct {
	backend        AgentBackend
	defaultHarness string
	turnTimeout    time.Duration
}

func NewAgentService(backend AgentBackend, defaultHarness string, turnTimeout time.Duration) *AgentService {
	if turnTimeout <= 0 {
		turnTimeout = 300 * time.Second
	}
	return &AgentService{
		backend:        backend,
		defaultHarness: strings.TrimSpace(defaultHarness),
		turnTimeout:    turnTimeout,
	}
}

func (s *AgentService) TransportInfo() dto.GemOpsTransportInfo {
	return s.backend.Info()
}

func (s *AgentService) CheckHealth(ctx context.Context) dto.GemOpsHealthResponse {
	reachable, statusCode, probeErr := s.backend.CheckStatus(ctx)
	return dto.GemOpsHealthResponse{
		Status:         "ok",
		Service:        "tomo-backend",
		Timestamp:      time.Now().UTC().Format(time.RFC3339),
		Transport:      s.backend.Info(),
		AgentReachable: reachable,
		AgentStatus:    statusCode,
		AgentError:     probeErr,
	}
}

func (s *AgentService) GetStatus(ctx context.Context) (*dto.GemOpsStatusResponse, error) {
	return s.backend.GetStatus(ctx)
}

func (s *AgentService) GetInfo(ctx context.Context) (*dto.GemOpsInfoResponse, error) {
	return s.backend.GetInfo(ctx)
}

func (s *AgentService) GetUsage(ctx context.Context) (map[string]interface{}, error) {
	return s.backend.GetUsage(ctx)
}

func (s *AgentService) ListHarnesses(ctx context.Context) (*dto.GemOpsHarnessesResponse, error) {
	return s.backend.ListHarnesses(ctx)
}

func (s *AgentService) GetHarness(ctx context.Context, id string) (map[string]interface{}, error) {
	return s.backend.GetHarness(ctx, id)
}

func (s *AgentService) GetResolvedHarness(ctx context.Context, id string) (map[string]interface{}, error) {
	return s.backend.GetResolvedHarness(ctx, id)
}

func (s *AgentService) GetSessionConfig(ctx context.Context) (*dto.GemOpsSessionConfig, error) {
	return s.backend.GetSessionConfig(ctx)
}

func (s *AgentService) UpdateSessionConfig(ctx context.Context, cfg dto.GemOpsSessionConfig, actor string) (map[string]interface{}, error) {
	cfg.Model = normalizeGemOpsModel(cfg.Model)
	cfg.Mode = normalizeGemOpsMode(cfg.Mode)
	cfg.Effort = normalizeGemOpsEffort(cfg.Effort)
	return s.backend.UpdateSessionConfig(ctx, cfg, actor)
}

func (s *AgentService) StartPrompt(ctx context.Context, req dto.GemOpsPromptRequest, actor string) (*dto.GemOpsPromptResponse, error) {
	if strings.TrimSpace(req.HarnessID) == "" {
		req.HarnessID = s.defaultHarness
	}
	if strings.TrimSpace(req.ConversationID) == "" {
		req.ConversationID = strings.TrimSpace(req.SessionID)
	}
	if req.SessionConfig != nil {
		req.SessionConfig.Model = normalizeGemOpsModel(req.SessionConfig.Model)
		req.SessionConfig.Mode = normalizeGemOpsMode(req.SessionConfig.Mode)
		req.SessionConfig.Effort = normalizeGemOpsEffort(req.SessionConfig.Effort)
	}
	return s.backend.StartPrompt(ctx, req, actor)
}

func (s *AgentService) StreamRawEvents(ctx context.Context, lastEventID, rawQuery string) (*http.Response, error) {
	return s.backend.StreamRawEvents(ctx, lastEventID, rawQuery)
}

func (s *AgentService) ResolvePermission(ctx context.Context, permID, decision, actor string) (map[string]interface{}, error) {
	norm := strings.ToLower(strings.TrimSpace(decision))
	switch norm {
	case "allow", "approve", "allow_once":
		norm = "allow"
	case "deny", "reject", "reject_once":
		norm = "deny"
	default:
		return nil, errors.New("decision must be 'allow' or 'deny'")
	}
	return s.backend.ResolvePermission(ctx, permID, norm, actor)
}

func (s *AgentService) Cancel(ctx context.Context) (map[string]interface{}, error) {
	return s.backend.Cancel(ctx)
}

func (s *AgentService) Reset(ctx context.Context, compact, hard bool, harnessID, conversationID string) (map[string]interface{}, error) {
	return s.backend.Reset(ctx, compact, hard, harnessID, conversationID)
}

func (s *AgentService) ListSessions(ctx context.Context) (map[string]interface{}, error) {
	return s.backend.ListSessions(ctx)
}

func (s *AgentService) DeleteSession(ctx context.Context, conversationID, harnessID string) (map[string]interface{}, error) {
	return s.backend.DeleteSession(ctx, conversationID, harnessID)
}

func (s *AgentService) GetAgyConfig(ctx context.Context) (map[string]interface{}, error) {
	return s.backend.GetAgyConfig(ctx)
}

func (s *AgentService) UpdateAgyConfig(ctx context.Context, settings map[string]interface{}, actor string) (map[string]interface{}, error) {
	return s.backend.UpdateAgyConfig(ctx, settings, actor)
}

func (s *AgentService) ListAgyPrompts(ctx context.Context) (map[string]interface{}, error) {
	return s.backend.ListAgyPrompts(ctx)
}

func (s *AgentService) SaveAgyPrompt(ctx context.Context, req dto.GemOpsSavePromptRequest, actor string) (map[string]interface{}, error) {
	return s.backend.SaveAgyPrompt(ctx, req, actor)
}

func (s *AgentService) DeleteAgyPrompt(ctx context.Context, id, actor string) (map[string]interface{}, error) {
	return s.backend.DeleteAgyPrompt(ctx, id, actor)
}

func (s *AgentService) RunAgyCommand(ctx context.Context, req dto.GemOpsCustomCommandRequest, actor string) (map[string]interface{}, error) {
	if strings.TrimSpace(req.HarnessID) == "" {
		req.HarnessID = s.defaultHarness
	}
	return s.backend.RunAgyCommand(ctx, req, actor)
}

func (s *AgentService) ListAgyAccounts(ctx context.Context) (map[string]interface{}, error) {
	return s.backend.ListAgyAccounts(ctx)
}

func (s *AgentService) GetAgyAccountUsage(ctx context.Context, id string) (map[string]interface{}, error) {
	return s.backend.GetAgyAccountUsage(ctx, id)
}

func (s *AgentService) CaptureAgyAccount(ctx context.Context, body map[string]interface{}, actor string) (map[string]interface{}, error) {
	return s.backend.CaptureAgyAccount(ctx, body, actor)
}

func (s *AgentService) ImportAgyAccount(ctx context.Context, body map[string]interface{}, actor string) (map[string]interface{}, error) {
	return s.backend.ImportAgyAccount(ctx, body, actor)
}

func (s *AgentService) StartAgyLogin(ctx context.Context, body map[string]interface{}, actor string) (map[string]interface{}, error) {
	return s.backend.StartAgyLogin(ctx, body, actor)
}

func (s *AgentService) GetAgyLoginStatus(ctx context.Context, loginID string) (map[string]interface{}, error) {
	return s.backend.GetAgyLoginStatus(ctx, loginID)
}

func (s *AgentService) CompleteAgyLogin(ctx context.Context, body map[string]interface{}, actor string) (map[string]interface{}, error) {
	return s.backend.CompleteAgyLogin(ctx, body, actor)
}

func (s *AgentService) CancelAgyLogin(ctx context.Context, loginID, actor string) (map[string]interface{}, error) {
	return s.backend.CancelAgyLogin(ctx, loginID, actor)
}

func (s *AgentService) ActivateAgyAccount(ctx context.Context, id string, force bool, actor string) (map[string]interface{}, error) {
	return s.backend.ActivateAgyAccount(ctx, id, force, actor)
}

func (s *AgentService) DeleteAgyAccount(ctx context.Context, id string, force bool, actor string) (map[string]interface{}, error) {
	return s.backend.DeleteAgyAccount(ctx, id, force, actor)
}

func (s *AgentService) TriggerUpdate(ctx context.Context, req dto.GemOpsUpdateRequest, actor string) (map[string]interface{}, error) {
	return s.backend.TriggerUpdate(ctx, req, actor)
}

func (s *AgentService) CreateHarness(ctx context.Context, spec map[string]interface{}, actor string) (map[string]interface{}, error) {
	return s.backend.CreateHarness(ctx, spec, actor)
}

func (s *AgentService) UpdateHarness(ctx context.Context, id string, spec map[string]interface{}, actor string) (map[string]interface{}, error) {
	return s.backend.UpdateHarness(ctx, id, spec, actor)
}

func (s *AgentService) DeleteHarness(ctx context.Context, id, actor string) (map[string]interface{}, error) {
	return s.backend.DeleteHarness(ctx, id, actor)
}

func (s *AgentService) ValidateHarness(ctx context.Context, id string, spec map[string]interface{}) (map[string]interface{}, error) {
	return s.backend.ValidateHarness(ctx, id, spec)
}

func (s *AgentService) EvaluateHarness(ctx context.Context, id string, req map[string]interface{}) (map[string]interface{}, error) {
	return s.backend.EvaluateHarness(ctx, id, req)
}

func (s *AgentService) CloneHarness(ctx context.Context, id string, req dto.GemOpsCloneHarnessRequest, actor string) (map[string]interface{}, error) {
	return s.backend.CloneHarness(ctx, id, req, actor)
}

func (s *AgentService) GetHarnessSkill(ctx context.Context, id, name string) (map[string]interface{}, error) {
	return s.backend.GetHarnessSkill(ctx, id, name)
}

func (s *AgentService) SaveHarnessSkill(ctx context.Context, id, name string, req dto.GemOpsSaveSkillRequest, actor string) (map[string]interface{}, error) {
	return s.backend.SaveHarnessSkill(ctx, id, name, req, actor)
}

func (s *AgentService) DeleteHarnessSkill(ctx context.Context, id, name, actor string) (map[string]interface{}, error) {
	return s.backend.DeleteHarnessSkill(ctx, id, name, actor)
}

func (s *AgentService) ListSecrets(ctx context.Context, scope string) (map[string]interface{}, error) {
	return s.backend.ListSecrets(ctx, scope)
}

func (s *AgentService) SaveSecret(ctx context.Context, req dto.GemOpsSetSecretRequest, actor string) (map[string]interface{}, error) {
	return s.backend.SaveSecret(ctx, req, actor)
}

func (s *AgentService) DeleteSecret(ctx context.Context, scope, key, actor string) (map[string]interface{}, error) {
	return s.backend.DeleteSecret(ctx, scope, key, actor)
}

// StreamChat starts a turn on gemops-agent and translates its SSE stream into AI SDK v6 UIMessageChunk frames.
func (s *AgentService) StreamChat(ctx context.Context, req dto.ChatRequest, actor string, emit ChunkEmitter) error {
	promptText := buildPromptText(req)
	if promptText == "" {
		return errors.New("prompt cannot be empty")
	}

	harnessID := strings.TrimSpace(req.HarnessID)
	if harnessID == "" && req.AgentConfig != nil {
		harnessID = strings.TrimSpace(req.AgentConfig.HarnessID)
	}
	if harnessID == "" {
		harnessID = s.defaultHarness
	}

	var sessionCfg *dto.GemOpsSessionConfig
	var requestedModelID string
	var requestedMode string
	var requestedEffort string
	if req.AgentConfig != nil {
		requestedModelID = normalizeGemOpsModel(req.AgentConfig.ModelID)
		requestedEffort = normalizeGemOpsEffort(req.AgentConfig.ReasoningEffort)
		requestedMode = normalizeGemOpsMode(req.AgentConfig.Mode)
		mapped := dto.GemOpsSessionConfig{
			Model:              requestedModelID,
			Effort:             requestedEffort,
			Mode:               requestedMode,
			SystemPromptID:     strings.TrimSpace(req.AgentConfig.SystemPromptID),
			SystemPromptAppend: strings.TrimSpace(req.AgentConfig.SystemPromptAppend),
			ReplaceDefaultRule: req.AgentConfig.ReplaceDefaultRule,
		}
		if mapped.Model != "" || mapped.Effort != "" || mapped.Mode != "" ||
			mapped.SystemPromptID != "" || mapped.SystemPromptAppend != "" || mapped.ReplaceDefaultRule {
			sessionCfg = &mapped
		}
	}

	streamCtx, cancelStream := context.WithCancel(ctx)
	defer cancelStream()

	// Subscribe to SSE before POST /prompt so no early turn events are missed.
	initialStream, err := s.backend.SubscribeEvents(streamCtx, "")
	if err != nil {
		return err
	}

	var streamMu sync.Mutex
	activeStream := initialStream
	setActiveStream := func(next *client.EventStream) {
		streamMu.Lock()
		prev := activeStream
		activeStream = next
		streamMu.Unlock()
		if prev != nil && prev != next {
			_ = prev.Close()
		}
	}
	closeActiveStream := func() {
		streamMu.Lock()
		cur := activeStream
		activeStream = nil
		streamMu.Unlock()
		if cur != nil {
			_ = cur.Close()
		}
	}
	defer closeActiveStream()

	// Close the SSE response body promptly on context cancellation so blocked reads unblock immediately.
	stopWatch := context.AfterFunc(streamCtx, closeActiveStream)
	defer stopWatch()

	inactivityLimit := s.turnTimeout + 30*time.Second
	activityCh := make(chan struct{}, 1)
	watchdogDone := make(chan struct{})
	defer close(watchdogDone)
	var pendingApprovals atomic.Int64
	var timedOut atomic.Bool

	go func() {
		timer := time.NewTimer(inactivityLimit)
		defer timer.Stop()
		for {
			select {
			case <-watchdogDone:
				return
			case <-ctx.Done():
				return
			case <-activityCh:
				if !timer.Stop() {
					select {
					case <-timer.C:
					default:
					}
				}
				timer.Reset(inactivityLimit)
			case <-timer.C:
				if pendingApprovals.Load() > 0 {
					timer.Reset(inactivityLimit)
					continue
				}
				timedOut.Store(true)
				cancelStream()
				return
			}
		}
	}()

	conversationID := firstNonEmptyString(req.ConversationID, req.SessionID, req.ID)
	promptResp, err := s.backend.StartPrompt(streamCtx, dto.GemOpsPromptRequest{
		Prompt:         promptText,
		HarnessID:      harnessID,
		ConversationID: conversationID,
		SessionConfig:  sessionCfg,
	}, actor)
	if err != nil {
		return err
	}

	acceptedTurnID := promptResp.TurnID
	startTime := time.Now()
	resolvedHarnessID := firstNonEmptyString(promptResp.HarnessID, harnessID)

	startMeta := map[string]interface{}{
		"createdAt": startTime.UTC().Format(time.RFC3339),
	}
	if requestedModelID != "" {
		startMeta["modelId"] = requestedModelID
	}
	if resolvedHarnessID != "" {
		startMeta["harnessId"] = resolvedHarnessID
	}
	if requestedMode != "" {
		startMeta["mode"] = requestedMode
	}
	if requestedEffort != "" {
		startMeta["effort"] = requestedEffort
	}

	if err := emit(map[string]interface{}{
		"type":            "start",
		"messageId":       "msg-" + acceptedTurnID,
		"messageMetadata": startMeta,
	}); err != nil {
		return err
	}
	if err := emit(map[string]interface{}{"type": "start-step"}); err != nil {
		return err
	}

	state := &streamTranslator{
		acceptedTurnID:      acceptedTurnID,
		modelID:             requestedModelID,
		harnessID:           resolvedHarnessID,
		mode:                requestedMode,
		effort:              requestedEffort,
		startTime:           startTime,
		emit:                emit,
		emittedTools:        make(map[string]bool),
		terminalTools:       make(map[string]bool),
		unresolvedApprovals: make(map[string]bool),
		permToToolCall:      make(map[string]string),
		toolNamesByCall:     make(map[string]string),
	}

	var lastEventID string
	var knownInstanceID string
	var idleSettleTriggered atomic.Bool

	for {
		streamMu.Lock()
		curStream := activeStream
		streamMu.Unlock()
		if curStream == nil {
			_ = state.finishWithError("gemops event stream closed")
			return nil
		}

		ev, err := curStream.Next()
		if err != nil {
			if ctx.Err() != nil {
				cancelCtx, cancelTimeout := context.WithTimeout(context.Background(), 5*time.Second)
				_, _ = s.backend.Cancel(cancelCtx)
				cancelTimeout()
				return ctx.Err()
			}
			if idleSettleTriggered.Load() {
				if err := state.closeOpenTextAndReasoning(); err != nil {
					return err
				}
				if err := state.emit(map[string]interface{}{"type": "finish-step"}); err != nil {
					return err
				}
				return state.emit(state.buildFinishChunk("stop", "end_turn"))
			}
			if timedOut.Load() && streamCtx.Err() != nil {
				cancelCtx, cancelTimeout := context.WithTimeout(context.Background(), 5*time.Second)
				_, _ = s.backend.Cancel(cancelCtx)
				cancelTimeout()
				_ = state.finishWithError("gemops turn timed out due to inactivity")
				return nil
			}

			reconnected, recheckErr := s.reconnectEventStream(streamCtx, lastEventID, knownInstanceID, acceptedTurnID, &idleSettleTriggered, cancelStream)
			if reconnected != nil {
				setActiveStream(reconnected)
				continue
			}
			if recheckErr != nil {
				_ = state.finishWithError(recheckErr.Error())
				return nil
			}
			_ = state.finishWithError(fmt.Sprintf("lost connection to gemops-agent mid-turn (%v); check gemops-agent service and host RAM", err))
			return nil
		}

		if ev.ID != "" {
			lastEventID = ev.ID
		}
		if ev.Type == "session_state" && len(ev.Data) > 0 {
			var statePayload map[string]interface{}
			if json.Unmarshal(ev.Data, &statePayload) == nil {
				if inst, ok := statePayload["instanceId"].(string); ok && strings.TrimSpace(inst) != "" {
					knownInstanceID = strings.TrimSpace(inst)
				}
			}
		}

		select {
		case activityCh <- struct{}{}:
		default:
		}
		switch ev.Type {
		case "permission_request":
			pendingApprovals.Add(1)
		case "permission_resolved":
			if pendingApprovals.Load() > 0 {
				pendingApprovals.Add(-1)
			}
		}

		done, handleErr := state.handleEvent(ev)
		if handleErr != nil {
			return handleErr
		}
		if done {
			return nil
		}
	}
}

func (s *AgentService) reconnectEventStream(
	streamCtx context.Context,
	lastEventID string,
	knownInstanceID string,
	acceptedTurnID string,
	idleSettleTriggered *atomic.Bool,
	cancelStream context.CancelFunc,
) (*client.EventStream, error) {
	backoffs := []time.Duration{200 * time.Millisecond, 500 * time.Millisecond, 1000 * time.Millisecond}
	var lastErr error
	for _, wait := range backoffs {
		timer := time.NewTimer(wait)
		select {
		case <-streamCtx.Done():
			timer.Stop()
			return nil, streamCtx.Err()
		case <-timer.C:
		}

		nextStream, err := s.backend.SubscribeEvents(streamCtx, lastEventID)
		if err != nil {
			lastErr = err
			continue
		}

		statusCtx, cancelStatus := context.WithTimeout(streamCtx, 3*time.Second)
		st, stErr := s.backend.GetStatus(statusCtx)
		cancelStatus()

		if stErr == nil && st != nil {
			if (knownInstanceID != "" && st.InstanceID != "" && st.InstanceID != knownInstanceID) ||
				strings.EqualFold(st.State, "STOPPED") {
				_ = nextStream.Close()
				return nil, errors.New("gemops-agent terminated or restarted mid-turn (likely host RAM/OOM limit); please retry")
			}
			if strings.EqualFold(st.State, "IDLE") && strings.TrimSpace(st.ActiveTurnID) == "" {
				time.AfterFunc(500*time.Millisecond, func() {
					idleSettleTriggered.Store(true)
					cancelStream()
				})
			}
		}
		return nextStream, nil
	}

	statusCtx, cancelStatus := context.WithTimeout(context.Background(), 2*time.Second)
	st, stErr := s.backend.GetStatus(statusCtx)
	cancelStatus()
	if stErr == nil && st != nil && strings.EqualFold(st.State, "STOPPED") {
		return nil, errors.New("gemops-agent terminated or restarted mid-turn (likely host RAM/OOM limit); please retry")
	}
	if lastErr != nil {
		return nil, fmt.Errorf("lost connection to gemops-agent mid-turn (%v); check gemops-agent service and host RAM", lastErr)
	}
	return nil, nil
}

type streamTranslator struct {
	acceptedTurnID string
	modelID        string
	harnessID      string
	mode           string
	effort         string
	startTime      time.Time
	emit           ChunkEmitter

	partSeq             int
	openReasoningID     string
	openTextID          string
	emittedTools        map[string]bool
	terminalTools       map[string]bool
	unresolvedApprovals map[string]bool
	permToToolCall      map[string]string
	toolNamesByCall     map[string]string
	lastUsage           map[string]interface{}
	lastContextWindow   int64
}

func (t *streamTranslator) nextPartID(prefix string) string {
	t.partSeq++
	return fmt.Sprintf("%s-%s-%d", prefix, t.acceptedTurnID, t.partSeq)
}

func (t *streamTranslator) closeReasoning() error {
	if t.openReasoningID == "" {
		return nil
	}
	id := t.openReasoningID
	t.openReasoningID = ""
	return t.emit(map[string]interface{}{
		"type": "reasoning-end",
		"id":   id,
	})
}

func (t *streamTranslator) closeText() error {
	if t.openTextID == "" {
		return nil
	}
	id := t.openTextID
	t.openTextID = ""
	return t.emit(map[string]interface{}{
		"type": "text-end",
		"id":   id,
	})
}

func (t *streamTranslator) closeOpenTextAndReasoning() error {
	if err := t.closeReasoning(); err != nil {
		return err
	}
	return t.closeText()
}

func (t *streamTranslator) finishWithError(errText string) error {
	if err := t.closeOpenTextAndReasoning(); err != nil {
		return err
	}
	if err := t.emit(map[string]interface{}{
		"type":      "error",
		"errorText": errText,
	}); err != nil {
		return err
	}
	if err := t.emit(map[string]interface{}{"type": "finish-step"}); err != nil {
		return err
	}
	return t.emit(t.buildFinishChunk("error", errText))
}

func (t *streamTranslator) buildFinishChunk(finishReason, finishDetail string) map[string]interface{} {
	meta := map[string]interface{}{
		"durationMs":   time.Since(t.startTime).Milliseconds(),
		"finishReason": finishReason,
	}
	if t.modelID != "" {
		meta["modelId"] = t.modelID
	}
	if t.harnessID != "" {
		meta["harnessId"] = t.harnessID
	}
	if t.mode != "" {
		meta["mode"] = t.mode
	}
	if t.effort != "" {
		meta["effort"] = t.effort
	}
	if finishDetail != "" {
		meta["stopReason"] = finishDetail
	}
	if t.lastUsage != nil {
		meta["usage"] = t.lastUsage
	}
	if t.lastContextWindow > 0 {
		meta["contextWindow"] = t.lastContextWindow
	}
	return map[string]interface{}{
		"type":            "finish",
		"finishReason":    finishReason,
		"messageMetadata": meta,
	}
}

func (t *streamTranslator) handleEvent(ev *dto.GemOpsEvent) (bool, error) {
	if ev == nil {
		return false, nil
	}

	var payload map[string]interface{}
	if len(ev.Data) > 0 {
		_ = json.Unmarshal(ev.Data, &payload)
	}

	if turnID, ok := payload["turnId"].(string); ok && turnID != "" && turnID != t.acceptedTurnID {
		return false, nil
	}

	switch ev.Type {
	case "thought_chunk":
		txt, _ := payload["text"].(string)
		if txt == "" {
			return false, nil
		}
		if err := t.closeText(); err != nil {
			return false, err
		}
		if t.openReasoningID == "" {
			t.openReasoningID = t.nextPartID("reason")
			if err := t.emit(map[string]interface{}{
				"type": "reasoning-start",
				"id":   t.openReasoningID,
			}); err != nil {
				return false, err
			}
		}
		return false, t.emit(map[string]interface{}{
			"type":  "reasoning-delta",
			"id":    t.openReasoningID,
			"delta": txt,
		})

	case "message_chunk":
		txt, _ := payload["text"].(string)
		if txt == "" {
			return false, nil
		}
		if err := t.closeReasoning(); err != nil {
			return false, err
		}
		if t.openTextID == "" {
			t.openTextID = t.nextPartID("text")
			if err := t.emit(map[string]interface{}{
				"type": "text-start",
				"id":   t.openTextID,
			}); err != nil {
				return false, err
			}
		}
		return false, t.emit(map[string]interface{}{
			"type":  "text-delta",
			"id":    t.openTextID,
			"delta": txt,
		})

	case "tool_update":
		if err := t.closeOpenTextAndReasoning(); err != nil {
			return false, err
		}
		return false, t.handleToolUpdate(payload)

	case "permission_request":
		if err := t.closeOpenTextAndReasoning(); err != nil {
			return false, err
		}
		return false, t.handlePermissionRequest(ev.Data)

	case "permission_resolved":
		permID, _ := payload["id"].(string)
		decision, _ := payload["decision"].(string)
		if toolCallID, ok := t.permToToolCall[permID]; ok && strings.EqualFold(decision, "deny") {
			delete(t.unresolvedApprovals, toolCallID)
			if !t.terminalTools[toolCallID] {
				t.terminalTools[toolCallID] = true
				return false, t.emit(map[string]interface{}{
					"type":       "tool-output-denied",
					"toolCallId": toolCallID,
				})
			}
		}
		return false, nil

	case "usage_update":
		if rawUsage, ok := payload["usage"].(map[string]interface{}); ok {
			t.lastUsage = normalizeUsage(rawUsage)
			if cw := extractContextWindow(rawUsage); cw > 0 {
				t.lastContextWindow = cw
			}
			meta := map[string]interface{}{
				"usage": t.lastUsage,
			}
			if t.lastContextWindow > 0 {
				meta["contextWindow"] = t.lastContextWindow
			}
			return false, t.emit(map[string]interface{}{
				"type":            "message-metadata",
				"messageMetadata": meta,
			})
		}
		return false, nil

	case "error":
		errText, _ := payload["error"].(string)
		if errText == "" {
			errText = "gemops reported an error"
		}
		return true, t.finishWithError(errText)

	case "turn_cancelled":
		if err := t.closeOpenTextAndReasoning(); err != nil {
			return true, err
		}
		if err := t.emit(map[string]interface{}{"type": "finish-step"}); err != nil {
			return true, err
		}
		return true, t.emit(t.buildFinishChunk("other", "cancelled"))

	case "watchdog_alert":
		action, _ := payload["action"].(string)
		if action == "hard_kill" {
			reason, _ := payload["reason"].(string)
			if reason == "" {
				reason = "gemops watchdog terminated the session"
			}
			return true, t.finishWithError(reason)
		}
		return false, nil

	case "session_reset":
		return true, t.finishWithError("gemops session was reset")

	case "turn_complete":
		for toolCallID := range t.unresolvedApprovals {
			delete(t.unresolvedApprovals, toolCallID)
			if !t.terminalTools[toolCallID] {
				t.terminalTools[toolCallID] = true
				if err := t.emit(map[string]interface{}{
					"type":       "tool-output-denied",
					"toolCallId": toolCallID,
				}); err != nil {
					return true, err
				}
			}
		}
		if err := t.closeOpenTextAndReasoning(); err != nil {
			return true, err
		}
		if err := t.emit(map[string]interface{}{"type": "finish-step"}); err != nil {
			return true, err
		}
		stopReason, _ := payload["stopReason"].(string)
		return true, t.emit(t.buildFinishChunk("stop", stopReason))
	}

	return false, nil
}

func (t *streamTranslator) handleToolUpdate(payload map[string]interface{}) error {
	toolCallID, _ := payload["toolCallId"].(string)
	if strings.TrimSpace(toolCallID) == "" {
		return nil
	}
	title, _ := payload["toolTitle"].(string)
	kind, _ := payload["toolKind"].(string)
	status, _ := payload["status"].(string)

	rawMap := extractRawUpdateMap(payload["raw"])
	toolName := firstNonEmptyString(
		stringFromMap(rawMap, "name", "toolName", "tool"),
		t.toolNamesByCall[toolCallID],
		kind,
		title,
		"acp_tool",
	)
	if title == "" {
		title = stringFromMap(rawMap, "title", "label")
	}
	if title == "" {
		title = toolName
	}
	t.toolNamesByCall[toolCallID] = toolName

	if !t.emittedTools[toolCallID] {
		t.emittedTools[toolCallID] = true
		startChunk := map[string]interface{}{
			"type":       "tool-input-start",
			"toolCallId": toolCallID,
			"toolName":   toolName,
			"dynamic":    true,
		}
		if title != "" {
			startChunk["title"] = title
		}
		if err := t.emit(startChunk); err != nil {
			return err
		}

		inputVal := extractToolInput(rawMap, kind, title)
		availChunk := map[string]interface{}{
			"type":       "tool-input-available",
			"toolCallId": toolCallID,
			"toolName":   toolName,
			"input":      inputVal,
			"dynamic":    true,
		}
		if title != "" {
			availChunk["title"] = title
		}
		if err := t.emit(availChunk); err != nil {
			return err
		}
	}

	if t.terminalTools[toolCallID] {
		return nil
	}

	normStatus := strings.ToLower(strings.TrimSpace(status))
	switch normStatus {
	case "completed", "complete", "done", "succeeded", "success", "finished":
		delete(t.unresolvedApprovals, toolCallID)
		t.terminalTools[toolCallID] = true
		outputVal := extractToolOutput(rawMap, payload)
		return t.emit(map[string]interface{}{
			"type":       "tool-output-available",
			"toolCallId": toolCallID,
			"output":     outputVal,
			"dynamic":    true,
		})
	case "failed", "error", "cancelled", "canceled", "rejected", "denied", "aborted":
		delete(t.unresolvedApprovals, toolCallID)
		t.terminalTools[toolCallID] = true
		errText := firstNonEmptyString(
			stringFromMap(rawMap, "error", "errorText", "message"),
			fmt.Sprintf("Tool %s ended with status: %s", toolName, normStatus),
		)
		return t.emit(map[string]interface{}{
			"type":       "tool-output-error",
			"toolCallId": toolCallID,
			"errorText":  errText,
			"dynamic":    true,
		})
	}
	return nil
}

func (t *streamTranslator) handlePermissionRequest(rawData json.RawMessage) error {
	var pa dto.GemOpsPendingApproval
	if err := json.Unmarshal(rawData, &pa); err != nil || pa.ID == "" {
		return nil
	}
	toolCallID := strings.TrimSpace(pa.ToolCallID)
	if toolCallID == "" {
		toolCallID = "tc-" + pa.ID
	}
	toolName := firstNonEmptyString(pa.Name, pa.Kind, pa.Title, "permission")
	title := firstNonEmptyString(pa.Title, pa.Name, toolName)

	t.permToToolCall[pa.ID] = toolCallID
	t.toolNamesByCall[toolCallID] = toolName

	if !t.emittedTools[toolCallID] {
		t.emittedTools[toolCallID] = true
		startChunk := map[string]interface{}{
			"type":       "tool-input-start",
			"toolCallId": toolCallID,
			"toolName":   toolName,
			"dynamic":    true,
		}
		if title != "" {
			startChunk["title"] = title
		}
		if err := t.emit(startChunk); err != nil {
			return err
		}

		inputObj := map[string]interface{}{}
		if pa.Kind != "" {
			inputObj["kind"] = pa.Kind
		}
		if pa.Title != "" {
			inputObj["title"] = pa.Title
		}
		if pa.Command != "" {
			inputObj["command"] = pa.Command
		}
		if len(pa.Paths) > 0 {
			inputObj["paths"] = pa.Paths
		}
		availChunk := map[string]interface{}{
			"type":       "tool-input-available",
			"toolCallId": toolCallID,
			"toolName":   toolName,
			"input":      inputObj,
			"dynamic":    true,
		}
		if title != "" {
			availChunk["title"] = title
		}
		if err := t.emit(availChunk); err != nil {
			return err
		}
	}

	if t.unresolvedApprovals == nil {
		t.unresolvedApprovals = make(map[string]bool)
	}
	t.unresolvedApprovals[toolCallID] = true
	return t.emit(map[string]interface{}{
		"type":       "tool-approval-request",
		"approvalId": pa.ID,
		"toolCallId": toolCallID,
	})
}

func buildPromptText(req dto.ChatRequest) string {
	var userText string
	for i := len(req.Messages) - 1; i >= 0; i-- {
		msg := req.Messages[i]
		if !strings.EqualFold(msg.Role, "user") {
			continue
		}
		var sb strings.Builder
		for _, part := range msg.Parts {
			switch part.Type {
			case "text":
				if strings.TrimSpace(part.Text) != "" {
					if sb.Len() > 0 {
						sb.WriteString("\n")
					}
					sb.WriteString(part.Text)
				}
			case "file":
				if attachmentText := formatAttachedFilePart(part); attachmentText != "" {
					if sb.Len() > 0 {
						sb.WriteString("\n")
					}
					sb.WriteString(attachmentText)
				}
			}
		}
		userText = strings.TrimSpace(sb.String())
		if userText != "" {
			break
		}
	}
	if userText == "" {
		return ""
	}
	if len(req.ContextItems) == 0 {
		return userText
	}

	var ctxBuf strings.Builder
	ctxBuf.WriteString("[Workspace Context]\n")
	for _, item := range req.ContextItems {
		line := fmt.Sprintf("- [%s] %s", item.Kind, item.Title)
		if item.Path != "" {
			line += fmt.Sprintf(" (%s)", item.Path)
		}
		if item.Excerpt != "" {
			line += fmt.Sprintf(": %s", item.Excerpt)
		}
		ctxBuf.WriteString(line)
		ctxBuf.WriteString("\n")
	}
	ctxBuf.WriteString("\n[User Request]\n")
	ctxBuf.WriteString(userText)
	return ctxBuf.String()
}

func normalizeGemOpsModel(model string) string {
	trimmed := strings.TrimSpace(model)
	switch strings.ToLower(trimmed) {
	case "", "default", "auto", "server-default":
		return ""
	default:
		return trimmed
	}
}

func normalizeGemOpsMode(mode string) string {
	trimmed := strings.ToLower(strings.TrimSpace(mode))
	switch trimmed {
	case "":
		return ""
	case "agent", "ask", "debug":
		return "default"
	default:
		return trimmed
	}
}

func normalizeGemOpsEffort(effort string) string {
	trimmed := strings.ToLower(strings.TrimSpace(effort))
	switch trimmed {
	case "", "off", "default":
		return ""
	default:
		return trimmed
	}
}

func normalizeUsage(raw map[string]interface{}) map[string]interface{} {
	if raw == nil {
		return nil
	}
	out := make(map[string]interface{}, len(raw)+6)
	for k, v := range raw {
		out[k] = v
	}

	if inTokens, ok := optionalNumberFromMap(raw, "inputTokens", "input_tokens"); ok {
		out["inputTokens"] = inTokens
	}
	if outTokens, ok := optionalNumberFromMap(raw, "outputTokens", "output_tokens"); ok {
		out["outputTokens"] = outTokens
	}
	if reasoningTokens, ok := optionalNumberFromMap(raw, "thinkingTokens", "thinking_tokens", "reasoningTokens", "reasoning_tokens"); ok {
		out["reasoningTokens"] = reasoningTokens
		out["thinkingTokens"] = reasoningTokens
	}
	if cacheReadTokens, ok := optionalNumberFromMap(raw, "cacheReadTokens", "cache_read_tokens", "cachedInputTokens"); ok {
		out["cachedInputTokens"] = cacheReadTokens
		out["cacheReadTokens"] = cacheReadTokens
	}
	if totalTokens, ok := optionalNumberFromMap(raw, "totalTokens", "total_tokens"); ok {
		out["totalTokens"] = totalTokens
	}
	if used, ok := optionalNumberFromMap(raw, "used"); ok {
		out["used"] = used
	}
	if size, ok := optionalNumberFromMap(raw, "size", "contextWindow", "context_window", "maxTokens", "max_tokens"); ok {
		out["size"] = size
	}
	return out
}

func extractContextWindow(raw map[string]interface{}) int64 {
	return numberFromMap(raw, "size", "contextWindow", "context_window", "maxTokens", "max_tokens")
}

func formatAttachedFilePart(part dto.UIMessagePart) string {
	name := strings.TrimSpace(part.Filename)
	if name == "" {
		name = "attachment"
	}
	mediaType := strings.ToLower(strings.TrimSpace(part.MediaType))
	rawURL := strings.TrimSpace(part.URL)
	if strings.HasPrefix(rawURL, "data:") {
		if commaIdx := strings.Index(rawURL, ","); commaIdx > 0 {
			header := strings.ToLower(rawURL[5:commaIdx])
			payload := rawURL[commaIdx+1:]
			if mediaType == "" {
				mediaType = strings.Split(header, ";")[0]
			}
			if isTextLikeMediaType(mediaType) && strings.Contains(header, ";base64") {
				if decoded, err := base64.StdEncoding.DecodeString(payload); err == nil && len(decoded) > 0 && len(decoded) <= 64*1024 {
					return fmt.Sprintf("[Attached file: %s (%s)]\n```\n%s\n```", name, mediaType, string(decoded))
				}
			}
		}
	}
	if mediaType != "" {
		return fmt.Sprintf("[Attached file: %s (%s)]", name, mediaType)
	}
	return fmt.Sprintf("[Attached file: %s]", name)
}

func isTextLikeMediaType(mediaType string) bool {
	if strings.HasPrefix(mediaType, "text/") {
		return true
	}
	switch mediaType {
	case "application/json", "application/xml", "application/javascript", "application/typescript", "application/x-yaml", "application/yaml":
		return true
	default:
		return false
	}
}

func optionalNumberFromMap(m map[string]interface{}, keys ...string) (int64, bool) {
	for _, k := range keys {
		v, ok := m[k]
		if !ok || v == nil {
			continue
		}
		switch n := v.(type) {
		case float64:
			return int64(n), true
		case int64:
			return n, true
		case int:
			return int64(n), true
		}
	}
	return 0, false
}

func numberFromMap(m map[string]interface{}, keys ...string) int64 {
	n, _ := optionalNumberFromMap(m, keys...)
	return n
}

func extractRawUpdateMap(rawVal interface{}) map[string]interface{} {
	var top map[string]interface{}
	switch v := rawVal.(type) {
	case map[string]interface{}:
		top = v
	case string:
		_ = json.Unmarshal([]byte(v), &top)
	case []byte:
		_ = json.Unmarshal(v, &top)
	}
	if top == nil {
		return nil
	}
	if u, ok := top["update"].(map[string]interface{}); ok {
		return u
	}
	return top
}

func extractToolInput(rawMap map[string]interface{}, kind, title string) interface{} {
	if rawMap != nil {
		for _, k := range []string{"rawInput", "input", "arguments", "args"} {
			if val, ok := rawMap[k]; ok && val != nil {
				return val
			}
		}
	}
	fallback := map[string]interface{}{}
	if kind != "" {
		fallback["kind"] = kind
	}
	if title != "" {
		fallback["title"] = title
	}
	return fallback
}

func extractToolOutput(rawMap map[string]interface{}, payload map[string]interface{}) interface{} {
	if rawMap != nil {
		for _, k := range []string{"rawOutput", "output", "result", "content"} {
			if val, ok := rawMap[k]; ok && val != nil {
				return val
			}
		}
	}
	if txt, ok := payload["text"].(string); ok && strings.TrimSpace(txt) != "" {
		return txt
	}
	return map[string]interface{}{
		"status": firstNonEmptyString(stringFromMap(payload, "status"), "completed"),
	}
}

func stringFromMap(m map[string]interface{}, keys ...string) string {
	if m == nil {
		return ""
	}
	for _, k := range keys {
		if s, ok := m[k].(string); ok && strings.TrimSpace(s) != "" {
			return strings.TrimSpace(s)
		}
	}
	return ""
}

func firstNonEmptyString(vals ...string) string {
	for _, v := range vals {
		if strings.TrimSpace(v) != "" {
			return strings.TrimSpace(v)
		}
	}
	return ""
}
