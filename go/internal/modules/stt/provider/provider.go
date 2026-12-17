package provider

import (
	"context"
	"fmt"
	"net/http"
	"path/filepath"
	"strconv"
	"strings"
	"time"

	"tomo-backend/internal/modules/stt/dto"
)

type UpstreamResult struct {
	Text        string
	Language    string
	DurationSec float64
	Confidence  float64
	Model       string
	Segments    []dto.TranscriptSegment
}

type UpstreamError struct {
	Provider    string
	StatusCode  int
	RetryAfter  time.Duration
	RateLimited bool
	AuthOrQuota bool
	Transient   bool
	Message     string
}

func (e *UpstreamError) Error() string {
	return fmt.Sprintf("%s error (status=%d): %s", e.Provider, e.StatusCode, e.Message)
}

type Client interface {
	Name() string
	Model() string
	Transcribe(ctx context.Context, apiKey string, opts dto.TranscribeOptions) (*UpstreamResult, error)
}

func ParseRetryAfter(headerVal string) time.Duration {
	val := strings.TrimSpace(headerVal)
	if val == "" {
		return 0
	}
	if secs, err := strconv.Atoi(val); err == nil && secs > 0 {
		return time.Duration(secs) * time.Second
	}
	if t, err := http.ParseTime(val); err == nil {
		if d := time.Until(t); d > 0 {
			return d
		}
	}
	return 0
}

func DetectAudioContentType(filename, explicit string, data []byte) string {
	ext := strings.ToLower(filepath.Ext(strings.TrimSpace(filename)))
	switch ext {
	case ".wav":
		return "audio/wav"
	case ".mp3", ".mpga", ".mpeg":
		return "audio/mpeg"
	case ".m4a", ".mp4":
		return "audio/mp4"
	case ".webm":
		return "audio/webm"
	case ".ogg", ".oga":
		return "audio/ogg"
	case ".flac":
		return "audio/flac"
	}

	if explicit != "" && strings.HasPrefix(strings.ToLower(explicit), "audio/") {
		return explicit
	}

	if len(data) >= 12 && string(data[:4]) == "RIFF" && string(data[8:12]) == "WAVE" {
		return "audio/wav"
	}
	if len(data) >= 4 && string(data[:4]) == "fLaC" {
		return "audio/flac"
	}
	if len(data) >= 4 && string(data[:4]) == "OggS" {
		return "audio/ogg"
	}
	if len(data) >= 4 && data[0] == 0x1A && data[1] == 0x45 && data[2] == 0xDF && data[3] == 0xA3 {
		return "audio/webm"
	}
	if len(data) >= 3 && string(data[:3]) == "ID3" {
		return "audio/mpeg"
	}
	return "audio/wav"
}
