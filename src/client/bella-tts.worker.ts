import { StyleTextToSpeech2Model, AutoTokenizer, Tensor, env } from '@huggingface/transformers';
import { normalizePortugueseForTts, textToKokoroPtBrIpa } from '../voice/ptbr-g2p.js';
import {
  BRAZILIAN_ACCENT_SPECS,
  DEFAULT_BELLA_VOICE_SETTINGS,
  type BellaAccentId,
  type BellaVoiceSettings,
} from '../voice/brazilian-accents.js';

env.allowLocalModels = false;
if (typeof self !== 'undefined' && !self.crossOriginIsolated && env.backends?.onnx?.wasm) {
  env.backends.onnx.wasm.numThreads = 1;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let model: any = null;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let tokenizer: any = null;
let allowedSet: Set<string> = new Set();
let warmVelvetVoice: Float32Array | null = null;
let studioHdVoice: Float32Array | null = null;
let initPromise: Promise<void> | null = null;
const activeDevice: 'wasm' = 'wasm';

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
    let envGain = 1.0;
    if (i < fadeIn) envGain = i / fadeIn;
    else if (i > pcm.length - fadeOut) envGain = (pcm.length - i) / fadeOut;
    const room = (Math.random() - 0.5) * 0.0005;
    out[i] = raw * envGain + room;
  }
  return out;
}

async function ensureInitialized(voiceBinUrl: string, studioHdBinUrl?: string) {
  if (!initPromise) {
    initPromise = (async () => {
      try {
        self.postMessage({ type: 'status', state: 'loading', device: activeDevice, progress: 5 });

        const sigRes = await fetch(voiceBinUrl);
        const sigBuf = await sigRes.arrayBuffer();
        warmVelvetVoice = new Float32Array(sigBuf);

        if (studioHdBinUrl) {
          try {
            const hdRes = await fetch(studioHdBinUrl);
            if (hdRes.ok) {
              const hdBuf = await hdRes.arrayBuffer();
              studioHdVoice = new Float32Array(hdBuf);
            }
          } catch {
            // Fallback cleanly to warmVelvetVoice
          }
        }
        if (!studioHdVoice) studioHdVoice = warmVelvetVoice;

        // Always use compact q8 (86 MB) in WASM single-thread safe mode to avoid 326 MB fp32 download stalls!
        const modelId = 'onnx-community/Kokoro-82M-v1.0-ONNX';
        let lastPct = 5;
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const progressCb = (info: any) => {
          if (info?.status === 'progress' && typeof info.progress === 'number') {
            const pct = Math.min(99, Math.max(lastPct, Math.round(info.progress)));
            if (pct - lastPct >= 10) {
              lastPct = pct;
              self.postMessage({ type: 'status', state: 'loading', device: activeDevice, progress: pct });
            }
          }
        };

        [tokenizer, model] = await Promise.all([
          AutoTokenizer.from_pretrained(modelId, { progress_callback: progressCb }),
          StyleTextToSpeech2Model.from_pretrained(modelId, {
            dtype: 'q8',
            device: 'wasm',
            progress_callback: progressCb,
          }),
        ]);

        allowedSet = new Set<string>(
          (tokenizer.model.vocab as Array<string | null>).filter(Boolean) as string[],
        );
        self.postMessage({ type: 'status', state: 'ready', device: activeDevice, progress: 100 });
      } catch (err) {
        initPromise = null;
        throw err;
      }
    })();
  }
  return initPromise;
}

self.onmessage = async (ev: MessageEvent) => {
  const msg = ev.data as {
    type: 'warmup' | 'synthesize';
    requestId?: number;
    text?: string;
    voiceBinUrl: string;
    studioHdBinUrl?: string;
    settings?: Partial<BellaVoiceSettings>;
  };

  try {
    await ensureInitialized(msg.voiceBinUrl, msg.studioHdBinUrl);
    if (msg.type === 'warmup' || !msg.text || msg.requestId === undefined) {
      return;
    }

    const accentId: BellaAccentId =
      msg.settings?.accentId && BRAZILIAN_ACCENT_SPECS[msg.settings.accentId]
        ? msg.settings.accentId
        : DEFAULT_BELLA_VOICE_SETTINGS.accentId;
    const spec = BRAZILIAN_ACCENT_SPECS[accentId];
    const intensity = Math.max(
      0,
      Math.min(100, Number(msg.settings?.intensity ?? DEFAULT_BELLA_VOICE_SETTINGS.intensity)),
    );
    const warmth01 = Math.max(0, Math.min(1, Number(msg.settings?.warmth ?? spec.defaultWarmthWeight * 100) / 100));
    const prosody01 = Math.max(
      0,
      Math.min(1, Number(msg.settings?.expressiveness ?? spec.defaultProsodyWeight * 100) / 100),
    );
    const userSpeed = Math.max(0.82, Math.min(1.20, Number(msg.settings?.speed ?? 1.0)));
    const finalSpeed = Number((spec.baseSpeed * userSpeed).toFixed(3));

    const validSentences = normalizePortugueseForTts(msg.text)
      .split(/(?<=[.!?])\s+/)
      .map((s) => s.trim())
      .filter(Boolean)
      .map((sText) => {
        const ipa = [...textToKokoroPtBrIpa(sText, { accentId, intensity })]
          .filter((c) => allowedSet.has(c))
          .join('');
        return { sText, ipa };
      })
      .filter((item) => Boolean(item.ipa));

    if (validSentences.length === 0 || !warmVelvetVoice || !studioHdVoice) {
      self.postMessage({ type: 'done', requestId: msg.requestId });
      return;
    }

    for (let idx = 0; idx < validSentences.length; idx++) {
      const { sText, ipa } = validSentences[idx]!;
      const { input_ids } = tokenizer(ipa, { truncation: true });
      const seqLen = input_ids.dims.at(-1);
      const offset = 256 * Math.min(Math.max(seqLen - 2, 0), 509);
      const styleSlice = morphVoiceSlice(studioHdVoice, warmVelvetVoice, offset, warmth01, prosody01);

      const { waveform } = await model({
        input_ids,
        style: new Tensor('float32', styleSlice, [1, 256]),
        speed: new Tensor('float32', [finalSpeed], [1]),
      });

      const pcm = shapeSentenceAudio(waveform.data as Float32Array);
      self.postMessage(
        {
          type: 'chunk',
          requestId: msg.requestId,
          chunkIndex: idx,
          isLast: idx === validSentences.length - 1,
          pauseAfterMs: sText.endsWith('?') ? 185 : 145,
          sampleRate: 24000,
          pcm,
        },
        // @ts-expect-error Worker Transferable signature in DOM lib
        [pcm.buffer],
      );
    }
  } catch (err) {
    self.postMessage({
      type: 'error',
      requestId: msg.requestId,
      message: err instanceof Error ? err.message : 'Erro na síntese neural da Bella.',
    });
  }
};
