import { pipeline, env } from '@huggingface/transformers';

env.allowLocalModels = false;
if (typeof self !== 'undefined' && !self.crossOriginIsolated && env.backends?.onnx?.wasm) {
  env.backends.onnx.wasm.numThreads = 1;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let sttPipeline: any = null;
let sttInitPromise: Promise<void> | null = null;
let activeSttDevice: 'webgpu' | 'wasm' = 'wasm';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let llmPipeline: any = null;
let llmInitPromise: Promise<void> | null = null;
let activeLlmDevice: 'webgpu' | 'wasm' = 'wasm';

async function checkWebGpuAvailable(): Promise<boolean> {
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

const WHISPER_HALLUCINATION_PATTERNS = [
  /^obrigad[oa] por assistir\.?$/i,
  /^legendas? pela comunidade/i,
  /^amara\.org/i,
  /^\[.*\]$/,
  /^\(.*\)$/,
  /^\.+$/,
  /^inscreva-se/i,
];

function cleanWhisperTranscript(raw: string): string {
  const trimmed = raw.replace(/\s+/g, ' ').trim();
  if (!trimmed || trimmed.length < 2) return '';
  for (const rx of WHISPER_HALLUCINATION_PATTERNS) {
    if (rx.test(trimmed)) return '';
  }
  return trimmed;
}

async function ensureSttReady(): Promise<void> {
  if (sttPipeline) return;
  if (!sttInitPromise) {
    sttInitPromise = (async () => {
      try {
        const useGpu = await checkWebGpuAvailable();
        activeSttDevice = useGpu ? 'webgpu' : 'wasm';
        const modelId = 'onnx-community/whisper-base';
        let lastPct = 5;

        self.postMessage({
          type: 'status',
          stage: 'loading-stt',
          device: activeSttDevice,
          progress: 5,
          detail: `Ativando Whisper-Base ONNX pt-BR (${activeSttDevice.toUpperCase()})...`,
        });

        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const progressCb = (info: any) => {
          if (info?.status === 'progress' && typeof info.progress === 'number') {
            const pct = Math.min(99, Math.max(lastPct, Math.round(info.progress)));
            if (pct - lastPct >= 12) {
              lastPct = pct;
              self.postMessage({
                type: 'status',
                stage: 'loading-stt',
                device: activeSttDevice,
                progress: pct,
                detail: `Baixando Whisper-Base ONNX (${pct}%)...`,
              });
            }
          }
        };

        try {
          sttPipeline = await pipeline('automatic-speech-recognition', modelId, {
            device: activeSttDevice,
            dtype: useGpu
              ? { encoder_model: 'fp32', decoder_model_merged: 'q4' }
              : 'q8',
            progress_callback: progressCb,
          });
        } catch {
          activeSttDevice = 'wasm';
          sttPipeline = await pipeline('automatic-speech-recognition', modelId, {
            device: 'wasm',
            dtype: 'q8',
            progress_callback: progressCb,
          });
        }

        self.postMessage({
          type: 'status',
          stage: 'stt-ready',
          device: activeSttDevice,
          progress: 100,
          detail: `Whisper-Base ONNX pronto (${activeSttDevice.toUpperCase()})`,
        });
      } catch (err) {
        sttInitPromise = null;
        throw err;
      }
    })();
  }
  return sttInitPromise;
}

async function ensureLlmReady(): Promise<void> {
  if (llmPipeline) return;
  if (!llmInitPromise) {
    llmInitPromise = (async () => {
      try {
        const useGpu = await checkWebGpuAvailable();
        activeLlmDevice = useGpu ? 'webgpu' : 'wasm';
        const modelId = 'onnx-community/Qwen2.5-0.5B-Instruct';
        let lastPct = 5;

        self.postMessage({
          type: 'status',
          stage: 'loading-llm',
          device: activeLlmDevice,
          progress: 5,
          detail: `Ativando Qwen2.5-0.5B Open-Source (${activeLlmDevice.toUpperCase()})...`,
        });

        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const progressCb = (info: any) => {
          if (info?.status === 'progress' && typeof info.progress === 'number') {
            const pct = Math.min(99, Math.max(lastPct, Math.round(info.progress)));
            if (pct - lastPct >= 10) {
              lastPct = pct;
              self.postMessage({
                type: 'status',
                stage: 'loading-llm',
                device: activeLlmDevice,
                progress: pct,
                detail: `Carregando Qwen2.5 Open-Source (${pct}%)...`,
              });
            }
          }
        };

        try {
          llmPipeline = await pipeline('text-generation', modelId, {
            device: activeLlmDevice,
            dtype: useGpu ? 'q4f16' : 'q4',
            progress_callback: progressCb,
          });
        } catch {
          activeLlmDevice = 'wasm';
          llmPipeline = await pipeline('text-generation', modelId, {
            device: 'wasm',
            dtype: 'q4',
            progress_callback: progressCb,
          });
        }

        self.postMessage({
          type: 'status',
          stage: 'llm-ready',
          device: activeLlmDevice,
          progress: 100,
          detail: `Qwen2.5 Open-Source ativo (${activeLlmDevice.toUpperCase()})`,
        });
      } catch (err) {
        llmInitPromise = null;
        throw err;
      }
    })();
  }
  return llmInitPromise;
}

self.onmessage = async (ev: MessageEvent) => {
  const msg = ev.data as {
    type: 'warmup_stt' | 'warmup_llm' | 'transcribe' | 'chat';
    requestId?: number;
    pcm16k?: Float32Array;
    systemPrompt?: string;
    userPrompt?: string;
  };

  try {
    if (msg.type === 'warmup_stt') {
      await ensureSttReady();
      return;
    }

    if (msg.type === 'warmup_llm') {
      await ensureLlmReady();
      return;
    }

    if (msg.type === 'transcribe' && msg.requestId !== undefined && msg.pcm16k) {
      await ensureSttReady();
      const out = await sttPipeline(msg.pcm16k, {
        language: 'portuguese',
        task: 'transcribe',
        chunk_length_s: 20,
      });
      const rawText = typeof out?.text === 'string' ? out.text : '';
      self.postMessage({
        type: 'stt_result',
        requestId: msg.requestId,
        transcript: cleanWhisperTranscript(rawText),
        engine: `whisper-base-onnx-${activeSttDevice}`,
      });
      return;
    }

    if (msg.type === 'chat' && msg.requestId !== undefined && msg.userPrompt) {
      await ensureLlmReady();
      const messages = [
        { role: 'system', content: msg.systemPrompt ?? 'Você é a Bella, do Instituto Mix.' },
        { role: 'user', content: msg.userPrompt },
      ];
      const out = await llmPipeline(messages, {
        max_new_tokens: 80,
        temperature: 0.45,
        do_sample: true,
        return_full_text: false,
      });
      const generated = Array.isArray(out)
        ? String(out[0]?.generated_text ?? '').trim()
        : '';
      const sanitized = generated
        .replace(/assistente virtual/gi, 'consultora')
        .replace(/\s+/g, ' ')
        .trim();
      self.postMessage({
        type: 'llm_result',
        requestId: msg.requestId,
        replyText: sanitized,
        engine: `qwen2.5-0.5b-${activeLlmDevice}`,
      });
    }
  } catch (err) {
    self.postMessage({
      type: 'error',
      requestId: msg.requestId,
      message: err instanceof Error ? err.message : 'Erro no worker open-source Hugging Face.',
    });
  }
};
