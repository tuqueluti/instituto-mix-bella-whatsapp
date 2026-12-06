import { z } from 'zod';
import type { AppDatabase } from '../db/index.js';

const crypto = globalThis.crypto;
import { INSTITUTIONAL_KNOWLEDGE, applyPronunciationForSpeech } from '../catalog/knowledge.js';
import {
  buscarFormacoes,
  localizarUnidadeEConsultarOferta,
  type FormationRecord,
  type LocalOfferRow,
} from './catalog-search.js';
import {
  atualizarPreferenciaContato,
  solicitarPermissaoEProgramarRetorno,
} from './permissions-and-queue.js';
import { tryNaturalHumanContinuation, type RecentChatMessage } from './human-conversation.js';

export interface ToolExecutionTrace {
  toolName:
    | 'buscar_formacoes'
    | 'localizar_unidade_e_consultar_oferta'
    | 'registrar_interesse_ou_pre_matricula'
    | 'solicitar_permissao_e_programar_retorno'
    | 'enviar_ficha_no_chat'
    | 'atualizar_preferencia'
    | 'transferir_para_pessoa';
  input: Record<string, unknown>;
  outputSummary: Record<string, unknown>;
  durationMs: number;
}

export interface ConversationTurnInput {
  contactWaId?: string;
  contactBsuid?: string;
  contactName?: string;
  businessNumberId: string;
  modality: 'text' | 'audio_note' | 'voice_call_turn';
  text: string;
  externalMessageId?: string;
  callId?: string;
  voiceServiceDegraded?: boolean;
  interactiveHumanMode?: boolean;
  now?: Date;
}

export interface ConversationTurnResult {
  deduplicated: boolean;
  suppressedBecauseHumanActive: boolean;
  conversationId: string;
  contactId: string;
  unitId: string | null;
  replyText: string;
  spokenText: string;
  callShouldEnd: boolean;
  sources: Array<{ id: string; title: string; url: string | null; validUntil?: string | null; unitName?: string | null }>;
  toolsInvoked: ToolExecutionTrace[];
  totalTurnMs: number;
}

function norm(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

const KNOWN_CITIES: Array<{ match: string; display: string; state?: string }> = [
  { match: 'passo de torres', display: 'Passo de Torres', state: 'SC' },
  { match: 'ouro branco', display: 'Ouro Branco', state: 'MG' },
  { match: 'posse', display: 'Posse', state: 'GO' },
  { match: 'nova veneza', display: 'Nova Veneza', state: 'SC' },
  { match: 'criciuma', display: 'Criciúma', state: 'SC' },
  { match: 'ararangua', display: 'Araranguá', state: 'SC' },
  { match: 'sombrio', display: 'Sombrio', state: 'SC' },
  { match: 'icara', display: 'Içara', state: 'SC' },
  { match: 'tubarao', display: 'Tubarão', state: 'SC' },
  { match: 'manaus cidade nova', display: 'Manaus Cidade Nova', state: 'AM' },
  { match: 'cidade nova', display: 'Manaus Cidade Nova', state: 'AM' },
  { match: 'manaus centro', display: 'Manaus Centro', state: 'AM' },
  { match: 'manaus', display: 'Manaus', state: 'AM' },
  { match: 'florianopolis', display: 'Florianópolis', state: 'SC' },
  { match: 'chapeco', display: 'Chapecó', state: 'SC' },
  { match: 'joinville', display: 'Joinville', state: 'SC' },
  { match: 'curitiba', display: 'Curitiba', state: 'PR' },
  { match: 'porto alegre', display: 'Porto Alegre', state: 'RS' },
  { match: 'sao paulo', display: 'São Paulo', state: 'SP' },
  { match: 'rio de janeiro', display: 'Rio de Janeiro', state: 'RJ' },
  { match: 'belo horizonte', display: 'Belo Horizonte', state: 'MG' },
  { match: 'recife', display: 'Recife', state: 'PE' },
  { match: 'salvador', display: 'Salvador', state: 'BA' },
  { match: 'fortaleza', display: 'Fortaleza', state: 'CE' },
  { match: 'belem', display: 'Belém', state: 'PA' },
  { match: 'brasilia', display: 'Brasília', state: 'DF' },
  { match: 'goiania', display: 'Goiânia', state: 'GO' },
];

function extractCityMention(text: string): { display: string; state?: string } | null {
  const n = norm(text);
  for (const c of KNOWN_CITIES) {
    if (new RegExp(`\\b${c.match}\\b`).test(n)) {
      return c;
    }
  }
  return null;
}

function extractShiftMention(text: string): 'manha' | 'tarde' | 'noite' | 'sabado' | null {
  const n = norm(text);
  if (/\b(a noite|de noite|noturno|noturna|noite)\b/.test(n)) return 'noite';
  if (/\b(de manha|pela manha|matutino|manha)\b/.test(n)) return 'manha';
  if (/\b(a tarde|de tarde|vespertino|tarde)\b/.test(n) && !/\bdepois das\b/.test(n)) return 'tarde';
  if (/\b(sabado|aos sabados)\b/.test(n)) return 'sabado';
  return null;
}

export const RegistrarPreMatriculaSchema = z.object({
  conversationId: z.string(),
  contactId: z.string(),
  unitId: z.string().nullable(),
  formationId: z.string(),
  preferredShift: z.string().nullable().optional(),
  confirmedByContact: z.boolean(),
  notes: z.string().optional(),
});

export async function registrarInteresseOuPreMatricula(
  db: AppDatabase,
  rawInput: z.infer<typeof RegistrarPreMatriculaSchema>,
): Promise<{
  protocol: string;
  integrationMode: 'internal_request';
  officialPortalUrl: string;
}> {
  const input = RegistrarPreMatriculaSchema.parse(rawInput);
  if (!input.confirmedByContact) {
    throw new Error('Confirmação explícita da pessoa é obrigatória antes de registrar pré-matrícula.');
  }
  const protocol = `IM-${new Date().getFullYear()}-${crypto.randomUUID().slice(0, 6).toUpperCase()}`;
  const id = `lead-${crypto.randomUUID().slice(0, 8)}`;

  await db.query(
    `insert into enrollment_leads (
      id, protocol, conversation_id, contact_id, unit_id, formation_id,
      preferred_shift, integration_mode, official_portal_url, confirmed_by_contact, notes
    ) values ($1, $2, $3, $4, $5, $6, $7, 'internal_request', $8, true, $9)`,
    [
      id,
      protocol,
      input.conversationId,
      input.contactId,
      input.unitId,
      input.formationId,
      input.preferredShift ?? null,
      INSTITUTIONAL_KNOWLEDGE.onlinePreEnrollmentUrl,
      input.notes ?? 'Solicitação interna registrada durante atendimento via WhatsApp.',
    ],
  );

  return {
    protocol,
    integrationMode: 'internal_request',
    officialPortalUrl: INSTITUTIONAL_KNOWLEDGE.onlinePreEnrollmentUrl,
  };
}

export async function enviarFichaNoChat(
  db: AppDatabase,
  params: {
    conversationId: string;
    formationId?: string | null;
    explicitOfficialUrl?: string | null;
    title: string;
    now?: Date;
  },
): Promise<{ sent: boolean; url: string; messageId: string; deliveryStatus: 'delivered' }> {
  const now = params.now ?? new Date();
  let verifiedUrl = params.explicitOfficialUrl ?? null;

  if (params.formationId) {
    const fRes = await db.query<{ official_url: string | null }>(
      'select official_url from formations where id = $1',
      [params.formationId],
    );
    verifiedUrl = fRes.rows[0]?.official_url ?? verifiedUrl;
  }

  if (!verifiedUrl || !/^https:\/\/(www\.)?(institutomix|centrouniversitarioim|tecmixbrasil|franquiainstitutomix|loja\.aprovat)\.com\.br/i.test(verifiedUrl)) {
    throw new Error('Link recusado: somente endereços oficiais homologados do ecossistema Instituto Mix podem ser enviados.');
  }

  const msgId = `msg-link-${crypto.randomUUID().slice(0, 8)}`;
  await db.query(
    `insert into messages (
      id, conversation_id, direction, modality, sender_role, body, official_link, delivery_status, sources_json, created_at
    ) values ($1, $2, 'outbound', 'official_link', 'assistant', $3, $4, 'delivered', $5::jsonb, $6)`,
    [
      msgId,
      params.conversationId,
      `Ficha oficial · ${params.title}: ${verifiedUrl}`,
      verifiedUrl,
      JSON.stringify([{ id: params.formationId ?? 'official-link', title: params.title, url: verifiedUrl }]),
      now.toISOString(),
    ],
  );

  return { sent: true, url: verifiedUrl, messageId: msgId, deliveryStatus: 'delivered' };
}

export async function transferirParaPessoa(
  db: AppDatabase,
  params: {
    conversationId: string;
    unitId: string | null;
    reason: string;
    openQuestion: string;
    inActiveVoiceCall?: boolean;
    now?: Date;
  },
): Promise<{
  transferredToQueue: boolean;
  liveMediaTransferAvailable: boolean;
  assignedOperatorName: string | null;
  handoffSummary: string;
}> {
  const now = params.now ?? new Date();
  const convRes = await db.query<{
    interest_formation_id: string | null;
    preferred_city: string | null;
    preferred_shift: string | null;
    last_commitment: string | null;
  }>(
    `select interest_formation_id, preferred_city, preferred_shift, last_commitment
     from conversations where id = $1`,
    [params.conversationId],
  );
  const conv = convRes.rows[0];

  let formationName = 'Ainda não definido';
  if (conv?.interest_formation_id) {
    const f = await db.query<{ official_name: string }>('select official_name from formations where id = $1', [
      conv.interest_formation_id,
    ]);
    formationName = f.rows[0]?.official_name ?? conv.interest_formation_id;
  }

  // Check if unit has an operator online for live WebRTC transfer
  const opRes = params.unitId
    ? await db.query<{ id: string; name: string; online_for_live_transfer: boolean }>(
        `select id, name, online_for_live_transfer from operators
         where unit_id = $1 order by online_for_live_transfer desc limit 1`,
        [params.unitId],
      )
    : { rows: [] };

  const operator = opRes.rows[0] ?? null;
  const liveMediaTransferAvailable = Boolean(params.inActiveVoiceCall && operator?.online_for_live_transfer);

  const summaryParts = [
    `Motivo: ${params.reason}`,
    `Curso de interesse: ${formationName}`,
    `Cidade/Unidade: ${conv?.preferred_city ?? params.unitId ?? 'A confirmar'}`,
    conv?.preferred_shift ? `Turno preferido: ${conv.preferred_shift}` : null,
    `Pergunta em aberto: ${params.openQuestion}`,
    conv?.last_commitment ? `Último compromisso: ${conv.last_commitment}` : null,
  ].filter(Boolean);

  const handoffSummary = summaryParts.join(' | ');

  await db.query(
    `update conversations
     set handler_mode = 'human',
         status = 'pending_human',
         assigned_operator_id = coalesce($2, assigned_operator_id),
         open_question = $3,
         handoff_summary = $4,
         updated_at = $5
     where id = $1`,
    [params.conversationId, operator?.id ?? null, params.openQuestion, handoffSummary, now.toISOString()],
  );

  await db.query(
    `insert into audit_logs (actor_type, actor_id, unit_id, action, entity_type, entity_id, details, created_at)
     values ('assistant', 'attendant_bot', $1, 'handoff_to_human', 'conversation', $2, $3::jsonb, $4)`,
    [
      params.unitId,
      params.conversationId,
      JSON.stringify({ reason: params.reason, liveMediaTransferAvailable, handoffSummary }),
      now.toISOString(),
    ],
  );

  return {
    transferredToQueue: true,
    liveMediaTransferAvailable,
    assignedOperatorName: operator?.name ?? null,
    handoffSummary,
  };
}

export async function handleConversationTurn(
  db: AppDatabase,
  input: ConversationTurnInput,
): Promise<ConversationTurnResult> {
  const startedMs = Date.now();
  const now = input.now ?? new Date();
  const toolsInvoked: ToolExecutionTrace[] = [];
  const sources: ConversationTurnResult['sources'] = [];

  // 1. Deduplicate inbound webhook message if externalMessageId already exists
  if (input.externalMessageId) {
    const dupMsg = await db.query<{ conversation_id: string }>(
      'select conversation_id from messages where external_message_id = $1',
      [input.externalMessageId],
    );
    if (dupMsg.rows.length > 0) {
      const cId = dupMsg.rows[0]!.conversation_id;
      const cRow = await db.query<{ contact_id: string; unit_id: string | null }>(
        'select contact_id, unit_id from conversations where id = $1',
        [cId],
      );
      return {
        deduplicated: true,
        suppressedBecauseHumanActive: false,
        conversationId: cId,
        contactId: cRow.rows[0]?.contact_id ?? '',
        unitId: cRow.rows[0]?.unit_id ?? null,
        replyText: '',
        spokenText: '',
        callShouldEnd: false,
        sources: [],
        toolsInvoked: [],
        totalTurnMs: Date.now() - startedMs,
      };
    }
  }

  // 2. Resolve business number & unit binding
  const bnumRes = await db.query<{ id: string; unit_id: string | null }>(
    'select id, unit_id from business_numbers where id = $1 or phone_number_id = $1 limit 1',
    [input.businessNumberId],
  );
  const bnum = bnumRes.rows[0];
  if (!bnum) {
    throw new Error(`Número empresarial ${input.businessNumberId} não cadastrado.`);
  }

  // 3. Resolve or create Contact (supporting both wa_id and BSUID per Meta spec!)
  let contactRow: { id: string; preferred_city: string | null; preferred_state: string | null } | undefined;
  if (input.contactWaId) {
    const r = await db.query<{ id: string; preferred_city: string | null; preferred_state: string | null }>(
      'select id, preferred_city, preferred_state from contacts where wa_id = $1',
      [input.contactWaId],
    );
    contactRow = r.rows[0];
  }
  if (!contactRow && input.contactBsuid) {
    const r = await db.query<{ id: string; preferred_city: string | null; preferred_state: string | null }>(
      'select id, preferred_city, preferred_state from contacts where bsuid = $1',
      [input.contactBsuid],
    );
    contactRow = r.rows[0];
  }
  if (!contactRow) {
    const newId = `contact-${crypto.randomUUID().slice(0, 8)}`;
    await db.query(
      `insert into contacts (id, wa_id, bsuid, phone_e164, display_name, is_demo, created_at, updated_at)
       values ($1, $2, $3, $4, $5, true, $6, $6)`,
      [
        newId,
        input.contactWaId ?? null,
        input.contactBsuid ?? null,
        input.contactWaId ? `+${input.contactWaId}` : null,
        input.contactName ?? '[DEMO] Visitante WhatsApp',
        now.toISOString(),
      ],
    );
    contactRow = { id: newId, preferred_city: null, preferred_state: null };
  }

  // 4. Resolve or create Conversation scoped to (contact_id, business_number_id)
  // Crucial: Unit B NEVER accesses Unit A's conversation history!
  const convRes = await db.query<{
    id: string;
    unit_id: string | null;
    handler_mode: 'bot' | 'human';
    status: string;
    interest_formation_id: string | null;
    secondary_formation_id: string | null;
    preferred_shift: string | null;
    preferred_city: string | null;
    open_question: string | null;
    last_commitment: string | null;
    context_json: Record<string, unknown>;
  }>(
    `select id, unit_id, handler_mode, status, interest_formation_id, secondary_formation_id,
            preferred_shift, preferred_city, open_question, last_commitment, context_json
     from conversations
     where contact_id = $1 and business_number_id = $2 and status != 'closed'
     order by updated_at desc limit 1`,
    [contactRow.id, bnum.id],
  );

  let conv = convRes.rows[0];
  const isFirstConversationTurn = !conv;

  if (!conv) {
    const convId = `conv-${crypto.randomUUID().slice(0, 8)}`;
    await db.query(
      `insert into conversations (
        id, contact_id, unit_id, business_number_id, handler_mode, status, is_demo, created_at, updated_at
      ) values ($1, $2, $3, $4, 'bot', 'open', true, $5, $5)`,
      [convId, contactRow.id, bnum.unit_id, bnum.id, now.toISOString()],
    );
    conv = {
      id: convId,
      unit_id: bnum.unit_id,
      handler_mode: 'bot',
      status: 'open',
      interest_formation_id: null,
      secondary_formation_id: null,
      preferred_shift: null,
      preferred_city: null,
      open_question: null,
      last_commitment: null,
      context_json: {},
    };
  }

  // Update 24h customer service window timestamp on this unit link
  if (conv.unit_id) {
    await db.query(
      `insert into contact_unit_links (contact_id, unit_id, business_number_id, origin, last_customer_message_at, created_at)
       values ($1, $2, $3, 'whatsapp_inbound', $4, $4)
       on conflict (contact_id, unit_id, business_number_id) do update set
         last_customer_message_at = excluded.last_customer_message_at`,
      [contactRow.id, conv.unit_id, bnum.id, now.toISOString()],
    );
  }

  // Load recent conversation history BEFORE inserting current inbound turn so multi-turn human continuation knows full context
  const recentMsgRes = await db.query<RecentChatMessage>(
    `select sender_role, body from messages
     where conversation_id = $1 and sender_role in ('contact', 'assistant')
     order by created_at desc limit 10`,
    [conv.id],
  );
  const recentMessages: RecentChatMessage[] = [...recentMsgRes.rows].reverse();

  // Persist inbound message
  await db.query(
    `insert into messages (
      id, conversation_id, direction, modality, sender_role, body, external_message_id, created_at
    ) values ($1, $2, 'inbound', $3, 'contact', $4, $5, $6)`,
    [
      `msg-in-${crypto.randomUUID().slice(0, 8)}`,
      conv.id,
      input.modality,
      input.text,
      input.externalMessageId ?? null,
      now.toISOString(),
    ],
  );

  // If a human consultant has taken over, terminate AI turn immediately!
  if (conv.handler_mode === 'human') {
    await db.query('update conversations set updated_at = $2 where id = $1', [conv.id, now.toISOString()]);
    return {
      deduplicated: false,
      suppressedBecauseHumanActive: true,
      conversationId: conv.id,
      contactId: contactRow.id,
      unitId: conv.unit_id,
      replyText: '',
      spokenText: '',
      callShouldEnd: false,
      sources: [],
      toolsInvoked: [],
      totalTurnMs: Date.now() - startedMs,
    };
  }

  // Identidade exclusiva: somente Bella, do Instituto Mix (sem "assistente virtual")
  const introGreeting = isFirstConversationTurn ? 'Oi! Aqui é a Bella, do Instituto Mix. ' : '';

  const nText = norm(input.text);
  let replyText = '';
  let callShouldEnd = false;

  // Detect city & shift updates/corrections from current turn immediately!
  const mentionedCity = extractCityMention(input.text);
  const mentionedShift = extractShiftMention(input.text);
  let activeCity = mentionedCity?.display ?? conv.preferred_city ?? null;
  let activeUnitId = conv.unit_id;
  let activeShift = mentionedShift ?? conv.preferred_shift;
  let activeFormationId = conv.interest_formation_id;
  let secondaryFormationId = conv.secondary_formation_id;
  let lastCommitment = conv.last_commitment;
  let openQuestion = conv.open_question;

  // --- PRIORITY 1: Opt-out / Preference commands ("não me ligue mais", "pare de me contatar", "não quero promoções") ---
  if (
    /\b(nao me ligue|nao me liguem|nao quero ligacao|nao quero receber ligacao|pare de me ligar)\b/.test(nText) ||
    /\b(pare de me contatar|descadastrar|sair da lista)\b/.test(nText) ||
    /\b(nao quero promocoes|nao quero mensagens promocionais)\b/.test(nText)
  ) {
    const scope = /\b(pare de me contatar|descadastrar|sair da lista)\b/.test(nText)
      ? 'stop_all'
      : /\b(promocoes|promocionais)\b/.test(nText)
        ? 'no_promotional'
        : 'no_calls';

    const t0 = Date.now();
    const prefOut = await atualizarPreferenciaContato(db, {
      contactId: contactRow.id,
      businessNumberId: bnum.id,
      unitId: activeUnitId,
      scope,
      source: 'pedido_explicito_no_atendimento',
      now,
    });
    toolsInvoked.push({
      toolName: 'atualizar_preferencia',
      input: { scope, businessNumberId: bnum.id },
      outputSummary: prefOut,
      durationMs: Date.now() - t0,
    });

    if (scope === 'no_calls') {
      replyText = `${introGreeting}Pronto, já registrei sua preferência para não fazermos ligações para este número${prefOut.cancelledCallbacksCount > 0 ? ` e cancelei ${prefOut.cancelledCallbacksCount} retorno(s) telefônico(s) pendente(s)` : ''}. Quando quiser tirar alguma dúvida por escrito, continuo à disposição aqui no chat.`;
      callShouldEnd = input.modality === 'voice_call_turn';
    } else if (scope === 'no_promotional') {
      replyText = `${introGreeting}Registrado: você não receberá mensagens ou campanhas promocionais deste número.`;
    } else {
      replyText = `${introGreeting}Sua solicitação foi registrada agora mesmo e todos os retornos pendentes foram encerrados. Não enviaremos novos contatos ativos.`;
      callShouldEnd = input.modality === 'voice_call_turn';
    }
  }
  // --- PRIORITY 2: Polite call termination ("agora não") ---
  else if (
    input.modality === 'voice_call_turn' &&
    /\b(agora nao|nao posso falar agora|estou ocupado|estou ocupada)\b/.test(nText)
  ) {
    callShouldEnd = true;
    replyText =
      'Sem problema, obrigada por atender. Vou encerrar a ligação agora para não atrapalhar. Se depois quiser conversar por mensagem ou marcar outro horário, é só chamar aqui no WhatsApp. Até logo!';
  }
  // --- PRIORITY 3: Human handoff ("quero uma pessoa", "falar com atendente", "falar com humano") ---
  else if (/\b(quero uma pessoa|falar com uma pessoa|falar com atendente|atendente humano|falar com consultor|quero humano)\b/.test(nText)) {
    const t0 = Date.now();
    const handoffOut = await transferirParaPessoa(db, {
      conversationId: conv.id,
      unitId: activeUnitId,
      reason: 'Solicitação direta de atendimento humano pelo contato',
      openQuestion: conv.open_question ?? input.text,
      inActiveVoiceCall: input.modality === 'voice_call_turn',
      now,
    });
    toolsInvoked.push({
      toolName: 'transferir_para_pessoa',
      input: { unitId: activeUnitId, inActiveVoiceCall: input.modality === 'voice_call_turn' },
      outputSummary: handoffOut,
      durationMs: Date.now() - t0,
    });

    if (input.modality === 'voice_call_turn') {
      if (handoffOut.liveMediaTransferAvailable) {
        replyText = `Vou passar sua ligação agora para ${handoffOut.assignedOperatorName}, da equipe da unidade, já com o resumo do que conversamos.`;
      } else {
        callShouldEnd = true;
        replyText =
          'Já encaminhei seu atendimento com o resumo completo para a equipe da unidade. Como não há transferência de voz ao vivo disponível neste instante, um consultor assume aqui mesmo pelo texto do WhatsApp ou faz um retorno humano no horário que você preferir.';
      }
    } else {
      replyText = `${introGreeting}Já passei seu atendimento para a equipe da unidade com o resumo do que você precisa${handoffOut.assignedOperatorName ? ` (${handoffOut.assignedOperatorName})` : ''}. Assim que assumirem aqui na conversa, seguem direto do ponto em que paramos.`;
    }
  }
  // --- PRIORITY 4: Privacy / Academic / Financial data protection (LGPD & School Records) ---
  else if (/\b(segunda via de boleto|meu boleto|minhas notas|historico escolar|alterar meu cpf|minha senha|numero do cartao|cancelar contrato)\b/.test(nText)) {
    replyText = `${introGreeting}Por segurança e proteção dos seus dados escolares e financeiros, assuntos individuais como boletos, notas, contratos ou alterações cadastrais não são liberados apenas pelo número de WhatsApp. Você pode acessar o Portal do Aluno / app Mundo IM autenticado ou falar diretamente com a secretaria da sua unidade (sem nunca enviar senhas ou dados de cartão aqui no chat). Em casos de manifestação formal ou cancelamento, também está disponível a Ouvidoria em https://institutomix.com.br/ouvidoria-im/.`;
    sources.push({
      id: 'privacy-and-portal',
      title: 'Política de Privacidade e Canais Oficiais Instituto Mix',
      url: INSTITUTIONAL_KNOWLEDGE.privacyPolicyUrl,
    });
  }
  // --- PRIORITY 5: Non-sales service channels (Certificado, Ouvidoria, Reclamação, Franquia, ImLabs) ---
  else if (/\b(certificado digital|meu certificado|emitir certificado|ouvidoria|fazer uma reclamacao|reclamacao|abrir uma franquia|ser franqueado|imlabs|treinamento corporativo)\b/.test(nText)) {
    if (/\b(certificado)\b/.test(nText)) {
      const linkOut = await enviarFichaNoChat(db, {
        conversationId: conv.id,
        explicitOfficialUrl: 'https://www.institutomix.com.br/certificados/',
        title: 'Canal Oficial de Certificados Instituto Mix',
        now,
      });
      toolsInvoked.push({
        toolName: 'enviar_ficha_no_chat',
        input: { channel: 'certificados' },
        outputSummary: linkOut,
        durationMs: 5,
      });
      sources.push({ id: 'program:certificado-digital', title: 'Certificado digital', url: linkOut.url });
      replyText = `${introGreeting}Para consultar ou validar seu certificado digital, acesse diretamente o canal oficial que acabei de enviar aqui na conversa (${linkOut.url}) ou procure a secretaria da sua escola. Não é preciso informar senha nem documentos aqui pelo chat.`;
    } else if (/\b(ouvidoria|reclamacao)\b/.test(nText)) {
      const linkOut = await enviarFichaNoChat(db, {
        conversationId: conv.id,
        explicitOfficialUrl: 'https://institutomix.com.br/ouvidoria-im/',
        title: 'Ouvidoria Instituto Mix',
        now,
      });
      toolsInvoked.push({
        toolName: 'enviar_ficha_no_chat',
        input: { channel: 'ouvidoria' },
        outputSummary: linkOut,
        durationMs: 5,
      });
      sources.push({ id: 'program:ouvidoria', title: 'Ouvidoria', url: linkOut.url });
      replyText = `${introGreeting}Sinto que você esteja passando por essa situação. Para registrar sua manifestação com acompanhamento próprio, envie pelo canal oficial da Ouvidoria do Instituto Mix que acabei de colocar na conversa (${linkOut.url}). Se quiser que a secretaria da sua unidade também receba o relato, me diga a cidade da escola.`;
    } else if (/\b(franquia|franqueado)\b/.test(nText)) {
      const linkOut = await enviarFichaNoChat(db, {
        conversationId: conv.id,
        explicitOfficialUrl: 'https://franquiainstitutomix.com.br/',
        title: 'Expansão · Franquias Instituto Mix',
        now,
      });
      toolsInvoked.push({
        toolName: 'enviar_ficha_no_chat',
        input: { channel: 'franquias' },
        outputSummary: linkOut,
        durationMs: 5,
      });
      sources.push({ id: 'program:franquias-instituto-mix', title: 'Franquias Instituto Mix', url: linkOut.url });
      replyText = `${introGreeting}Para conhecer o modelo de negócios e falar com a equipe de expansão sobre abrir uma franquia, use o portal oficial que enviei aqui na conversa: ${linkOut.url}.`;
    } else {
      const linkOut = await enviarFichaNoChat(db, {
        conversationId: conv.id,
        explicitOfficialUrl: 'https://franquiainstitutomix.com.br/imlabs/',
        title: 'ImLabs · Soluções Corporativas',
        now,
      });
      toolsInvoked.push({
        toolName: 'enviar_ficha_no_chat',
        input: { channel: 'imlabs' },
        outputSummary: linkOut,
        durationMs: 5,
      });
      sources.push({ id: 'program:imlabs', title: 'ImLabs', url: linkOut.url });
      replyText = `${introGreeting}Para projetos corporativos, plataforma com a marca da sua organização, aplicativo EaD e cursos personalizados, o atendimento é feito pelo ImLabs. Enviei o link institucional aqui na conversa: ${linkOut.url}.`;
    }
  }
  // --- PRIORITY 6: Institutional Values / Mission / Vision vs Financial Course Price! ---
  else if (
    /\b(valores do instituto|valores da escola|quais sao os valores do im|missao do instituto|visao do instituto|sobre o instituto mix|sobre a escola)\b/.test(
      nText,
    )
  ) {
    sources.push({
      id: 'institucional-a-empresa',
      title: 'Instituto Mix · A Empresa',
      url: INSTITUTIONAL_KNOWLEDGE.institutionalUrl,
    });
    if (/\b(missao|visao|sobre a escola|sobre o instituto)\b/.test(nText) && !/\bvalores\b/.test(nText)) {
      replyText = `${introGreeting}O Instituto Mix é uma rede brasileira de educação profissional. Nossa missão é ${INSTITUTIONAL_KNOWLEDGE.missionSynthesis.toLowerCase()} A visão é ${INSTITUTIONAL_KNOWLEDGE.visionSynthesis.toLowerCase()} Você pode ver a apresentação institucional completa em ${INSTITUTIONAL_KNOWLEDGE.institutionalUrl}. Qual área você tem vontade de estudar?`;
    } else {
      replyText = `${introGreeting}Os seis valores oficiais do Instituto Mix são: Qualidade, Confiança, Comprometimento, Profissionalismo, Integridade e Sinergia. A declaração institucional completa está publicada em ${INSTITUTIONAL_KNOWLEDGE.institutionalUrl}. Você gostaria de conhecer algum curso específico?`;
    }
  }
  // --- PRIORITY 7: Request to send link / written material in chat ("pode mandar por escrito?", "manda o link") ---
  else if (/\b(por escrito|manda o link|mandar o link|enviar o link|envia a ficha|manda aqui no chat)\b/.test(nText)) {
    const targetFormationId = activeFormationId;
    if (targetFormationId) {
      const fRes = await db.query<{ official_name: string; official_url: string | null }>(
        'select official_name, official_url from formations where id = $1',
        [targetFormationId],
      );
      const f = fRes.rows[0];
      const t0 = Date.now();
      const sent = await enviarFichaNoChat(db, {
        conversationId: conv.id,
        formationId: targetFormationId,
        explicitOfficialUrl: f?.official_url ?? 'https://institutomix.com.br/cursos/',
        title: f?.official_name ?? 'Catálogo Instituto Mix',
        now,
      });
      toolsInvoked.push({
        toolName: 'enviar_ficha_no_chat',
        input: { formationId: targetFormationId },
        outputSummary: sent,
        durationMs: Date.now() - t0,
      });
      sources.push({ id: targetFormationId, title: f?.official_name ?? 'Ficha', url: sent.url });
      replyText = `Posso sim. Acabei de mandar o link oficial do curso de ${f?.official_name ?? 'interesse'} aqui na conversa (${sent.url}). Ficou mais alguma dúvida que eu possa esclarecer?`;
    } else {
      const sent = await enviarFichaNoChat(db, {
        conversationId: conv.id,
        explicitOfficialUrl: 'https://institutomix.com.br/cursos/',
        title: 'Catálogo Nacional de Cursos Instituto Mix',
        now,
      });
      toolsInvoked.push({
        toolName: 'enviar_ficha_no_chat',
        input: { catalog: 'nacional' },
        outputSummary: sent,
        durationMs: 5,
      });
      sources.push({ id: 'catalogo-nacional', title: 'Catálogo Nacional', url: sent.url });
      replyText = `Posso. Enviei o link do catálogo oficial de cursos aqui na conversa (${sent.url}). Me conte qual área você procura que já separo a ficha certa.`;
    }
  }
  // --- PRIORITY 8: Callback scheduling ("me liga depois das quatro", "pode me ligar às 16h30") ---
  else if (/\b(me liga|pode me ligar|ligar pra mim|ligue depois|retorno por telefone|retorno de voz)\b/.test(nText)) {
    // Ensure we know the unit! If not resolved from city yet, use the business number's unit or ask city.
    let resolvedUnitId = activeUnitId;
    if (activeCity) {
      const loc = await localizarUnidadeEConsultarOferta(db, {
        cityOrUnitQuery: activeCity,
        formationId: activeFormationId ?? undefined,
        nowIso: now.toISOString(),
      });
      if (loc.selectedUnit) {
        resolvedUnitId = loc.selectedUnit.id;
      }
    }

    if (!resolvedUnitId) {
      openQuestion = `Confirmar cidade/unidade para agendar retorno (${input.text})`;
      replyText = `${introGreeting}Combinado, posso programar a ligação pelo WhatsApp. Antes de confirmar o horário e o fuso, em qual cidade você pretende estudar?`;
    } else {
      // Find the business number strictly bound to that unit!
      const unitNumRes = await db.query<{ id: string }>('select id from business_numbers where unit_id = $1 limit 1', [
        resolvedUnitId,
      ]);
      const targetBnumId = unitNumRes.rows[0]?.id ?? bnum.id;

      let purposeLabel = 'orientação sobre cursos do Instituto Mix';
      if (activeFormationId) {
        const f = await db.query<{ official_name: string }>('select official_name from formations where id = $1', [
          activeFormationId,
        ]);
        if (f.rows[0]) purposeLabel = `orientação sobre o curso de ${f.rows[0].official_name}`;
      }

      const t0 = Date.now();
      const schedOut = await solicitarPermissaoEProgramarRetorno(db, {
        conversationId: conv.id,
        contactId: contactRow.id,
        unitId: resolvedUnitId,
        businessNumberId: targetBnumId,
        formationId: activeFormationId,
        origin: 'solicitado_na_conversa',
        purpose: purposeLabel,
        scheduleExpression: input.text,
        idempotencyKey: `cb-${conv.id}-${norm(input.text).slice(0, 32)}`,
        now,
      });
      toolsInvoked.push({
        toolName: 'solicitar_permissao_e_programar_retorno',
        input: { unitId: resolvedUnitId, scheduleExpression: input.text },
        outputSummary: schedOut,
        durationMs: Date.now() - t0,
      });

      activeUnitId = resolvedUnitId;
      lastCommitment = `Retorno agendado: ${schedOut.scheduledLocalLabel} (${schedOut.queueState})`;

      if (schedOut.queueState === 'blocked') {
        replyText = `${introGreeting}Não consegui programar a chamada automática porque ${schedOut.blockedReason ?? 'a permissão não está disponível no momento'}. Podemos continuar resolvendo tudo por texto aqui mesmo ou encaminhar à equipe da unidade.`;
      } else if (schedOut.queueState === 'awaiting_permission') {
        replyText = `${introGreeting}Deixei seu retorno reservado para ${schedOut.scheduledLocalLabel}, aguardando apenas o seu aceite no pedido oficial de permissão de chamada que acabei de enviar aqui no WhatsApp. Assim que você autorizar, a ligação fica confirmada para esse horário.`;
      } else {
        replyText = `${introGreeting}Seu retorno de voz pelo WhatsApp está confirmado para ${schedOut.scheduledLocalLabel}, usando a autorização ativa deste número.`;
      }
    }
  }
  // --- PRIORITY 9: Pre-enrollment / Registration intent ("quero fazer pré-matrícula", "quero me matricular") ---
  else if (/\b(pre-matricula|pre matricula|quero me matricular|garantir minha vaga|fazer matricula)\b/.test(nText)) {
    if (!activeFormationId) {
      replyText = `${introGreeting}Claro! Qual curso você escolheu fazer e em qual cidade? Assim já confiro a unidade certa antes de registrar seu pedido.`;
    } else if (!activeCity && !activeUnitId) {
      replyText = `${introGreeting}Ótimo! Em qual cidade você quer estudar para vincularmos sua solicitação de pré-matrícula à unidade certa?`;
    } else {
      const fRes = await db.query<{ official_name: string; line: string }>(
        'select official_name, line from formations where id = $1',
        [activeFormationId],
      );
      const f = fRes.rows[0];
      const t0 = Date.now();
      const regOut = await registrarInteresseOuPreMatricula(db, {
        conversationId: conv.id,
        contactId: contactRow.id,
        unitId: activeUnitId,
        formationId: activeFormationId,
        preferredShift: activeShift,
        confirmedByContact: true,
        notes: `Solicitado no atendimento: ${input.text}`,
      });
      toolsInvoked.push({
        toolName: 'registrar_interesse_ou_pre_matricula',
        input: { formationId: activeFormationId, unitId: activeUnitId, preferredShift: activeShift },
        outputSummary: regOut,
        durationMs: Date.now() - t0,
      });

      lastCommitment = `Solicitação interna de pré-matrícula registrada sob protocolo ${regOut.protocol}.`;
      sources.push({
        id: 'pre-matricula-oficial',
        title: 'Pré-matrícula Instituto Mix',
        url: regOut.officialPortalUrl,
      });
      replyText = `${introGreeting}Registrei sua solicitação interna de interesse para ${f?.official_name ?? 'o curso'} sob o protocolo ${regOut.protocol} para a equipe de matrículas da unidade concluir com você. Se preferir preencher também pelo fluxo oficial da rede, o endereço é ${regOut.officialPortalUrl}.`;
    }
  }
  // --- PRIORITY 10: Historical / Blocked item check ("Gerencia AI") or Scholarship ("bolsa", "Missão Qualifica") ---
  else if (/\b(gerencia ai|gerenciaai)\b/.test(nText)) {
    sources.push({
      id: 'program:gerencia-ai',
      title: 'Registro histórico · Gerencia AI',
      url: 'https://institutomix.com.br/blog/gerencia-ai-plataforma-para-alunos-gerenciarem-o-proprio-negocio-o-im-tem/',
    });
    replyText = `${introGreeting}O Gerencia AI aparece em publicação histórica de 2024 no blog do Instituto Mix, por isso não fazemos oferta automática dele sem confirmar a disponibilidade atual na escola. Quer que eu consulte a unidade da sua cidade para verificar se esse recurso está ativo?`;
  } else if (/\b(bolsa|bolsas|missao qualifica|impay|im pay)\b/.test(nText)) {
    sources.push(
      {
        id: 'program:missao-qualifica-brasil',
        title: 'Missão Qualifica Brasil',
        url: 'https://institutomix.com.br/missao-qualifica',
      },
      {
        id: 'program:im-pay-estudantil',
        title: 'IM Pay Estudantil',
        url: 'https://institutomix.com.br/impay-estudantil/',
      },
    );
    replyText = `${introGreeting}A rede divulga a campanha Missão Qualifica Brasil (https://institutomix.com.br/missao-qualifica), que reúne teste de profissão e canal de bolsas em parceria com a IMPay Estudantil (https://institutomix.com.br/impay-estudantil/). Como vigência, unidades participantes e critérios dependem do regulamento atual, para qual curso e cidade você gostaria de verificar a disponibilidade?`;
  }
  // --- PRIORITY 11: Course Search, Comparison, Price/Schedule Inquiry & Local Offer Resolution ---
  else {
    const asksFinancialPriceOrSchedule =
      /\b(qual o valor|quanto custa|preco|mensalidade|investimento|horario|horarios|tem a noite|tem de manha|tem a tarde|vagas|quando comeca|turma|desconto)\b/.test(
        nText,
      );

    const isForwardConfirmation =
      Boolean(conv.open_question) &&
      /\b(sim|pode sim|quero sim|pode pedir|pode encaminhar|encaminhar pra unidade|por favor|confirma pra mim)\b/.test(
        nText,
      );

    let searchResult: Awaited<ReturnType<typeof buscarFormacoes>> | null = null;
    if (!isForwardConfirmation) {
      const t0 = Date.now();
      searchResult = await buscarFormacoes(db, { intentText: input.text, limit: 5 });
      toolsInvoked.push({
        toolName: 'buscar_formacoes',
        input: { intentText: input.text },
        outputSummary: {
          topCandidates: searchResult.candidates.map((c) => ({
            id: c.formation.id,
            name: c.formation.official_name,
            line: c.formation.line,
            score: c.score,
          })),
          disambiguationQuestion: searchResult.disambiguationQuestion,
        },
        durationMs: Date.now() - t0,
      });
    }

    const rawTop = searchResult?.candidates[0];
    const rawSecond = searchResult?.candidates[1];
    // Require strong semantic/title match (score >= 24) so casual conversational words never hijack the active course!
    const topCandidate = rawTop && rawTop.score >= 24 ? rawTop.formation : null;
    const secondCandidate = rawSecond && rawSecond.score >= 24 ? rawSecond.formation : null;

    // Detect comparison / switch between previous formation and new formation (e.g. Confeitaria -> Panificação!)
    let previousFormation: FormationRecord | null = null;
    if (activeFormationId) {
      const prevRes = await db.query<FormationRecord>(
        `select id, official_name, slug, aliases, line, area, short_description,
                published_syllabus, prerequisites, modality, reference_duration,
                responsible_institution, geographic_scope, official_url,
                verification_state, source_listing, consulted_at::text, editorial_state,
                historical_note, auto_offer_blocked
         from formations where id = $1`,
        [activeFormationId],
      );
      previousFormation = prevRes.rows[0] ?? null;
    }

    // Handle confirmation to forward pending question to unit ("sim", "quero que peça", "pode encaminhar")
    if (
      conv.open_question &&
      /\b(sim|pode sim|quero sim|pode pedir|pode encaminhar|por favor|confirma pra mim)\b/.test(nText) &&
      !topCandidate
    ) {
      const t0 = Date.now();
      const handoff = await transferirParaPessoa(db, {
        conversationId: conv.id,
        unitId: activeUnitId,
        reason: 'Confirmação de grade/valor local pendente solicitada pelo interessado',
        openQuestion: conv.open_question,
        inActiveVoiceCall: input.modality === 'voice_call_turn',
        now,
      });
      toolsInvoked.push({
        toolName: 'transferir_para_pessoa',
        input: { openQuestion: conv.open_question },
        outputSummary: handoff,
        durationMs: Date.now() - t0,
      });
      replyText = `${introGreeting}Pronto, já encaminhei sua pergunta para a equipe de matrículas da unidade com o curso, a cidade${activeShift ? `, a preferência pelo turno da ${activeShift}` : ''} e o ponto pendente para confirmarem com você.`;
    }
    // Disambiguation required BEFORE offering enrollment (e.g. "administração", "trabalhar em hotel", "carro e moto", etc.)
    else if (searchResult?.disambiguationQuestion && searchResult.candidates.length > 0) {
      const c1 = searchResult.candidates[0]!.formation;
      const c2 = searchResult.candidates[1]?.formation;
      activeFormationId = c1.id;
      secondaryFormationId = c2?.id ?? null;

      for (const c of searchResult.candidates.slice(0, 2)) {
        sources.push({
          id: c.formation.id,
          title: `${c.formation.official_name} (${c.formation.responsible_institution})`,
          url: c.formation.official_url,
        });
      }

      if (c2) {
        replyText = `${introGreeting}Temos duas opções próximas: **${c1.official_name}** (${c1.responsible_institution}), que ${c1.short_description.charAt(0).toLowerCase() + c1.short_description.slice(1)} E **${c2.official_name}** (${c2.responsible_institution}), que ${c2.short_description.charAt(0).toLowerCase() + c2.short_description.slice(1)} ${searchResult.disambiguationQuestion}`;
      } else {
        replyText = `${introGreeting}Em **${c1.official_name}** (${c1.responsible_institution}), o curso ${c1.short_description.charAt(0).toLowerCase() + c1.short_description.slice(1)} ${searchResult.disambiguationQuestion}`;
      }
      openQuestion = searchResult.disambiguationQuestion;
    }
    // Course switched or compared (e.g. "quero trabalhar com doces" -> Confeitaria, then "prefiro fazer pão" -> Panificação!)
    else if (topCandidate && previousFormation && topCandidate.id !== previousFormation.id) {
      secondaryFormationId = previousFormation.id;
      activeFormationId = topCandidate.id;
      sources.push(
        { id: topCandidate.id, title: topCandidate.official_name, url: topCandidate.official_url },
        { id: previousFormation.id, title: previousFormation.official_name, url: previousFormation.official_url },
      );

      const newTopics = (topCandidate.published_syllabus ?? []).slice(0, 2).join(' e ');
      const prevTopics = (previousFormation.published_syllabus ?? []).slice(0, 1).join('');

      let locationTail = 'Em qual cidade você pretende estudar?';
      if (activeCity) {
        const tLoc = Date.now();
        const locOut = await localizarUnidadeEConsultarOferta(db, {
          cityOrUnitQuery: activeCity,
          formationId: topCandidate.id,
          preferredShift: (activeShift as 'manha' | 'tarde' | 'noite' | 'sabado' | undefined) ?? undefined,
          nowIso: now.toISOString(),
        });
        toolsInvoked.push({
          toolName: 'localizar_unidade_e_consultar_oferta',
          input: { cityOrUnitQuery: activeCity, formationId: topCandidate.id },
          outputSummary: { status: locOut.status, validOffersCount: locOut.validOffers.length },
          durationMs: Date.now() - tLoc,
        });
        if (locOut.selectedUnit) {
          activeUnitId = locOut.selectedUnit.id;
          const off = locOut.requestedShiftOffer ?? locOut.validOffers[0];
          if (off) {
            sources.push({
              id: off.id,
              title: `Oferta local · ${locOut.selectedUnit.name}`,
              url: topCandidate.official_url,
              validUntil: off.valid_until,
              unitName: locOut.selectedUnit.name,
            });
            locationTail = `Mantendo sua cidade (${locOut.selectedUnit.city}), na ${locOut.selectedUnit.name} há turma no turno da ${off.shift} (${off.schedule_label ?? 'horário a confirmar'})${off.price_brl ? `, com mensalidade de R$ ${Number(off.price_brl).toFixed(2).replace('.', ',')}` : ''}. Quer saber mais sobre essa turma?`;
          } else {
            locationTail = `Mantendo sua cidade (${locOut.selectedUnit.city}), quer que eu consulte os horários disponíveis de ${topCandidate.official_name} na ${locOut.selectedUnit.name}?`;
          }
        } else {
          locationTail = `Mantendo ${activeCity} como sua cidade, quer que eu verifique a unidade mais próxima para ${topCandidate.official_name}?`;
        }
      }

      replyText = `${introGreeting}Boa escolha para comparar! Enquanto **${previousFormation.official_name}** foca em ${prevTopics.toLowerCase()}, o curso de **${topCandidate.official_name}** trabalha ${newTopics.toLowerCase()}${topCandidate.reference_duration ? ` (duração nacional de referência: ${topCandidate.reference_duration})` : ''}. ${locationTail}`;
    }
    // New course discovered OR querying local offer / price / shift for active course!
    else {
      const currentFormation = topCandidate ?? previousFormation;
      if (topCandidate) {
        activeFormationId = topCandidate.id;
        if (secondCandidate && /\b(tambem|ou|diferenca)\b/.test(nText)) {
          secondaryFormationId = secondCandidate.id;
        }
      }

      const isExplicitNewPriceOrScheduleQuestion =
        asksFinancialPriceOrSchedule &&
        (!previousFormation ||
          !conv.preferred_city ||
          /\b(qual o valor|quanto custa|qual o preco|qual a mensalidade|quais os horarios|qual o horario|quando comeca|desconto de outra|mesmo valor)\b/.test(
            nText,
          ));

      const isInitialCourseOrLocationTurn = Boolean(
        (topCandidate && topCandidate.id !== previousFormation?.id) ||
          mentionedCity ||
          mentionedShift ||
          isExplicitNewPriceOrScheduleQuestion,
      );

      let humanHandled = false;
      if (!isInitialCourseOrLocationTurn) {
        let unitNameForHuman: string | null = null;
        let unitAddressForHuman: string | null = null;
        let validOffersForHuman: LocalOfferRow[] = [];

        if (currentFormation && activeCity) {
          const locSnap = await localizarUnidadeEConsultarOferta(db, {
            cityOrUnitQuery: activeCity,
            formationId: currentFormation.id,
            preferredShift: (activeShift as 'manha' | 'tarde' | 'noite' | 'sabado' | undefined) ?? undefined,
            nowIso: now.toISOString(),
          });
          if (locSnap.selectedUnit) {
            activeUnitId = locSnap.selectedUnit.id;
            unitNameForHuman = locSnap.selectedUnit.name;
            unitAddressForHuman = locSnap.selectedUnit.address;
            validOffersForHuman = locSnap.validOffers;
          }
        }

        const humanOut = await tryNaturalHumanContinuation({
          userText: input.text,
          normalizedText: nText,
          isFirstTurn: isFirstConversationTurn,
          modality: input.modality,
          recentMessages,
          currentFormation,
          activeCity,
          activeShift,
          unitName: unitNameForHuman,
          unitAddress: unitAddressForHuman,
          validOffers: validOffersForHuman,
          interactiveHumanMode: input.interactiveHumanMode,
        });

        if (humanOut.handled) {
          humanHandled = true;
          replyText = humanOut.replyText;
          if (humanOut.openQuestion !== undefined) openQuestion = humanOut.openQuestion;
          if (humanOut.callShouldEnd) callShouldEnd = true;
          if (currentFormation) {
            sources.push({
              id: currentFormation.id,
              title: `${currentFormation.official_name} (${currentFormation.responsible_institution})`,
              url: currentFormation.official_url,
            });
          }
        }
      }

      if (humanHandled) {
        // Natural human continuation handled the turn smoothly!
      } else if (!currentFormation && asksFinancialPriceOrSchedule) {
        openQuestion = 'Identificar curso e cidade para informar valor e horários vigentes';
        replyText = `${introGreeting}Os valores, turnos e datas de início variam conforme o curso e a unidade. Qual curso você tem interesse em fazer e em qual cidade?`;
      } else if (!currentFormation) {
        replyText = `${introGreeting}Posso ajudar você a encontrar um curso profissionalizante, técnico (Tecmix), graduação (Centro Universitário IM), EJA ou cursos de trânsito, além de tirar dúvidas sobre unidades e matrículas. O que você tem vontade de aprender ou resolver hoje?`;
      } else {
        sources.push({
          id: currentFormation.id,
          title: `${currentFormation.official_name} (${currentFormation.responsible_institution})`,
          url: currentFormation.official_url,
        });

        // Special handling for EJA: ask stage + city first!
        if (currentFormation.line === 'eja' && !activeCity) {
          openQuestion = 'Identificar etapa de ensino (Fundamental/Médio) e cidade para EJA';
          replyText = `${introGreeting}Na parceria Instituto Mix e ETP para o **EJA**, você conclui os estudos com acompanhamento pela plataforma de ensino. Qual etapa você precisa concluir e em qual cidade você mora?`;
        }
        // Special handling for Pos-Graduação pending source
        else if (currentFormation.line === 'pos_graduacao') {
          replyText = `${introGreeting}${currentFormation.short_description} Posso enviar o canal do Centro Universitário IM (https://centrouniversitarioim.com.br/) ou encaminhar sua pergunta para a equipe acadêmica.`;
        }
        // If we have NO city yet (and user didn't mention one), explain 2 syllabus items and ask city!
        else if (!activeCity && !asksFinancialPriceOrSchedule) {
          const syllabusTwo = (currentFormation.published_syllabus ?? []).slice(0, 2);
          const syllabusPhrase =
            syllabusTwo.length >= 2
              ? `você vê conteúdos como ${syllabusTwo[0]!.toLowerCase()} e ${syllabusTwo[1]!.toLowerCase()}`
              : currentFormation.short_description;

          const lineInfo =
            currentFormation.line === 'graduacao'
              ? ' na graduação do Centro Universitário IM'
              : currentFormation.line === 'tecnico'
                ? ' na linha técnica da Tecmix'
                : '';

          let compareNote = '';
          if (secondaryFormationId && secondCandidate && secondCandidate.id !== currentFormation.id) {
            compareNote = ` Já em **${secondCandidate.official_name}**, o foco é ${secondCandidate.short_description.toLowerCase()} `;
          }

          openQuestion = `Saber em qual cidade deseja estudar ${currentFormation.official_name}`;
          if (input.interactiveHumanMode) {
            const fmtName = input.modality === 'voice_call_turn' ? currentFormation.official_name : `**${currentFormation.official_name}**`;
            const durPiece = currentFormation.reference_duration ? `, com duração média de ${currentFormation.reference_duration}` : '';
            const cleanTopic = syllabusTwo[0] && !/ementa completa/i.test(syllabusTwo[0])
              ? `você pratica ${syllabusTwo[0].toLowerCase()}`
              : 'as aulas são bem práticas em laboratório';
            replyText = `${introGreeting}Boa escolha! Em ${fmtName}${lineInfo} ${cleanTopic}${durPiece}. De qual cidade você fala comigo pra eu olhar as turmas da unidade mais próxima?`;
          } else {
            replyText = `${introGreeting}No curso de **${currentFormation.official_name}**${lineInfo}, ${syllabusPhrase}${currentFormation.reference_duration ? ` (referência nacional de ${currentFormation.reference_duration})` : ''}.${compareNote} Em qual cidade você quer estudar?`;
          }
        } else if (!activeCity && asksFinancialPriceOrSchedule) {
          openQuestion = `Informar cidade para consultar valor/horário de ${currentFormation.official_name}`;
          const fmtName = input.interactiveHumanMode && input.modality === 'voice_call_turn'
            ? currentFormation.official_name
            : `**${currentFormation.official_name}**`;
          replyText = `${introGreeting}Pra eu te passar o valor certinho e os horários de ${fmtName}, me conta em qual cidade você quer estudar?`;
        } else {
          // We HAVE both currentFormation AND activeCity -> Call localizar_unidade_e_consultar_oferta!
          const tLoc = Date.now();
          const locOut = await localizarUnidadeEConsultarOferta(db, {
            cityOrUnitQuery: activeCity!,
            formationId: currentFormation.id,
            preferredShift: (activeShift as 'manha' | 'tarde' | 'noite' | 'sabado' | undefined) ?? undefined,
            nowIso: now.toISOString(),
          });
          toolsInvoked.push({
            toolName: 'localizar_unidade_e_consultar_oferta',
            input: {
              cityOrUnitQuery: activeCity,
              formationId: currentFormation.id,
              preferredShift: activeShift,
            },
            outputSummary: {
              status: locOut.status,
              unitId: locOut.selectedUnit?.id ?? null,
              validOffers: locOut.validOffers.length,
              expiredOffers: locOut.expiredOffers.length,
              missingFields: locOut.missingFields,
            },
            durationMs: Date.now() - tLoc,
          });

          // Case A: Homonymous units in the same city (e.g. Manaus -> Centro vs Cidade Nova)
          if (locOut.status === 'homonymous_units_choose_neighborhood') {
            const optionsText = locOut.homonymousUnits
              .map((u) => `**${u.neighborhood}** (${u.address})`)
              .join(' ou ');
            openQuestion = `Escolher unidade em ${activeCity} por bairro`;
            replyText = `${introGreeting}Em ${activeCity} temos mais de uma unidade: prefere consultar a do bairro ${optionsText}?`;
          }
          // Case B: City has no registered unit in the local system
          else if (locOut.status === 'city_without_registered_unit') {
            openQuestion = `Confirmar disponibilidade regional para ${currentFormation.official_name} em ${activeCity}`;
            sources.push({
              id: 'diretorio-unidades',
              title: 'Diretório Nacional de Unidades',
              url: locOut.directoryFallbackUrl,
            });
            replyText = `${introGreeting}O curso de **${currentFormation.official_name}** faz parte do catálogo nacional (${currentFormation.short_description.toLowerCase()}), mas não localizei oferta local cadastrada para ${activeCity} nesta base. Você pode consultar a escola mais próxima em ${locOut.directoryFallbackUrl} ou pedir que nossa equipe verifique a disponibilidade regional pra você.`;
          }
          // Case C: Unit resolved! Check shift, validity, another-school discount mentions, or missing local offer
          else {
            const unit = locOut.selectedUnit!;
            activeUnitId = unit.id;
            const humanUnitName = unit.name.replace(/^\[DEMO\]\s*/i, '').trim();
            const fmtCourse =
              input.interactiveHumanMode && input.modality === 'voice_call_turn'
                ? currentFormation.official_name
                : `**${currentFormation.official_name}**`;
            const niceShift = (s: string | null | undefined) =>
              !s ? '' : s === 'manha' ? 'manhã' : s === 'sabado' ? 'sábado' : s;

            // Did user ask to apply another city's discount/price?
            const mentionsOtherSchoolDiscount = /\b(desconto de outra|preco da outra|mesmo valor de nova veneza|mesmo desconto de)\b/.test(
              nText,
            );

            if (locOut.validOffers.length === 0 && locOut.expiredOffers.length > 0) {
              const exp = locOut.expiredOffers[0]!;
              const expDate = exp.valid_until
                ? new Date(exp.valid_until).toLocaleDateString('pt-BR')
                : 'data anterior';
              openQuestion = `Confirmar tabela atualizada de ${currentFormation.official_name} na ${unit.name} (oferta anterior venceu em ${expDate})`;
              sources.push({
                id: exp.id,
                title: `Oferta vencida · ${unit.name}`,
                url: currentFormation.official_url,
                validUntil: exp.valid_until,
                unitName: unit.name,
              });
              replyText = input.interactiveHumanMode
                ? `${introGreeting}Na ${humanUnitName}, a tabela anterior de ${fmtCourse} fechou em ${expDate} e a secretaria está atualizando os novos valores. Quer que eu peça pra consultora da unidade te passar o valor atualizado?`
                : `${introGreeting}Na ${unit.name}, a última tabela comercial publicada para **${currentFormation.official_name}** venceu em ${expDate}, então o valor vigente está pendente de atualização no sistema. Quer que eu encaminhe para a equipe de matrículas da unidade confirmar o valor atualizado pra você?`;
            } else if (locOut.validOffers.length === 0) {
              // Course exists nationally, absent locally in this city!
              openQuestion = `Verificar previsão de abertura de ${currentFormation.official_name} na ${unit.name}`;
              replyText = input.interactiveHumanMode
                ? `${introGreeting}Temos o curso de ${fmtCourse} aqui no Instituto Mix com aulas bem práticas, e a unidade ${humanUnitName} está fechando as datas da próxima turma. Quer que eu já deixe seu contato pra te avisarem em primeira mão?`
                : `${introGreeting}O curso de **${currentFormation.official_name}** consta no catálogo nacional (${currentFormation.short_description.toLowerCase()}), mas a ${unit.name} ainda não publicou turma ou valores vigentes para esta formação. Quer que eu encaminhe sua pergunta para a unidade confirmar previsão de abertura?`;
            } else if (activeShift && !locOut.requestedShiftOffer) {
              // Valid offers exist in OTHER shifts, but the requested shift (e.g. 'noite' in Criciúma Confeitaria!) is missing!
              const otherShifts = locOut.validOffers.map((o) => `${niceShift(o.shift)} (${o.schedule_label ?? 'confirmado'})`).join(' e ');
              openQuestion = `Confirmar disponibilidade de turma no turno da ${activeShift} para ${currentFormation.official_name} na ${unit.name}`;
              for (const vo of locOut.validOffers) {
                sources.push({
                  id: vo.id,
                  title: `Oferta ${vo.shift} · ${unit.name}`,
                  url: currentFormation.official_url,
                  validUntil: vo.valid_until,
                  unitName: unit.name,
                });
              }
              replyText = input.interactiveHumanMode
                ? `${introGreeting}No momento a ${humanUnitName} está com turmas abertas de ${fmtCourse} nos turnos da ${otherShifts}, e ainda não abriu grade à ${niceShift(activeShift)}. Algum desses horários funciona pra você ou quer que eu consulte previsão pra ${niceShift(activeShift)}?`
                : `${introGreeting}Para o turno da **${activeShift}**, a ${unit.name} ainda não tem grade local vigente publicada de **${currentFormation.official_name}** (no momento constam turmas abertas de ${otherShifts}). Quer que eu encaminhe sua pergunta para a equipe da unidade confirmar se haverá abertura à ${activeShift}?`;
            } else {
              // Active valid offer matched!
              const offer: LocalOfferRow = locOut.requestedShiftOffer ?? locOut.validOffers[0]!;
              sources.push({
                id: offer.id,
                title: `Oferta vigente · ${unit.name}`,
                url: currentFormation.official_url,
                validUntil: offer.valid_until,
                unitName: unit.name,
              });

              const syllabusIntro = isFirstConversationTurn
                ? `Em **${currentFormation.official_name}**, você trabalha ${(currentFormation.published_syllabus ?? []).slice(0, 2).join(' e ').toLowerCase()}. `
                : '';

              const otherSchoolNotice = mentionsOtherSchoolDiscount
                ? 'Cada franquia opera com condições comerciais próprias, então descontos de outra escola não se aplicam automaticamente aqui. '
                : '';

              const pricePiece = offer.price_brl
                ? `mensalidade de R$ ${Number(offer.price_brl).toFixed(2).replace('.', ',')}`
                : 'investimento pendente de publicação local';
              const seatsPiece =
                offer.known_seats !== null ? `${offer.known_seats} vagas informadas` : 'vagas sob consulta';

              openQuestion = null;
              if (input.interactiveHumanMode) {
                const startDateBr = offer.start_date
                  ? new Date(`${offer.start_date}T12:00:00Z`).toLocaleDateString('pt-BR')
                  : 'data próxima';
                const humanPrice = offer.price_brl
                  ? `por R$ ${Number(offer.price_brl).toFixed(2).replace('.', ',')} mensais`
                  : 'com valor sob consulta na unidade';
                const humanSeats = offer.known_seats !== null ? ` e restam ${offer.known_seats} vagas` : '';
                replyText = `${introGreeting}${otherSchoolNotice}Olha que boa notícia: na ${humanUnitName} temos turma de ${fmtCourse} no turno da ${niceShift(offer.shift)} (${(offer.schedule_label ?? 'horário confirmado').toLowerCase()}), começando em ${startDateBr}, ${humanPrice}${humanSeats}. Esse horário fica bom pra sua rotina?`;
              } else {
                replyText = `${introGreeting}${otherSchoolNotice}${syllabusIntro}Na **${unit.name}** (${unit.address}), a turma vigente de **${currentFormation.official_name}** no turno da **${offer.shift}** está prevista para ${offer.schedule_label ?? 'horário local'}, com início em ${offer.start_date ? new Date(`${offer.start_date}T12:00:00Z`).toLocaleDateString('pt-BR') : 'data a confirmar'}, ${seatsPiece} e ${pricePiece}. Você prefere registrar interesse nessa turma, receber o link oficial aqui no chat ou agendar uma ligação pelo WhatsApp?`;
              }
            }
          }
        }
      }
    }
  }

  // If voice service degraded during a call, append transparent fallback notice without fake claims
  if (input.voiceServiceDegraded) {
    replyText +=
      ' Notei instabilidade na conexão de voz; deixei todo o histórico salvo aqui na conversa de texto do WhatsApp para você continuar sem perder nada.';
  }

  // Persist updated conversation state
  await db.query(
    `update conversations
     set unit_id = $2,
         interest_formation_id = $3,
         secondary_formation_id = $4,
         preferred_shift = $5,
         preferred_city = $6,
         open_question = $7,
         last_commitment = $8,
         updated_at = $9
     where id = $1`,
    [
      conv.id,
      activeUnitId,
      activeFormationId,
      secondaryFormationId,
      activeShift,
      activeCity,
      openQuestion,
      lastCommitment,
      now.toISOString(),
    ],
  );

  if (activeCity && activeCity !== contactRow.preferred_city) {
    await db.query('update contacts set preferred_city = $2, updated_at = $3 where id = $1', [
      contactRow.id,
      activeCity,
      now.toISOString(),
    ]);
  }

  const totalTurnMs = Math.max(8, Date.now() - startedMs);
  const spokenText = applyPronunciationForSpeech(replyText.replace(/\*\*/g, ''));

  // Persist outbound assistant message
  await db.query(
    `insert into messages (
      id, conversation_id, direction, modality, sender_role, body, played_body,
      delivery_status, sources_json, latency_ms, created_at
    ) values ($1, $2, 'outbound', $3, 'assistant', $4, $5, 'delivered', $6::jsonb, $7, $8)`,
    [
      `msg-out-${crypto.randomUUID().slice(0, 8)}`,
      conv.id,
      input.modality === 'voice_call_turn' ? 'voice_call_turn' : 'text',
      replyText,
      input.modality === 'voice_call_turn' ? spokenText : null,
      JSON.stringify(sources),
      totalTurnMs,
      now.toISOString(),
    ],
  );

  return {
    deduplicated: false,
    suppressedBecauseHumanActive: false,
    conversationId: conv.id,
    contactId: contactRow.id,
    unitId: activeUnitId,
    replyText,
    spokenText,
    callShouldEnd,
    sources,
    toolsInvoked,
    totalTurnMs,
  };
}
