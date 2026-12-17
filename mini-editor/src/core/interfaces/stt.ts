export type SttAudioSource = "mic" | "window" | "all";
export type SttCaptureMode = "near-realtime" | "full";
export type SttProviderChoice = "auto" | "deepgram" | "groq";
export type SttRecordingState = "idle" | "starting" | "recording" | "paused" | "processing";

export interface SttCapabilities {
  nativeCapture: boolean;
  platform: string;
  sources: SttAudioSource[];
}

export interface SttAudioDevice {
  id: string;
  name: string;
  isDefault: boolean;
}

export interface SttWindowTarget {
  hwnd: number;
  pid: number;
  rootPid: number;
  title: string;
  processName: string;
}

export interface SttLevelEvent {
  sessionId: string;
  rms: number;
  peak: number;
  isSpeaking: boolean;
  elapsedMs: number;
  source: string;
}

export interface SttSegmentEvent {
  sessionId: string;
  seq: number;
  startMs: number;
  endMs: number;
  durationMs: number;
  wavBase64: string;
}

export interface SttStopResult {
  sessionId: string;
  durationMs: number;
  wavBase64?: string | null;
  filePath?: string | null;
  totalSegments: number;
}

export interface SttTranscriptSegment {
  start: number;
  end: number;
  text: string;
  confidence?: number;
}

export interface SttTranscribeResponse {
  text: string;
  language?: string;
  durationSec?: number;
  confidence?: number;
  provider: string;
  model: string;
  keySlot: string;
  fallbackUsed: boolean;
  attempts: number;
  latencyMs: number;
  segments?: SttTranscriptSegment[];
}

export interface SttProviderSummary {
  provider: string;
  model: string;
  configuredKeys: number;
  healthyKeys: number;
  available: boolean;
}

export interface SttProviderSlotStatus {
  slotId: string;
  provider: string;
  model: string;
  maskedKey: string;
  healthy: boolean;
  cooldownRemainingSec: number;
  totalRequests: number;
  successCount: number;
  errorCount: number;
  lastLatencyMs: number;
  lastError?: string;
}

export interface SttBackendStatus {
  available: boolean;
  strategy: string;
  maxUploadMb: number;
  requireAuth: boolean;
  nextProvider?: string;
  providers: SttProviderSummary[];
  slots: SttProviderSlotStatus[];
}

export interface SttTranscriptEntry {
  id: string;
  seq: number;
  timestampMs: number;
  durationMs: number;
  text: string;
  language?: string;
  provider?: string;
  model?: string;
  keySlot?: string;
  latencyMs?: number;
  fallbackUsed?: boolean;
  status: "pending" | "done" | "error";
  error?: string;
  insertedToDoc?: boolean;
}

export interface SttHistorySession {
  id: string;
  createdAt: string;
  source: SttAudioSource;
  mode: SttCaptureMode;
  language: string;
  durationMs: number;
  entries: SttTranscriptEntry[];
}
