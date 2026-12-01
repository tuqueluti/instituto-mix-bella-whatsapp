-- Central de Atendimento Instituto Mix - PostgreSQL Schema v1
-- Segue diretrizes PostgreSQL: timestamptz, bigint identity, text, numeric(10,2), jsonb, FK indexes e partial indexes para filas.

create table if not exists schema_migrations (
  version text primary key,
  applied_at timestamptz not null default now()
);

create table if not exists system_settings (
  key text primary key,
  value jsonb not null,
  updated_at timestamptz not null default now()
);

create table if not exists units (
  id text primary key,
  name text not null,
  city text not null,
  state text not null,
  neighborhood text not null,
  address text not null,
  timezone text not null default 'America/Sao_Paulo',
  opening_hours jsonb not null default '{"start":"08:00","end":"20:00","saturday_end":"13:00"}'::jsonb,
  is_demo boolean not null default true,
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create index if not exists idx_units_city_lower on units (lower(city), state);

create table if not exists business_numbers (
  id text primary key,
  phone_number_id text not null unique,
  waba_id text not null,
  display_phone text not null,
  unit_id text references units(id) on delete set null,
  calling_enabled boolean not null default true,
  inbound_enabled boolean not null default true,
  outbound_enabled boolean not null default true,
  messaging_tier_daily int not null default 2000,
  webhook_subscribed_calls boolean not null default true,
  whatsapp_messaging_permission boolean not null default true,
  graph_version text not null default 'v22.0',
  region_eligible boolean not null default true,
  environment text not null default 'demo' check (environment in ('demo', 'homologation', 'production')),
  is_demo boolean not null default true,
  diagnostics jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists idx_business_numbers_unit_id on business_numbers (unit_id);

create table if not exists operators (
  id text primary key,
  name text not null,
  email text not null unique,
  role text not null check (role in ('consultor_unidade', 'gestor_local', 'supervisao_rede', 'privacidade_dpo')),
  unit_id text references units(id) on delete set null,
  api_token text not null unique,
  online_for_live_transfer boolean not null default false,
  is_demo boolean not null default true,
  created_at timestamptz not null default now()
);

create index if not exists idx_operators_unit_id on operators (unit_id);

create table if not exists catalog_sources (
  id text primary key,
  name text not null,
  url text not null,
  source_kind text not null,
  items_found int not null default 0,
  items_imported int not null default 0,
  items_without_ficha int not null default 0,
  redirected_links int not null default 0,
  errors_count int not null default 0,
  last_verified_at timestamptz not null default now(),
  status text not null default 'verified',
  notes text
);

create table if not exists formations (
  id text primary key,
  official_name text not null,
  slug text not null,
  aliases jsonb not null default '[]'::jsonb,
  line text not null check (line in ('profissionalizante', 'graduacao', 'tecnico', 'eja', 'transito', 'complementar', 'pos_graduacao')),
  area text not null,
  short_description text not null,
  published_syllabus jsonb not null default '[]'::jsonb,
  prerequisites text,
  modality text,
  reference_duration text,
  responsible_institution text not null,
  geographic_scope text not null default 'nacional_sujeito_a_oferta_local',
  official_url text,
  verification_state text not null,
  source_listing text not null,
  consulted_at date not null default '2026-12-01',
  editorial_state text not null default 'published' check (editorial_state in ('published', 'pending_review', 'historical_blocked', 'pending_source')),
  historical_note text,
  auto_offer_blocked boolean not null default false,
  updated_at timestamptz not null default now()
);

create index if not exists idx_formations_line_area on formations (line, area);
create index if not exists idx_formations_name_lower on formations (lower(official_name));

create table if not exists partners (
  id text primary key,
  name text not null,
  relationship text not null,
  official_url text not null,
  scope_notes text not null,
  editorial_state text not null default 'published'
);

create table if not exists programs_and_channels (
  id text primary key,
  name text not null,
  aliases jsonb not null default '[]'::jsonb,
  entry_kind text not null check (entry_kind in ('beneficio', 'campanha', 'canal_servico', 'metodologia', 'expansao', 'empresarial')),
  partner_id text references partners(id) on delete set null,
  official_url text not null,
  usage_notes text not null,
  historical_requires_validation boolean not null default false,
  auto_offer_blocked boolean not null default false,
  consulted_at date not null default '2026-12-01',
  editorial_state text not null default 'published'
);

create index if not exists idx_programs_partner_id on programs_and_channels (partner_id);

create table if not exists local_offers (
  id text primary key,
  unit_id text not null references units(id) on delete cascade,
  formation_id text not null references formations(id) on delete cascade,
  shift text check (shift in ('manha', 'tarde', 'noite', 'sabado', 'flexivel')),
  start_date date,
  schedule_label text,
  modality_effective text,
  workload_hours int,
  availability_status text not null default 'open' check (availability_status in ('open', 'waitlist', 'pending_schedule', 'unavailable')),
  known_seats int,
  price_brl numeric(10,2),
  installment_label text,
  currency text not null default 'BRL',
  scholarship_or_conditions text,
  valid_until timestamptz,
  updated_by_operator_id text references operators(id) on delete set null,
  is_demo boolean not null default true,
  updated_at timestamptz not null default now()
);

create index if not exists idx_local_offers_unit_formation on local_offers (unit_id, formation_id);
create index if not exists idx_local_offers_formation on local_offers (formation_id);

create table if not exists catalog_revisions (
  id bigint generated always as identity primary key,
  entity_type text not null,
  entity_id text not null,
  unit_id text references units(id) on delete set null,
  change_kind text not null,
  diff_payload jsonb not null,
  requires_scope_review boolean not null default false,
  review_status text not null default 'approved' check (review_status in ('pending_review', 'approved', 'rejected')),
  reason text,
  created_by_operator_id text references operators(id) on delete set null,
  reviewed_by_operator_id text references operators(id) on delete set null,
  created_at timestamptz not null default now()
);

create index if not exists idx_catalog_revisions_review on catalog_revisions (review_status, created_at desc);

create table if not exists contacts (
  id text primary key,
  wa_id text,
  bsuid text,
  phone_e164 text,
  display_name text,
  preferred_city text,
  preferred_state text,
  is_shared_number boolean not null default false,
  is_minor boolean not null default false,
  lgpd_legal_basis text not null default 'procedimento_preliminar_a_pedido_do_titular',
  is_demo boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (wa_id),
  unique (bsuid)
);

create table if not exists contact_unit_links (
  id bigint generated always as identity primary key,
  contact_id text not null references contacts(id) on delete cascade,
  unit_id text not null references units(id) on delete cascade,
  business_number_id text not null references business_numbers(id) on delete cascade,
  origin text not null,
  last_customer_message_at timestamptz,
  authorized_scope boolean not null default true,
  created_at timestamptz not null default now(),
  unique (contact_id, unit_id, business_number_id)
);

create index if not exists idx_contact_unit_links_unit on contact_unit_links (unit_id, contact_id);

create table if not exists contact_preferences (
  id bigint generated always as identity primary key,
  contact_id text not null references contacts(id) on delete cascade,
  unit_id text references units(id) on delete cascade,
  business_number_id text not null references business_numbers(id) on delete cascade,
  scope text not null check (scope in ('no_calls', 'no_promotional', 'stop_all', 'recording_opt_in')),
  active boolean not null default true,
  source text not null,
  immutable_against_import boolean not null default true,
  updated_at timestamptz not null default now(),
  unique (contact_id, business_number_id, scope)
);

create index if not exists idx_contact_preferences_lookup on contact_preferences (contact_id, business_number_id) where active = true;

create table if not exists call_permissions (
  id text primary key,
  business_number_id text not null references business_numbers(id) on delete cascade,
  contact_id text not null references contacts(id) on delete cascade,
  state text not null check (state in ('none', 'pending_request', 'temporary', 'permanent', 'rejected', 'expired', 'revoked')),
  purpose text not null default 'atendimento_solicitado',
  granted_at timestamptz,
  expires_at timestamptz,
  requests_last_24h int not null default 0,
  requests_last_7d int not null default 0,
  last_requested_at timestamptz,
  last_connected_call_at timestamptz,
  provenance text not null,
  updated_at timestamptz not null default now(),
  unique (business_number_id, contact_id)
);

create index if not exists idx_call_permissions_active on call_permissions (business_number_id, contact_id)
  where state in ('temporary', 'permanent', 'pending_request');

create table if not exists permission_events (
  id bigint generated always as identity primary key,
  permission_id text not null references call_permissions(id) on delete cascade,
  business_number_id text not null,
  contact_id text not null,
  previous_state text not null,
  new_state text not null,
  channel_mechanism text not null,
  reason text not null,
  event_dedup_key text unique,
  created_at timestamptz not null default now()
);

create index if not exists idx_permission_events_perm on permission_events (permission_id, created_at desc);

create table if not exists conversations (
  id text primary key,
  contact_id text not null references contacts(id) on delete cascade,
  unit_id text references units(id) on delete set null,
  business_number_id text not null references business_numbers(id) on delete cascade,
  assigned_operator_id text references operators(id) on delete set null,
  handler_mode text not null default 'bot' check (handler_mode in ('bot', 'human')),
  status text not null default 'open' check (status in ('open', 'pending_human', 'pending_unit_confirmation', 'resolved', 'closed')),
  interest_formation_id text references formations(id) on delete set null,
  secondary_formation_id text references formations(id) on delete set null,
  preferred_shift text,
  preferred_city text,
  open_question text,
  last_commitment text,
  handoff_summary text,
  context_json jsonb not null default '{}'::jsonb,
  is_demo boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_conversations_unit_status on conversations (unit_id, status, updated_at desc);
create index if not exists idx_conversations_contact_number on conversations (contact_id, business_number_id);

create table if not exists messages (
  id text primary key,
  conversation_id text not null references conversations(id) on delete cascade,
  direction text not null check (direction in ('inbound', 'outbound', 'system')),
  modality text not null check (modality in ('text', 'audio_note', 'voice_call_turn', 'interactive_permission', 'template', 'official_link')),
  sender_role text not null check (sender_role in ('contact', 'assistant', 'operator', 'system')),
  body text not null,
  played_body text,
  interrupted boolean not null default false,
  official_link text,
  delivery_status text not null default 'delivered' check (delivery_status in ('queued', 'sent', 'delivered', 'read', 'failed')),
  sources_json jsonb not null default '[]'::jsonb,
  latency_ms int,
  external_message_id text unique,
  created_at timestamptz not null default now()
);

create index if not exists idx_messages_conversation_created on messages (conversation_id, created_at asc);

create table if not exists callback_batches (
  id text primary key,
  unit_id text not null references units(id) on delete cascade,
  business_number_id text not null references business_numbers(id) on delete cascade,
  formation_id text references formations(id) on delete set null,
  title text not null,
  authorized_reason text not null,
  status text not null default 'draft' check (status in ('draft', 'scheduled', 'running', 'paused', 'completed', 'cancelled')),
  max_concurrency int not null default 2,
  budget_limit_brl numeric(10,2) not null default 50.00,
  spent_brl numeric(10,2) not null default 0.00,
  max_attempts int not null default 1,
  stats_preview jsonb not null default '{}'::jsonb,
  created_by_operator_id text references operators(id) on delete set null,
  is_demo boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_callback_batches_unit on callback_batches (unit_id, created_at desc);

create table if not exists callbacks (
  id text primary key,
  batch_id text references callback_batches(id) on delete set null,
  conversation_id text references conversations(id) on delete set null,
  contact_id text not null references contacts(id) on delete cascade,
  unit_id text not null references units(id) on delete cascade,
  business_number_id text not null references business_numbers(id) on delete cascade,
  formation_id text references formations(id) on delete set null,
  origin text not null,
  purpose text not null,
  local_timezone text not null default 'America/Sao_Paulo',
  scheduled_local_label text not null,
  scheduled_for_utc timestamptz not null,
  queue_state text not null check (queue_state in (
    'awaiting_permission',
    'scheduled',
    'leased',
    'completed',
    'deferred',
    'blocked',
    'cancelled_opt_out',
    'reconcile_required',
    'failed'
  )),
  block_or_defer_reason text,
  attempts_count int not null default 0,
  max_attempts int not null default 1,
  idempotency_key text not null unique,
  worker_id text,
  lease_until timestamptz,
  next_retry_at timestamptz,
  last_provider_call_id text,
  is_demo boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_callbacks_queue_ready on callbacks (scheduled_for_utc asc)
  where queue_state in ('scheduled', 'deferred', 'reconcile_required');
create index if not exists idx_callbacks_unit_state on callbacks (unit_id, queue_state, scheduled_for_utc desc);
create index if not exists idx_callbacks_contact_number on callbacks (contact_id, business_number_id);

create table if not exists calls (
  id text primary key,
  callback_id text references callbacks(id) on delete set null,
  conversation_id text references conversations(id) on delete set null,
  contact_id text not null references contacts(id) on delete cascade,
  unit_id text references units(id) on delete set null,
  business_number_id text not null references business_numbers(id) on delete cascade,
  direction text not null check (direction in ('inbound', 'outbound')),
  external_call_id text unique,
  call_state text not null check (call_state in (
    'requested',
    'ringing',
    'pre_accepted',
    'connected',
    'rejected',
    'no_answer',
    'ended',
    'failed'
  )),
  state_rank int not null default 1,
  voice_used text not null default 'bella_ptbr',
  recording_active boolean not null default false,
  end_reason text,
  duration_seconds int not null default 0,
  cost_estimate_brl numeric(10,4) not null default 0,
  telemetry_json jsonb not null default '{}'::jsonb,
  started_at timestamptz not null default now(),
  connected_at timestamptz,
  ended_at timestamptz,
  is_demo boolean not null default true,
  created_at timestamptz not null default now()
);

create index if not exists idx_calls_unit_created on calls (unit_id, created_at desc);
create index if not exists idx_calls_conversation on calls (conversation_id, created_at desc);

create table if not exists callback_attempts (
  id bigint generated always as identity primary key,
  callback_id text not null references callbacks(id) on delete cascade,
  call_id text references calls(id) on delete set null,
  attempt_number int not null,
  business_attempt_key text not null unique,
  permission_snapshot jsonb not null,
  outcome text not null,
  reason text not null,
  reconciled boolean not null default false,
  created_at timestamptz not null default now()
);

create index if not exists idx_callback_attempts_cb on callback_attempts (callback_id, attempt_number asc);

create table if not exists webhook_events (
  id bigint generated always as identity primary key,
  event_dedup_key text not null unique,
  provider text not null default 'whatsapp_cloud_api',
  signature_valid boolean not null default true,
  status text not null default 'pending' check (status in ('pending', 'processing', 'processed', 'failed')),
  payload jsonb not null,
  worker_id text,
  lease_until timestamptz,
  error_message text,
  received_at timestamptz not null default now(),
  processed_at timestamptz
);

create index if not exists idx_webhook_events_pending on webhook_events (received_at asc) where status = 'pending';

create table if not exists enrollment_leads (
  id text primary key,
  protocol text not null unique,
  conversation_id text not null references conversations(id) on delete cascade,
  contact_id text not null references contacts(id) on delete cascade,
  unit_id text references units(id) on delete set null,
  formation_id text not null references formations(id) on delete cascade,
  preferred_shift text,
  integration_mode text not null check (integration_mode in ('internal_request', 'official_portal_redirect', 'authorized_api')),
  official_portal_url text not null default 'https://institutomix.com.br/matricula-online',
  confirmed_by_contact boolean not null default true,
  notes text,
  created_at timestamptz not null default now()
);

create index if not exists idx_enrollment_leads_unit on enrollment_leads (unit_id, created_at desc);

create table if not exists voice_turn_metrics (
  id bigint generated always as identity primary key,
  call_id text not null references calls(id) on delete cascade,
  turn_index int not null,
  environment_mode text not null,
  measurement_source text not null check (measurement_source in ('server_estimate', 'synthetic_synchronized', 'lab_consented_device')),
  network_ms int not null,
  vad_eos_ms int not null,
  db_tool_ms int not null,
  model_first_sample_ms int not null,
  playback_queue_ms int not null,
  total_turn_ms int not null,
  barge_in_triggered boolean not null default false,
  barge_in_stop_ms int,
  false_barge_in boolean not null default false,
  first_syllable_clipped boolean not null default false,
  packet_loss_pct numeric(5,2) not null default 0,
  voice_id text not null,
  created_at timestamptz not null default now()
);

create index if not exists idx_voice_turn_metrics_call on voice_turn_metrics (call_id);

create table if not exists voice_blind_evaluations (
  id bigint generated always as identity primary key,
  listener_code text not null,
  presentation_order text not null,
  voice_id text not null,
  task_scenario text not null,
  comprehension_score int not null check (comprehension_score between 1 and 5),
  naturalness_score int not null check (naturalness_score between 1 and 5),
  needed_repeat_where text,
  is_demo boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists privacy_requests (
  id text primary key,
  contact_id text not null references contacts(id) on delete cascade,
  request_type text not null check (request_type in ('acesso', 'correcao', 'exclusao', 'oposicao')),
  status text not null default 'open' check (status in ('open', 'in_progress', 'completed')),
  channel text not null default 'https://institutomix.com.br/privacidade/',
  notes text,
  created_at timestamptz not null default now()
);

create table if not exists audit_logs (
  id bigint generated always as identity primary key,
  actor_type text not null,
  actor_id text not null,
  unit_id text,
  action text not null,
  entity_type text not null,
  entity_id text not null,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists idx_audit_logs_unit_created on audit_logs (unit_id, created_at desc);
