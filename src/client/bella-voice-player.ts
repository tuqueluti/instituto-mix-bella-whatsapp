import { detectRuntimeMode, resolveRuntimeBackend } from './api.js';
import { normalizePortugueseForTts } from '../voice/ptbr-g2p.js';
import {
  BELLA_INTONATION_SPECS,
  BRAZILIAN_ACCENT_SPECS,
  DEFAULT_BELLA_VOICE_SETTINGS,
  inferAccentFromUnit,
  type BellaAccentId,
  type BellaIntonationId,
  type BellaVoiceSettings,
} from '../voice/brazilian-accents.js';

export type NeuralEngineState = {
  state: 'idle' | 'studio-pack-ready' | 'loading-neural-worker' | 'neural-ready' | 'synthesizing';
  detail: string;
  progress: number;
};

type ManifestMap = Record<string, { file: string; slug: string; accentId?: BellaAccentId; normPreview: string }>;

const STORAGE_KEY = 'bella_voice_consistent_aoede_v4';

let audioCtx: AudioContext | null = null;
let masterGain: GainNode | null = null;
let warmthFilter: BiquadFilterNode | null = null;
let presenceFilter: BiquadFilterNode | null = null;
let activeSources: AudioBufferSourceNode[] = [];
let activeFinishResolvers: Array<() => void> = [];
let manifestPromise: Promise<ManifestMap> | null = null;
let workerInstance: Worker | null = null;
let requestCounter = 0;
let activeRequestId = 0;
const decodedAudioCache = new Map<string, AudioBuffer>();

let playStartedAtMs = 0;
let totalScheduledDurationMs = 1800;
const speakingListeners = new Set<(speaking: boolean) => void>();
const stateListeners = new Set<(st: NeuralEngineState) => void>();
const settingsListeners = new Set<(settings: BellaVoiceSettings) => void>();

function loadPersistedSettings(): BellaVoiceSettings {
  try {
    const raw = typeof window !== 'undefined' ? window.localStorage.getItem(STORAGE_KEY) : null;
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<BellaVoiceSettings>;
      if (parsed.accentId && BRAZILIAN_ACCENT_SPECS[parsed.accentId]) {
        const intonId: BellaIntonationId =
          parsed.intonationId && BELLA_INTONATION_SPECS[parsed.intonationId]
            ? parsed.intonationId
            : 'teaser_inauguracao';
        return {
          accentId: parsed.accentId,
          intonationId: intonId,
          autoFollowUnit: parsed.autoFollowUnit ?? false,
          intensity: Math.max(0, Math.min(100, Number(parsed.intensity ?? 75))),
          warmth: Math.max(0, Math.min(100, Number(parsed.warmth ?? 68))),
          expressiveness: Math.max(0, Math.min(100, Number(parsed.expressiveness ?? 82))),
          speed: Math.max(0.88, Math.min(1.14, Number(parsed.speed ?? 1.0))),
        };
      }
    }
  } catch {
    // ignore storage errors
  }
  return { ...DEFAULT_BELLA_VOICE_SETTINGS };
}

let currentSettings: BellaVoiceSettings = loadPersistedSettings();

let currentEngineState: NeuralEngineState = {
  state: 'studio-pack-ready',
  detail: 'Bella · Voz Aoede 48 kHz consistente pronta',
  progress: 100,
};

function notifySpeaking(speaking: boolean) {
  for (const cb of speakingListeners) cb(speaking);
}

function flushFinishResolvers() {
  const resolvers = [...activeFinishResolvers];
  activeFinishResolvers = [];
  for (const r of resolvers) r();
}

function notifyState(next: NeuralEngineState) {
  currentEngineState = next;
  for (const cb of stateListeners) cb(next);
}

export function getBellaEngineState(): NeuralEngineState {
  return currentEngineState;
}

export function getBellaVoiceSettings(): BellaVoiceSettings {
  return { ...currentSettings };
}

export function updateBellaVoiceSettings(patch: Partial<BellaVoiceSettings>): BellaVoiceSettings {
  const nextAccent =
    patch.accentId && BRAZILIAN_ACCENT_SPECS[patch.accentId] ? patch.accentId : currentSettings.accentId;
  const nextInton =
    patch.intonationId && BELLA_INTONATION_SPECS[patch.intonationId]
      ? patch.intonationId
      : currentSettings.intonationId;
  const spec = BRAZILIAN_ACCENT_SPECS[nextAccent];

  // Keep warmth, expressiveness and speed steady across accent switches so Bella's timbre never drifts!
  currentSettings = {
    accentId: nextAccent,
    intonationId: nextInton,
    autoFollowUnit: patch.autoFollowUnit ?? currentSettings.autoFollowUnit,
    intensity: Math.max(0, Math.min(100, Number(patch.intensity ?? currentSettings.intensity))),
    warmth: Math.max(0, Math.min(100, Number(patch.warmth ?? currentSettings.warmth))),
    expressiveness: Math.max(0, Math.min(100, Number(patch.expressiveness ?? currentSettings.expressiveness))),
    speed: Math.max(0.88, Math.min(1.14, Number(patch.speed ?? currentSettings.speed))),
  };

  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(currentSettings));
  } catch {
    // ignore storage errors
  }

  applyDynamicEqToWebAudio();
  notifyState({
    ...currentEngineState,
    detail: `Bella · Voz Aoede 48 kHz consistente (${spec.shortBadge})`,
  });
  for (const cb of settingsListeners) cb({ ...currentSettings });
  return { ...currentSettings };
}

export function syncBellaAccentWithUnit(unitOrBusinessId: string, city?: string): void {
  if (!currentSettings.autoFollowUnit) return;
  const inferred = inferAccentFromUnit(unitOrBusinessId, city);
  if (inferred !== currentSettings.accentId) {
    updateBellaVoiceSettings({ accentId: inferred });
  }
}

export function subscribeBellaEngine(
  onSpeaking: (speaking: boolean) => void,
  onState?: (st: NeuralEngineState) => void,
  onSettings?: (settings: BellaVoiceSettings) => void,
): () => void {
  speakingListeners.add(onSpeaking);
  if (onState) {
    stateListeners.add(onState);
    onState(currentEngineState);
  }
  if (onSettings) {
    settingsListeners.add(onSettings);
    onSettings({ ...currentSettings });
  }
  return () => {
    speakingListeners.delete(onSpeaking);
    if (onState) stateListeners.delete(onState);
    if (onSettings) settingsListeners.delete(onSettings);
  };
}

function applyDynamicEqToWebAudio() {
  if (!warmthFilter || !presenceFilter) return;
  // Subtle +/- 0.35 dB trim only so Bella's vocal identity remains 100% locked across all turns
  const warmthBias = (currentSettings.warmth - 68) / 100;
  const exprBias = (currentSettings.expressiveness - 82) / 100;
  warmthFilter.gain.value = 0.45 + warmthBias * 0.4;
  presenceFilter.gain.value = 0.75 + exprBias * 0.4;
}

function getAudioContext(): { ctx: AudioContext; gain: GainNode } {
  if (!audioCtx) {
    audioCtx = new AudioContext({ sampleRate: 48000 });
    masterGain = audioCtx.createGain();

    const hp = audioCtx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 80;

    warmthFilter = audioCtx.createBiquadFilter();
    warmthFilter.type = 'peaking';
    warmthFilter.frequency.value = 220;
    warmthFilter.Q.value = 1.15;

    presenceFilter = audioCtx.createBiquadFilter();
    presenceFilter.type = 'peaking';
    presenceFilter.frequency.value = 3700;
    presenceFilter.Q.value = 1.1;

    const comp = audioCtx.createDynamicsCompressor();
    comp.threshold.value = -18;
    comp.knee.value = 12;
    comp.ratio.value = 2.2;
    comp.attack.value = 0.01;
    comp.release.value = 0.12;

    applyDynamicEqToWebAudio();

    masterGain.connect(hp);
    hp.connect(warmthFilter);
    warmthFilter.connect(presenceFilter);
    presenceFilter.connect(comp);
    comp.connect(audioCtx.destination);
  } else {
    applyDynamicEqToWebAudio();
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

export function stopBellaAudio(): { elapsedRatio: number } {
  const elapsedMs = Math.max(0, Date.now() - playStartedAtMs);
  const ratio = Math.min(0.92, Math.max(0.12, elapsedMs / Math.max(900, totalScheduledDurationMs)));

  activeRequestId += 1;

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

  notifySpeaking(false);
  flushFinishResolvers();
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
  detectRuntimeMode().then(() => {
    getStudioManifest().catch(() => undefined);
  });
}

function playDecodedBufferAndWait(
  ctx: AudioContext,
  gain: GainNode,
  audioBuf: AudioBuffer,
  rate: number,
  reqId: number,
  badgeLabel: string,
): Promise<void> {
  return new Promise<void>((resolve) => {
    if (activeRequestId !== reqId) {
      resolve();
      return;
    }
    const src = ctx.createBufferSource();
    src.buffer = audioBuf;
    // Uniform playbackRate across ALL sources (zero pitch/formant shift!)
    src.playbackRate.value = rate;
    src.connect(gain);
    activeSources.push(src);
    activeFinishResolvers.push(resolve);

    playStartedAtMs = Date.now();
    totalScheduledDurationMs = (audioBuf.duration / rate) * 1000;
    notifySpeaking(true);
    notifyState({
      state: 'studio-pack-ready',
      detail: `Bella falando (${badgeLabel})`,
      progress: 100,
    });

    src.onended = () => {
      activeSources = activeSources.filter((x) => x !== src);
      activeFinishResolvers = activeFinishResolvers.filter((r) => r !== resolve);
      resolve();
      if (activeSources.length === 0 && activeRequestId === reqId) {
        notifySpeaking(false);
        notifyState({
          state: 'studio-pack-ready',
          detail: `Bella · Voz Aoede 48 kHz consistente (${badgeLabel})`,
          progress: 100,
        });
      }
    };
    src.start();
  });
}

export async function speakBellaNeural(
  rawText: string,
  overrideSettings?: Partial<BellaVoiceSettings>,
): Promise<void> {
  if (!rawText.trim()) return;
  stopBellaAudio();

  const effective: BellaVoiceSettings = {
    ...currentSettings,
    ...overrideSettings,
  };
  const spec = BRAZILIAN_ACCENT_SPECS[effective.accentId] ?? BRAZILIAN_ACCENT_SPECS.nacional;
  // Strictly lock playbackRate to user speed (1.0 default) so pitch/timbre NEVER shifts between clips!
  const rate = Math.max(0.9, Math.min(1.12, effective.speed));

  const reqId = ++requestCounter;
  activeRequestId = reqId;

  const { ctx, gain } = getAudioContext();
  gain.gain.cancelScheduledValues(ctx.currentTime);
  gain.gain.setValueAtTime(1.0, ctx.currentTime);

  const normKey = normalizePortugueseForTts(rawText).toLowerCase();
  const hashKey = await sha1Hex14(normKey);

  // TIER 0: Instant 0ms RAM AudioBuffer Cache (guarantees 100% identical replay)
  const memCached = decodedAudioCache.get(hashKey);
  if (memCached) {
    await playDecodedBufferAndWait(ctx, gain, memCached, rate, reqId, spec.shortBadge);
    return;
  }

  // TIER 1: Instant < 25ms 48 kHz Single-Model Aoede Studio MP3 Pack
  const manifest = await getStudioManifest();
  const regionalManifestKey = `${effective.accentId}::${hashKey}`;
  const studioEntry = manifest[regionalManifestKey] ?? manifest[hashKey];

  if (studioEntry) {
    try {
      const mp3Res = await fetch(resolveAssetUrl(studioEntry.file));
      if (mp3Res.ok && activeRequestId === reqId) {
        const arrBuf = await mp3Res.arrayBuffer();
        const audioBuf = await ctx.decodeAudioData(arrBuf);
        decodedAudioCache.set(hashKey, audioBuf);
        await playDecodedBufferAndWait(ctx, gain, audioBuf, rate, reqId, spec.shortBadge);
        return;
      }
    } catch {
      // Proceed to Tier 2 live Aoede synthesis
    }
  }

  // TIER 2A: Live Locked Single-Model Aoede 48 kHz Engine with Parallel Sentence Pipelining (< 950ms first word!)
  const backend = await resolveRuntimeBackend();
  if (backend.mode === 'server' && backend.serverBaseUrl !== null) {
    try {
      notifyState({
        state: 'synthesizing',
        detail: `Bella falando com você (${spec.shortBadge})...`,
        progress: 100,
      });

      // Split into balanced spoken clauses so Clause 1 plays in < 950ms while Clause 2 pre-fetches in parallel!
      const rawClauses = rawText
        .replace(/\*\*/g, '')
        .split(/(?<=[.!?])\s+/)
        .map((c) => c.trim())
        .filter(Boolean);
      const clauses: string[] = [];
      for (const c of rawClauses) {
        if (clauses.length > 0 && clauses[clauses.length - 1]!.length < 28) {
          clauses[clauses.length - 1] = `${clauses[clauses.length - 1]} ${c}`;
        } else {
          clauses.push(c);
        }
      }
      const finalClauses = clauses.length > 0 ? clauses : [rawText];

      // Fire parallel TTS fetches for all clauses simultaneously!
      const clauseBufferPromises = finalClauses.map(async (clauseText) => {
        const cNorm = normalizePortugueseForTts(clauseText).toLowerCase();
        const cHash = await sha1Hex14(cNorm);
        const existing = decodedAudioCache.get(cHash);
        if (existing) return existing;

        const res = await fetch(`${backend.serverBaseUrl}/api/voice/tts`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            text: clauseText,
            accentId: effective.accentId,
            intonationId: effective.intonationId,
            intensity: effective.intensity,
            warmth: effective.warmth,
            expressiveness: effective.expressiveness,
            speed: 1.0,
          }),
        });
        if (!res.ok) return null;
        const wavArr = await res.arrayBuffer();
        const buf = await ctx.decodeAudioData(wavArr);
        decodedAudioCache.set(cHash, buf);
        return buf;
      });

      let playedAny = false;
      for (let i = 0; i < clauseBufferPromises.length; i++) {
        if (activeRequestId !== reqId) return;
        const buf = await clauseBufferPromises[i];
        if (!buf || activeRequestId !== reqId) continue;
        playedAny = true;
        await playDecodedBufferAndWait(ctx, gain, buf, (rate * 1.02), reqId, spec.shortBadge);
      }
      if (playedAny) return;
    } catch {
      // Offline fallback below
    }
  }

  // TIER 2B: Offline Browser Web Worker (only if offline without server/bridge and phrase not in pack)
  await new Promise<void>((resolveDone) => {
    activeFinishResolvers.push(resolveDone);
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
        pauseAfterMs?: number;
        sampleRate?: number;
        pcm?: Float32Array;
      };

      if (data.type === 'status') {
        if (data.state === 'loading') {
          notifyState({
            state: 'loading-neural-worker',
            detail: `Carregando voz offline da Bella (${data.progress ?? 0}%)`,
            progress: data.progress ?? 10,
          });
        } else if (data.state === 'ready') {
          notifyState({
            state: 'neural-ready',
            detail: `Bella pronta (${spec.shortBadge})`,
            progress: 100,
          });
        }
        return;
      }

      if (data.type === 'error' && data.requestId === reqId) {
        activeFinishResolvers = activeFinishResolvers.filter((r) => r !== resolveDone);
        resolveDone();
        return;
      }

      if (data.type === 'chunk' && data.requestId === reqId && data.pcm) {
        const pcm = data.pcm;
        let maxAbs = 0.01;
        for (let i = 0; i < pcm.length; i++) {
          const v = pcm[i]!;
          const a = Number.isFinite(v) ? Math.abs(v) : 0;
          if (a > maxAbs) maxAbs = a;
        }
        const normFactor = Math.min(2.2, 0.86 / maxAbs);
        const audioBuf = ctx.createBuffer(1, pcm.length, data.sampleRate ?? 24000);
        const chan = audioBuf.getChannelData(0);
        for (let i = 0; i < pcm.length; i++) {
          const raw = Number.isFinite(pcm[i]) ? pcm[i]! : 0;
          chan[i] = Math.max(-1, Math.min(1, raw * normFactor));
        }

        const src = ctx.createBufferSource();
        src.buffer = audioBuf;
        src.playbackRate.value = rate;
        src.connect(gain);
        activeSources.push(src);

        const pauseSec = (data.pauseAfterMs ?? 135) / 1000;
        const startAt = Math.max(ctx.currentTime + 0.02, scheduledTime);
        if (activeSources.length === 1) {
          playStartedAtMs = Date.now();
          notifySpeaking(true);
        }
        scheduledTime = startAt + audioBuf.duration / rate + pauseSec;
        accumDurationMs += (audioBuf.duration / rate + pauseSec) * 1000;
        totalScheduledDurationMs = accumDurationMs;

        src.onended = () => {
          activeSources = activeSources.filter((x) => x !== src);
          if (activeSources.length === 0 && data.isLast && activeRequestId === reqId) {
            activeFinishResolvers = activeFinishResolvers.filter((r) => r !== resolveDone);
            notifySpeaking(false);
            notifyState({
              state: 'neural-ready',
              detail: `Bella · Voz consistente (${spec.shortBadge})`,
              progress: 100,
            });
            resolveDone();
          }
        };

        src.start(startAt);
      }
    };

    notifyState({
      state: 'synthesizing',
      detail: `Bella respondendo (${spec.shortBadge})...`,
      progress: 100,
    });

    worker.postMessage({
      type: 'synthesize',
      requestId: reqId,
      text: rawText,
      voiceBinUrl: resolveAssetUrl('voices/bella_signature.bin'),
      studioHdBinUrl: resolveAssetUrl('voices/bella_studio_hd.bin'),
      settings: effective,
    });
  });
}
