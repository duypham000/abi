package provider

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strings"
	"time"

	"tomo-backend/internal/modules/stt/dto"
)

type DeepgramClient struct {
	baseURL    string
	model      string
	httpClient *http.Client
}

func NewDeepgramClient(baseURL, model string, timeout time.Duration) *DeepgramClient {
	if baseURL == "" {
		baseURL = "https://api.deepgram.com"
	}
	if model == "" {
		model = "nova-3"
	}
	if timeout <= 0 {
		timeout = 45 * time.Second
	}
	return &DeepgramClient{
		baseURL: strings.TrimRight(baseURL, "/"),
		model:   model,
		httpClient: &http.Client{
			Timeout: timeout,
		},
	}
}

func (c *DeepgramClient) Name() string  { return "deepgram" }
func (c *DeepgramClient) Model() string { return c.model }

type deepgramWord struct {
	Word           string  `json:"word"`
	PunctuatedWord string  `json:"punctuated_word"`
	Start          float64 `json:"start"`
	End            float64 `json:"end"`
	Confidence     float64 `json:"confidence"`
}

type deepgramResponse struct {
	Metadata struct {
		Duration float64  `json:"duration"`
		Models   []string `json:"models"`
	} `json:"metadata"`
	Results struct {
		Channels []struct {
			DetectedLanguage string `json:"detected_language"`
			Alternatives     []struct {
				Transcript string         `json:"transcript"`
				Confidence float64        `json:"confidence"`
				Words      []deepgramWord `json:"words"`
			} `json:"alternatives"`
		} `json:"channels"`
	} `json:"results"`
}

func (c *DeepgramClient) Transcribe(ctx context.Context, apiKey string, opts dto.TranscribeOptions) (*UpstreamResult, error) {
	res, err := c.doTranscribe(ctx, apiKey, c.model, opts)
	if err != nil {
		// If nova-3 rejects a language with 400, retry once with nova-2 automatically
		if ue, ok := err.(*UpstreamError); ok && ue.StatusCode == http.StatusBadRequest && c.model == "nova-3" {
			if fallbackRes, fbErr := c.doTranscribe(ctx, apiKey, "nova-2", opts); fbErr == nil {
				return fallbackRes, nil
			}
		}
		return nil, err
	}
	return res, nil
}

func (c *DeepgramClient) doTranscribe(ctx context.Context, apiKey, model string, opts dto.TranscribeOptions) (*UpstreamResult, error) {
	endpoint, err := url.Parse(c.baseURL + "/v1/listen")
	if err != nil {
		return nil, err
	}

	q := endpoint.Query()
	q.Set("model", model)
	q.Set("smart_format", "true")
	q.Set("punctuate", "true")
	lang := strings.TrimSpace(opts.Language)
	if lang == "" || strings.EqualFold(lang, "auto") {
		q.Set("detect_language", "true")
	} else {
		q.Set("language", lang)
	}
	endpoint.RawQuery = q.Encode()

	req, err := http.NewRequestWithContext(ctx, http.MethodPost, endpoint.String(), bytes.NewReader(opts.AudioBytes))
	if err != nil {
		return nil, err
	}
	req.Header.Set("Authorization", "Token "+apiKey)
	req.Header.Set("Content-Type", DetectAudioContentType(opts.Filename, opts.ContentType, opts.AudioBytes))
	req.Header.Set("Accept", "application/json")

	resp, err := c.httpClient.Do(req)
	if err != nil {
		return nil, &UpstreamError{
			Provider:  "deepgram",
			Transient: true,
			Message:   err.Error(),
		}
	}
	defer resp.Body.Close()

	body, err := io.ReadAll(io.LimitReader(resp.Body, 4<<20))
	if err != nil {
		return nil, &UpstreamError{
			Provider:  "deepgram",
			Transient: true,
			Message:   fmt.Sprintf("failed reading deepgram body: %v", err),
		}
	}

	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return nil, &UpstreamError{
			Provider:    "deepgram",
			StatusCode:  resp.StatusCode,
			RetryAfter:  ParseRetryAfter(resp.Header.Get("Retry-After")),
			RateLimited: resp.StatusCode == http.StatusTooManyRequests,
			AuthOrQuota: resp.StatusCode == http.StatusUnauthorized || resp.StatusCode == http.StatusPaymentRequired || resp.StatusCode == http.StatusForbidden,
			Transient:   resp.StatusCode >= 500 || resp.StatusCode == http.StatusRequestTimeout,
			Message:     strings.TrimSpace(string(body)),
		}
	}

	var parsed deepgramResponse
	if err := json.Unmarshal(body, &parsed); err != nil {
		return nil, &UpstreamError{
			Provider:  "deepgram",
			Transient: true,
			Message:   fmt.Sprintf("invalid deepgram json: %v", err),
		}
	}

	out := &UpstreamResult{
		DurationSec: parsed.Metadata.Duration,
		Model:       model,
	}

	if len(parsed.Results.Channels) > 0 {
		ch := parsed.Results.Channels[0]
		out.Language = ch.DetectedLanguage
		if out.Language == "" && !strings.EqualFold(lang, "auto") {
			out.Language = lang
		}
		if len(ch.Alternatives) > 0 {
			alt := ch.Alternatives[0]
			out.Text = strings.TrimSpace(alt.Transcript)
			out.Confidence = alt.Confidence
			out.Segments = groupDeepgramWords(alt.Words, out.Text, out.DurationSec, out.Confidence)
		}
	}

	return out, nil
}

func groupDeepgramWords(words []deepgramWord, fullText string, duration, fallbackConf float64) []dto.TranscriptSegment {
	if len(words) == 0 {
		if fullText == "" {
			return nil
		}
		return []dto.TranscriptSegment{{
			Start:      0,
			End:        duration,
			Text:       fullText,
			Confidence: fallbackConf,
		}}
	}

	var segments []dto.TranscriptSegment
	var curWords []string
	var segStart float64
	var segEnd float64
	var confSum float64

	flush := func() {
		if len(curWords) == 0 {
			return
		}
		segments = append(segments, dto.TranscriptSegment{
			Start:      segStart,
			End:        segEnd,
			Text:       strings.Join(curWords, " "),
			Confidence: confSum / float64(len(curWords)),
		})
		curWords = curWords[:0]
		confSum = 0
	}

	for i, w := range words {
		token := strings.TrimSpace(w.PunctuatedWord)
		if token == "" {
			token = strings.TrimSpace(w.Word)
		}
		if token == "" {
			continue
		}

		if len(curWords) > 0 && w.Start-segEnd > 0.8 {
			flush()
		}

		if len(curWords) == 0 {
			segStart = w.Start
		}
		curWords = append(curWords, token)
		segEnd = w.End
		confSum += w.Confidence

		endsSentence := strings.HasSuffix(token, ".") ||
			strings.HasSuffix(token, "?") ||
			strings.HasSuffix(token, "!") ||
			strings.HasSuffix(token, "…")
		if endsSentence || len(curWords) >= 18 || i == len(words)-1 {
			flush()
		}
	}
	flush()
	return segments
}
