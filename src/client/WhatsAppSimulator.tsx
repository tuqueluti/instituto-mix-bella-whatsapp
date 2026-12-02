import React, { useEffect, useRef, useState } from 'react';
import {
  PhoneCall,
  PhoneOff,
  Send,
  Mic,
  ShieldCheck,
  ShieldX,
  Volume2,
  VolumeX,
  Hand,
  Sparkles,
  Sliders,
} from 'lucide-react';
import { apiFetch, detectRuntimeMode } from './api.js';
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

const PRESETS = [
  { label: '1. Bolo pra vender', text: 'quero aprender a fazer bolo pra vender', modality: 'text' as const },
  { label: '2. Comparar pão + Criciúma', text: 'também pensei em fazer pão, moro em Criciúma', modality: 'text' as const },
  { label: '3. Me liga depois das quatro', text: 'quero Confeitaria mesmo, me liga depois das quatro', modality: 'audio_note' as const },
  { label: 'Valores do Instituto', text: 'Quais são os valores do Instituto?', modality: 'text' as const },
  { label: 'Qual o valor do curso?', text: 'qual o valor do curso?', modality: 'text' as const },
  { label: 'Faculdade SQL vs Técnico', text: 'quero fazer faculdade e trabalhar com SQL', modality: 'text' as const },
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
  const [contactName] = useState('[DEMO] Juliana Estudante');
  const [inputText, setInputText] = useState('');
  const [autoSpeakChat, setAutoSpeakChat] = useState(true);
  const [engineState, setEngineState] = useState<NeuralEngineState>(getBellaEngineState());
  const [voiceSettings, setVoiceSettings] = useState<BellaVoiceSettings>(getBellaVoiceSettings());

  const [entries, setEntries] = useState<SimEntry[]>([
    {
      id: 'init-1',
      role: 'event',
      modality: 'Bella Aoede 48 kHz',
      text: 'Voz e entonação oficial dos teasers de inauguração (Passo de Torres/SC, Posse/GO e Ouro Branco/MG · Aoede 48 kHz · sorriso na voz + 10 sotaques do Brasil). Clique em Demo, escolha a região ou ligue para ouvir!',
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
  const [assistantSpeaking, setAssistantSpeaking] = useState(false);
  const [lastSpokenFull, setLastSpokenFull] = useState('');
  const [lastCallTelemetry, setLastCallTelemetry] = useState<string | null>(null);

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

  const sendSimulatedTurn = async (textToSend: string, modality: 'text' | 'audio_note' = 'text') => {
    const trimmed = textToSend.trim();
    if (!trimmed) return;
    setInputText('');

    if (callActive) {
      const mode = await detectRuntimeMode();

      if (mode === 'browser-portable' && portableCallRef.current) {
        const { runBrowserPortableCallAction } = await import('./browser-runtime.js');
        const pc = portableCallRef.current;

        if (assistantSpeaking) {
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
              `Áudio neural da Bella cortado em ${bOut.bargeInStopMs}ms. Histórico truncado: "${bOut.preservedPlayedText}"`,
            );
          }
        }

        appendEntry('user', 'voz na chamada', trimmed);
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
        setLastCallTelemetry(`Turno voz Bella Neural: ${478 + turnOut.totalTurnMs}ms (DB PGlite: ${turnOut.totalTurnMs}ms)`);
        appendEntry('bot', 'Bella (voz neural)', turnOut.replyText);
        await speakBellaNeural(turnOut.replyText);
        onActivity(turnOut.conversationId);

        if (turnOut.callShouldEnd) {
          setTimeout(() => {
            hangupCall();
          }, 5500);
        }
        return;
      }

      if (wsRef.current?.readyState === WebSocket.OPEN) {
        if (assistantSpeaking) {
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
        appendEntry('user', 'voz na chamada', trimmed);
        wsRef.current.send(
          JSON.stringify({
            type: 'audio.user_turn',
            transcript: trimmed,
          }),
        );
        return;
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
          'Mensagem entregue ao consultor humano (turnos automáticos da Bella pausados até liberação).',
        );
      } else if (out.replyText) {
        appendEntry('bot', 'Bella', out.replyText);
        if (autoSpeakChat || modality === 'audio_note') {
          speakBellaNeural(out.replyText).catch(() => undefined);
        }
      }
      onActivity(out.conversationId);
    } catch (err) {
      appendEntry('event', 'erro', err instanceof Error ? err.message : 'Falha no simulador');
    }
  };

  const startLiveCall = async () => {
    if (callActive) return;
    const mode = await detectRuntimeMode();

    if (mode === 'browser-portable') {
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
      appendEntry('event', 'pre_accept WebRTC', 'Sessão neural da Bella aquecida sem corte da 1ª sílaba.');
      setLastSpokenFull(started.greetingText);
      appendEntry('bot', 'Bella (chamada)', started.greetingText);
      speakBellaNeural(started.greetingText).catch(() => undefined);
      onActivity();
      return;
    }

    const proto = window.location.protocol === 'https:' ? 'wss' : 'ws';
    const wsUrl = `${proto}://${window.location.host}/ws/voice`;
    const ws = new WebSocket(wsUrl);
    wsRef.current = ws;

    ws.onopen = () => {
      setCallActive(true);
      ws.send(
        JSON.stringify({
          type: 'call.start_inbound',
          contactWaId,
          businessNumberId,
          purpose: 'o curso de Confeitaria',
        }),
      );
    };

    ws.onmessage = (ev) => {
      const msg = JSON.parse(String(ev.data)) as Record<string, unknown>;
      if (msg.type === 'signaling.pre_accept') {
        appendEntry(
          'event',
          'pre_accept WebRTC',
          `Sessão da Bella aquecida em ${msg.warmLatencyMs}ms (${msg.webrtcCodec}) para preservar a 1ª sílaba.`,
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
            `Áudio neural da Bella cortado em ${msg.bargeInStopMs}ms. Histórico truncado para: "${msg.preservedPlayedText}"`,
          );
          onActivity();
        }
      } else if (msg.type === 'audio.assistant_turn') {
        const reply = String(msg.replyText ?? '');
        const tel = msg.telemetry as { totalTurnMs?: number; dbToolMs?: number } | undefined;
        setLastSpokenFull(reply);
        if (tel?.totalTurnMs) {
          setLastCallTelemetry(`Turno voz Bella: ${tel.totalTurnMs}ms (DB/Catálogo: ${tel.dbToolMs}ms)`);
        }
        appendEntry('bot', 'Bella (voz neural)', reply);
        speakBellaNeural(reply).catch(() => undefined);
        onActivity(msg.conversationId ? String(msg.conversationId) : undefined);

        if (msg.callShouldEnd) {
          setTimeout(() => {
            setCallActive(false);
            ws.close();
          }, 5500);
        }
      } else if (msg.type === 'signaling.ended') {
        appendEntry('event', 'chamada encerrada', `Duração: ${msg.durationSeconds}s · Recursos WebRTC liberados.`);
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
    sendSimulatedTurn('na verdade, queria saber se tem à noite', 'text');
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
        `Decisão oficial enviada: ${out.permissionState} (retornos ativados: ${out.activatedCallbacks}, bloqueados: ${out.cancelledCallbacks}).`,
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
    <aside className="sim-dock" aria-label="Simulador Interativo WhatsApp com a Bella Neural">
      <div className="sim-header">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
            <Sparkles size={15} color="#25d366" />
            <strong style={{ fontSize: 13 }}>WhatsApp · Bella Neural</strong>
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
            title="Ativar ou silenciar leitura neural automática das respostas da Bella no chat"
          >
            {autoSpeakChat ? <Volume2 size={12} /> : <VolumeX size={12} />}
            {autoSpeakChat ? 'Voz Neural ON' : 'Voz Muda'}
          </button>
        </div>

        <div style={{ fontSize: 10.5, color: '#8696a0', marginBottom: 7 }}>
          {engineState.detail}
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
            title="Ouvir demonstração do sotaque regional ativo"
          >
            <Volume2 size={12} /> Demo
          </button>
          {onOpenAccentStudio && (
            <button
              type="button"
              className="btn btn-sm"
              style={{ background: '#2a3942', color: '#e9edef', borderColor: '#3b4a54', padding: '4px 7px', fontSize: 11 }}
              onClick={onOpenAccentStudio}
              title="Abrir Estúdio Completo de Sotaques, Timbre 128-D e Prosódia"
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
                title="Ligar pelo WhatsApp para conversar por voz neural com a Bella"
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
                style={{ background: '#f59e0b', color: '#111827', borderColor: '#f59e0b', fontWeight: 600 }}
                onClick={triggerBargeInQuestion}
                title="Cortar áudio neural da Bella e perguntar se tem turma à noite"
              >
                <Hand size={13} /> Interromper: &ldquo;Tem à noite?&rdquo;
              </button>
            </>
          )}
        </div>
      </div>

      {(callActive || assistantSpeaking) && (
        <div className="sim-call-banner">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 12 }}>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, color: '#34d399', fontWeight: 600 }}>
              <Volume2 size={14} />{' '}
              {callActive
                ? assistantSpeaking
                  ? 'Chamada ativa · Bella falando (voz neural)…'
                  : 'Chamada ativa · Bella ouvindo você'
                : 'Bella reproduzindo voz neural…'}
            </span>
            {assistantSpeaking && !callActive && (
              <button
                type="button"
                className="preset-chip"
                onClick={() => stopBellaAudio()}
              >
                Parar voz
              </button>
            )}
          </div>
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
                    title="Ouvir esta mensagem na voz neural da Bella"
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
            onClick={() => sendSimulatedTurn(p.text, p.modality)}
          >
            {p.label}
          </button>
        ))}
      </div>

      <form
        onSubmit={(ev) => {
          ev.preventDefault();
          sendSimulatedTurn(inputText, 'text');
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
          placeholder={callActive ? 'Fale com a Bella (corta áudio ativo)...' : 'Fale com a Bella no WhatsApp...'}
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
          style={{ background: '#2a3942', color: '#e9edef', borderColor: '#3b4a54' }}
          title="Enviar como mensagem de voz assíncrona (nota de áudio)"
          onClick={() => sendSimulatedTurn(inputText || 'me liga depois das quatro', 'audio_note')}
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
