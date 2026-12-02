import { detectRuntimeMode } from './api.js';
import { normalizePortugueseForTts } from '../voice/ptbr-g2p.js';

export type NeuralEngineState = {
  state: 'idle' | 'studio-pack-ready' | 'loading-neural-worker' | 'neural-ready' | 'synthesizing';
  detail: string;
  progress: number;
};

type ManifestMap = Record<string, { file: string; slug: string; normPreview: string }>;

let audioCtx: AudioContext | null = null;
let masterGain: GainNode | null = null;
let activeSources: AudioBufferSourceNode[] = [];
let manifestPromise: Promise<ManifestMap> | null = null;
let workerInstance: Worker | null = null;
let requestCounter = 0;
let activeRequestId = 0;

let playStartedAtMs = 0;
let totalScheduledDurationMs = 1800;
let onSpeakingChangeCb: ((speaking: boolean) => void) | null = null;
let onEngineStateCb: ((st: NeuralEngineState) => void) | null = null;

let currentEngineState: NeuralEngineState = {
  state: 'studio-pack-ready',
  detail: 'Bella Neural Studio (-16 LUFS) pronta',
  progress: 100,
};

function notifyState(next: NeuralEngineState) {
  currentEngineState = next;
  onEngineStateCb?.(next);
}

export function getBellaEngineState(): NeuralEngineState {
  return currentEngineState;
}

export function subscribeBellaEngine(
  onSpeaking: (speaking: boolean) => void,
  onState?: (st: NeuralEngineState) => void,
) {
  onSpeakingChangeCb = onSpeaking;
  if (onState) {
    onEngineStateCb = onState;
    onState(currentEngineState);
  }
}

function getAudioContext(): { ctx: AudioContext; gain: GainNode } {
  if (!audioCtx) {
    audioCtx = new AudioContext({ sampleRate: 24000 });
    masterGain = audioCtx.createGain();

    // Subtle studio presence & warmth chain in Web Audio
    const hp = audioCtx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 80;

    const warmth = audioCtx.createBiquadFilter();
    warmth.type = 'peaking';
    warmth.frequency.value = 215;
    warmth.Q.value = 1.1;
    warmth.gain.value = 1.2;

    const air = audioCtx.createBiquadFilter();
    air.type = 'highshelf';
    air.frequency.value = 4200;
    air.gain.value = 1.3;

    masterGain.connect(hp);
    hp.connect(warmth);
    warmth.connect(air);
    air.connect(audioCtx.destination);
  }
  if (audioCtx.state === 'suspended') {
    audioCtx.resume().catch(() => undefined);
  }
  return { ctx: audioCtx, gain: masterGain! };
}

async function sha1Hex14(input: string): Promise<string> {
  const bytes = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest('SHA-1', bytes);
  const arr = Array.from(new Uint8Array(digest));
  return arr
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')
    .slice(0, 14);
}

function resolveAssetUrl(relPath: string): string {
  const base = import.meta.env.BASE_URL || './';
  const cleanBase = base.endsWith('/') ? base : `${base}/`;
  const cleanRel = relPath.startsWith('/') ? relPath.slice(1) : relPath;
  return new URL(`${cleanBase}${cleanRel}`, window.location.href).href;
}

async function getStudioManifest(): Promise<ManifestMap> {
  if (!manifestPromise) {
    manifestPromise = fetch(resolveAssetUrl('audio/bella/manifest.json'))
      .then((r) => (r.ok ? (r.json() as Promise<ManifestMap>) : {}))
      .catch(() => ({}));
  }
  return manifestPromise;
}

/**
 * Stops Bella's neural voice playback immediately (< 20ms click-free fade) for Barge-In.
 */
export function stopBellaAudio(): { elapsedRatio: number } {
  const elapsedMs = Math.max(0, Date.now() - playStartedAtMs);
  const ratio = Math.min(0.92, Math.max(0.12, elapsedMs / Math.max(900, totalScheduledDurationMs)));

  activeRequestId += 1; // Cancel any in-flight streaming chunks!

  if (audioCtx && masterGain && activeSources.length > 0) {
    const now = audioCtx.currentTime;
    masterGain.gain.cancelScheduledValues(now);
    masterGain.gain.setValueAtTime(masterGain.gain.value, now);
    masterGain.gain.linearRampToValueAtTime(0.0001, now + 0.018);

    const toStop = [...activeSources];
    activeSources = [];
    setTimeout(() => {
      for (const s of toStop) {
        try {
          s.stop();
          s.disconnect();
        } catch {
          // already ended
        }
      }
      if (audioCtx && masterGain) {
        masterGain.gain.setValueAtTime(1.0, audioCtx.currentTime);
      }
    }, 20);
  }

  onSpeakingChangeCb?.(false);
  return { elapsedRatio: ratio };
}

function ensureBrowserWorker(): Worker {
  if (!workerInstance) {
    workerInstance = new Worker(new URL('./bella-tts.worker.ts', import.meta.url), {
      type: 'module',
    });
  }
  return workerInstance;
}

export function warmupBellaNeuralWorkerInBackground(): void {
  detectRuntimeMode().then((mode) => {
    if (mode !== 'browser-portable') return;
    const worker = ensureBrowserWorker();
    worker.postMessage({
      type: 'warmup',
      voiceBinUrl: resolveAssetUrl('voices/bella_signature.bin'),
    });
  });
}

/**
 * Speaks any Portuguese utterance with Bella's custom neural voice (Kokoro-82M 76% pf_dora + 24% af_heart),
 * NEVER falling back to OS/browser SpeechSynthesis.
 */
export async function speakBellaNeural(rawText: string): Promise<void> {
  if (!rawText.trim()) return;
  stopBellaAudio();

  const reqId = ++requestCounter;
  activeRequestId = reqId;

  const { ctx, gain } = getAudioContext();
  gain.gain.cancelScheduledValues(ctx.currentTime);
  gain.gain.setValueAtTime(1.0, ctx.currentTime);

  // TIER 1: Instant < 25ms Studio-Mastered MP3 lookup!
  const normKey = normalizePortugueseForTts(rawText).toLowerCase();
  const hashKey = await sha1Hex14(normKey);
  const manifest = await getStudioManifest();
  const studioEntry = manifest[hashKey];

  if (studioEntry) {
    try {
      const mp3Res = await fetch(resolveAssetUrl(studioEntry.file));
      if (mp3Res.ok && activeRequestId === reqId) {
        const arrBuf = await mp3Res.arrayBuffer();
        const audioBuf = await ctx.decodeAudioData(arrBuf);
        if (activeRequestId !== reqId) return;

        const src = ctx.createBufferSource();
        src.buffer = audioBuf;
        src.connect(gain);
        activeSources.push(src);

        playStartedAtMs = Date.now();
        totalScheduledDurationMs = audioBuf.duration * 1000;
        onSpeakingChangeCb?.(true);

        src.onended = () => {
          activeSources = activeSources.filter((x) => x !== src);
          if (activeSources.length === 0 && activeRequestId === reqId) {
            onSpeakingChangeCb?.(false);
          }
        };
        src.start();
        return;
      }
    } catch {
      // Proceed to Tier 2 live neural synthesis
    }
  }

  // TIER 2A: Local Node Server Warm Kokoro-82M Endpoint (/api/voice/tts)
  const mode = await detectRuntimeMode();
  if (mode === 'server') {
    notifyState({
      state: 'synthesizing',
      detail: 'Bella gerando voz neural (Kokoro-82M local)...',
      progress: 100,
    });
    const res = await fetch('/api/voice/tts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: rawText }),
    });
    notifyState({
      state: 'neural-ready',
      detail: 'Bella Neural ativa (Kokoro-82M · zero API)',
      progress: 100,
    });
    if (!res.ok || activeRequestId !== reqId) return;

    const wavArr = await res.arrayBuffer();
    const audioBuf = await ctx.decodeAudioData(wavArr);
    if (activeRequestId !== reqId) return;

    const src = ctx.createBufferSource();
    src.buffer = audioBuf;
    src.connect(gain);
    activeSources.push(src);

    playStartedAtMs = Date.now();
    totalScheduledDurationMs = audioBuf.duration * 1000;
    onSpeakingChangeCb?.(true);

    src.onended = () => {
      activeSources = activeSources.filter((x) => x !== src);
      if (activeSources.length === 0 && activeRequestId === reqId) {
        onSpeakingChangeCb?.(false);
      }
    };
    src.start();
    return;
  }

  // TIER 2B: Portable Browser Web Worker (WebGPU / WASM Kokoro-82M sentence-streaming!)
  const worker = ensureBrowserWorker();
  let scheduledTime = ctx.currentTime;
  let accumDurationMs = 0;

  worker.onmessage = (ev: MessageEvent) => {
    const data = ev.data as {
      type: 'status' | 'chunk' | 'error';
      state?: string;
      device?: string;
      progress?: number;
      requestId?: number;
      isLast?: boolean;
      sampleRate?: number;
      pcm?: Float32Array;
    };

    if (data.type === 'status') {
      if (data.state === 'loading') {
        notifyState({
          state: 'loading-neural-worker',
          detail: `Carregando modelo neural Bella (${data.device?.toUpperCase()}) ${data.progress ?? 0}%`,
          progress: data.progress ?? 10,
        });
      } else if (data.state === 'ready') {
        notifyState({
          state: 'neural-ready',
          detail: `Bella Neural pronta (${data.device?.toUpperCase()} · zero API)`,
          progress: 100,
        });
      }
      return;
    }

    if (data.type === 'chunk' && data.requestId === reqId && data.pcm) {
      const pcm = data.pcm;
      // Soft peak normalization per chunk
      let maxAbs = 0.01;
      for (let i = 0; i < pcm.length; i++) {
        const a = Math.abs(pcm[i]!);
        if (a > maxAbs) maxAbs = a;
      }
      const normFactor = Math.min(2.2, 0.86 / maxAbs);
      const audioBuf = ctx.createBuffer(1, pcm.length, data.sampleRate ?? 24000);
      const chan = audioBuf.getChannelData(0);
      for (let i = 0; i < pcm.length; i++) {
        chan[i] = Math.max(-1, Math.min(1, pcm[i]! * normFactor));
      }

      const src = ctx.createBufferSource();
      src.buffer = audioBuf;
      src.connect(gain);
      activeSources.push(src);

      const startAt = Math.max(ctx.currentTime + 0.02, scheduledTime);
      if (activeSources.length === 1) {
        playStartedAtMs = Date.now();
        onSpeakingChangeCb?.(true);
      }
      scheduledTime = startAt + audioBuf.duration + 0.12;
      accumDurationMs += (audioBuf.duration + 0.12) * 1000;
      totalScheduledDurationMs = accumDurationMs;

      src.onended = () => {
        activeSources = activeSources.filter((x) => x !== src);
        if (activeSources.length === 0 && data.isLast && activeRequestId === reqId) {
          onSpeakingChangeCb?.(false);
          notifyState({
            state: 'neural-ready',
            detail: 'Bella Neural ativa (Zero API)',
            progress: 100,
          });
        }
      };

      src.start(startAt);
    }
  };

  notifyState({
    state: 'synthesizing',
    detail: 'Bella sintetizando resposta neural...',
    progress: 100,
  });

  worker.postMessage({
    type: 'synthesize',
    requestId: reqId,
    text: rawText,
    voiceBinUrl: resolveAssetUrl('voices/bella_signature.bin'),
  });
}
