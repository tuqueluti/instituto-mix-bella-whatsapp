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
} from 'lucide-react';
import { apiFetch, resolveRuntimeBackend } from './api.js';
import {
  speakBellaNeural,
  stopBellaAudio,
  subscribeBellaEngine,
  warmupBellaNeuralWorkerInBackground,
  getBellaEngineState,
  getBellaVoiceSettings,
  updateBellaVoiceSettings,
  syncBellaAccentWithUnit,
  type NeuralEngineState,
} from './bella-voice-player.js';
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

type BrowserSpeechRecognition = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  start(): void;
  stop(): void;
  abort(): void;
  onresult: ((ev: { resultIndex: number; results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }> }) => void) | null;
  onerror: ((ev: { error: string }) => void) | null;
  onend: (() => void) | null;
};

function getSpeechRecognitionCtor(): (new () => BrowserSpeechRecognition) | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    SpeechRecognition?: new () => BrowserSpeechRecognition;
    webkitSpeechRecognition?: new () => BrowserSpeechRecognition;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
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

  const [entries, setEntries] = useState<SimEntry[]>([
    {
      id: 'init-1',
      role: 'event',
      modality: 'Bella · Instituto Mix',
      text: 'Voz única consistente Aoede 48 kHz e conversa contínua natural: fale livremente por texto, nota de áudio ou ligue para conversar direto pelo microfone.',
      time: new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }),
    },
  ]);

  const wsRef = useRef<WebSocket | null>(null);
  const portableCallRef = useRef<{
    callId: string;
    externalCallId: string;
    conversationId: string | null;
    startedAtMs: number;
  } | null>(null);

  const [callActive, setCallActive] = useState(false);
  const [callMicEnabled, setCallMicEnabled] = useState(true);
  const [voiceNoteRecording, setVoiceNoteRecording] = useState(false);
  const [liveTranscriptPreview, setLiveTranscriptPreview] = useState('');
  const [assistantSpeaking, setAssistantSpeaking] = useState(false);
  const [lastSpokenFull, setLastSpokenFull] = useState('');
  const [lastCallTelemetry, setLastCallTelemetry] = useState<string | null>(null);

  const callActiveRef = useRef(false);
  const callMicEnabledRef = useRef(true);
  const assistantSpeakingRef = useRef(false);
  const turnBusyRef = useRef(false);
  const recognitionRef = useRef<BrowserSpeechRecognition | null>(null);
  const voiceNoteRecRef = useRef<BrowserSpeechRecognition | null>(null);
  const pendingUtteranceTimerRef = useRef<number | null>(null);
  const sendTurnRef = useRef<(text: string, mod?: 'text' | 'audio_note') => Promise<void>>(async () => undefined);

  callActiveRef.current = callActive;
  callMicEnabledRef.current = callMicEnabled;
  assistantSpeakingRef.current = assistantSpeaking;

  useEffect(() => {
    const unsub = subscribeBellaEngine(
      (speaking) => setAssistantSpeaking(speaking),
      (st) => setEngineState(st),
      (nextSettings) => setVoiceSettings(nextSettings),
    );
    warmupBellaNeuralWorkerInBackground();
    return () => {
      unsub();
      stopBellaAudio();
      recognitionRef.current?.abort();
      voiceNoteRecRef.current?.abort();
      wsRef.current?.close();
    };
  }, []);

  useEffect(() => {
    const selectedUnit = units.find((u) => u.business_number_id === businessNumberId);
    syncBellaAccentWithUnit(businessNumberId, selectedUnit?.city);
  }, [businessNumberId, units]);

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

  // Continuous natural microphone loop during active WhatsApp phone call!
  useEffect(() => {
    if (!callActive || !callMicEnabled) {
      if (recognitionRef.current) {
        try {
          recognitionRef.current.onend = null;
          recognitionRef.current.stop();
        } catch {
          // ignore
        }
        recognitionRef.current = null;
      }
      setLiveTranscriptPreview('');
      return;
    }

    const SpeechCtor = getSpeechRecognitionCtor();
    if (!SpeechCtor) return;

    let stopped = false;
    const rec = new SpeechCtor();
    rec.lang = 'pt-BR';
    rec.continuous = true;
    rec.interimResults = true;
    recognitionRef.current = rec;

    let bufferedFinal = '';

    const flushSpokenTurn = (spoken: string) => {
      const clean = spoken.trim();
      if (!clean || turnBusyRef.current) return;
      bufferedFinal = '';
      setLiveTranscriptPreview('');
      void sendTurnRef.current(clean, 'text');
    };

    rec.onresult = (ev) => {
      let interim = '';
      for (let i = ev.resultIndex; i < ev.results.length; i++) {
        const res = ev.results[i]!;
        const piece = res[0]?.transcript ?? '';
        if (res.isFinal) {
          bufferedFinal = `${bufferedFinal} ${piece}`.trim();
        } else {
          interim = `${interim} ${piece}`.trim();
        }
      }

      const combined = `${bufferedFinal} ${interim}`.trim();
      if (!combined) return;

      // While Bella is speaking: only interrupt (barge-in) on intentional speech (>= 4 words), ignoring speaker echo
      if (assistantSpeakingRef.current) {
        const wordCount = combined.split(/\s+/).filter(Boolean).length;
        if (wordCount >= 4 && combined.length >= 18) {
          setLiveTranscriptPreview(combined);
          if (pendingUtteranceTimerRef.current) window.clearTimeout(pendingUtteranceTimerRef.current);
          pendingUtteranceTimerRef.current = window.setTimeout(() => {
            const toSend = bufferedFinal || combined;
            bufferedFinal = '';
            flushSpokenTurn(toSend);
          }, 650);
        } else {
          bufferedFinal = '';
        }
        return;
      }

      setLiveTranscriptPreview(combined);
      if (pendingUtteranceTimerRef.current) window.clearTimeout(pendingUtteranceTimerRef.current);
      pendingUtteranceTimerRef.current = window.setTimeout(
        () => {
          const toSend = bufferedFinal || combined;
          bufferedFinal = '';
          flushSpokenTurn(toSend);
        },
        bufferedFinal ? 550 : 1050,
      );
    };

    rec.onerror = () => {
      // Browser SpeechRecognition occasionally emits 'no-speech' during natural pauses; onend restarts seamlessly
    };

    rec.onend = () => {
      if (!stopped && callActiveRef.current && callMicEnabledRef.current) {
        setTimeout(() => {
          try {
            if (!stopped && callActiveRef.current && callMicEnabledRef.current) {
              rec.start();
            }
          } catch {
            // already started
          }
        }, 180);
      }
    };

    try {
      rec.start();
    } catch {
      // ignore if permission denied
    }

    return () => {
      stopped = true;
      if (pendingUtteranceTimerRef.current) window.clearTimeout(pendingUtteranceTimerRef.current);
      try {
        rec.onend = null;
        rec.abort();
      } catch {
        // ignore
      }
      recognitionRef.current = null;
    };
  }, [callActive, callMicEnabled]);

  const sendSimulatedTurn = async (textToSend: string, modality: 'text' | 'audio_note' = 'text') => {
    const trimmed = textToSend.trim();
    if (!trimmed) return;
    setInputText('');
    setLiveTranscriptPreview('');

    if (callActiveRef.current) {
      turnBusyRef.current = true;
      try {
        if (portableCallRef.current) {
          const { runBrowserPortableCallAction } = await import('./browser-runtime.js');
          const pc = portableCallRef.current;

          if (assistantSpeakingRef.current) {
            const { elapsedRatio } = stopBellaAudio();
            const bOut = (await runBrowserPortableCallAction({
              action: 'barge_in',
              contactWaId,
              businessNumberId,
              callId: pc.callId,
              conversationId: pc.conversationId,
              transcript: trimmed,
              fullAssistantUtterance: lastSpokenFull,
              elapsedPlaybackRatio: elapsedRatio,
            })) as { interrupted: boolean; bargeInStopMs: number; preservedPlayedText: string };

            if (bOut.interrupted) {
              setLastCallTelemetry(`Corte Barge-in em ${bOut.bargeInStopMs}ms (meta <= 250ms)`);
              appendEntry(
                'event',
                'barge-in',
                `Fala da Bella interrompida naturalmente em ${bOut.bargeInStopMs}ms: "${bOut.preservedPlayedText}"`,
              );
            }
          }

          appendEntry('user', 'você na chamada', trimmed);
          const turnOut = (await runBrowserPortableCallAction({
            action: 'user_turn',
            contactWaId,
            businessNumberId,
            callId: pc.callId,
            transcript: trimmed,
          })) as {
            conversationId: string;
            replyText: string;
            spokenText: string;
            totalTurnMs: number;
            callShouldEnd: boolean;
          };

          pc.conversationId = turnOut.conversationId;
          setLastSpokenFull(turnOut.replyText);
          setLastCallTelemetry(`Turno chamada Bella: ${420 + turnOut.totalTurnMs}ms · microfone contínuo ativo`);
          appendEntry('bot', 'Bella (chamada)', turnOut.replyText);
          onActivity(turnOut.conversationId);
          await speakBellaNeural(turnOut.replyText);

          if (turnOut.callShouldEnd) {
            await hangupCall();
          }
          return;
        }

        if (wsRef.current?.readyState === WebSocket.OPEN) {
          if (assistantSpeakingRef.current) {
            const { elapsedRatio } = stopBellaAudio();
            wsRef.current.send(
              JSON.stringify({
                type: 'audio.barge_in',
                speechDurationMs: 510,
                rmsEnergy: 0.09,
                transcriptSnippet: trimmed,
                elapsedPlaybackRatio: elapsedRatio,
              }),
            );
          }
          appendEntry('user', 'você na chamada', trimmed);
          wsRef.current.send(
            JSON.stringify({
              type: 'audio.user_turn',
              transcript: trimmed,
            }),
          );
          return;
        }
      } finally {
        turnBusyRef.current = false;
      }
    }

    appendEntry('user', modality === 'audio_note' ? 'áudio WhatsApp' : 'texto', trimmed);
    try {
      const out = await apiFetch<{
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

      if (out.suppressedBecauseHumanActive) {
        appendEntry(
          'event',
          'humano ativo',
          'Mensagem entregue ao consultor humano da unidade (respostas da Bella pausadas até liberação).',
        );
      } else if (out.replyText) {
        appendEntry('bot', 'Bella', out.replyText);
        if (autoSpeakChat || modality === 'audio_note') {
          speakBellaNeural(out.replyText).catch(() => undefined);
        }
      }
      onActivity(out.conversationId);
    } catch (err) {
      appendEntry('event', 'erro', err instanceof Error ? err.message : 'Falha no atendimento');
    }
  };

  sendTurnRef.current = sendSimulatedTurn;

  const toggleVoiceNoteRecording = () => {
    if (inputText.trim()) {
      void sendSimulatedTurn(inputText, 'audio_note');
      return;
    }

    if (voiceNoteRecording && voiceNoteRecRef.current) {
      voiceNoteRecRef.current.stop();
      setVoiceNoteRecording(false);
      return;
    }

    const SpeechCtor = getSpeechRecognitionCtor();
    if (!SpeechCtor) {
      void sendSimulatedTurn('me liga depois das quatro', 'audio_note');
      return;
    }

    stopBellaAudio();
    const rec = new SpeechCtor();
    rec.lang = 'pt-BR';
    rec.continuous = false;
    rec.interimResults = true;
    voiceNoteRecRef.current = rec;
    setVoiceNoteRecording(true);
    setLiveTranscriptPreview('Ouvindo seu áudio...');

    let captured = '';
    rec.onresult = (ev) => {
      let text = '';
      for (let i = 0; i < ev.results.length; i++) {
        text += (ev.results[i]?.[0]?.transcript ?? '') + ' ';
      }
      captured = text.trim();
      if (captured) setLiveTranscriptPreview(captured);
    };
    rec.onerror = () => {
      setVoiceNoteRecording(false);
      setLiveTranscriptPreview('');
    };
    rec.onend = () => {
      setVoiceNoteRecording(false);
      setLiveTranscriptPreview('');
      voiceNoteRecRef.current = null;
      if (captured.trim()) {
        void sendSimulatedTurn(captured.trim(), 'audio_note');
      }
    };
    try {
      rec.start();
    } catch {
      setVoiceNoteRecording(false);
      setLiveTranscriptPreview('');
    }
  };

  const startLiveCall = async () => {
    if (callActive) return;
    const backend = await resolveRuntimeBackend();

    if (backend.mode === 'browser-portable' || !backend.voiceWsUrl) {
      const { runBrowserPortableCallAction } = await import('./browser-runtime.js');
      setCallActive(true);
      const started = (await runBrowserPortableCallAction({
        action: 'start',
        contactWaId,
        businessNumberId,
      })) as { callId: string; externalCallId: string; greetingText: string; spokenText: string };

      portableCallRef.current = {
        callId: started.callId,
        externalCallId: started.externalCallId,
        conversationId: null,
        startedAtMs: Date.now(),
      };
      appendEntry('event', 'ligação conectada', 'Pode falar normalmente pelo microfone ou digitar abaixo: a Bella continua a conversa com você.');
      setLastSpokenFull(started.greetingText);
      appendEntry('bot', 'Bella (chamada)', started.greetingText);
      speakBellaNeural(started.greetingText).catch(() => undefined);
      onActivity();
      return;
    }

    const ws = new WebSocket(backend.voiceWsUrl);
    wsRef.current = ws;

    ws.onopen = () => {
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
          `Chamada conectada em ${msg.warmLatencyMs}ms · Microfone contínuo em português ativo.`,
        );
      } else if (msg.type === 'signaling.accepted') {
        const greeting = String(msg.greetingText ?? '');
        setLastSpokenFull(greeting);
        appendEntry('bot', 'Bella (chamada)', greeting);
        speakBellaNeural(greeting).catch(() => undefined);
        onActivity();
      } else if (msg.type === 'audio.barge_in_result') {
        if (msg.interrupted) {
          setLastCallTelemetry(`Corte Barge-in em ${msg.bargeInStopMs}ms (meta <= 250ms)`);
          appendEntry(
            'event',
            'barge-in',
            `Fala da Bella interrompida em ${msg.bargeInStopMs}ms: "${msg.preservedPlayedText}"`,
          );
          onActivity();
        }
      } else if (msg.type === 'audio.assistant_turn') {
        const reply = String(msg.replyText ?? '');
        const tel = msg.telemetry as { totalTurnMs?: number; dbToolMs?: number } | undefined;
        setLastSpokenFull(reply);
        if (tel?.totalTurnMs) {
          setLastCallTelemetry(`Turno voz Bella: ${tel.totalTurnMs}ms · escuta contínua ativa`);
        }
        appendEntry('bot', 'Bella (chamada)', reply);
        speakBellaNeural(reply)
          .then(() => {
            if (msg.callShouldEnd) {
              setCallActive(false);
              ws.close();
            }
          })
          .catch(() => undefined);
        onActivity(msg.conversationId ? String(msg.conversationId) : undefined);
      } else if (msg.type === 'signaling.ended') {
        appendEntry('event', 'chamada encerrada', `Duração: ${msg.durationSeconds}s · Recursos liberados.`);
        stopBellaAudio();
        setCallActive(false);
        onActivity();
      }
    };

    ws.onclose = () => {
      setCallActive(false);
      stopBellaAudio();
    };
  };

  const hangupCall = async () => {
    stopBellaAudio();
    setLiveTranscriptPreview('');
    if (portableCallRef.current) {
      const { runBrowserPortableCallAction } = await import('./browser-runtime.js');
      const pc = portableCallRef.current;
      portableCallRef.current = null;
      const ended = (await runBrowserPortableCallAction({
        action: 'hangup',
        contactWaId,
        businessNumberId,
        callId: pc.callId,
        externalCallId: pc.externalCallId,
        startedAtMs: pc.startedAtMs,
      })) as { durationSeconds: number };
      appendEntry('event', 'chamada encerrada', `Duração: ${ended.durationSeconds}s · Recursos liberados.`);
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
            {autoSpeakChat ? 'Voz da Bella ON' : 'Voz Muda'}
          </button>
        </div>

        <div style={{ fontSize: 10.5, color: '#8696a0', marginBottom: 7 }}>{engineState.detail}</div>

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
                onClick={startLiveCall}
                title="Ligar pelo WhatsApp para conversar continuamente por voz com a Bella"
              >
                <PhoneCall size={13} /> Ligar p/ Bella
              </button>
              <button
                type="button"
                className="btn btn-sm"
                style={{ background: '#2a3942', color: '#e9edef', borderColor: '#3b4a54' }}
                onClick={() => sendPermissionDecision('temporary')}
                title="Aceitar solicitação oficial de chamada por 7 dias"
              >
                <ShieldCheck size={13} color="#25d366" /> Aceitar Permissão
              </button>
              <button
                type="button"
                className="btn btn-sm"
                style={{ background: '#2a3942', color: '#fca5a5', borderColor: '#3b4a54' }}
                onClick={() => sendPermissionDecision('revoked')}
                title="Revogar permissão de chamada"
              >
                <ShieldX size={13} /> Revogar
              </button>
            </>
          ) : (
            <>
              <button type="button" className="btn btn-primary btn-sm" onClick={hangupCall}>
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

      {(callActive || assistantSpeaking || voiceNoteRecording || Boolean(liveTranscriptPreview)) && (
        <div className="sim-call-banner">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 12 }}>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, color: '#34d399', fontWeight: 600 }}>
              <Volume2 size={14} />{' '}
              {voiceNoteRecording
                ? 'Gravando nota de voz · pode falar...'
                : callActive
                  ? assistantSpeaking
                    ? 'Ligação ativa · Bella falando com você...'
                    : callMicEnabled
                      ? 'Ligação ativa · Bella ouvindo você (pode falar!)'
                      : 'Ligação ativa · digite sua resposta abaixo'
                  : 'Bella falando...'}
            </span>
            {assistantSpeaking && !callActive && (
              <button type="button" className="preset-chip" onClick={() => stopBellaAudio()}>
                Parar voz
              </button>
            )}
          </div>
          {liveTranscriptPreview && (
            <div style={{ fontSize: 11.5, color: '#e9edef', marginTop: 4 }}>
              🎙️ <em>&ldquo;{liveTranscriptPreview}&rdquo;</em>
            </div>
          )}
          {lastCallTelemetry && (
            <div className="mono tabular" style={{ fontSize: 11, color: '#9ca3af', marginTop: 3 }}>
              {lastCallTelemetry}
            </div>
          )}
        </div>
      )}

      <div className="sim-chat-stream">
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
            callActive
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
              : 'Gravar áudio com seu microfone (ou enviar texto como nota de voz)'
          }
          onClick={toggleVoiceNoteRecording}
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
