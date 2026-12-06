import { forcePortableFallbackMode, resolveRuntimeBackend } from './api.js';
import {
  isBrowserWhisperReady,
  transcribeWithBrowserWhisper,
  warmupBrowserWhisperStt,
} from './bella-opensource-client.js';

export interface MicSessionCallbacks {
  onLevel: (level01: number, isSpeakingNow: boolean) => void;
  onTranscribing: (transcribing: boolean) => void;
  onUtteranceTranscribed: (transcript: string) => void;
  onLivePreview?: (interimTranscript: string) => void;
  onError?: (message: string) => void;
}

export interface ContinuousMicController {
  stop(): void;
  flushNow(): void;
  setAssistantSpeaking(speaking: boolean): void;
}

function downsampleTo16k(input: Float32Array, inputSampleRate: number): Float32Array {
  if (inputSampleRate === 16000) return new Float32Array(input);
  const ratio = inputSampleRate / 16000;
  const outLength = Math.max(1, Math.round(input.length / ratio));
  const out = new Float32Array(outLength);
  for (let i = 0; i < outLength; i++) {
    const start = Math.floor(i * ratio);
    const end = Math.min(input.length, Math.ceil((i + 1) * ratio));
    let sum = 0;
    let count = 0;
    for (let j = start; j < end; j++) {
      sum += input[j]!;
      count += 1;
    }
    out[i] = count > 0 ? sum / count : (input[Math.min(input.length - 1, start)] ?? 0);
  }
  return out;
}

function concatFloat32(chunks: Float32Array[]): Float32Array {
  let total = 0;
  for (const c of chunks) total += c.length;
  const out = new Float32Array(total);
  let offset = 0;
  for (const c of chunks) {
    out.set(c, offset);
    offset += c.length;
  }
  return out;
}

function encodeWav16kBase64(samples: Float32Array): string {
  const numSamples = samples.length;
  const buffer = new ArrayBuffer(44 + numSamples * 2);
  const view = new DataView(buffer);

  const writeStr = (off: number, s: string) => {
    for (let i = 0; i < s.length; i++) view.setUint8(off + i, s.charCodeAt(i));
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + numSamples * 2, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, 16000, true);
  view.setUint32(28, 32000, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, numSamples * 2, true);

  let offset = 44;
  for (let i = 0; i < numSamples; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]!));
    view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7fff, true);
    offset += 2;
  }

  const bytes = new Uint8Array(buffer);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function normalizeForDedup(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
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

  const meterCtx = new AudioContext();
  if (meterCtx.state === 'suspended') {
    await meterCtx.resume().catch(() => undefined);
  }

  const source = meterCtx.createMediaStreamSource(stream);
  const hp = meterCtx.createBiquadFilter();
  hp.type = 'highpass';
  hp.frequency.value = 85;
  const analyser = meterCtx.createAnalyser();
  analyser.fftSize = 1024;
  analyser.smoothingTimeConstant = 0.35;

  const scriptProc = meterCtx.createScriptProcessor(4096, 1, 1);
  const silentSink = meterCtx.createGain();
  silentSink.gain.value = 0;

  source.connect(hp);
  hp.connect(analyser);
  hp.connect(scriptProc);
  scriptProc.connect(silentSink);
  silentSink.connect(meterCtx.destination);

  const pcmTimeBuf = new Float32Array(analyser.fftSize);
  let streamClosed = false;
  let cancelled = false;
  let assistantSpeaking = false;
  let cooldownUntilMs = 0;

  let pcmChunks16k: Float32Array[] = [];
  let speechDetectedInSegment = false;
  let speechStartMs = 0;
  let lastAboveThresholdMs = 0;
  let voicedFramesCount = 0;
  let peakRmsInSegment = 0;
  let noiseFloor = 0.008;

  let fallbackBusy = false;
  let lastDeliveredNorm = '';
  let lastDeliveredAtMs = 0;

  // Layer 1: Native Streaming pt-BR SpeechRecognition (when working, completely disables duplicate PCM fallback!)
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const SpeechRecCtor = typeof window !== 'undefined' ? ((window as any).SpeechRecognition || (window as any).webkitSpeechRecognition) : null;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let recognition: any = null;
  let recognitionActive = false;
  let speechRecProvenWorking = false;
  let speechRecErrored = false;
  let pendingInterimText = '';
  let interimCommitTimer: number | null = null;
  let recognitionRestartTimer: number | null = null;

  let backend = await resolveRuntimeBackend();
  if (backend.mode === 'browser-portable' || backend.serverBaseUrl === null) {
    warmupBrowserWhisperStt();
  }

  const resetSegmentBuffer = () => {
    pcmChunks16k = [];
    speechDetectedInSegment = false;
    speechStartMs = 0;
    lastAboveThresholdMs = 0;
    voicedFramesCount = 0;
    peakRmsInSegment = 0;
  };

  const closeHardwareOnly = () => {
    if (streamClosed) return;
    streamClosed = true;
    window.clearInterval(meterTimer);
    if (interimCommitTimer !== null) window.clearTimeout(interimCommitTimer);
    if (recognitionRestartTimer !== null) window.clearTimeout(recognitionRestartTimer);
    callbacks.onLevel(0, false);
    callbacks.onLivePreview?.('');
    if (recognition) {
      try {
        recognition.onend = null;
        recognition.onresult = null;
        recognition.onerror = null;
        recognition.abort();
      } catch {
        // ignore
      }
      recognition = null;
    }
    try {
      scriptProc.onaudioprocess = null;
      scriptProc.disconnect();
      silentSink.disconnect();
      hp.disconnect();
      source.disconnect();
    } catch {
      // ignore
    }
    for (const track of stream.getTracks()) {
      track.stop();
    }
    meterCtx.close().catch(() => undefined);
  };

  const deliverUtterance = (rawText: string) => {
    if (cancelled) return;
    const cleaned = rawText.replace(/\s+/g, ' ').trim();
    if (cleaned.length < 2) return;

    const norm = normalizeForDedup(cleaned);
    if (!norm) return;
    const now = Date.now();

    // Prevent prefix/continuation duplicate triggers (e.g. "ensinam no" followed 200ms later by "ensinam no curso")
    if (
      lastDeliveredNorm &&
      now - lastDeliveredAtMs < 4000 &&
      (norm === lastDeliveredNorm ||
        norm.startsWith(lastDeliveredNorm) ||
        lastDeliveredNorm.startsWith(norm))
    ) {
      return;
    }

    lastDeliveredNorm = norm;
    lastDeliveredAtMs = now;
    pendingInterimText = '';
    callbacks.onLivePreview?.('');
    resetSegmentBuffer();
    callbacks.onTranscribing(false);

    if (options.singleShot) {
      closeHardwareOnly();
    }
    callbacks.onUtteranceTranscribed(cleaned);
  };

  const scheduleInterimSafetyCommit = () => {
    if (interimCommitTimer !== null) {
      window.clearTimeout(interimCommitTimer);
    }
    // Wait 1400ms after last speech result AND ensure user is actually silent on mic before forcing interim commit!
    interimCommitTimer = window.setTimeout(() => {
      interimCommitTimer = null;
      if (cancelled || assistantSpeaking || !pendingInterimText.trim()) return;
      if (Date.now() - lastAboveThresholdMs < 550) {
        // User is still actively talking; wait a little longer so we never chop the end of their sentence!
        scheduleInterimSafetyCommit();
        return;
      }
      const toSend = pendingInterimText.trim();
      pendingInterimText = '';
      deliverUtterance(toSend);
      if (recognition && !options.singleShot && !streamClosed) {
        try {
          recognition.abort();
        } catch {
          // onend will restart cleanly
        }
      }
    }, 1400);
  };

  const safeStartRecognition = () => {
    if (!SpeechRecCtor || cancelled || streamClosed || assistantSpeaking || recognitionActive) return;
    if (Date.now() < cooldownUntilMs) return;
    try {
      if (!recognition) {
        recognition = new SpeechRecCtor();
        recognition.lang = 'pt-BR';
        recognition.continuous = !options.singleShot;
        recognition.interimResults = true;
        recognition.maxAlternatives = 1;

        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        recognition.onresult = (event: any) => {
          if (cancelled || assistantSpeaking || Date.now() < cooldownUntilMs) return;
          speechRecProvenWorking = true;
          speechRecErrored = false;

          let finalTranscript = '';
          let interimTranscript = '';
          for (let i = event.resultIndex; i < event.results.length; i++) {
            const res = event.results[i];
            const piece = String(res?.[0]?.transcript ?? '');
            if (res?.isFinal) {
              finalTranscript += ` ${piece}`;
            } else {
              interimTranscript += ` ${piece}`;
            }
          }

          if (interimCommitTimer !== null) {
            window.clearTimeout(interimCommitTimer);
            interimCommitTimer = null;
          }

          const cleanFinal = finalTranscript.replace(/\s+/g, ' ').trim();
          const cleanInterim = interimTranscript.replace(/\s+/g, ' ').trim();

          if (cleanFinal) {
            deliverUtterance(cleanFinal);
            return;
          }

          if (cleanInterim) {
            pendingInterimText = cleanInterim;
            callbacks.onLivePreview?.(cleanInterim);
            scheduleInterimSafetyCommit();
          }
        };

        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        recognition.onerror = (ev: any) => {
          recognitionActive = false;
          const errCode = String(ev?.error ?? '');
          if (errCode && errCode !== 'no-speech' && errCode !== 'aborted') {
            speechRecErrored = true;
          }
        };

        recognition.onend = () => {
          recognitionActive = false;
          if (!cancelled && !streamClosed && !assistantSpeaking && !options.singleShot) {
            recognitionRestartTimer = window.setTimeout(() => {
              safeStartRecognition();
            }, 220);
          }
        };
      }

      recognition.start();
      recognitionActive = true;
    } catch {
      recognitionActive = false;
      speechRecErrored = true;
    }
  };

  safeStartRecognition();

  scriptProc.onaudioprocess = (ev) => {
    if (streamClosed || cancelled || assistantSpeaking || Date.now() < cooldownUntilMs) return;
    // Skip buffering PCM if native SpeechRecognition is already proven active and error-free!
    if (speechRecProvenWorking && !speechRecErrored) return;
    const chan = ev.inputBuffer.getChannelData(0);
    if (speechDetectedInSegment || pcmChunks16k.length < 6) {
      if (pcmChunks16k.length > 65) pcmChunks16k.shift();
      pcmChunks16k.push(downsampleTo16k(chan, meterCtx.sampleRate));
    }
  };

  const runPcmFallbackTranscription = async (pcm16k: Float32Array) => {
    if (cancelled || fallbackBusy || pcm16k.length < 3200) return;
    if ((speechRecProvenWorking && !speechRecErrored) || pendingInterimText.trim()) return;
    if (Date.now() - lastDeliveredAtMs < 2500) return;

    fallbackBusy = true;
    callbacks.onTranscribing(true);
    try {
      backend = await resolveRuntimeBackend();

      if (backend.mode === 'server' && backend.serverBaseUrl !== null) {
        const audioBase64 = encodeWav16kBase64(pcm16k);
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), 4500);
        try {
          const res = await fetch(`${backend.serverBaseUrl}/api/voice/stt`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            signal: ctrl.signal,
            body: JSON.stringify({
              audioBase64,
              mimeType: 'audio/wav',
            }),
          });
          clearTimeout(timer);
          if (res.ok) {
            const data = (await res.json()) as { transcript?: string };
            const txt = (data.transcript ?? '').trim();
            if (txt && !cancelled) {
              deliverUtterance(txt);
            }
            return;
          }
        } catch {
          clearTimeout(timer);
          if (backend.serverBaseUrl !== '') {
            forcePortableFallbackMode();
          }
        }
      }

      if (!cancelled) {
        if (!isBrowserWhisperReady()) {
          warmupBrowserWhisperStt();
          return;
        }
        const txt = await transcribeWithBrowserWhisper(pcm16k, 5500);
        if (txt && !cancelled) {
          deliverUtterance(txt);
        }
      }
    } catch (err) {
      callbacks.onError?.(err instanceof Error ? err.message : 'Falha ao transcrever áudio');
    } finally {
      fallbackBusy = false;
      callbacks.onTranscribing(false);
      if (options.singleShot && !streamClosed) {
        closeHardwareOnly();
      }
    }
  };

  const finalizePcmSegment = (forceFlush = false) => {
    if (pendingInterimText.trim() && forceFlush) {
      const immediate = pendingInterimText.trim();
      pendingInterimText = '';
      if (interimCommitTimer !== null) {
        window.clearTimeout(interimCommitTimer);
        interimCommitTimer = null;
      }
      deliverUtterance(immediate);
      return;
    }

    // If native SpeechRecognition is proven working, let its own onresult(isFinal) deliver the complete sentence!
    if (speechRecProvenWorking && !speechRecErrored) {
      resetSegmentBuffer();
      return;
    }

    const validSpeech =
      forceFlush || (speechDetectedInSegment && voicedFramesCount >= 6 && peakRmsInSegment >= 0.020);
    const snapshot = validSpeech && pcmChunks16k.length > 0 ? concatFloat32(pcmChunks16k) : null;
    resetSegmentBuffer();

    if (snapshot && snapshot.length >= 3200) {
      const capturedAt = Date.now();
      window.setTimeout(() => {
        if (
          !cancelled &&
          !(speechRecProvenWorking && !speechRecErrored) &&
          lastDeliveredAtMs < capturedAt &&
          !pendingInterimText.trim()
        ) {
          void runPcmFallbackTranscription(snapshot);
        } else if (options.singleShot && !streamClosed) {
          closeHardwareOnly();
        }
      }, 450);
    } else if (options.singleShot) {
      closeHardwareOnly();
    }
  };

  const meterTimer = window.setInterval(() => {
    if (streamClosed || cancelled) return;
    analyser.getFloatTimeDomainData(pcmTimeBuf);
    let sumSq = 0;
    for (let i = 0; i < pcmTimeBuf.length; i++) {
      const s = pcmTimeBuf[i]!;
      sumSq += s * s;
    }
    const rms = Math.sqrt(sumSq / pcmTimeBuf.length);
    const now = Date.now();

    if (assistantSpeaking || now < cooldownUntilMs) {
      callbacks.onLevel(0.03, false);
      if (speechDetectedInSegment) {
        resetSegmentBuffer();
      }
      return;
    }

    if (!speechDetectedInSegment && rms < noiseFloor * 2.1) {
      noiseFloor = Math.max(0.004, Math.min(0.024, noiseFloor * 0.94 + rms * 0.06));
    }

    const threshold = Math.max(0.018, noiseFloor * 2.5);
    const visualLevel = Math.min(1, Math.pow(rms * 16, 0.72));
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

    callbacks.onLevel(
      visualLevel,
      (speechDetectedInSegment && voicedFramesCount >= 3) || Boolean(pendingInterimText),
    );

    if (speechDetectedInSegment) {
      const spokenDurationMs = now - speechStartMs;
      const silenceElapsedMs = now - lastAboveThresholdMs;
      if ((spokenDurationMs >= 360 && silenceElapsedMs >= 680) || spokenDurationMs >= 14000) {
        finalizePcmSegment(false);
      }
    }
  }, 35);

  const controller: ContinuousMicController = {
    stop() {
      cancelled = true;
      closeHardwareOnly();
      callbacks.onTranscribing(false);
    },
    flushNow() {
      finalizePcmSegment(true);
    },
    setAssistantSpeaking(speaking: boolean) {
      if (speaking && !assistantSpeaking) {
        pendingInterimText = '';
        callbacks.onLivePreview?.('');
        if (interimCommitTimer !== null) {
          window.clearTimeout(interimCommitTimer);
          interimCommitTimer = null;
        }
        if (recognition && recognitionActive) {
          try {
            recognition.abort();
          } catch {
            // ignore
          }
          recognitionActive = false;
        }
      } else if (assistantSpeaking && !speaking) {
        cooldownUntilMs = Date.now() + 380;
        if (!cancelled && !streamClosed && !options.singleShot) {
          if (recognitionRestartTimer !== null) window.clearTimeout(recognitionRestartTimer);
          recognitionRestartTimer = window.setTimeout(() => {
            safeStartRecognition();
          }, 400);
        }
      }
      assistantSpeaking = speaking;
    },
  };

  return controller;
}
