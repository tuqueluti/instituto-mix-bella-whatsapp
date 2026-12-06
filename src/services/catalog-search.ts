import { z } from 'zod';
import type { AppDatabase } from '../db/index.js';
import { INTENT_DISAMBIGUATION_RULES, slugifyPt } from '../catalog/knowledge.js';

export const SearchFormationsInputSchema = z.object({
  intentText: z.string().min(1),
  modality: z.string().optional(),
  line: z
    .enum(['profissionalizante', 'graduacao', 'tecnico', 'eja', 'transito', 'complementar', 'pos_graduacao'])
    .optional(),
  limit: z.number().int().min(1).max(10).default(5),
});

export type SearchFormationsInput = z.infer<typeof SearchFormationsInputSchema>;

export interface FormationRecord {
  id: string;
  official_name: string;
  slug: string;
  aliases: string[];
  line: string;
  area: string;
  short_description: string;
  published_syllabus: string[];
  prerequisites: string | null;
  modality: string | null;
  reference_duration: string | null;
  responsible_institution: string;
  geographic_scope: string;
  official_url: string | null;
  verification_state: string;
  source_listing: string;
  consulted_at: string;
  editorial_state: string;
  historical_note: string | null;
  auto_offer_blocked: boolean;
}

export interface ProgramChannelRecord {
  id: string;
  name: string;
  aliases: string[];
  entry_kind: string;
  partner_id: string | null;
  official_url: string;
  usage_notes: string;
  historical_requires_validation: boolean;
  auto_offer_blocked: boolean;
}

export interface FormationCandidate {
  formation: FormationRecord;
  score: number;
  matchedTerms: string[];
  matchReason: string;
}

export interface SearchFormationsOutput {
  candidates: FormationCandidate[];
  matchedPrograms: ProgramChannelRecord[];
  disambiguationQuestion: string | null;
  disambiguationReason: string | null;
  crossLineCollision: boolean;
}

function normalizeQuery(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const STOPWORDS = new Set([
  'quero',
  'queria',
  'gostaria',
  'aprender',
  'fazer',
  'curso',
  'cursos',
  'sobre',
  'para',
  'pra',
  'trabalhar',
  'com',
  'uma',
  'uns',
  'umas',
  'dos',
  'das',
  'nos',
  'nas',
  'num',
  'numa',
  'como',
  'qual',
  'quais',
  'tem',
  'existe',
  'estudar',
  'area',
  'preciso',
  'tenho',
  'interesse',
  'saber',
  'mais',
  'por',
  'que',
  'ensine',
  'verdade',
  'moro',
  'morando',
  'sou',
  'aqui',
  'cidade',
  'noite',
  'manha',
  'tarde',
  'sabado',
  'noturno',
  'noturna',
  'valor',
  'preco',
  'mensalidade',
  'horario',
  'horarios',
  'turma',
  'turmas',
  'vaga',
  'vagas',
  'desconto',
  'mesmo',
  'outra',
  'outro',
  'escola',
  'unidade',
  'criciuma',
  'nova',
  'veneza',
  'manaus',
  'centro',
  'florianopolis',
  'chapeco',
  'joinville',
  'curitiba',
  'paulo',
  'goiania',
  'pode',
  'encaminhar',
  'confirmar',
  'confirma',
  'favor',
  'sim',
  'pensando',
  'tambem',
  'estou',
  'vou',
  'ficar',
  'pratica',
  'praticas',
  'pratico',
  'tempo',
  'dura',
  'duracao',
  'meses',
  'aula',
  'aulas',
  'trabalho',
  'dia',
  'todo',
  'toda',
  'todos',
  'todas',
  'vida',
  'zero',
  'comecar',
  'comeco',
  'nunca',
  'fiz',
  'atendimento',
  'ajudar',
  'ajuda',
  'pessoa',
  'pessoas',
  'mercado',
  'dinheiro',
  'renda',
  'extra',
  'casa',
  'certificado',
  'diploma',
  'material',
  'materiais',
  'apostila',
  'idade',
  'anos',
  'filho',
  'filha',
  'parcela',
  'parcelar',
  'cartao',
  'boleto',
  'endereco',
  'visitar',
  'conhecer',
  'otimo',
  'legal',
  'gostei',
  'perfeito',
  'obrigado',
  'obrigada',
  'valeu',
  'tudo',
  'bem',
  'bom',
  'boa',
  'bella',
  'bela',
  'instituto',
  'mix',
  'profissional',
  'profissionais',
]);

const SEMANTIC_SYNONYMS: Array<{ terms: string[]; targetIds: string[]; boost: number; label: string }> = [
  {
    terms: ['bolo', 'bolos', 'trufa', 'trufas', 'doces', 'doce', 'brigadeiro', 'confeiteira', 'recheio', 'cobertura'],
    targetIds: ['profissionalizante:confeitaria', 'profissionalizante:cake-design', 'profissionalizante:chocolataria'],
    boost: 45,
    label: 'interesse em doces, bolos ou trufas',
  },
  {
    terms: ['pao', 'paes', 'padaria', 'fermentacao', 'massa folhada', 'padeiro'],
    targetIds: ['profissionalizante:panificacao'],
    boost: 48,
    label: 'interesse em pães e panificação',
  },
  {
    terms: ['unha', 'unhas', 'esmalte', 'cuticula', 'manicure', 'pedicure'],
    targetIds: ['profissionalizante:manicure-e-pedicure', 'profissionalizante:alongamento-de-unhas'],
    boost: 45,
    label: 'cuidados e estética de unhas',
  },
  {
    terms: ['barbearia', 'barbeiro', 'barba', 'degrade'],
    targetIds: ['profissionalizante:barbeiro-profissional'],
    boost: 48,
    label: 'atuação em barbearia',
  },
  {
    terms: ['computador', 'escritorio', 'word', 'mexer no computador', 'basico de computador'],
    targetIds: ['profissionalizante:informatica'],
    boost: 46,
    label: 'uso do computador e escritório',
  },
  {
    terms: ['redes e hardware', 'tecnico em informatica', 'redes', 'hardware'],
    targetIds: ['tecnico:tecnico-em-informatica', 'profissionalizante:montagem-e-manutencao-de-computadores-redes-e-notebooks'],
    boost: 50,
    label: 'redes, hardware e formação técnica',
  },
  {
    terms: ['sql', 'banco de dados', 'modelagem de dados'],
    targetIds: ['graduacao:banco-de-dados'],
    boost: 55,
    label: 'graduação superior com SQL e dados',
  },
  {
    terms: ['balcao de uma farmacia', 'balcao de farmacia', 'atendente de farmacia', 'drogaria'],
    targetIds: ['profissionalizante:atendente-de-farmacia-e-drogaria'],
    boost: 50,
    label: 'atendimento em farmácia e drogaria',
  },
  {
    terms: ['reciclagem', 'condutores', 'infratores', 'cnh', 'transito', 'aprovat'],
    targetIds: ['transito:reciclagem-para-condutores-infratores'],
    boost: 50,
    label: 'cursos de trânsito / reciclagem Aprovat',
  },
  {
    terms: ['terminar os estudos', 'concluir ensino medio', 'supletivo', 'eja'],
    targetIds: ['eja:eja'],
    boost: 52,
    label: 'conclusão de estudos via EJA',
  },
  {
    terms: ['lingua de sinais', 'libras', 'surdos'],
    targetIds: ['profissionalizante:libras'],
    boost: 52,
    label: 'comunicação em Libras',
  },
  {
    terms: ['organizar casas', 'personal organizer', 'organizacao residencial'],
    targetIds: ['profissionalizante:personal-organizer'],
    boost: 52,
    label: 'organização profissional de residências',
  },
];

export async function buscarFormacoes(
  db: AppDatabase,
  rawInput: SearchFormationsInput,
): Promise<SearchFormationsOutput> {
  const input = SearchFormationsInputSchema.parse(rawInput);
  const normQuery = normalizeQuery(input.intentText);
  const tokens = normQuery.split(' ').filter((t) => t.length >= 3 && !STOPWORDS.has(t));

  // Detect explicit line hints in user query if line filter wasn't passed
  const wantsGraduacao = /\b(faculdade|graduacao|bacharelado|licenciatura|tecnologo|superior)\b/.test(normQuery);
  const wantsTecnico = /\b(tecnico|tecmix)\b/.test(normQuery);
  const wantsPosGrad = /\b(pos graduacao|pos-graduacao|mba|especializacao)\b/.test(normQuery);

  const formationsRes = await db.query<FormationRecord>(
    `select
       id, official_name, slug, aliases, line, area, short_description,
       published_syllabus, prerequisites, modality, reference_duration,
       responsible_institution, geographic_scope, official_url,
       verification_state, source_listing, consulted_at::text, editorial_state,
       historical_note, auto_offer_blocked
     from formations`,
  );

  const programsRes = await db.query<ProgramChannelRecord>(
    `select id, name, aliases, entry_kind, partner_id, official_url, usage_notes,
            historical_requires_validation, auto_offer_blocked
     from programs_and_channels`,
  );

  // Check disambiguation rules first
  let matchedRule = INTENT_DISAMBIGUATION_RULES.find((rule) =>
    rule.triggers.some((trig) => normQuery.includes(normalizeQuery(trig))),
  );

  // Refine disambiguation if user ALREADY specified the answer in the query!
  if (matchedRule) {
    if (matchedRule.id === 'administracao_linha' && (wantsGraduacao || normQuery.includes('qualificacao') || normQuery.includes('profissionalizante'))) {
      matchedRule = undefined;
    } else if (matchedRule.id === 'farmacia_linha' && normQuery.includes('balcao')) {
      matchedRule = undefined;
    } else if (matchedRule.id === 'carro_moto' && normQuery.includes('carro') !== normQuery.includes('moto')) {
      matchedRule = undefined;
    } else if (matchedRule.id === 'hotel' && (normQuery.includes('recepcao') || normQuery.includes('quarto') || normQuery.includes('camareira'))) {
      matchedRule = undefined;
    } else if (matchedRule.id === 'roupa' && (normQuery.includes('costurar') || normQuery.includes('molde') || normQuery.includes('modelagem'))) {
      matchedRule = undefined;
    } else if (matchedRule.id === 'predio_manutencao' && (normQuery.includes('eletric') || normQuery.includes('ar condicionado') || normQuery.includes('ar-condicionado'))) {
      matchedRule = undefined;
    } else if (matchedRule.id === 'animais' && (normQuery.includes('clinica') || normQuery.includes('veterinari') || normQuery.includes('banho') || normQuery.includes('tosa'))) {
      matchedRule = undefined;
    } else if (matchedRule.id === 'desenho' && (normQuery.includes('papel') || normQuery.includes('computador'))) {
      matchedRule = undefined;
    }
  }

  const scored: FormationCandidate[] = [];

  for (const f of formationsRes.rows) {
    if (input.line && f.line !== input.line) continue;
    if (f.auto_offer_blocked && !wantsPosGrad) continue;

    let score = 0;
    const matchedTerms = new Set<string>();
    const reasons: string[] = [];

    const normName = normalizeQuery(f.official_name);
    const normAliases = (Array.isArray(f.aliases) ? f.aliases : []).map((a) => normalizeQuery(String(a)));
    const normSyllabus = normalizeQuery((f.published_syllabus ?? []).join(' '));

    if (normQuery === normName || (normName.length >= 4 && new RegExp(`\\b${normName}\\b`).test(normQuery))) {
      score += 65;
      matchedTerms.add(f.official_name);
      reasons.push('correspondência direta ao título oficial');
    }

    for (const alias of normAliases) {
      if (alias.length >= 4 && new RegExp(`\\b${alias}\\b`).test(normQuery)) {
        score += 38;
        matchedTerms.add(alias);
      }
    }

    for (const syn of SEMANTIC_SYNONYMS) {
      if (syn.targetIds.includes(f.id)) {
        for (const term of syn.terms) {
          const nt = normalizeQuery(term);
          if (new RegExp(`\\b${nt}\\b`).test(normQuery)) {
            score += syn.boost;
            matchedTerms.add(term);
            reasons.push(syn.label);
          }
        }
      }
    }

    for (const tok of tokens) {
      const nameWords = normName.split(' ').filter((w) => w.length >= 3 && !STOPWORDS.has(w));
      if (nameWords.some((w) => w === tok || (tok.length >= 5 && (w.startsWith(tok) || tok.startsWith(w))))) {
        score += 28;
        matchedTerms.add(tok);
      } else if (normAliases.some((a) => a.split(' ').includes(tok))) {
        score += 24;
        matchedTerms.add(tok);
      } else if (tok.length >= 4 && normSyllabus.split(' ').includes(tok)) {
        score += 6;
        matchedTerms.add(tok);
      }
    }

    if (matchedRule?.candidateSlugs.includes(f.id)) {
      score += 55;
      reasons.push(matchedRule.reason);
    }

    if (wantsGraduacao && f.line === 'graduacao' && score > 0) score += 28;
    if (wantsTecnico && f.line === 'tecnico' && score > 0) score += 32;
    if (wantsPosGrad && f.line === 'pos_graduacao') {
      score += 90;
      matchedTerms.add('pós-graduação');
      reasons.push('consulta explícita sobre pós-graduação');
    }

    if (input.modality && f.modality && normalizeQuery(f.modality).includes(normalizeQuery(input.modality))) {
      score += 10;
    }

    if (score > 0) {
      scored.push({
        formation: f,
        score,
        matchedTerms: [...matchedTerms],
        matchReason: reasons[0] ?? `termos identificados na ficha de ${f.official_name} (${f.line})`,
      });
    }
  }

  scored.sort((a, b) => b.score - a.score);
  const topCandidates = scored.slice(0, input.limit);

  // Detect genuine cross-line collisions only when top1 is a strong match (score >= 28) and a runner-up in another line is competitively close
  const top1 = topCandidates[0];
  const competitiveOtherLine =
    top1 && top1.score >= 28
      ? topCandidates
          .slice(1, 4)
          .find((c) => c.formation.line !== top1.formation.line && c.score >= top1.score * 0.72)
      : undefined;
  const distinctLines = competitiveOtherLine && top1
    ? new Set([top1.formation.line, competitiveOtherLine.formation.line])
    : new Set<string>();
  const crossLineCollision = distinctLines.size > 1 && !wantsGraduacao && !wantsTecnico && !input.line;

  let disambiguationQuestion = matchedRule?.clarifyingQuestion ?? null;
  let disambiguationReason = matchedRule?.reason ?? null;

  if (!disambiguationQuestion && crossLineCollision && topCandidates.length >= 2) {
    const linesPt: Record<string, string> = {
      profissionalizante: 'curso profissionalizante (Instituto Mix)',
      tecnico: 'curso técnico (Tecmix)',
      graduacao: 'graduação superior (Centro Universitário IM)',
    };
    const labels = [...distinctLines].map((l) => linesPt[l] ?? l).join(' ou ');
    disambiguationQuestion = `Encontrei opções em modalidades diferentes (${labels}). Qual nível de formação você procura neste momento?`;
    disambiguationReason = 'Títulos próximos em linhas educacionais e instituições distintas.';
  }

  // Match programs, benefits, campaigns and service channels
  const matchedPrograms = programsRes.rows.filter((prog) => {
    const normProgName = normalizeQuery(prog.name);
    if (normQuery.includes(normProgName)) return true;
    const aliases = Array.isArray(prog.aliases) ? prog.aliases : [];
    return aliases.some((al) => {
      const na = normalizeQuery(String(al));
      return na.length >= 3 && normQuery.includes(na);
    });
  });

  return {
    candidates: topCandidates,
    matchedPrograms,
    disambiguationQuestion,
    disambiguationReason,
    crossLineCollision,
  };
}

export const LocateUnitAndOfferSchema = z.object({
  cityOrUnitQuery: z.string().min(1),
  state: z.string().optional(),
  unitId: z.string().optional(),
  formationId: z.string().optional(),
  preferredShift: z.enum(['manha', 'tarde', 'noite', 'sabado', 'flexivel']).optional(),
  nowIso: z.string().optional(),
});

export type LocateUnitAndOfferInput = z.infer<typeof LocateUnitAndOfferSchema>;

export interface UnitRow {
  id: string;
  name: string;
  city: string;
  state: string;
  neighborhood: string;
  address: string;
  timezone: string;
  opening_hours: { start: string; end: string; saturday_end?: string };
  is_demo: boolean;
}

export interface LocalOfferRow {
  id: string;
  unit_id: string;
  formation_id: string;
  shift: string | null;
  start_date: string | null;
  schedule_label: string | null;
  modality_effective: string | null;
  workload_hours: number | null;
  availability_status: string;
  known_seats: number | null;
  price_brl: string | null;
  installment_label: string | null;
  currency: string;
  scholarship_or_conditions: string | null;
  valid_until: string | null;
  updated_at: string;
}

export interface UnitOfferLookupResult {
  status: 'unit_resolved' | 'homonymous_units_choose_neighborhood' | 'city_without_registered_unit';
  selectedUnit: UnitRow | null;
  homonymousUnits: UnitRow[];
  validOffers: LocalOfferRow[];
  expiredOffers: LocalOfferRow[];
  requestedShiftOffer: LocalOfferRow | null;
  missingFields: string[];
  courseExistsNationally: boolean;
  directoryFallbackUrl: string;
}

export async function localizarUnidadeEConsultarOferta(
  db: AppDatabase,
  rawInput: LocateUnitAndOfferInput,
): Promise<UnitOfferLookupResult> {
  const input = LocateUnitAndOfferSchema.parse(rawInput);
  const now = input.nowIso ? new Date(input.nowIso) : new Date();
  const normLoc = normalizeQuery(input.cityOrUnitQuery);

  const allUnitsRes = await db.query<UnitRow>(
    `select id, name, city, state, neighborhood, address, timezone, opening_hours, is_demo
     from units where active = true order by city, neighborhood`,
  );

  let matchedUnits: UnitRow[] = [];

  if (input.unitId) {
    matchedUnits = allUnitsRes.rows.filter((u) => u.id === input.unitId);
  } else {
    matchedUnits = allUnitsRes.rows.filter((u) => {
      const uCity = normalizeQuery(u.city);
      const uNeigh = normalizeQuery(u.neighborhood);
      const uName = normalizeQuery(u.name);
      return (
        normLoc.includes(uCity) ||
        uCity === normLoc ||
        normLoc.includes(`${uCity} ${uNeigh}`) ||
        uName.includes(normLoc)
      );
    });

    // If user also named the neighborhood (e.g. "Manaus Centro" or "Cidade Nova"), narrow it down!
    if (matchedUnits.length > 1) {
      const narrowed = matchedUnits.filter((u) => normLoc.includes(normalizeQuery(u.neighborhood)));
      if (narrowed.length === 1) {
        matchedUnits = narrowed;
      }
    }
  }

  let courseExistsNationally = false;
  if (input.formationId) {
    const fRes = await db.query<{ id: string }>('select id from formations where id = $1', [input.formationId]);
    courseExistsNationally = fRes.rows.length > 0;
  }

  if (matchedUnits.length === 0) {
    return {
      status: 'city_without_registered_unit',
      selectedUnit: null,
      homonymousUnits: [],
      validOffers: [],
      expiredOffers: [],
      requestedShiftOffer: null,
      missingFields: ['unidade_local', 'oferta_vigente', 'turma', 'investimento'],
      courseExistsNationally,
      directoryFallbackUrl: 'https://institutomix.com.br/unidades/',
    };
  }

  if (matchedUnits.length > 1) {
    return {
      status: 'homonymous_units_choose_neighborhood',
      selectedUnit: null,
      homonymousUnits: matchedUnits,
      validOffers: [],
      expiredOffers: [],
      requestedShiftOffer: null,
      missingFields: ['escolha_de_unidade_por_bairro'],
      courseExistsNationally,
      directoryFallbackUrl: 'https://institutomix.com.br/unidades/',
    };
  }

  const unit = matchedUnits[0]!;
  if (!input.formationId) {
    return {
      status: 'unit_resolved',
      selectedUnit: unit,
      homonymousUnits: [],
      validOffers: [],
      expiredOffers: [],
      requestedShiftOffer: null,
      missingFields: ['formacao_escolhida'],
      courseExistsNationally: false,
      directoryFallbackUrl: 'https://institutomix.com.br/unidades/',
    };
  }

  const offersRes = await db.query<LocalOfferRow>(
    `select id, unit_id, formation_id, shift, start_date::text, schedule_label,
            modality_effective, workload_hours, availability_status, known_seats,
            price_brl::text, installment_label, currency, scholarship_or_conditions,
            valid_until::text, updated_at::text
     from local_offers
     where unit_id = $1 and formation_id = $2
     order by shift`,
    [unit.id, input.formationId],
  );

  const validOffers: LocalOfferRow[] = [];
  const expiredOffers: LocalOfferRow[] = [];

  for (const off of offersRes.rows) {
    const isExpired = off.valid_until ? new Date(off.valid_until).getTime() < now.getTime() : false;
    if (isExpired) {
      expiredOffers.push(off);
    } else if (off.availability_status === 'open' || off.availability_status === 'waitlist') {
      validOffers.push(off);
    }
  }

  const requestedShiftOffer = input.preferredShift
    ? validOffers.find((o) => o.shift === input.preferredShift) ?? null
    : validOffers[0] ?? null;

  const missingFields: string[] = [];
  if (validOffers.length === 0) {
    if (expiredOffers.length > 0) {
      missingFields.push('preco_vigente_atualizado', 'validade_comercial_vencida');
    } else {
      missingFields.push('oferta_local_publicada', 'turma', 'turno', 'vagas', 'investimento');
    }
  } else {
    if (input.preferredShift && !requestedShiftOffer) {
      missingFields.push(`grade_local_turno_${input.preferredShift}`);
    }
    const target = requestedShiftOffer ?? validOffers[0]!;
    if (!target.price_brl) missingFields.push('investimento');
    if (target.known_seats === null) missingFields.push('vagas');
    if (!target.start_date) missingFields.push('data_de_inicio');
  }

  return {
    status: 'unit_resolved',
    selectedUnit: unit,
    homonymousUnits: [],
    validOffers,
    expiredOffers,
    requestedShiftOffer,
    missingFields,
    courseExistsNationally,
    directoryFallbackUrl: 'https://institutomix.com.br/unidades/',
  };
}

export const UpdateLocalOfferSchema = z.object({
  offerId: z.string().optional(),
  unitId: z.string(),
  formationId: z.string(),
  shift: z.enum(['manha', 'tarde', 'noite', 'sabado', 'flexivel']),
  startDate: z.string().nullable().optional(),
  scheduleLabel: z.string().nullable().optional(),
  knownSeats: z.number().int().min(0).nullable().optional(),
  priceBrl: z.number().positive().nullable().optional(),
  installmentLabel: z.string().nullable().optional(),
  scholarshipOrConditions: z.string().nullable().optional(),
  validUntilIso: z.string(),
  availabilityStatus: z.enum(['open', 'waitlist', 'pending_schedule', 'unavailable']).default('open'),
});

export async function upsertLocalOfferWithRbac(
  db: AppDatabase,
  operator: { id: string; role: string; unit_id: string | null },
  rawInput: z.infer<typeof UpdateLocalOfferSchema>,
): Promise<{ offerId: string; reviewRequired: boolean }> {
  const input = UpdateLocalOfferSchema.parse(rawInput);

  if (operator.role !== 'supervisao_rede' && operator.unit_id !== input.unitId) {
    throw new Error(
      `Acesso negado: operador vinculado à unidade ${operator.unit_id ?? 'nenhuma'} não pode alterar ofertas da unidade ${input.unitId}.`,
    );
  }

  const offerId =
    input.offerId ??
    `offer-${slugifyPt(input.unitId)}-${slugifyPt(input.formationId)}-${input.shift}`;

  return db.transaction(async (tx) => {
    const prev = await tx.query<LocalOfferRow>('select * from local_offers where id = $1', [offerId]);

    await tx.query(
      `insert into local_offers (
        id, unit_id, formation_id, shift, start_date, schedule_label,
        availability_status, known_seats, price_brl, installment_label,
        scholarship_or_conditions, valid_until, updated_by_operator_id, updated_at
      ) values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, now())
      on conflict (id) do update set
        shift = excluded.shift,
        start_date = excluded.start_date,
        schedule_label = excluded.schedule_label,
        availability_status = excluded.availability_status,
        known_seats = excluded.known_seats,
        price_brl = excluded.price_brl,
        installment_label = excluded.installment_label,
        scholarship_or_conditions = excluded.scholarship_or_conditions,
        valid_until = excluded.valid_until,
        updated_by_operator_id = excluded.updated_by_operator_id,
        updated_at = now()`,
      [
        offerId,
        input.unitId,
        input.formationId,
        input.shift,
        input.startDate ?? null,
        input.scheduleLabel ?? null,
        input.availabilityStatus,
        input.knownSeats ?? null,
        input.priceBrl ?? null,
        input.installmentLabel ?? null,
        input.scholarshipOrConditions ?? null,
        input.validUntilIso,
        operator.id,
      ],
    );

    const commercialChanged =
      prev.rows.length === 0 ||
      Number(prev.rows[0]?.price_brl ?? 0) !== (input.priceBrl ?? 0) ||
      (prev.rows[0]?.scholarship_or_conditions ?? '') !== (input.scholarshipOrConditions ?? '');

    await tx.query(
      `insert into catalog_revisions (
        entity_type, entity_id, unit_id, change_kind, diff_payload,
        requires_scope_review, review_status, reason, created_by_operator_id
      ) values (
        'local_offer', $1, $2, $3, $4::jsonb,
        $5, $6, 'Atualização comercial de oferta local pela unidade', $7
      )`,
      [
        offerId,
        input.unitId,
        prev.rows.length === 0 ? 'create_offer' : 'update_offer',
        JSON.stringify({ before: prev.rows[0] ?? null, after: input }),
        commercialChanged,
        operator.role === 'gestor_local' || operator.role === 'supervisao_rede' ? 'approved' : 'pending_review',
        operator.id,
      ],
    );

    await tx.query(
      `insert into audit_logs (actor_type, actor_id, unit_id, action, entity_type, entity_id, details)
       values ('operator', $1, $2, 'upsert_local_offer', 'local_offer', $3, $4::jsonb)`,
      [operator.id, input.unitId, offerId, JSON.stringify({ shift: input.shift, priceBrl: input.priceBrl })],
    );

    return { offerId, reviewRequired: commercialChanged };
  });
}
