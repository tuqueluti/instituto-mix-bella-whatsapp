import { StyleTextToSpeech2Model, AutoTokenizer, Tensor } from '@huggingface/transformers';
import { normalizePortugueseForTts, textToKokoroPtBrIpa } from '../voice/ptbr-g2p.js';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let model: any = null;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let tokenizer: any = null;
let allowedSet: Set<string> = new Set();
let signatureVoice: Float32Array | null = null;
let initPromise: Promise<void> | null = null;
let activeDevice: 'webgpu' | 'wasm' = 'wasm';

async function hasWebGpu(): Promise<boolean> {
  try {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const nav = self.navigator as any;
    if (!nav?.gpu) return false;
    const adapter = await nav.gpu.requestAdapter();
    return Boolean(adapter);
  } catch {
    return false;
  }
}

async function ensureInitialized(voiceBinUrl: string) {
  if (!initPromise) {
    initPromise = (async () => {
      const useGpu = await hasWebGpu();
      activeDevice = useGpu ? 'webgpu' : 'wasm';
      const dtype = useGpu ? 'fp32' : 'q8';

      self.postMessage({ type: 'status', state: 'loading', device: activeDevice, progress: 5 });

      const sigRes = await fetch(voiceBinUrl);
      const sigBuf = await sigRes.arrayBuffer();
      signatureVoice = new Float32Array(sigBuf);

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

      try {
        [tokenizer, model] = await Promise.all([
          AutoTokenizer.from_pretrained(modelId, { progress_callback: progressCb }),
          StyleTextToSpeech2Model.from_pretrained(modelId, {
            dtype,
            device: activeDevice,
            progress_callback: progressCb,
          }),
        ]);
      } catch {
        // Fallback cleanly to WASM q8 if WebGPU fails on a particular mobile GPU driver
        activeDevice = 'wasm';
        [tokenizer, model] = await Promise.all([
          AutoTokenizer.from_pretrained(modelId, { progress_callback: progressCb }),
          StyleTextToSpeech2Model.from_pretrained(modelId, {
            dtype: 'q8',
            device: 'wasm',
            progress_callback: progressCb,
          }),
        ]);
      }

      allowedSet = new Set<string>(
        (tokenizer.model.vocab as Array<string | null>).filter(Boolean) as string[],
      );
      self.postMessage({ type: 'status', state: 'ready', device: activeDevice, progress: 100 });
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
  };

  try {
    await ensureInitialized(msg.voiceBinUrl);
    if (msg.type === 'warmup' || !msg.text || msg.requestId === undefined) {
      return;
    }

    const sentences = normalizePortugueseForTts(msg.text)
      .split(/(?<=[.!?])\s+/)
      .map((s) => s.trim())
      .filter(Boolean);

    for (let idx = 0; idx < sentences.length; idx++) {
      const ipa = [...textToKokoroPtBrIpa(sentences[idx]!)].filter((c) => allowedSet.has(c)).join('');
      if (!ipa || !signatureVoice) continue;

      const { input_ids } = tokenizer(ipa, { truncation: true });
      const seqLen = input_ids.dims.at(-1);
      const offset = 256 * Math.min(Math.max(seqLen - 2, 0), 509);
      const styleSlice = signatureVoice.slice(offset, offset + 256);

      const { waveform } = await model({
        input_ids,
        style: new Tensor('float32', styleSlice, [1, 256]),
        speed: new Tensor('float32', [1.03], [1]),
      });

      const pcm = new Float32Array(waveform.data as Float32Array);
      self.postMessage(
        {
          type: 'chunk',
          requestId: msg.requestId,
          chunkIndex: idx,
          isLast: idx === sentences.length - 1,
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
