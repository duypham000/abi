import { create } from "zustand";
import type {
  SttAudioDevice,
  SttAudioSource,
  SttCaptureMode,
  SttHistorySession,
  SttLevelEvent,
  SttProviderChoice,
  SttRecordingState,
  SttTranscriptEntry,
  SttWindowTarget,
} from "@/core/interfaces/stt";
import { getSttCaptureController } from "@/infrastructure/stt/sttCaptureAdapter";
import { sliceLargeAudioFile } from "@/infrastructure/stt/wavEncoder";
import { getItem, setItem } from "@/infrastructure/tauri/kvStore";
import { store as reduxStore } from "@/presentation/store";
import { sttApi } from "@/infrastructure/api/sttApi";

export const STT_INSERT_TEXT_EVENT = "tomo:stt-insert-text";
const STT_HISTORY_KV_KEY = "stt-history-v1";
const MAX_HISTORY_SESSIONS = 20;

export interface SttInsertTextDetail {
  docId: number;
  text: string;
  entryId: string;
}

interface SttStoreState {
  // Preferences
  source: SttAudioSource;
  mode: SttCaptureMode;
  provider: SttProviderChoice;
  language: string;
  prompt: string;
  micDeviceId: string;
  targetWindowPid: number | null;
  targetWindowTitle: string;
  micGain: number;
  systemGain: number;

  // Hardware & platform
  isNativeCapture: boolean;
  devices: SttAudioDevice[];
  windows: SttWindowTarget[];
  loadingHardware: boolean;

  // Active session
  recordingState: SttRecordingState;
  sessionId: string | null;
  level: SttLevelEvent;
  entries: SttTranscriptEntry[];
  pendingCount: number;
  error: string | null;
  activeDocTargetId: number | null;

  // History
  history: SttHistorySession[];
  historyLoaded: boolean;

  // Actions
  setSource: (source: SttAudioSource) => void;
  setMode: (mode: SttCaptureMode) => void;
  setProvider: (provider: SttProviderChoice) => void;
  setLanguage: (language: string) => void;
  setPrompt: (prompt: string) => void;
  setMicDeviceId: (id: string) => void;
  setTargetWindow: (pid: number | null, title?: string) => void;
  setMicGain: (gain: number) => void;
  setSystemGain: (gain: number) => void;
  setActiveDocTargetId: (docId: number | null) => void;
  clearError: () => void;

  refreshHardware: () => Promise<void>;
  startCapture: (docTargetId?: number | null) => Promise<void>;
  pauseCapture: () => Promise<void>;
  resumeCapture: () => Promise<void>;
  stopCapture: () => Promise<void>;
  transcribeFile: (file: File) => Promise<void>;
  updateEntryText: (id: string, text: string) => void;
  removeEntry: (id: string) => void;
  clearEntries: () => void;
  loadHistory: () => Promise<void>;
  saveCurrentToHistory: () => Promise<void>;
  deleteHistorySession: (id: string) => Promise<void>;
  loadHistorySession: (session: SttHistorySession) => void;
}

// Track ordered insertion cursor per session so parallel uploads never insert out of order
let nextInsertSeq = 1;
const completedQueue = new Map<number, { entryId: string; text: string }>();

function flushOrderedDocInserts(docTargetId: number | null) {
  if (!docTargetId) return;
  while (completedQueue.has(nextInsertSeq)) {
    const item = completedQueue.get(nextInsertSeq)!;
    completedQueue.delete(nextInsertSeq);
    nextInsertSeq += 1;
    if (item.text.trim()) {
      window.dispatchEvent(
        new CustomEvent<SttInsertTextDetail>(STT_INSERT_TEXT_EVENT, {
          detail: {
            docId: docTargetId,
            text: item.text.trim(),
            entryId: item.entryId,
          },
        }),
      );
    }
  }
}

export const useSttStore = create<SttStoreState>((set, get) => ({
  source: "mic",
  mode: "near-realtime",
  provider: "auto",
  language: "auto",
  prompt: "",
  micDeviceId: "",
  targetWindowPid: null,
  targetWindowTitle: "",
  micGain: 1.0,
  systemGain: 1.0,

  isNativeCapture: false,
  devices: [],
  windows: [],
  loadingHardware: false,

  recordingState: "idle",
  sessionId: null,
  level: {
    sessionId: "",
    rms: 0,
    peak: 0,
    isSpeaking: false,
    elapsedMs: 0,
    source: "mic",
  },
  entries: [],
  pendingCount: 0,
  error: null,
  activeDocTargetId: null,

  history: [],
  historyLoaded: false,

  setSource: (source) => set({ source, error: null }),
  setMode: (mode) => set({ mode }),
  setProvider: (provider) => set({ provider }),
  setLanguage: (language) => set({ language }),
  setPrompt: (prompt) => set({ prompt }),
  setMicDeviceId: (micDeviceId) => set({ micDeviceId }),
  setTargetWindow: (pid, title = "") =>
    set({ targetWindowPid: pid, targetWindowTitle: title, error: null }),
  setMicGain: (micGain) => set({ micGain }),
  setSystemGain: (systemGain) => set({ systemGain }),
  setActiveDocTargetId: (activeDocTargetId) => set({ activeDocTargetId }),
  clearError: () => set({ error: null }),

  async refreshHardware() {
    set({ loadingHardware: true });
    try {
      const ctrl = await getSttCaptureController();
      const [devices, windows] = await Promise.all([
        ctrl.listDevices().catch(() => []),
        ctrl.listWindows().catch(() => []),
      ]);
      const currentMic = get().micDeviceId;
      const defaultMic = devices.find((d) => d.isDefault)?.id ?? devices[0]?.id ?? "";
      set({
        isNativeCapture: ctrl.isNative,
        devices,
        windows,
        micDeviceId: currentMic && devices.some((d) => d.id === currentMic) ? currentMic : defaultMic,
      });
    } finally {
      set({ loadingHardware: false });
    }
  },

  async startCapture(docTargetId) {
    const state = get();
    if (state.recordingState !== "idle") return;

    if (state.source === "window" && state.isNativeCapture && !state.targetWindowPid) {
      set({ error: "Vui lòng chọn một cửa sổ ứng dụng để thu âm." });
      return;
    }

    nextInsertSeq = 1;
    completedQueue.clear();
    const targetDoc = docTargetId !== undefined ? docTargetId : state.activeDocTargetId;

    set({
      recordingState: "starting",
      error: null,
      entries: [],
      pendingCount: 0,
      activeDocTargetId: targetDoc ?? null,
      level: {
        sessionId: "",
        rms: 0,
        peak: 0,
        isSpeaking: false,
        elapsedMs: 0,
        source: state.source,
      },
    });

    try {
      const ctrl = await getSttCaptureController();
      const { sessionId } = await ctrl.start({
        source: state.source,
        mode: state.mode,
        micDeviceId: state.micDeviceId || undefined,
        targetPid: state.targetWindowPid ?? undefined,
        micGain: state.micGain,
        systemGain: state.systemGain,
        onLevel: (level) => {
          set({ level });
        },
        onSegment: (seg) => {
          const entryId = `${seg.seq}-${Date.now()}`;
          const newEntry: SttTranscriptEntry = {
            id: entryId,
            seq: seg.seq,
            timestampMs: seg.startMs,
            durationMs: seg.durationMs,
            text: "",
            status: "pending",
          };

          set((s) => ({
            entries: [...s.entries, newEntry].sort((a, b) => a.seq - b.seq),
            pendingCount: s.pendingCount + 1,
          }));

          const cur = get();
          const recentTail = cur.entries
            .filter((e) => e.status === "done" && e.text.trim())
            .slice(-2)
            .map((e) => e.text.trim())
            .join(" ")
            .slice(-150)
            .trim();
          const basePrompt = cur.prompt.trim();
          const effectivePrompt = [basePrompt, recentTail]
            .filter(Boolean)
            .join(" · ")
            .slice(0, 220);

          void reduxStore
            .dispatch(
              sttApi.endpoints.transcribeSttAudio.initiate({
                blob: seg.blob,
                filename: `segment-${seg.seq}.wav`,
                language: cur.language,
                provider: cur.provider,
                prompt: effectivePrompt,
                source: cur.source,
              }),
            )
            .unwrap()
            .then((res) => {
              const cleanText = res.text.trim();
              set((s) => ({
                pendingCount: Math.max(0, s.pendingCount - 1),
                entries: cleanText
                  ? s.entries.map((e) =>
                      e.id === entryId
                        ? {
                            ...e,
                            text: cleanText,
                            language: res.language,
                            provider: res.provider,
                            model: res.model,
                            keySlot: res.keySlot,
                            latencyMs: res.latencyMs,
                            fallbackUsed: res.fallbackUsed,
                            status: "done",
                          }
                        : e,
                    )
                  : s.entries.filter((e) => e.id !== entryId),
              }));

              completedQueue.set(seg.seq, { entryId, text: cleanText });
              flushOrderedDocInserts(get().activeDocTargetId);
            })
            .catch((err) => {
              const errMsg =
                typeof err?.data?.message === "string"
                  ? err.data.message
                  : typeof err?.message === "string"
                    ? err.message
                    : "Lỗi nhận diện đoạn âm thanh";
              set((s) => ({
                pendingCount: Math.max(0, s.pendingCount - 1),
                entries: s.entries.map((e) =>
                  e.id === entryId ? { ...e, status: "error", error: errMsg } : e,
                ),
              }));
              completedQueue.set(seg.seq, { entryId, text: "" });
              flushOrderedDocInserts(get().activeDocTargetId);
            });
        },
      });

      set({ recordingState: "recording", sessionId });
    } catch (err) {
      set({
        recordingState: "idle",
        sessionId: null,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  },

  async pauseCapture() {
    if (get().recordingState !== "recording") return;
    const ctrl = await getSttCaptureController();
    await ctrl.pause();
    set({ recordingState: "paused" });
  },

  async resumeCapture() {
    if (get().recordingState !== "paused") return;
    const ctrl = await getSttCaptureController();
    await ctrl.resume();
    set({ recordingState: "recording" });
  },

  async stopCapture() {
    const curState = get();
    if (curState.recordingState === "idle" || curState.recordingState === "starting") return;
    set({ recordingState: "processing" });

    try {
      const ctrl = await getSttCaptureController();
      const stopRes = await ctrl.stop();

      if (curState.mode === "full" && stopRes.fullBlob) {
        const entryId = `full-${Date.now()}`;
        set({
          pendingCount: 1,
          entries: [
            {
              id: entryId,
              seq: 1,
              timestampMs: 0,
              durationMs: stopRes.durationMs,
              text: "",
              status: "pending",
            },
          ],
        });

        try {
          const res = await reduxStore
            .dispatch(
              sttApi.endpoints.transcribeSttAudio.initiate({
                blob: stopRes.fullBlob,
                filename: "recording.wav",
                language: curState.language,
                provider: curState.provider,
                prompt: curState.prompt,
                source: curState.source,
              }),
            )
            .unwrap();

          const segments = res.segments ?? [];
          if (segments.length > 1) {
            set({
              pendingCount: 0,
              entries: segments.map((seg, idx) => ({
                id: `${entryId}-${idx}`,
                seq: idx + 1,
                timestampMs: Math.round(seg.start * 1000),
                durationMs: Math.max(0, Math.round((seg.end - seg.start) * 1000)),
                text: seg.text.trim(),
                language: res.language,
                provider: res.provider,
                model: res.model,
                keySlot: res.keySlot,
                latencyMs: res.latencyMs,
                fallbackUsed: res.fallbackUsed,
                status: "done",
              })),
            });
          } else {
            set({
              pendingCount: 0,
              entries: res.text.trim()
                ? [
                    {
                      id: entryId,
                      seq: 1,
                      timestampMs: 0,
                      durationMs: stopRes.durationMs,
                      text: res.text.trim(),
                      language: res.language,
                      provider: res.provider,
                      model: res.model,
                      keySlot: res.keySlot,
                      latencyMs: res.latencyMs,
                      fallbackUsed: res.fallbackUsed,
                      status: "done",
                    },
                  ]
                : [],
            });
          }

          if (res.text.trim() && get().activeDocTargetId) {
            window.dispatchEvent(
              new CustomEvent<SttInsertTextDetail>(STT_INSERT_TEXT_EVENT, {
                detail: {
                  docId: get().activeDocTargetId!,
                  text: res.text.trim(),
                  entryId,
                },
              }),
            );
          }
        } catch (err) {
          const errMsg =
            typeof (err as { data?: { message?: string } })?.data?.message === "string"
              ? (err as { data: { message: string } }).data.message
              : "Không thể nhận diện bản ghi";
          set({
            pendingCount: 0,
            entries: [
              {
                id: entryId,
                seq: 1,
                timestampMs: 0,
                durationMs: stopRes.durationMs,
                text: "",
                status: "error",
                error: errMsg,
              },
            ],
          });
        }
      }
    } catch (err) {
      set({ error: err instanceof Error ? err.message : String(err) });
    } finally {
      set({ recordingState: "idle", sessionId: null });
    }
  },

  async transcribeFile(file) {
    const cur = get();
    if (cur.recordingState !== "idle") return;

    set({ recordingState: "processing", error: null, entries: [], pendingCount: 1 });
    try {
      const chunks = await sliceLargeAudioFile(file);
      let seqCounter = 0;

      for (const chunk of chunks) {
        const res = await reduxStore
          .dispatch(
            sttApi.endpoints.transcribeSttAudio.initiate({
              blob: chunk.blob,
              filename: chunk.filename,
              language: cur.language,
              provider: cur.provider,
              prompt: cur.prompt,
              source: "file",
            }),
          )
          .unwrap();

        const segs = res.segments ?? [];
        if (segs.length > 0) {
          const mapped: SttTranscriptEntry[] = segs.map((s) => {
            seqCounter += 1;
            return {
              id: `file-${seqCounter}-${Date.now()}`,
              seq: seqCounter,
              timestampMs: Math.round((chunk.offsetSec + s.start) * 1000),
              durationMs: Math.max(0, Math.round((s.end - s.start) * 1000)),
              text: s.text.trim(),
              language: res.language,
              provider: res.provider,
              model: res.model,
              keySlot: res.keySlot,
              latencyMs: res.latencyMs,
              fallbackUsed: res.fallbackUsed,
              status: "done",
            };
          });
          set((s) => ({ entries: [...s.entries, ...mapped] }));
        } else if (res.text.trim()) {
          seqCounter += 1;
          set((s) => ({
            entries: [
              ...s.entries,
              {
                id: `file-${seqCounter}-${Date.now()}`,
                seq: seqCounter,
                timestampMs: Math.round(chunk.offsetSec * 1000),
                durationMs: Math.round((res.durationSec ?? 0) * 1000),
                text: res.text.trim(),
                language: res.language,
                provider: res.provider,
                model: res.model,
                keySlot: res.keySlot,
                latencyMs: res.latencyMs,
                fallbackUsed: res.fallbackUsed,
                status: "done",
              },
            ],
          }));
        }
      }
    } catch (err) {
      const msg =
        typeof (err as { data?: { message?: string } })?.data?.message === "string"
          ? (err as { data: { message: string } }).data.message
          : err instanceof Error
            ? err.message
            : "Lỗi xử lý file âm thanh";
      set({ error: msg });
    } finally {
      set({ recordingState: "idle", pendingCount: 0 });
    }
  },

  updateEntryText: (id, text) =>
    set((s) => ({
      entries: s.entries.map((e) => (e.id === id ? { ...e, text } : e)),
    })),

  removeEntry: (id) =>
    set((s) => ({
      entries: s.entries.filter((e) => e.id !== id),
    })),

  clearEntries: () => set({ entries: [], error: null }),

  async loadHistory() {
    if (get().historyLoaded) return;
    try {
      const raw = await getItem(STT_HISTORY_KV_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as SttHistorySession[];
        if (Array.isArray(parsed)) {
          set({ history: parsed, historyLoaded: true });
          return;
        }
      }
    } catch {
      // ignore parse errors
    }
    set({ historyLoaded: true });
  },

  async saveCurrentToHistory() {
    const s = get();
    const doneEntries = s.entries.filter((e) => e.status === "done" && e.text.trim());
    if (doneEntries.length === 0) return;

    const item: SttHistorySession = {
      id: `stt-${Date.now()}`,
      createdAt: new Date().toISOString(),
      source: s.source,
      mode: s.mode,
      language: s.language,
      durationMs: s.level.elapsedMs,
      entries: doneEntries,
    };
    const next = [item, ...s.history].slice(0, MAX_HISTORY_SESSIONS);
    set({ history: next });
    await setItem(STT_HISTORY_KV_KEY, JSON.stringify(next)).catch(() => undefined);
  },

  async deleteHistorySession(id) {
    const next = get().history.filter((h) => h.id !== id);
    set({ history: next });
    await setItem(STT_HISTORY_KV_KEY, JSON.stringify(next)).catch(() => undefined);
  },

  loadHistorySession: (session) =>
    set({
      entries: session.entries,
      source: session.source,
      mode: session.mode,
      language: session.language,
      error: null,
    }),
}));
