import fs from 'node:fs';
import path from 'node:path';
import { StyleTextToSpeech2Model, AutoTokenizer, Tensor } from '@huggingface/transformers';
import { normalizePortugueseForTts, textToKokoroPtBrIpa } from './ptbr-g2p.js';

interface LoadedKokoroEngine {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  model: any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  tokenizer: any;
  allowedSet: Set<string>;
  signatureVoice: Float32Array;
}

let enginePromise: Promise<LoadedKokoroEngine> | null = null;
const memoryAudioCache = new Map<string, Buffer>();

function encodePcmFloat32ToWav(samples: Float32Array, sampleRate: number = 24000): Buffer {
  const numSamples = samples.length;
  const buffer = Buffer.alloc(44 + numSamples * 2);

  // Peak normalize softly to -1.2 dBFS (~0.87) for crisp uniform level
  let maxAbs = 0.01;
  for (let i = 0; i < numSamples; i++) {
    const a = Math.abs(samples[i]!);
    if (a > maxAbs) maxAbs = a;
  }
  const gain = Math.min(2.2, 0.87 / maxAbs);

  buffer.write('RIFF', 0);
  buffer.writeUInt32LE(36 + numSamples * 2, 4);
  buffer.write('WAVE', 8);
  buffer.write('fmt ', 12);
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20); // PCM
  buffer.writeUInt16LE(1, 22); // Mono
  buffer.writeUInt32LE(sampleRate, 24);
  buffer.writeUInt32LE(sampleRate * 2, 28);
  buffer.writeUInt16LE(2, 32);
  buffer.writeUInt16LE(16, 34);
  buffer.write('data', 36);
  buffer.writeUInt32LE(numSamples * 2, 40);

  let offset = 44;
  for (let i = 0; i < numSamples; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]! * gain));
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
      let signatureVoice: Float32Array;

      if (fs.existsSync(sigPath)) {
        const buf = fs.readFileSync(sigPath);
        signatureVoice = new Float32Array(buf.buffer, buf.byteOffset, buf.byteLength / 4);
      } else {
        const pfBuf = fs.readFileSync(path.join(root, 'node_modules/kokoro-js/voices/pf_dora.bin'));
        const htBuf = fs.readFileSync(path.join(root, 'node_modules/kokoro-js/voices/af_heart.bin'));
        const pf = new Float32Array(pfBuf.buffer, pfBuf.byteOffset, pfBuf.byteLength / 4);
        const ht = new Float32Array(htBuf.buffer, htBuf.byteOffset, htBuf.byteLength / 4);
        signatureVoice = new Float32Array(pf.length);
        for (let i = 0; i < pf.length; i++) signatureVoice[i] = pf[i]! * 0.76 + ht[i]! * 0.24;
      }

      const modelId = 'onnx-community/Kokoro-82M-v1.0-ONNX';
      const [tokenizer, model] = await Promise.all([
        AutoTokenizer.from_pretrained(modelId),
        StyleTextToSpeech2Model.from_pretrained(modelId, { dtype: 'q8' }),
      ]);
      const allowedSet = new Set<string>(
        (tokenizer.model.vocab as Array<string | null>).filter(Boolean) as string[],
      );

      return { model, tokenizer, allowedSet, signatureVoice };
    })();
  }
  return enginePromise;
}

export async function synthesizeBellaNeuralWav(rawText: string): Promise<Buffer> {
  const normKey = normalizePortugueseForTts(rawText).toLowerCase();
  const cached = memoryAudioCache.get(normKey);
  if (cached) return cached;

  const eng = await getNodeKokoroEngine();
  const sentences = normalizePortugueseForTts(rawText)
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);

  const chunks: Float32Array[] = [];
  const pauseSamples = new Float32Array(Math.floor(24000 * 0.14));

  for (let idx = 0; idx < sentences.length; idx++) {
    const ipa = [...textToKokoroPtBrIpa(sentences[idx]!)].filter((c) => eng.allowedSet.has(c)).join('');
    if (!ipa) continue;
    const { input_ids } = eng.tokenizer(ipa, { truncation: true });
    const seqLen = input_ids.dims.at(-1);
    const offset = 256 * Math.min(Math.max(seqLen - 2, 0), 509);
    const styleSlice = eng.signatureVoice.slice(offset, offset + 256);

    const { waveform } = await eng.model({
      input_ids,
      style: new Tensor('float32', styleSlice, [1, 256]),
      speed: new Tensor('float32', [1.03], [1]),
    });
    chunks.push(waveform.data as Float32Array);
    if (idx < sentences.length - 1) chunks.push(pauseSamples);
  }

  const totalLen = chunks.reduce((a, c) => a + c.length, 0);
  const merged = new Float32Array(totalLen);
  let pos = 0;
  for (const c of chunks) {
    merged.set(c, pos);
    pos += c.length;
  }

  const wavBuf = encodePcmFloat32ToWav(merged, 24000);
  if (memoryAudioCache.size > 120) {
    const firstKey = memoryAudioCache.keys().next().value;
    if (firstKey) memoryAudioCache.delete(firstKey);
  }
  memoryAudioCache.set(normKey, wavBuf);
  return wavBuf;
}
