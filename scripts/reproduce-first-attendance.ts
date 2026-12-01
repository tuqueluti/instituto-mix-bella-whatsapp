import { createDatabase } from '../src/db/index.js';
import { importOfficialCatalogs } from '../src/catalog/importer.js';
import { seedDemoEnvironment } from '../src/catalog/seed-demo.js';
import { handleConversationTurn } from '../src/services/attendant-engine.js';
import {
  processNextDueCallback,
  respondToCallPermissionDecision,
} from '../src/services/permissions-and-queue.js';
import { evaluateAndApplyBargeIn } from '../src/voice/gateway.js';

async function runFirstAttendanceScript() {
  const db = await createDatabase({ inMemory: true });
  await importOfficialCatalogs(db);
  await seedDemoEnvironment(db);

  const waId = '5548998881234';
  const businessNumberId = 'bnum-criciuma';
  const baseNow = new Date('2026-12-01T14:00:00-03:00');

  console.log('=== ROTEIRO REPRODUZÍVEL: PRIMEIRO ATENDIMENTO (TEXTO + VOZ + INTERRUPÇÃO) ===\n');

  // Turno 1: Interesse em bolo pra vender
  const t1 = await handleConversationTurn(db, {
    contactWaId: waId,
    contactName: '[DEMO] Juliana Ramos',
    businessNumberId,
    modality: 'text',
    text: 'quero aprender a fazer bolo pra vender',
    now: baseNow,
  });
  console.log('1) Pessoa (Texto): "quero aprender a fazer bolo pra vender"');
  console.log(`   Assistente: ${t1.replyText}\n`);

  // Turno 2: Considerando fazer pães também + informa cidade Criciúma
  const t2 = await handleConversationTurn(db, {
    contactWaId: waId,
    businessNumberId,
    modality: 'text',
    text: 'também estou pensando em fazer pão, moro em Criciúma',
    now: new Date(baseNow.getTime() + 30_000),
  });
  console.log('2) Pessoa (Texto): "também estou pensando em fazer pão, moro em Criciúma"');
  console.log(`   Assistente: ${t2.replyText}\n`);

  // Turno 3: Volta para Confeitaria e pede retorno "me liga depois das quatro"
  await handleConversationTurn(db, {
    contactWaId: waId,
    businessNumberId,
    modality: 'text',
    text: 'vou ficar com Confeitaria mesmo',
    now: new Date(baseNow.getTime() + 45_000),
  });

  const t3 = await handleConversationTurn(db, {
    contactWaId: waId,
    businessNumberId,
    modality: 'audio_note',
    text: 'me liga depois das quatro',
    now: new Date(baseNow.getTime() + 60_000),
  });
  console.log('3) Pessoa (Áudio no chat): "me liga depois das quatro"');
  console.log(`   Assistente: ${t3.replyText}\n`);

  // Turno 4: Aceita a permissão oficial de chamada no WhatsApp
  const perm = await respondToCallPermissionDecision(db, {
    businessNumberId,
    contactId: t3.contactId,
    decision: 'temporary',
    now: new Date(baseNow.getTime() + 90_000),
  });
  console.log(`4) Aceite oficial WhatsApp Calling registrado: estado=${perm.permissionState}, retornos liberados=${perm.activatedCallbacks}\n`);

  // Turno 5: No horário combinado (16:15 America/Sao_Paulo), worker revalida permissão, fuso e origina a chamada
  const dialTime = new Date('2026-12-01T16:16:00-03:00');
  const workerOut = await processNextDueCallback(db, {
    workerId: 'cli-repro-worker',
    now: dialTime,
  });
  console.log(`5) Worker às 16:16 (-03:00): outcome=${workerOut.outcome} | callId=${workerOut.callId} | ${workerOut.reason}\n`);

  // Turno 6: Pessoa interrompe no meio da fala ("na verdade, queria saber se tem à noite")
  const barge = await evaluateAndApplyBargeIn(db, {
    callId: workerOut.callId!,
    conversationId: t3.conversationId,
    speechDurationMs: 520,
    rmsEnergy: 0.095,
    transcriptSnippet: 'na verdade, queria saber se tem à noite',
    fullAssistantUtterance:
      'Oi, aqui é a assistente virtual do Instituto Mix. Você pediu um retorno sobre o curso de Confeitaria. Temos turmas abertas de manhã e à tarde.',
    elapsedPlaybackRatio: 0.55,
  });
  console.log(`6) Interrupção (Barge-in): cortado em ${barge.bargeInStopMs}ms | Trecho preservado: "${barge.preservedPlayedText}"\n`);

  const t6 = await handleConversationTurn(db, {
    contactWaId: waId,
    businessNumberId,
    modality: 'voice_call_turn',
    text: 'na verdade, queria saber se tem à noite',
    callId: workerOut.callId,
    now: new Date(dialTime.getTime() + 15_000),
  });
  console.log('7) Resposta à pergunta após corte (grade noturna ausente na unidade):');
  console.log(`   Assistente (Voz): ${t6.spokenText}\n`);

  // Turno 7: Pessoa aceita encaminhar à unidade -> Consultor recebe resumo completo
  const t7 = await handleConversationTurn(db, {
    contactWaId: waId,
    businessNumberId,
    modality: 'voice_call_turn',
    text: 'sim, pode encaminhar pra unidade',
    callId: workerOut.callId,
    now: new Date(dialTime.getTime() + 25_000),
  });
  console.log('8) Encaminhamento confirmado:');
  console.log(`   Assistente: ${t7.replyText}`);

  const convCheck = await db.query<{ handoff_summary: string; handler_mode: string }>(
    'select handoff_summary, handler_mode from conversations where id = $1',
    [t3.conversationId],
  );
  console.log(`\n9) Estado visto pelo consultor da unidade (handler_mode=${convCheck.rows[0]?.handler_mode}):`);
  console.log(`   ${convCheck.rows[0]?.handoff_summary}\n`);

  await db.close();
}

runFirstAttendanceScript().catch((err) => {
  console.error(err);
  process.exit(1);
});
