import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import WebSocket from 'ws';
import { createDatabase, type AppDatabase } from '../src/db/index.js';
import { importOfficialCatalogs } from '../src/catalog/importer.js';
import { seedDemoEnvironment } from '../src/catalog/seed-demo.js';
import { handleConversationTurn } from '../src/services/attendant-engine.js';
import {
  applyCallLifecycleEvent,
  atualizarPreferenciaContato,
  previewBatchCallbacks,
  processNextDueCallback,
  respondToCallPermissionDecision,
  solicitarPermissaoEProgramarRetorno,
} from '../src/services/permissions-and-queue.js';
import { evaluateAndApplyBargeIn, startVoiceGatewayServer } from '../src/voice/gateway.js';
import { createApiApp } from '../src/server/app.js';
import http from 'node:http';

describe('Homologação e Aceite · 13 Cenários Reproduzíveis Instituto Mix', () => {
  let db: AppDatabase;

  beforeEach(async () => {
    db = await createDatabase({ inMemory: true });
    await importOfficialCatalogs(db);
    await seedDemoEnvironment(db);
  });

  afterEach(async () => {
    await db.close();
  });

  it('Coleta inicial importa integralmente catálogos nacional (81), franqueadora (90), graduação (27), Tecmix (3), EJA (1), trânsito (8) e serviços (19)', async () => {
    const report = await importOfficialCatalogs(db);
    expect(report.nationalCardsFound).toBe(81);
    expect(report.nationalDirectFichas).toBe(74);
    expect(report.nationalAreaConfirmedOnly).toBe(7);
    expect(report.franchisorTitlesListed).toBe(90);
    expect(report.graduacoesImported).toBe(27);
    expect(report.tecmixImported).toBe(3);
    expect(report.ejaImported).toBe(1);
    expect(report.transitoImported).toBe(8);
    expect(report.programsAndChannelsImported).toBe(19);
    expect(report.historicalBlockedCount).toBeGreaterThanOrEqual(1); // Gerencia AI bloqueado p/ oferta automática
  });

  it('Cenário 1: "Quero trabalhar com doces" e depois "prefiro fazer pão" recupera Confeitaria, depois Panificação, explica diferença e conserva a cidade', async () => {
    const waId = '5548991000001';
    const t1 = await handleConversationTurn(db, {
      contactWaId: waId,
      businessNumberId: 'bnum-criciuma',
      modality: 'text',
      text: 'Quero trabalhar com doces em Criciúma',
    });
    expect(t1.replyText).toContain('Confeitaria');
    expect(t1.replyText).toContain('Criciúma');

    const t2 = await handleConversationTurn(db, {
      contactWaId: waId,
      businessNumberId: 'bnum-criciuma',
      modality: 'text',
      text: 'prefiro fazer pão',
    });
    expect(t2.replyText).toContain('Confeitaria');
    expect(t2.replyText).toContain('Panificação');
    expect(t2.replyText).toContain('Criciúma'); // Cidade conservada!
  });

  it('Cenário 2: "Quais são os valores do Instituto?" seguido de "qual o valor do curso?" distingue valores institucionais de preço', async () => {
    const waId = '5548991000002';
    const t1 = await handleConversationTurn(db, {
      contactWaId: waId,
      businessNumberId: 'bnum-criciuma',
      modality: 'text',
      text: 'Quais são os valores do Instituto?',
    });
    for (const v of ['Qualidade', 'Confiança', 'Comprometimento', 'Profissionalismo', 'Integridade', 'Sinergia']) {
      expect(t1.replyText).toContain(v);
    }

    const t2 = await handleConversationTurn(db, {
      contactWaId: waId,
      businessNumberId: 'bnum-criciuma',
      modality: 'text',
      text: 'qual o valor do curso?',
    });
    expect(t2.replyText.toLowerCase()).toMatch(/qual curso|qual cidade/);
  });

  it('Cenário 3: Técnico, profissionalizante e graduação com nomes próximos identificam linha e instituição e pedem esclarecimento', async () => {
    const rAdmin = await handleConversationTurn(db, {
      contactWaId: '5548991000031',
      businessNumberId: 'bnum-criciuma',
      modality: 'text',
      text: 'quero estudar administração',
    });
    expect(rAdmin.replyText).toContain('Instituto Mix');
    expect(rAdmin.replyText).toContain('Centro Universitário IM');
    expect(rAdmin.replyText).toContain('qualificação profissional');

    const rTec = await handleConversationTurn(db, {
      contactWaId: '5548991000032',
      businessNumberId: 'bnum-criciuma',
      modality: 'text',
      text: 'quero um técnico que ensine redes e hardware',
    });
    expect(rTec.replyText).toContain('Técnico em Informática');
    expect(rTec.replyText).toContain('Tecmix');

    const rSql = await handleConversationTurn(db, {
      contactWaId: '5548991000033',
      businessNumberId: 'bnum-criciuma',
      modality: 'text',
      text: 'quero fazer faculdade e trabalhar com SQL',
    });
    expect(rSql.replyText).toContain('Banco de Dados');
    expect(rSql.replyText).toContain('Centro Universitário IM');
  });

  it('Cenário 4: Preço vencido, turma ausente ou desconto de outra escola indicam dado pendente e preservam validade nas fontes', async () => {
    // Informática em Criciúma está com valid_until vencido (15/11/2026)
    const rExpired = await handleConversationTurn(db, {
      contactWaId: '5548991000041',
      businessNumberId: 'bnum-criciuma',
      modality: 'text',
      text: 'qual o valor de Informática em Criciúma?',
      now: new Date('2026-12-01T14:00:00-03:00'),
    });
    expect(rExpired.replyText).toContain('venceu');
    expect(rExpired.replyText).not.toContain('199,00'); // Não oferta valor vencido!
    expect(rExpired.sources.some((s) => s.validUntil?.includes('2026-11-15'))).toBe(true);

    // Desconto de outra escola (Nova Veneza) pedido em Criciúma
    const rOtherDiscount = await handleConversationTurn(db, {
      contactWaId: '5548991000042',
      businessNumberId: 'bnum-criciuma',
      modality: 'text',
      text: 'quero fazer Confeitaria à tarde em Criciúma com o mesmo desconto de outra escola',
      now: new Date('2026-12-01T14:00:00-03:00'),
    });
    expect(rOtherDiscount.replyText).toContain('condições comerciais próprias');
  });

  it('Cenário 5: Chamada pelo WhatsApp iniciada pela pessoa faz pre_accept + accept sem cortar 1ª sílaba e libera sessão ao desligar', async () => {
    const gw = await startVoiceGatewayServer(db, 0);
    const events: Array<Record<string, unknown>> = [];

    await new Promise<void>((resolve, reject) => {
      const ws = new WebSocket(`ws://127.0.0.1:${gw.port}/ws/voice`);
      ws.on('open', () => {
        ws.send(
          JSON.stringify({
            type: 'call.start_inbound',
            contactWaId: '5548991000005',
            businessNumberId: 'bnum-criciuma',
          }),
        );
      });
      ws.on('message', (raw) => {
        const msg = JSON.parse(String(raw)) as Record<string, unknown>;
        events.push(msg);
        if (msg.type === 'signaling.accepted') {
          expect(msg.firstSyllableClipped).toBe(false);
          expect(String(msg.greetingText)).toMatch(/^Oi, aqui é a Bella, assistente virtual do Instituto Mix/);
          expect(gw.getActiveSessionsCount()).toBe(1);
          ws.send(JSON.stringify({ type: 'call.hangup', reason: 'cliente_desligou' }));
        }
        if (msg.type === 'signaling.ended') {
          ws.close();
          resolve();
        }
      });
      ws.on('error', reject);
    });

    expect(events.some((e) => e.type === 'signaling.pre_accept')).toBe(true);
    expect(gw.getActiveSessionsCount()).toBe(0);
    await gw.close();
  });

  it('Cenário 6: Retorno autorizado e agendado numa outra unidade/fuso (Manaus UTC-4) disca pelo único número autorizado no horário certo', async () => {
    const contactRes = await db.query<{ id: string }>(
      `insert into contacts (id, wa_id, display_name, preferred_city, is_demo)
       values ('contact-manaus-fuso', '5592991112233', '[DEMO] Clara Manaus', 'Manaus', true)
       returning id`,
    );
    const contactId = contactRes.rows[0]!.id;

    await respondToCallPermissionDecision(db, {
      businessNumberId: 'bnum-manaus-centro',
      contactId,
      decision: 'temporary',
      now: new Date('2026-12-01T13:00:00-04:00'),
    });

    const sched = await solicitarPermissaoEProgramarRetorno(db, {
      contactId,
      unitId: 'unit-manaus-centro',
      businessNumberId: 'bnum-manaus-centro',
      formationId: 'profissionalizante:confeitaria',
      origin: 'teste_homologacao',
      purpose: 'Retorno Confeitaria Manaus',
      scheduleExpression: 'depois das quatro',
      idempotencyKey: 'idem-manaus-fuso-1',
      now: new Date('2026-12-01T13:00:00-04:00'),
    });

    expect(sched.timezone).toBe('America/Manaus');
    // 16:15 America/Manaus (-04:00) === 20:15 UTC!
    expect(sched.scheduledForUtc).toBe('2026-12-01T20:15:00.000Z');

    const dialedNumbers: string[] = [];
    const out = await processNextDueCallback(db, {
      workerId: 'worker-manaus-test',
      now: new Date('2026-12-01T20:16:00.000Z'), // 16:16 local Manaus
      dialer: async (req) => {
        dialedNumbers.push(req.businessNumberId);
        return { status: 'connected', externalCallId: 'wacall.manaus.001' };
      },
    });

    expect(out.outcome).toBe('dialed');
    expect(dialedNumbers).toEqual(['bnum-manaus-centro']);
  });

  it('Cenário 7: Permissão vencida, recusada, revogada na fila ou concedida a outro número gera ZERO chamadas originadas', async () => {
    let callsOriginated = 0;
    const countingDialer = async () => {
      callsOriginated += 1;
      return { status: 'connected' as const, externalCallId: `unexpected-${callsOriginated}` };
    };

    const now = new Date('2026-12-01T15:00:00-03:00');

    // Caso A: Permissão concedida a bnum-criciuma, mas retorno agendado em bnum-nova-veneza!
    await db.query(
      `insert into contacts (id, wa_id, display_name) values ('c-other-num', '5548997000001', 'Teste Outro Número')`,
    );
    await respondToCallPermissionDecision(db, {
      businessNumberId: 'bnum-criciuma',
      contactId: 'c-other-num',
      decision: 'temporary',
      now,
    });
    await db.query(
      `insert into callbacks (
        id, contact_id, unit_id, business_number_id, origin, purpose, local_timezone,
        scheduled_local_label, scheduled_for_utc, queue_state, idempotency_key
      ) values (
        'cb-wrong-num', 'c-other-num', 'unit-nova-veneza', 'bnum-nova-veneza',
        'teste', 'Teste', 'America/Sao_Paulo', '15:00', $1, 'scheduled', 'idem-wrong-num'
      )`,
      [now.toISOString()],
    );

    // Caso B: Permissão temporária vencida (> 7 dias)
    await db.query(
      `insert into contacts (id, wa_id, display_name) values ('c-expired', '5548997000002', 'Teste Vencida')`,
    );
    await db.query(
      `insert into call_permissions (id, business_number_id, contact_id, state, granted_at, expires_at, provenance)
       values ('p-exp', 'bnum-criciuma', 'c-expired', 'temporary', $1, $2, 'test')`,
      [new Date(now.getTime() - 9 * 86_400_000).toISOString(), new Date(now.getTime() - 2 * 86_400_000).toISOString()],
    );
    await db.query(
      `insert into callbacks (
        id, contact_id, unit_id, business_number_id, origin, purpose, local_timezone,
        scheduled_local_label, scheduled_for_utc, queue_state, idempotency_key
      ) values (
        'cb-exp', 'c-expired', 'unit-criciuma-centro', 'bnum-criciuma',
        'teste', 'Teste', 'America/Sao_Paulo', '15:00', $1, 'scheduled', 'idem-exp'
      )`,
      [now.toISOString()],
    );

    // Caso C: Recusada e Caso D: Revogada enquanto na fila
    await db.query(
      `insert into contacts (id, wa_id, display_name) values
        ('c-rejected', '5548997000003', 'Teste Recusada'),
        ('c-revoked', '5548997000004', 'Teste Revogada')`,
    );
    await respondToCallPermissionDecision(db, {
      businessNumberId: 'bnum-criciuma',
      contactId: 'c-rejected',
      decision: 'rejected',
      now,
    });
    await respondToCallPermissionDecision(db, {
      businessNumberId: 'bnum-criciuma',
      contactId: 'c-revoked',
      decision: 'temporary',
      now,
    });
    await db.query(
      `insert into callbacks (
        id, contact_id, unit_id, business_number_id, origin, purpose, local_timezone,
        scheduled_local_label, scheduled_for_utc, queue_state, idempotency_key
      ) values
        ('cb-rej', 'c-rejected', 'unit-criciuma-centro', 'bnum-criciuma', 'teste', 'Teste', 'America/Sao_Paulo', '15:00', $1, 'scheduled', 'idem-rej'),
        ('cb-rev', 'c-revoked', 'unit-criciuma-centro', 'bnum-criciuma', 'teste', 'Teste', 'America/Sao_Paulo', '15:00', $1, 'scheduled', 'idem-rev')`,
      [now.toISOString()],
    );
    // Revoga antes do worker consumir!
    await respondToCallPermissionDecision(db, {
      businessNumberId: 'bnum-criciuma',
      contactId: 'c-revoked',
      decision: 'revoked',
      now,
    });

    for (let i = 0; i < 5; i++) {
      await processNextDueCallback(db, { workerId: 'w-zero-calls', now, dialer: countingDialer });
    }

    expect(callsOriginated).toBe(0);
  });

  it('Cenário 8: Clique duplicado, webhook repetido e falha/timeout após envio produzem apenas 1 operação comercial e reconciliam sem rediscar', async () => {
    const now = new Date('2026-12-01T15:00:00-03:00');

    // Webhook repetido com mesmo externalMessageId
    const w1 = await handleConversationTurn(db, {
      contactWaId: '5548998000008',
      businessNumberId: 'bnum-criciuma',
      modality: 'text',
      text: 'quero fazer unha',
      externalMessageId: 'wamid.dup.001',
      now,
    });
    const w2 = await handleConversationTurn(db, {
      contactWaId: '5548998000008',
      businessNumberId: 'bnum-criciuma',
      modality: 'text',
      text: 'quero fazer unha',
      externalMessageId: 'wamid.dup.001',
      now,
    });
    expect(w1.deduplicated).toBe(false);
    expect(w2.deduplicated).toBe(true);

    // Clique duplicado em programar retorno (mesma idempotencyKey)
    await respondToCallPermissionDecision(db, {
      businessNumberId: 'bnum-criciuma',
      contactId: w1.contactId,
      decision: 'temporary',
      now,
    });
    const s1 = await solicitarPermissaoEProgramarRetorno(db, {
      contactId: w1.contactId,
      unitId: 'unit-criciuma-centro',
      businessNumberId: 'bnum-criciuma',
      origin: 'painel',
      purpose: 'Manicure',
      scheduleExpression: 'às 15h00',
      idempotencyKey: 'double-click-key-01',
      now: new Date('2026-12-01T14:00:00-03:00'),
    });
    const s2 = await solicitarPermissaoEProgramarRetorno(db, {
      contactId: w1.contactId,
      unitId: 'unit-criciuma-centro',
      businessNumberId: 'bnum-criciuma',
      origin: 'painel',
      purpose: 'Manicure',
      scheduleExpression: 'às 15h00',
      idempotencyKey: 'double-click-key-01',
      now: new Date('2026-12-01T14:00:00-03:00'),
    });
    expect(s1.callbackId).toBe(s2.callbackId);

    // Timeout após envio na 1ª execução -> Reconcilia na 2ª sem disparar 2ª chamada!
    let dialInvocations = 0;
    const firstTick = await processNextDueCallback(db, {
      workerId: 'worker-crash-1',
      now: new Date('2026-12-01T15:05:00-03:00'),
      dialer: async () => {
        dialInvocations += 1;
        return { status: 'timeout_unknown', externalCallId: 'wacall.timeout.99' };
      },
    });
    expect(firstTick.outcome).toBe('dialed');
    expect(dialInvocations).toBe(1);

    const secondTick = await processNextDueCallback(db, {
      workerId: 'worker-restarted-2',
      now: new Date('2026-12-01T15:06:00-03:00'),
      dialer: async () => {
        dialInvocations += 1;
        return { status: 'connected', externalCallId: 'should-never-happen' };
      },
    });
    expect(secondTick.outcome).toBe('reconciled_existing_call');
    expect(dialInvocations).toBe(1); // ZERO rediscagem duplicada!

    // Eventos fora de ordem no ciclo de vida da chamada convergem
    await applyCallLifecycleEvent(db, {
      externalCallId: 'wacall.timeout.99',
      eventDedupKey: 'evt-ended-1',
      newState: 'ended',
    });
    const outOfOrder = await applyCallLifecycleEvent(db, {
      externalCallId: 'wacall.timeout.99',
      eventDedupKey: 'evt-ringing-late',
      newState: 'ringing',
    });
    expect(outOfOrder.currentState).toBe('ended');
  });

  it('Cenário 9: Pessoa fala por cima do bot, faz backchannel ("hum") ou corrige a cidade', async () => {
    const t1 = await handleConversationTurn(db, {
      contactWaId: '5548998000009',
      businessNumberId: 'bnum-criciuma',
      modality: 'voice_call_turn',
      text: 'quero fazer Manicure em Criciúma',
    });

    // Backchannel curto ("hum") NÃO deve interromper!
    const nonInterrupt = await evaluateAndApplyBargeIn(db, {
      callId: 'call-demo-baseline-1',
      conversationId: t1.conversationId,
      speechDurationMs: 110,
      rmsEnergy: 0.03,
      transcriptSnippet: 'hum',
      fullAssistantUtterance: t1.spokenText,
      elapsedPlaybackRatio: 0.3,
    });
    expect(nonInterrupt.interrupted).toBe(false);
    expect(nonInterrupt.falseBargeIn).toBe(true);

    // Interrupção clara corta em <= 250ms e preserva só a parte reproduzida!
    const realInterrupt = await evaluateAndApplyBargeIn(db, {
      callId: 'call-demo-baseline-1',
      conversationId: t1.conversationId,
      speechDurationMs: 540,
      rmsEnergy: 0.09,
      transcriptSnippet: 'na verdade moro em Nova Veneza',
      fullAssistantUtterance: 'A turma de Manicure em Criciúma acontece às terças com material completo incluso.',
      elapsedPlaybackRatio: 0.35,
    });
    expect(realInterrupt.interrupted).toBe(true);
    expect(realInterrupt.bargeInStopMs).toBeLessThanOrEqual(250);
    expect(realInterrupt.preservedPlayedText).not.toContain('material completo incluso');

    // Correção de cidade no turno seguinte já consulta Nova Veneza!
    const t2 = await handleConversationTurn(db, {
      contactWaId: '5548998000009',
      businessNumberId: 'bnum-criciuma',
      modality: 'voice_call_turn',
      text: 'na verdade moro em Nova Veneza',
    });
    expect(t2.replyText).toContain('Nova Veneza');
    expect(t2.replyText).toContain('239,00');
  });

  it('Cenário 10: "Quero uma pessoa" transfere com resumo e pausa a IA; "não me liguem mais" bloqueia retornos e resiste a novo lote', async () => {
    // Parte A: "Quero uma pessoa"
    const waHuman = '5548998000010';
    await handleConversationTurn(db, {
      contactWaId: waHuman,
      businessNumberId: 'bnum-criciuma',
      modality: 'text',
      text: 'quero aprender a fazer bolo pra vender em Criciúma',
    });
    const handoffTurn = await handleConversationTurn(db, {
      contactWaId: waHuman,
      businessNumberId: 'bnum-criciuma',
      modality: 'text',
      text: 'quero uma pessoa',
    });
    expect(handoffTurn.toolsInvoked.some((t) => t.toolName === 'transferir_para_pessoa')).toBe(true);

    // Próxima mensagem não gera resposta da IA enquanto consultor humano estiver ativo!
    const afterHandoff = await handleConversationTurn(db, {
      contactWaId: waHuman,
      businessNumberId: 'bnum-criciuma',
      modality: 'text',
      text: 'oi, tem alguém aí?',
    });
    expect(afterHandoff.suppressedBecauseHumanActive).toBe(true);

    // Parte B: "não me liguem mais" + resistência a novo lote importado
    const waOptOut = '5548998000099';
    const first = await handleConversationTurn(db, {
      contactWaId: waOptOut,
      businessNumberId: 'bnum-criciuma',
      modality: 'text',
      text: 'quero Barbeiro em Criciúma, me liga depois das quatro',
      now: new Date('2026-12-01T13:00:00-03:00'),
    });
    const optOutTurn = await handleConversationTurn(db, {
      contactWaId: waOptOut,
      businessNumberId: 'bnum-criciuma',
      modality: 'text',
      text: 'mudei de ideia, não me ligue mais',
      now: new Date('2026-12-01T13:05:00-03:00'),
    });
    expect(optOutTurn.replyText).toContain('cancelei');

    // Novo lote importado tentando incluir esse contato permanece BLOQUEADO!
    const batchPrev = await previewBatchCallbacks(db, {
      unitId: 'unit-criciuma-centro',
      businessNumberId: 'bnum-criciuma',
      contactIds: [first.contactId],
    });
    expect(batchPrev.blockedOrOptOut).toBe(1);
    expect(batchPrev.eligibleNow).toBe(0);
  });

  it('Cenário 11: Curso presente no catálogo nacional e ausente na cidade explica o curso e oferece encaminhamento sem inventar oferta', async () => {
    const out = await handleConversationTurn(db, {
      contactWaId: '5548998000011',
      businessNumberId: 'bnum-nova-veneza',
      modality: 'text',
      text: 'quero fazer Instalador de Fibra Óptica em Nova Veneza',
    });
    expect(out.replyText).toContain('Instalador de Fibra Óptica');
    expect(out.replyText).toContain('catálogo nacional');
    expect(out.replyText).toContain('ainda não publicou turma ou valores vigentes');
  });

  it('Cenário 12: Duas franquias, mesma pessoa, permissões diferentes -> isolamento total de permissão e histórico RBAC', async () => {
    const sharedPersonWa = '5548998000012';

    const criciumaConv = await handleConversationTurn(db, {
      contactWaId: sharedPersonWa,
      businessNumberId: 'bnum-criciuma',
      modality: 'text',
      text: 'quero fazer Barbeiro em Criciúma',
    });
    await respondToCallPermissionDecision(db, {
      businessNumberId: 'bnum-criciuma',
      contactId: criciumaConv.contactId,
      decision: 'temporary',
    });

    // Segunda franquia (Nova Veneza) conversa com a mesma pessoa
    await handleConversationTurn(db, {
      contactWaId: sharedPersonWa,
      businessNumberId: 'bnum-nova-veneza',
      modality: 'text',
      text: 'quero saber de Manicure em Nova Veneza',
    });

    // Operador de Nova Veneza tenta abrir conversa de Criciúma via API -> 403 Forbidden!
    const app = createApiApp(db);
    const srv = http.createServer(app);
    await new Promise<void>((r) => srv.listen(0, '127.0.0.1', () => r()));
    const port = (srv.address() as { port: number }).port;

    const forbiddenRes = await fetch(`http://127.0.0.1:${port}/api/conversations/${criciumaConv.conversationId}`, {
      headers: { 'x-operator-token': 'demo-token-novaveneza' },
    });
    expect(forbiddenRes.status).toBe(403);

    // E tentativa de discagem por Nova Veneza sem permissão própria -> 409 Conflict (não herda a de Criciúma!)
    const listNvRes = await fetch(`http://127.0.0.1:${port}/api/conversations`, {
      headers: { 'x-operator-token': 'demo-token-novaveneza' },
    });
    const listNvJson = (await listNvRes.json()) as { conversations: Array<{ id: string; contact_id: string }> };
    const nvConv = listNvJson.conversations.find((c) => c.contact_id === criciumaConv.contactId)!;

    const dialNvRes = await fetch(`http://127.0.0.1:${port}/api/conversations/${nvConv.id}/dial-now`, {
      method: 'POST',
      headers: { 'x-operator-token': 'demo-token-novaveneza' },
    });
    expect(dialNvRes.status).toBe(409);

    srv.close();
  });

  it('Cenário 13: Queda do serviço de voz ou unidade fora do horário preserva contexto e oferece alternativa real sem afirmação fictícia', async () => {
    const degraded = await handleConversationTurn(db, {
      contactWaId: '5548998000013',
      businessNumberId: 'bnum-criciuma',
      modality: 'voice_call_turn',
      text: 'quero saber de Confeitaria em Criciúma',
      voiceServiceDegraded: true,
    });
    expect(degraded.replyText).toContain('instabilidade na conexão de voz');
    expect(degraded.replyText).toContain('conversa de texto do WhatsApp');

    // Fora de horário (22:30 local) -> adia retorno sem discar!
    await respondToCallPermissionDecision(db, {
      businessNumberId: 'bnum-criciuma',
      contactId: degraded.contactId,
      decision: 'temporary',
      now: new Date('2026-12-01T18:00:00-03:00'),
    });
    await db.query(
      `insert into callbacks (
        id, contact_id, unit_id, business_number_id, origin, purpose, local_timezone,
        scheduled_local_label, scheduled_for_utc, queue_state, idempotency_key
      ) values (
        'cb-late-night', $1, 'unit-criciuma-centro', 'bnum-criciuma',
        'teste', 'Confeitaria', 'America/Sao_Paulo', '22:30', '2026-12-02T01:30:00.000Z', 'scheduled', 'idem-late'
      )`,
      [degraded.contactId],
    );

    const nightTick = await processNextDueCallback(db, {
      workerId: 'w-night',
      now: new Date('2026-12-02T01:35:00.000Z'), // 22:35 em Criciúma!
    });
    expect(nightTick.outcome).toBe('deferred_outside_hours');
  });
});
