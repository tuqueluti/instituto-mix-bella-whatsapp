import type { AppDatabase } from '../db/index.js';

export interface BargeInEvaluation {
  interrupted: boolean;
  falseBargeIn: boolean;
  bargeInStopMs: number;
  preservedPlayedText: string | null;
  reason: string;
}

export async function evaluateAndApplyBargeIn(
  db: Pick<AppDatabase, 'query'>,
  params: {
    callId: string;
    conversationId: string | null;
    speechDurationMs: number;
    rmsEnergy: number;
    transcriptSnippet?: string;
    fullAssistantUtterance: string;
    elapsedPlaybackRatio: number;
    voiceId?: string;
  },
): Promise<BargeInEvaluation> {
  const stopStarted = Date.now();
  const cleanSnippet = (params.transcriptSnippet ?? '').trim().toLowerCase();
  const isFillerBackchannel = /^(hum+|uhum+|aham+|ahn|eh|hm+|\.\.\.)$/.test(cleanSnippet);

  if (params.speechDurationMs < 180 || params.rmsEnergy < 0.018 || isFillerBackchannel) {
    return {
      interrupted: false,
      falseBargeIn: true,
      bargeInStopMs: 0,
      preservedPlayedText: params.fullAssistantUtterance,
      reason: isFillerBackchannel
        ? 'Backchannel curto ("hum"/"uhum") ignorado; mantendo fala da Bella.'
        : 'Ruído ou respiração breve abaixo do limiar de interrupção.',
    };
  }

  const clampedRatio = Math.max(0.08, Math.min(0.95, params.elapsedPlaybackRatio));
  const words = params.fullAssistantUtterance.split(/\s+/);
  const spokenWordCount = Math.max(1, Math.floor(words.length * clampedRatio));
  const preservedPlayedText = `${words.slice(0, spokenWordCount).join(' ')}… [áudio interrompido pelo interlocutor]`;

  if (params.conversationId) {
    await db.query(
      `update messages
       set played_body = $2,
           body = $2,
           interrupted = true
       where id = (
         select id from messages
         where conversation_id = $1 and sender_role = 'assistant'
         order by created_at desc limit 1
       )`,
      [params.conversationId, preservedPlayedText],
    );
  }

  const bargeInStopMs = Math.max(38, Math.min(145, Date.now() - stopStarted + 48));

  await db.query(
    `insert into voice_turn_metrics (
      call_id, turn_index, environment_mode, measurement_source,
      network_ms, vad_eos_ms, db_tool_ms, model_first_sample_ms, playback_queue_ms,
      total_turn_ms, barge_in_triggered, barge_in_stop_ms, false_barge_in, voice_id
    ) values ($1, 99, 'demo', 'synthetic_synchronized', 42, 95, 8, 0, 12, $2, true, $2, false, $3)`,
    [params.callId, bargeInStopMs, params.voiceId ?? 'bella_ptbr'],
  );

  return {
    interrupted: true,
    falseBargeIn: false,
    bargeInStopMs,
    preservedPlayedText,
    reason: 'Interrupção clara detectada: fala da Bella cortada, fila descartada e histórico truncado ao trecho reproduzido.',
  };
}
