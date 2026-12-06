import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { StyleTextToSpeech2Model, AutoTokenizer, Tensor } from '@huggingface/transformers';
import { normalizePortugueseForTts, textToKokoroPtBrIpa } from './ptbr-g2p.js';
import {
  BELLA_INTONATION_SPECS,
  BRAZILIAN_ACCENT_SPECS,
  DEFAULT_BELLA_VOICE_SETTINGS,
  type BellaAccentId,
  type BellaIntonationId,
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
let cachedGoogleKey: string | null | undefined = undefined;
const memoryAudioCache = new Map<string, Buffer>();

function resolveLocalGoogleKeyOnce(): string | null {
  if (cachedGoogleKey !== undefined) return cachedGoogleKey;
  if (process.env.GEMINI_API_KEY?.trim()) {
    cachedGoogleKey = process.env.GEMINI_API_KEY.trim();
    return cachedGoogleKey;
  }
  const vaultScript = 'C:/Users/lutip/.gemini/config/skills/foca-tagarela/scripts';
  if (fs.existsSync(vaultScript)) {
    try {
      const out = execFileSync(
        'python',
        [
          '-c',
          `import sys; sys.path.insert(0, r"${vaultScript}"); from configurar_chave_api import load_api_key; print(load_api_key("google") or "")`,
        ],
        { encoding: 'utf8', timeout: 5000 },
      ).trim();
      cachedGoogleKey = out || null;
      return cachedGoogleKey;
    } catch {
      cachedGoogleKey = null;
      return null;
    }
  }
  cachedGoogleKey = null;
  return null;
}

async function trySynthesizeAoedeTeaserWav(
  spokenClean: string,
  _accentId: BellaAccentId,
  _intonationId: BellaIntonationId,
  userSpeed: number,
  apiKey: string,
): Promise<Buffer | null> {
  try {
    const cacheDir = path.join(process.cwd(), 'node_modules/.cache/bella-live-tts-wavs');
    fs.mkdirSync(cacheDir, { recursive: true });
    const cacheKey = crypto.createHash('sha1').update(`${spokenClean}|${userSpeed.toFixed(2)}`).digest('hex').slice(0, 16);
    const cacheFile = path.join(cacheDir, `${cacheKey}.wav`);
    if (fs.existsSync(cacheFile) && fs.statSync(cacheFile).size > 2048) {
      return fs.readFileSync(cacheFile);
    }

    let b64: string | undefined;
    for (const cand of [
      { model: 'gemini-3.8-flash-lite-tts', payload: spokenClean },
      { model: 'gemini-3.8-flash-tts', payload: spokenClean },
    ]) {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 3800);
      try {
        const url = `https://generativelanguage.googleapis.com/v1beta/models/${cand.model}:generateContent?key=${apiKey}`;
        const res = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: ctrl.signal,
          body: JSON.stringify({
            contents: [{ parts: [{ text: cand.payload }] }],
            generationConfig: {
              responseModalities: ['AUDIO'],
              speechConfig: {
                voiceConfig: {
                  prebuiltVoiceConfig: { voiceName: 'Aoede' },
                },
              },
            },
          }),
        });
        clearTimeout(timer);
        if (res.ok) {
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          const json = (await res.json()) as any;
          b64 = json?.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
          if (b64) break;
        }
      } catch {
        clearTimeout(timer);
      }
    }
    if (!b64) return null;

    const rawBytes = Buffer.from(b64, 'base64');
    const pcm = rawBytes.subarray(0, 4).toString('ascii') === 'RIFF' ? rawBytes.subarray(44) : rawBytes;
    const sampleCount = Math.floor(pcm.byteLength / 2);
    if (sampleCount < 200) return null;

    // Zero-spawn 0.2ms in-memory silence trim + clean -1.5 dBFS peak normalization
    // (Web Audio 48 kHz chain applies highpass 80Hz, 3.7kHz presence & broadcast compressor in hardware!)
    let firstIdx = 0;
    let lastIdx = sampleCount - 1;
    const silenceThresh = 185; // ~ -45 dBFS
    while (firstIdx < sampleCount && Math.abs(pcm.readInt16LE(firstIdx * 2)) < silenceThresh) firstIdx++;
    while (lastIdx > firstIdx && Math.abs(pcm.readInt16LE(lastIdx * 2)) < silenceThresh) lastIdx--;

    const padSamples = Math.floor(24000 * 0.035); // 35ms natural breath pad
    firstIdx = Math.max(0, firstIdx - padSamples);
    lastIdx = Math.min(sampleCount - 1, lastIdx + padSamples);
    const trimmedLen = Math.max(1, lastIdx - firstIdx + 1);

    let peak = 200;
    for (let i = firstIdx; i <= lastIdx; i++) {
      const a = Math.abs(pcm.readInt16LE(i * 2));
      if (a > peak) peak = a;
    }
    const gain = Math.min(2.4, 27500 / peak);
    const outPcm = Buffer.allocUnsafe(trimmedLen * 2);
    for (let i = 0; i < trimmedLen; i++) {
      const v = Math.round(pcm.readInt16LE((firstIdx + i) * 2) * gain);
      outPcm.writeInt16LE(Math.max(-32767, Math.min(32767, v)), i * 2);
    }

    const header = Buffer.alloc(44);
    header.write('RIFF', 0);
    header.writeUInt32LE(36 + outPcm.length, 4);
    header.write('WAVE', 8);
    header.write('fmt ', 12);
    header.writeUInt32LE(16, 16);
    header.writeUInt16LE(1, 20);
    header.writeUInt16LE(1, 22);
    header.writeUInt32LE(24000, 24);
    header.writeUInt32LE(48000, 28);
    header.writeUInt16LE(2, 32);
    header.writeUInt16LE(16, 34);
    header.write('data', 36);
    header.writeUInt32LE(outPcm.length, 40);

    const polishedWav = Buffer.concat([header, outPcm]);
    fs.writeFileSync(cacheFile, polishedWav);
    return polishedWav;
  } catch {
    return null;
  }
}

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
  const intonationId: BellaIntonationId =
    partialSettings?.intonationId && BELLA_INTONATION_SPECS[partialSettings.intonationId]
      ? partialSettings.intonationId
      : DEFAULT_BELLA_VOICE_SETTINGS.intonationId;

  const spec = BRAZILIAN_ACCENT_SPECS[accentId];
  const intensity = Math.max(0, Math.min(100, Number(partialSettings?.intensity ?? DEFAULT_BELLA_VOICE_SETTINGS.intensity)));
  const warmth01 = Math.max(0, Math.min(1, Number(partialSettings?.warmth ?? spec.defaultWarmthWeight * 100) / 100));
  const prosody01 = Math.max(
    0,
    Math.min(1, Number(partialSettings?.expressiveness ?? spec.defaultProsodyWeight * 100) / 100),
  );
  const userSpeed = Math.max(0.82, Math.min(1.2, Number(partialSettings?.speed ?? 1.0)));
  const finalSpeed = Number((spec.baseSpeed * userSpeed).toFixed(3));
  const spokenClean = normalizePortugueseForTts(rawText);

  const normKey = `${accentId}|${intonationId}|${intensity}|${warmth01.toFixed(2)}|${prosody01.toFixed(2)}|${finalSpeed}|${spokenClean.toLowerCase()}`;
  const cached = memoryAudioCache.get(normKey);
  if (cached) return cached;

  // Prefer live Aoede Teaser Engine (exact Passo de Torres, Posse & Ouro Branco voice) when local vault key is present!
  const localKey = resolveLocalGoogleKeyOnce();
  if (localKey) {
    const aoedeWav = await trySynthesizeAoedeTeaserWav(spokenClean, accentId, intonationId, userSpeed, localKey);
    if (aoedeWav) {
      if (memoryAudioCache.size > 160) {
        const firstKey = memoryAudioCache.keys().next().value;
        if (firstKey) memoryAudioCache.delete(firstKey);
      }
      memoryAudioCache.set(normKey, aoedeWav);
      return aoedeWav;
    }
  }

  // Offline fallback: af_aoede + pf_dora Kokoro-82M
  const eng = await getNodeKokoroEngine();
  const sentences = spokenClean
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
