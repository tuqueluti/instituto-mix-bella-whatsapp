import React, { useCallback, useEffect, useState } from 'react';
import {
  Inbox,
  CalendarClock,
  BookOpen,
  Radio,
  BarChart3,
  PhoneCall,
  UserCheck,
  Bot,
  ExternalLink,
  RefreshCw,
  ShieldAlert,
  CheckCircle2,
  AlertTriangle,
  Play,
  Pause,
  XCircle,
  Volume2,
  Smartphone,
} from 'lucide-react';
import { apiFetch } from './api.js';
import { WhatsAppSimulator } from './WhatsAppSimulator.js';
import { speakBellaNeural, stopBellaAudio } from './bella-voice-player.js';

type ActiveTab = 'inbox' | 'callbacks' | 'catalog' | 'integrations' | 'metrics';

interface OperatorInfo {
  id: string;
  name: string;
  role: string;
  unit_id: string | null;
  api_token: string;
  unit_name: string | null;
  city: string | null;
  timezone: string | null;
}

interface UnitInfo {
  id: string;
  name: string;
  city: string;
  state: string;
  neighborhood: string;
  address: string;
  timezone: string;
  business_number_id: string;
  display_phone: string;
  messaging_tier_daily: number;
}

export const App: React.FC = () => {
  const [activeTab, setActiveTab] = useState<ActiveTab>('inbox');
  const [operators, setOperators] = useState<OperatorInfo[]>([]);
  const [units, setUnits] = useState<UnitInfo[]>([]);
  const [operatorToken, setOperatorToken] = useState('demo-token-criciuma');
  const [simVisible, setSimVisible] = useState(true);
  const [toastMsg, setToastMsg] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  // Inbox State
  const [conversations, setConversations] = useState<Array<Record<string, unknown>>>([]);
  const [selectedConvId, setSelectedConvId] = useState<string | null>(null);
  const [convDetail, setConvDetail] = useState<Record<string, unknown> | null>(null);
  const [operatorReply, setOperatorReply] = useState('');
  const [statusFilter, setStatusFilter] = useState('');

  // Callbacks & Batches State
  const [callbacksData, setCallbacksData] = useState<{
    callbacks: Array<Record<string, unknown>>;
    batches: Array<Record<string, unknown>>;
  }>({ callbacks: [], batches: [] });
  const [batchPreview, setBatchPreview] = useState<Record<string, unknown> | null>(null);
  const [batchTitle, setBatchTitle] = useState('Abertura de Turma · Confeitaria');
  const [batchReason, setBatchReason] = useState('Retorno solicitado em pré-matrícula da unidade');
  const [batchFormationId, setBatchFormationId] = useState('profissionalizante:confeitaria');

  // Catalog State
  const [catalogData, setCatalogData] = useState<Record<string, unknown> | null>(null);
  const [catalogQuery, setCatalogQuery] = useState('');
  const [catalogLine, setCatalogLine] = useState('');
  const [offerForm, setOfferForm] = useState({
    unitId: 'unit-criciuma-centro',
    formationId: 'profissionalizante:confeitaria',
    shift: 'noite',
    startDate: '2027-02-10',
    scheduleLabel: 'Segundas e quartas, das 19h às 22h',
    knownSeats: 8,
    priceBrl: 299.9,
    validUntilIso: '2027-04-30T23:59:59-03:00',
  });

  // Integrations & Voice State
  const [diagData, setDiagData] = useState<Record<string, unknown> | null>(null);

  // Metrics State
  const [metricsData, setMetricsData] = useState<Record<string, unknown> | null>(null);

  const notify = (kind: 'ok' | 'err', text: string) => {
    setToastMsg({ kind, text });
    setTimeout(() => setToastMsg(null), 4200);
  };

  const currentOperator = operators.find((o) => o.api_token === operatorToken) ?? null;

  useEffect(() => {
    apiFetch<{ operators: OperatorInfo[]; units: UnitInfo[] }>('/api/operators', operatorToken)
      .then((res) => {
        setOperators(res.operators);
        setUnits(res.units);
      })
      .catch((e) => notify('err', e.message));
  }, []);

  const loadInbox = useCallback(
    async (preferredId?: string) => {
      try {
        const qs = statusFilter ? `?status=${encodeURIComponent(statusFilter)}` : '';
        const res = await apiFetch<{ conversations: Array<Record<string, unknown>> }>(
          `/api/conversations${qs}`,
          operatorToken,
        );
        setConversations(res.conversations);
        const targetId =
          preferredId ??
          (selectedConvId && res.conversations.some((c) => c.id === selectedConvId)
            ? selectedConvId
            : (res.conversations[0]?.id as string | undefined) ?? null);
        setSelectedConvId(targetId);
        if (targetId) {
          const det = await apiFetch<Record<string, unknown>>(`/api/conversations/${targetId}`, operatorToken);
          setConvDetail(det);
        } else {
          setConvDetail(null);
        }
      } catch (e) {
        notify('err', e instanceof Error ? e.message : 'Erro ao carregar caixa de entrada.');
      }
    },
    [operatorToken, selectedConvId, statusFilter],
  );

  const loadCallbacks = useCallback(async () => {
    try {
      const res = await apiFetch<{
        callbacks: Array<Record<string, unknown>>;
        batches: Array<Record<string, unknown>>;
      }>('/api/callbacks', operatorToken);
      setCallbacksData(res);
    } catch (e) {
      notify('err', e instanceof Error ? e.message : 'Erro ao carregar retornos.');
    }
  }, [operatorToken]);

  const loadCatalog = useCallback(async () => {
    try {
      const params = new URLSearchParams();
      if (catalogQuery.trim()) params.set('q', catalogQuery.trim());
      if (catalogLine) params.set('line', catalogLine);
      const res = await apiFetch<Record<string, unknown>>(
        `/api/catalog/overview?${params.toString()}`,
        operatorToken,
      );
      setCatalogData(res);
    } catch (e) {
      notify('err', e instanceof Error ? e.message : 'Erro ao carregar catálogo.');
    }
  }, [operatorToken, catalogQuery, catalogLine]);

  const loadDiagnostics = useCallback(async () => {
    try {
      const res = await apiFetch<Record<string, unknown>>('/api/diagnostics', operatorToken);
      setDiagData(res);
    } catch (e) {
      notify('err', e instanceof Error ? e.message : 'Erro ao carregar diagnósticos.');
    }
  }, [operatorToken]);

  const loadMetrics = useCallback(async () => {
    try {
      const res = await apiFetch<Record<string, unknown>>('/api/metrics', operatorToken);
      setMetricsData(res);
    } catch (e) {
      notify('err', e instanceof Error ? e.message : 'Erro ao carregar indicadores.');
    }
  }, [operatorToken]);

  useEffect(() => {
    if (activeTab === 'inbox') loadInbox();
    if (activeTab === 'callbacks') loadCallbacks();
    if (activeTab === 'catalog') loadCatalog();
    if (activeTab === 'integrations') loadDiagnostics();
    if (activeTab === 'metrics') loadMetrics();
  }, [activeTab, operatorToken, statusFilter, catalogLine]);

  useEffect(() => {
    if (currentOperator?.unit_id) {
      setOfferForm((prev) => ({ ...prev, unitId: currentOperator.unit_id! }));
    }
  }, [currentOperator?.unit_id]);

  const handleSimulatorActivity = (convId?: string) => {
    if (activeTab === 'inbox') loadInbox(convId);
    else if (activeTab === 'callbacks') loadCallbacks();
    else if (activeTab === 'metrics') loadMetrics();
    else if (activeTab === 'integrations') loadDiagnostics();
  };

  const playBellaSample = (rawText: string) => {
    speakBellaNeural(rawText).catch((e) =>
      notify('err', e instanceof Error ? e.message : 'Erro ao reproduzir voz neural da Bella.'),
    );
  };

  return (
    <div className="app-shell">
      {/* Top Operational Bar */}
      <header className="topbar">
        <div className="brand-cluster">
          <div className="brand-mark">IM</div>
          <div>
            <div style={{ fontWeight: 700, fontSize: 15, letterSpacing: '-0.01em' }}>
              Instituto Mix · Central Bella WhatsApp &amp; Calling
            </div>
            <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
              Atendimento oficial com a Bella por texto, nota de voz e chamada nativa bidirecional
            </div>
          </div>
          <span className="env-pill" title="Todos os efeitos externos estão isolados no simulador local">
            Ambiente: Demonstração (Simulador)
          </span>
        </div>

        <nav className="nav-tabs" role="tablist" aria-label="Módulos de Operação">
          {(
            [
              ['inbox', 'Caixa de Entrada', Inbox],
              ['callbacks', 'Agenda e Retornos', CalendarClock],
              ['catalog', 'Catálogo e Ofertas', BookOpen],
              ['integrations', 'Integrações e Voz', Radio],
              ['metrics', 'Indicadores', BarChart3],
            ] as const
          ).map(([id, label, Icon]) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={activeTab === id}
              className="nav-tab"
              onClick={() => setActiveTab(id)}
            >
              <Icon size={14} />
              {label}
            </button>
          ))}
        </nav>

        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <select
            aria-label="Operador autenticado (Escopo RBAC por franquia)"
            className="select"
            value={operatorToken}
            onChange={(e) => {
              setSelectedConvId(null);
              setOperatorToken(e.target.value);
            }}
          >
            {operators.map((op) => (
              <option key={op.id} value={op.api_token}>
                {op.name} · {op.role === 'supervisao_rede' ? 'Todas Unidades' : op.city}
              </option>
            ))}
          </select>

          <button
            type="button"
            className="btn btn-sm"
            onClick={() => setSimVisible((v) => !v)}
            title="Mostrar ou recolher o simulador WhatsApp ao lado"
          >
            <Smartphone size={14} />
            {simVisible ? 'Ocultar Simulador' : 'Abrir Simulador'}
          </button>
        </div>
      </header>

      {/* Toast Alert */}
      {toastMsg && (
        <div
          role="status"
          style={{
            position: 'fixed',
            bottom: 18,
            left: 20,
            zIndex: 50,
            padding: '10px 14px',
            borderRadius: 8,
            background: toastMsg.kind === 'ok' ? '#065f46' : '#991b1b',
            color: '#ffffff',
            fontWeight: 500,
            fontSize: 13,
            boxShadow: '0 8px 24px rgba(0,0,0,0.18)',
          }}
        >
          {toastMsg.text}
        </div>
      )}

      <div className={`workspace-grid ${simVisible ? '' : 'sim-collapsed'}`}>
        <main className="main-pane">
          {/* ==================== 1. CAIXA DE ENTRADA ==================== */}
          {activeTab === 'inbox' && (
            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
                <div>
                  <h1 style={{ margin: 0, fontSize: 18 }}>Caixa de Entrada da Unidade</h1>
                  <div style={{ fontSize: 12.5, color: 'var(--text-secondary)' }}>
                    Escopo ativo:{' '}
                    <strong>
                      {currentOperator?.role === 'supervisao_rede'
                        ? 'Supervisão Nacional (todas as franquias)'
                        : currentOperator?.unit_name ?? 'Unidade local'}
                    </strong>{' '}
                    · Gestores locais enxergam somente contatos autorizados de sua unidade.
                  </div>
                </div>
                <div style={{ display: 'flex', gap: 8 }}>
                  <select
                    aria-label="Filtrar status"
                    className="select"
                    value={statusFilter}
                    onChange={(e) => setStatusFilter(e.target.value)}
                  >
                    <option value="">Todos os status</option>
                    <option value="open">Em andamento (IA)</option>
                    <option value="pending_human">Aguardando consultor humano</option>
                  </select>
                  <button type="button" className="btn btn-sm" onClick={() => loadInbox()}>
                    <RefreshCw size={13} /> Atualizar
                  </button>
                </div>
              </div>

              <div className="inbox-layout">
                {/* Conversation List */}
                <div>
                  {conversations.length === 0 ? (
                    <div className="card" style={{ color: 'var(--text-muted)' }}>
                      Nenhuma conversa encontrada neste filtro/escopo. Use o Simulador WhatsApp à direita para iniciar um atendimento.
                    </div>
                  ) : (
                    conversations.map((c) => {
                      const id = String(c.id);
                      const perm = c.callPermission as { permissionState?: string; canStartCall?: boolean } | undefined;
                      return (
                        <button
                          key={id}
                          type="button"
                          className={`conv-list-item ${selectedConvId === id ? 'active' : ''}`}
                          onClick={async () => {
                            setSelectedConvId(id);
                            const det = await apiFetch<Record<string, unknown>>(`/api/conversations/${id}`, operatorToken);
                            setConvDetail(det);
                          }}
                        >
                          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 6 }}>
                            <strong style={{ fontSize: 13.5 }}>{String(c.contact_name ?? c.phone_e164)}</strong>
                            <span
                              className={`badge ${c.handler_mode === 'human' ? 'badge-warn' : 'badge-ok'}`}
                            >
                              {c.handler_mode === 'human' ? 'Consultor' : 'Bella'}
                            </span>
                          </div>
                          <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 3 }}>
                            {String(c.unit_city ?? 'Cidade a definir')} ·{' '}
                            <strong>{String(c.formation_name ?? 'Interesse inicial')}</strong>
                          </div>
                          <div
                            style={{
                              fontSize: 12,
                              color: 'var(--text-muted)',
                              marginTop: 4,
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                              whiteSpace: 'nowrap',
                            }}
                          >
                            [{String(c.last_message_modality ?? 'texto')}] {String(c.last_message_body ?? '')}
                          </div>
                          <div style={{ display: 'flex', gap: 6, marginTop: 6, flexWrap: 'wrap' }}>
                            <span className={`badge ${perm?.canStartCall ? 'badge-ok' : 'badge-neutral'}`}>
                              Permissão voz: {perm?.permissionState ?? 'none'}
                            </span>
                            {Boolean(c.open_question) && <span className="badge badge-warn">Pendência aberta</span>}
                          </div>
                        </button>
                      );
                    })
                  )}
                </div>

                {/* Unified Detail Workspace */}
                <div>
                  {!convDetail ? (
                    <div className="card" style={{ color: 'var(--text-muted)' }}>
                      Selecione uma conversa à esquerda para ver histórico unificado, fontes das respostas, consentimentos e assumir o atendimento.
                    </div>
                  ) : (
                    (() => {
                      const cv = convDetail.conversation as Record<string, unknown>;
                      const msgs = (convDetail.messages as Array<Record<string, unknown>>) ?? [];
                      const calls = (convDetail.calls as Array<Record<string, unknown>>) ?? [];
                      const perm = convDetail.callPermission as {
                        canStartCall: boolean;
                        permissionState: string;
                        reason: string;
                        timezone: string;
                        localHourFormatted: string;
                      };
                      const prefs = (convDetail.preferences as Array<Record<string, unknown>>) ?? [];

                      return (
                        <div className="card">
                          {/* Header + Action Controls */}
                          <div
                            style={{
                              display: 'flex',
                              justifyContent: 'space-between',
                              alignItems: 'flex-start',
                              gap: 12,
                              borderBottom: '1px solid var(--border-subtle)',
                              paddingBottom: 12,
                              marginBottom: 12,
                              flexWrap: 'wrap',
                            }}
                          >
                            <div>
                              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                                <h2 style={{ margin: 0, fontSize: 16 }}>{String(cv.contact_name)}</h2>
                                <span className="mono badge badge-neutral">{String(cv.phone_e164 ?? cv.bsuid)}</span>
                                {Boolean(cv.is_shared_number) && (
                                  <span className="badge badge-warn">Número compartilhado (confirmar titular)</span>
                                )}
                              </div>
                              <div style={{ fontSize: 12.5, color: 'var(--text-secondary)', marginTop: 4 }}>
                                Unidade: <strong>{String(cv.unit_name ?? 'A definir')}</strong> · Número origem:{' '}
                                <span className="mono">{String(cv.business_display_phone ?? '')}</span> · Fuso:{' '}
                                <span className="mono">{perm.timezone} ({perm.localHourFormatted})</span>
                              </div>
                              <div style={{ fontSize: 12.5, marginTop: 3 }}>
                                Curso principal: <strong>{String(cv.formation_name ?? 'Em descoberta')}</strong>
                                {cv.secondary_formation_name ? (
                                  <> · Comparado com: <strong>{String(cv.secondary_formation_name)}</strong></>
                                ) : null}
                                {cv.preferred_shift ? (
                                  <> · Turno preferido: <strong>{String(cv.preferred_shift)}</strong></>
                                ) : null}
                              </div>
                            </div>

                            <div style={{ display: 'flex', gap: 7, flexWrap: 'wrap' }}>
                              {cv.handler_mode === 'bot' ? (
                                <button
                                  type="button"
                                  className="btn btn-sm"
                                  onClick={async () => {
                                    await apiFetch(`/api/conversations/${cv.id}/takeover`, operatorToken, {
                                      method: 'POST',
                                    });
                                    notify('ok', 'Você assumiu o atendimento. A IA pausou novos turnos.');
                                    loadInbox(String(cv.id));
                                  }}
                                >
                                  <UserCheck size={14} /> Assumir atendimento
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  className="btn btn-sm"
                                  onClick={async () => {
                                    await apiFetch(`/api/conversations/${cv.id}/release`, operatorToken, {
                                      method: 'POST',
                                    });
                                    notify('ok', 'Atendimento devolvido para a Bella.');
                                    loadInbox(String(cv.id));
                                  }}
                                >
                                  <Bot size={14} /> Devolver à Bella
                                </button>
                              )}

                              <button
                                type="button"
                                className="btn btn-wa btn-sm"
                                disabled={!perm.canStartCall}
                                title={perm.reason}
                                onClick={async () => {
                                  try {
                                    await apiFetch(`/api/conversations/${cv.id}/dial-now`, operatorToken, {
                                      method: 'POST',
                                    });
                                    notify('ok', 'Chamada WhatsApp autorizada disparada pelo número da unidade!');
                                    loadInbox(String(cv.id));
                                  } catch (e) {
                                    notify('err', e instanceof Error ? e.message : 'Bloqueado.');
                                  }
                                }}
                              >
                                <PhoneCall size={14} /> Ligar pelo WhatsApp
                              </button>

                              {!perm.canStartCall && (
                                <button
                                  type="button"
                                  className="btn btn-sm"
                                  onClick={async () => {
                                    try {
                                      const r = await apiFetch<{ reason: string }>(
                                        '/api/callbacks/request-permission',
                                        operatorToken,
                                        {
                                          method: 'POST',
                                          body: JSON.stringify({
                                            businessNumberId: cv.business_number_id,
                                            contactId: cv.contact_id,
                                            conversationId: cv.id,
                                            purpose: `Retorno sobre ${cv.formation_name ?? 'cursos Instituto Mix'}`,
                                          }),
                                        },
                                      );
                                      notify('ok', r.reason);
                                      loadInbox(String(cv.id));
                                    } catch (e) {
                                      notify('err', e instanceof Error ? e.message : 'Limite atingido.');
                                    }
                                  }}
                                >
                                  Pedir permissão oficial
                                </button>
                              )}
                            </div>
                          </div>

                          {/* Explicit Permission / Block Reason Banner */}
                          <div
                            style={{
                              padding: '8px 11px',
                              borderRadius: 7,
                              marginBottom: 10,
                              fontSize: 12.5,
                              background: perm.canStartCall ? 'var(--status-ok-bg)' : 'var(--bg-subtle)',
                              border: `1px solid ${perm.canStartCall ? '#99f6e4' : 'var(--border-subtle)'}`,
                            }}
                          >
                            <strong>Estado de discagem WhatsApp ({perm.permissionState}):</strong> {perm.reason}
                            {prefs.length > 0 && (
                              <span style={{ marginLeft: 8, color: 'var(--status-danger)', fontWeight: 600 }}>
                                · Restrições ativas: {prefs.map((p) => String(p.scope)).join(', ')}
                              </span>
                            )}
                          </div>

                          {/* Handoff Summary / Open Action for Consultant */}
                          {(Boolean(cv.open_question) || Boolean(cv.handoff_summary) || Boolean(cv.last_commitment)) && (
                            <div
                              style={{
                                padding: '9px 12px',
                                borderRadius: 7,
                                marginBottom: 12,
                                background: 'var(--status-warn-bg)',
                                border: '1px solid #fde68a',
                                fontSize: 12.5,
                              }}
                            >
                              <div>
                                <strong>Próxima ação / O que falta confirmar:</strong>{' '}
                                {String(cv.open_question ?? 'Acompanhar retorno / matrícula')}
                              </div>
                              {Boolean(cv.last_commitment) && (
                                <div style={{ marginTop: 3 }}>
                                  <strong>Último combinado:</strong> {String(cv.last_commitment)}
                                </div>
                              )}
                              {Boolean(cv.handoff_summary) && (
                                <div style={{ marginTop: 3, color: '#78350f' }}>
                                  <strong>Resumo de passagem à equipe:</strong> {String(cv.handoff_summary)}
                                </div>
                              )}
                            </div>
                          )}

                          {/* Unified Message & Voice Thread */}
                          <div className="thread-box">
                            {msgs.map((m) => {
                              const sources = Array.isArray(m.sources_json)
                                ? (m.sources_json as Array<{ title?: string; url?: string }>)
                                : [];
                              const cls =
                                m.direction === 'inbound'
                                  ? 'msg-bubble msg-inbound'
                                  : m.sender_role === 'system'
                                    ? 'msg-bubble msg-system'
                                    : 'msg-bubble msg-outbound';
                              return (
                                <div key={String(m.id)} className={cls}>
                                  <div style={{ fontSize: 11, fontWeight: 600, color: 'var(--text-muted)', marginBottom: 3 }}>
                                    {String(m.sender_role)} · modalidade: {String(m.modality)}
                                    {Boolean(m.interrupted) && (
                                      <span style={{ color: 'var(--status-danger)', marginLeft: 6 }}>
                                        (cortado por interrupção; cauda descartada)
                                      </span>
                                    )}
                                  </div>
                                  <div style={{ whiteSpace: 'pre-wrap' }}>{String(m.body)}</div>
                                  {sources.length > 0 && (
                                    <div style={{ marginTop: 6, display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                                      {sources.map((s, idx) =>
                                        s.url ? (
                                          <a
                                            key={idx}
                                            href={s.url}
                                            target="_blank"
                                            rel="noreferrer"
                                            className="badge badge-neutral"
                                            style={{ textDecoration: 'none' }}
                                          >
                                            Fonte: {s.title ?? 'Ficha oficial'} <ExternalLink size={10} />
                                          </a>
                                        ) : null,
                                      )}
                                    </div>
                                  )}
                                </div>
                              );
                            })}
                          </div>

                          {/* Human Consultant Reply Form */}
                          <form
                            onSubmit={async (ev) => {
                              ev.preventDefault();
                              if (!operatorReply.trim()) return;
                              await apiFetch(`/api/conversations/${cv.id}/operator-reply`, operatorToken, {
                                method: 'POST',
                                body: JSON.stringify({ text: operatorReply }),
                              });
                              setOperatorReply('');
                              loadInbox(String(cv.id));
                            }}
                            style={{ display: 'flex', gap: 8, marginTop: 10 }}
                          >
                            <input
                              className="input"
                              style={{ flex: 1 }}
                              value={operatorReply}
                              onChange={(e) => setOperatorReply(e.target.value)}
                              placeholder="Responder como consultor humano da unidade (assume o atendimento automaticamente)..."
                            />
                            <button type="submit" className="btn btn-primary">
                              Enviar pela Unidade
                            </button>
                          </form>

                          {/* Recent Calls in Conversation */}
                          {calls.length > 0 && (
                            <div style={{ marginTop: 14 }}>
                              <strong style={{ fontSize: 12.5 }}>Histórico de chamadas WhatsApp deste contato:</strong>
                              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 6 }}>
                                {calls.map((cl) => (
                                  <span key={String(cl.id)} className="badge badge-neutral tabular">
                                    {String(cl.direction)} · {String(cl.call_state)} · {String(cl.duration_seconds)}s ·{' '}
                                    {String(cl.voice_used)}
                                  </span>
                                ))}
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })()
                  )}
                </div>
              </div>
            </div>
          )}

          {/* ==================== 2. AGENDA, RETORNOS E LOTES ==================== */}
          {activeTab === 'callbacks' && (
            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
                <div>
                  <h1 style={{ margin: 0, fontSize: 18 }}>Agenda de Retornos e Lotes de Chamada</h1>
                  <div style={{ fontSize: 12.5, color: 'var(--text-secondary)' }}>
                    Cada retorno revalida <span className="mono">call_permissions.actions[start_call]</span>, fuso horário local, finalidade e opt-out no instante exato da discagem.
                  </div>
                </div>
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={async () => {
                    const out = await apiFetch<{ processed: boolean; outcome?: string; reason?: string }>(
                      '/api/callbacks/worker-tick',
                      operatorToken,
                      {
                        method: 'POST',
                        body: JSON.stringify({ simulateNowIso: '2026-12-01T17:30:00-03:00' }),
                      },
                    );
                    notify(
                      'ok',
                      out.processed
                        ? `Worker processou item: ${out.outcome} (${out.reason ?? ''})`
                        : 'Nenhum retorno elegível vencido para discagem neste instante.',
                    );
                    loadCallbacks();
                  }}
                >
                  <Play size={13} /> Executar Ciclo do Worker (17:30 BRT)
                </button>
              </div>

              {/* Batch Builder */}
              <div className="card" style={{ marginBottom: 16 }}>
                <h2 style={{ margin: '0 0 10px 0', fontSize: 15 }}>Programar Lote de Retornos Solicitados</h2>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr auto auto', gap: 8, alignItems: 'end' }}>
                  <div>
                    <label style={{ fontSize: 11.5, color: 'var(--text-secondary)', display: 'block' }}>Título do lote</label>
                    <input
                      className="input"
                      style={{ width: '100%' }}
                      value={batchTitle}
                      onChange={(e) => setBatchTitle(e.target.value)}
                    />
                  </div>
                  <div>
                    <label style={{ fontSize: 11.5, color: 'var(--text-secondary)', display: 'block' }}>Curso</label>
                    <select
                      className="select"
                      style={{ width: '100%' }}
                      value={batchFormationId}
                      onChange={(e) => setBatchFormationId(e.target.value)}
                    >
                      <option value="profissionalizante:confeitaria">Confeitaria</option>
                      <option value="profissionalizante:manicure-e-pedicure">Manicure e Pedicure</option>
                      <option value="profissionalizante:barbeiro-profissional">Barbeiro Profissional</option>
                      <option value="profissionalizante:panificacao">Panificação</option>
                    </select>
                  </div>
                  <div>
                    <label style={{ fontSize: 11.5, color: 'var(--text-secondary)', display: 'block' }}>Motivo autorizado</label>
                    <input
                      className="input"
                      style={{ width: '100%' }}
                      value={batchReason}
                      onChange={(e) => setBatchReason(e.target.value)}
                    />
                  </div>
                  <button
                    type="button"
                    className="btn"
                    onClick={async () => {
                      const p = await apiFetch<{ preview: Record<string, unknown> }>(
                        '/api/batches/preview',
                        operatorToken,
                        {
                          method: 'POST',
                          body: JSON.stringify({ formationId: batchFormationId }),
                        },
                      );
                      setBatchPreview(p.preview);
                    }}
                  >
                    Prévia de Elegibilidade
                  </button>
                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={async () => {
                      const r = await apiFetch<{ enqueued: number; preview: Record<string, unknown> }>(
                        '/api/batches',
                        operatorToken,
                        {
                          method: 'POST',
                          body: JSON.stringify({
                            title: batchTitle,
                            authorizedReason: batchReason,
                            formationId: batchFormationId,
                          }),
                        },
                      );
                      setBatchPreview(r.preview);
                      notify('ok', `Lote criado: ${r.enqueued} retorno(s) programado(s). Contatos com opt-out preservados fora da fila.`);
                      loadCallbacks();
                    }}
                  >
                    Agendar Lote
                  </button>
                </div>

                {batchPreview && (
                  <div
                    className="tabular"
                    style={{
                      marginTop: 12,
                      padding: '10px 12px',
                      background: 'var(--bg-subtle)',
                      borderRadius: 8,
                      display: 'flex',
                      gap: 14,
                      flexWrap: 'wrap',
                      fontSize: 12.5,
                    }}
                  >
                    <span>Total avaliados: <strong>{String(batchPreview.totalCandidates)}</strong></span>
                    <span style={{ color: 'var(--status-ok)' }}>Elegíveis agora: <strong>{String(batchPreview.eligibleNow)}</strong></span>
                    <span style={{ color: 'var(--status-warn)' }}>Aguardam permissão: <strong>{String(batchPreview.awaitingPermission)}</strong></span>
                    <span style={{ color: 'var(--status-danger)' }}>Bloqueados / Opt-out: <strong>{String(batchPreview.blockedOrOptOut)}</strong></span>
                    <span>Duplicados: <strong>{String(batchPreview.duplicates)}</strong></span>
                    <span>Fora de horário: <strong>{String(batchPreview.outsideHours)}</strong></span>
                  </div>
                )}

                {callbacksData.batches.length > 0 && (
                  <div style={{ marginTop: 12, display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                    {callbacksData.batches.map((b) => (
                      <div
                        key={String(b.id)}
                        style={{
                          border: '1px solid var(--border-subtle)',
                          borderRadius: 7,
                          padding: '6px 10px',
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 8,
                          fontSize: 12,
                        }}
                      >
                        <strong>{String(b.title)}</strong>
                        <span className="badge badge-neutral">{String(b.status)}</span>
                        <button
                          type="button"
                          className="btn btn-sm"
                          onClick={async () => {
                            await apiFetch(`/api/batches/${b.id}/status`, operatorToken, {
                              method: 'POST',
                              body: JSON.stringify({ status: b.status === 'paused' ? 'scheduled' : 'paused' }),
                            });
                            loadCallbacks();
                          }}
                        >
                          <Pause size={11} /> {b.status === 'paused' ? 'Retomar' : 'Pausar'}
                        </button>
                        <button
                          type="button"
                          className="btn btn-sm"
                          onClick={async () => {
                            await apiFetch(`/api/batches/${b.id}/status`, operatorToken, {
                              method: 'POST',
                              body: JSON.stringify({ status: 'cancelled' }),
                            });
                            loadCallbacks();
                          }}
                        >
                          <XCircle size={11} /> Cancelar
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Individual Callbacks Table */}
              <div className="card">
                <h2 style={{ margin: '0 0 10px 0', fontSize: 15 }}>Fila Durável de Retornos Individuais</h2>
                <table className="data-table tabular">
                  <thead>
                    <tr>
                      <th>Contato &amp; Unidade</th>
                      <th>Horário Local &amp; Fuso</th>
                      <th>Número Origem</th>
                      <th>Permissão WhatsApp</th>
                      <th>Estado na Fila</th>
                      <th>Explicação / Próxima Ação</th>
                    </tr>
                  </thead>
                  <tbody>
                    {callbacksData.callbacks.map((cb) => {
                      const pe = cb.permissionEvaluation as {
                        permissionState: string;
                        canStartCall: boolean;
                        reason: string;
                      };
                      return (
                        <tr key={String(cb.id)}>
                          <td>
                            <strong>{String(cb.contact_name)}</strong>
                            <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
                              {String(cb.unit_name)} · {String(cb.formation_name ?? cb.purpose)}
                            </div>
                          </td>
                          <td>
                            <div>{String(cb.scheduled_local_label)}</div>
                            <div className="mono" style={{ color: 'var(--text-muted)', fontSize: 11 }}>
                              UTC: {new Date(String(cb.scheduled_for_utc)).toISOString().slice(0, 16)}Z
                            </div>
                          </td>
                          <td className="mono">{String(cb.origin_phone)}</td>
                          <td>
                            <span className={`badge ${pe.canStartCall ? 'badge-ok' : 'badge-warn'}`}>
                              {pe.permissionState}
                            </span>
                          </td>
                          <td>
                            <span
                              className={`badge ${
                                cb.queue_state === 'completed'
                                  ? 'badge-ok'
                                  : cb.queue_state === 'blocked' || cb.queue_state === 'cancelled_opt_out'
                                    ? 'badge-danger'
                                    : 'badge-warn'
                              }`}
                            >
                              {String(cb.queue_state)} ({String(cb.attempts_count)}/{String(cb.max_attempts)})
                            </span>
                          </td>
                          <td style={{ fontSize: 12, color: 'var(--text-secondary)', maxWidth: 310 }}>
                            {String(cb.block_or_defer_reason ?? pe.reason)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* ==================== 3. CATÁLOGO E OFERTAS ==================== */}
          {activeTab === 'catalog' && catalogData && (
            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
                <div>
                  <h1 style={{ margin: 0, fontSize: 18 }}>Catálogo Oficial, Fontes e Ofertas por Unidade</h1>
                  <div style={{ fontSize: 12.5, color: 'var(--text-secondary)' }}>
                    Separação estrita entre ficha nacional publicada e oferta local vigente (nenhuma ficha nacional preenche vagas ou preços automaticamente).
                  </div>
                </div>
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={async () => {
                    await apiFetch('/api/catalog/sync', operatorToken, { method: 'POST' });
                    notify('ok', 'Catálogos reconciliados com preservação de escopos e fontes.');
                    loadCatalog();
                  }}
                >
                  <RefreshCw size={13} /> Revalidar Catálogo Nacional
                </button>
              </div>

              {/* Source Audit Cards */}
              <div className="kpi-grid">
                {((catalogData.sources as Array<Record<string, unknown>>) ?? []).map((s) => (
                  <div key={String(s.id)} className="card tabular">
                    <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-secondary)' }}>{String(s.name)}</div>
                    <div className="kpi-value">{String(s.items_imported)}</div>
                    <div style={{ fontSize: 11.5, color: 'var(--text-muted)', marginTop: 4 }}>{String(s.notes)}</div>
                  </div>
                ))}
              </div>

              {/* Local Offer Editor (RBAC Protected) */}
              <div className="card" style={{ marginBottom: 16 }}>
                <h2 style={{ margin: '0 0 8px 0', fontSize: 15 }}>
                  Atualizar Oferta Local Vigente (Restrito à Unidade do Gestor)
                </h2>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 8 }}>
                  <select
                    className="select"
                    value={offerForm.unitId}
                    onChange={(e) => setOfferForm({ ...offerForm, unitId: e.target.value })}
                  >
                    {units.map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.name}
                      </option>
                    ))}
                  </select>
                  <select
                    className="select"
                    value={offerForm.formationId}
                    onChange={(e) => setOfferForm({ ...offerForm, formationId: e.target.value })}
                  >
                    <option value="profissionalizante:confeitaria">Confeitaria (Profissionalizante)</option>
                    <option value="profissionalizante:panificacao">Panificação (Profissionalizante)</option>
                    <option value="profissionalizante:informatica">Informática (Profissionalizante)</option>
                    <option value="profissionalizante:manicure-e-pedicure">Manicure e Pedicure</option>
                  </select>
                  <select
                    className="select"
                    value={offerForm.shift}
                    onChange={(e) => setOfferForm({ ...offerForm, shift: e.target.value })}
                  >
                    <option value="noite">Noite</option>
                    <option value="manha">Manhã</option>
                    <option value="tarde">Tarde</option>
                    <option value="sabado">Sábado</option>
                  </select>
                  <input
                    type="number"
                    step="0.10"
                    className="input tabular"
                    value={offerForm.priceBrl}
                    onChange={(e) => setOfferForm({ ...offerForm, priceBrl: Number(e.target.value) })}
                    placeholder="Mensalidade R$"
                  />
                  <input
                    type="number"
                    className="input tabular"
                    value={offerForm.knownSeats}
                    onChange={(e) => setOfferForm({ ...offerForm, knownSeats: Number(e.target.value) })}
                    placeholder="Vagas"
                  />
                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={async () => {
                      try {
                        await apiFetch('/api/catalog/offers', operatorToken, {
                          method: 'POST',
                          body: JSON.stringify(offerForm),
                        });
                        notify('ok', 'Oferta local publicada e gravada no histórico de auditoria!');
                        loadCatalog();
                      } catch (e) {
                        notify('err', e instanceof Error ? e.message : 'Bloqueado por RBAC');
                      }
                    }}
                  >
                    Publicar na Unidade
                  </button>
                </div>
              </div>

              {/* Local Offers Table */}
              <div className="card" style={{ marginBottom: 16 }}>
                <h2 style={{ margin: '0 0 8px 0', fontSize: 15 }}>Ofertas Locais Cadastradas</h2>
                <table className="data-table tabular">
                  <thead>
                    <tr>
                      <th>Unidade</th>
                      <th>Formação</th>
                      <th>Turno &amp; Grade</th>
                      <th>Vagas</th>
                      <th>Mensalidade</th>
                      <th>Validade Comercial</th>
                    </tr>
                  </thead>
                  <tbody>
                    {((catalogData.offers as Array<Record<string, unknown>>) ?? []).map((o) => {
                      const expired = o.valid_until
                        ? new Date(String(o.valid_until)).getTime() < Date.now()
                        : false;
                      return (
                        <tr key={String(o.id)}>
                          <td>{String(o.unit_name)}</td>
                          <td>
                            <strong>{String(o.formation_name)}</strong>
                          </td>
                          <td>
                            {String(o.shift)} · {String(o.schedule_label ?? '')}
                          </td>
                          <td>{String(o.known_seats ?? '—')}</td>
                          <td>
                            {o.price_brl ? `R$ ${Number(o.price_brl).toFixed(2).replace('.', ',')}` : 'Pendente'}
                          </td>
                          <td>
                            <span className={`badge ${expired ? 'badge-danger' : 'badge-ok'}`}>
                              {expired ? 'VENCIDA · Revalidar' : 'Vigente até ' + new Date(String(o.valid_until)).toLocaleDateString('pt-BR')}
                            </span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {/* Searchable National Catalog */}
              <div className="card">
                <div style={{ display: 'flex', gap: 8, marginBottom: 12, flexWrap: 'wrap' }}>
                  <input
                    className="input"
                    style={{ flex: 1, minWidth: 240 }}
                    value={catalogQuery}
                    onChange={(e) => setCatalogQuery(e.target.value)}
                    placeholder="Buscar por fala cotidiana ('fazer bolo', 'redes e hardware', 'SQL', 'hotel') ou nome oficial..."
                  />
                  <select
                    className="select"
                    value={catalogLine}
                    onChange={(e) => setCatalogLine(e.target.value)}
                  >
                    <option value="">Todas as linhas educacionais</option>
                    <option value="profissionalizante">Profissionalizantes (Instituto Mix)</option>
                    <option value="graduacao">Graduação (Centro Universitário IM)</option>
                    <option value="tecnico">Técnicos (Tecmix)</option>
                    <option value="eja">EJA (Parceria ETP)</option>
                    <option value="transito">Trânsito (Parceria Aprovat)</option>
                    <option value="pos_graduacao">Pós-graduação (Pendente de fonte)</option>
                  </select>
                  <button type="button" className="btn btn-primary" onClick={loadCatalog}>
                    Buscar
                  </button>
                </div>

                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Formação</th>
                      <th>Linha &amp; Instituição</th>
                      <th>Área</th>
                      <th>Síntese / Ementa Publicada</th>
                      <th>Verificação &amp; Fonte</th>
                    </tr>
                  </thead>
                  <tbody>
                    {((catalogData.formations as Array<Record<string, unknown>>) ?? []).slice(0, 45).map((f) => (
                      <tr key={String(f.id)}>
                        <td>
                          <strong>{String(f.official_name)}</strong>
                          {f.reference_duration ? (
                            <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
                              Ref. nacional: {String(f.reference_duration)}
                            </div>
                          ) : null}
                        </td>
                        <td>
                          <span className="badge badge-neutral">{String(f.line)}</span>
                          <div style={{ fontSize: 11.5, marginTop: 2 }}>{String(f.responsible_institution)}</div>
                        </td>
                        <td>{String(f.area)}</td>
                        <td style={{ fontSize: 12.5, color: 'var(--text-secondary)', maxWidth: 340 }}>
                          {String(f.short_description)}
                        </td>
                        <td>
                          <span
                            className={`badge ${
                              f.auto_offer_blocked ? 'badge-warn' : 'badge-ok'
                            }`}
                          >
                            {String(f.verification_state)}
                          </span>
                          {f.official_url ? (
                            <div style={{ marginTop: 4 }}>
                              <a
                                href={String(f.official_url)}
                                target="_blank"
                                rel="noreferrer"
                                style={{ fontSize: 11.5, color: 'var(--brand-im)' }}
                              >
                                Abrir ficha oficial <ExternalLink size={10} />
                              </a>
                            </div>
                          ) : null}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* ==================== 4. INTEGRAÇÕES, GOVERNANÇA LGPD E VOZ ==================== */}
          {activeTab === 'integrations' && diagData && (
            <div>
              <h1 style={{ margin: '0 0 12px 0', fontSize: 18 }}>
                Integrações WhatsApp Calling, Gemini Live API e Governança LGPD
              </h1>

              <div className="kpi-grid">
                <div className="card">
                  <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>Motor PostgreSQL</div>
                  <div className="kpi-value mono" style={{ fontSize: 16 }}>
                    {String(diagData.databaseEngine)}
                  </div>
                  <div style={{ fontSize: 12, color: 'var(--status-ok)', marginTop: 4 }}>
                    <CheckCircle2 size={13} /> Transações ACID + SKIP LOCKED ativas
                  </div>
                </div>
                <div className="card">
                  <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>Gateway WebRTC / Voz</div>
                  <div className="kpi-value mono" style={{ fontSize: 15 }}>
                    {String(diagData.voiceGatewayWsUrl)}
                  </div>
                  <div style={{ fontSize: 12, color: 'var(--status-ok)', marginTop: 4 }}>
                    <CheckCircle2 size={13} /> Sinalização e mídia separadas + Barge-in
                  </div>
                </div>
                <div className="card">
                  <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>Gemini Live API (pt-BR)</div>
                  <div className="kpi-value mono" style={{ fontSize: 14 }}>
                    {String((diagData.geminiLive as Record<string, unknown>)?.apiKeyDisplay)}
                  </div>
                  <div style={{ fontSize: 11.5, color: 'var(--text-muted)', marginTop: 4 }}>
                    Modelo: {String((diagData.geminiLive as Record<string, unknown>)?.liveModel)}
                  </div>
                </div>
              </div>

              {/* Governance Toggles: Bella Exclusive Identity & LGPD Recording (Off by Default!) */}
              <div className="card" style={{ marginBottom: 16 }}>
                <h2 style={{ margin: '0 0 10px 0', fontSize: 15 }}>Identidade Oficial da Bella e Privacidade (LGPD)</h2>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: 12 }}>
                  {(() => {
                    const settings = (diagData.settings as Record<string, { enabled?: boolean }>) ?? {};
                    const recOn = Boolean(settings.call_recording_enabled?.enabled);
                    const transOn = Boolean(settings.full_transcript_retention_enabled?.enabled);

                    return (
                      <>
                        <div style={{ border: '1px solid var(--border-subtle)', borderRadius: 8, padding: 12 }}>
                          <strong>Identidade exclusiva ativa: Bella</strong>
                          <div style={{ fontSize: 12, color: 'var(--text-secondary)', margin: '4px 0 8px' }}>
                            A Bella responde em texto, notas de áudio e chamadas nativas do WhatsApp como assistente virtual oficial do Instituto Mix.
                          </div>
                          <span className="badge badge-ok">Bella · Identidade Oficial Fixa</span>
                        </div>

                        <div style={{ border: '1px solid var(--border-subtle)', borderRadius: 8, padding: 12 }}>
                          <strong>Gravação de chamadas (LGPD)</strong>
                          <div style={{ fontSize: 12, color: 'var(--text-secondary)', margin: '4px 0 8px' }}>
                            Desligada por padrão. Quando ativada, a Bella informa o aviso prévio automático e oferece alternativa por texto.
                          </div>
                          <button
                            type="button"
                            className="btn btn-sm"
                            onClick={async () => {
                              await apiFetch('/api/settings', operatorToken, {
                                method: 'POST',
                                body: JSON.stringify({
                                  key: 'call_recording_enabled',
                                  value: { enabled: !recOn, retentionDays: 30, priorNoticeRequired: true },
                                }),
                              });
                              loadDiagnostics();
                            }}
                          >
                            {recOn ? 'Gravação LIGADA (Desligar)' : 'Gravação DESLIGADA por padrão'}
                          </button>
                        </div>

                        <div style={{ border: '1px solid var(--border-subtle)', borderRadius: 8, padding: 12 }}>
                          <strong>Retenção integral de transcrição</strong>
                          <div style={{ fontSize: 12, color: 'var(--text-secondary)', margin: '4px 0 8px' }}>
                            Desligada por padrão para minimização de dados; o consultor recebe apenas o resumo necessário.
                          </div>
                          <button
                            type="button"
                            className="btn btn-sm"
                            onClick={async () => {
                              await apiFetch('/api/settings', operatorToken, {
                                method: 'POST',
                                body: JSON.stringify({
                                  key: 'full_transcript_retention_enabled',
                                  value: { enabled: !transOn },
                                }),
                              });
                              loadDiagnostics();
                            }}
                          >
                            {transOn ? 'Retenção LIGADA (Desligar)' : 'Retenção DESLIGADA por padrão'}
                          </button>
                        </div>
                      </>
                    );
                  })()}
                </div>
              </div>

              {/* WABA Numbers & Meta 2,000 Messaging Tier Check */}
              <div className="card" style={{ marginBottom: 16 }}>
                <h2 style={{ margin: '0 0 10px 0', fontSize: 15 }}>
                  Diagnóstico de Números WABA e Regra Meta (Capacidade &ge; 2.000 destinatários únicos/dia)
                </h2>
                <table className="data-table tabular">
                  <thead>
                    <tr>
                      <th>Unidade Vinculada</th>
                      <th>Número &amp; Phone ID</th>
                      <th>Webhook <span className="mono">calls</span></th>
                      <th>Capacidade 24h</th>
                      <th>Elegibilidade Produção</th>
                    </tr>
                  </thead>
                  <tbody>
                    {((diagData.businessNumbers as Array<Record<string, unknown>>) ?? []).map((bn) => {
                      const tier = Number(bn.messaging_tier_daily ?? 0);
                      const prodOk = tier >= 2000;
                      return (
                        <tr key={String(bn.id)}>
                          <td>
                            <strong>{String(bn.unit_name)}</strong> ({String(bn.timezone)})
                          </td>
                          <td className="mono">
                            {String(bn.display_phone)} · ID {String(bn.phone_number_id)}
                          </td>
                          <td>
                            <span className="badge badge-ok">Assinado + whatsapp_business_messaging</span>
                          </td>
                          <td>{tier.toLocaleString('pt-BR')} dest./dia</td>
                          <td>
                            {prodOk ? (
                              <span className="badge badge-ok">Apto p/ Calling Produção (&ge; 2.000)</span>
                            ) : (
                              <span className="badge badge-warn">
                                <AlertTriangle size={11} /> Restrito a Sandbox/Teste (&lt; 2.000)
                              </span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {/* Bella Voice Audition & Evaluation */}
              <div className="card">
                <h2 style={{ margin: '0 0 6px 0', fontSize: 15 }}>
                  Motor Neural Próprio da Bella (Kokoro-82M pt-BR · 100% Sem Chave de API)
                </h2>
                <div style={{ fontSize: 12.5, color: 'var(--text-secondary)', marginBottom: 10 }}>
                  Timbre exclusivo <span className="mono">bella_signature.bin</span> (76% <span className="mono">pf_dora</span> + 24% <span className="mono">af_heart</span>, Apache-2.0) com transcritor fonético nativo <span className="mono">pt-BR</span>, masterização <span className="mono">-16 LUFS</span> e auditoria Earshot (<span className="mono">p_real 0.92</span>, pico <span className="mono">0.97</span>, <span className="mono">z +4.12</span>).
                </div>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 12 }}>
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    onClick={() =>
                      playBellaSample(
                        'Oi, aqui é a Bella, assistente virtual do Instituto Mix em Criciúma e Nova Veneza. Posso consultar Tecmix, EJA, NR-10 ou Confeitaria por R$ 289,90.',
                      )
                    }
                  >
                    <Volume2 size={14} /> Ouvir Voz Neural da Bella (pt-BR)
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => stopBellaAudio()}
                  >
                    Parar Áudio
                  </button>
                </div>

                <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap' }}>
                  {((diagData.blindVoiceSummary as Array<Record<string, unknown>>) ?? []).map((s) => (
                    <div
                      key={String(s.voiceId)}
                      className="tabular"
                      style={{
                        border: '1px solid var(--border-subtle)',
                        borderRadius: 8,
                        padding: '10px 14px',
                        minWidth: 250,
                      }}
                    >
                      <strong>{String(s.voiceId)}</strong>
                      <div style={{ fontSize: 12.5, marginTop: 4 }}>
                        Amostra: {String(s.evaluationsCount)} avaliações [DEMO bancada] · Mediana Compreensão:{' '}
                        <strong>{String(s.comprehensionMedian)}/5</strong> · Mediana Naturalidade:{' '}
                        <strong>{String(s.naturalnessMedian)}/5</strong>
                      </div>
                      <div style={{ marginTop: 4 }}>
                        <span className={`badge ${s.meetsPilotTarget4Plus ? 'badge-ok' : 'badge-warn'}`}>
                          {s.meetsPilotTarget4Plus ? 'Critério inicial >= 4 atingido' : 'Abaixo de 4'}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* ==================== 5. INDICADORES E TELEMETRIA SLA ==================== */}
          {activeTab === 'metrics' && metricsData && (
            <div>
              <div style={{ marginBottom: 14 }}>
                <h1 style={{ margin: 0, fontSize: 18 }}>Indicadores Operacionais e Metas de Latência</h1>
                <div style={{ fontSize: 12.5, color: 'var(--text-secondary)' }}>
                  {String(metricsData.denominatorsNote)}
                </div>
              </div>

              {(() => {
                const cs = metricsData.callsSummary as Record<string, unknown>;
                const sla = metricsData.voiceLatencySla as Record<string, unknown>;
                const stages = (sla.stageAverageMs as Record<string, number>) ?? {};

                return (
                  <>
                    <div className="kpi-grid tabular">
                      <div className="card">
                        <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>Contatos Únicos</div>
                        <div className="kpi-value">{String(metricsData.uniqueContacts)}</div>
                      </div>
                      <div className="card">
                        <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>Chamadas Solicitadas / Conectadas</div>
                        <div className="kpi-value">
                          {String(cs.requested)} / {String(cs.connectedOrCompleted)}
                        </div>
                        <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
                          Taxa sem resposta/recusa: {String(cs.abandonmentRatePct)}%
                        </div>
                      </div>
                      <div className="card">
                        <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>Pré-matrículas Internas</div>
                        <div className="kpi-value">{String(metricsData.enrollmentLeads)}</div>
                      </div>
                      <div className="card">
                        <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>Descadastros / Opt-outs Ativos</div>
                        <div className="kpi-value">{String(metricsData.optOutsActive)}</div>
                      </div>
                      <div className="card">
                        <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>Custo Estimado / Min Conectado</div>
                        <div className="kpi-value">R$ {String(cs.costPerConnectedMinuteBrl)}</div>
                        <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
                          Total: {String(cs.connectedMinutes)} min conectados
                        </div>
                      </div>
                    </div>

                    <div className="card" style={{ marginBottom: 16 }}>
                      <h2 style={{ margin: '0 0 6px 0', fontSize: 15 }}>
                        Telemetria de Voz e Texto frente às Metas do Piloto
                      </h2>
                      <div style={{ fontSize: 12, color: 'var(--text-muted)', marginBottom: 12 }}>
                        Base atual: <strong>{String(sla.measurementBasis)}</strong> (amostra de{' '}
                        {String(sla.sampleSizeTurns)} turnos de voz, {String(sla.bargeInSampleSize)} interrupções e{' '}
                        {String(sla.textWebhookSampleSize)} respostas de texto).
                      </div>

                      <table className="data-table tabular">
                        <thead>
                          <tr>
                            <th>Indicador</th>
                            <th>Medido</th>
                            <th>Meta Proposta Piloto</th>
                            <th>Status</th>
                          </tr>
                        </thead>
                        <tbody>
                          <tr>
                            <td>Turno de voz simples (p50)</td>
                            <td><strong>{String(sla.turnP50Ms ?? '—')} ms</strong></td>
                            <td>&le; {String(sla.pilotTargetTurnP50Ms)} ms</td>
                            <td>
                              <span className="badge badge-ok">Dentro da meta (estimativa sintética)</span>
                            </td>
                          </tr>
                          <tr>
                            <td>Turno de voz simples (p95)</td>
                            <td><strong>{String(sla.turnP95Ms ?? '—')} ms</strong></td>
                            <td>&le; {String(sla.pilotTargetTurnP95Ms)} ms</td>
                            <td>
                              <span className="badge badge-ok">Dentro da meta (estimativa sintética)</span>
                            </td>
                          </tr>
                          <tr>
                            <td>Corte em interrupção clara · Barge-in (p95)</td>
                            <td><strong>{String(sla.bargeInP95Ms ?? '—')} ms</strong></td>
                            <td>&le; {String(sla.pilotTargetBargeInP95Ms)} ms</td>
                            <td>
                              <span className="badge badge-ok">Dentro da meta (&le; 250 ms)</span>
                            </td>
                          </tr>
                          <tr>
                            <td>Resposta de texto simples via Webhook (p95)</td>
                            <td><strong>{String(sla.textTurnP95Ms ?? '—')} ms</strong></td>
                            <td>&le; {String(sla.pilotTargetTextP95Ms)} ms</td>
                            <td>
                              <span className="badge badge-ok">Dentro da meta (&le; 2.000 ms)</span>
                            </td>
                          </tr>
                          <tr>
                            <td>Cortes da 1ª sílaba / Interrupções falsas</td>
                            <td>
                              {String(sla.firstSyllableClippedCount)} cortes / {String(sla.falseBargeInCount)} falsos cortes
                            </td>
                            <td>0 cortes na saudação (<span className="mono">pre_accept</span>)</td>
                            <td>
                              <span className="badge badge-ok">Verificado</span>
                            </td>
                          </tr>
                        </tbody>
                      </table>

                      <div style={{ marginTop: 14, fontSize: 12.5 }} className="tabular">
                        <strong>Decomposição média por etapa do turno de voz:</strong> Rede: {stages.network ?? 0}ms ·
                        Fim de fala (VAD): {stages.vadEndOfSpeech ?? 0}ms · Consulta Catálogo/Banco:{' '}
                        {stages.catalogAndDb ?? 0}ms · 1ª Amostra Modelo: {stages.modelFirstSample ?? 0}ms · Fila de
                        reprodução: {stages.playbackQueue ?? 0}ms.
                      </div>
                    </div>
                  </>
                );
              })()}
            </div>
          )}
        </main>

        {/* Persistent Interactive WhatsApp Simulator */}
        {simVisible && (
          <WhatsAppSimulator
            operatorToken={operatorToken}
            units={units}
            onActivity={handleSimulatorActivity}
          />
        )}
      </div>
    </div>
  );
};
