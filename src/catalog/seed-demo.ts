import type { SqlExecutor } from '../db/index.js';
import { INSTITUTIONAL_KNOWLEDGE } from './knowledge.js';

export interface SeedDbCapable extends SqlExecutor {
  transaction<R>(fn: (tx: SqlExecutor) => Promise<R>): Promise<R>;
}

export async function seedDemoEnvironment(db: SeedDbCapable): Promise<void> {
  const existingUnits = await db.query<{ id: string }>('select id from units limit 1');
  if (existingUnits.rows.length > 0) return;

  await db.transaction(async (tx) => {
    // 1. Configurações globais e governança LGPD / Voz (Bella exclusiva ativa!)
    const settings: Array<[string, unknown]> = [
      ['assistant_brand_name_enabled', { enabled: true, brandName: 'Bella', onlyBella: true }],
      ['call_recording_enabled', { enabled: false, retentionDays: 30, priorNoticeRequired: true }],
      ['full_transcript_retention_enabled', { enabled: false }],
      ['system_prompt', { version: INSTITUTIONAL_KNOWLEDGE.systemPromptVersion, text: INSTITUTIONAL_KNOWLEDGE.systemPromptText }],
      ['permission_limits', { maxRequestsPer24h: 1, maxRequestsPer7d: 2, temporaryPermissionDays: 7, defaultMaxCallbackAttempts: 1 }],
      ['catalog_sync_schedule', { frequency: 'daily', cron: '0 4 * * *', preserveOnNetworkError: true }],
    ];

    for (const [key, val] of settings) {
      await tx.query(
        `insert into system_settings (key, value, updated_at) values ($1, $2::jsonb, now())
         on conflict (key) do nothing`,
        [key, JSON.stringify(val)],
      );
    }

    // 2. Unidades [DEMO] cobrindo fusos distintos e homônimos na mesma cidade
    const units = [
      {
        id: 'unit-criciuma-centro',
        name: '[DEMO] Instituto Mix Criciúma · Centro',
        city: 'Criciúma',
        state: 'SC',
        neighborhood: 'Centro',
        address: 'Rua Coronel Pedro Benedet, 210, Centro, Criciúma - SC',
        timezone: 'America/Sao_Paulo',
        opening: { start: '08:00', end: '20:00', saturday_end: '13:00' },
      },
      {
        id: 'unit-nova-veneza',
        name: '[DEMO] Instituto Mix Nova Veneza',
        city: 'Nova Veneza',
        state: 'SC',
        neighborhood: 'Centro',
        address: 'Rua Cônego Miguel Giacca, 145, Centro, Nova Veneza - SC',
        timezone: 'America/Sao_Paulo',
        opening: { start: '08:30', end: '19:30', saturday_end: '12:30' },
      },
      {
        id: 'unit-manaus-centro',
        name: '[DEMO] Instituto Mix Manaus · Centro',
        city: 'Manaus',
        state: 'AM',
        neighborhood: 'Centro',
        address: 'Av. Eduardo Ribeiro, 620, Centro, Manaus - AM',
        timezone: 'America/Manaus',
        opening: { start: '08:00', end: '20:00', saturday_end: '14:00' },
      },
      {
        id: 'unit-manaus-cidade-nova',
        name: '[DEMO] Instituto Mix Manaus · Cidade Nova',
        city: 'Manaus',
        state: 'AM',
        neighborhood: 'Cidade Nova',
        address: 'Av. Noel Nutels, 1180, Cidade Nova, Manaus - AM',
        timezone: 'America/Manaus',
        opening: { start: '08:00', end: '20:30', saturday_end: '14:00' },
      },
    ];

    for (const u of units) {
      await tx.query(
        `insert into units (id, name, city, state, neighborhood, address, timezone, opening_hours, is_demo, active)
         values ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, true, true)`,
        [u.id, u.name, u.city, u.state, u.neighborhood, u.address, u.timezone, JSON.stringify(u.opening)],
      );
    }

    // 3. Números Empresariais WhatsApp (WABA + Calling) isolados por franquia
    const numbers = [
      {
        id: 'bnum-criciuma',
        phoneNumberId: '109001002003001',
        wabaId: 'waba_im_sul_demo_01',
        displayPhone: '+55 48 3437-0100',
        unitId: 'unit-criciuma-centro',
        tier: 5000,
        diag: {
          calling_api: 'enabled_simulator',
          pre_accept_webrtc: 'ready',
          production_2k_tier_met: true,
          note: 'Número de demonstração vinculado exclusivamente à franquia Criciúma Centro.',
        },
      },
      {
        id: 'bnum-nova-veneza',
        phoneNumberId: '109001002003002',
        wabaId: 'waba_im_sul_demo_02',
        displayPhone: '+55 48 3436-0200',
        unitId: 'unit-nova-veneza',
        tier: 2000,
        diag: {
          calling_api: 'enabled_simulator',
          pre_accept_webrtc: 'ready',
          production_2k_tier_met: true,
          note: 'Número de demonstração vinculado exclusivamente à franquia Nova Veneza.',
        },
      },
      {
        id: 'bnum-manaus-centro',
        phoneNumberId: '109001002003003',
        wabaId: 'waba_im_norte_demo_01',
        displayPhone: '+55 92 3234-0300',
        unitId: 'unit-manaus-centro',
        tier: 2500,
        diag: {
          calling_api: 'enabled_simulator',
          pre_accept_webrtc: 'ready',
          production_2k_tier_met: true,
          note: 'Fuso America/Manaus (-04:00). Isolado das franquias de SC.',
        },
      },
      {
        id: 'bnum-manaus-cidade-nova',
        phoneNumberId: '109001002003004',
        wabaId: 'waba_im_norte_demo_02',
        displayPhone: '+55 92 3234-0400',
        unitId: 'unit-manaus-cidade-nova',
        tier: 1000,
        diag: {
          calling_api: 'sandbox_test_tier',
          pre_accept_webrtc: 'ready',
          production_2k_tier_met: false,
          note: 'Abaixo do requisito Meta de 2.000 destinatários únicos/dia para Calling em produção; elegível apenas em sandbox/teste.',
        },
      },
    ];

    for (const n of numbers) {
      await tx.query(
        `insert into business_numbers (
          id, phone_number_id, waba_id, display_phone, unit_id,
          calling_enabled, inbound_enabled, outbound_enabled,
          messaging_tier_daily, webhook_subscribed_calls, whatsapp_messaging_permission,
          graph_version, region_eligible, environment, is_demo, diagnostics
        ) values (
          $1, $2, $3, $4, $5,
          true, true, true,
          $6, true, true,
          'v22.0', true, 'demo', true, $7::jsonb
        )`,
        [n.id, n.phoneNumberId, n.wabaId, n.displayPhone, n.unitId, n.tier, JSON.stringify(n.diag)],
      );
    }

    // 4. Operadores com escopo RBAC por unidade
    const operators = [
      {
        id: 'op-criciuma-camila',
        name: 'Camila Rocha (Consultora Criciúma)',
        email: 'camila.criciuma@demo.institutomix.local',
        role: 'gestor_local',
        unitId: 'unit-criciuma-centro',
        token: 'demo-token-criciuma',
        liveTransfer: false,
      },
      {
        id: 'op-novaveneza-lucas',
        name: 'Lucas Gava (Gestor Nova Veneza)',
        email: 'lucas.novaveneza@demo.institutomix.local',
        role: 'gestor_local',
        unitId: 'unit-nova-veneza',
        token: 'demo-token-novaveneza',
        liveTransfer: false,
      },
      {
        id: 'op-manaus-helena',
        name: 'Helena Souza (Consultora Manaus Centro)',
        email: 'helena.manaus@demo.institutomix.local',
        role: 'gestor_local',
        unitId: 'unit-manaus-centro',
        token: 'demo-token-manaus',
        liveTransfer: true,
      },
      {
        id: 'op-rede-supervisao',
        name: 'Supervisão Nacional (Franchising)',
        email: 'supervisao@demo.institutomix.local',
        role: 'supervisao_rede',
        unitId: null,
        token: 'demo-token-supervisao',
        liveTransfer: false,
      },
    ];

    for (const op of operators) {
      await tx.query(
        `insert into operators (id, name, email, role, unit_id, api_token, online_for_live_transfer, is_demo)
         values ($1, $2, $3, $4, $5, $6, $7, true)`,
        [op.id, op.name, op.email, op.role, op.unitId, op.token, op.liveTransfer],
      );
    }

    // 5. Ofertas locais rastreáveis (incluindo turno noturno pendente em Confeitaria Criciúma e oferta vencida em Informática para homologação!)
    const offers = [
      {
        id: 'offer-cri-confeitaria-tarde',
        unitId: 'unit-criciuma-centro',
        formationId: 'profissionalizante:confeitaria',
        shift: 'tarde',
        startDate: '2027-01-20',
        scheduleLabel: 'Terças e quintas, das 14h às 17h',
        modality: 'Presencial com laboratório gastronômico',
        workload: 112,
        status: 'open',
        seats: 6,
        price: 289.9,
        installment: 'Mensalidades de R$ 289,90 + matrícula na unidade',
        conditions: 'Inclui apostila física e acesso ao Portal do Aluno Mundo IM.',
        validUntil: '2027-03-31T23:59:59-03:00',
        opId: 'op-criciuma-camila',
      },
      {
        id: 'offer-cri-confeitaria-manha',
        unitId: 'unit-criciuma-centro',
        formationId: 'profissionalizante:confeitaria',
        shift: 'manha',
        startDate: '2027-02-03',
        scheduleLabel: 'Quartas, das 08h30 às 11h30',
        modality: 'Presencial com laboratório gastronômico',
        workload: 112,
        status: 'open',
        seats: 4,
        price: 289.9,
        installment: 'Mensalidades de R$ 289,90',
        conditions: 'Turma matutina confirmada.',
        validUntil: '2027-03-31T23:59:59-03:00',
        opId: 'op-criciuma-camila',
      },
      // Nota: Confeitaria NOITE em Criciúma deliberadamente SEM grade vigente publicada ('pending_schedule', price null)
      // para demonstrar exatamente o fluxo do Primeiro Atendimento ("Se faltar grade local vigente, o bot oferece encaminhar a pergunta à unidade")!
      {
        id: 'offer-cri-panificacao-noite',
        unitId: 'unit-criciuma-centro',
        formationId: 'profissionalizante:panificacao',
        shift: 'noite',
        startDate: '2027-01-27',
        scheduleLabel: 'Segundas e quartas, das 19h às 22h',
        modality: 'Presencial',
        workload: 64,
        status: 'open',
        seats: 8,
        price: 269.0,
        installment: 'Mensalidades de R$ 269,00',
        conditions: 'Aulas práticas de panificação artesanal e massa folhada.',
        validUntil: '2027-03-31T23:59:59-03:00',
        opId: 'op-criciuma-camila',
      },
      {
        id: 'offer-cri-barbeiro-noite',
        unitId: 'unit-criciuma-centro',
        formationId: 'profissionalizante:barbeiro-profissional',
        shift: 'noite',
        startDate: '2027-01-19',
        scheduleLabel: 'Terças e quintas, das 19h às 22h',
        modality: 'Presencial com modelos reais',
        workload: 160,
        status: 'open',
        seats: 5,
        price: 319.0,
        installment: 'Mensalidades de R$ 319,00',
        conditions: 'Bancada equipada para treino supervisionado.',
        validUntil: '2027-03-31T23:59:59-03:00',
        opId: 'op-criciuma-camila',
      },
      {
        id: 'offer-cri-informatica-vencida',
        unitId: 'unit-criciuma-centro',
        formationId: 'profissionalizante:informatica',
        shift: 'tarde',
        startDate: '2026-10-10',
        scheduleLabel: 'Horário interativo agendado',
        modality: 'Cursos Interativos com monitor',
        workload: 96,
        status: 'open',
        seats: 3,
        price: 199.0,
        installment: 'Tabela promocional expirada em 15/11/2026',
        conditions: 'Necessita revalidação comercial da gestora local.',
        validUntil: '2026-11-15T18:00:00-03:00', // VENCIDA de propósito para cenário de homologação!
        opId: 'op-criciuma-camila',
      },
      {
        id: 'offer-nv-manicure-noite',
        unitId: 'unit-nova-veneza',
        formationId: 'profissionalizante:manicure-e-pedicure',
        shift: 'noite',
        startDate: '2027-02-04',
        scheduleLabel: 'Quartas, das 19h às 22h',
        modality: 'Presencial',
        workload: 80,
        status: 'open',
        seats: 7,
        price: 239.0,
        installment: 'Mensalidades de R$ 239,00 (exclusiva Unidade Nova Veneza)',
        conditions: 'Condição comercial válida somente para matrículas em Nova Veneza.',
        validUntil: '2027-03-31T23:59:59-03:00',
        opId: 'op-novaveneza-lucas',
      },
      {
        id: 'offer-nv-reciclagem-cnh',
        unitId: 'unit-nova-veneza',
        formationId: 'transito:reciclagem-para-condutores-infratores',
        shift: 'flexivel',
        startDate: '2026-12-05',
        scheduleLabel: 'Início imediato após validação CNH/UF',
        modality: 'On-line via parceria Aprovat',
        workload: 30,
        status: 'open',
        seats: 20,
        price: 245.0,
        installment: 'Taxa única R$ 245,00 (sujeita às regras do Detran da UF)',
        conditions: 'Confirmar número da CNH e UF no canal responsável da Aprovat.',
        validUntil: '2027-03-31T23:59:59-03:00',
        opId: 'op-novaveneza-lucas',
      },
      {
        id: 'offer-manaus-confeitaria-noite',
        unitId: 'unit-manaus-centro',
        formationId: 'profissionalizante:confeitaria',
        shift: 'noite',
        startDate: '2027-01-25',
        scheduleLabel: 'Segundas e quartas, das 18h30 às 21h30 (horário de Manaus)',
        modality: 'Presencial',
        workload: 112,
        status: 'open',
        seats: 9,
        price: 279.0,
        installment: 'Mensalidades de R$ 279,00',
        conditions: 'Oferta vigente na Unidade Manaus Centro.',
        validUntil: '2027-03-31T23:59:59-04:00',
        opId: 'op-manaus-helena',
      },
    ];

    for (const o of offers) {
      await tx.query(
        `insert into local_offers (
          id, unit_id, formation_id, shift, start_date, schedule_label,
          modality_effective, workload_hours, availability_status, known_seats,
          price_brl, installment_label, currency, scholarship_or_conditions,
          valid_until, updated_by_operator_id, is_demo
        ) values (
          $1, $2, $3, $4, $5, $6,
          $7, $8, $9, $10,
          $11, $12, 'BRL', $13,
          $14, $15, true
        )`,
        [
          o.id,
          o.unitId,
          o.formationId,
          o.shift,
          o.startDate,
          o.scheduleLabel,
          o.modality,
          o.workload,
          o.status,
          o.seats,
          o.price,
          o.installment,
          o.conditions,
          o.validUntil,
          o.opId,
        ],
      );
    }

    // 6. Contatos fictícios [DEMO] para demonstrar Caixa de Entrada, Fila, Permissões e Lotes
    const contacts = [
      {
        id: 'contact-mariana-demo',
        waId: '5548999110001',
        bsuid: 'br.im.bsuid.mariana01',
        phone: '+55 48 99911-0001',
        name: '[DEMO] Mariana Alves',
        city: 'Criciúma',
        state: 'SC',
        shared: false,
      },
      {
        id: 'contact-rafael-demo',
        waId: '5592998220002',
        bsuid: 'br.im.bsuid.rafael02',
        phone: '+55 92 99822-0002',
        name: '[DEMO] Rafael Mendonça',
        city: 'Manaus',
        state: 'AM',
        shared: false,
      },
      {
        id: 'contact-patricia-optout',
        waId: '5548999330003',
        bsuid: 'br.im.bsuid.patricia03',
        phone: '+55 48 99933-0003',
        name: '[DEMO] Patrícia Borges',
        city: 'Criciúma',
        state: 'SC',
        shared: false,
      },
      {
        id: 'contact-joao-familia',
        waId: '5548999440004',
        bsuid: 'br.im.bsuid.joao04',
        phone: '+55 48 99944-0004',
        name: '[DEMO] João Batista (Telefone compartilhado)',
        city: 'Nova Veneza',
        state: 'SC',
        shared: true,
      },
    ];

    for (const c of contacts) {
      await tx.query(
        `insert into contacts (id, wa_id, bsuid, phone_e164, display_name, preferred_city, preferred_state, is_shared_number, is_demo)
         values ($1, $2, $3, $4, $5, $6, $7, $8, true)`,
        [c.id, c.waId, c.bsuid, c.phone, c.name, c.city, c.state, c.shared],
      );
    }

    // Vínculos com unidade
    await tx.query(
      `insert into contact_unit_links (contact_id, unit_id, business_number_id, origin, last_customer_message_at)
       values
         ('contact-mariana-demo', 'unit-criciuma-centro', 'bnum-criciuma', 'whatsapp_inbound', now() - interval '25 minutes'),
         ('contact-rafael-demo', 'unit-manaus-centro', 'bnum-manaus-centro', 'whatsapp_inbound', now() - interval '2 hours'),
         ('contact-patricia-optout', 'unit-criciuma-centro', 'bnum-criciuma', 'lead_pre_matricula', now() - interval '3 days'),
         ('contact-joao-familia', 'unit-nova-veneza', 'bnum-nova-veneza', 'whatsapp_inbound', now() - interval '1 hour')`,
    );

    // Preferência revogada de Patrícia ("não quero ligação")
    await tx.query(
      `insert into contact_preferences (contact_id, unit_id, business_number_id, scope, active, source, immutable_against_import)
       values ('contact-patricia-optout', 'unit-criciuma-centro', 'bnum-criciuma', 'no_calls', true, 'pedido_explicito_chat', true)`,
    );

    // Permissões de chamada iniciais
    await tx.query(
      `insert into call_permissions (id, business_number_id, contact_id, state, purpose, granted_at, expires_at, requests_last_24h, requests_last_7d, last_requested_at, provenance)
       values
         ('perm-rafael-manaus', 'bnum-manaus-centro', 'contact-rafael-demo', 'temporary', 'retorno_curso_confeitaria', now() - interval '1 hour', now() + interval '6 days', 1, 1, now() - interval '1 hour', 'interactive_call_permission_accept'),
         ('perm-patricia-revoked', 'bnum-criciuma', 'contact-patricia-optout', 'revoked', 'retorno_turma', null, null, 1, 1, now() - interval '3 days', 'user_said_nao_me_ligue_mais'),
         ('perm-joao-pending', 'bnum-nova-veneza', 'contact-joao-familia', 'pending_request', 'orientacao_manicure', null, null, 1, 1, now() - interval '30 minutes', 'interactive_request_sent')`,
    );

    // Conversa inicial em Manaus para demonstrar agendamento em fuso America/Manaus (-04:00)
    await tx.query(
      `insert into conversations (
        id, contact_id, unit_id, business_number_id, handler_mode, status,
        interest_formation_id, preferred_shift, preferred_city, open_question, last_commitment, is_demo
      ) values (
        'conv-rafael-manaus', 'contact-rafael-demo', 'unit-manaus-centro', 'bnum-manaus-centro',
        'bot', 'open', 'profissionalizante:confeitaria', 'noite', 'Manaus',
        'Confirmar matrícula na turma noturna de janeiro',
        'Retorno telefônico autorizado agendado para 16h30 no fuso de Manaus (America/Manaus).',
        true
      )`,
    );

    await tx.query(
      `insert into messages (id, conversation_id, direction, modality, sender_role, body, sources_json)
       values
         ('msg-raf-1', 'conv-rafael-manaus', 'inbound', 'text', 'contact', 'Oi, quero saber de Confeitaria à noite aqui em Manaus Centro. Pode me ligar às 16h30?', '[]'::jsonb),
         ('msg-raf-2', 'conv-rafael-manaus', 'outbound', 'text', 'assistant', 'Oi, aqui é a Bella, assistente virtual do Instituto Mix. Na Unidade Manaus Centro há turma noturna de Confeitaria prevista para 25/01/2027, às segundas e quartas, das 18h30 às 21h30, com mensalidade de R$ 279,00. Enviei o pedido oficial de permissão de chamada aqui no WhatsApp e deixei seu retorno agendado para 16h30 no horário de Manaus.', '[{"id":"profissionalizante:confeitaria","url":"https://institutomix.com.br/confeitaria","offerId":"offer-manaus-confeitaria-noite"}]'::jsonb)`,
    );

    await tx.query(
      `insert into callbacks (
        id, conversation_id, contact_id, unit_id, business_number_id, formation_id,
        origin, purpose, local_timezone, scheduled_local_label, scheduled_for_utc,
        queue_state, idempotency_key, is_demo
      ) values
        (
          'cb-rafael-manaus-1', 'conv-rafael-manaus', 'contact-rafael-demo', 'unit-manaus-centro', 'bnum-manaus-centro',
          'profissionalizante:confeitaria', 'pedido_no_chat', 'Tirar dúvidas finais sobre Confeitaria noturno',
          'America/Manaus', 'Amanhã (02/12/2026) às 16:30 · fuso America/Manaus', '2026-12-02T20:30:00Z',
          'scheduled', 'idem-cb-rafael-manaus-1', true
        ),
        (
          'cb-joao-nv-awaiting', null, 'contact-joao-familia', 'unit-nova-veneza', 'bnum-nova-veneza',
          'profissionalizante:manicure-e-pedicure', 'pedido_no_chat', 'Retorno sobre Manicure e Pedicure (confirmar pessoa no telefone compartilhado)',
          'America/Sao_Paulo', 'Amanhã (02/12/2026) às 17:00 · fuso America/Sao_Paulo', '2026-12-02T20:00:00Z',
          'awaiting_permission', 'idem-cb-joao-nv-1', true
        ),
        (
          'cb-patricia-blocked', null, 'contact-patricia-optout', 'unit-criciuma-centro', 'bnum-criciuma',
          'profissionalizante:barbeiro-profissional', 'lote_turma', 'Aviso de abertura de turma',
          'America/Sao_Paulo', 'Cancelado por preferência do titular', '2026-12-02T19:00:00Z',
          'cancelled_opt_out', 'idem-cb-patricia-1', true
        )`,
    );

    // 7. Dados de referência inicial [DEMO] da voz exclusiva Bella e telemetria sintética sincronizada
    await tx.query(
      `insert into calls (
        id, conversation_id, contact_id, unit_id, business_number_id, direction,
        external_call_id, call_state, state_rank, voice_used, duration_seconds, cost_estimate_brl,
        connected_at, ended_at, is_demo
      ) values (
        'call-demo-baseline-1', 'conv-rafael-manaus', 'contact-rafael-demo', 'unit-manaus-centro', 'bnum-manaus-centro',
        'inbound', 'wacall.demo.001', 'ended', 6, 'bella_ptbr', 68, 0.24,
        now() - interval '2 hours', now() - interval '118 minutes', true
      )`,
    );

    const sampleTurns = [
      [1, 58, 120, 24, 290, 62, 554, false, null],
      [2, 64, 135, 38, 340, 70, 647, false, null],
      [3, 61, 115, 29, 310, 65, 580, true, 168],
      [4, 72, 142, 45, 420, 78, 757, false, null],
    ] as const;

    for (const [idx, net, vad, dbMs, mod, play, tot, barge, bargeStop] of sampleTurns) {
      await tx.query(
        `insert into voice_turn_metrics (
          call_id, turn_index, environment_mode, measurement_source,
          network_ms, vad_eos_ms, db_tool_ms, model_first_sample_ms, playback_queue_ms,
          total_turn_ms, barge_in_triggered, barge_in_stop_ms, voice_id
        ) values ($1, $2, 'demo', 'synthetic_synchronized', $3, $4, $5, $6, $7, $8, $9, $10, 'bella_ptbr')`,
        ['call-demo-baseline-1', idx, net, vad, dbMs, mod, play, tot, barge, bargeStop],
      );
    }

    // Avaliações de bancada [DEMO] da voz oficial da Bella (5 ouvintes)
    const blindRows = [
      ['ouvinte-demo-01', 'Bella', 'bella_ptbr', 'Criciúma + correção para Panificação no meio da frase', 5, 5, 'Nenhuma repetição'],
      ['ouvinte-demo-02', 'Bella', 'bella_ptbr', 'Nova Veneza + Tecmix Enfermagem', 5, 5, 'Nenhuma repetição'],
      ['ouvinte-demo-03', 'Bella', 'bella_ptbr', 'Chapecó + Atendente de Farmácia', 5, 4, 'Nenhuma repetição'],
      ['ouvinte-demo-04', 'Bella', 'bella_ptbr', 'Manaus Cidade Nova + Banco de Dados SQL', 5, 5, 'Nenhuma repetição'],
      ['ouvinte-demo-05', 'Bella', 'bella_ptbr', 'Reciclagem Aprovat + interrupção horário noturno', 4, 5, 'Nenhuma repetição'],
    ] as const;

    for (const r of blindRows) {
      await tx.query(
        `insert into voice_blind_evaluations (
          listener_code, presentation_order, voice_id, task_scenario,
          comprehension_score, naturalness_score, needed_repeat_where, is_demo
        ) values ($1, $2, $3, $4, $5, $6, $7, true)`,
        [...r],
      );
    }
  });
}
