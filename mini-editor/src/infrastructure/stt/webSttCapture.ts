import type { SttAudioDevice } from "@/core/interfaces/stt";
import type { CaptureStartOptions, SttCaptureController } from "./tauriSttCapture";
import { downsampleTo16kMono, encodeMono16kWav } from "./wavEncoder";

const TARGET_RATE = 16000;

export function createWebSttCapture(): SttCaptureController {
  let audioCtx: AudioContext | null = null;
  let processor: ScriptProcessorNode | null = null;
  let micStream: MediaStream | null = null;
  let displayStream: MediaStream | null = null;
  let paused = false;
  let sessionId = "";
  let currentOpts: CaptureStartOptions | null = null;

  let totalSamples = 0;
  let speaking = false;
  let silenceSamples = 0;
  let segStartMs = 0;
  let seq = 0;
  let lastLevelEmit = 0;

  let preroll: number[] = [];
  let activeSpeech: number[] = [];
  let fullBuffer: number[] = [];

  const cleanup = async () => {
    if (processor) {
      processor.disconnect();
      processor.onaudioprocess = null;
      processor = null;
    }
    micStream?.getTracks().forEach((t) => t.stop());
    displayStream?.getTracks().forEach((t) => t.stop());
    micStream = null;
    displayStream = null;
    if (audioCtx) {
      await audioCtx.close().catch(() => undefined);
      audioCtx = null;
    }
  };

  const toFloat32 = (arr: number[]) => Float32Array.from(arr);

  return {
    isNative: false,

    async capabilities() {
      return {
        nativeCapture: false,
        platform: "web",
        sources: ["mic", "window", "all"],
      };
    },

    async listDevices(): Promise<SttAudioDevice[]> {
      if (!navigator.mediaDevices?.enumerateDevices) return [];
      const all = await navigator.mediaDevices.enumerateDevices();
      return all
        .filter((d) => d.kind === "audioinput")
        .map((d, i) => ({
          id: d.deviceId,
          name: d.label || `Microphone ${i + 1}`,
          isDefault: d.deviceId === "default" || i === 0,
        }));
    },

    async listWindows() {
      return [];
    },

    async start(opts) {
      await cleanup();
      currentOpts = opts;
      paused = false;
      totalSamples = 0;
      speaking = false;
      silenceSamples = 0;
      segStartMs = 0;
      seq = 0;
      lastLevelEmit = 0;
      preroll = [];
      activeSpeech = [];
      fullBuffer = [];
      sessionId = crypto.randomUUID ? crypto.randomUUID() : `web-${Date.now()}`;

      if (opts.source === "mic" || opts.source === "all") {
        micStream = await navigator.mediaDevices.getUserMedia({
          audio: opts.micDeviceId ? { deviceId: { exact: opts.micDeviceId } } : true,
        });
      }

      if (opts.source === "window" || opts.source === "all") {
        displayStream = await navigator.mediaDevices.getDisplayMedia({
          video: true,
          audio: true,
        });
        if (displayStream.getAudioTracks().length === 0) {
          await cleanup();
          throw new Error(
            "Bạn chưa bật tuỳ chọn 'Chia sẻ âm thanh' (Share audio) trên hộp thoại chọn cửa sổ.",
          );
        }
      }

      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      audioCtx = new AudioCtx();
      const mixer = audioCtx.createGain();
      const silentSink = audioCtx.createGain();
      silentSink.gain.value = 0;

      if (micStream) {
        const micSrc = audioCtx.createMediaStreamSource(micStream);
        const micGainNode = audioCtx.createGain();
        micGainNode.gain.value = opts.micGain ?? 1.0;
        micSrc.connect(micGainNode);
        micGainNode.connect(mixer);
      }

      if (displayStream) {
        const sysSrc = audioCtx.createMediaStreamSource(displayStream);
        const sysGainNode = audioCtx.createGain();
        sysGainNode.gain.value = opts.systemGain ?? 1.0;
        sysSrc.connect(sysGainNode);
        sysGainNode.connect(mixer);
      }

      processor = audioCtx.createScriptProcessor(4096, 2, 1);
      mixer.connect(processor);
      processor.connect(silentSink);
      silentSink.connect(audioCtx.destination);

      const vadThreshold = opts.vadThreshold ?? 0.012;
      const silenceSamplesLimit = Math.floor((TARGET_RATE * (opts.silenceMs ?? 750)) / 1000);
      const maxSegSamples = Math.floor((TARGET_RATE * (opts.maxSegmentMs ?? 12000)) / 1000);
      const minSpeechSamples = Math.floor((TARGET_RATE * 450) / 1000);
      const prerollCap = Math.floor((TARGET_RATE * 300) / 1000);
      const nearRealtime = opts.mode !== "full";

      processor.onaudioprocess = (ev) => {
        if (paused || !audioCtx) return;
        const left = ev.inputBuffer.getChannelData(0);
        const right = ev.inputBuffer.numberOfChannels > 1 ? ev.inputBuffer.getChannelData(1) : null;
        const mono16k = downsampleTo16kMono(left, right, audioCtx.sampleRate);
        if (mono16k.length === 0) return;

        let sq = 0;
        let peak = 0;
        for (let i = 0; i < mono16k.length; i++) {
          const v = mono16k[i];
          sq += v * v;
          const a = Math.abs(v);
          if (a > peak) peak = a;
        }
        const rms = Math.sqrt(sq / mono16k.length);
        const curMs = Math.floor((totalSamples * 1000) / TARGET_RATE);
        totalSamples += mono16k.length;

        if (!nearRealtime) {
          for (let i = 0; i < mono16k.length; i++) fullBuffer.push(mono16k[i]);
        } else {
          if (rms >= vadThreshold) {
            if (!speaking) {
              speaking = true;
              silenceSamples = 0;
              segStartMs = Math.max(0, curMs - Math.floor((preroll.length * 1000) / TARGET_RATE));
              activeSpeech = [...preroll];
            } else {
              silenceSamples = 0;
            }
            for (let i = 0; i < mono16k.length; i++) activeSpeech.push(mono16k[i]);
          } else if (speaking) {
            for (let i = 0; i < mono16k.length; i++) activeSpeech.push(mono16k[i]);
            silenceSamples += mono16k.length;
            if (silenceSamples >= silenceSamplesLimit) {
              const endMs = Math.floor((totalSamples * 1000) / TARGET_RATE);
              if (activeSpeech.length >= minSpeechSamples) {
                seq += 1;
                opts.onSegment({
                  seq,
                  startMs: segStartMs,
                  endMs,
                  durationMs: endMs - segStartMs,
                  blob: encodeMono16kWav(toFloat32(activeSpeech)),
                });
              }
              activeSpeech = [];
              speaking = false;
              silenceSamples = 0;
            }
          } else {
            for (let i = 0; i < mono16k.length; i++) {
              if (preroll.length >= prerollCap) preroll.shift();
              preroll.push(mono16k[i]);
            }
          }

          if (speaking && activeSpeech.length >= maxSegSamples) {
            const endMs = Math.floor((totalSamples * 1000) / TARGET_RATE);
            seq += 1;
            opts.onSegment({
              seq,
              startMs: segStartMs,
              endMs,
              durationMs: endMs - segStartMs,
              blob: encodeMono16kWav(toFloat32(activeSpeech)),
            });
            activeSpeech = [];
            segStartMs = endMs;
            silenceSamples = 0;
          }
        }

        const now = performance.now();
        if (now - lastLevelEmit >= 60) {
          lastLevelEmit = now;
          opts.onLevel({
            sessionId,
            rms,
            peak,
            isSpeaking: speaking || rms >= vadThreshold,
            elapsedMs: Math.floor((totalSamples * 1000) / TARGET_RATE),
            source: opts.source,
          });
        }
      };

      return { sessionId };
    },

    async pause() {
      paused = true;
    },

    async resume() {
      paused = false;
    },

    async stop() {
      const durationMs = Math.floor((totalSamples * 1000) / TARGET_RATE);
      const opts = currentOpts;
      await cleanup();

      if (opts?.mode !== "full" && speaking && activeSpeech.length >= (TARGET_RATE * 300) / 1000) {
        seq += 1;
        opts?.onSegment({
          seq,
          startMs: segStartMs,
          endMs: durationMs,
          durationMs: Math.max(0, durationMs - segStartMs),
          blob: encodeMono16kWav(toFloat32(activeSpeech)),
        });
      }

      const fullBlob =
        opts?.mode === "full" && fullBuffer.length > 0
          ? encodeMono16kWav(toFloat32(fullBuffer))
          : undefined;

      activeSpeech = [];
      fullBuffer = [];
      currentOpts = null;
      return { durationMs, fullBlob };
    },
  };
}
