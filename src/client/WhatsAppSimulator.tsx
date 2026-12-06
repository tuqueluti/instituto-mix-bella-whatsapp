import React, { useEffect, useRef, useState } from 'react';
import {
  PhoneCall,
  PhoneOff,
  Send,
  Mic,
  MicOff,
  ShieldCheck,
  ShieldX,
  Volume2,
  VolumeX,
  Hand,
  Sparkles,
  Sliders,
  RotateCcw,
} from 'lucide-react';
import { apiFetch, resolveRuntimeBackend } from './api.js';
import {
  speakBellaNeural,
  stopBellaAudio,
  subscribeBellaEngine,
  warmupBellaNeuralWorkerInBackground,
  unlockBellaAudioGesture,
  getBellaEngineState,
  getBellaVoiceSettings,
  updateBellaVoiceSettings,
  syncBellaAccentWithUnit,
  type NeuralEngineState,
} from './bella-voice-player.js';
import { startContinuousBellaMic, type ContinuousMicController } from './bella-mic-capture.js';
import {
  getOpenSourceAiStatus,
  subscribeOpenSourceAiStatus,
  warmupBrowserQwenLlm,
  warmupBrowserWhisperStt,
  type OpenSourceAiStatus,
} from './bella-opensource-client.js';
import {
  BRAZILIAN_ACCENT_SPECS,
  MACRO_REGIONS_ORDER,
  listAccentsByMacroRegion,
  type BellaAccentId,
  type BellaVoiceSettings,
} from '../voice/brazilian-accents.js';

interface SimEntry {
  id: string;
  role: 'user' | 'bot' | 'event';
  modality: string;
  text: string;
  time: string;
}

interface SimulatorProps {
  operatorToken: string;
  units: Array<{
    id: string;
    name: string;
    city: string;
    business_number_id: string;
    display_phone: string;
  }>;
  onActivity: (conversationId?: string) => void;
  onOpenAccentStudio?: () => void;
}

const PRESETS = [
  { label: 'Oi, tudo bem?', text: 'Oi, tudo bem?', modality: 'text' as const },
  { label: '1. Bolo pra vender', text: 'quero aprender a fazer bolo pra vender', modality: 'text' as const },
  { label: 'Começo do zero?', text: 'mas eu nunca fiz bolo na vida, começo do zero?', modality: 'text' as const },
  { label: '2. Comparar pão + Criciúma', text: 'também pensei em fazer pão, moro em Criciúma', modality: 'text' as const },
  { label: 'Quanto tempo dura?', text: 'quanto tempo dura o curso e como funcionam as aulas práticas?', modality: 'text' as const },
  { label: '3. Me liga depois das quatro', text: 'quero Confeitaria mesmo, me liga depois das quatro', modality: 'audio_note' as const },
  { label: 'Mandar link por escrito', text: 'pode mandar por escrito?', modality: 'text' as const },
  { label: 'Quero uma pessoa', text: 'quero uma pessoa', modality: 'text' as const },
  { label: 'Não me ligue mais', text: 'não me ligue mais', modality: 'text' as const },
];

export const WhatsAppSimulator: React.FC<SimulatorProps> = ({
  operatorToken,
  units,
  onActivity,
  onOpenAccentStudio,
}) => {
  const [businessNumberId, setBusinessNumberId] = useState('bnum-criciuma');
  const [contactWaId, setContactWaId] = useState('5548999770011');
  const [contactName] = useState('Juliana');
  const [inputText, setInputText] = useState('');
  const [autoSpeakChat, setAutoSpeakChat] = useState(true);
  const [engineState, setEngineState] = useState<NeuralEngineState>(getBellaEngineState());
  const [voiceSettings, setVoiceSettings] = useState<BellaVoiceSettings>(getBellaVoiceSettings());
  const [openSourceAi, setOpenSourceAi] = useState<OpenSourceAiStatus>(getOpenSourceAiStatus());

  const [entries, setEntries] = useState<SimEntry[]>([
    {
      id: 'init-1',
      role: 'event',
      modality: 'Bella · Instituto Mix',
      text: 'Captação real de microfone com medidor de voz e resposta instantânea (< 1s): digite, grave um áudio ou clique em Ligar p/ Bella.',
      time: new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }),
    },
  ]);

  const wsRef = useRef<WebSocket | null>(null);
  const streamBoxRef = useRef<HTMLDivElement | null>(null);
  const callSessionRef = useRef<{
    mode: 'ws' | 'http-server' | 'portable';
    callId: string;
    externalCallId: string;
    conversationId: string | null;
    startedAtMs: number;
  } | null>(null);

  const [callActive, setCallActive] = useState(false);
  const [callMicEnabled, setCallMicEnabled] = useState(true);
  const [voiceNoteRecording, setVoiceNoteRecording] = useState(false);
  const [micLevel01, setMicLevel01] = useState(0);
  const [userSpeakingNow, setUserSpeakingNow] = useState(false);
  const [liveSpeechPreview, setLiveSpeechPreview] = useState('');
  const [sttTranscribing, setSttTranscribing] = useState(false);
  const [bellaThinking, setBellaThinking] = useState(false);
  const [assistantSpeaking, setAssistantSpeaking] = useState(false);
  const [lastSpokenFull, setLastSpokenFull] = useState('');
  const [lastCallTelemetry, setLastCallTelemetry] = useState<string | null>(null);

  const callActiveRef = useRef(false);
  const assistantSpeakingRef = useRef(false);
  const lastUserTurnRef = useRef<{ norm: string; atMs: number }>({ norm: '', atMs: 0 });
  const callMicCtrlRef = useRef<ContinuousMicController | null>(null);
  const voiceNoteCtrlRef = useRef<ContinuousMicController | null>(null);
  const sendTurnRef = useRef<(text: string, mod?: 'text' | 'audio_note') => Promise<void>>(async () => undefined);

  callActiveRef.current = callActive;
  assistantSpeakingRef.current = assistantSpeaking;

  useEffect(() => {
    const unsub = subscribeBellaEngine(
      (speaking) => {
        setAssistantSpeaking(speaking);
        callMicCtrlRef.current?.setAssistantSpeaking(speaking);
      },
      (st) => setEngineState(st),
      (nextSettings) => setVoiceSettings(nextSettings),
    );
    const unsubOs = subscribeOpenSourceAiStatus((st) => setOpenSourceAi(st));
    warmupBellaNeuralWorkerInBackground();
    return () => {
      unsub();
      unsubOs();
      stopBellaAudio();
      callMicCtrlRef.current?.stop();
      voiceNoteCtrlRef.current?.stop();
      wsRef.current?.close();
    };
  }, []);

  useEffect(() => {
    const selectedUnit = units.find((u) => u.business_number_id === businessNumberId);
    syncBellaAccentWithUnit(businessNumberId, selectedUnit?.city);
  }, [businessNumberId, units]);

  useEffect(() => {
    if (streamBoxRef.current) {
      streamBoxRef.current.scrollTop = streamBoxRef.current.scrollHeight;
    }
  }, [entries, bellaThinking, sttTranscribing, liveSpeechPreview]);

  const appendEntry = (role: SimEntry['role'], modality: string, text: string) => {
    setEntries((prev) => [
      ...prev,
      {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        role,
        modality,
        text,
        time: new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }),
      },
    ]);
  };

  // Real getUserMedia + MediaRecorder + Adaptive VAD continuous microphone during phone calls!
  useEffect(() => {
    if (!callActive || !callMicEnabled) {
      callMicCtrlRef.current?.stop();
      callMicCtrlRef.current = null;
      setMicLevel01(0);
      setUserSpeakingNow(false);
      return;
    }

    let cancelled = false;
    startContinuousBellaMic({
      onLevel: (lvl, speaking) => {
        if (!cancelled) {
          setMicLevel01(lvl);
          setUserSpeakingNow(speaking);
        }
      },
      onTranscribing: (tr) => {
        if (!cancelled) setSttTranscribing(tr);
      },
      onLivePreview: (preview) => {
        if (!cancelled) setLiveSpeechPreview(preview);
      },
      onUtteranceTranscribed: (transcript) => {
        if (!cancelled && transcript.trim()) {
          setLiveSpeechPreview('');
          void sendTurnRef.current(transcript.trim(), 'text');
        }
      },
      onError: (msg) => {
        if (!cancelled) {
          appendEntry('event', 'microfone', msg);
        }
      },
    })
      .then((ctrl) => {
        if (cancelled) {
          ctrl.stop();
          return;
        }
        ctrl.setAssistantSpeaking(assistantSpeakingRef.current);
        callMicCtrlRef.current = ctrl;
      })
      .catch(() => {
        if (!cancelled) {
          appendEntry('event', 'microfone', 'Permita o uso do microfone no navegador ou digite sua mensagem abaixo.');
        }
      });

    return () => {
      cancelled = true;
      callMicCtrlRef.current?.stop();
      callMicCtrlRef.current = null;
      setMicLevel01(0);
      setUserSpeakingNow(false);
    };
  }, [callActive, callMicEnabled]);

  const resetSimulatorConversation = async () => {
    stopBellaAudio();
    try {
      await apiFetch('/api/simulator/reset', operatorToken, {
        method: 'POST',
        body: JSON.stringify({ contactWaId, businessNumberId }),
      });
    } catch {
      // ignore
    }
    setEntries([
      {
        id: `reset-${Date.now()}`,
        role: 'event',
        modality: 'nova conversa',
        text: 'Conversa limpa! A Bella está pronta para atender você do zero.',
        time: new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }),
      },
    ]);
    onActivity();
  };

  const sendSimulatedTurn = async (textToSend: string, modality: 'text' | 'audio_note' = 'text') => {
    const trimmed = textToSend.trim();
    if (!trimmed) return;
    const normTurn = trimmed.toLowerCase().replace(/\s+/g, ' ');
    const nowTurnMs = Date.now();
    if (
      lastUserTurnRef.current.norm &&
      nowTurnMs - lastUserTurnRef.current.atMs < 2800 &&
      (normTurn === lastUserTurnRef.current.norm ||
        normTurn.startsWith(lastUserTurnRef.current.norm) ||
        lastUserTurnRef.current.norm.startsWith(normTurn))
    ) {
      return;
    }
    lastUserTurnRef.current = { norm: normTurn, atMs: nowTurnMs };
    unlockBellaAudioGesture();
    setInputText('');

    const turnStartedMs = Date.now();

    if (callActiveRef.current && callSessionRef.current) {
      const cs = callSessionRef.current;

      if (assistantSpeakingRef.current) {
        const { elapsedRatio } = stopBellaAudio();
        if (cs.mode === 'ws' && wsRef.current?.readyState === WebSocket.OPEN) {
          wsRef.current.send(
            JSON.stringify({
              type: 'audio.barge_in',
              speechDurationMs: 510,
              rmsEnergy: 0.09,
              transcriptSnippet: trimmed,
              elapsedPlaybackRatio: elapsedRatio,
            }),
          );
        } else if (cs.mode === 'portable') {
          const { runBrowserPortableCallAction } = await import('./browser-runtime.js');
          const bOut = (await runBrowserPortableCallAction({
            action: 'barge_in',
            contactWaId,
            businessNumberId,
            callId: cs.callId,
            conversationId: cs.conversationId,
            transcript: trimmed,
            fullAssistantUtterance: lastSpokenFull,
            elapsedPlaybackRatio: elapsedRatio,
          })) as { interrupted: boolean; bargeInStopMs: number; preservedPlayedText: string };
          if (bOut.interrupted) {
            setLastCallTelemetry(`Corte Barge-in em ${bOut.bargeInStopMs}ms`);
          }
        }
      }

      appendEntry('user', 'você na chamada', trimmed);

      if (cs.mode === 'ws' && wsRef.current?.readyState === WebSocket.OPEN) {
        setBellaThinking(true);
        wsRef.current.send(
          JSON.stringify({
            type: 'audio.user_turn',
            transcript: trimmed,
          }),
        );
        return;
      }

      setBellaThinking(true);
      try {
        let turnOut: {
          conversationId: string;
          suppressedBecauseHumanActive?: boolean;
          replyText: string;
          callShouldEnd?: boolean;
        };

        if (cs.mode === 'http-server') {
          turnOut = await apiFetch('/api/simulator/turn', operatorToken, {
            method: 'POST',
            body: JSON.stringify({
              contactWaId,
              contactName,
              businessNumberId,
              modality: 'voice_call_turn',
              text: trimmed,
            }),
          });
          // If an old test left this demo contact in human mode, auto-reopen so call never goes mute!
          if (turnOut.suppressedBecauseHumanActive) {
            await apiFetch('/api/simulator/reset', operatorToken, {
              method: 'POST',
              body: JSON.stringify({ contactWaId, businessNumberId }),
            });
            turnOut = await apiFetch('/api/simulator/turn', operatorToken, {
              method: 'POST',
              body: JSON.stringify({
                contactWaId,
                contactName,
                businessNumberId,
                modality: 'voice_call_turn',
                text: trimmed,
              }),
            });
          }
        } else {
          const { runBrowserPortableCallAction } = await import('./browser-runtime.js');
          turnOut = (await runBrowserPortableCallAction({
            action: 'user_turn',
            contactWaId,
            businessNumberId,
            callId: cs.callId,
            transcript: trimmed,
          })) as typeof turnOut;
        }

        setBellaThinking(false);
        cs.conversationId = turnOut.conversationId;
        if (turnOut.replyText) {
          const cleanCallReply = turnOut.replyText.replace(/\*\*/g, '');
          setLastSpokenFull(cleanCallReply);
          setLastCallTelemetry(`Resposta da Bella em ${Date.now() - turnStartedMs}ms · escuta contínua ativa`);
          appendEntry('bot', 'Bella (chamada)', cleanCallReply);
          onActivity(turnOut.conversationId);
          speakBellaNeural(cleanCallReply)
            .then(() => {
              if (turnOut.callShouldEnd) {
                void hangupCall();
              }
            })
            .catch(() => undefined);
        } else if (turnOut.callShouldEnd) {
          await hangupCall();
        }
      } catch (err) {
        setBellaThinking(false);
        appendEntry('event', 'erro', err instanceof Error ? err.message : 'Falha na chamada');
      }
      return;
    }

    appendEntry('user', modality === 'audio_note' ? 'áudio WhatsApp' : 'texto', trimmed);
    setBellaThinking(true);
    try {
      let out = await apiFetch<{
        conversationId: string;
        suppressedBecauseHumanActive: boolean;
        replyText: string;
      }>('/api/simulator/turn', operatorToken, {
        method: 'POST',
        body: JSON.stringify({
          contactWaId,
          contactName,
          businessNumberId,
          modality,
          text: trimmed,
        }),
      });

      // If contact was stuck in 'human' from a previous "Quero uma pessoa" click and user didn't just ask for human now, reopen automatically!
      if (out.suppressedBecauseHumanActive && !/pessoa|atendente|humano|consultor/i.test(trimmed)) {
        await apiFetch('/api/simulator/reset', operatorToken, {
          method: 'POST',
          body: JSON.stringify({ contactWaId, businessNumberId }),
        });
        out = await apiFetch('/api/simulator/turn', operatorToken, {
          method: 'POST',
          body: JSON.stringify({
            contactWaId,
            contactName,
            businessNumberId,
            modality,
            text: trimmed,
          }),
        });
      }

      setBellaThinking(false);
      if (out.suppressedBecauseHumanActive) {
        appendEntry(
          'event',
          'humano ativo',
          'Atendimento com consultor humano da unidade (clique em Nova Conversa acima para voltar a falar com a Bella).',
        );
      } else if (out.replyText) {
        appendEntry('bot', 'Bella', out.replyText);
        if (autoSpeakChat || modality === 'audio_note') {
          speakBellaNeural(out.replyText).catch(() => undefined);
        }
      }
      onActivity(out.conversationId);
    } catch (err) {
      setBellaThinking(false);
      appendEntry('event', 'erro', err instanceof Error ? err.message : 'Falha no atendimento');
    }
  };

  sendTurnRef.current = sendSimulatedTurn;

  const toggleVoiceNoteRecording = async () => {
    unlockBellaAudioGesture();
    if (inputText.trim()) {
      void sendSimulatedTurn(inputText, 'audio_note');
      return;
    }

    if (voiceNoteRecording && voiceNoteCtrlRef.current) {
      voiceNoteCtrlRef.current.flushNow();
      setVoiceNoteRecording(false);
      return;
    }

    stopBellaAudio();
    try {
      setVoiceNoteRecording(true);
      const ctrl = await startContinuousBellaMic(
        {
          onLevel: (lvl, sp) => {
            setMicLevel01(lvl);
            setUserSpeakingNow(sp);
          },
          onTranscribing: (tr) => {
            setSttTranscribing(tr);
            if (!tr) {
              setVoiceNoteRecording(false);
              setMicLevel01(0);
            }
          },
          onLivePreview: (preview) => {
            setLiveSpeechPreview(preview);
          },
          onUtteranceTranscribed: (transcript) => {
            setVoiceNoteRecording(false);
            setLiveSpeechPreview('');
            setMicLevel01(0);
            if (transcript.trim()) {
              void sendSimulatedTurn(transcript.trim(), 'audio_note');
            }
          },
          onError: (msg) => {
            setVoiceNoteRecording(false);
            appendEntry('event', 'microfone', msg);
          },
        },
        { singleShot: true },
      );
      voiceNoteCtrlRef.current = ctrl;
    } catch {
      setVoiceNoteRecording(false);
      appendEntry('event', 'microfone', 'Permita o acesso ao microfone no navegador para gravar sua voz.');
    }
  };

  const startLiveCall = async () => {
    if (callActive) return;
    unlockBellaAudioGesture();
    const backend = await resolveRuntimeBackend();
    if (backend.mode === 'browser-portable' || backend.serverBaseUrl === null) {
      warmupBrowserWhisperStt();
    }

    // HTTPS GitHub Pages -> HTTP local bridge: use CORS HTTP call turns (avoids Mixed Content ws:// block!)
    if (backend.mode === 'server' && !backend.voiceWsUrl) {
      const callId = `call-${Date.now().toString(36)}`;
      callSessionRef.current = {
        mode: 'http-server',
        callId,
        externalCallId: `wacall.${callId}`,
        conversationId: null,
        startedAtMs: Date.now(),
      };
      setCallActive(true);
      const greeting = 'Oi! Aqui é a Bella, do Instituto Mix. Como posso te ajudar?';
      appendEntry(
        'event',
        'ligação conectada',
        'Microfone real com redução de ruído ativo · fale normalmente e acompanhe a barra verde de captação.',
      );
      setLastSpokenFull(greeting);
      appendEntry('bot', 'Bella (chamada)', greeting);
      speakBellaNeural(greeting).catch(() => undefined);
      onActivity();
      return;
    }

    if (backend.mode === 'browser-portable' || !backend.voiceWsUrl) {
      const { runBrowserPortableCallAction } = await import('./browser-runtime.js');
      setCallActive(true);
      const started = (await runBrowserPortableCallAction({
        action: 'start',
        contactWaId,
        businessNumberId,
      })) as { callId: string; externalCallId: string; greetingText: string; spokenText: string };

      callSessionRef.current = {
        mode: 'portable',
        callId: started.callId,
        externalCallId: started.externalCallId,
        conversationId: null,
        startedAtMs: Date.now(),
      };
      appendEntry('event', 'ligação conectada', 'Pode falar normalmente ou digitar abaixo: a Bella continua a conversa com você.');
      setLastSpokenFull(started.greetingText);
      appendEntry('bot', 'Bella (chamada)', started.greetingText);
      speakBellaNeural(started.greetingText).catch(() => undefined);
      onActivity();
      return;
    }

    const ws = new WebSocket(backend.voiceWsUrl);
    wsRef.current = ws;

    ws.onopen = () => {
      const callId = `call-${Date.now().toString(36)}`;
      callSessionRef.current = {
        mode: 'ws',
        callId,
        externalCallId: `wacall.${callId}`,
        conversationId: null,
        startedAtMs: Date.now(),
      };
      setCallActive(true);
      ws.send(
        JSON.stringify({
          type: 'call.start_inbound',
          contactWaId,
          businessNumberId,
        }),
      );
    };

    ws.onmessage = (ev) => {
      const msg = JSON.parse(String(ev.data)) as Record<string, unknown>;
      if (msg.type === 'signaling.pre_accept') {
        appendEntry(
          'event',
          'ligação conectada',
          `Chamada conectada em ${msg.warmLatencyMs}ms · Microfone contínuo com redução de ruído ativo.`,
        );
      } else if (msg.type === 'signaling.accepted') {
        const greeting = String(msg.greetingText ?? '');
        setLastSpokenFull(greeting);
        appendEntry('bot', 'Bella (chamada)', greeting);
        speakBellaNeural(greeting).catch(() => undefined);
        onActivity();
      } else if (msg.type === 'audio.barge_in_result') {
        if (msg.interrupted) {
          setLastCallTelemetry(`Corte Barge-in em ${msg.bargeInStopMs}ms`);
          onActivity();
        }
      } else if (msg.type === 'audio.assistant_turn') {
        setBellaThinking(false);
        const reply = String(msg.replyText ?? '');
        const tel = msg.telemetry as { totalTurnMs?: number } | undefined;
        setLastSpokenFull(reply);
        if (tel?.totalTurnMs) {
          setLastCallTelemetry(`Turno voz Bella: ${tel.totalTurnMs}ms · escuta contínua ativa`);
        }
        if (reply) {
          appendEntry('bot', 'Bella (chamada)', reply);
          speakBellaNeural(reply)
            .then(() => {
              if (msg.callShouldEnd) {
                setCallActive(false);
                ws.close();
              }
            })
            .catch(() => undefined);
        }
        onActivity(msg.conversationId ? String(msg.conversationId) : undefined);
      } else if (msg.type === 'signaling.ended') {
        setBellaThinking(false);
        appendEntry('event', 'chamada encerrada', `Duração: ${msg.durationSeconds}s · Recursos liberados.`);
        stopBellaAudio();
        setCallActive(false);
        callSessionRef.current = null;
        onActivity();
      }
    };

    ws.onclose = () => {
      setBellaThinking(false);
      setCallActive(false);
      callSessionRef.current = null;
      stopBellaAudio();
    };
  };

  const hangupCall = async () => {
    stopBellaAudio();
    setBellaThinking(false);
    setSttTranscribing(false);
    const cs = callSessionRef.current;
    callSessionRef.current = null;
    if (cs?.mode === 'portable') {
      const { runBrowserPortableCallAction } = await import('./browser-runtime.js');
      const ended = (await runBrowserPortableCallAction({
        action: 'hangup',
        contactWaId,
        businessNumberId,
        callId: cs.callId,
        externalCallId: cs.externalCallId,
        startedAtMs: cs.startedAtMs,
      })) as { durationSeconds: number };
      appendEntry('event', 'chamada encerrada', `Duração: ${ended.durationSeconds}s · Recursos liberados.`);
      setCallActive(false);
      onActivity();
      return;
    }
    if (cs?.mode === 'http-server') {
      const dur = Math.max(2, Math.round((Date.now() - cs.startedAtMs) / 1000));
      appendEntry('event', 'chamada encerrada', `Duração: ${dur}s · Recursos liberados.`);
      setCallActive(false);
      onActivity();
      return;
    }
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ type: 'call.hangup', reason: 'desligado_pelo_usuario' }));
    }
    setCallActive(false);
  };

  const triggerBargeInQuestion = () => {
    void sendSimulatedTurn('na verdade, queria saber se tem à noite', 'text');
  };

  const sendPermissionDecision = async (decision: 'temporary' | 'rejected' | 'revoked') => {
    try {
      const out = await apiFetch<{ permissionState: string; activatedCallbacks: number; cancelledCallbacks: number }>(
        '/api/simulator/permission-decision',
        operatorToken,
        {
          method: 'POST',
          body: JSON.stringify({ contactWaId, businessNumberId, decision }),
        },
      );
      appendEntry(
        'event',
        'permissão WhatsApp',
        `Decisão registrada: ${out.permissionState} (retornos ativados: ${out.activatedCallbacks}, bloqueados: ${out.cancelledCallbacks}).`,
      );
      onActivity();
    } catch (err) {
      appendEntry(
        'event',
        'aviso',
        err instanceof Error ? err.message : 'Envie uma mensagem primeiro para criar o contato nesta unidade.',
      );
    }
  };

  return (
    <aside className="sim-dock" aria-label="Atendimento WhatsApp com a Bella">
      <div className="sim-header">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
            <Sparkles size={15} color="#25d366" />
            <strong style={{ fontSize: 13 }}>WhatsApp · Bella · Instituto Mix</strong>
          </div>
          <div style={{ display: 'flex', gap: 5 }}>
            <button
              type="button"
              onClick={() => void resetSimulatorConversation()}
              style={{
                background: '#2a3942',
                color: '#d1d5db',
                border: '1px solid #3b4a54',
                borderRadius: 999,
                padding: '2px 7px',
                fontSize: 10.5,
                fontWeight: 600,
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                gap: 3,
              }}
              title="Limpar e começar uma nova conversa do zero com a Bella"
            >
              <RotateCcw size={11} /> Nova Conversa
            </button>
            <button
              type="button"
              onClick={() => {
                if (assistantSpeaking) stopBellaAudio();
                setAutoSpeakChat((v) => !v);
              }}
              style={{
                background: autoSpeakChat ? '#132a23' : '#2a3942',
                color: autoSpeakChat ? '#34d399' : '#9ca3af',
                border: '1px solid #1f5142',
                borderRadius: 999,
                padding: '2px 8px',
                fontSize: 11,
                fontWeight: 600,
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                gap: 4,
              }}
              title="Ativar ou silenciar a voz da Bella no chat"
            >
              {autoSpeakChat ? <Volume2 size={12} /> : <VolumeX size={12} />}
              {autoSpeakChat ? 'Voz ON' : 'Muda'}
            </button>
          </div>
        </div>

        <div style={{ fontSize: 10.5, color: '#8696a0', marginBottom: 4 }}>{engineState.detail}</div>
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: 6,
            fontSize: 10,
            color: '#9fb1bc',
            background: '#111b21',
            border: '1px solid #23333d',
            borderRadius: 5,
            padding: '3px 7px',
            marginBottom: 7,
          }}
        >
          <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            HF Open-Source: {openSourceAi.detail}
          </span>
          {!openSourceAi.llmReady && openSourceAi.stage !== 'loading-llm' && (
            <button
              type="button"
              onClick={() => warmupBrowserQwenLlm()}
              style={{
                background: '#132a23',
                color: '#34d399',
                border: '1px solid #1f5142',
                borderRadius: 4,
                padding: '1px 6px',
                fontSize: 9.5,
                fontWeight: 600,
                cursor: 'pointer',
                whiteSpace: 'nowrap',
              }}
              title="Carregar Qwen2.5-0.5B-Instruct (Apache-2.0) via WebGPU/WASM no navegador"
            >
              + Qwen2.5 WebGPU
            </button>
          )}
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6, marginBottom: 8 }}>
          <select
            aria-label="Número empresarial da unidade"
            value={businessNumberId}
            onChange={(e) => setBusinessNumberId(e.target.value)}
            style={{
              background: '#111b21',
              color: '#e9edef',
              border: '1px solid #374248',
              borderRadius: 5,
              padding: '5px 6px',
              fontSize: 11.5,
            }}
          >
            {units.map((u) => (
              <option key={u.business_number_id} value={u.business_number_id}>
                {u.city} ({u.display_phone})
              </option>
            ))}
          </select>
          <input
            aria-label="Telefone do aluno simulado"
            value={contactWaId}
            onChange={(e) => setContactWaId(e.target.value)}
            placeholder="5548999..."
            className="mono"
            style={{
              background: '#111b21',
              color: '#e9edef',
              border: '1px solid #374248',
              borderRadius: 5,
              padding: '5px 7px',
              fontSize: 11.5,
            }}
          />
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: '1fr auto auto', gap: 5, marginBottom: 8 }}>
          <select
            aria-label="Sotaque regional brasileiro da Bella"
            value={voiceSettings.accentId}
            onChange={(e) => {
              const nextId = e.target.value as BellaAccentId;
              const updated = updateBellaVoiceSettings({ accentId: nextId, autoFollowUnit: false });
              const spec = BRAZILIAN_ACCENT_SPECS[nextId];
              speakBellaNeural(spec.showcaseText, updated).catch(() => undefined);
            }}
            style={{
              background: '#111b21',
              color: '#34d399',
              border: '1px solid #1f5142',
              borderRadius: 5,
              padding: '4px 6px',
              fontSize: 11.5,
              fontWeight: 600,
            }}
          >
            {MACRO_REGIONS_ORDER.map((reg) => (
              <optgroup key={reg} label={`Região ${reg}`}>
                {listAccentsByMacroRegion(reg).map((s) => (
                  <option key={s.id} value={s.id}>
                    Sotaque: {s.shortBadge} ({s.label})
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
          <button
            type="button"
            className="btn btn-sm"
            style={{ background: '#132a23', color: '#34d399', borderColor: '#1f5142', padding: '4px 7px', fontSize: 11 }}
            onClick={() => {
              const spec = BRAZILIAN_ACCENT_SPECS[voiceSettings.accentId];
              speakBellaNeural(spec.showcaseText).catch(() => undefined);
            }}
            title="Ouvir demonstração da voz consistente da Bella"
          >
            <Volume2 size={12} /> Demo
          </button>
          {onOpenAccentStudio && (
            <button
              type="button"
              className="btn btn-sm"
              style={{ background: '#2a3942', color: '#e9edef', borderColor: '#3b4a54', padding: '4px 7px', fontSize: 11 }}
              onClick={onOpenAccentStudio}
              title="Abrir Estúdio de Voz e Sotaques da Bella"
            >
              <Sliders size={12} /> Ajustar
            </button>
          )}
        </div>

        <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}>
          {!callActive ? (
            <>
              <button
                type="button"
                className="btn btn-wa btn-sm"
                onClick={() => void startLiveCall()}
                title="Ligar pelo WhatsApp para conversar continuamente por voz com a Bella"
              >
                <PhoneCall size={13} /> Ligar p/ Bella
              </button>
              <button
                type="button"
                className="btn btn-sm"
                style={{ background: '#2a3942', color: '#e9edef', borderColor: '#3b4a54' }}
                onClick={() => void sendPermissionDecision('temporary')}
                title="Aceitar solicitação oficial de chamada por 7 dias"
              >
                <ShieldCheck size={13} color="#25d366" /> Aceitar Permissão
              </button>
              <button
                type="button"
                className="btn btn-sm"
                style={{ background: '#2a3942', color: '#fca5a5', borderColor: '#3b4a54' }}
                onClick={() => void sendPermissionDecision('revoked')}
                title="Revogar permissão de chamada"
              >
                <ShieldX size={13} /> Revogar
              </button>
            </>
          ) : (
            <>
              <button type="button" className="btn btn-primary btn-sm" onClick={() => void hangupCall()}>
                <PhoneOff size={13} /> Encerrar
              </button>
              <button
                type="button"
                className="btn btn-sm"
                style={{
                  background: callMicEnabled ? '#132a23' : '#374151',
                  color: callMicEnabled ? '#34d399' : '#d1d5db',
                  borderColor: '#1f5142',
                }}
                onClick={() => setCallMicEnabled((v) => !v)}
                title="Ativar ou mutar seu microfone durante a ligação com a Bella"
              >
                {callMicEnabled ? <Mic size={13} /> : <MicOff size={13} />}
                {callMicEnabled ? 'Mic Contínuo ON' : 'Mic Mutado'}
              </button>
              <button
                type="button"
                className="btn btn-sm"
                style={{ background: '#f59e0b', color: '#111827', borderColor: '#f59e0b', fontWeight: 600 }}
                onClick={triggerBargeInQuestion}
                title="Interromper a fala da Bella e perguntar se tem turma à noite"
              >
                <Hand size={13} /> &ldquo;Tem à noite?&rdquo;
              </button>
            </>
          )}
        </div>
      </div>

      {(callActive || assistantSpeaking || voiceNoteRecording || sttTranscribing) && (
        <div className="sim-call-banner">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 12, gap: 8 }}>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, color: '#34d399', fontWeight: 600 }}>
              <Volume2 size={14} />{' '}
              {sttTranscribing
                ? 'Processando sua fala...'
                : voiceNoteRecording
                  ? userSpeakingNow
                    ? 'Captando sua voz · clique no microfone ou faça uma pausa para enviar'
                    : 'Microfone aberto · pode falar agora...'
                  : callActive
                    ? assistantSpeaking
                      ? 'Ligação ativa · Bella falando com você...'
                      : userSpeakingNow
                        ? 'Captando sua voz agora...'
                        : callMicEnabled
                          ? 'Ligação ativa · Bella ouvindo você'
                          : 'Ligação ativa · digite sua resposta abaixo'
                    : 'Bella falando...'}
            </span>
            {(voiceNoteRecording || (callActive && userSpeakingNow)) && (
              <button
                type="button"
                className="preset-chip"
                style={{ background: '#25d366', color: '#111b21', fontWeight: 700 }}
                onClick={() => {
                  if (voiceNoteRecording) {
                    voiceNoteCtrlRef.current?.flushNow();
                    setVoiceNoteRecording(false);
                  } else {
                    callMicCtrlRef.current?.flushNow();
                  }
                }}
              >
                Enviar fala
              </button>
            )}
            {assistantSpeaking && !callActive && (
              <button type="button" className="preset-chip" onClick={() => stopBellaAudio()}>
                Parar voz
              </button>
            )}
          </div>

          {/* Live visual microphone level bar so user immediately sees audio capture working */}
          {((callActive && callMicEnabled) || voiceNoteRecording) && (
            <div style={{ marginTop: 6, display: 'flex', alignItems: 'center', gap: 8 }}>
              <span style={{ fontSize: 10.5, color: '#9fb1bc', minWidth: 52 }}>Mic ao vivo</span>
              <div
                style={{
                  flex: 1,
                  height: 6,
                  background: '#1f2c34',
                  borderRadius: 999,
                  overflow: 'hidden',
                }}
              >
                <div
                  style={{
                    width: `${Math.max(4, Math.round(micLevel01 * 100))}%`,
                    height: '100%',
                    background: userSpeakingNow ? '#25d366' : '#34d39988',
                    transition: 'width 45ms linear',
                  }}
                />
              </div>
            </div>
          )}

          {lastCallTelemetry && (
            <div className="mono tabular" style={{ fontSize: 11, color: '#9ca3af', marginTop: 4 }}>
              {lastCallTelemetry}
            </div>
          )}
        </div>
      )}

      <div className="sim-chat-stream" ref={streamBoxRef}>
        {entries.map((e) => {
          if (e.role === 'event') {
            return (
              <div
                key={e.id}
                style={{
                  alignSelf: 'center',
                  background: '#182229',
                  color: '#9fb1bc',
                  border: '1px solid #26353f',
                  fontSize: 11.5,
                  padding: '5px 9px',
                  borderRadius: 7,
                  maxWidth: '94%',
                }}
              >
                <strong style={{ color: '#53bdeb' }}>[{e.modality}]</strong> {e.text}
              </div>
            );
          }
          return (
            <div key={e.id} className={e.role === 'user' ? 'sim-bubble-user' : 'sim-bubble-bot'}>
              <div style={{ whiteSpace: 'pre-wrap' }}>{e.text}</div>
              <div
                className="tabular"
                style={{
                  fontSize: 10,
                  opacity: 0.78,
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  gap: 8,
                  marginTop: 4,
                }}
              >
                {e.role === 'bot' ? (
                  <button
                    type="button"
                    onClick={() => speakBellaNeural(e.text)}
                    style={{
                      background: 'transparent',
                      border: 'none',
                      color: '#34d399',
                      padding: 0,
                      fontSize: 10.5,
                      fontWeight: 600,
                      cursor: 'pointer',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 3,
                    }}
                    title="Ouvir esta mensagem na voz da Bella"
                  >
                    <Volume2 size={11} /> Ouvir Bella
                  </button>
                ) : (
                  <span />
                )}
                <span>
                  {e.modality} · {e.time}
                </span>
              </div>
            </div>
          );
        })}

        {liveSpeechPreview && (
          <div className="sim-bubble-user" style={{ opacity: 0.9, fontStyle: 'italic' }}>
            🎙️ {liveSpeechPreview}...
          </div>
        )}

        {(sttTranscribing || bellaThinking) && (
          <div className="sim-bubble-bot" style={{ opacity: 0.85, fontStyle: 'italic', color: '#34d399' }}>
            {sttTranscribing ? '🎙️ Finalizando sua fala...' : '💬 Bella respondendo...'}
          </div>
        )}
      </div>

      <div
        style={{
          padding: '7px 10px',
          background: '#182229',
          borderTop: '1px solid #26353f',
          display: 'flex',
          gap: 5,
          overflowX: 'auto',
        }}
      >
        {PRESETS.map((p) => (
          <button
            key={p.label}
            type="button"
            className="preset-chip"
            onClick={() => void sendSimulatedTurn(p.text, p.modality)}
          >
            {p.label}
          </button>
        ))}
      </div>

      <form
        onSubmit={(ev) => {
          ev.preventDefault();
          void sendSimulatedTurn(inputText, 'text');
        }}
        style={{
          display: 'flex',
          gap: 6,
          padding: '9px 10px',
          background: '#202c33',
          borderTop: '1px solid #2a3942',
        }}
      >
        <input
          aria-label="Mensagem para a Bella no WhatsApp"
          value={inputText}
          onChange={(e) => setInputText(e.target.value)}
          placeholder={
            voiceNoteRecording
              ? 'Gravando seu áudio... fale agora!'
              : callActive
                ? 'Fale no microfone ou digite aqui...'
                : 'Converse naturalmente com a Bella...'
          }
          style={{
            flex: 1,
            background: '#2a3942',
            color: '#e9edef',
            border: '1px solid #3b4a54',
            borderRadius: 7,
            padding: '7px 10px',
            fontSize: 12.5,
          }}
        />
        <button
          type="button"
          className="btn btn-sm"
          style={{
            background: voiceNoteRecording ? '#dc2626' : '#2a3942',
            color: '#e9edef',
            borderColor: voiceNoteRecording ? '#dc2626' : '#3b4a54',
          }}
          title={
            voiceNoteRecording
              ? 'Clique para enviar seu áudio agora'
              : 'Gravar áudio real com seu microfone (redução de ruído ativa)'
          }
          onClick={() => void toggleVoiceNoteRecording()}
        >
          <Mic size={14} />
        </button>
        <button type="submit" className="btn btn-wa btn-sm" title="Enviar">
          <Send size={14} />
        </button>
      </form>
    </aside>
  );
};
