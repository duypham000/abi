package service

import (
	"context"
	"errors"
	"fmt"
	"sort"
	"strings"
	"sync"
	"time"

	"tomo-backend/internal/modules/stt/dto"
	"tomo-backend/internal/modules/stt/provider"
)

var (
	ErrNoProvidersConfigured = errors.New("no STT API keys configured (set DEEPGRAM_API_KEY/GROQ_API_KEY)")
	ErrEmptyAudio            = errors.New("audio file is empty")
)

type keySlot struct {
	slotID        string
	providerName  string
	apiKey        string
	maskedKey     string
	client        provider.Client
	cooldownUntil time.Time
	totalRequests int64
	successCount  int64
	errorCount    int64
	lastLatencyMs int64
	lastError     string
}

type providerPool struct {
	name       string
	client     provider.Client
	slots      []*keySlot
	nextKeyIdx int
}

type STTService struct {
	mu              sync.Mutex
	pools           []*providerPool
	poolByName      map[string]*providerPool
	nextProviderIdx int
	cooldown        time.Duration
	maxUploadMB     int
	requireAuth     bool
}

type Config struct {
	DeepgramClient  provider.Client
	DeepgramKeys    []string
	GroqClient      provider.Client
	GroqKeys        []string
	DefaultCooldown time.Duration
	MaxUploadMB     int
	RequireAuth     bool
}

func NewSTTService(cfg Config) *STTService {
	if cfg.DefaultCooldown <= 0 {
		cfg.DefaultCooldown = 60 * time.Second
	}
	if cfg.MaxUploadMB <= 0 {
		cfg.MaxUploadMB = 25
	}

	s := &STTService{
		poolByName:  make(map[string]*providerPool),
		cooldown:    cfg.DefaultCooldown,
		maxUploadMB: cfg.MaxUploadMB,
		requireAuth: cfg.RequireAuth,
	}

	addPool := func(client provider.Client, keys []string) {
		if client == nil || len(keys) == 0 {
			return
		}
		pool := &providerPool{
			name:   client.Name(),
			client: client,
		}
		for i, k := range keys {
			trimmed := strings.TrimSpace(k)
			if trimmed == "" {
				continue
			}
			pool.slots = append(pool.slots, &keySlot{
				slotID:       fmt.Sprintf("%s#%d", client.Name(), i+1),
				providerName: client.Name(),
				apiKey:       trimmed,
				maskedKey:    maskKey(trimmed),
				client:       client,
			})
		}
		if len(pool.slots) > 0 {
			s.pools = append(s.pools, pool)
			s.poolByName[pool.name] = pool
		}
	}

	addPool(cfg.DeepgramClient, cfg.DeepgramKeys)
	addPool(cfg.GroqClient, cfg.GroqKeys)
	return s
}

func (s *STTService) MaxUploadMB() int {
	return s.maxUploadMB
}

func (s *STTService) RequireAuth() bool {
	return s.requireAuth
}

func (s *STTService) Status() dto.STTStatusResponse {
	s.mu.Lock()
	defer s.mu.Unlock()

	now := time.Now()
	res := dto.STTStatusResponse{
		Available:   len(s.pools) > 0,
		Strategy:    "round-robin-with-failover",
		MaxUploadMB: s.maxUploadMB,
		RequireAuth: s.requireAuth,
	}

	if len(s.pools) > 0 {
		res.NextProvider = s.pools[s.nextProviderIdx%len(s.pools)].name
	}

	for _, pool := range s.pools {
		healthyKeys := 0
		for _, slot := range pool.slots {
			healthy := !slot.cooldownUntil.After(now)
			if healthy {
				healthyKeys++
			}
			var remSec int64
			if !healthy {
				remSec = int64(slot.cooldownUntil.Sub(now).Seconds())
				if remSec < 1 {
					remSec = 1
				}
			}
			res.Slots = append(res.Slots, dto.ProviderSlotStatus{
				SlotID:               slot.slotID,
				Provider:             slot.providerName,
				Model:                pool.client.Model(),
				MaskedKey:            slot.maskedKey,
				Healthy:              healthy,
				CooldownRemainingSec: remSec,
				TotalRequests:        slot.totalRequests,
				SuccessCount:         slot.successCount,
				ErrorCount:           slot.errorCount,
				LastLatencyMs:        slot.lastLatencyMs,
				LastError:            slot.lastError,
			})
		}
		res.Providers = append(res.Providers, dto.ProviderSummary{
			Provider:       pool.name,
			Model:          pool.client.Model(),
			ConfiguredKeys: len(pool.slots),
			HealthyKeys:    healthyKeys,
			Available:      len(pool.slots) > 0,
		})
	}

	return res
}

func (s *STTService) Transcribe(ctx context.Context, opts dto.TranscribeOptions) (*dto.TranscribeResponse, error) {
	if len(opts.AudioBytes) == 0 {
		return nil, ErrEmptyAudio
	}

	candidates := s.buildCandidateOrder(strings.ToLower(strings.TrimSpace(opts.Provider)), time.Now())
	if len(candidates) == 0 {
		return nil, ErrNoProvidersConfigured
	}

	maxAttempts := len(candidates)
	if maxAttempts > 4 {
		maxAttempts = 4
	}

	var lastErr error
	for attempt := 0; attempt < maxAttempts; attempt++ {
		slot := candidates[attempt]
		start := time.Now()
		res, err := slot.client.Transcribe(ctx, slot.apiKey, opts)
		latencyMs := time.Since(start).Milliseconds()

		if err == nil {
			s.recordSuccess(slot, latencyMs)
			model := res.Model
			if model == "" {
				model = slot.client.Model()
			}
			return &dto.TranscribeResponse{
				Text:         res.Text,
				Language:     res.Language,
				DurationSec:  res.DurationSec,
				Confidence:   res.Confidence,
				Provider:     slot.providerName,
				Model:        model,
				KeySlot:      slot.slotID,
				FallbackUsed: attempt > 0,
				Attempts:     attempt + 1,
				LatencyMs:    latencyMs,
				Segments:     res.Segments,
			}, nil
		}

		lastErr = err
		s.recordFailure(slot, latencyMs, err)

		if ctx.Err() != nil {
			break
		}
	}

	return nil, lastErr
}

func (s *STTService) buildCandidateOrder(requestedProvider string, now time.Time) []*keySlot {
	s.mu.Lock()
	defer s.mu.Unlock()

	if len(s.pools) == 0 {
		return nil
	}

	var raw []*keySlot

	if requestedProvider != "" && requestedProvider != "auto" {
		pool, ok := s.poolByName[requestedProvider]
		if !ok || len(pool.slots) == 0 {
			return nil
		}
		startKey := pool.nextKeyIdx % len(pool.slots)
		for i := 0; i < len(pool.slots); i++ {
			raw = append(raw, pool.slots[(startKey+i)%len(pool.slots)])
		}
		pool.nextKeyIdx = (startKey + 1) % len(pool.slots)
	} else {
		nPools := len(s.pools)
		startPool := s.nextProviderIdx % nPools
		s.nextProviderIdx = (startPool + 1) % nPools

		maxKeys := 0
		poolStartKeys := make([]int, nPools)
		for i, p := range s.pools {
			poolStartKeys[i] = p.nextKeyIdx % len(p.slots)
			if len(p.slots) > maxKeys {
				maxKeys = len(p.slots)
			}
		}

		// Interleave providers: P0#k0, P1#k0, P0#k1, P1#k1, ...
		for round := 0; round < maxKeys; round++ {
			for offset := 0; offset < nPools; offset++ {
				pIdx := (startPool + offset) % nPools
				pool := s.pools[pIdx]
				if round < len(pool.slots) {
					kIdx := (poolStartKeys[pIdx] + round) % len(pool.slots)
					raw = append(raw, pool.slots[kIdx])
				}
			}
		}

		// Advance the key cursor of the primary selected provider
		primaryPool := s.pools[startPool]
		primaryPool.nextKeyIdx = (poolStartKeys[startPool] + 1) % len(primaryPool.slots)
	}

	var healthy []*keySlot
	var cooling []*keySlot
	for _, slot := range raw {
		if !slot.cooldownUntil.After(now) {
			healthy = append(healthy, slot)
		} else {
			cooling = append(cooling, slot)
		}
	}

	sort.SliceStable(cooling, func(i, j int) bool {
		return cooling[i].cooldownUntil.Before(cooling[j].cooldownUntil)
	})

	return append(healthy, cooling...)
}

func (s *STTService) recordSuccess(slot *keySlot, latencyMs int64) {
	s.mu.Lock()
	defer s.mu.Unlock()
	slot.totalRequests++
	slot.successCount++
	slot.lastLatencyMs = latencyMs
	slot.lastError = ""
	slot.cooldownUntil = time.Time{}
}

func (s *STTService) recordFailure(slot *keySlot, latencyMs int64, err error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	slot.totalRequests++
	slot.errorCount++
	slot.lastLatencyMs = latencyMs
	slot.lastError = err.Error()

	now := time.Now()
	if ue, ok := err.(*provider.UpstreamError); ok {
		if ue.AuthOrQuota {
			slot.cooldownUntil = now.Add(10 * time.Minute)
			return
		}
		if ue.RateLimited || ue.Transient {
			cd := s.cooldown
			if ue.RetryAfter > 0 {
				cd = ue.RetryAfter
			}
			slot.cooldownUntil = now.Add(cd)
			return
		}
		// 400 Bad Request (e.g. bad audio format) should not poison key health
		return
	}

	slot.cooldownUntil = now.Add(s.cooldown)
}

func maskKey(key string) string {
	if len(key) <= 8 {
		return "***"
	}
	return key[:4] + "..." + key[len(key)-4:]
}
