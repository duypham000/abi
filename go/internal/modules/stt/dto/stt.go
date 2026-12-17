package dto

type TranscribeOptions struct {
	Language    string
	Provider    string
	Prompt      string
	Source      string
	Filename    string
	ContentType string
	AudioBytes  []byte
}

type TranscriptSegment struct {
	Start      float64 `json:"start"`
	End        float64 `json:"end"`
	Text       string  `json:"text"`
	Confidence float64 `json:"confidence,omitempty"`
}

type TranscribeResponse struct {
	Text         string              `json:"text"`
	Language     string              `json:"language,omitempty"`
	DurationSec  float64             `json:"durationSec,omitempty"`
	Confidence   float64             `json:"confidence,omitempty"`
	Provider     string              `json:"provider"`
	Model        string              `json:"model"`
	KeySlot      string              `json:"keySlot"`
	FallbackUsed bool                `json:"fallbackUsed"`
	Attempts     int                 `json:"attempts"`
	LatencyMs    int64               `json:"latencyMs"`
	Segments     []TranscriptSegment `json:"segments,omitempty"`
}

type ProviderSlotStatus struct {
	SlotID               string `json:"slotId"`
	Provider             string `json:"provider"`
	Model                string `json:"model"`
	MaskedKey            string `json:"maskedKey"`
	Healthy              bool   `json:"healthy"`
	CooldownRemainingSec int64  `json:"cooldownRemainingSec"`
	TotalRequests        int64  `json:"totalRequests"`
	SuccessCount         int64  `json:"successCount"`
	ErrorCount           int64  `json:"errorCount"`
	LastLatencyMs        int64  `json:"lastLatencyMs"`
	LastError            string `json:"lastError,omitempty"`
}

type ProviderSummary struct {
	Provider       string `json:"provider"`
	Model          string `json:"model"`
	ConfiguredKeys int    `json:"configuredKeys"`
	HealthyKeys    int    `json:"healthyKeys"`
	Available      bool   `json:"available"`
}

type STTStatusResponse struct {
	Available    bool                 `json:"available"`
	Strategy     string               `json:"strategy"`
	MaxUploadMB  int                  `json:"maxUploadMb"`
	RequireAuth  bool                 `json:"requireAuth"`
	NextProvider string               `json:"nextProvider,omitempty"`
	Providers    []ProviderSummary    `json:"providers"`
	Slots        []ProviderSlotStatus `json:"slots"`
}
