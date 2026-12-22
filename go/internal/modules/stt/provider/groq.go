package provider

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"mime/multipart"
	"net/http"
	"net/textproto"
	"path/filepath"
	"strings"
	"time"

	"tomo-backend/internal/modules/stt/dto"
)

type GroqClient struct {
	baseURL    string
	model      string
	httpClient *http.Client
}

func NewGroqClient(baseURL, model string, timeout time.Duration) *GroqClient {
	if baseURL == "" {
		baseURL = "https://api.groq.com"
	}
	baseURL = strings.TrimRight(baseURL, "/")
	baseURL = strings.TrimSuffix(baseURL, "/openai/v1")
	baseURL = strings.TrimSuffix(baseURL, "/v1")
	if model == "" {
		model = "whisper-large-v3"
	}
	if timeout <= 0 {
		timeout = 45 * time.Second
	}
	return &GroqClient{
		baseURL: baseURL,
		model:   model,
		httpClient: &http.Client{
			Timeout: timeout,
		},
	}
}

func (c *GroqClient) Name() string  { return "groq" }
func (c *GroqClient) Model() string { return c.model }

type groqSegment struct {
	Start            float64 `json:"start"`
	End              float64 `json:"end"`
	Text             string  `json:"text"`
	AvgLogprob       float64 `json:"avg_logprob"`
	NoSpeechProb     float64 `json:"no_speech_prob"`
	CompressionRatio float64 `json:"compression_ratio"`
}

type groqVerboseResponse struct {
	Task     string        `json:"task"`
	Language string        `json:"language"`
	Duration float64       `json:"duration"`
	Text     string        `json:"text"`
	Segments []groqSegment `json:"segments"`
}

func (c *GroqClient) Transcribe(ctx context.Context, apiKey string, opts dto.TranscribeOptions) (*UpstreamResult, error) {
	var bodyBuf bytes.Buffer
	writer := multipart.NewWriter(&bodyBuf)

	filename := sanitizeAudioFilename(opts.Filename, opts.ContentType)
	contentType := DetectAudioContentType(filename, opts.ContentType, opts.AudioBytes)
	partHeader := make(textproto.MIMEHeader)
	partHeader.Set("Content-Disposition", fmt.Sprintf(`form-data; name="file"; filename="%s"`, escapeQuotes(filename)))
	partHeader.Set("Content-Type", contentType)
	part, err := writer.CreatePart(partHeader)
	if err != nil {
		return nil, err
	}
	if _, err := part.Write(opts.AudioBytes); err != nil {
		return nil, err
	}

	_ = writer.WriteField("model", c.model)
	_ = writer.WriteField("response_format", "verbose_json")
	_ = writer.WriteField("timestamp_granularities[]", "segment")
	_ = writer.WriteField("temperature", "0")

	if isoLang := normalizeGroqLanguage(opts.Language); isoLang != "" {
		_ = writer.WriteField("language", isoLang)
	}
	if p := strings.TrimSpace(opts.Prompt); p != "" {
		_ = writer.WriteField("prompt", p)
	}

	if err := writer.Close(); err != nil {
		return nil, err
	}

	req, err := http.NewRequestWithContext(ctx, http.MethodPost, c.baseURL+"/openai/v1/audio/transcriptions", &bodyBuf)
	if err != nil {
		return nil, err
	}
	req.Header.Set("Authorization", "Bearer "+apiKey)
	req.Header.Set("Content-Type", writer.FormDataContentType())
	req.Header.Set("Accept", "application/json")

	resp, err := c.httpClient.Do(req)
	if err != nil {
		return nil, &UpstreamError{
			Provider:  "groq",
			Transient: true,
			Message:   err.Error(),
		}
	}
	defer resp.Body.Close()

	respBody, err := io.ReadAll(io.LimitReader(resp.Body, 4<<20))
	if err != nil {
		return nil, &UpstreamError{
			Provider:  "groq",
			Transient: true,
			Message:   fmt.Sprintf("failed reading groq body: %v", err),
		}
	}

	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return nil, &UpstreamError{
			Provider:    "groq",
			StatusCode:  resp.StatusCode,
			RetryAfter:  ParseRetryAfter(resp.Header.Get("Retry-After")),
			RateLimited: resp.StatusCode == http.StatusTooManyRequests,
			AuthOrQuota: resp.StatusCode == http.StatusUnauthorized || resp.StatusCode == http.StatusPaymentRequired || resp.StatusCode == http.StatusForbidden,
			Transient:   resp.StatusCode >= 500 || resp.StatusCode == http.StatusRequestTimeout,
			Message:     strings.TrimSpace(string(respBody)),
		}
	}

	var parsed groqVerboseResponse
	if err := json.Unmarshal(respBody, &parsed); err != nil {
		return nil, &UpstreamError{
			Provider:  "groq",
			Transient: true,
			Message:   fmt.Sprintf("invalid groq json: %v", err),
		}
	}

	var segments []dto.TranscriptSegment
	var keptTexts []string
	for _, seg := range parsed.Segments {
		// Filter Whisper hallucinations on silent/noisy audio chunks
		if seg.NoSpeechProb > 0.80 || (seg.NoSpeechProb > 0.60 && seg.AvgLogprob < -0.80) || seg.CompressionRatio > 2.4 {
			continue
		}
		clean := strings.TrimSpace(seg.Text)
		if clean == "" {
			continue
		}
		segments = append(segments, dto.TranscriptSegment{
			Start: seg.Start,
			End:   seg.End,
			Text:  clean,
		})
		keptTexts = append(keptTexts, clean)
	}

	finalText := strings.TrimSpace(parsed.Text)
	if len(parsed.Segments) > 0 {
		finalText = strings.TrimSpace(strings.Join(keptTexts, " "))
	}

	return &UpstreamResult{
		Text:        finalText,
		Language:    parsed.Language,
		DurationSec: parsed.Duration,
		Model:       c.model,
		Segments:    segments,
	}, nil
}

func sanitizeAudioFilename(filename, contentType string) string {
	base := strings.TrimSpace(filepath.Base(filename))
	ext := strings.ToLower(filepath.Ext(base))
	switch ext {
	case ".wav", ".mp3", ".mpga", ".mpeg", ".m4a", ".mp4", ".webm", ".ogg", ".oga", ".flac":
		return base
	}
	switch strings.ToLower(contentType) {
	case "audio/webm":
		return "audio.webm"
	case "audio/mpeg":
		return "audio.mp3"
	case "audio/mp4", "audio/m4a":
		return "audio.m4a"
	case "audio/ogg":
		return "audio.ogg"
	case "audio/flac":
		return "audio.flac"
	default:
		return "audio.wav"
	}
}

func normalizeGroqLanguage(lang string) string {
	l := strings.TrimSpace(strings.ToLower(lang))
	if l == "" || l == "auto" {
		return ""
	}
	if idx := strings.IndexAny(l, "-_"); idx > 0 {
		l = l[:idx]
	}
	return l
}

var quoteEscaper = strings.NewReplacer("\\", "\\\\", `"`, "\\\"")

func escapeQuotes(s string) string {
	return quoteEscaper.Replace(s)
}
