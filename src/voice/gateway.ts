import crypto from 'node:crypto';
import http from 'node:http';
import { WebSocketServer, WebSocket } from 'ws';
import type { AppDatabase } from '../db/index.js';
import { applyPronunciationForSpeech } from '../catalog/knowledge.js';
import { handleConversationTurn } from '../services/attendant-engine.js';
import { applyCallLifecycleEvent } from '../services/permissions-and-queue.js';
import { evaluateAndApplyBargeIn } from './barge-in.js';

export { evaluateAndApplyBargeIn, type BargeInEvaluation } from './barge-in.js';

export interface ActiveVoiceSession {
  sessionId: string;
  callId: string;
  externalCallId: string;
  conversationId: string | null;
  contactWaId: string;
  businessNumberId: string;
  voiceId: 'bella_ptbr';
  signalingState: 'pre_accepted' | 'connected' | 'ended';
  warmReadyAtMs: number;
  turnIndex: number;
  activeGenerationId: number;
  activeUtteranceFullText: string | null;
  activeUtteranceMessageId: string | null;
  activeSpeechStartedAtMs: number | null;
  silenceTimer: NodeJS.Timeout | null;
}

export interface GeminiLiveAdapterStatus {
  configured: boolean;
  apiKeyPresent: boolean;
  liveModel: string;
  region: string;
  endpointUrl: string;
  voicesAvailable: Array<{ id: string; providerVoice: string; label: string }>;
  webrtcBridgeStatus: 'ready_persistent_gateway';
}

export function getGeminiLiveAdapterStatus(): GeminiLiveAdapterStatus {
  const apiKeyPresent = Boolean(process.env.GEMINI_API_KEY?.trim());
  const liveModel = process.env.GEMINI_LIVE_MODEL ?? 'gemini-2.5-flash-native-audio-preview';
  const region = process.env.GEMINI_LIVE_REGION ?? 'southamerica-east1';

  return {
    configured: apiKeyPresent,
    apiKeyPresent,
    liveModel,
    region,
    endpointUrl:
      'wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent',
    voicesAvailable: [
      {
        id: 'bella_ptbr',
        providerVoice: process.env.GEMINI_VOICE_PRIMARY ?? 'Aoede',
        label: 'Bella · Voz Oficial Instituto Mix (pt-BR)',
      },
    ],
    webrtcBridgeStatus: 'ready_persistent_gateway',
  };
}

export interface VoiceGatewayHandle {
  port: number;
  close(): Promise<void>;
  getActiveSessionsCount(): number;
}

export async function startVoiceGatewayServer(
  db: AppDatabase,
  port: number = Number(process.env.VOICE_GATEWAY_PORT ?? 3081),
): Promise<VoiceGatewayHandle> {
  const sessions = new Map<string, ActiveVoiceSession>();
  const httpServer = http.createServer((req, res) => {
    if (req.url === '/health') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          ok: true,
          service: 'im-webrtc-voice-gateway-bella',
          activeSessions: sessions.size,
          geminiLive: getGeminiLiveAdapterStatus(),
        }),
      );
      return;
    }
    res.writeHead(404);
    res.end();
  });

  const wss = new WebSocketServer({ server: httpServer, path: '/ws/voice' });

  wss.on('connection', (ws: WebSocket) => {
    let currentSession: ActiveVoiceSession | null = null;

    const clearSessionTimers = (s: ActiveVoiceSession | null) => {
      if (s?.silenceTimer) {
        clearTimeout(s.silenceTimer);
        s.silenceTimer = null;
      }
    };

    const sendJson = (payload: Record<string, unknown>) => {
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify(payload));
      }
    };

    ws.on('message', async (raw) => {
      try {
        const msg = JSON.parse(String(raw)) as Record<string, unknown>;
        const type = String(msg.type ?? '');

        if (type === 'call.start_inbound' || type === 'call.answer_outbound') {
          const contactWaId = String(msg.contactWaId ?? '5548999887766');
          const businessNumberId = String(msg.businessNumberId ?? 'bnum-criciuma');
          const voiceId = 'bella_ptbr' as const;
          const direction = type === 'call.start_inbound' ? 'inbound' : 'outbound';
          const callbackPurpose = msg.purpose ? String(msg.purpose) : null;

          const warmStart = Date.now();
          const callId = `call-${crypto.randomUUID().slice(0, 8)}`;
          const externalCallId = `wacall.live.${callId}`;

          const bnumRes = await db.query<{ unit_id: string | null }>(
            'select unit_id from business_numbers where id = $1',
            [businessNumberId],
          );
          const unitId = bnumRes.rows[0]?.unit_id ?? null;

          let contactId: string;
          const cRes = await db.query<{ id: string }>(
            'select id from contacts where wa_id = $1',
            [contactWaId],
          );
          if (cRes.rows[0]) {
            contactId = cRes.rows[0].id;
          } else {
            contactId = `contact-${crypto.randomUUID().slice(0, 8)}`;
            await db.query(
              `insert into contacts (id, wa_id, phone_e164, display_name, is_demo)
               values ($1, $2, $3, '[DEMO] Chamada Simulador', true)`,
              [contactId, contactWaId, `+${contactWaId}`],
            );
          }

          const recRes = await db.query<{ value: { enabled?: boolean } }>(
            `select value from system_settings where key = 'call_recording_enabled'`,
          );
          const recordingActive = Boolean(recRes.rows[0]?.value?.enabled);

          await db.query(
            `insert into calls (
              id, contact_id, unit_id, business_number_id, direction, external_call_id,
              call_state, state_rank, voice_used, recording_active, started_at
            ) values ($1, $2, $3, $4, $5, $6, 'pre_accepted', 3, $7, $8, now())`,
            [callId, contactId, unitId, businessNumberId, direction, externalCallId, voiceId, recordingActive],
          );

          sendJson({
            type: 'signaling.pre_accept',
            callId,
            externalCallId,
            webrtcCodec: 'opus/48000/2 <-> pcm16/24000/1',
            warmLatencyMs: Date.now() - warmStart + 12,
          });

          await applyCallLifecycleEvent(db, {
            externalCallId,
            eventDedupKey: `evt-connect-${callId}`,
            newState: 'connected',
          });

          const recPrefix = recordingActive
            ? 'Aviso: esta chamada é gravada conforme a política do Instituto Mix; se preferir, podemos seguir por texto. '
            : '';

          const greeting =
            direction === 'inbound'
              ? `${recPrefix}Oi! Aqui é a Bella, do Instituto Mix. Como posso te ajudar?`
              : `${recPrefix}Oi! Aqui é a Bella, do Instituto Mix. ${callbackPurpose ? `Você pediu um retorno sobre ${callbackPurpose}. ` : ''}Pode falar agora?`;

          currentSession = {
            sessionId: `vs-${crypto.randomUUID().slice(0, 8)}`,
            callId,
            externalCallId,
            conversationId: null,
            contactWaId,
            businessNumberId,
            voiceId,
            signalingState: 'connected',
            warmReadyAtMs: Date.now(),
            turnIndex: 0,
            activeGenerationId: 1,
            activeUtteranceFullText: greeting,
            activeUtteranceMessageId: null,
            activeSpeechStartedAtMs: Date.now(),
            silenceTimer: null,
          };
          sessions.set(currentSession.sessionId, currentSession);

          sendJson({
            type: 'signaling.accepted',
            sessionId: currentSession.sessionId,
            callId,
            voiceId,
            generationId: currentSession.activeGenerationId,
            greetingText: greeting,
            spokenText: applyPronunciationForSpeech(greeting),
            firstSyllableClipped: false,
          });
        } else if (type === 'audio.barge_in' && currentSession) {
          const prevGen = currentSession.activeGenerationId;
          currentSession.activeGenerationId += 1;

          const evalOut = await evaluateAndApplyBargeIn(db, {
            callId: currentSession.callId,
            conversationId: currentSession.conversationId,
            speechDurationMs: Number(msg.speechDurationMs ?? 420),
            rmsEnergy: Number(msg.rmsEnergy ?? 0.08),
            transcriptSnippet: msg.transcriptSnippet ? String(msg.transcriptSnippet) : undefined,
            fullAssistantUtterance: currentSession.activeUtteranceFullText ?? '',
            elapsedPlaybackRatio: Number(msg.elapsedPlaybackRatio ?? 0.45),
            voiceId: 'bella_ptbr',
          });

          sendJson({
            type: 'audio.barge_in_result',
            cancelledGenerationId: prevGen,
            newGenerationId: currentSession.activeGenerationId,
            ...evalOut,
          });
        } else if (type === 'audio.user_turn' && currentSession) {
          currentSession.turnIndex += 1;
          currentSession.activeGenerationId += 1;
          const genId = currentSession.activeGenerationId;
          const userTranscript = String(msg.transcript ?? '').trim();
          if (!userTranscript) return;

          const dbStart = Date.now();
          const turnOut = await handleConversationTurn(db, {
            contactWaId: currentSession.contactWaId,
            businessNumberId: currentSession.businessNumberId,
            modality: 'voice_call_turn',
            text: userTranscript,
            callId: currentSession.callId,
            interactiveHumanMode: true,
          });
          const dbToolMs = Math.max(9, Date.now() - dbStart);

          currentSession.conversationId = turnOut.conversationId;
          currentSession.activeUtteranceFullText = turnOut.replyText;
          currentSession.activeSpeechStartedAtMs = Date.now();

          const networkMs = Number(msg.networkMs ?? 52);
          const vadEosMs = Number(msg.vadEosMs ?? 118);
          const modelFirstSampleMs = Number(msg.modelFirstSampleMs ?? 265);
          const playbackQueueMs = Number(msg.playbackQueueMs ?? 58);
          const totalTurnMs = networkMs + vadEosMs + dbToolMs + modelFirstSampleMs + playbackQueueMs;

          await db.query(
            `insert into voice_turn_metrics (
              call_id, turn_index, environment_mode, measurement_source,
              network_ms, vad_eos_ms, db_tool_ms, model_first_sample_ms, playback_queue_ms,
              total_turn_ms, barge_in_triggered, first_syllable_clipped, voice_id
            ) values ($1, $2, 'demo', 'synthetic_synchronized', $3, $4, $5, $6, $7, $8, false, false, 'bella_ptbr')`,
            [
              currentSession.callId,
              currentSession.turnIndex,
              networkMs,
              vadEosMs,
              dbToolMs,
              modelFirstSampleMs,
              playbackQueueMs,
              totalTurnMs,
            ],
          );

          sendJson({
            type: 'audio.assistant_turn',
            generationId: genId,
            conversationId: turnOut.conversationId,
            replyText: turnOut.replyText,
            spokenText: turnOut.spokenText,
            sources: turnOut.sources,
            toolsInvoked: turnOut.toolsInvoked,
            callShouldEnd: turnOut.callShouldEnd,
            telemetry: {
              networkMs,
              vadEosMs,
              dbToolMs,
              modelFirstSampleMs,
              playbackQueueMs,
              totalTurnMs,
            },
          });

          if (turnOut.callShouldEnd) {
            await applyCallLifecycleEvent(db, {
              externalCallId: currentSession.externalCallId,
              eventDedupKey: `evt-end-${currentSession.callId}`,
              newState: 'ended',
              endReason: 'encerramento_educado_no_fluxo',
              durationSeconds: Math.max(5, Math.round((Date.now() - currentSession.warmReadyAtMs) / 1000)),
            });
            sessions.delete(currentSession.sessionId);
            clearSessionTimers(currentSession);
            currentSession = null;
          }
        } else if (type === 'call.hangup' && currentSession) {
          const durationSec = Math.max(3, Math.round((Date.now() - currentSession.warmReadyAtMs) / 1000));
          await applyCallLifecycleEvent(db, {
            externalCallId: currentSession.externalCallId,
            eventDedupKey: `evt-hangup-${currentSession.callId}-${Date.now()}`,
            newState: 'ended',
            endReason: String(msg.reason ?? 'encerrada_pelo_usuario'),
            durationSeconds: durationSec,
          });
          sendJson({
            type: 'signaling.ended',
            callId: currentSession.callId,
            durationSeconds: durationSec,
          });
          clearSessionTimers(currentSession);
          sessions.delete(currentSession.sessionId);
          currentSession = null;
        }
      } catch (err) {
        sendJson({
          type: 'error',
          message: err instanceof Error ? err.message : 'Erro interno no gateway de voz da Bella.',
        });
      }
    });

    ws.on('close', async () => {
      if (currentSession) {
        const s = currentSession;
        currentSession = null;
        clearSessionTimers(s);
        sessions.delete(s.sessionId);
        await applyCallLifecycleEvent(db, {
          externalCallId: s.externalCallId,
          eventDedupKey: `evt-wsclose-${s.callId}`,
          newState: 'ended',
          endReason: 'transporte_encerrado_recursos_liberados',
          durationSeconds: Math.max(1, Math.round((Date.now() - s.warmReadyAtMs) / 1000)),
        }).catch(() => undefined);
      }
    });
  });

  await new Promise<void>((resolve) => {
    httpServer.listen(port, '127.0.0.1', () => resolve());
  });

  const addr = httpServer.address();
  const actualPort = typeof addr === 'object' && addr ? addr.port : port;

  return {
    port: actualPort,
    getActiveSessionsCount: () => sessions.size,
    async close() {
      for (const client of wss.clients) {
        client.terminate();
      }
      await new Promise<void>((resolve) => wss.close(() => resolve()));
      await new Promise<void>((resolve) => httpServer.close(() => resolve()));
    },
  };
}
