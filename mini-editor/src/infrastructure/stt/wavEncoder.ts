const TARGET_SAMPLE_RATE = 16000;

export function downsampleTo16kMono(
  left: Float32Array,
  right: Float32Array | null,
  inputSampleRate: number,
): Float32Array {
  const mono = new Float32Array(left.length);
  if (right && right.length === left.length) {
    for (let i = 0; i < left.length; i++) {
      mono[i] = (left[i] + right[i]) * 0.5;
    }
  } else {
    mono.set(left);
  }

  if (inputSampleRate === TARGET_SAMPLE_RATE || mono.length === 0) {
    return mono;
  }

  const ratio = inputSampleRate / TARGET_SAMPLE_RATE;
  const outLength = Math.floor(mono.length / ratio);
  const out = new Float32Array(outLength);
  for (let i = 0; i < outLength; i++) {
    const pos = i * ratio;
    const idx = Math.floor(pos);
    const frac = pos - idx;
    const s0 = mono[Math.min(idx, mono.length - 1)];
    const s1 = mono[Math.min(idx + 1, mono.length - 1)];
    out[i] = s0 + (s1 - s0) * frac;
  }
  return out;
}

export function encodeMono16kWav(samples: Float32Array, sampleRate = TARGET_SAMPLE_RATE): Blob {
  const buffer = new ArrayBuffer(44 + samples.length * 2);
  const view = new DataView(buffer);

  const writeString = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeString(0, "RIFF");
  view.setUint32(4, 36 + samples.length * 2, true);
  writeString(8, "WAVE");
  writeString(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // Mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeString(36, "data");
  view.setUint32(40, samples.length * 2, true);

  let offset = 44;
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7fff, true);
    offset += 2;
  }

  return new Blob([buffer], { type: "audio/wav" });
}

export function base64ToWavBlob(base64: string): Blob {
  const binary = atob(base64);
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: "audio/wav" });
}

export async function sliceLargeAudioFile(
  file: File,
  maxBytes = 20 * 1024 * 1024,
  chunkDurationSec = 300,
): Promise<{ blob: Blob; filename: string; offsetSec: number }[]> {
  if (file.size <= maxBytes) {
    return [{ blob: file, filename: file.name || "audio.wav", offsetSec: 0 }];
  }

  const arrayBuffer = await file.arrayBuffer();
  const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  const ctx = new AudioCtx();
  try {
    const decoded = await ctx.decodeAudioData(arrayBuffer);
    const ch0 = decoded.getChannelData(0);
    const ch1 = decoded.numberOfChannels > 1 ? decoded.getChannelData(1) : null;
    const mono16k = downsampleTo16kMono(ch0, ch1, decoded.sampleRate);

    const chunkSamples = chunkDurationSec * TARGET_SAMPLE_RATE;
    const chunks: { blob: Blob; filename: string; offsetSec: number }[] = [];
    for (let start = 0; start < mono16k.length; start += chunkSamples) {
      const slice = mono16k.subarray(start, Math.min(start + chunkSamples, mono16k.length));
      chunks.push({
        blob: encodeMono16kWav(slice, TARGET_SAMPLE_RATE),
        filename: `${file.name.replace(/\.[^.]+$/, "") || "audio"}-part-${chunks.length + 1}.wav`,
        offsetSec: start / TARGET_SAMPLE_RATE,
      });
    }
    return chunks;
  } finally {
    await ctx.close();
  }
}
