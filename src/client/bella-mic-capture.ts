import { resolveRuntimeBackend } from './api.js';

export interface MicSessionCallbacks {
  onLevel: (level01: number, isSpeakingNow: boolean) => void;
  onTranscribing: (transcribing: boolean) => void;
  onUtteranceTranscribed: (transcript: string) => void;
  onError?: (message: string) => void;
}

export interface ContinuousMicController {
  stop(): void;
  flushNow(): void;
  setAssistantSpeaking(speaking: boolean): void;
}

function pickSupportedMimeType(): string {
  if (typeof MediaRecorder === 'undefined') return 'audio/webm';
  for (const candidate of [
    'audio/webm;codecs=opus',
    'audio/webm',
    'audio/mp4',
    'audio/ogg;codecs=opus',
  ]) {
    if (MediaRecorder.isTypeSupported(candidate)) return candidate;
  }
  return '';
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const str = typeof reader.result === 'string' ? reader.result : '';
      const commaIdx = str.indexOf(',');
      resolve(commaIdx >= 0 ? str.slice(commaIdx + 1) : str);
    };
    reader.onerror = () => reject(new Error('Falha ao ler áudio gravado'));
    reader.readAsDataURL(blob);
  });
}

export async function startContinuousBellaMic(
  callbacks: MicSessionCallbacks,
  options: { singleShot?: boolean } = {},
): Promise<ContinuousMicController> {
  if (!navigator.mediaDevices?.getUserMedia) {
    throw new Error('Navegador sem suporte a captação de microfone (getUserMedia).');
  }

  const stream = await navigator.mediaDevices.getUserMedia({
    audio: {
      echoCancellation: true,
      noiseSuppression: true,
      autoGainControl: true,
      channelCount: 1,
    },
  });

  const mimeType = pickSupportedMimeType();
  const meterCtx = new AudioContext();
  if (meterCtx.state === 'suspended') {
    await meterCtx.resume().catch(() => undefined);
  }

  const source = meterCtx.createMediaStreamSource(stream);
  // Gentle pre-gain + highpass so quiet laptop/headset mics are captured clearly!
  const hp = meterCtx.createBiquadFilter();
  hp.type = 'highpass';
  hp.frequency.value = 85;
  const analyser = meterCtx.createAnalyser();
  analyser.fftSize = 1024;
  analyser.smoothingTimeConstant = 0.35;
  source.connect(hp);
  hp.connect(analyser);

  const pcmBuf = new Float32Array(analyser.fftSize);
  let streamClosed = false;
  let cancelled = false;
  let assistantSpeaking = false;
  let cooldownUntilMs = 0;
  let speechDetectedInSegment = false;
  let speechStartMs = 0;
  let lastAboveThresholdMs = 0;
  let voicedFramesCount = 0;
  let peakRmsInSegment = 0;
  let segmentOpenedAtMs = Date.now();
  let noiseFloor = 0.009;
  let activeRecorder: MediaRecorder | null = null;
  let activeChunks: BlobPart[] = [];
  let transcribingCount = 0;

  const backend = await resolveRuntimeBackend();

  const closeHardwareOnly = () => {
    if (streamClosed) return;
    streamClosed = true;
    window.clearInterval(meterTimer);
    callbacks.onLevel(0, false);
    for (const track of stream.getTracks()) {
      track.stop();
    }
    meterCtx.close().catch(() => undefined);
  };

  const submitAudioBlob = async (blob: Blob) => {
    if (cancelled || blob.size < 700) return;
    transcribingCount += 1;
    callbacks.onTranscribing(true);
    try {
      if (backend.mode === 'server' && backend.serverBaseUrl !== null) {
        const audioBase64 = await blobToBase64(blob);
        const res = await fetch(`${backend.serverBaseUrl}/api/voice/stt`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            audioBase64,
            mimeType: blob.type || mimeType || 'audio/webm',
          }),
        });
        if (res.ok) {
          const data = (await res.json()) as { transcript?: string };
          const txt = (data.transcript ?? '').trim();
          if (txt && !cancelled) {
            callbacks.onUtteranceTranscribed(txt);
          }
        }
      }
    } catch (err) {
      callbacks.onError?.(err instanceof Error ? err.message : 'Falha ao transcrever áudio');
    } finally {
      transcribingCount = Math.max(0, transcribingCount - 1);
      if (transcribingCount === 0) {
        callbacks.onTranscribing(false);
      }
    }
  };

  const openNextSegmentRecorder = () => {
    if (streamClosed || cancelled) return;
    activeChunks = [];
    speechDetectedInSegment = false;
    speechStartMs = 0;
    lastAboveThresholdMs = 0;
    voicedFramesCount = 0;
    peakRmsInSegment = 0;
    segmentOpenedAtMs = Date.now();

    const rec = mimeType
      ? new MediaRecorder(stream, { mimeType, audioBitsPerSecond: 32000 })
      : new MediaRecorder(stream);

    rec.ondataavailable = (ev) => {
      if (ev.data && ev.data.size > 0) {
        activeChunks.push(ev.data);
      }
    };

    const capturedRefChunks = activeChunks;
    rec.onstop = () => {
      if (cancelled) return;
      const validHumanSpeech =
        speechDetectedInSegment && voicedFramesCount >= 7 && peakRmsInSegment >= 0.026;
      if (validHumanSpeech && capturedRefChunks.length > 0) {
        const blob = new Blob(capturedRefChunks, { type: rec.mimeType || mimeType || 'audio/webm' });
        void submitAudioBlob(blob);
      }
      if (options.singleShot) {
        closeHardwareOnly();
      } else if (!streamClosed && !cancelled) {
        openNextSegmentRecorder();
      }
    };

    activeRecorder = rec;
    rec.start(140);
  };

  const finalizeCurrentSegment = (forceEvenIfShort = false) => {
    if (!activeRecorder || activeRecorder.state === 'inactive') return;
    if (forceEvenIfShort) {
      speechDetectedInSegment = true;
      voicedFramesCount = Math.max(voicedFramesCount, 8);
      peakRmsInSegment = Math.max(peakRmsInSegment, 0.035);
    }
    const toStop = activeRecorder;
    activeRecorder = null;
    try {
      toStop.stop();
    } catch {
      // ignore
    }
  };

  openNextSegmentRecorder();

  const meterTimer = window.setInterval(() => {
    if (streamClosed || cancelled) return;
    analyser.getFloatTimeDomainData(pcmBuf);
    let sumSq = 0;
    for (let i = 0; i < pcmBuf.length; i++) {
      const s = pcmBuf[i]!;
      sumSq += s * s;
    }
    const rms = Math.sqrt(sumSq / pcmBuf.length);
    const now = Date.now();

    // Ignore speaker reverb while Bella is speaking and for 450ms right after she stops!
    if (assistantSpeaking || now < cooldownUntilMs) {
      callbacks.onLevel(0.03, false);
      if (speechDetectedInSegment) {
        // Discard any echo picked up right as Bella started speaking
        speechDetectedInSegment = false;
        voicedFramesCount = 0;
        peakRmsInSegment = 0;
      }
      return;
    }

    if (!speechDetectedInSegment && rms < noiseFloor * 2.1) {
      noiseFloor = Math.max(0.004, Math.min(0.026, noiseFloor * 0.94 + rms * 0.06));
    }

    const threshold = Math.max(0.022, noiseFloor * 2.8);
    const visualLevel = Math.min(1, Math.pow(rms * 15, 0.72));
    const isAbove = rms >= threshold;

    if (isAbove) {
      if (!speechDetectedInSegment) {
        speechDetectedInSegment = true;
        speechStartMs = now;
      }
      voicedFramesCount += 1;
      if (rms > peakRmsInSegment) peakRmsInSegment = rms;
      lastAboveThresholdMs = now;
    }

    callbacks.onLevel(visualLevel, speechDetectedInSegment && voicedFramesCount >= 3);

    if (speechDetectedInSegment) {
      const spokenDurationMs = now - speechStartMs;
      const silenceElapsedMs = now - lastAboveThresholdMs;
      if ((spokenDurationMs >= 360 && silenceElapsedMs >= 580) || spokenDurationMs >= 14000) {
        finalizeCurrentSegment(false);
      }
    } else if (now - segmentOpenedAtMs >= 5000 && !options.singleShot) {
      finalizeCurrentSegment(false);
    }
  }, 35);

  const controller: ContinuousMicController = {
    stop() {
      cancelled = true;
      try {
        if (activeRecorder && activeRecorder.state !== 'inactive') {
          activeRecorder.onstop = null;
          activeRecorder.stop();
        }
      } catch {
        // ignore
      }
      closeHardwareOnly();
      callbacks.onTranscribing(false);
    },
    flushNow() {
      finalizeCurrentSegment(true);
    },
    setAssistantSpeaking(speaking: boolean) {
      if (assistantSpeaking && !speaking) {
        cooldownUntilMs = Date.now() + 450;
      }
      assistantSpeaking = speaking;
    },
  };

  return controller;
}
