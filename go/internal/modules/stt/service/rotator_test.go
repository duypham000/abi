package service

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"sync/atomic"
	"testing"
	"time"

	"tomo-backend/internal/modules/stt/dto"
	"tomo-backend/internal/modules/stt/provider"
)

func TestRoundRobinAlternatesProvidersAndKeys(t *testing.T) {
	var dgCalls, gqCalls atomic.Int32

	dgSrv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		dgCalls.Add(1)
		auth := r.Header.Get("Authorization")
		w.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(w).Encode(map[string]any{
			"metadata": map[string]any{"duration": 1.2},
			"results": map[string]any{
				"channels": []any{
					map[string]any{
						"detected_language": "vi",
						"alternatives": []any{
							map[string]any{
								"transcript": "deepgram " + auth,
								"confidence": 0.99,
							},
						},
					},
				},
			},
		})
	}))
	defer dgSrv.Close()

	gqSrv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		gqCalls.Add(1)
		auth := r.Header.Get("Authorization")
		w.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(w).Encode(map[string]any{
			"task":     "transcribe",
			"language": "vi",
			"duration": 1.2,
			"text":     "groq " + auth,
		})
	}))
	defer gqSrv.Close()

	svc := NewSTTService(Config{
		DeepgramClient:  provider.NewDeepgramClient(dgSrv.URL, "nova-3", 5*time.Second),
		DeepgramKeys:    []string{"dg-key-one-1234", "dg-key-two-5678"},
		GroqClient:      provider.NewGroqClient(gqSrv.URL, "whisper-large-v3-turbo", 5*time.Second),
		GroqKeys:        []string{"gsk-key-one-1234", "gsk-key-two-5678"},
		DefaultCooldown: 30 * time.Second,
	})

	expectedSlots := []string{"deepgram#1", "groq#1", "deepgram#2", "groq#2"}
	for i, expSlot := range expectedSlots {
		res, err := svc.Transcribe(context.Background(), dto.TranscribeOptions{
			Filename:   "chunk.wav",
			AudioBytes: []byte("RIFF0000WAVEfmt "),
		})
		if err != nil {
			t.Fatalf("call %d failed: %v", i, err)
		}
		if res.KeySlot != expSlot {
			t.Fatalf("call %d: expected slot %s, got %s", i, expSlot, res.KeySlot)
		}
		if res.FallbackUsed {
			t.Fatalf("call %d: did not expect fallback", i)
		}
	}

	if dgCalls.Load() != 2 || gqCalls.Load() != 2 {
		t.Fatalf("expected 2 deepgram and 2 groq calls, got dg=%d gq=%d", dgCalls.Load(), gqCalls.Load())
	}
}

func TestFailoverOn429AndCooldown(t *testing.T) {
	var dgCalls, gqCalls atomic.Int32

	dgSrv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		dgCalls.Add(1)
		w.Header().Set("Retry-After", "30")
		w.WriteHeader(http.StatusTooManyRequests)
		_, _ = w.Write([]byte(`{"error":"rate limit exceeded"}`))
	}))
	defer dgSrv.Close()

	gqSrv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		gqCalls.Add(1)
		w.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(w).Encode(map[string]any{
			"language": "en",
			"duration": 2.0,
			"text":     "hello from groq fallback",
		})
	}))
	defer gqSrv.Close()

	svc := NewSTTService(Config{
		DeepgramClient:  provider.NewDeepgramClient(dgSrv.URL, "nova-3", 5*time.Second),
		DeepgramKeys:    []string{"dg-rate-limited"},
		GroqClient:      provider.NewGroqClient(gqSrv.URL, "whisper-large-v3-turbo", 5*time.Second),
		GroqKeys:        []string{"gsk-healthy-key"},
		DefaultCooldown: 30 * time.Second,
	})

	// Request 1: Deepgram is primary -> 429 -> instant failover to Groq
	res1, err := svc.Transcribe(context.Background(), dto.TranscribeOptions{
		Filename:   "test.wav",
		AudioBytes: []byte("RIFF0000WAVEfmt "),
	})
	if err != nil {
		t.Fatalf("request 1 failed: %v", err)
	}
	if res1.Provider != "groq" || !res1.FallbackUsed || res1.Attempts != 2 {
		t.Fatalf("unexpected res1: %+v", res1)
	}

	// Request 2 & 3: Deepgram is cooling down so it must be skipped completely
	for i := 0; i < 2; i++ {
		res, err := svc.Transcribe(context.Background(), dto.TranscribeOptions{
			Filename:   "test.wav",
			AudioBytes: []byte("RIFF0000WAVEfmt "),
		})
		if err != nil {
			t.Fatalf("request %d failed: %v", i+2, err)
		}
		if res.Provider != "groq" || res.Attempts != 1 {
			t.Fatalf("expected direct groq on cooldown, got %+v", res)
		}
	}

	if dgCalls.Load() != 1 {
		t.Fatalf("expected deepgram to be called only once during cooldown, got %d", dgCalls.Load())
	}
	if gqCalls.Load() != 3 {
		t.Fatalf("expected 3 groq calls, got %d", gqCalls.Load())
	}

	st := svc.Status()
	if !st.Available || len(st.Slots) != 2 {
		t.Fatalf("unexpected status: %+v", st)
	}
	if st.Slots[0].Healthy {
		t.Fatalf("expected deepgram slot to report unhealthy during cooldown")
	}
}

func TestNoProvidersConfigured(t *testing.T) {
	svc := NewSTTService(Config{})
	_, err := svc.Transcribe(context.Background(), dto.TranscribeOptions{
		Filename:   "test.wav",
		AudioBytes: []byte("RIFF0000WAVEfmt "),
	})
	if !errors.Is(err, ErrNoProvidersConfigured) {
		t.Fatalf("expected ErrNoProvidersConfigured, got %v", err)
	}
}
