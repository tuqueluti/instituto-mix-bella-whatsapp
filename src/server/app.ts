import crypto from 'node:crypto';
import path from 'node:path';
import fs from 'node:fs';
import express, { type Request, type Response, type NextFunction } from 'express';
import type { AppDatabase } from '../db/index.js';
import { importOfficialCatalogs } from '../catalog/importer.js';
import { INSTITUTIONAL_KNOWLEDGE } from '../catalog/knowledge.js';
import {
  buscarFormacoes,
  localizarUnidadeEConsultarOferta,
  upsertLocalOfferWithRbac,
  UpdateLocalOfferSchema,
} from '../services/catalog-search.js';
import {
  atualizarPreferenciaContato,
  getEffectiveCallPermission,
  previewBatchCallbacks,
  processNextDueCallback,
  requestWhatsAppCallPermission,
  respondToCallPermissionDecision,
  solicitarPermissaoEProgramarRetorno,
} from '../services/permissions-and-queue.js';
import { handleConversationTurn } from '../services/attendant-engine.js';
import { evaluateAndApplyBargeIn, getGeminiLiveAdapterStatus } from '../voice/gateway.js';
import { synthesizeBellaNeuralWav } from '../voice/node-neural-tts.js';
import { transcribeBellaUserAudio } from '../voice/node-neural-stt.js';

export interface AuthenticatedOperator {
  id: string;
  name: string;
  email: string;
  role: 'consultor_unidade' | 'gestor_local' | 'supervisao_rede' | 'privacidade_dpo';
  unit_id: string | null;
  online_for_live_transfer: boolean;
}

declare global {
  namespace Express {
    interface Request {
      operator?: AuthenticatedOperator;
      rawBodyBuffer?: Buffer;
    }
  }
}

function computePercentile(sorted: number[], p: number): number | null {
  if (sorted.length === 0) return null;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return sorted[idx] ?? null;
}

export function verifyWhatsAppHmacSignature(
  rawBody: Buffer,
  signatureHeader: string | undefined,
  appSecret: string,
): boolean {
  if (!signatureHeader || !signatureHeader.startsWith('sha256=')) return false;
  const expected =
    'sha256=' + crypto.createHmac('sha256', appSecret).update(rawBody).digest('hex');
  const sigBuf = Buffer.from(signatureHeader);
  const expBuf = Buffer.from(expected);
  if (sigBuf.length !== expBuf.length) return false;
  return crypto.timingSafeEqual(sigBuf, expBuf);
}

export function createApiApp(
  db: AppDatabase,
  options: { voiceGatewayPort?: number } = {},
) {
  const app = express();
  const appEnv = (process.env.APP_ENV ?? 'demo') as 'demo' | 'homologation' | 'production';
  const voiceGatewayPort = options.voiceGatewayPort ?? Number(process.env.VOICE_GATEWAY_PORT ?? 3081);

  app.use((req: Request, res: Response, next: NextFunction) => {
    const origin = req.headers.origin;
    res.setHeader('Access-Control-Allow-Origin', origin || '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, x-operator-token, Authorization');
    res.setHeader('Access-Control-Allow-Private-Network', 'true');
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });

  app.use(
    express.json({
      limit: '10mb',
      verify: (req: Request, _res, buf) => {
        req.rawBodyBuffer = Buffer.from(buf);
      },
    }),
  );

  // Operator authentication middleware
  const requireOperator = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const token =
        (req.headers['x-operator-token'] as string | undefined)?.trim() ??
        'demo-token-criciuma';

      const opRes = await db.query<AuthenticatedOperator>(
        `select id, name, email, role, unit_id, online_for_live_transfer
         from operators where api_token = $1 limit 1`,
        [token],
      );
      if (!opRes.rows[0]) {
        res.status(401).json({ error: 'Operador não autenticado. Selecione uma credencial válida.' });
        return;
      }
      req.operator = opRes.rows[0];
      next();
    } catch (err) {
      next(err);
    }
  };

  // --- HEALTH ---
  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      environment: appEnv,
      dbEngine: db.engine,
      voiceGatewayPort,
      externalEffectsTarget: appEnv === 'demo' ? 'simulator_only' : 'configured_adapters',
    });
  });

  // --- WHATSAPP CLOUD API WEBHOOKS ---
  app.get('/webhooks/whatsapp', (req, res) => {
    const mode = req.query['hub.mode'];
    const token = req.query['hub.verify_token'];
    const challenge = req.query['hub.challenge'];
    const expectedToken = process.env.WHATSAPP_WEBHOOK_VERIFY_TOKEN ?? 'example-verify-token';

    if (mode === 'subscribe' && token === expectedToken) {
      res.status(200).send(String(challenge ?? ''));
      return;
    }
    res.status(403).json({ error: 'Falha na verificação do token do webhook.' });
  });

  app.post('/webhooks/whatsapp', async (req, res) => {
    const appSecret = process.env.WHATSAPP_APP_SECRET;
    const enforceSignature = appEnv !== 'demo' || Boolean(req.headers['x-hub-signature-256']);

    if (enforceSignature && appSecret) {
      const valid = verifyWhatsAppHmacSignature(
        req.rawBodyBuffer ?? Buffer.from(JSON.stringify(req.body)),
        req.headers['x-hub-signature-256'] as string | undefined,
        appSecret,
      );
      if (!valid) {
        res.status(401).json({ error: 'Assinatura HMAC X-Hub-Signature-256 inválida.' });
        return;
      }
    }

    const dedupKey =
      (req.headers['x-webhook-event-id'] as string | undefined) ??
      `wh-${crypto.createHash('sha256').update(req.rawBodyBuffer ?? JSON.stringify(req.body)).digest('hex').slice(0, 24)}`;

    const ins = await db.query<{ id: string }>(
      `insert into webhook_events (event_dedup_key, provider, signature_valid, status, payload, received_at)
       values ($1, 'whatsapp_cloud_api', true, 'pending', $2::jsonb, now())
       on conflict (event_dedup_key) do nothing
       returning id::text`,
      [dedupKey, JSON.stringify(req.body)],
    );

    // Respond quickly (< 50ms) after durable persistence!
    res.status(200).json({ received: true, deduplicated: ins.rows.length === 0, dedupKey });

    // Background async processing
    if (ins.rows.length > 0) {
      setImmediate(async () => {
        try {
          const entry = req.body?.entry?.[0]?.changes?.[0]?.value;
          const phoneNumberId = entry?.metadata?.phone_number_id ?? 'bnum-criciuma';
          const msg = entry?.messages?.[0];
          if (msg?.text?.body) {
            await handleConversationTurn(db, {
              contactWaId: msg.from,
              contactBsuid: msg.user_id,
              contactName: entry?.contacts?.[0]?.profile?.name,
              businessNumberId: phoneNumberId,
              modality: 'text',
              text: msg.text.body,
              externalMessageId: msg.id,
            });
          }
          await db.query(
            `update webhook_events set status = 'processed', processed_at = now() where event_dedup_key = $1`,
            [dedupKey],
          );
        } catch (e) {
          await db.query(
            `update webhook_events set status = 'failed', error_message = $2 where event_dedup_key = $1`,
            [dedupKey, e instanceof Error ? e.message : 'erro_webhook'],
          );
        }
      });
    }
  });

  // --- OPERATORS & UNITS ---
  app.get('/api/operators', async (_req, res) => {
    const ops = await db.query(
      `select o.id, o.name, o.email, o.role, o.unit_id, o.api_token, o.online_for_live_transfer,
              u.name as unit_name, u.city, u.timezone
       from operators o
       left join units u on u.id = o.unit_id
       order by o.role, o.name`,
    );
    const units = await db.query(
      `select u.*, bn.id as business_number_id, bn.display_phone, bn.messaging_tier_daily
       from units u
       left join business_numbers bn on bn.unit_id = u.id
       order by u.city, u.neighborhood`,
    );
    res.json({ operators: ops.rows, units: units.rows });
  });

  // --- 1. CAIXA DE ENTRADA (INBOX) ---
  app.get('/api/conversations', requireOperator, async (req, res) => {
    const op = req.operator!;
    const requestedUnit = (req.query.unitId as string | undefined) || null;
    const statusFilter = (req.query.status as string | undefined) || null;

    // Enforce strict franchise RBAC!
    const effectiveUnit =
      op.role === 'supervisao_rede' || op.role === 'privacidade_dpo'
        ? requestedUnit
        : op.unit_id;

    const params: unknown[] = [];
    const where: string[] = [];

    if (effectiveUnit) {
      params.push(effectiveUnit);
      where.push(`c.unit_id = $${params.length}`);
    }
    if (statusFilter) {
      params.push(statusFilter);
      where.push(`c.status = $${params.length}`);
    }

    const sql = `
      select
        c.id, c.contact_id, c.unit_id, c.business_number_id, c.assigned_operator_id,
        c.handler_mode, c.status, c.interest_formation_id, c.secondary_formation_id,
        c.preferred_shift, c.preferred_city, c.open_question, c.last_commitment,
        c.handoff_summary, c.is_demo, c.updated_at,
        ct.display_name as contact_name, ct.phone_e164, ct.wa_id, ct.bsuid, ct.is_shared_number,
        u.name as unit_name, u.city as unit_city, u.timezone as unit_timezone,
        f.official_name as formation_name, f.line as formation_line, f.official_url as formation_url,
        op.name as assigned_operator_name,
        (select body from messages m where m.conversation_id = c.id order by m.created_at desc limit 1) as last_message_body,
        (select modality from messages m where m.conversation_id = c.id order by m.created_at desc limit 1) as last_message_modality
      from conversations c
      join contacts ct on ct.id = c.contact_id
      left join units u on u.id = c.unit_id
      left join formations f on f.id = c.interest_formation_id
      left join operators op on op.id = c.assigned_operator_id
      ${where.length > 0 ? `where ${where.join(' and ')}` : ''}
      order by c.updated_at desc
    `;

    const convs = await db.query<{
      id: string;
      contact_id: string;
      business_number_id: string;
      [k: string]: unknown;
    }>(sql, params);

    const enriched = await Promise.all(
      convs.rows.map(async (row) => {
        const perm = await getEffectiveCallPermission(db, row.business_number_id, row.contact_id);
        return { ...row, callPermission: perm };
      }),
    );

    res.json({ conversations: enriched, scopedUnitId: effectiveUnit });
  });

  app.get('/api/conversations/:id', requireOperator, async (req, res) => {
    const op = req.operator!;
    const convId = req.params.id!;

    const convRes = await db.query<{
      id: string;
      contact_id: string;
      unit_id: string | null;
      business_number_id: string;
      [k: string]: unknown;
    }>(
      `select c.*, ct.display_name as contact_name, ct.phone_e164, ct.wa_id, ct.bsuid, ct.is_shared_number,
              u.name as unit_name, u.timezone as unit_timezone, u.address as unit_address,
              f.official_name as formation_name, f.line as formation_line, f.official_url as formation_url,
              f2.official_name as secondary_formation_name,
              bn.display_phone as business_display_phone
       from conversations c
       join contacts ct on ct.id = c.contact_id
       left join units u on u.id = c.unit_id
       left join formations f on f.id = c.interest_formation_id
       left join formations f2 on f2.id = c.secondary_formation_id
       left join business_numbers bn on bn.id = c.business_number_id
       where c.id = $1`,
      [convId],
    );

    const conv = convRes.rows[0];
    if (!conv) {
      res.status(404).json({ error: 'Conversa não encontrada.' });
      return;
    }

    if (
      op.role !== 'supervisao_rede' &&
      op.role !== 'privacidade_dpo' &&
      conv.unit_id &&
      conv.unit_id !== op.unit_id
    ) {
      res.status(403).json({
        error: 'Acesso restrito: um gestor ou consultor local só enxerga atendimentos autorizados para sua própria unidade.',
      });
      return;
    }

    const [messages, calls, callbacks, prefs, leads, callPermission] = await Promise.all([
      db.query('select * from messages where conversation_id = $1 order by created_at asc', [convId]),
      db.query(
        'select * from calls where conversation_id = $1 or (contact_id = $2 and business_number_id = $3) order by created_at desc',
        [convId, conv.contact_id, conv.business_number_id],
      ),
      db.query(
        'select * from callbacks where conversation_id = $1 or (contact_id = $2 and business_number_id = $3) order by created_at desc',
        [convId, conv.contact_id, conv.business_number_id],
      ),
      db.query(
        'select * from contact_preferences where contact_id = $1 and (business_number_id = $2 or scope = \'stop_all\')',
        [conv.contact_id, conv.business_number_id],
      ),
      db.query('select * from enrollment_leads where conversation_id = $1 order by created_at desc', [convId]),
      getEffectiveCallPermission(db, conv.business_number_id, conv.contact_id),
    ]);

    res.json({
      conversation: conv,
      messages: messages.rows,
      calls: calls.rows,
      callbacks: callbacks.rows,
      preferences: prefs.rows,
      leads: leads.rows,
      callPermission,
    });
  });

  app.post('/api/conversations/:id/takeover', requireOperator, async (req, res) => {
    const op = req.operator!;
    const convId = req.params.id!;
    const convRes = await db.query<{ unit_id: string | null }>('select unit_id from conversations where id = $1', [convId]);
    if (!convRes.rows[0]) {
      res.status(404).json({ error: 'Conversa não encontrada.' });
      return;
    }
    if (op.role !== 'supervisao_rede' && convRes.rows[0].unit_id && convRes.rows[0].unit_id !== op.unit_id) {
      res.status(403).json({ error: 'Sem permissão para assumir atendimento de outra unidade.' });
      return;
    }

    await db.query(
      `update conversations
       set handler_mode = 'human',
           assigned_operator_id = $2,
           status = 'pending_human',
           updated_at = now()
       where id = $1`,
      [convId, op.id],
    );
    await db.query(
      `insert into messages (id, conversation_id, direction, modality, sender_role, body)
       values ($1, $2, 'system', 'text', 'system', $3)`,
      [`msg-sys-${crypto.randomUUID().slice(0, 8)}`, convId, `Atendimento assumido por ${op.name}. Turnos automáticos da IA pausados.`],
    );
    res.json({ ok: true, handlerMode: 'human', operatorName: op.name });
  });

  app.post('/api/conversations/:id/release', requireOperator, async (req, res) => {
    const op = req.operator!;
    const convId = req.params.id!;
    await db.query(
      `update conversations
       set handler_mode = 'bot',
           status = 'open',
           updated_at = now()
       where id = $1`,
      [convId],
    );
    await db.query(
      `insert into messages (id, conversation_id, direction, modality, sender_role, body)
       values ($1, $2, 'system', 'text', 'system', $3)`,
      [`msg-sys-${crypto.randomUUID().slice(0, 8)}`, convId, `${op.name} liberou o atendimento para retomada da Bella.`],
    );
    res.json({ ok: true, handlerMode: 'bot' });
  });

  app.post('/api/conversations/:id/operator-reply', requireOperator, async (req, res) => {
    const op = req.operator!;
    const convId = req.params.id!;
    const bodyText = String(req.body?.text ?? '').trim();
    if (!bodyText) {
      res.status(400).json({ error: 'Mensagem vazia.' });
      return;
    }

    const convRes = await db.query<{ unit_id: string | null }>('select unit_id from conversations where id = $1', [convId]);
    if (!convRes.rows[0]) {
      res.status(404).json({ error: 'Conversa não encontrada.' });
      return;
    }
    if (op.role !== 'supervisao_rede' && convRes.rows[0].unit_id && convRes.rows[0].unit_id !== op.unit_id) {
      res.status(403).json({ error: 'Escopo de unidade inválido.' });
      return;
    }

    await db.query(
      `insert into messages (id, conversation_id, direction, modality, sender_role, body, delivery_status)
       values ($1, $2, 'outbound', 'text', 'operator', $3, 'delivered')`,
      [`msg-op-${crypto.randomUUID().slice(0, 8)}`, convId, `[${op.name}] ${bodyText}`],
    );
    await db.query(
      `update conversations set handler_mode = 'human', assigned_operator_id = $2, open_question = null, updated_at = now() where id = $1`,
      [convId, op.id],
    );
    res.json({ ok: true });
  });

  app.post('/api/conversations/:id/dial-now', requireOperator, async (req, res) => {
    const op = req.operator!;
    const convId = req.params.id!;
    const convRes = await db.query<{
      id: string;
      contact_id: string;
      unit_id: string | null;
      business_number_id: string;
      interest_formation_id: string | null;
    }>('select id, contact_id, unit_id, business_number_id, interest_formation_id from conversations where id = $1', [
      convId,
    ]);

    const conv = convRes.rows[0];
    if (!conv || !conv.unit_id) {
      res.status(400).json({ error: 'Unidade ainda não identificada para originar chamada.' });
      return;
    }
    if (op.role !== 'supervisao_rede' && conv.unit_id !== op.unit_id) {
      res.status(403).json({ error: 'Operador não autorizado a discar pelo número de outra franquia.' });
      return;
    }

    // Manual and automatic actions share the exact same authorization & dialing rules!
    const perm = await getEffectiveCallPermission(db, conv.business_number_id, conv.contact_id);
    if (!perm.canStartCall) {
      res.status(409).json({
        error: perm.reason,
        permission: perm,
      });
      return;
    }

    const cbId = `cb-manual-${crypto.randomUUID().slice(0, 8)}`;
    await db.query(
      `insert into callbacks (
        id, conversation_id, contact_id, unit_id, business_number_id, formation_id,
        origin, purpose, local_timezone, scheduled_local_label, scheduled_for_utc,
        queue_state, idempotency_key
      ) values ($1, $2, $3, $4, $5, $6, 'botao_manual_painel', 'Ligação manual autorizada pelo consultor', $7, 'Discagem imediata', now(), 'scheduled', $8)`,
      [
        cbId,
        conv.id,
        conv.contact_id,
        conv.unit_id,
        conv.business_number_id,
        conv.interest_formation_id,
        perm.timezone,
        `manual-dial-${conv.id}-${Math.floor(Date.now() / 10_000)}`,
      ],
    );

    const dialResult = await processNextDueCallback(db, { workerId: `manual-${op.id}` });
    res.json({ ok: true, callbackId: cbId, dialResult });
  });

  // --- 2. AGENDA, RETORNOS E LOTES ---
  app.get('/api/callbacks', requireOperator, async (req, res) => {
    const op = req.operator!;
    const effectiveUnit =
      op.role === 'supervisao_rede' || op.role === 'privacidade_dpo'
        ? ((req.query.unitId as string | undefined) || null)
        : op.unit_id;

    const params: unknown[] = [];
    let whereSql = '';
    if (effectiveUnit) {
      params.push(effectiveUnit);
      whereSql = 'where cb.unit_id = $1';
    }

    const rowsRes = await db.query<{
      id: string;
      business_number_id: string;
      contact_id: string;
      queue_state: string;
      [k: string]: unknown;
    }>(
      `select cb.*, ct.display_name as contact_name, ct.phone_e164, ct.is_shared_number,
              u.name as unit_name, bn.display_phone as origin_phone,
              f.official_name as formation_name
       from callbacks cb
       join contacts ct on ct.id = cb.contact_id
       join units u on u.id = cb.unit_id
       join business_numbers bn on bn.id = cb.business_number_id
       left join formations f on f.id = cb.formation_id
       ${whereSql}
       order by cb.created_at desc`,
      params,
    );

    const callbacks = await Promise.all(
      rowsRes.rows.map(async (cb) => {
        const perm = await getEffectiveCallPermission(db, cb.business_number_id, cb.contact_id);
        return { ...cb, permissionEvaluation: perm };
      }),
    );

    const batchesRes = await db.query(
      `select b.*, u.name as unit_name, f.official_name as formation_name
       from callback_batches b
       join units u on u.id = b.unit_id
       left join formations f on f.id = b.formation_id
       ${effectiveUnit ? 'where b.unit_id = $1' : ''}
       order by b.created_at desc`,
      params,
    );

    res.json({ callbacks, batches: batchesRes.rows });
  });

  app.post('/api/callbacks/request-permission', requireOperator, async (req, res) => {
    const { businessNumberId, contactId, conversationId, purpose } = req.body ?? {};
    const out = await requestWhatsAppCallPermission(db, {
      businessNumberId: String(businessNumberId),
      contactId: String(contactId),
      conversationId: conversationId ? String(conversationId) : null,
      purpose: String(purpose ?? 'retorno_solicitado_unidade'),
    });
    res.status(out.ok ? 200 : 409).json(out);
  });

  app.post('/api/callbacks/worker-tick', requireOperator, async (req, res) => {
    const out = await processNextDueCallback(db, {
      workerId: `panel-trigger-${req.operator!.id}`,
      now: req.body?.simulateNowIso ? new Date(String(req.body.simulateNowIso)) : new Date(),
    });
    res.json(out);
  });

  app.post('/api/batches/preview', requireOperator, async (req, res) => {
    const op = req.operator!;
    const unitId = op.role === 'supervisao_rede' ? String(req.body.unitId ?? 'unit-criciuma-centro') : op.unit_id!;
    const bnRes = await db.query<{ id: string }>('select id from business_numbers where unit_id = $1 limit 1', [unitId]);
    const businessNumberId = bnRes.rows[0]?.id ?? 'bnum-criciuma';

    let contactIds: string[] = Array.isArray(req.body?.contactIds) ? req.body.contactIds.map(String) : [];
    if (contactIds.length === 0) {
      const unitContacts = await db.query<{ contact_id: string }>(
        'select contact_id from contact_unit_links where unit_id = $1',
        [unitId],
      );
      contactIds = unitContacts.rows.map((r) => r.contact_id);
    }

    const preview = await previewBatchCallbacks(db, {
      unitId,
      businessNumberId,
      formationId: req.body?.formationId ? String(req.body.formationId) : null,
      contactIds,
    });
    res.json({ unitId, businessNumberId, preview });
  });

  app.post('/api/batches', requireOperator, async (req, res) => {
    const op = req.operator!;
    const unitId = op.role === 'supervisao_rede' ? String(req.body.unitId ?? 'unit-criciuma-centro') : op.unit_id!;
    const bnRes = await db.query<{ id: string }>('select id from business_numbers where unit_id = $1 limit 1', [unitId]);
    const businessNumberId = bnRes.rows[0]!.id;

    const unitContacts = await db.query<{ contact_id: string }>(
      'select contact_id from contact_unit_links where unit_id = $1',
      [unitId],
    );
    const contactIds: string[] = Array.isArray(req.body?.contactIds)
      ? req.body.contactIds.map(String)
      : unitContacts.rows.map((r) => r.contact_id);

    const preview = await previewBatchCallbacks(db, {
      unitId,
      businessNumberId,
      formationId: req.body?.formationId ? String(req.body.formationId) : null,
      contactIds,
    });

    const batchId = `batch-${crypto.randomUUID().slice(0, 8)}`;
    const title = String(req.body?.title ?? 'Lote de retornos solicitados sobre abertura de turma');
    const authorizedReason = String(req.body?.authorizedReason ?? 'Retorno solicitado em pré-matrícula da unidade');
    const formationId = req.body?.formationId ? String(req.body.formationId) : 'profissionalizante:confeitaria';

    await db.query(
      `insert into callback_batches (
        id, unit_id, business_number_id, formation_id, title, authorized_reason,
        status, max_concurrency, budget_limit_brl, max_attempts, stats_preview, created_by_operator_id
      ) values ($1, $2, $3, $4, $5, $6, 'scheduled', $7, $8, 1, $9::jsonb, $10)`,
      [
        batchId,
        unitId,
        businessNumberId,
        formationId,
        title,
        authorizedReason,
        Number(req.body?.maxConcurrency ?? 2),
        Number(req.body?.budgetLimitBrl ?? 50),
        JSON.stringify(preview),
        op.id,
      ],
    );

    let enqueued = 0;
    for (const item of preview.items) {
      if (item.classification === 'eligible' || item.classification === 'awaiting_permission' || item.classification === 'outside_hours') {
        await solicitarPermissaoEProgramarRetorno(db, {
          contactId: item.contactId,
          unitId,
          businessNumberId,
          formationId,
          origin: `lote:${batchId}`,
          purpose: `${title} (${authorizedReason})`,
          scheduleExpression: 'às 16h15',
          idempotencyKey: `batch-${batchId}-${item.contactId}`,
        });
        await db.query('update callbacks set batch_id = $2 where idempotency_key = $1', [
          `batch-${batchId}-${item.contactId}`,
          batchId,
        ]);
        enqueued += 1;
      }
    }

    res.json({ ok: true, batchId, enqueued, preview });
  });

  app.post('/api/batches/:id/status', requireOperator, async (req, res) => {
    const batchId = req.params.id!;
    const nextStatus = String(req.body?.status ?? 'paused');
    if (!['scheduled', 'paused', 'cancelled'].includes(nextStatus)) {
      res.status(400).json({ error: 'Status de lote inválido.' });
      return;
    }
    await db.query('update callback_batches set status = $2, updated_at = now() where id = $1', [batchId, nextStatus]);
    if (nextStatus === 'cancelled') {
      await db.query(
        `update callbacks
         set queue_state = 'blocked', block_or_defer_reason = 'Lote cancelado pelo operador.', updated_at = now()
         where batch_id = $1 and queue_state in ('scheduled', 'awaiting_permission', 'deferred')`,
        [batchId],
      );
    }
    res.json({ ok: true, status: nextStatus });
  });

  // --- 3. CATÁLOGO, FONTES E OFERTAS LOCAIS ---
  app.get('/api/catalog/overview', requireOperator, async (req, res) => {
    const lineFilter = (req.query.line as string | undefined) || null;
    const unitFilter = (req.query.unitId as string | undefined) || null;
    const q = ((req.query.q as string | undefined) || '').trim();

    let formations;
    if (q) {
      const searchOut = await buscarFormacoes(db, {
        intentText: q,
        line: (lineFilter as 'profissionalizante' | undefined) || undefined,
        limit: 10,
      });
      formations = searchOut.candidates.map((c) => ({
        ...c.formation,
        matchScore: c.score,
        matchReason: c.matchReason,
        matchedTerms: c.matchedTerms,
      }));
    } else {
      const fRes = await db.query(
        `select * from formations ${lineFilter ? 'where line = $1' : ''} order by line, area, official_name`,
        lineFilter ? [lineFilter] : [],
      );
      formations = fRes.rows;
    }

    const [sources, offers, programs, partners, revisions] = await Promise.all([
      db.query('select * from catalog_sources order by id'),
      db.query(
        `select lo.*, u.name as unit_name, u.city as unit_city, f.official_name as formation_name, f.line as formation_line
         from local_offers lo
         join units u on u.id = lo.unit_id
         join formations f on f.id = lo.formation_id
         ${unitFilter ? 'where lo.unit_id = $1' : ''}
         order by lo.updated_at desc`,
        unitFilter ? [unitFilter] : [],
      ),
      db.query('select * from programs_and_channels order by entry_kind, name'),
      db.query('select * from partners order by name'),
      db.query('select * from catalog_revisions order by created_at desc limit 30'),
    ]);

    res.json({
      institutional: INSTITUTIONAL_KNOWLEDGE,
      sources: sources.rows,
      formations,
      offers: offers.rows,
      programs: programs.rows,
      partners: partners.rows,
      revisions: revisions.rows,
    });
  });

  app.post('/api/catalog/offers', requireOperator, async (req, res) => {
    try {
      const parsed = UpdateLocalOfferSchema.parse(req.body);
      const out = await upsertLocalOfferWithRbac(db, req.operator!, parsed);
      res.json({ ok: true, ...out });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Erro ao atualizar oferta.';
      res.status(msg.includes('Acesso negado') ? 403 : 400).json({ error: msg });
    }
  });

  app.post('/api/catalog/sync', requireOperator, async (_req, res) => {
    const report = await importOfficialCatalogs(db);
    res.json({ ok: true, report });
  });

  // --- 4. INTEGRAÇÕES, GOVERNANÇA LGPD, VOZ E SIMULADOR ---
  app.get('/api/diagnostics', requireOperator, async (_req, res) => {
    const [numbers, settings, evals] = await Promise.all([
      db.query(
        `select bn.*, u.name as unit_name, u.city, u.timezone
         from business_numbers bn
         left join units u on u.id = bn.unit_id
         order by bn.id`,
      ),
      db.query('select key, value, updated_at from system_settings'),
      db.query('select * from voice_blind_evaluations order by created_at desc'),
    ]);

    const settingsMap: Record<string, unknown> = {};
    for (const s of settings.rows as Array<{ key: string; value: unknown }>) {
      settingsMap[s.key] = s.value;
    }

    // Calculate blind listener medians per voice
    const byVoice: Record<string, { comp: number[]; nat: number[]; count: number }> = {};
    for (const ev of evals.rows as Array<{
      voice_id: string;
      comprehension_score: number;
      naturalness_score: number;
    }>) {
      const bucket = (byVoice[ev.voice_id] ??= { comp: [], nat: [], count: 0 });
      bucket.comp.push(Number(ev.comprehension_score));
      bucket.nat.push(Number(ev.naturalness_score));
      bucket.count += 1;
    }

    const blindSummary = Object.entries(byVoice).map(([voiceId, b]) => {
      const cSorted = [...b.comp].sort((x, y) => x - y);
      const nSorted = [...b.nat].sort((x, y) => x - y);
      return {
        voiceId,
        evaluationsCount: b.count,
        comprehensionMedian: computePercentile(cSorted, 50),
        naturalnessMedian: computePercentile(nSorted, 50),
        meetsPilotTarget4Plus:
          (computePercentile(cSorted, 50) ?? 0) >= 4 && (computePercentile(nSorted, 50) ?? 0) >= 4,
      };
    });

    const geminiLive = getGeminiLiveAdapterStatus();

    res.json({
      environment: appEnv,
      externalEffectsRouting: appEnv === 'demo' ? 'simulator_isolated' : 'live_configured',
      databaseEngine: db.engine,
      voiceGatewayWsUrl: `ws://127.0.0.1:${voiceGatewayPort}/ws/voice`,
      geminiLive: {
        ...geminiLive,
        apiKeyDisplay: geminiLive.apiKeyPresent ? '<REDACTED> (presente no servidor)' : 'ausente (usando simulador local)',
      },
      whatsappCloudConfig: {
        graphVersion: process.env.WHATSAPP_GRAPH_VERSION ?? 'v22.0',
        accessTokenDisplay: process.env.WHATSAPP_ACCESS_TOKEN ? '<REDACTED>' : 'não configurado (modo demonstração)',
        wabaId: process.env.WHATSAPP_WABA_ID || 'waba_demo_local',
        productionMessagingRequirement: 'Capacidade liberada de pelo menos 2.000 destinatários únicos em 24h na conta Meta para Calling em produção',
      },
      businessNumbers: numbers.rows,
      settings: settingsMap,
      blindVoiceSummary: blindSummary,
      blindEvaluations: evals.rows,
    });
  });

  app.post('/api/settings', requireOperator, async (req, res) => {
    const op = req.operator!;
    const { key, value } = req.body ?? {};
    if (!['assistant_brand_name_enabled', 'call_recording_enabled', 'full_transcript_retention_enabled'].includes(String(key))) {
      res.status(400).json({ error: 'Chave de configuração não permitida.' });
      return;
    }

    await db.query(
      `insert into system_settings (key, value, updated_at) values ($1, $2::jsonb, now())
       on conflict (key) do update set value = excluded.value, updated_at = now()`,
      [String(key), JSON.stringify(value)],
    );
    await db.query(
      `insert into audit_logs (actor_type, actor_id, unit_id, action, entity_type, entity_id, details)
       values ('operator', $1, $2, 'update_governance_setting', 'system_settings', $3, $4::jsonb)`,
      [op.id, op.unit_id, String(key), JSON.stringify(value)],
    );
    res.json({ ok: true });
  });

  app.post('/api/voice/evaluations', requireOperator, async (req, res) => {
    const { listenerCode, presentationOrder, voiceId, taskScenario, comprehensionScore, naturalnessScore, neededRepeatWhere } =
      req.body ?? {};
    await db.query(
      `insert into voice_blind_evaluations (
        listener_code, presentation_order, voice_id, task_scenario,
        comprehension_score, naturalness_score, needed_repeat_where, is_demo
      ) values ($1, $2, $3, $4, $5, $6, $7, false)`,
      [
        String(listenerCode ?? 'ouvinte-equipe'),
        String(presentationOrder ?? 'A->B'),
        String(voiceId ?? 'voz_a_aoede_ptbr'),
        String(taskScenario ?? 'Teste cego alto-falante'),
        Number(comprehensionScore ?? 5),
        Number(naturalnessScore ?? 5),
        String(neededRepeatWhere ?? 'Nenhuma'),
      ],
    );
    res.json({ ok: true });
  });

  // --- TRANSCRIÇÃO DE ÁUDIO REAL DO MICROFONE (PT-BR) ---
  app.post('/api/voice/stt', async (req, res) => {
    try {
      const audioBase64 = String(req.body?.audioBase64 ?? '').trim();
      const mimeType = String(req.body?.mimeType ?? 'audio/webm').trim();
      const out = await transcribeBellaUserAudio({ audioBase64, mimeType });
      res.json(out);
    } catch (err) {
      res.status(500).json({
        transcript: '',
        error: err instanceof Error ? err.message : 'Falha na transcrição de voz.',
      });
    }
  });

  // --- SÍNTESE NEURAL LOCAL DA BELLA (KOKORO-82M PT-BR + SOTAQUES REGIONAIS · ZERO API KEY) ---
  app.post('/api/voice/tts', async (req, res) => {
    try {
      const text = String(req.body?.text ?? '').trim();
      if (!text) {
        res.status(400).json({ error: 'Texto vazio para síntese de voz.' });
        return;
      }
      const wavBuffer = await synthesizeBellaNeuralWav(text, {
        accentId: req.body?.accentId,
        intonationId: req.body?.intonationId,
        intensity: req.body?.intensity,
        warmth: req.body?.warmth,
        expressiveness: req.body?.expressiveness,
        speed: req.body?.speed,
      });
      res.setHeader('Content-Type', 'audio/wav');
      res.setHeader('Cache-Control', 'public, max-age=3600');
      res.status(200).send(wavBuffer);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Falha na síntese neural local da Bella.',
      });
    }
  });

  // --- SIMULADOR INTERATIVO WHATSAPP (TEXTO, ÁUDIO ASSÍNCRONO, PERMISSÃO E BARGE-IN) ---
  app.post('/api/simulator/turn', async (req, res) => {
    const {
      contactWaId = '5548999770011',
      contactBsuid,
      contactName = '[DEMO] Aluna Simulador',
      businessNumberId = 'bnum-criciuma',
      modality = 'text',
      text = '',
      voiceServiceDegraded = false,
    } = req.body ?? {};

    const out = await handleConversationTurn(db, {
      contactWaId: String(contactWaId),
      contactBsuid: contactBsuid ? String(contactBsuid) : undefined,
      contactName: String(contactName),
      businessNumberId: String(businessNumberId),
      modality: modality === 'audio_note' || modality === 'voice_call_turn' ? modality : 'text',
      text: String(text),
      voiceServiceDegraded: Boolean(voiceServiceDegraded),
      interactiveHumanMode: true,
    });

    res.json(out);
  });

  app.post('/api/simulator/reset', async (req, res) => {
    const { contactWaId = '5548999770011', businessNumberId = 'bnum-criciuma' } = req.body ?? {};
    const cRes = await db.query<{ id: string }>('select id from contacts where wa_id = $1', [String(contactWaId)]);
    if (cRes.rows[0]) {
      await db.query(
        `update conversations set status = 'closed', handler_mode = 'bot', updated_at = now()
         where contact_id = $1 and (business_number_id = $2 or $2 = '')`,
        [cRes.rows[0].id, String(businessNumberId)],
      );
      await db.query(
        `update contact_preferences set active = false where contact_id = $1`,
        [cRes.rows[0].id],
      );
    }
    res.json({ ok: true });
  });

  app.post('/api/simulator/permission-decision', async (req, res) => {
    const { contactWaId, contactId: rawContactId, businessNumberId = 'bnum-criciuma', decision = 'temporary' } = req.body ?? {};
    let contactId = rawContactId ? String(rawContactId) : '';
    if (!contactId && contactWaId) {
      const c = await db.query<{ id: string }>('select id from contacts where wa_id = $1', [String(contactWaId)]);
      contactId = c.rows[0]?.id ?? '';
    }
    if (!contactId) {
      res.status(404).json({ error: 'Contato não encontrado para registrar decisão de permissão.' });
      return;
    }

    const out = await respondToCallPermissionDecision(db, {
      businessNumberId: String(businessNumberId),
      contactId,
      decision: decision as 'temporary' | 'permanent' | 'rejected' | 'revoked',
    });
    res.json({ ok: true, contactId, ...out });
  });

  app.post('/api/simulator/barge-in', async (req, res) => {
    const {
      callId = 'call-demo-baseline-1',
      conversationId = null,
      speechDurationMs = 480,
      rmsEnergy = 0.09,
      transcriptSnippet = 'na verdade, queria saber se tem à noite',
      fullAssistantUtterance = 'A turma de Confeitaria na unidade Criciúma Centro funciona às terças e quintas à tarde, com aulas práticas em laboratório.',
      elapsedPlaybackRatio = 0.35,
    } = req.body ?? {};

    const out = await evaluateAndApplyBargeIn(db, {
      callId: String(callId),
      conversationId: conversationId ? String(conversationId) : null,
      speechDurationMs: Number(speechDurationMs),
      rmsEnergy: Number(rmsEnergy),
      transcriptSnippet: String(transcriptSnippet),
      fullAssistantUtterance: String(fullAssistantUtterance),
      elapsedPlaybackRatio: Number(elapsedPlaybackRatio),
    });
    res.json(out);
  });

  app.post('/api/simulator/opt-out', async (req, res) => {
    const { contactId, businessNumberId = 'bnum-criciuma', unitId = 'unit-criciuma-centro', scope = 'no_calls' } = req.body ?? {};
    const out = await atualizarPreferenciaContato(db, {
      contactId: String(contactId),
      businessNumberId: String(businessNumberId),
      unitId: String(unitId),
      scope: scope as 'no_calls' | 'no_promotional' | 'stop_all',
      source: 'simulador_painel',
    });
    res.json({ ok: true, ...out });
  });

  // --- 5. INDICADORES E MÉTRICAS SLA ---
  app.get('/api/metrics', requireOperator, async (req, res) => {
    const op = req.operator!;
    const effectiveUnit =
      op.role === 'supervisao_rede' || op.role === 'privacidade_dpo'
        ? ((req.query.unitId as string | undefined) || null)
        : op.unit_id;

    const unitParams = effectiveUnit ? [effectiveUnit] : [];
    const convWhere = effectiveUnit ? 'where unit_id = $1' : '';

    const [
      contactsCnt,
      convsByStatus,
      callbacksByState,
      callsByState,
      optOutsCnt,
      leadsCnt,
      turnMetrics,
      textLatencies,
    ] = await Promise.all([
      db.query<{ total: string }>(
        effectiveUnit
          ? 'select count(distinct contact_id)::text as total from contact_unit_links where unit_id = $1'
          : 'select count(*)::text as total from contacts',
        unitParams,
      ),
      db.query<{ status: string; handler_mode: string; count: string }>(
        `select status, handler_mode, count(*)::text as count from conversations ${convWhere} group by status, handler_mode`,
        unitParams,
      ),
      db.query<{ queue_state: string; count: string }>(
        `select queue_state, count(*)::text as count from callbacks ${convWhere} group by queue_state`,
        unitParams,
      ),
      db.query<{ call_state: string; count: string; total_seconds: string; total_cost: string }>(
        `select call_state, count(*)::text as count, coalesce(sum(duration_seconds),0)::text as total_seconds, coalesce(sum(cost_estimate_brl),0)::text as total_cost
         from calls ${convWhere} group by call_state`,
        unitParams,
      ),
      db.query<{ count: string }>(
        effectiveUnit
          ? 'select count(*)::text as count from contact_preferences where active = true and unit_id = $1'
          : 'select count(*)::text as count from contact_preferences where active = true',
        unitParams,
      ),
      db.query<{ count: string }>(
        `select count(*)::text as count from enrollment_leads ${convWhere}`,
        unitParams,
      ),
      db.query<{
        network_ms: number;
        vad_eos_ms: number;
        db_tool_ms: number;
        model_first_sample_ms: number;
        playback_queue_ms: number;
        total_turn_ms: number;
        barge_in_triggered: boolean;
        barge_in_stop_ms: number | null;
        false_barge_in: boolean;
        first_syllable_clipped: boolean;
        measurement_source: string;
      }>('select * from voice_turn_metrics order by id asc'),
      db.query<{ latency_ms: number }>(
        `select latency_ms from messages where sender_role = 'assistant' and modality = 'text' and latency_ms is not null`,
      ),
    ]);

    const turnTotals = turnMetrics.rows
      .filter((r) => !r.barge_in_triggered)
      .map((r) => Number(r.total_turn_ms))
      .sort((a, b) => a - b);

    const bargeStops = turnMetrics.rows
      .filter((r) => r.barge_in_triggered && r.barge_in_stop_ms !== null)
      .map((r) => Number(r.barge_in_stop_ms))
      .sort((a, b) => a - b);

    const txtSorted = textLatencies.rows.map((r) => Number(r.latency_ms)).sort((a, b) => a - b);

    const avgStage = (key: 'network_ms' | 'vad_eos_ms' | 'db_tool_ms' | 'model_first_sample_ms' | 'playback_queue_ms') => {
      const nonBarge = turnMetrics.rows.filter((r) => !r.barge_in_triggered);
      if (nonBarge.length === 0) return 0;
      return Math.round(nonBarge.reduce((acc, r) => acc + Number(r[key]), 0) / nonBarge.length);
    };

    let totalConnectedCalls = 0;
    let totalConnectedSeconds = 0;
    let totalCostBrl = 0;
    let noAnswerOrRejected = 0;
    let totalCallsRequested = 0;

    for (const c of callsByState.rows) {
      const n = Number(c.count);
      totalCallsRequested += n;
      if (c.call_state === 'connected' || c.call_state === 'ended') {
        totalConnectedCalls += n;
        totalConnectedSeconds += Number(c.total_seconds);
        totalCostBrl += Number(c.total_cost);
      }
      if (c.call_state === 'no_answer' || c.call_state === 'rejected') {
        noAnswerOrRejected += n;
      }
    }

    const connectedMinutes = totalConnectedSeconds / 60;
    const costPerConnectedMinuteBrl =
      connectedMinutes > 0 ? Number((totalCostBrl / connectedMinutes).toFixed(2)) : 0.21;

    res.json({
      scopedUnitId: effectiveUnit,
      denominatorsNote: effectiveUnit
        ? `Filtrado para a unidade ${effectiveUnit}. Denominadores de chamadas referem-se ao total de chamadas originadas/recebidas nessa unidade.`
        : 'Visão consolidada de todas as unidades cadastradas.',
      uniqueContacts: Number(contactsCnt.rows[0]?.total ?? 0),
      optOutsActive: Number(optOutsCnt.rows[0]?.count ?? 0),
      enrollmentLeads: Number(leadsCnt.rows[0]?.count ?? 0),
      conversationsBreakdown: convsByStatus.rows,
      callbacksBreakdown: callbacksByState.rows,
      callsSummary: {
        requested: totalCallsRequested,
        connectedOrCompleted: totalConnectedCalls,
        noAnswerOrRejected,
        abandonmentRatePct:
          totalCallsRequested > 0 ? Number(((noAnswerOrRejected / totalCallsRequested) * 100).toFixed(1)) : 0,
        connectedMinutes: Number(connectedMinutes.toFixed(2)),
        costPerConnectedMinuteBrl,
      },
      voiceLatencySla: {
        measurementBasis: 'synthetic_synchronized + server_estimate (separado de aparelhos físicos homologados)',
        sampleSizeTurns: turnTotals.length,
        turnP50Ms: computePercentile(turnTotals, 50),
        turnP95Ms: computePercentile(turnTotals, 95),
        pilotTargetTurnP50Ms: 700,
        pilotTargetTurnP95Ms: 1500,
        bargeInSampleSize: bargeStops.length,
        bargeInP95Ms: computePercentile(bargeStops, 95),
        pilotTargetBargeInP95Ms: 250,
        textWebhookSampleSize: txtSorted.length,
        textTurnP95Ms: computePercentile(txtSorted, 95),
        pilotTargetTextP95Ms: 2000,
        firstSyllableClippedCount: turnMetrics.rows.filter((r) => r.first_syllable_clipped).length,
        falseBargeInCount: turnMetrics.rows.filter((r) => r.false_barge_in).length,
        stageAverageMs: {
          network: avgStage('network_ms'),
          vadEndOfSpeech: avgStage('vad_eos_ms'),
          catalogAndDb: avgStage('db_tool_ms'),
          modelFirstSample: avgStage('model_first_sample_ms'),
          playbackQueue: avgStage('playback_queue_ms'),
        },
      },
    });
  });

  // Serve built Vite client when dist/client exists
  const clientDist = path.resolve(process.cwd(), 'dist/client');
  if (fs.existsSync(clientDist)) {
    app.use(express.static(clientDist));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api') || req.path.startsWith('/webhooks')) {
        next();
        return;
      }
      res.sendFile(path.join(clientDist, 'index.html'));
    });
  }

  return app;
}
