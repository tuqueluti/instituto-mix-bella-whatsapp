export interface OpenSourceAiStatus {
  sttReady: boolean;
  llmReady: boolean;
  stage: 'idle' | 'loading-stt' | 'stt-ready' | 'loading-llm' | 'llm-ready';
  device: 'webgpu' | 'wasm';
  progress: number;
  detail: string;
}

let aiWorker: Worker | null = null;
let nextReqId = 1;
let currentStatus: OpenSourceAiStatus = {
  sttReady: false,
  llmReady: false,
  stage: 'idle',
  device: 'wasm',
  progress: 0,
  detail: 'Stack Open-Source pronta: PGlite WASM · Whisper ONNX · Qwen2.5 · Kokoro-82M',
};

const statusSubscribers = new Set<(st: OpenSourceAiStatus) => void>();

function notifyStatus(patch: Partial<OpenSourceAiStatus>) {
  currentStatus = { ...currentStatus, ...patch };
  for (const cb of statusSubscribers) cb(currentStatus);
}

function getAiWorker(): Worker {
  if (!aiWorker) {
    aiWorker = new Worker(new URL('./bella-opensource-ai.worker.ts', import.meta.url), {
      type: 'module',
    });
    aiWorker.addEventListener('message', (ev: MessageEvent) => {
      const data = ev.data as {
        type?: string;
        stage?: OpenSourceAiStatus['stage'];
        device?: 'webgpu' | 'wasm';
        progress?: number;
        detail?: string;
      };
      if (data?.type === 'status' && data.stage) {
        notifyStatus({
          stage: data.stage,
          device: data.device ?? currentStatus.device,
          progress: data.progress ?? currentStatus.progress,
          detail: data.detail ?? currentStatus.detail,
          sttReady: data.stage === 'stt-ready' ? true : currentStatus.sttReady,
          llmReady: data.stage === 'llm-ready' ? true : currentStatus.llmReady,
        });
      }
    });
  }
  return aiWorker;
}

export function getOpenSourceAiStatus(): OpenSourceAiStatus {
  return currentStatus;
}

export function subscribeOpenSourceAiStatus(cb: (st: OpenSourceAiStatus) => void): () => void {
  statusSubscribers.add(cb);
  cb(currentStatus);
  return () => {
    statusSubscribers.delete(cb);
  };
}

export function warmupBrowserWhisperStt(): void {
  if (typeof Worker === 'undefined') return;
  try {
    getAiWorker().postMessage({ type: 'warmup_stt' });
  } catch {
    // ignore
  }
}

export function warmupBrowserQwenLlm(): void {
  if (typeof Worker === 'undefined') return;
  try {
    getAiWorker().postMessage({ type: 'warmup_llm' });
  } catch {
    // ignore
  }
}

export function isBrowserQwenReady(): boolean {
  return currentStatus.llmReady;
}

export async function decodeBlobTo16kMonoPcm(blob: Blob): Promise<Float32Array | null> {
  if (typeof AudioContext === 'undefined' || typeof OfflineAudioContext === 'undefined') {
    return null;
  }
  const decodeCtx = new AudioContext();
  try {
    const arrayBuf = await blob.arrayBuffer();
    const decoded = await decodeCtx.decodeAudioData(arrayBuf);
    const targetLen = Math.max(1, Math.ceil(decoded.duration * 16000));
    const offline = new OfflineAudioContext(1, targetLen, 16000);
    const src = offline.createBufferSource();
    src.buffer = decoded;
    src.connect(offline.destination);
    src.start(0);
    const rendered = await offline.startRendering();
    return new Float32Array(rendered.getChannelData(0));
  } catch {
    return null;
  } finally {
    decodeCtx.close().catch(() => undefined);
  }
}

export async function transcribeWithBrowserWhisper(
  pcm16k: Float32Array,
  timeoutMs = 16000,
): Promise<string> {
  if (typeof Worker === 'undefined' || pcm16k.length < 1600) return '';
  const worker = getAiWorker();
  const reqId = nextReqId++;

  return new Promise<string>((resolve) => {
    let settled = false;
    const finish = (txt: string) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      worker.removeEventListener('message', onMsg);
      resolve(txt);
    };

    const timer = setTimeout(() => finish(''), timeoutMs);
    const onMsg = (ev: MessageEvent) => {
      const data = ev.data as {
        type?: string;
        requestId?: number;
        transcript?: string;
      };
      if (data?.requestId !== reqId) return;
      if (data.type === 'stt_result') {
        finish((data.transcript ?? '').trim());
      } else if (data.type === 'error') {
        finish('');
      }
    };

    worker.addEventListener('message', onMsg);
    const copy = new Float32Array(pcm16k);
    worker.postMessage(
      {
        type: 'transcribe',
        requestId: reqId,
        pcm16k: copy,
      },
      [copy.buffer],
    );
  });
}

export async function generateWithBrowserQwen(
  systemPrompt: string,
  userPrompt: string,
  timeoutMs = 2600,
): Promise<string | null> {
  if (typeof Worker === 'undefined' || !currentStatus.llmReady) return null;
  const worker = getAiWorker();
  const reqId = nextReqId++;

  return new Promise<string | null>((resolve) => {
    let settled = false;
    const finish = (val: string | null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      worker.removeEventListener('message', onMsg);
      resolve(val);
    };

    const timer = setTimeout(() => finish(null), timeoutMs);
    const onMsg = (ev: MessageEvent) => {
      const data = ev.data as {
        type?: string;
        requestId?: number;
        replyText?: string;
      };
      if (data?.requestId !== reqId) return;
      if (data.type === 'llm_result') {
        const txt = (data.replyText ?? '').trim();
        finish(txt.length > 8 ? txt : null);
      } else if (data.type === 'error') {
        finish(null);
      }
    };

    worker.addEventListener('message', onMsg);
    worker.postMessage({
      type: 'chat',
      requestId: reqId,
      systemPrompt,
      userPrompt,
    });
  });
}
