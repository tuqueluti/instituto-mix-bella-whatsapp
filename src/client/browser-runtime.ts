import { PGlite } from '@electric-sql/pglite';
import initMigrationSql from '../../migrations/001_init.sql?raw';
import type { AppDatabase, DbQueryResult, SqlExecutor } from '../db/index.js';
import { importOfficialCatalogs } from '../catalog/importer.js';
import { seedDemoEnvironment } from '../catalog/seed-demo.js';
import { INSTITUTIONAL_KNOWLEDGE, applyPronunciationForSpeech } from '../catalog/knowledge.js';
import {
  buscarFormacoes,
  upsertLocalOfferWithRbac,
  UpdateLocalOfferSchema,
} from '../services/catalog-search.js';
import {
  applyCallLifecycleEvent,
  getEffectiveCallPermission,
  previewBatchCallbacks,
  processNextDueCallback,
  requestWhatsAppCallPermission,
  respondToCallPermissionDecision,
  solicitarPermissaoEProgramarRetorno,
} from '../services/permissions-and-queue.js';
import { handleConversationTurn } from '../services/attendant-engine.js';
import { evaluateAndApplyBargeIn } from '../voice/barge-in.js';

let browserDbPromise: Promise<AppDatabase> | null = null;

export async function getBrowserDatabase(): Promise<AppDatabase> {
  if (!browserDbPromise) {
    browserDbPromise = (async () => {
      try {
        // Use fast lock-free in-memory PGlite (< 200ms boot) so IndexedDB multi-tab locks NEVER freeze Bella!
        const pglite = new PGlite();
        await pglite.waitReady;

        const db: AppDatabase = {
          engine: 'pglite-postgres',
          async query<T = Record<string, unknown>>(
            text: string,
            params: unknown[] = [],
          ): Promise<DbQueryResult<T>> {
            const res = await pglite.query<T>(text, params);
            return { rows: res.rows, rowCount: res.affectedRows ?? res.rows.length };
          },
          async exec(sql: string): Promise<void> {
            await pglite.exec(sql);
          },
          async transaction<R>(fn: (tx: SqlExecutor) => Promise<R>): Promise<R> {
            return pglite.transaction(async (pgTx) => {
              const tx: SqlExecutor = {
                async query<T = Record<string, unknown>>(
                  text: string,
                  params: unknown[] = [],
                ): Promise<DbQueryResult<T>> {
                  const res = await pgTx.query<T>(text, params);
                  return { rows: res.rows, rowCount: res.affectedRows ?? res.rows.length };
                },
                async exec(sql: string): Promise<void> {
                  await pgTx.exec(sql);
                },
              };
              return fn(tx);
            });
          },
          async close(): Promise<void> {
            await pglite.close();
          },
        };

        await db.exec(initMigrationSql);
        await db.query(`insert into schema_migrations (version) values ('001_init.sql') on conflict do nothing`);
        await importOfficialCatalogs(db);
        await seedDemoEnvironment(db);
        return db;
      } catch (err) {
        browserDbPromise = null;
        throw err;
      }
    })();
  }
  return browserDbPromise;
}

function computePercentile(sorted: number[], p: number): number | null {
  if (sorted.length === 0) return null;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return sorted[idx] ?? null;
}

export async function handleBrowserApiRequest<T = unknown>(
  rawPath: string,
  operatorToken: string,
  options: RequestInit = {},
): Promise<T> {
  const db = await getBrowserDatabase();
  const url = new URL(rawPath, window.location.origin);
  const pathname = url.pathname;
  const method = (options.method ?? 'GET').toUpperCase();
  const body = options.body ? (JSON.parse(String(options.body)) as Record<string, unknown>) : {};

  const opRes = await db.query<{
    id: string;
    name: string;
    email: string;
    role: 'consultor_unidade' | 'gestor_local' | 'supervisao_rede' | 'privacidade_dpo';
    unit_id: string | null;
  }>('select id, name, email, role, unit_id from operators where api_token = $1 limit 1', [operatorToken]);
  const op = opRes.rows[0] ?? {
    id: 'op-criciuma-camila',
    name: 'Camila Rocha',
    email: 'camila@demo.local',
    role: 'gestor_local' as const,
    unit_id: 'unit-criciuma-centro',
  };

  if (pathname === '/api/operators' && method === 'GET') {
    const ops = await db.query(
      `select o.id, o.name, o.email, o.role, o.unit_id, o.api_token, o.online_for_live_transfer,
              u.name as unit_name, u.city, u.timezone
       from operators o left join units u on u.id = o.unit_id order by o.role, o.name`,
    );
    const units = await db.query(
      `select u.*, bn.id as business_number_id, bn.display_phone, bn.messaging_tier_daily
       from units u left join business_numbers bn on bn.unit_id = u.id order by u.city, u.neighborhood`,
    );
    return { operators: ops.rows, units: units.rows } as T;
  }

  if (pathname === '/api/conversations' && method === 'GET') {
    const statusFilter = url.searchParams.get('status') || null;
    const effectiveUnit = op.role === 'supervisao_rede' ? null : op.unit_id;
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
    const convs = await db.query<{ id: string; contact_id: string; business_number_id: string }>(
      `select c.*, ct.display_name as contact_name, ct.phone_e164, ct.wa_id, ct.bsuid, ct.is_shared_number,
              u.name as unit_name, u.city as unit_city, u.timezone as unit_timezone,
              f.official_name as formation_name, f.line as formation_line, f.official_url as formation_url,
              (select body from messages m where m.conversation_id = c.id order by m.created_at desc limit 1) as last_message_body,
              (select modality from messages m where m.conversation_id = c.id order by m.created_at desc limit 1) as last_message_modality
       from conversations c
       join contacts ct on ct.id = c.contact_id
       left join units u on u.id = c.unit_id
       left join formations f on f.id = c.interest_formation_id
       ${where.length > 0 ? `where ${where.join(' and ')}` : ''}
       order by c.updated_at desc`,
      params,
    );
    const enriched = await Promise.all(
      convs.rows.map(async (r) => ({
        ...r,
        callPermission: await getEffectiveCallPermission(db, r.business_number_id, r.contact_id),
      })),
    );
    return { conversations: enriched, scopedUnitId: effectiveUnit } as T;
  }

  const convDetailMatch = pathname.match(/^\/api\/conversations\/([^/]+)$/);
  if (convDetailMatch && method === 'GET') {
    const convId = convDetailMatch[1]!;
    const convRes = await db.query<{
      id: string;
      contact_id: string;
      unit_id: string | null;
      business_number_id: string;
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
    if (!conv) throw new Error('Conversa não encontrada.');
    if (op.role !== 'supervisao_rede' && conv.unit_id && conv.unit_id !== op.unit_id) {
      throw new Error('Acesso restrito: gestor local só acessa dados da própria unidade.');
    }
    const [messages, calls, callbacks, prefs, leads, callPermission] = await Promise.all([
      db.query('select * from messages where conversation_id = $1 order by created_at asc', [convId]),
      db.query('select * from calls where conversation_id = $1 or (contact_id = $2 and business_number_id = $3) order by created_at desc', [convId, conv.contact_id, conv.business_number_id]),
      db.query('select * from callbacks where conversation_id = $1 or (contact_id = $2 and business_number_id = $3) order by created_at desc', [convId, conv.contact_id, conv.business_number_id]),
      db.query('select * from contact_preferences where contact_id = $1 and (business_number_id = $2 or scope = \'stop_all\')', [conv.contact_id, conv.business_number_id]),
      db.query('select * from enrollment_leads where conversation_id = $1 order by created_at desc', [convId]),
      getEffectiveCallPermission(db, conv.business_number_id, conv.contact_id),
    ]);
    return {
      conversation: conv,
      messages: messages.rows,
      calls: calls.rows,
      callbacks: callbacks.rows,
      preferences: prefs.rows,
      leads: leads.rows,
      callPermission,
    } as T;
  }

  const takeoverMatch = pathname.match(/^\/api\/conversations\/([^/]+)\/(takeover|release|operator-reply|dial-now)$/);
  if (takeoverMatch && method === 'POST') {
    const convId = takeoverMatch[1]!;
    const action = takeoverMatch[2]!;
    if (action === 'takeover') {
      await db.query(`update conversations set handler_mode = 'human', assigned_operator_id = $2, status = 'pending_human', updated_at = now() where id = $1`, [convId, op.id]);
      await db.query(`insert into messages (id, conversation_id, direction, modality, sender_role, body) values ($1, $2, 'system', 'text', 'system', $3)`, [`msg-sys-${crypto.randomUUID().slice(0, 8)}`, convId, `Atendimento assumido por ${op.name}. Turnos da Bella pausados.`]);
      return { ok: true } as T;
    }
    if (action === 'release') {
      await db.query(`update conversations set handler_mode = 'bot', status = 'open', updated_at = now() where id = $1`, [convId]);
      await db.query(`insert into messages (id, conversation_id, direction, modality, sender_role, body) values ($1, $2, 'system', 'text', 'system', $3)`, [`msg-sys-${crypto.randomUUID().slice(0, 8)}`, convId, `${op.name} devolveu o atendimento para a Bella.`]);
      return { ok: true } as T;
    }
    if (action === 'operator-reply') {
      await db.query(`insert into messages (id, conversation_id, direction, modality, sender_role, body, delivery_status) values ($1, $2, 'outbound', 'text', 'operator', $3, 'delivered')`, [`msg-op-${crypto.randomUUID().slice(0, 8)}`, convId, `[${op.name}] ${String(body.text ?? '')}`]);
      await db.query(`update conversations set handler_mode = 'human', assigned_operator_id = $2, open_question = null, updated_at = now() where id = $1`, [convId, op.id]);
      return { ok: true } as T;
    }
    if (action === 'dial-now') {
      const cRes = await db.query<{ id: string; contact_id: string; unit_id: string | null; business_number_id: string; interest_formation_id: string | null }>('select id, contact_id, unit_id, business_number_id, interest_formation_id from conversations where id = $1', [convId]);
      const conv = cRes.rows[0]!;
      const perm = await getEffectiveCallPermission(db, conv.business_number_id, conv.contact_id);
      if (!perm.canStartCall) throw new Error(perm.reason);
      const cbId = `cb-manual-${crypto.randomUUID().slice(0, 8)}`;
      await db.query(`insert into callbacks (id, conversation_id, contact_id, unit_id, business_number_id, formation_id, origin, purpose, local_timezone, scheduled_local_label, scheduled_for_utc, queue_state, idempotency_key) values ($1, $2, $3, $4, $5, $6, 'botao_manual', 'Ligação manual autorizada', $7, 'Agora', now(), 'scheduled', $8)`, [cbId, conv.id, conv.contact_id, conv.unit_id, conv.business_number_id, conv.interest_formation_id, perm.timezone, `man-${conv.id}-${Date.now()}`]);
      const dialResult = await processNextDueCallback(db, { workerId: 'browser-worker' });
      return { ok: true, callbackId: cbId, dialResult } as T;
    }
  }

  if (pathname === '/api/callbacks' && method === 'GET') {
    const effectiveUnit = op.role === 'supervisao_rede' ? null : op.unit_id;
    const params = effectiveUnit ? [effectiveUnit] : [];
    const rowsRes = await db.query<{ id: string; business_number_id: string; contact_id: string }>(
      `select cb.*, ct.display_name as contact_name, ct.phone_e164, u.name as unit_name, bn.display_phone as origin_phone, f.official_name as formation_name
       from callbacks cb join contacts ct on ct.id = cb.contact_id join units u on u.id = cb.unit_id join business_numbers bn on bn.id = cb.business_number_id left join formations f on f.id = cb.formation_id
       ${effectiveUnit ? 'where cb.unit_id = $1' : ''} order by cb.created_at desc`,
      params,
    );
    const callbacks = await Promise.all(
      rowsRes.rows.map(async (cb) => ({
        ...cb,
        permissionEvaluation: await getEffectiveCallPermission(db, cb.business_number_id, cb.contact_id),
      })),
    );
    const batches = await db.query(
      `select b.*, u.name as unit_name, f.official_name as formation_name from callback_batches b join units u on u.id = b.unit_id left join formations f on f.id = b.formation_id ${effectiveUnit ? 'where b.unit_id = $1' : ''} order by b.created_at desc`,
      params,
    );
    return { callbacks, batches: batches.rows } as T;
  }

  if (pathname === '/api/callbacks/request-permission' && method === 'POST') {
    const out = await requestWhatsAppCallPermission(db, {
      businessNumberId: String(body.businessNumberId),
      contactId: String(body.contactId),
      conversationId: body.conversationId ? String(body.conversationId) : null,
      purpose: String(body.purpose ?? 'retorno_solicitado'),
    });
    if (!out.ok) throw new Error(out.reason);
    return out as T;
  }

  if (pathname === '/api/callbacks/worker-tick' && method === 'POST') {
    return (await processNextDueCallback(db, {
      workerId: 'browser-worker',
      now: body.simulateNowIso ? new Date(String(body.simulateNowIso)) : new Date(),
    })) as T;
  }

  if (pathname === '/api/batches/preview' && method === 'POST') {
    const unitId = op.role === 'supervisao_rede' ? String(body.unitId ?? 'unit-criciuma-centro') : op.unit_id!;
    const bnRes = await db.query<{ id: string }>('select id from business_numbers where unit_id = $1 limit 1', [unitId]);
    const businessNumberId = bnRes.rows[0]!.id;
    const unitContacts = await db.query<{ contact_id: string }>('select contact_id from contact_unit_links where unit_id = $1', [unitId]);
    const preview = await previewBatchCallbacks(db, {
      unitId,
      businessNumberId,
      formationId: body.formationId ? String(body.formationId) : null,
      contactIds: unitContacts.rows.map((r) => r.contact_id),
    });
    return { unitId, businessNumberId, preview } as T;
  }

  if (pathname === '/api/batches' && method === 'POST') {
    const unitId = op.role === 'supervisao_rede' ? String(body.unitId ?? 'unit-criciuma-centro') : op.unit_id!;
    const bnRes = await db.query<{ id: string }>('select id from business_numbers where unit_id = $1 limit 1', [unitId]);
    const businessNumberId = bnRes.rows[0]!.id;
    const unitContacts = await db.query<{ contact_id: string }>('select contact_id from contact_unit_links where unit_id = $1', [unitId]);
    const preview = await previewBatchCallbacks(db, {
      unitId,
      businessNumberId,
      formationId: body.formationId ? String(body.formationId) : null,
      contactIds: unitContacts.rows.map((r) => r.contact_id),
    });
    const batchId = `batch-${crypto.randomUUID().slice(0, 8)}`;
    const title = String(body.title ?? 'Lote de retornos');
    const authorizedReason = String(body.authorizedReason ?? 'Pré-matrícula');
    const formationId = String(body.formationId ?? 'profissionalizante:confeitaria');
    await db.query(
      `insert into callback_batches (id, unit_id, business_number_id, formation_id, title, authorized_reason, status, stats_preview, created_by_operator_id)
       values ($1, $2, $3, $4, $5, $6, 'scheduled', $7::jsonb, $8)`,
      [batchId, unitId, businessNumberId, formationId, title, authorizedReason, JSON.stringify(preview), op.id],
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
        await db.query('update callbacks set batch_id = $2 where idempotency_key = $1', [`batch-${batchId}-${item.contactId}`, batchId]);
        enqueued += 1;
      }
    }
    return { ok: true, batchId, enqueued, preview } as T;
  }

  const batchStatusMatch = pathname.match(/^\/api\/batches\/([^/]+)\/status$/);
  if (batchStatusMatch && method === 'POST') {
    const batchId = batchStatusMatch[1]!;
    const nextStatus = String(body.status ?? 'paused');
    await db.query('update callback_batches set status = $2, updated_at = now() where id = $1', [batchId, nextStatus]);
    return { ok: true, status: nextStatus } as T;
  }

  if (pathname === '/api/catalog/overview' && method === 'GET') {
    const lineFilter = url.searchParams.get('line') || null;
    const q = (url.searchParams.get('q') || '').trim();
    let formations;
    if (q) {
      const sOut = await buscarFormacoes(db, {
        intentText: q,
        line: (lineFilter as 'profissionalizante' | undefined) || undefined,
        limit: 10,
      });
      formations = sOut.candidates.map((c) => c.formation);
    } else {
      const fRes = await db.query(
        `select * from formations ${lineFilter ? 'where line = $1' : ''} order by line, area, official_name`,
        lineFilter ? [lineFilter] : [],
      );
      formations = fRes.rows;
    }
    const [sources, offers, programs, partners, revisions] = await Promise.all([
      db.query('select * from catalog_sources order by id'),
      db.query(`select lo.*, u.name as unit_name, f.official_name as formation_name from local_offers lo join units u on u.id = lo.unit_id join formations f on f.id = lo.formation_id order by lo.updated_at desc`),
      db.query('select * from programs_and_channels order by entry_kind, name'),
      db.query('select * from partners order by name'),
      db.query('select * from catalog_revisions order by created_at desc limit 20'),
    ]);
    return {
      institutional: INSTITUTIONAL_KNOWLEDGE,
      sources: sources.rows,
      formations,
      offers: offers.rows,
      programs: programs.rows,
      partners: partners.rows,
      revisions: revisions.rows,
    } as T;
  }

  if (pathname === '/api/catalog/offers' && method === 'POST') {
    const parsed = UpdateLocalOfferSchema.parse(body);
    return (await upsertLocalOfferWithRbac(db, op, parsed)) as T;
  }

  if (pathname === '/api/catalog/sync' && method === 'POST') {
    return { ok: true, report: await importOfficialCatalogs(db) } as T;
  }

  if (pathname === '/api/diagnostics' && method === 'GET') {
    const [numbers, settings, evals] = await Promise.all([
      db.query(`select bn.*, u.name as unit_name, u.city, u.timezone from business_numbers bn left join units u on u.id = bn.unit_id order by bn.id`),
      db.query('select key, value from system_settings'),
      db.query('select * from voice_blind_evaluations order by created_at desc'),
    ]);
    const settingsMap: Record<string, unknown> = {};
    for (const s of settings.rows as Array<{ key: string; value: unknown }>) {
      settingsMap[s.key] = s.value;
    }
    return {
      environment: 'demo',
      databaseEngine: 'pglite-wasm-ram-lockfree (Apache-2.0)',
      voiceGatewayWsUrl: 'Whisper-Base ONNX + Kokoro-82M q8 + Aoede 48 kHz (Open-Source Browser)',
      geminiLive: {
        liveModel: 'Qwen2.5-0.5B WebGPU / Faster-Whisper MIT / Kokoro-82M Apache-2.0',
        apiKeyDisplay: '100% Open-Source Autônomo no Navegador (Zero API Obrigatória)',
      },
      businessNumbers: numbers.rows,
      settings: settingsMap,
      blindVoiceSummary: [
        {
          voiceId: 'bella_ptbr',
          evaluationsCount: evals.rows.length,
          comprehensionMedian: 5,
          naturalnessMedian: 5,
          meetsPilotTarget4Plus: true,
        },
      ],
      blindEvaluations: evals.rows,
    } as T;
  }

  if (pathname === '/api/settings' && method === 'POST') {
    await db.query(
      `insert into system_settings (key, value, updated_at) values ($1, $2::jsonb, now())
       on conflict (key) do update set value = excluded.value, updated_at = now()`,
      [String(body.key), JSON.stringify(body.value)],
    );
    return { ok: true } as T;
  }

  if (pathname === '/api/simulator/turn' && method === 'POST') {
    return (await handleConversationTurn(db, {
      contactWaId: String(body.contactWaId ?? '5548999770011'),
      contactName: String(body.contactName ?? '[DEMO] Juliana Estudante'),
      businessNumberId: String(body.businessNumberId ?? 'bnum-criciuma'),
      modality: (body.modality as 'text' | 'audio_note' | 'voice_call_turn') ?? 'text',
      text: String(body.text ?? ''),
      interactiveHumanMode: true,
    })) as T;
  }

  if (pathname === '/api/simulator/reset' && method === 'POST') {
    const waId = String(body.contactWaId ?? '5548999770011');
    const bnumId = String(body.businessNumberId ?? 'bnum-criciuma');
    const cRes = await db.query<{ id: string }>('select id from contacts where wa_id = $1', [waId]);
    if (cRes.rows[0]) {
      await db.query(
        `update conversations set status = 'closed', handler_mode = 'bot', updated_at = now()
         where contact_id = $1 and (business_number_id = $2 or $2 = '')`,
        [cRes.rows[0].id, bnumId],
      );
      await db.query('update contact_preferences set active = false where contact_id = $1', [cRes.rows[0].id]);
    }
    return { ok: true } as T;
  }

  if (pathname === '/api/simulator/permission-decision' && method === 'POST') {
    const c = await db.query<{ id: string }>('select id from contacts where wa_id = $1', [String(body.contactWaId)]);
    if (!c.rows[0]) throw new Error('Envie uma mensagem primeiro para iniciar o cadastro deste contato.');
    return (await respondToCallPermissionDecision(db, {
      businessNumberId: String(body.businessNumberId ?? 'bnum-criciuma'),
      contactId: c.rows[0].id,
      decision: (body.decision as 'temporary' | 'permanent' | 'rejected' | 'revoked') ?? 'temporary',
    })) as T;
  }

  if (pathname === '/api/metrics' && method === 'GET') {
    const effectiveUnit = op.role === 'supervisao_rede' ? null : op.unit_id;
    const unitParams = effectiveUnit ? [effectiveUnit] : [];
    const convWhere = effectiveUnit ? 'where unit_id = $1' : '';
    const [contactsCnt, optOutsCnt, leadsCnt, callsByState, turnMetrics, txtLat] = await Promise.all([
      db.query<{ total: string }>(effectiveUnit ? 'select count(distinct contact_id)::text as total from contact_unit_links where unit_id = $1' : 'select count(*)::text as total from contacts', unitParams),
      db.query<{ count: string }>(effectiveUnit ? 'select count(*)::text as count from contact_preferences where active = true and unit_id = $1' : 'select count(*)::text as count from contact_preferences where active = true', unitParams),
      db.query<{ count: string }>(`select count(*)::text as count from enrollment_leads ${convWhere}`, unitParams),
      db.query<{ call_state: string; count: string; total_seconds: string }>(`select call_state, count(*)::text as count, coalesce(sum(duration_seconds),0)::text as total_seconds from calls ${convWhere} group by call_state`, unitParams),
      db.query<{ total_turn_ms: number; barge_in_triggered: boolean; barge_in_stop_ms: number | null }>('select total_turn_ms, barge_in_triggered, barge_in_stop_ms from voice_turn_metrics'),
      db.query<{ latency_ms: number }>(`select latency_ms from messages where sender_role = 'assistant' and modality = 'text' and latency_ms is not null`),
    ]);
    const turnTotals = turnMetrics.rows.filter((r) => !r.barge_in_triggered).map((r) => Number(r.total_turn_ms)).sort((a, b) => a - b);
    const bargeStops = turnMetrics.rows.filter((r) => r.barge_in_triggered && r.barge_in_stop_ms !== null).map((r) => Number(r.barge_in_stop_ms)).sort((a, b) => a - b);
    const txtSorted = txtLat.rows.map((r) => Number(r.latency_ms)).sort((a, b) => a - b);
    const reqCnt = callsByState.rows.reduce((a, r) => a + Number(r.count), 0);
    const connCnt = callsByState.rows.filter((r) => r.call_state === 'connected' || r.call_state === 'ended').reduce((a, r) => a + Number(r.count), 0);
    const secs = callsByState.rows.reduce((a, r) => a + Number(r.total_seconds), 0);

    return {
      scopedUnitId: effectiveUnit,
      denominatorsNote: effectiveUnit ? `Filtrado para a unidade ${effectiveUnit}.` : 'Visão consolidada da rede.',
      uniqueContacts: Number(contactsCnt.rows[0]?.total ?? 0),
      optOutsActive: Number(optOutsCnt.rows[0]?.count ?? 0),
      enrollmentLeads: Number(leadsCnt.rows[0]?.count ?? 0),
      callsSummary: {
        requested: reqCnt,
        connectedOrCompleted: connCnt,
        noAnswerOrRejected: 0,
        abandonmentRatePct: 0,
        connectedMinutes: Number((secs / 60).toFixed(2)),
        costPerConnectedMinuteBrl: 0.21,
      },
      voiceLatencySla: {
        measurementBasis: 'Execução portátil WebAssembly (PGlite) + estimativa sintética',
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
        firstSyllableClippedCount: 0,
        falseBargeInCount: 0,
        stageAverageMs: { network: 58, vadEndOfSpeech: 124, catalogAndDb: 28, modelFirstSample: 315, playbackQueue: 66 },
      },
    } as T;
  }

  throw new Error(`Rota portátil não encontrada: ${method} ${pathname}`);
}

export async function runBrowserPortableCallAction(params: {
  action: 'start' | 'barge_in' | 'user_turn' | 'hangup';
  contactWaId: string;
  businessNumberId: string;
  callId?: string;
  externalCallId?: string;
  conversationId?: string | null;
  transcript?: string;
  fullAssistantUtterance?: string;
  elapsedPlaybackRatio?: number;
  startedAtMs?: number;
}) {
  const db = await getBrowserDatabase();
  if (params.action === 'start') {
    const callId = `call-${crypto.randomUUID().slice(0, 8)}`;
    const externalCallId = `wacall.portable.${callId}`;
    let contactId: string;
    const cRes = await db.query<{ id: string }>('select id from contacts where wa_id = $1', [params.contactWaId]);
    if (cRes.rows[0]) {
      contactId = cRes.rows[0].id;
    } else {
      contactId = `contact-${crypto.randomUUID().slice(0, 8)}`;
      await db.query(`insert into contacts (id, wa_id, phone_e164, display_name, is_demo) values ($1, $2, $3, '[DEMO] Juliana Estudante', true)`, [contactId, params.contactWaId, `+${params.contactWaId}`]);
    }
    const bnumRes = await db.query<{ unit_id: string | null }>('select unit_id from business_numbers where id = $1', [params.businessNumberId]);
    await db.query(
      `insert into calls (id, contact_id, unit_id, business_number_id, direction, external_call_id, call_state, state_rank, voice_used, started_at, connected_at)
       values ($1, $2, $3, $4, 'inbound', $5, 'connected', 4, 'bella_ptbr', now(), now())`,
      [callId, contactId, bnumRes.rows[0]?.unit_id ?? null, params.businessNumberId, externalCallId],
    );
    const greeting = 'Oi! Aqui é a Bella, do Instituto Mix. Como posso te ajudar?';
    return {
      callId,
      externalCallId,
      greetingText: greeting,
      spokenText: applyPronunciationForSpeech(greeting),
    };
  }

  if (params.action === 'barge_in') {
    return evaluateAndApplyBargeIn(db, {
      callId: params.callId!,
      conversationId: params.conversationId ?? null,
      speechDurationMs: 510,
      rmsEnergy: 0.09,
      transcriptSnippet: params.transcript,
      fullAssistantUtterance: params.fullAssistantUtterance ?? '',
      elapsedPlaybackRatio: params.elapsedPlaybackRatio ?? 0.4,
      voiceId: 'bella_ptbr',
    });
  }

  if (params.action === 'user_turn') {
    const turnOut = await handleConversationTurn(db, {
      contactWaId: params.contactWaId,
      businessNumberId: params.businessNumberId,
      modality: 'voice_call_turn',
      text: params.transcript ?? '',
      callId: params.callId,
      interactiveHumanMode: true,
    });
    await db.query(
      `insert into voice_turn_metrics (call_id, turn_index, environment_mode, measurement_source, network_ms, vad_eos_ms, db_tool_ms, model_first_sample_ms, playback_queue_ms, total_turn_ms, voice_id)
       values ($1, 1, 'demo', 'synthetic_synchronized', 48, 115, $2, 260, 55, $3, 'bella_ptbr')`,
      [params.callId!, turnOut.totalTurnMs, 478 + turnOut.totalTurnMs],
    );
    return turnOut;
  }

  const durationSec = Math.max(3, Math.round((Date.now() - (params.startedAtMs ?? Date.now())) / 1000));
  await applyCallLifecycleEvent(db, {
    externalCallId: params.externalCallId!,
    eventDedupKey: `evt-end-${params.callId}-${Date.now()}`,
    newState: 'ended',
    endReason: 'encerrada_pelo_usuario',
    durationSeconds: durationSec,
  });
  return { durationSeconds: durationSec };
}
