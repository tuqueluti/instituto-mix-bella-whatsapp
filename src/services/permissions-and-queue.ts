import type { AppDatabase, SqlExecutor } from '../db/index.js';

const crypto = globalThis.crypto;

export interface CallPermissionEvaluation {
  businessNumberId: string;
  contactId: string;
  permissionState: string;
  canStartCall: boolean;
  withinAllowedLocalHours: boolean;
  localHourFormatted: string;
  timezone: string;
  optOutBlocked: boolean;
  reason: string;
  actions: Array<{
    action: 'start_call' | 'send_call_permission_request';
    can_perform_action: boolean;
    reason: string;
  }>;
  expiresAt: string | null;
}

export function getLocalHourInTimezone(date: Date, timezone: string): { hour: number; minute: number; formatted: string } {
  const parts = new Intl.DateTimeFormat('pt-BR', {
    timeZone: timezone,
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(date);

  const hour = Number(parts.find((p) => p.type === 'hour')?.value ?? '12');
  const minute = Number(parts.find((p) => p.type === 'minute')?.value ?? '0');
  return {
    hour: hour === 24 ? 0 : hour,
    minute,
    formatted: `${String(hour === 24 ? 0 : hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`,
  };
}

export function parseRequestedCallbackSchedule(
  utterance: string,
  timezone: string,
  referenceNow: Date = new Date(),
): { scheduledUtc: Date; localLabel: string; confirmedHour: number; confirmedMinute: number } {
  const norm = utterance
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

  const wordNumbers: Record<string, number> = {
    uma: 13,
    duas: 14,
    tres: 15,
    quatro: 16,
    cinco: 17,
    seis: 18,
    sete: 19,
    oito: 8,
    nove: 9,
    dez: 10,
    onze: 11,
  };

  let targetHour = 16;
  let targetMinute = 15;

  const explicitHm = norm.match(/(?:as|depois das|apos as|pelas)\s*(\d{1,2})(?:h|:)?(\d{2})?/);
  if (explicitHm) {
    let h = Number(explicitHm[1]);
    const m = explicitHm[2] ? Number(explicitHm[2]) : norm.includes('depois das') ? 15 : 0;
    if (h >= 1 && h <= 7 && !norm.includes('manha')) {
      h += 12;
    }
    targetHour = h;
    targetMinute = m;
  } else {
    for (const [word, mappedHour] of Object.entries(wordNumbers)) {
      if (new RegExp(`\\b(depois das|as|apos as)\\s+${word}\\b`).test(norm)) {
        targetHour = mappedHour;
        targetMinute = norm.includes('depois das') ? 15 : 0;
        break;
      }
    }
  }

  const isTomorrow = norm.includes('amanha');

  // Determine timezone offset dynamically for the target date
  const tzFormatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });

  const baseDate = new Date(referenceNow.getTime() + (isTomorrow ? 86_400_000 : 0));
  const parts = tzFormatter.formatToParts(baseDate);
  const year = Number(parts.find((p) => p.type === 'year')?.value ?? 2026);
  const month = Number(parts.find((p) => p.type === 'month')?.value ?? 12);
  const day = Number(parts.find((p) => p.type === 'day')?.value ?? 1);
  const currentLocalHour = Number(parts.find((p) => p.type === 'hour')?.value ?? 11);
  const currentLocalMin = Number(parts.find((p) => p.type === 'minute')?.value ?? 0);

  // Compute offset between UTC and target timezone at referenceNow
  const tzOffsetMinutes = getTimezoneOffsetMinutes(timezone, baseDate);

  let scheduledUtc = new Date(
    Date.UTC(year, month - 1, day, targetHour, targetMinute, 0) - tzOffsetMinutes * 60_000,
  );

  let dayLabel = isTomorrow ? 'Amanhã' : 'Hoje';
  if (!isTomorrow && (targetHour < currentLocalHour || (targetHour === currentLocalHour && targetMinute <= currentLocalMin))) {
    scheduledUtc = new Date(scheduledUtc.getTime() + 86_400_000);
    dayLabel = 'Amanhã';
  }

  const dateFormatted = new Intl.DateTimeFormat('pt-BR', {
    timeZone: timezone,
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).format(scheduledUtc);

  const hhmm = `${String(targetHour).padStart(2, '0')}:${String(targetMinute).padStart(2, '0')}`;
  const localLabel = `${dayLabel} (${dateFormatted}) às ${hhmm} · fuso ${timezone}`;

  return {
    scheduledUtc,
    localLabel,
    confirmedHour: targetHour,
    confirmedMinute: targetMinute,
  };
}

function getTimezoneOffsetMinutes(timezone: string, date: Date): number {
  const utcStr = date.toLocaleString('en-US', { timeZone: 'UTC' });
  const tzStr = date.toLocaleString('en-US', { timeZone: timezone });
  return Math.round((new Date(tzStr).getTime() - new Date(utcStr).getTime()) / 60_000);
}

export async function getEffectiveCallPermission(
  db: SqlExecutor,
  businessNumberId: string,
  contactId: string,
  now: Date = new Date(),
): Promise<CallPermissionEvaluation> {
  // 1. Resolve unit & timezone for this business number
  const numRes = await db.query<{
    id: string;
    calling_enabled: boolean;
    outbound_enabled: boolean;
    timezone: string | null;
  }>(
    `select bn.id, bn.calling_enabled, bn.outbound_enabled, u.timezone
     from business_numbers bn
     left join units u on u.id = bn.unit_id
     where bn.id = $1`,
    [businessNumberId],
  );

  const bnum = numRes.rows[0];
  const timezone = bnum?.timezone ?? 'America/Sao_Paulo';
  const localClock = getLocalHourInTimezone(now, timezone);
  const withinAllowedLocalHours = localClock.hour >= 8 && localClock.hour < 20;

  if (!bnum || !bnum.calling_enabled || !bnum.outbound_enabled) {
    return {
      businessNumberId,
      contactId,
      permissionState: 'none',
      canStartCall: false,
      withinAllowedLocalHours,
      localHourFormatted: localClock.formatted,
      timezone,
      optOutBlocked: false,
      reason: 'Número empresarial sem Calling ativo habilitado.',
      actions: [
        { action: 'start_call', can_perform_action: false, reason: 'outbound_calling_disabled' },
        { action: 'send_call_permission_request', can_perform_action: false, reason: 'outbound_calling_disabled' },
      ],
      expiresAt: null,
    };
  }

  // 2. Check explicit contact preferences (opt-out is strictly respected!)
  const prefRes = await db.query<{ scope: string; business_number_id: string }>(
    `select scope, business_number_id
     from contact_preferences
     where contact_id = $1 and active = true
       and (business_number_id = $2 or scope = 'stop_all')`,
    [contactId, businessNumberId],
  );

  const hasOptOut = prefRes.rows.some((p) => p.scope === 'no_calls' || p.scope === 'stop_all');
  if (hasOptOut) {
    return {
      businessNumberId,
      contactId,
      permissionState: 'revoked',
      canStartCall: false,
      withinAllowedLocalHours,
      localHourFormatted: localClock.formatted,
      timezone,
      optOutBlocked: true,
      reason: 'Bloqueado por preferência explícita do contato (não receber ligações / opt-out).',
      actions: [
        { action: 'start_call', can_perform_action: false, reason: 'opt_out_preference_active' },
        { action: 'send_call_permission_request', can_perform_action: false, reason: 'opt_out_preference_active' },
      ],
      expiresAt: null,
    };
  }

  // 3. Query permission strictly for THIS (business_number_id, contact_id) pair!
  // Another unit/number's permission NEVER leaks here.
  const permRes = await db.query<{
    id: string;
    state: string;
    expires_at: string | null;
    requests_last_24h: number;
    requests_last_7d: number;
    last_requested_at: string | null;
    last_connected_call_at: string | null;
  }>(
    `select id, state, expires_at::text, requests_last_24h, requests_last_7d,
            last_requested_at::text, last_connected_call_at::text
     from call_permissions
     where business_number_id = $1 and contact_id = $2`,
    [businessNumberId, contactId],
  );

  const perm = permRes.rows[0];
  let effectiveState = perm?.state ?? 'none';

  // Auto-expire temporary permission if past TTL (7 days)
  if (effectiveState === 'temporary' && perm?.expires_at) {
    if (new Date(perm.expires_at).getTime() <= now.getTime()) {
      effectiveState = 'expired';
      await db.query(
        `update call_permissions set state = 'expired', updated_at = $2 where id = $1`,
        [perm.id, now.toISOString()],
      );
    }
  }

  // Check rate limits for requesting permission: max 1 in 24h, max 2 in 7d (resets after connected call)
  let req24h = perm?.requests_last_24h ?? 0;
  let req7d = perm?.requests_last_7d ?? 0;
  if (perm?.last_requested_at) {
    const elapsedMs = now.getTime() - new Date(perm.last_requested_at).getTime();
    if (elapsedMs > 24 * 3_600_000) req24h = 0;
    if (elapsedMs > 7 * 86_400_000) req7d = 0;
  }
  if (perm?.last_connected_call_at && perm?.last_requested_at) {
    if (new Date(perm.last_connected_call_at).getTime() > new Date(perm.last_requested_at).getTime()) {
      req24h = 0;
      req7d = 0;
    }
  }

  const canSendPermRequest = req24h < 1 && req7d < 2;
  const permRequestReason = canSendPermRequest
    ? 'eligible_for_permission_request'
    : req24h >= 1
      ? 'limite_meta_1_solicitacao_em_24h_atingido'
      : 'limite_meta_2_solicitacoes_em_7_dias_atingido';

  if (effectiveState !== 'temporary' && effectiveState !== 'permanent') {
    const mapReasons: Record<string, string> = {
      none: 'Sem permissão oficial de chamada para este número empresarial. Necessário solicitar autorização no WhatsApp.',
      pending_request: 'Solicitação de permissão enviada; aguardando aceite da pessoa no WhatsApp.',
      rejected: 'Permissão de chamada recusada pela pessoa.',
      expired: 'Permissão temporária de 7 dias vencida.',
      revoked: 'Permissão de chamada revogada pela pessoa.',
    };
    return {
      businessNumberId,
      contactId,
      permissionState: effectiveState,
      canStartCall: false,
      withinAllowedLocalHours,
      localHourFormatted: localClock.formatted,
      timezone,
      optOutBlocked: false,
      reason: mapReasons[effectiveState] ?? 'Permissão indisponível.',
      actions: [
        { action: 'start_call', can_perform_action: false, reason: `permission_${effectiveState}` },
        { action: 'send_call_permission_request', can_perform_action: canSendPermRequest, reason: permRequestReason },
      ],
      expiresAt: perm?.expires_at ?? null,
    };
  }

  if (!withinAllowedLocalHours) {
    return {
      businessNumberId,
      contactId,
      permissionState: effectiveState,
      canStartCall: false,
      withinAllowedLocalHours: false,
      localHourFormatted: localClock.formatted,
      timezone,
      optOutBlocked: false,
      reason: `Fora da janela de horário permitido no fuso do destinatário (${localClock.formatted} em ${timezone}; janela 08:00–20:00).`,
      actions: [
        { action: 'start_call', can_perform_action: false, reason: 'outside_recipient_allowed_hours' },
        { action: 'send_call_permission_request', can_perform_action: false, reason: 'already_authorized' },
      ],
      expiresAt: perm?.expires_at ?? null,
    };
  }

  return {
    businessNumberId,
    contactId,
    permissionState: effectiveState,
    canStartCall: true,
    withinAllowedLocalHours: true,
    localHourFormatted: localClock.formatted,
    timezone,
    optOutBlocked: false,
    reason: `Autorização ${effectiveState === 'permanent' ? 'permanente' : 'temporária vigente'} confirmada para este par número–pessoa.`,
    actions: [
      { action: 'start_call', can_perform_action: true, reason: 'authorized_and_within_window' },
      { action: 'send_call_permission_request', can_perform_action: false, reason: 'already_authorized' },
    ],
    expiresAt: perm?.expires_at ?? null,
  };
}

export async function requestWhatsAppCallPermission(
  db: AppDatabase,
  params: {
    businessNumberId: string;
    contactId: string;
    conversationId?: string | null;
    purpose: string;
    idempotencyKey?: string;
    now?: Date;
  },
): Promise<{
  ok: boolean;
  permissionState: string;
  mechanismUsed: 'interactive_in_24h_window' | 'approved_template_outside_24h' | 'already_authorized' | 'blocked';
  reason: string;
}> {
  const now = params.now ?? new Date();
  const evalBefore = await getEffectiveCallPermission(db, params.businessNumberId, params.contactId, now);

  if (evalBefore.optOutBlocked) {
    return {
      ok: false,
      permissionState: 'revoked',
      mechanismUsed: 'blocked',
      reason: evalBefore.reason,
    };
  }

  if (evalBefore.permissionState === 'temporary' || evalBefore.permissionState === 'permanent') {
    return {
      ok: true,
      permissionState: evalBefore.permissionState,
      mechanismUsed: 'already_authorized',
      reason: 'Permissão de chamada já ativa para este número empresarial.',
    };
  }

  const sendAction = evalBefore.actions.find((a) => a.action === 'send_call_permission_request');
  if (!sendAction?.can_perform_action) {
    return {
      ok: false,
      permissionState: evalBefore.permissionState,
      mechanismUsed: 'blocked',
      reason: `Limite da plataforma atingido (${sendAction?.reason ?? 'indisponível'}): máximo de 1 pedido em 24h e 2 em 7 dias por par número–pessoa. Ofereça continuidade por texto.`,
    };
  }

  // Check whether inside 24h customer service window
  const linkRes = await db.query<{ last_customer_message_at: string | null }>(
    `select last_customer_message_at::text
     from contact_unit_links
     where contact_id = $1 and business_number_id = $2`,
    [params.contactId, params.businessNumberId],
  );
  const lastMsgAt = linkRes.rows[0]?.last_customer_message_at;
  const inside24h =
    lastMsgAt !== null &&
    lastMsgAt !== undefined &&
    now.getTime() - new Date(lastMsgAt).getTime() <= 24 * 3_600_000;

  const mechanism = inside24h ? 'interactive_in_24h_window' : 'approved_template_outside_24h';
  const permId = `perm-${params.businessNumberId}-${params.contactId}`;
  const dedupKey =
    params.idempotencyKey ?? `permreq-${params.businessNumberId}-${params.contactId}-${Math.floor(now.getTime() / 60_000)}`;

  return db.transaction(async (tx) => {
    const existingDedup = await tx.query<{ id: string }>(
      'select id::text from permission_events where event_dedup_key = $1',
      [dedupKey],
    );
    if (existingDedup.rows.length > 0) {
      return {
        ok: true,
        permissionState: 'pending_request',
        mechanismUsed: mechanism,
        reason: 'Solicitação de permissão já registrada (idempotente).',
      };
    }

    await tx.query(
      `insert into call_permissions (
        id, business_number_id, contact_id, state, purpose,
        requests_last_24h, requests_last_7d, last_requested_at, provenance, updated_at
      ) values ($1, $2, $3, 'pending_request', $4, 1, 1, $5, $6, $5)
      on conflict (business_number_id, contact_id) do update set
        state = 'pending_request',
        purpose = excluded.purpose,
        requests_last_24h = call_permissions.requests_last_24h + 1,
        requests_last_7d = call_permissions.requests_last_7d + 1,
        last_requested_at = excluded.last_requested_at,
        provenance = excluded.provenance,
        updated_at = excluded.updated_at`,
      [permId, params.businessNumberId, params.contactId, params.purpose, now.toISOString(), mechanism],
    );

    const row = await tx.query<{ id: string }>(
      'select id from call_permissions where business_number_id = $1 and contact_id = $2',
      [params.businessNumberId, params.contactId],
    );
    const actualPermId = row.rows[0]!.id;

    await tx.query(
      `insert into permission_events (
        permission_id, business_number_id, contact_id, previous_state, new_state,
        channel_mechanism, reason, event_dedup_key, created_at
      ) values ($1, $2, $3, $4, 'pending_request', $5, $6, $7, $8)`,
      [
        actualPermId,
        params.businessNumberId,
        params.contactId,
        evalBefore.permissionState,
        mechanism,
        params.purpose,
        dedupKey,
        now.toISOString(),
      ],
    );

    if (params.conversationId) {
      const msgBody =
        mechanism === 'interactive_in_24h_window'
          ? '[Solicitação interativa oficial WhatsApp Calling] O Instituto Mix gostaria de ligar para você pelo WhatsApp sobre este atendimento. Você pode aceitar por 7 dias ou continuar falando por texto aqui no chat.'
          : '[Template aprovado fora da janela de 24h] Olá! Você solicitou retorno sobre cursos do Instituto Mix. Autorize a chamada pelo botão oficial abaixo ou responda por texto.';
      await tx.query(
        `insert into messages (
          id, conversation_id, direction, modality, sender_role, body, delivery_status, created_at
        ) values ($1, $2, 'outbound', $3, 'system', $4, 'delivered', $5)`,
        [
          `msg-perm-${crypto.randomUUID().slice(0, 8)}`,
          params.conversationId,
          mechanism === 'interactive_in_24h_window' ? 'interactive_permission' : 'template',
          msgBody,
          now.toISOString(),
        ],
      );
    }

    return {
      ok: true,
      permissionState: 'pending_request',
      mechanismUsed: mechanism,
      reason:
        mechanism === 'interactive_in_24h_window'
          ? 'Solicitação interativa de permissão enviada dentro da janela de 24h.'
          : 'Template aprovado de permissão enviado (fora da janela de 24h), com opção de texto.',
    };
  });
}

export async function respondToCallPermissionDecision(
  db: AppDatabase,
  params: {
    businessNumberId: string;
    contactId: string;
    decision: 'temporary' | 'permanent' | 'rejected' | 'revoked';
    eventDedupKey?: string;
    now?: Date;
  },
): Promise<{ permissionState: string; activatedCallbacks: number; cancelledCallbacks: number }> {
  const now = params.now ?? new Date();
  const expiresAt =
    params.decision === 'temporary'
      ? new Date(now.getTime() + 7 * 86_400_000).toISOString()
      : null;

  return db.transaction(async (tx) => {
    const permId = `perm-${params.businessNumberId}-${params.contactId}`;
    const prev = await tx.query<{ id: string; state: string }>(
      'select id, state from call_permissions where business_number_id = $1 and contact_id = $2',
      [params.businessNumberId, params.contactId],
    );

    await tx.query(
      `insert into call_permissions (
        id, business_number_id, contact_id, state, purpose, granted_at, expires_at, provenance, updated_at
      ) values ($1, $2, $3, $4, 'atendimento_solicitado', $5, $6, 'whatsapp_webhook_decision', $7)
      on conflict (business_number_id, contact_id) do update set
        state = excluded.state,
        granted_at = case when excluded.state in ('temporary', 'permanent') then excluded.granted_at else call_permissions.granted_at end,
        expires_at = excluded.expires_at,
        provenance = 'whatsapp_webhook_decision',
        updated_at = excluded.updated_at`,
      [
        prev.rows[0]?.id ?? permId,
        params.businessNumberId,
        params.contactId,
        params.decision,
        params.decision === 'temporary' || params.decision === 'permanent' ? now.toISOString() : null,
        expiresAt,
        now.toISOString(),
      ],
    );

    const actualPermId = prev.rows[0]?.id ?? permId;
    await tx.query(
      `insert into permission_events (
        permission_id, business_number_id, contact_id, previous_state, new_state,
        channel_mechanism, reason, event_dedup_key, created_at
      ) values ($1, $2, $3, $4, $5, 'whatsapp_user_response', 'Decisão do titular no WhatsApp', $6, $7)
      on conflict (event_dedup_key) do nothing`,
      [
        actualPermId,
        params.businessNumberId,
        params.contactId,
        prev.rows[0]?.state ?? 'none',
        params.decision,
        params.eventDedupKey ?? `permdec-${crypto.randomUUID()}`,
        now.toISOString(),
      ],
    );

    let activatedCallbacks = 0;
    let cancelledCallbacks = 0;

    if (params.decision === 'temporary' || params.decision === 'permanent') {
      const upd = await tx.query(
        `update callbacks
         set queue_state = 'scheduled', block_or_defer_reason = null, updated_at = $3
         where business_number_id = $1 and contact_id = $2 and queue_state = 'awaiting_permission'`,
        [params.businessNumberId, params.contactId, now.toISOString()],
      );
      activatedCallbacks = upd.rowCount;
    } else {
      const upd = await tx.query(
        `update callbacks
         set queue_state = 'blocked',
             block_or_defer_reason = $3,
             updated_at = $4
         where business_number_id = $1 and contact_id = $2
           and queue_state in ('awaiting_permission', 'scheduled', 'deferred')`,
        [
          params.businessNumberId,
          params.contactId,
          params.decision === 'rejected'
            ? 'Permissão de chamada recusada pela pessoa no WhatsApp.'
            : 'Permissão de chamada revogada pela pessoa enquanto o retorno estava pendente.',
          now.toISOString(),
        ],
      );
      cancelledCallbacks = upd.rowCount;
    }

    return { permissionState: params.decision, activatedCallbacks, cancelledCallbacks };
  });
}

export async function atualizarPreferenciaContato(
  db: AppDatabase,
  params: {
    contactId: string;
    businessNumberId: string;
    unitId: string | null;
    scope: 'no_calls' | 'no_promotional' | 'stop_all';
    source: string;
    now?: Date;
  },
): Promise<{ cancelledCallbacksCount: number }> {
  const now = params.now ?? new Date();

  return db.transaction(async (tx) => {
    await tx.query(
      `insert into contact_preferences (
        contact_id, unit_id, business_number_id, scope, active, source, immutable_against_import, updated_at
      ) values ($1, $2, $3, $4, true, $5, true, $6)
      on conflict (contact_id, business_number_id, scope) do update set
        active = true,
        source = excluded.source,
        immutable_against_import = true,
        updated_at = excluded.updated_at`,
      [params.contactId, params.unitId, params.businessNumberId, params.scope, params.source, now.toISOString()],
    );

    let cancelledCallbacksCount = 0;

    if (params.scope === 'no_calls' || params.scope === 'stop_all') {
      await tx.query(
        `update call_permissions
         set state = 'revoked', provenance = $3, updated_at = $4
         where contact_id = $1 and ($2 = 'stop_all' or business_number_id = $5)`,
        [params.contactId, params.scope, params.source, now.toISOString(), params.businessNumberId],
      );

      const cbCancel = await tx.query(
        `update callbacks
         set queue_state = 'cancelled_opt_out',
             block_or_defer_reason = $3,
             updated_at = $4
         where contact_id = $1
           and ($2 = 'stop_all' or business_number_id = $5)
           and queue_state in ('awaiting_permission', 'scheduled', 'deferred', 'leased')`,
        [
          params.contactId,
          params.scope,
          `Cancelado imediatamente por pedido de preferência (${params.scope}).`,
          now.toISOString(),
          params.businessNumberId,
        ],
      );
      cancelledCallbacksCount = cbCancel.rowCount;
    } else if (params.scope === 'no_promotional') {
      const cbCancel = await tx.query(
        `update callbacks
         set queue_state = 'cancelled_opt_out',
             block_or_defer_reason = 'Cancelado por oposição a contatos promocionais.',
             updated_at = $3
         where contact_id = $1 and business_number_id = $2
           and batch_id is not null
           and queue_state in ('awaiting_permission', 'scheduled', 'deferred')`,
        [params.contactId, params.businessNumberId, now.toISOString()],
      );
      cancelledCallbacksCount = cbCancel.rowCount;
    }

    await tx.query(
      `insert into audit_logs (actor_type, actor_id, unit_id, action, entity_type, entity_id, details, created_at)
       values ('contact', $1, $2, 'update_contact_preference', 'contact', $1, $3::jsonb, $4)`,
      [
        params.contactId,
        params.unitId,
        JSON.stringify({ scope: params.scope, source: params.source, cancelledCallbacksCount }),
        now.toISOString(),
      ],
    );

    return { cancelledCallbacksCount };
  });
}

export async function solicitarPermissaoEProgramarRetorno(
  db: AppDatabase,
  params: {
    conversationId?: string | null;
    contactId: string;
    unitId: string;
    businessNumberId: string;
    formationId?: string | null;
    origin: string;
    purpose: string;
    scheduleExpression: string;
    idempotencyKey: string;
    now?: Date;
  },
): Promise<{
  callbackId: string;
  queueState: string;
  permissionState: string;
  scheduledLocalLabel: string;
  scheduledForUtc: string;
  timezone: string;
  blockedReason: string | null;
}> {
  const now = params.now ?? new Date();

  const existingCb = await db.query<{
    id: string;
    queue_state: string;
    scheduled_local_label: string;
    scheduled_for_utc: string;
    local_timezone: string;
    block_or_defer_reason: string | null;
  }>(
    `select id, queue_state, scheduled_local_label, scheduled_for_utc::text, local_timezone, block_or_defer_reason
     from callbacks where idempotency_key = $1`,
    [params.idempotencyKey],
  );

  if (existingCb.rows.length > 0) {
    const row = existingCb.rows[0]!;
    const perm = await getEffectiveCallPermission(db, params.businessNumberId, params.contactId, now);
    return {
      callbackId: row.id,
      queueState: row.queue_state,
      permissionState: perm.permissionState,
      scheduledLocalLabel: row.scheduled_local_label,
      scheduledForUtc: row.scheduled_for_utc,
      timezone: row.local_timezone,
      blockedReason: row.block_or_defer_reason,
    };
  }

  const unitRes = await db.query<{ timezone: string }>('select timezone from units where id = $1', [params.unitId]);
  const timezone = unitRes.rows[0]?.timezone ?? 'America/Sao_Paulo';
  const parsed = parseRequestedCallbackSchedule(params.scheduleExpression, timezone, now);

  const permCheck = await getEffectiveCallPermission(db, params.businessNumberId, params.contactId, now);

  if (permCheck.optOutBlocked) {
    const cbId = `cb-${crypto.randomUUID().slice(0, 8)}`;
    await db.query(
      `insert into callbacks (
        id, conversation_id, contact_id, unit_id, business_number_id, formation_id,
        origin, purpose, local_timezone, scheduled_local_label, scheduled_for_utc,
        queue_state, block_or_defer_reason, idempotency_key, created_at, updated_at
      ) values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, 'blocked', $12, $13, $14, $14)`,
      [
        cbId,
        params.conversationId ?? null,
        params.contactId,
        params.unitId,
        params.businessNumberId,
        params.formationId ?? null,
        params.origin,
        params.purpose,
        timezone,
        parsed.localLabel,
        parsed.scheduledUtc.toISOString(),
        permCheck.reason,
        params.idempotencyKey,
        now.toISOString(),
      ],
    );
    return {
      callbackId: cbId,
      queueState: 'blocked',
      permissionState: permCheck.permissionState,
      scheduledLocalLabel: parsed.localLabel,
      scheduledForUtc: parsed.scheduledUtc.toISOString(),
      timezone,
      blockedReason: permCheck.reason,
    };
  }

  let permissionState = permCheck.permissionState;
  let queueState: 'scheduled' | 'awaiting_permission' | 'blocked' =
    permissionState === 'temporary' || permissionState === 'permanent' ? 'scheduled' : 'awaiting_permission';
  let blockedReason: string | null = null;

  if (queueState === 'awaiting_permission') {
    const reqRes = await requestWhatsAppCallPermission(db, {
      businessNumberId: params.businessNumberId,
      contactId: params.contactId,
      conversationId: params.conversationId,
      purpose: params.purpose,
      idempotencyKey: `perm-${params.idempotencyKey}`,
      now,
    });
    permissionState = reqRes.permissionState;
    if (!reqRes.ok && permissionState !== 'pending_request') {
      queueState = 'blocked';
      blockedReason = reqRes.reason;
    }
  }

  const cbId = `cb-${crypto.randomUUID().slice(0, 8)}`;
  await db.query(
    `insert into callbacks (
      id, conversation_id, contact_id, unit_id, business_number_id, formation_id,
      origin, purpose, local_timezone, scheduled_local_label, scheduled_for_utc,
      queue_state, block_or_defer_reason, idempotency_key, created_at, updated_at
    ) values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $15)`,
    [
      cbId,
      params.conversationId ?? null,
      params.contactId,
      params.unitId,
      params.businessNumberId,
      params.formationId ?? null,
      params.origin,
      params.purpose,
      timezone,
      parsed.localLabel,
      parsed.scheduledUtc.toISOString(),
      queueState,
      blockedReason,
      params.idempotencyKey,
      now.toISOString(),
    ],
  );

  return {
    callbackId: cbId,
    queueState,
    permissionState,
    scheduledLocalLabel: parsed.localLabel,
    scheduledForUtc: parsed.scheduledUtc.toISOString(),
    timezone,
    blockedReason,
  };
}

export interface DialerAdapterResult {
  status: 'connected' | 'ringing' | 'no_answer' | 'timeout_unknown' | 'provider_error';
  externalCallId?: string;
  errorMessage?: string;
}

export type OutboundDialerAdapter = (req: {
  callbackId: string;
  businessNumberId: string;
  contactId: string;
  unitId: string;
  purpose: string;
  businessAttemptKey: string;
}) => Promise<DialerAdapterResult>;

export const defaultSimulatorDialer: OutboundDialerAdapter = async (req) => ({
  status: 'connected',
  externalCallId: `wacall.sim.${req.callbackId}.${req.businessAttemptKey.slice(-6)}`,
});

export async function processNextDueCallback(
  db: AppDatabase,
  options: {
    workerId: string;
    now?: Date;
    dialer?: OutboundDialerAdapter;
  },
): Promise<{
  processed: boolean;
  callbackId?: string;
  outcome?: 'dialed' | 'reconciled_existing_call' | 'blocked_zero_calls' | 'deferred_outside_hours' | 'transient_retry';
  callId?: string;
  reason?: string;
}> {
  const now = options.now ?? new Date();
  const dialer = options.dialer ?? defaultSimulatorDialer;
  const leaseUntil = new Date(now.getTime() + 30_000);

  // Atomic claim with PostgreSQL FOR UPDATE SKIP LOCKED
  const claimed = await db.transaction(async (tx) => {
    const res = await tx.query<{
      id: string;
      batch_id: string | null;
      conversation_id: string | null;
      contact_id: string;
      unit_id: string;
      business_number_id: string;
      formation_id: string | null;
      purpose: string;
      queue_state: string;
      attempts_count: number;
      max_attempts: number;
      last_provider_call_id: string | null;
    }>(
      `update callbacks
       set queue_state = 'leased',
           worker_id = $1,
           lease_until = $2,
           updated_at = $3
       where id = (
         select id from callbacks
         where (
           (queue_state in ('scheduled', 'deferred', 'reconcile_required')
             and scheduled_for_utc <= $3
             and (next_retry_at is null or next_retry_at <= $3))
           or (queue_state = 'leased' and lease_until < $3)
         )
         order by scheduled_for_utc asc
         limit 1
         for update skip locked
       )
       returning id, batch_id, conversation_id, contact_id, unit_id, business_number_id,
                 formation_id, purpose, queue_state, attempts_count, max_attempts, last_provider_call_id`,
      [options.workerId, leaseUntil.toISOString(), now.toISOString()],
    );
    return res.rows[0] ?? null;
  });

  if (!claimed) {
    return { processed: false };
  }

  // 1. Reconcile before ANY new dial if previous attempt timed out / worker crashed!
  const existingCallRes = await db.query<{ id: string; external_call_id: string; call_state: string }>(
    `select id, external_call_id, call_state from calls where callback_id = $1 order by created_at desc limit 1`,
    [claimed.id],
  );
  if (existingCallRes.rows.length > 0) {
    const existingCall = existingCallRes.rows[0]!;
    await db.transaction(async (tx) => {
      await tx.query(
        `update callbacks
         set queue_state = 'completed',
             block_or_defer_reason = 'Reconciliado com chamada já disparada anteriormente (sem rediscagem duplicada).',
             lease_until = null,
             updated_at = $2
         where id = $1`,
        [claimed.id, now.toISOString()],
      );
      await tx.query(
        `update callback_attempts set reconciled = true, outcome = 'reconciled_after_timeout'
         where callback_id = $1`,
        [claimed.id],
      );
    });
    return {
      processed: true,
      callbackId: claimed.id,
      outcome: 'reconciled_existing_call',
      callId: existingCall.id,
      reason: `Reconciliado com ${existingCall.external_call_id} sem nova discagem.`,
    };
  }

  // 2. Check batch campaign active state & budget if part of a batch
  if (claimed.batch_id) {
    const batchRes = await db.query<{ status: string; budget_limit_brl: string; spent_brl: string }>(
      'select status, budget_limit_brl::text, spent_brl::text from callback_batches where id = $1',
      [claimed.batch_id],
    );
    const batch = batchRes.rows[0];
    if (!batch || batch.status === 'paused' || batch.status === 'cancelled') {
      await db.query(
        `update callbacks
         set queue_state = $2,
             block_or_defer_reason = 'Lote pausado ou cancelado.',
             lease_until = null,
             updated_at = $3
         where id = $1`,
        [claimed.id, batch?.status === 'cancelled' ? 'blocked' : 'deferred', now.toISOString()],
      );
      return {
        processed: true,
        callbackId: claimed.id,
        outcome: 'blocked_zero_calls',
        reason: 'Campanha/lote inativo no momento do consumo.',
      };
    }
    if (Number(batch.spent_brl) >= Number(batch.budget_limit_brl)) {
      await db.query(
        `update callbacks
         set queue_state = 'blocked',
             block_or_defer_reason = 'Orçamento máximo do lote atingido.',
             lease_until = null,
             updated_at = $2
         where id = $1`,
        [claimed.id, now.toISOString()],
      );
      return {
        processed: true,
        callbackId: claimed.id,
        outcome: 'blocked_zero_calls',
        reason: 'Orçamento do lote esgotado.',
      };
    }
  }

  // 3. Enforce max attempts (1 by operational default)
  if (claimed.attempts_count >= claimed.max_attempts) {
    await db.query(
      `update callbacks
       set queue_state = 'blocked',
           block_or_defer_reason = 'Limite máximo de tentativas operacionais atingido.',
           lease_until = null,
           updated_at = $2
       where id = $1`,
      [claimed.id, now.toISOString()],
    );
    return {
      processed: true,
      callbackId: claimed.id,
      outcome: 'blocked_zero_calls',
      reason: 'Limite de tentativas já consumido.',
    };
  }

  // 4. Revalidate GET /{PHONE_NUMBER_ID}/call_permissions -> actions[start_call] at dial instant!
  const permSnapshot = await getEffectiveCallPermission(db, claimed.business_number_id, claimed.contact_id, now);
  const startCallAction = permSnapshot.actions.find((a) => a.action === 'start_call');

  if (!permSnapshot.canStartCall || !startCallAction?.can_perform_action) {
    const isOutsideHoursOnly = startCallAction?.reason === 'outside_recipient_allowed_hours';
    const nextState = permSnapshot.optOutBlocked
      ? 'cancelled_opt_out'
      : isOutsideHoursOnly
        ? 'deferred'
        : 'blocked';

    await db.query(
      `update callbacks
       set queue_state = $2,
           block_or_defer_reason = $3,
           next_retry_at = $4,
           lease_until = null,
           updated_at = $5
       where id = $1`,
      [
        claimed.id,
        nextState,
        permSnapshot.reason,
        isOutsideHoursOnly ? new Date(now.getTime() + 3_600_000).toISOString() : null,
        now.toISOString(),
      ],
    );

    return {
      processed: true,
      callbackId: claimed.id,
      outcome: isOutsideHoursOnly ? 'deferred_outside_hours' : 'blocked_zero_calls',
      reason: permSnapshot.reason,
    };
  }

  // 5. Authorized! Execute single idempotent business attempt
  const nextAttemptNum = claimed.attempts_count + 1;
  const businessAttemptKey = `${claimed.id}:attempt:${nextAttemptNum}`;

  // Check recording setting (OFF by default per LGPD!)
  const recSetting = await db.query<{ value: { enabled?: boolean } }>(
    `select value from system_settings where key = 'call_recording_enabled'`,
  );
  const recordingEnabled = Boolean(recSetting.rows[0]?.value?.enabled);

  const dialRes = await dialer({
    callbackId: claimed.id,
    businessNumberId: claimed.business_number_id,
    contactId: claimed.contact_id,
    unitId: claimed.unit_id,
    purpose: claimed.purpose,
    businessAttemptKey,
  });

  if (dialRes.status === 'provider_error') {
    const backoffMs = Math.min(300_000, 5_000 * Math.pow(2, nextAttemptNum - 1));
    await db.query(
      `update callbacks
       set queue_state = 'deferred',
           block_or_defer_reason = $2,
           next_retry_at = $3,
           lease_until = null,
           updated_at = $4
       where id = $1`,
      [
        claimed.id,
        `Erro transitório do provedor (aguardando retentativa com espera progressiva): ${dialRes.errorMessage ?? 'falha de rede'}`,
        new Date(now.getTime() + backoffMs).toISOString(),
        now.toISOString(),
      ],
    );
    return {
      processed: true,
      callbackId: claimed.id,
      outcome: 'transient_retry',
      reason: dialRes.errorMessage ?? 'Erro transitório agendado para retentativa.',
    };
  }

  const callId = `call-${crypto.randomUUID().slice(0, 8)}`;
  const externalCallId = dialRes.externalCallId ?? `wacall.sim.${callId}`;

  // Contact details for shared number greeting check
  const contactRes = await db.query<{ display_name: string | null; is_shared_number: boolean }>(
    'select display_name, is_shared_number from contacts where id = $1',
    [claimed.contact_id],
  );
  const contact = contactRes.rows[0];

  const assistantLabel = 'a Bella, assistente virtual do Instituto Mix';

  const formationRes = claimed.formation_id
    ? await db.query<{ official_name: string }>('select official_name from formations where id = $1', [claimed.formation_id])
    : { rows: [] };
  const courseTitle = formationRes.rows[0]?.official_name ?? claimed.purpose;

  const greetingText = contact?.is_shared_number
    ? `Oi, aqui é ${assistantLabel}. Este telefone foi informado para um retorno a pedido de ${contact.display_name ?? 'um interessado'} sobre ${courseTitle}. É essa pessoa quem está falando agora?`
    : `${recordingEnabled ? 'Aviso prévio: esta chamada pode ser gravada conforme a política de privacidade do Instituto Mix; caso prefira não gravar, podemos seguir por texto. ' : ''}Oi, aqui é ${assistantLabel}. Você pediu um retorno sobre o curso de ${courseTitle}. Pode falar agora?`;

  await db.transaction(async (tx) => {
    const callState =
      dialRes.status === 'connected'
        ? 'connected'
        : dialRes.status === 'no_answer'
          ? 'no_answer'
          : 'requested';

    await tx.query(
      `insert into calls (
        id, callback_id, conversation_id, contact_id, unit_id, business_number_id,
        direction, external_call_id, call_state, state_rank, recording_active,
        started_at, connected_at, created_at
      ) values ($1, $2, $3, $4, $5, $6, 'outbound', $7, $8, $9, $10, $11, $12, $11)`,
      [
        callId,
        claimed.id,
        claimed.conversation_id,
        claimed.contact_id,
        claimed.unit_id,
        claimed.business_number_id,
        externalCallId,
        callState,
        callState === 'connected' ? 4 : callState === 'no_answer' ? 5 : 1,
        recordingEnabled,
        now.toISOString(),
        callState === 'connected' ? now.toISOString() : null,
      ],
    );

    await tx.query(
      `insert into callback_attempts (
        callback_id, call_id, attempt_number, business_attempt_key,
        permission_snapshot, outcome, reason, reconciled, created_at
      ) values ($1, $2, $3, $4, $5::jsonb, $6, $7, $8, $9)`,
      [
        claimed.id,
        callId,
        nextAttemptNum,
        businessAttemptKey,
        JSON.stringify(permSnapshot),
        dialRes.status,
        dialRes.status === 'timeout_unknown'
          ? 'Timeout após envio da discagem; marcado para reconciliação obrigatória antes de qualquer nova tentativa.'
          : 'Discagem autorizada executada pelo número vinculado à unidade.',
        false,
        now.toISOString(),
      ],
    );

    const nextQueueState =
      dialRes.status === 'timeout_unknown' ? 'reconcile_required' : 'completed';

    await tx.query(
      `update callbacks
       set queue_state = $2,
           attempts_count = $3,
           last_provider_call_id = $4,
           block_or_defer_reason = $5,
           lease_until = null,
           updated_at = $6
       where id = $1`,
      [
        claimed.id,
        nextQueueState,
        nextAttemptNum,
        externalCallId,
        dialRes.status === 'timeout_unknown' ? 'Aguardando reconciliação com eventos do provedor.' : null,
        now.toISOString(),
      ],
    );

    if (dialRes.status === 'connected') {
      // Reset permission request quota after connected call per Meta rule!
      await tx.query(
        `update call_permissions
         set last_connected_call_at = $3,
             requests_last_24h = 0,
             requests_last_7d = 0,
             updated_at = $3
         where business_number_id = $1 and contact_id = $2`,
        [claimed.business_number_id, claimed.contact_id, now.toISOString()],
      );

      if (claimed.conversation_id) {
        await tx.query(
          `insert into messages (
            id, conversation_id, direction, modality, sender_role, body, played_body, created_at
          ) values ($1, $2, 'outbound', 'voice_call_turn', 'assistant', $3, $3, $4)`,
          [`msg-call-${crypto.randomUUID().slice(0, 8)}`, claimed.conversation_id, greetingText, now.toISOString()],
        );
      }

      if (claimed.batch_id) {
        await tx.query(
          `update callback_batches set spent_brl = spent_brl + 0.35, updated_at = $2 where id = $1`,
          [claimed.batch_id, now.toISOString()],
        );
      }
    }
  });

  return {
    processed: true,
    callbackId: claimed.id,
    outcome: 'dialed',
    callId,
    reason: `Chamada ${externalCallId} originada pelo número ${claimed.business_number_id}.`,
  };
}

const CALL_STATE_RANK: Record<string, number> = {
  requested: 1,
  ringing: 2,
  pre_accepted: 3,
  connected: 4,
  rejected: 5,
  no_answer: 5,
  ended: 6,
  failed: 6,
};

export async function applyCallLifecycleEvent(
  db: AppDatabase,
  params: {
    externalCallId: string;
    eventDedupKey: string;
    newState: 'requested' | 'ringing' | 'pre_accepted' | 'connected' | 'rejected' | 'no_answer' | 'ended' | 'failed';
    endReason?: string;
    durationSeconds?: number;
    now?: Date;
  },
): Promise<{ applied: boolean; deduplicated: boolean; currentState: string }> {
  const now = params.now ?? new Date();
  const incomingRank = CALL_STATE_RANK[params.newState] ?? 1;

  return db.transaction(async (tx) => {
    const dup = await tx.query<{ id: string }>(
      'select id::text from webhook_events where event_dedup_key = $1',
      [params.eventDedupKey],
    );
    if (dup.rows.length > 0) {
      const curr = await tx.query<{ call_state: string }>(
        'select call_state from calls where external_call_id = $1',
        [params.externalCallId],
      );
      return {
        applied: false,
        deduplicated: true,
        currentState: curr.rows[0]?.call_state ?? 'unknown',
      };
    }

    await tx.query(
      `insert into webhook_events (event_dedup_key, provider, signature_valid, status, payload, received_at, processed_at)
       values ($1, 'whatsapp_calling', true, 'processed', $2::jsonb, $3, $3)`,
      [params.eventDedupKey, JSON.stringify(params), now.toISOString()],
    );

    const callRes = await tx.query<{
      id: string;
      call_state: string;
      state_rank: number;
      business_number_id: string;
      contact_id: string;
    }>(
      'select id, call_state, state_rank, business_number_id, contact_id from calls where external_call_id = $1 for update',
      [params.externalCallId],
    );

    if (callRes.rows.length === 0) {
      return { applied: false, deduplicated: false, currentState: 'not_found' };
    }

    const call = callRes.rows[0]!;
    // Out-of-order convergence: never regress from a higher lifecycle rank!
    if (incomingRank < call.state_rank) {
      return { applied: false, deduplicated: false, currentState: call.call_state };
    }

    const isTerminal = incomingRank >= 5;
    await tx.query(
      `update calls
       set call_state = $2,
           state_rank = $3,
           connected_at = case when $2 = 'connected' and connected_at is null then $4::timestamptz else connected_at end,
           ended_at = case when $5 then $4::timestamptz else ended_at end,
           end_reason = coalesce($6, end_reason),
           duration_seconds = coalesce($7, duration_seconds)
       where id = $1`,
      [
        call.id,
        params.newState,
        incomingRank,
        now.toISOString(),
        isTerminal,
        params.endReason ?? null,
        params.durationSeconds ?? null,
      ],
    );

    if (params.newState === 'connected') {
      await tx.query(
        `update call_permissions
         set last_connected_call_at = $3, requests_last_24h = 0, requests_last_7d = 0, updated_at = $3
         where business_number_id = $1 and contact_id = $2`,
        [call.business_number_id, call.contact_id, now.toISOString()],
      );
    }

    return { applied: true, deduplicated: false, currentState: params.newState };
  });
}

export interface BatchCandidatePreview {
  totalCandidates: number;
  eligibleNow: number;
  awaitingPermission: number;
  blockedOrOptOut: number;
  duplicates: number;
  outsideHours: number;
  items: Array<{
    contactId: string;
    displayName: string;
    classification: 'eligible' | 'awaiting_permission' | 'blocked' | 'duplicate' | 'outside_hours';
    reason: string;
  }>;
}

export async function previewBatchCallbacks(
  db: AppDatabase,
  params: {
    unitId: string;
    businessNumberId: string;
    formationId?: string | null;
    contactIds: string[];
    now?: Date;
  },
): Promise<BatchCandidatePreview> {
  const now = params.now ?? new Date();
  const seen = new Set<string>();
  const items: BatchCandidatePreview['items'] = [];

  let eligibleNow = 0;
  let awaitingPermission = 0;
  let blockedOrOptOut = 0;
  let duplicates = 0;
  let outsideHours = 0;

  // Check already pending callbacks for same unit/number
  const existingPendingRes = await db.query<{ contact_id: string }>(
    `select contact_id from callbacks
     where unit_id = $1 and business_number_id = $2
       and queue_state in ('scheduled', 'awaiting_permission', 'leased', 'deferred')`,
    [params.unitId, params.businessNumberId],
  );
  const alreadyQueued = new Set(existingPendingRes.rows.map((r) => r.contact_id));

  for (const contactId of params.contactIds) {
    const cRes = await db.query<{ display_name: string | null }>('select display_name from contacts where id = $1', [
      contactId,
    ]);
    const displayName = cRes.rows[0]?.display_name ?? contactId;

    if (seen.has(contactId) || alreadyQueued.has(contactId)) {
      duplicates += 1;
      items.push({
        contactId,
        displayName,
        classification: 'duplicate',
        reason: seen.has(contactId)
          ? 'Contato repetido na seleção do lote.'
          : 'Já possui retorno pendente na fila desta unidade.',
      });
      seen.add(contactId);
      continue;
    }
    seen.add(contactId);

    // Check promotional opt-out too when creating a batch!
    const promoBlockedRes = await db.query<{ scope: string }>(
      `select scope from contact_preferences
       where contact_id = $1 and active = true
         and (business_number_id = $2 or scope = 'stop_all')
         and scope in ('no_calls', 'no_promotional', 'stop_all')`,
      [contactId, params.businessNumberId],
    );

    if (promoBlockedRes.rows.length > 0) {
      blockedOrOptOut += 1;
      items.push({
        contactId,
        displayName,
        classification: 'blocked',
        reason: `Preferência revogada (${promoBlockedRes.rows[0]!.scope}); importação de lote nunca reativa contato bloqueado.`,
      });
      continue;
    }

    const perm = await getEffectiveCallPermission(db, params.businessNumberId, contactId, now);
    if (perm.canStartCall) {
      eligibleNow += 1;
      items.push({ contactId, displayName, classification: 'eligible', reason: perm.reason });
    } else if (!perm.withinAllowedLocalHours && (perm.permissionState === 'temporary' || perm.permissionState === 'permanent')) {
      outsideHours += 1;
      items.push({ contactId, displayName, classification: 'outside_hours', reason: perm.reason });
    } else if (perm.permissionState === 'none' || perm.permissionState === 'pending_request') {
      awaitingPermission += 1;
      items.push({ contactId, displayName, classification: 'awaiting_permission', reason: perm.reason });
    } else {
      blockedOrOptOut += 1;
      items.push({ contactId, displayName, classification: 'blocked', reason: perm.reason });
    }
  }

  return {
    totalCandidates: params.contactIds.length,
    eligibleNow,
    awaitingPermission,
    blockedOrOptOut,
    duplicates,
    outsideHours,
    items,
  };
}
