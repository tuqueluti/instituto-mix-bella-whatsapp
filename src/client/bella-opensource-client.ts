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
  detail: 'Escuta pt-BR tempo real (< 150ms) · PGlite WASM · Whisper-Tiny q8 · Qwen2.5',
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
  if (typeof Worker === 'undefined' || currentStatus.sttReady || currentStatus.stage === 'loading-stt') return;
  try {
    getAiWorker().postMessage({ type: 'warmup_stt' });
  } catch {
    // ignore
  }
}

export function warmupBrowserQwenLlm(): void {
  if (typeof Worker === 'undefined' || currentStatus.llmReady || currentStatus.stage === 'loading-llm') return;
  try {
    getAiWorker().postMessage({ type: 'warmup_llm' });
  } catch {
    // ignore
  }
}

export function isBrowserWhisperReady(): boolean {
  return currentStatus.sttReady;
}

export function isBrowserQwenReady(): boolean {
  return currentStatus.llmReady;
}

export async function transcribeWithBrowserWhisper(
  pcm16k: Float32Array,
  timeoutMs = 5500,
): Promise<string> {
  if (typeof Worker === 'undefined' || pcm16k.length < 1600 || !currentStatus.sttReady) return '';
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
