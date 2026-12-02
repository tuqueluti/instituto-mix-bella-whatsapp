import fs from 'node:fs';
import path from 'node:path';
import { StyleTextToSpeech2Model, AutoTokenizer, Tensor } from '@huggingface/transformers';
import { normalizePortugueseForTts, textToKokoroPtBrIpa } from './ptbr-g2p.js';
import {
  BRAZILIAN_ACCENT_SPECS,
  DEFAULT_BELLA_VOICE_SETTINGS,
  type BellaAccentId,
  type BellaVoiceSettings,
} from './brazilian-accents.js';

interface LoadedKokoroEngine {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  model: any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  tokenizer: any;
  allowedSet: Set<string>;
  warmVelvetVoice: Float32Array;
  studioHdVoice: Float32Array;
}

let enginePromise: Promise<LoadedKokoroEngine> | null = null;
const memoryAudioCache = new Map<string, Buffer>();

function morphVoiceSlice(
  studioHd: Float32Array,
  warmVelvet: Float32Array,
  offset: number,
  warmth01: number,
  prosody01: number,
): Float32Array {
  const out = new Float32Array(256);
  for (let d = 0; d < 128; d++) {
    out[d] = studioHd[offset + d]! * (1 - warmth01) + warmVelvet[offset + d]! * warmth01;
  }
  for (let d = 128; d < 256; d++) {
    out[d] = warmVelvet[offset + d]! * (1 - prosody01) + studioHd[offset + d]! * prosody01;
  }
  return out;
}

function shapeSentenceAudio(pcm: Float32Array, sampleRate = 24000): Float32Array {
  const out = new Float32Array(pcm.length);
  const fadeIn = Math.min(Math.floor(sampleRate * 0.010), pcm.length);
  const fadeOut = Math.min(Math.floor(sampleRate * 0.016), pcm.length);
  for (let i = 0; i < pcm.length; i++) {
    const raw = Number.isFinite(pcm[i]) ? pcm[i]! : 0;
    let env = 1.0;
    if (i < fadeIn) env = i / fadeIn;
    else if (i > pcm.length - fadeOut) env = (pcm.length - i) / fadeOut;
    const room = (Math.random() - 0.5) * 0.0005;
    out[i] = raw * env + room;
  }
  return out;
}

function makeRoomPause(ms: number, sampleRate = 24000): Float32Array {
  const n = Math.floor((sampleRate * ms) / 1000);
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    out[i] = (Math.random() - 0.5) * 0.00045;
  }
  return out;
}

function encodePcmFloat32ToWav(samples: Float32Array, sampleRate: number = 24000): Buffer {
  const numSamples = samples.length;
  const buffer = Buffer.alloc(44 + numSamples * 2);

  let maxAbs = 0.01;
  for (let i = 0; i < numSamples; i++) {
    const v = samples[i]!;
    const a = Number.isFinite(v) ? Math.abs(v) : 0;
    if (a > maxAbs) maxAbs = a;
  }
  const gain = Math.min(2.2, 0.87 / maxAbs);

  buffer.write('RIFF', 0);
  buffer.writeUInt32LE(36 + numSamples * 2, 4);
  buffer.write('WAVE', 8);
  buffer.write('fmt ', 12);
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20);
  buffer.writeUInt16LE(1, 22);
  buffer.writeUInt32LE(sampleRate, 24);
  buffer.writeUInt32LE(sampleRate * 2, 28);
  buffer.writeUInt16LE(2, 32);
  buffer.writeUInt16LE(16, 34);
  buffer.write('data', 36);
  buffer.writeUInt32LE(numSamples * 2, 40);

  let offset = 44;
  for (let i = 0; i < numSamples; i++) {
    const raw = Number.isFinite(samples[i]) ? samples[i]! : 0;
    const s = Math.max(-1, Math.min(1, raw * gain));
    buffer.writeInt16LE(s < 0 ? s * 0x8000 : s * 0x7fff, offset);
    offset += 2;
  }
  return buffer;
}

export async function getNodeKokoroEngine(): Promise<LoadedKokoroEngine> {
  if (!enginePromise) {
    enginePromise = (async () => {
      const root = process.cwd();
      const sigPath = path.join(root, 'public/voices/bella_signature.bin');
      const hdPath = path.join(root, 'public/voices/bella_studio_hd.bin');

      if (!fs.existsSync(sigPath)) {
        throw new Error(`Vetor neural da Bella ausente em ${sigPath}`);
      }
      const sigBuf = fs.readFileSync(sigPath);
      const warmVelvetVoice = new Float32Array(sigBuf.buffer, sigBuf.byteOffset, sigBuf.byteLength / 4);

      let studioHdVoice = warmVelvetVoice;
      if (fs.existsSync(hdPath)) {
        const hdBuf = fs.readFileSync(hdPath);
        studioHdVoice = new Float32Array(hdBuf.buffer, hdBuf.byteOffset, hdBuf.byteLength / 4);
      }

      const modelId = 'onnx-community/Kokoro-82M-v1.0-ONNX';
      const [tokenizer, model] = await Promise.all([
        AutoTokenizer.from_pretrained(modelId),
        StyleTextToSpeech2Model.from_pretrained(modelId, { dtype: 'q8' }),
      ]);
      const allowedSet = new Set<string>(
        (tokenizer.model.vocab as Array<string | null>).filter(Boolean) as string[],
      );

      return { model, tokenizer, allowedSet, warmVelvetVoice, studioHdVoice };
    })();
  }
  return enginePromise;
}

export async function synthesizeBellaNeuralWav(
  rawText: string,
  partialSettings?: Partial<BellaVoiceSettings>,
): Promise<Buffer> {
  const accentId: BellaAccentId =
    partialSettings?.accentId && BRAZILIAN_ACCENT_SPECS[partialSettings.accentId]
      ? partialSettings.accentId
      : DEFAULT_BELLA_VOICE_SETTINGS.accentId;
  const spec = BRAZILIAN_ACCENT_SPECS[accentId];
  const intensity = Math.max(0, Math.min(100, Number(partialSettings?.intensity ?? DEFAULT_BELLA_VOICE_SETTINGS.intensity)));
  const warmth01 = Math.max(0, Math.min(1, Number(partialSettings?.warmth ?? spec.defaultWarmthWeight * 100) / 100));
  const prosody01 = Math.max(
    0,
    Math.min(1, Number(partialSettings?.expressiveness ?? spec.defaultProsodyWeight * 100) / 100),
  );
  const userSpeed = Math.max(0.82, Math.min(1.20, Number(partialSettings?.speed ?? 1.0)));
  const finalSpeed = Number((spec.baseSpeed * userSpeed).toFixed(3));

  const normKey = `${accentId}|${intensity}|${warmth01.toFixed(2)}|${prosody01.toFixed(2)}|${finalSpeed}|${normalizePortugueseForTts(rawText).toLowerCase()}`;
  const cached = memoryAudioCache.get(normKey);
  if (cached) return cached;

  const eng = await getNodeKokoroEngine();
  const sentences = normalizePortugueseForTts(rawText)
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);

  const chunks: Float32Array[] = [];

  for (let idx = 0; idx < sentences.length; idx++) {
    const sText = sentences[idx]!;
    const ipa = [...textToKokoroPtBrIpa(sText, { accentId, intensity })]
      .filter((c) => eng.allowedSet.has(c))
      .join('');
    if (!ipa) continue;
    const { input_ids } = eng.tokenizer(ipa, { truncation: true });
    const seqLen = input_ids.dims.at(-1);
    const offset = 256 * Math.min(Math.max(seqLen - 2, 0), 509);
    const styleSlice = morphVoiceSlice(eng.studioHdVoice, eng.warmVelvetVoice, offset, warmth01, prosody01);

    const { waveform } = await eng.model({
      input_ids,
      style: new Tensor('float32', styleSlice, [1, 256]),
      speed: new Tensor('float32', [finalSpeed], [1]),
    });
    chunks.push(shapeSentenceAudio(waveform.data as Float32Array));
    if (idx < sentences.length - 1) {
      chunks.push(makeRoomPause(sText.endsWith('?') ? 185 : 150));
    }
  }

  const totalLen = chunks.reduce((a, c) => a + c.length, 0);
  const merged = new Float32Array(totalLen);
  let pos = 0;
  for (const c of chunks) {
    merged.set(c, pos);
    pos += c.length;
  }

  const wavBuf = encodePcmFloat32ToWav(merged, 24000);
  if (memoryAudioCache.size > 160) {
    const firstKey = memoryAudioCache.keys().next().value;
    if (firstKey) memoryAudioCache.delete(firstKey);
  }
  memoryAudioCache.set(normKey, wavBuf);
  return wavBuf;
}
