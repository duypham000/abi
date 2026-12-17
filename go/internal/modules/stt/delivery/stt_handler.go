package delivery

import (
	"errors"
	"io"
	"net/http"
	"strings"

	"tomo-backend/internal/infrastructure/response"
	"tomo-backend/internal/modules/stt/dto"
	"tomo-backend/internal/modules/stt/provider"
	"tomo-backend/internal/modules/stt/service"

	"github.com/gin-gonic/gin"
)

type STTHandler struct {
	svc *service.STTService
}

func NewSTTHandler(svc *service.STTService) *STTHandler {
	return &STTHandler{svc: svc}
}

func (h *STTHandler) Status(c *gin.Context) {
	response.OK(c, "STT gateway status", h.svc.Status())
}

func (h *STTHandler) Transcribe(c *gin.Context) {
	maxBytes := int64(h.svc.MaxUploadMB())<<20 + (1 << 20)
	c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, maxBytes)

	fileHeader, err := c.FormFile("file")
	if err != nil {
		fileHeader, err = c.FormFile("audio")
	}
	if err != nil {
		var maxErr *http.MaxBytesError
		if errors.As(err, &maxErr) {
			response.Error(c, http.StatusRequestEntityTooLarge, "Audio file exceeds maximum size limit", err.Error())
			return
		}
		response.BadRequest(c, "Audio file field ('file') is required", err)
		return
	}

	f, err := fileHeader.Open()
	if err != nil {
		response.BadRequest(c, "Failed to open uploaded audio file", err)
		return
	}
	defer f.Close()

	audioBytes, err := io.ReadAll(io.LimitReader(f, maxBytes))
	if err != nil {
		response.BadRequest(c, "Failed to read uploaded audio file", err)
		return
	}
	if len(audioBytes) == 0 {
		response.BadRequest(c, "Uploaded audio file is empty", service.ErrEmptyAudio)
		return
	}

	lang := firstNonEmpty(c.PostForm("language"), c.Query("language"), "auto")
	prov := firstNonEmpty(c.PostForm("provider"), c.Query("provider"), "auto")
	prompt := firstNonEmpty(c.PostForm("prompt"), c.Query("prompt"), "")
	source := firstNonEmpty(c.PostForm("source"), c.Query("source"), "mic")

	opts := dto.TranscribeOptions{
		Language:    lang,
		Provider:    prov,
		Prompt:      prompt,
		Source:      source,
		Filename:    fileHeader.Filename,
		ContentType: fileHeader.Header.Get("Content-Type"),
		AudioBytes:  audioBytes,
	}

	res, err := h.svc.Transcribe(c.Request.Context(), opts)
	if err != nil {
		if errors.Is(err, service.ErrNoProvidersConfigured) {
			response.Error(c, http.StatusServiceUnavailable, "STT providers are not configured", err.Error())
			return
		}
		if errors.Is(err, service.ErrEmptyAudio) {
			response.BadRequest(c, "Audio file is empty", err)
			return
		}
		var ue *provider.UpstreamError
		if errors.As(err, &ue) && ue.StatusCode == http.StatusBadRequest {
			response.BadRequest(c, "Upstream STT rejected audio input", err)
			return
		}
		response.Error(c, http.StatusBadGateway, "All STT upstream providers failed", err.Error())
		return
	}

	response.OK(c, "Transcription completed", res)
}

func firstNonEmpty(vals ...string) string {
	for _, v := range vals {
		if t := strings.TrimSpace(v); t != "" {
			return t
		}
	}
	return ""
}
