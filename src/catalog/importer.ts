import profJsonData from '../../catalogo-profissionalizantes.json' with { type: 'json' };
import prodJsonData from '../../catalogo-produtos.json' with { type: 'json' };
import type { SqlExecutor } from '../db/index.js';
import { ENRICHED_FORMATIONS, slugifyPt } from './knowledge.js';

interface ProfissionalizanteTitulo {
  nome: string;
  ficha: string;
  verificacao: string;
  nome_no_cartao?: string;
}

interface ProfissionalizantesJson {
  coleta: string;
  cobertura: {
    areas_nacionais: number;
    cartoes_nacionais: number;
    fichas_com_titulo: number;
    areas_franqueadora: number;
    titulos_franqueadora: number;
  };
  catalogo_nacional: {
    indice: string;
    areas: Record<
      string,
      {
        pagina: string;
        titulos: ProfissionalizanteTitulo[];
      }
    >;
  };
  portfolio_franqueadora: {
    fonte: string;
    areas: Record<string, string[]>;
  };
}

interface ProdutosJson {
  instituicao: string;
  data_consulta: string;
  diretorios: string[];
  grupos: Array<{
    linha: string;
    escopo: string;
    itens: Array<{
      nome: string;
      fonte: string;
      nota?: string;
    }>;
  }>;
}

export interface CatalogImportReport {
  consultedAt: string;
  nationalCardsFound: number;
  nationalDirectFichas: number;
  nationalAreaConfirmedOnly: number;
  franchisorTitlesListed: number;
  franchisorExclusiveAdded: number;
  graduacoesImported: number;
  tecmixImported: number;
  ejaImported: number;
  transitoImported: number;
  programsAndChannelsImported: number;
  historicalBlockedCount: number;
  pendingPostGradRecorded: boolean;
  totalFormationsInDb: number;
}

const AREA_DISPLAY: Record<string, string> = {
  beleza: 'Beleza',
  saude: 'Saúde',
  administracao: 'Administração',
  'construcao-civil': 'Construção Civil',
  gastronomia: 'Gastronomia',
  moda: 'Moda',
  'hotelaria-e-turismo': 'Hotelaria e Turismo',
  tecnologia: 'Tecnologia',
  'industria-e-mecanica': 'Indústria e Mecânica',
  idiomas: 'Idiomas',
};

function classifyProgramKind(
  name: string,
  note?: string,
): 'beneficio' | 'campanha' | 'canal_servico' | 'metodologia' | 'expansao' | 'empresarial' {
  const lower = `${name} ${note ?? ''}`.toLowerCase();
  if (lower.includes('franquia') || lower.includes('investidor')) return 'expansao';
  if (lower.includes('imlabs') || lower.includes('organiza')) return 'empresarial';
  if (lower.includes('missao qualifica') || lower.includes('campanha')) return 'campanha';
  if (
    lower.includes('certificado') ||
    lower.includes('ouvidoria') ||
    lower.includes('portal do aluno') ||
    lower.includes('vestibular') ||
    lower.includes('im pay')
  ) {
    return 'canal_servico';
  }
  if (lower.includes('hibrido') || lower.includes('materiais') || lower.includes('interativos')) {
    return 'metodologia';
  }
  return 'beneficio';
}

export interface AppTxCapable extends SqlExecutor {
  transaction<R>(fn: (tx: SqlExecutor) => Promise<R>): Promise<R>;
}

export async function importOfficialCatalogs(
  db: AppTxCapable,
  customData?: { prof?: ProfissionalizantesJson; prod?: ProdutosJson },
): Promise<CatalogImportReport> {
  const profRaw = (customData?.prof ?? profJsonData) as unknown as ProfissionalizantesJson;
  const prodRaw = (customData?.prod ?? prodJsonData) as unknown as ProdutosJson;

  if (
    !profRaw?.catalogo_nacional?.areas ||
    Object.keys(profRaw.catalogo_nacional.areas).length === 0
  ) {
    throw new Error('Catálogo nacional vazio; abortando para preservar última importação válida.');
  }

  let nationalCardsFound = 0;
  let nationalDirectFichas = 0;
  let nationalAreaConfirmedOnly = 0;
  let franchisorTitlesListed = 0;
  let franchisorExclusiveAdded = 0;
  let graduacoesImported = 0;
  let tecmixImported = 0;
  let ejaImported = 0;
  let transitoImported = 0;
  let programsAndChannelsImported = 0;
  let historicalBlockedCount = 0;

  await db.transaction(async (tx) => {
    // 1. Partners oficiais
    const partners = [
      {
        id: 'partner-centro-universitario-im',
        name: 'Centro Universitário IM',
        relationship: 'Instituição de ensino superior vinculada para cursos de graduação EaD e semipresenciais',
        official_url: 'https://centrouniversitarioim.com.br/',
        scope_notes: 'Confirmar grau, polo, práticas presenciais e ato regulatório por curso.',
      },
      {
        id: 'partner-tecmix',
        name: 'Tecmix',
        relationship: 'Entidade responsável pela linha de cursos técnicos da rede',
        official_url: 'https://tecmixbrasil.com.br/',
        scope_notes: 'Confirmar requisitos, estágio obrigatório, documentação, duração e autorização por polo.',
      },
      {
        id: 'partner-etp-eja',
        name: 'ETP (Parceria EJA)',
        relationship: 'Parceira institucional na oferta de Educação de Jovens e Adultos (EJA)',
        official_url: 'https://institutomix.com.br/eja',
        scope_notes: 'Verificar etapa pretendida, idade mínima, escolaridade anterior, polo e certificadora.',
      },
      {
        id: 'partner-aprovat',
        name: 'Aprovat',
        relationship: 'Parceira da linha de cursos de trânsito (referência explícita na unidade de Nova Veneza)',
        official_url: 'https://loja.aprovat.com.br/produtos/reciclagem-para-condutores-infratores',
        scope_notes: 'Confirmar estado (UF), exigências do Detran aplicável e disponibilidade no canal.',
      },
      {
        id: 'partner-impay',
        name: 'IMPay Estudantil',
        relationship: 'Parceira de soluções de pagamento e canal de bolsas vinculado à Missão Qualifica Brasil',
        official_url: 'https://institutomix.com.br/impay-estudantil/',
        scope_notes: 'Nunca coletar dados de cartão no chat; encaminhar para análise individual no canal autorizado.',
      },
    ];

    for (const p of partners) {
      await tx.query(
        `insert into partners (id, name, relationship, official_url, scope_notes)
         values ($1, $2, $3, $4, $5)
         on conflict (id) do update set
           name = excluded.name,
           relationship = excluded.relationship,
           official_url = excluded.official_url,
           scope_notes = excluded.scope_notes`,
        [p.id, p.name, p.relationship, p.official_url, p.scope_notes],
      );
    }

    // 2. Catálogo Nacional de Profissionalizantes (81 fichas em 10 áreas)
    const seenProfSlugs = new Map<string, string>(); // normalizedSlug -> formationId

    for (const [areaKey, areaObj] of Object.entries(profRaw.catalogo_nacional.areas)) {
      const areaName = AREA_DISPLAY[areaKey] ?? areaKey;

      for (const item of areaObj.titulos) {
        nationalCardsFound += 1;
        if (item.verificacao === 'ficha_com_titulo') {
          nationalDirectFichas += 1;
        } else {
          nationalAreaConfirmedOnly += 1;
        }

        const baseSlug = slugifyPt(item.nome);
        // Handle Designer de Sobrancelhas vs Design de Sobrancelhas cleanly (distinct slugs already!)
        const formationId = `profissionalizante:${baseSlug}`;
        seenProfSlugs.set(baseSlug, formationId);
        if (item.nome_no_cartao) {
          seenProfSlugs.set(slugifyPt(item.nome_no_cartao), formationId);
        }

        const enriched = ENRICHED_FORMATIONS[formationId];
        const aliases = new Set<string>([
          item.nome.toLowerCase(),
          baseSlug.replace(/-/g, ' '),
          ...(item.nome_no_cartao ? [item.nome_no_cartao.toLowerCase()] : []),
          ...(enriched?.aliases ?? []),
        ]);

        const shortDescription =
          enriched?.shortDescription ??
          `Curso profissionalizante na área de ${areaName}, publicado no catálogo nacional do Instituto Mix (${areaObj.pagina}).`;

        const syllabus =
          enriched?.publishedSyllabus ?? [
            `Fundamentos práticos e atendimento profissional em ${item.nome}`,
            `Ementa completa e carga horária detalhadas na ficha da formação e na oferta da unidade`,
          ];

        await tx.query(
          `insert into formations (
            id, official_name, slug, aliases, line, area, short_description,
            published_syllabus, prerequisites, modality, reference_duration,
            responsible_institution, geographic_scope, official_url,
            verification_state, source_listing, consulted_at, editorial_state, auto_offer_blocked
          ) values (
            $1, $2, $3, $4::jsonb, 'profissionalizante', $5, $6,
            $7::jsonb, $8, $9, $10,
            'Instituto Mix de Profissões', 'nacional_sujeito_a_oferta_local', $11,
            $12, 'catalogo_nacional', $13, 'published', false
          )
          on conflict (id) do update set
            official_name = excluded.official_name,
            aliases = excluded.aliases,
            area = excluded.area,
            short_description = excluded.short_description,
            published_syllabus = excluded.published_syllabus,
            modality = excluded.modality,
            reference_duration = excluded.reference_duration,
            official_url = excluded.official_url,
            verification_state = excluded.verification_state,
            consulted_at = excluded.consulted_at,
            updated_at = now()`,
          [
            formationId,
            item.nome,
            baseSlug,
            JSON.stringify([...aliases]),
            areaName,
            shortDescription,
            JSON.stringify(syllabus),
            enriched?.prerequisites ?? null,
            enriched?.modality ?? 'Presencial / Híbrido (confirmar na unidade)',
            enriched?.referenceDuration ?? null,
            item.ficha,
            item.verificacao,
            profRaw.coleta,
          ],
        );
      }
    }

    // 3. Portfólio divulgado pela Franqueadora (90 títulos em 12 áreas; reconcilia sobreposições mantendo alias e adiciona exclusivos!)
    const normalizeForOverlap = (s: string) =>
      slugifyPt(s)
        .replace(/^desenvolvedor-de-websites/, 'desenvolvedor-websites')
        .replace(/mega-hair$/, 'megahair')
        .replace(/^nr-(\d+)$/, 'nr-$1');

    for (const [franArea, titles] of Object.entries(profRaw.portfolio_franqueadora.areas)) {
      for (const rawTitle of titles) {
        franchisorTitlesListed += 1;
        const rawSlug = slugifyPt(rawTitle);
        const normSlug = normalizeForOverlap(rawTitle);

        const matchedId =
          seenProfSlugs.get(rawSlug) ??
          seenProfSlugs.get(normSlug) ??
          (rawSlug === 'nr-6' ? seenProfSlugs.get('nr-06') : undefined);

        if (matchedId) {
          // Append franchisor title alias + note source overlap without duplicating the formation
          await tx.query(
            `update formations
             set aliases = (
               select jsonb_agg(distinct elem)
               from jsonb_array_elements_text(aliases || $2::jsonb) as elem
             ),
             source_listing = 'catalogo_nacional+portfolio_franqueadora'
             where id = $1`,
            [matchedId, JSON.stringify([rawTitle.toLowerCase(), rawTitle])],
          );
        } else {
          franchisorExclusiveAdded += 1;
          const titleCase = rawTitle
            .toLowerCase()
            .replace(/(?:^|\s|-)\S/g, (ch) => ch.toUpperCase())
            .replace(/\bIm\b/g, 'IM')
            .replace(/\bNr\s*(\d+)/gi, 'NR $1')
            .replace(/\bE\b/g, 'e')
            .replace(/\bDe\b/g, 'de')
            .replace(/\bDa\b/g, 'da')
            .replace(/\bDo\b/g, 'do');

          const formationId = `profissionalizante:${rawSlug}`;
          const enriched = ENRICHED_FORMATIONS[formationId];
          const aliases = new Set<string>([
            rawTitle.toLowerCase(),
            titleCase.toLowerCase(),
            rawSlug.replace(/-/g, ' '),
            ...(enriched?.aliases ?? []),
          ]);

          await tx.query(
            `insert into formations (
              id, official_name, slug, aliases, line, area, short_description,
              published_syllabus, prerequisites, modality, reference_duration,
              responsible_institution, geographic_scope, official_url,
              verification_state, source_listing, consulted_at, editorial_state, auto_offer_blocked
            ) values (
              $1, $2, $3, $4::jsonb, 'profissionalizante', $5, $6,
              $7::jsonb, null, $8, $9,
              'Instituto Mix de Profissões (Portfólio Franqueadora)', 'nacional_sujeito_a_oferta_local', $10,
              'listado_portfolio_franqueadora', 'portfolio_franqueadora', $11, 'published', false
            )
            on conflict (id) do update set
              official_name = excluded.official_name,
              aliases = excluded.aliases,
              area = excluded.area,
              short_description = excluded.short_description,
              published_syllabus = excluded.published_syllabus,
              official_url = excluded.official_url,
              updated_at = now()`,
            [
              formationId,
              enriched ? titleCase : titleCase,
              rawSlug,
              JSON.stringify([...aliases]),
              franArea,
              enriched?.shortDescription ??
                `Título divulgado no portfólio institucional da franqueadora na área de ${franArea}. Confirmar disponibilidade e ficha vigente diretamente com a unidade.`,
              JSON.stringify(
                enriched?.publishedSyllabus ?? [
                  `Formação listada no portfólio da franqueadora em ${franArea}; consultar grade local na unidade escolhida`,
                ],
              ),
              enriched?.modality ?? 'Confirmar modalidade na unidade',
              enriched?.referenceDuration ?? null,
              profRaw.portfolio_franqueadora.fonte,
              profRaw.coleta,
            ],
          );
        }
      }
    }

    // 4. Catálogo de Produtos (Graduação, Tecmix, EJA, Trânsito e Produtos/Serviços/Programas)
    for (const group of prodRaw.grupos) {
      if (group.linha === 'Graduação') {
        for (const item of group.itens) {
          graduacoesImported += 1;
          const slug = slugifyPt(item.nome);
          const id = `graduacao:${slug}`;
          const enriched = ENRICHED_FORMATIONS[id];
          const aliases = new Set<string>([
            item.nome.toLowerCase(),
            `faculdade de ${item.nome.toLowerCase()}`,
            `graduacao em ${item.nome.toLowerCase()}`,
            ...(enriched?.aliases ?? []),
          ]);

          await tx.query(
            `insert into formations (
              id, official_name, slug, aliases, line, area, short_description,
              published_syllabus, modality, reference_duration,
              responsible_institution, geographic_scope, official_url,
              verification_state, source_listing, consulted_at, editorial_state, historical_note, auto_offer_blocked
            ) values (
              $1, $2, $3, $4::jsonb, 'graduacao', 'Ensino Superior', $5,
              $6::jsonb, $7, null,
              'Centro Universitário IM', 'polo_credenciado_a_confirmar', $8,
              'ficha_canal_oficial', 'catalogo_produtos', $9, 'published', $10, false
            )
            on conflict (id) do update set
              official_name = excluded.official_name,
              aliases = excluded.aliases,
              short_description = excluded.short_description,
              published_syllabus = excluded.published_syllabus,
              official_url = excluded.official_url,
              historical_note = excluded.historical_note,
              updated_at = now()`,
            [
              id,
              item.nome,
              slug,
              JSON.stringify([...aliases]),
              enriched?.shortDescription ??
                `Curso superior de ${item.nome} divulgado pelo Centro Universitário IM.${item.nota ? ` ${item.nota}` : ''} Confirmar grau, polo, práticas presenciais e ato regulatório na secretaria acadêmica.`,
              JSON.stringify(
                enriched?.publishedSyllabus ?? [
                  `Formação superior em ${item.nome} no Centro Universitário IM (consultar matriz curricular e polo)`,
                ],
              ),
              enriched?.modality ?? 'EaD / Semipresencial (confirmar no polo do Centro Universitário IM)',
              item.fonte,
              prodRaw.data_consulta,
              item.nota ?? null,
            ],
          );
        }
      } else if (group.linha === 'Tecmix') {
        for (const item of group.itens) {
          tecmixImported += 1;
          const slug = slugifyPt(item.nome);
          const id = `tecnico:${slug}`;
          const enriched = ENRICHED_FORMATIONS[id];
          const aliases = new Set<string>([
            item.nome.toLowerCase(),
            `curso tecnico ${item.nome.toLowerCase()}`,
            `tecmix ${item.nome.toLowerCase()}`,
            ...(enriched?.aliases ?? []),
          ]);

          await tx.query(
            `insert into formations (
              id, official_name, slug, aliases, line, area, short_description,
              published_syllabus, modality, reference_duration,
              responsible_institution, geographic_scope, official_url,
              verification_state, source_listing, consulted_at, editorial_state, historical_note, auto_offer_blocked
            ) values (
              $1, $2, $3, $4::jsonb, 'tecnico', 'Ensino Técnico', $5,
              $6::jsonb, $7, null,
              'Tecmix', 'unidade_autorizada_tecmix', $8,
              'ficha_tecmix', 'catalogo_produtos', $9, 'published', $10, false
            )
            on conflict (id) do update set
              official_name = excluded.official_name,
              aliases = excluded.aliases,
              short_description = excluded.short_description,
              published_syllabus = excluded.published_syllabus,
              official_url = excluded.official_url,
              updated_at = now()`,
            [
              id,
              item.nome,
              slug,
              JSON.stringify([...aliases]),
              enriched?.shortDescription ??
                `Formação da linha Tecmix em ${item.nome}. Confirmar requisitos de escolaridade, estágio, duração, autorização e turma na unidade.`,
              JSON.stringify(
                enriched?.publishedSyllabus ?? [
                  `Habilitação vinculada à Tecmix (${item.fonte}); confirmar matriz, estágio e requisitos no polo`,
                ],
              ),
              enriched?.modality ?? 'Consultar modalidade informada na ficha Tecmix e disponibilidade local',
              item.fonte,
              prodRaw.data_consulta,
              item.nota ?? group.escopo,
            ],
          );
        }
      } else if (group.linha === 'Educação de Jovens e Adultos') {
        for (const item of group.itens) {
          ejaImported += 1;
          const slug = slugifyPt(item.nome);
          const id = `eja:${slug}`;
          await tx.query(
            `insert into formations (
              id, official_name, slug, aliases, line, area, short_description,
              published_syllabus, modality, reference_duration,
              responsible_institution, geographic_scope, official_url,
              verification_state, source_listing, consulted_at, editorial_state, historical_note, auto_offer_blocked
            ) values (
              $1, $2, $3, $4::jsonb, 'eja', 'Conclusão da Educação Básica', $5,
              $6::jsonb, 'Plataforma de ensino + avaliações conforme polo certificador', null,
              'Parceria Instituto Mix e ETP', 'polo_autorizado_a_confirmar', $7,
              'pagina_nacional_eja', 'catalogo_produtos', $8, 'published', $9, false
            )
            on conflict (id) do update set
              short_description = excluded.short_description,
              historical_note = excluded.historical_note,
              updated_at = now()`,
            [
              id,
              item.nome,
              slug,
              JSON.stringify(['eja', 'terminar estudos', 'concluir ensino medio', 'supletivo', 'educacao de jovens e adultos']),
              'Parceria Instituto Mix e ETP para conclusão dos estudos com atividades na plataforma de ensino. Primeiro identifique qual etapa a pessoa quer concluir e em qual cidade mora.',
              JSON.stringify([
                'Atividades acompanhadas na plataforma de ensino',
                'Idade mínima, escolaridade exigida, provas, prazo e instituição certificadora confirmados conforme a etapa e o polo',
              ]),
              item.fonte,
              prodRaw.data_consulta,
              item.nota ?? null,
            ],
          );
        }
      } else if (group.linha.startsWith('Trânsito')) {
        for (const item of group.itens) {
          transitoImported += 1;
          const slug = slugifyPt(item.nome);
          const id = `transito:${slug}`;
          await tx.query(
            `insert into formations (
              id, official_name, slug, aliases, line, area, short_description,
              published_syllabus, modality, reference_duration,
              responsible_institution, geographic_scope, official_url,
              verification_state, source_listing, consulted_at, editorial_state, historical_note, auto_offer_blocked
            ) values (
              $1, $2, $3, $4::jsonb, 'transito', 'Trânsito (Parceria Aprovat)', $5,
              $6::jsonb, 'Conforme regulamentação estadual de trânsito', null,
              'Instituto Mix / Aprovat (referência: Unidade Nova Veneza)', 'sujeito_a_regras_da_uf_e_canal', $7,
              'portal_transito_aprovat', 'catalogo_produtos', $8, 'published', $9, false
            )
            on conflict (id) do update set
              official_name = excluded.official_name,
              official_url = excluded.official_url,
              updated_at = now()`,
            [
              id,
              item.nome,
              slug,
              JSON.stringify([
                item.nome.toLowerCase(),
                'cnh',
                'reciclagem cnh',
                'reciclagem de condutores',
                'curso de transito',
                'aprovat',
                'mopp',
              ]),
              `${item.nome} na linha de cursos de trânsito vinculada à parceria Aprovat (identificada na unidade de Nova Veneza). Confirmar UF, disponibilidade e exigências do órgão de trânsito pelo canal responsável.`,
              JSON.stringify([
                `Formação de trânsito: ${item.nome}`,
                'Elegibilidade do condutor e homologação estadual verificadas pelo canal responsável da parceria Aprovat',
              ]),
              item.fonte,
              prodRaw.data_consulta,
              group.escopo,
            ],
          );
        }
      } else if (group.linha === 'Produtos, serviços e programas') {
        for (const item of group.itens) {
          programsAndChannelsImported += 1;
          const slug = slugifyPt(item.nome);
          const id = `program:${slug}`;
          const isHistorical =
            (item.nota ?? '').toLowerCase().includes('referência histórica') ||
            item.nome.toLowerCase().includes('gerencia ai');
          if (isHistorical) {
            historicalBlockedCount += 1;
          }

          const partnerId = item.nome.toLowerCase().includes('im pay')
            ? 'partner-impay'
            : item.nome.toLowerCase().includes('vestibular')
              ? 'partner-centro-universitario-im'
              : null;

          const aliases = [
            item.nome.toLowerCase(),
            ...(item.nome.toLowerCase().includes('missao') || item.nome.toLowerCase().includes('im pay estudantil')
              ? ['bolsa', 'bolsa de estudo', 'desconto social', 'teste de profissao']
              : []),
            ...(item.nome.toLowerCase().includes('certificado') ? ['segunda via certificado', 'diploma', 'certificado'] : []),
            ...(item.nome.toLowerCase().includes('ouvidoria') ? ['reclamacao', 'elogio', 'denuncia', 'cancelamento'] : []),
            ...(item.nome.toLowerCase().includes('franquias') ? ['abrir franquia', 'ser franqueado', 'investir'] : []),
            ...(item.nome.toLowerCase().includes('imlabs') ? ['treinamento para empresa', 'corporativo', 'empresa'] : []),
          ];

          await tx.query(
            `insert into programs_and_channels (
              id, name, aliases, entry_kind, partner_id, official_url,
              usage_notes, historical_requires_validation, auto_offer_blocked,
              consulted_at, editorial_state
            ) values (
              $1, $2, $3::jsonb, $4, $5, $6,
              $7, $8, $9,
              $10, $11
            )
            on conflict (id) do update set
              name = excluded.name,
              aliases = excluded.aliases,
              usage_notes = excluded.usage_notes,
              historical_requires_validation = excluded.historical_requires_validation,
              auto_offer_blocked = excluded.auto_offer_blocked,
              editorial_state = excluded.editorial_state`,
            [
              id,
              item.nome,
              JSON.stringify(aliases),
              classifyProgramKind(item.nome, item.nota),
              partnerId,
              item.fonte,
              item.nota ?? group.escopo,
              isHistorical,
              isHistorical,
              prodRaw.data_consulta,
              isHistorical ? 'historical_blocked' : 'published',
            ],
          );
        }
      }
    }

    // 5. Registro explícito de Pós-graduação pendente de fonte específica
    await tx.query(
      `insert into formations (
        id, official_name, slug, aliases, line, area, short_description,
        published_syllabus, modality, reference_duration,
        responsible_institution, geographic_scope, official_url,
        verification_state, source_listing, consulted_at, editorial_state, historical_note, auto_offer_blocked
      ) values (
        'pos_graduacao:catalogo-pendente',
        'Pós-graduação (Catálogo oficial específico pendente)',
        'pos-graduacao-pendente',
        '["pos graduacao","pos-graduacao","especializacao","mba"]'::jsonb,
        'pos_graduacao',
        'Pós-graduação',
        'A linha de pós-graduação permanece pendente de catálogo oficial específico verificado. Encaminhe a consulta ao canal acadêmico do Centro Universitário IM.',
        '[]'::jsonb,
        null,
        null,
        'Centro Universitário IM',
        'pendente_de_fonte_especifica',
        'https://centrouniversitarioim.com.br/',
        'pendente_fonte_especifica',
        'catalogo_produtos_limites',
        $1,
        'pending_source',
        'Pós-graduação permanece pendente de catálogo oficial específico conforme levantamento de 01/12/2026.',
        true
      )
      on conflict (id) do nothing`,
      [prodRaw.data_consulta],
    );

    // 6. Fontes e estatísticas de auditoria de coleta
    const sources = [
      {
        id: 'source-catalogo-nacional',
        name: 'Catálogo Nacional de Profissionalizantes',
        url: profRaw.catalogo_nacional.indice,
        kind: 'json_verificado',
        found: nationalCardsFound,
        imported: nationalCardsFound,
        withoutFicha: nationalAreaConfirmedOnly,
        notes: `${nationalDirectFichas} fichas confirmam o título diretamente e ${nationalAreaConfirmedOnly} foram confirmados no cartão da área.`,
      },
      {
        id: 'source-portfolio-franqueadora',
        name: 'Portfólio Institucional da Franqueadora',
        url: profRaw.portfolio_franqueadora.fonte,
        kind: 'json_verificado',
        found: franchisorTitlesListed,
        imported: franchisorTitlesListed,
        withoutFicha: franchisorExclusiveAdded,
        notes: `${franchisorTitlesListed} títulos em 12 áreas; ${franchisorTitlesListed - franchisorExclusiveAdded} reconciliados com o catálogo nacional e ${franchisorExclusiveAdded} títulos adicionais preservados.`,
      },
      {
        id: 'source-centro-universitario-im',
        name: 'Centro Universitário IM (Graduação)',
        url: 'https://centrouniversitarioim.com.br/',
        kind: 'json_verificado',
        found: graduacoesImported,
        imported: graduacoesImported,
        withoutFicha: 0,
        notes: '27 fichas de graduação importadas; pós-graduação marcada como pendente de fonte específica.',
      },
      {
        id: 'source-tecmix-eja-transito-servicos',
        name: 'Tecmix, EJA, Trânsito (Aprovat) e Serviços/Programas',
        url: 'https://institutomix.com.br/',
        kind: 'json_verificado',
        found: tecmixImported + ejaImported + transitoImported + programsAndChannelsImported,
        imported: tecmixImported + ejaImported + transitoImported + programsAndChannelsImported,
        withoutFicha: historicalBlockedCount,
        notes: `${tecmixImported} Tecmix, ${ejaImported} EJA, ${transitoImported} Trânsito e ${programsAndChannelsImported} programas/serviços (${historicalBlockedCount} registro histórico bloqueado para oferta automática: Gerencia AI).`,
      },
    ];

    for (const s of sources) {
      await tx.query(
        `insert into catalog_sources (
          id, name, url, source_kind, items_found, items_imported,
          items_without_ficha, redirected_links, errors_count, last_verified_at, status, notes
        ) values ($1, $2, $3, $4, $5, $6, $7, 0, 0, now(), 'verified', $8)
        on conflict (id) do update set
          items_found = excluded.items_found,
          items_imported = excluded.items_imported,
          items_without_ficha = excluded.items_without_ficha,
          last_verified_at = now(),
          notes = excluded.notes`,
        [s.id, s.name, s.url, s.kind, s.found, s.imported, s.withoutFicha, s.notes],
      );
    }
  });

  const totalRes = await db.query<{ count: string }>('select count(*)::text as count from formations');

  return {
    consultedAt: profRaw.coleta,
    nationalCardsFound,
    nationalDirectFichas,
    nationalAreaConfirmedOnly,
    franchisorTitlesListed,
    franchisorExclusiveAdded,
    graduacoesImported,
    tecmixImported,
    ejaImported,
    transitoImported,
    programsAndChannelsImported,
    historicalBlockedCount,
    pendingPostGradRecorded: true,
    totalFormationsInDb: Number(totalRes.rows[0]?.count ?? 0),
  };
}
