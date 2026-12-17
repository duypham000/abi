import type {
  SttAudioDevice,
  SttAudioSource,
  SttCapabilities,
  SttCaptureMode,
  SttLevelEvent,
  SttSegmentEvent,
  SttStopResult,
  SttWindowTarget,
} from "@/core/interfaces/stt";
import { base64ToWavBlob } from "./wavEncoder";

export interface CaptureStartOptions {
  source: SttAudioSource;
  mode: SttCaptureMode;
  micDeviceId?: string;
  targetPid?: number;
  micGain?: number;
  systemGain?: number;
  vadThreshold?: number;
  silenceMs?: number;
  maxSegmentMs?: number;
  onLevel: (ev: SttLevelEvent) => void;
  onSegment: (seg: { seq: number; startMs: number; endMs: number; durationMs: number; blob: Blob }) => void;
}

export interface SttCaptureController {
  isNative: boolean;
  capabilities: () => Promise<SttCapabilities>;
  listDevices: () => Promise<SttAudioDevice[]>;
  listWindows: () => Promise<SttWindowTarget[]>;
  start: (opts: CaptureStartOptions) => Promise<{ sessionId: string }>;
  pause: () => Promise<void>;
  resume: () => Promise<void>;
  stop: () => Promise<{ durationMs: number; fullBlob?: Blob }>;
}

export function createTauriSttCapture(): SttCaptureController {
  let unlistenLevel: (() => void) | null = null;
  let unlistenSegment: (() => void) | null = null;

  const cleanupListeners = () => {
    unlistenLevel?.();
    unlistenLevel = null;
    unlistenSegment?.();
    unlistenSegment = null;
  };

  return {
    isNative: true,

    async capabilities() {
      const { invoke } = await import("@tauri-apps/api/core");
      return invoke<SttCapabilities>("cmd_stt_capabilities");
    },

    async listDevices() {
      const { invoke } = await import("@tauri-apps/api/core");
      return invoke<SttAudioDevice[]>("cmd_stt_list_devices");
    },

    async listWindows() {
      const { invoke } = await import("@tauri-apps/api/core");
      return invoke<SttWindowTarget[]>("cmd_stt_list_windows");
    },

    async start(opts) {
      cleanupListeners();
      const { invoke } = await import("@tauri-apps/api/core");
      const { listen } = await import("@tauri-apps/api/event");

      unlistenLevel = await listen<SttLevelEvent>("stt://level", (event) => {
        opts.onLevel(event.payload);
      });

      unlistenSegment = await listen<SttSegmentEvent>("stt://segment", (event) => {
        const p = event.payload;
        opts.onSegment({
          seq: p.seq,
          startMs: p.startMs,
          endMs: p.endMs,
          durationMs: p.durationMs,
          blob: base64ToWavBlob(p.wavBase64),
        });
      });

      try {
        const info = await invoke<{ sessionId: string }>("cmd_stt_start_capture", {
          config: {
            source: opts.source,
            mode: opts.mode,
            micDeviceId: opts.micDeviceId || null,
            targetPid: opts.targetPid ?? null,
            micGain: opts.micGain ?? 1.0,
            systemGain: opts.systemGain ?? 1.0,
            vadThreshold: opts.vadThreshold ?? 0.012,
            silenceMs: opts.silenceMs ?? 750,
            maxSegmentMs: opts.maxSegmentMs ?? 12000,
          },
        });
        return { sessionId: info.sessionId };
      } catch (err) {
        cleanupListeners();
        throw err;
      }
    },

    async pause() {
      const { invoke } = await import("@tauri-apps/api/core");
      await invoke("cmd_stt_pause_capture");
    },

    async resume() {
      const { invoke } = await import("@tauri-apps/api/core");
      await invoke("cmd_stt_resume_capture");
    },

    async stop() {
      try {
        const { invoke } = await import("@tauri-apps/api/core");
        const res = await invoke<SttStopResult>("cmd_stt_stop_capture");
        // Allow any final emitted stt://segment to arrive before detaching listeners
        await new Promise((r) => setTimeout(r, 80));
        return {
          durationMs: res.durationMs,
          fullBlob: res.wavBase64 ? base64ToWavBlob(res.wavBase64) : undefined,
        };
      } finally {
        cleanupListeners();
      }
    },
  };
}
