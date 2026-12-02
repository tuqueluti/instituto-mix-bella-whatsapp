/**
 * Registro Dialetal, Direção de Entonação Comercial ("Pegada Teaser Inauguração")
 * e Fonologia das 5 Macrorregiões do Brasil para a Bella (Aoede 48 kHz + Fallback WebGPU/WASM).
 *
 * Referência oficial auditada nos projetos IMTV de Luti:
 * - Teaser Revelação Passo de Torres/SC (Aoede · gemini-2.5-flash-preview-tts · 3.7 kHz +2.2 dB · comp 2.4:1)
 * - Teaser Revelação Posse/GO (Aoede · 48 kHz · sorriso aberto na voz e ritmo animado)
 * - Teaser Inauguração Ouro Branco/MG (Aoede · dicção comercial jovem "I-Ême")
 */

export type MacroRegionBrazil = 'Nacional' | 'Sul' | 'Sudeste' | 'Nordeste' | 'Norte' | 'Centro-Oeste';

export type BellaAccentId =
  | 'nacional'
  | 'sul_litoral'
  | 'sul_gaucho'
  | 'sudeste_sp'
  | 'sudeste_rj'
  | 'sudeste_mg'
  | 'nordeste_recife'
  | 'nordeste_bahia'
  | 'norte_manaus'
  | 'centro_oeste';

export type BellaIntonationId = 'teaser_inauguracao' | 'consultora_vip' | 'comercial_agil';

export interface BellaIntonationSpec {
  id: BellaIntonationId;
  label: string;
  shortLabel: string;
  description: string;
  aoedeStylePrompt: string;
  tempoMultiplier: number;
}

export const BELLA_INTONATION_SPECS: Record<BellaIntonationId, BellaIntonationSpec> = {
  teaser_inauguracao: {
    id: 'teaser_inauguracao',
    label: 'Pegada Teaser Inauguração (Passo de Torres · Posse · Ouro Branco)',
    shortLabel: 'Teaser Inauguração',
    description:
      'Energia jovem, sorriso aberto na voz, entusiasmo contagiante e presença 3,7 kHz + compressor broadcast 2.4:1 idênticos aos teasers oficiais.',
    aoedeStylePrompt:
      'Fale em português brasileiro nativo, com energia jovem vibrante, sorriso aberto na voz, entusiasmo acolhedor e ritmo animado de teaser de inauguração de escola',
    tempoMultiplier: 1.03,
  },
  consultora_vip: {
    id: 'consultora_vip',
    label: 'Consultora VIP Acolhedora (Atendimento Próximo)',
    shortLabel: 'Consultora VIP',
    description:
      'Sorriso caloroso, escuta empática e cadência fluida para explicar grades, horários e orientar matrículas.',
    aoedeStylePrompt:
      'Fale em português brasileiro nativo, com voz jovem calorosa, sorriso acolhedor, empatia genuína e ritmo conversacional fluido de consultora educacional',
    tempoMultiplier: 1.0,
  },
  comercial_agil: {
    id: 'comercial_agil',
    label: 'Chamada Ágil de Matrícula (Alta Conversão)',
    shortLabel: 'Comercial Ágil',
    description:
      'Ataque dinâmico, dicção incisiva nos valores e convite direto para garantir vaga na unidade.',
    aoedeStylePrompt:
      'Fale em português brasileiro nativo, com alta energia comercial, sorriso aberto, dicção super clara e ritmo ágil de chamada para matrícula',
    tempoMultiplier: 1.06,
  },
};

export interface RegionalPhonologySpec {
  id: BellaAccentId;
  macroRegion: MacroRegionBrazil;
  shortBadge: string;
  label: string;
  citiesLabel: string;
  bcp47Lect: string;
  summary: string;
  phoneticMarkers: string[];
  /** Natural-language regional direction for Aoede multimodal audio synthesis */
  aoedeRegionalPrompt: string;
  showcaseText: string;
  codaS: 's' | 'ʃ';
  codaR: 'ɾ' | 'h' | 'x' | 'ɻ';
  finalR: 'ɾ' | 'h' | 'ɻ';
  dropFinalR: boolean;
  strongR: 'h' | 'x' | 'χ';
  intervocalicRR: 'h' | 'x' | 'ɣ' | 'χ';
  plainDentalTiDi: boolean;
  keepFinalMidE: boolean;
  suppressPosttonicEpenthesis: boolean;
  openPretonicMidVowels: boolean;
  pretonicHarmonyE: boolean;
  raiseInitialEs: boolean;
  yodBeforeFinalS: boolean;
  aspirateSBeforeDn: boolean;
  baseSpeed: number;
  defaultWarmthWeight: number;
  defaultProsodyWeight: number;
  eqWarmthDb: number;
  eqAirDb: number;
}

export interface BellaVoiceSettings {
  accentId: BellaAccentId;
  intonationId: BellaIntonationId;
  autoFollowUnit: boolean;
  intensity: number; // 0..100
  warmth: number; // 0..100
  expressiveness: number; // 0..100
  speed: number; // 0.85..1.16
}

export const DEFAULT_BELLA_VOICE_SETTINGS: BellaVoiceSettings = {
  accentId: 'sul_litoral',
  intonationId: 'teaser_inauguracao',
  autoFollowUnit: false,
  intensity: 75,
  warmth: 68,
  expressiveness: 82,
  speed: 1.0,
};

export const TEASER_REFERENCE_SPOTS: Array<{
  slug: string;
  cityBadge: string;
  accentId: BellaAccentId;
  text: string;
}> = [
  {
    slug: 'ref_passo_de_torres_sc',
    cityBadge: 'Passo de Torres / SC',
    accentId: 'sul_litoral',
    text: 'Alô, Passo de Torres! Pode preparar o coração, porque o suspense acabou! Aqui é a Bella, e o Instituto Mix chegou na sua cidade, pronta pra colocar você na prática desde o primeiro dia em todas as áreas e também na Graduação!',
  },
  {
    slug: 'ref_posse_go',
    cityBadge: 'Posse / GO',
    accentId: 'centro_oeste',
    text: 'Alô, Posse e todo o Goiás! Aqui é a Bella, do Instituto Mix! Nossa estrutura moderna já está de portas abertas pra você aprender uma profissão de verdade na prática, da Gastronomia e Beleza até Saúde e Tecnologia!',
  },
  {
    slug: 'ref_ouro_branco_mg',
    cityBadge: 'Ouro Branco / MG',
    accentId: 'sudeste_mg',
    text: 'Ouro Branco, pode comemorar! Aqui é a Bella, e agora tem I-Ême bem no Centro da sua cidade! Dos cursos de Saúde e Gestão aos nossos Cursos Vip de Beleza, seu futuro começa aqui!',
  },
];

export const BRAZILIAN_ACCENT_SPECS: Record<BellaAccentId, RegionalPhonologySpec> = {
  nacional: {
    id: 'nacional',
    macroRegion: 'Nacional',
    shortBadge: 'BR · Nacional',
    label: 'Padrão Nacional (Teaser IMTV)',
    citiesLabel: 'Rede Nacional · Dicção Comercial Jovem',
    bcp47Lect: 'pt-BR',
    summary: 'Timbre Aoede oficial dos teasers do Instituto Mix, com sorriso aberto na voz, brilho 3,7 kHz e dicção nacional cristalina.',
    phoneticMarkers: ['Voz Aoede 48 kHz', 'Sorriso na voz', 'Presença 3,7 kHz', 'Comp 2.4:1'],
    aoedeRegionalPrompt: 'com sotaque brasileiro neutro de comercial nacional, dicção limpa e naturalidade humana',
    showcaseText:
      'Oi! Aqui é a Bella, do Instituto Mix! Que alegria falar com você! As matrículas já estão abertas pra você aprender na prática desde o primeiro dia, com cursos em Beleza, Gastronomia, Saúde, Tecnologia e Graduação!',
    codaS: 's',
    codaR: 'ɾ',
    finalR: 'ɾ',
    dropFinalR: false,
    strongR: 'h',
    intervocalicRR: 'h',
    plainDentalTiDi: false,
    keepFinalMidE: false,
    suppressPosttonicEpenthesis: false,
    openPretonicMidVowels: false,
    pretonicHarmonyE: false,
    raiseInitialEs: true,
    yodBeforeFinalS: false,
    aspirateSBeforeDn: false,
    baseSpeed: 1.02,
    defaultWarmthWeight: 0.58,
    defaultProsodyWeight: 0.80,
    eqWarmthDb: 1.1,
    eqAirDb: 2.1,
  },

  sul_litoral: {
    id: 'sul_litoral',
    macroRegion: 'Sul',
    shortBadge: 'Sul · SC Litoral',
    label: 'Catarinense & Litoral Sul (Passo de Torres / Criciúma)',
    citiesLabel: 'Passo de Torres · Criciúma · Nova Veneza · Florianópolis',
    bcp47Lect: 'pt-BR-x-floripa',
    summary: 'Pegada original do teaser de Passo de Torres/SC, com cadência jovem catarinense, chiado leve litorâneo e entusiasmo vibrante.',
    phoneticMarkers: ['Ref. Passo de Torres/SC', 'Chiado leve [ʃ / ʒ]', 'Dentais suaves', 'Tepe alveolar [ɾ]'],
    aoedeRegionalPrompt:
      'com sotaque catarinense jovem e natural do litoral sul de Santa Catarina (região de Passo de Torres, Criciúma e Florianópolis), cadência cantada suave e sorriso aberto',
    showcaseText:
      'Alô, Santa Catarina! Aqui é a Bella, do Instituto Mix em Passo de Torres, Criciúma e Nova Veneza! As turmas da noite já estão abertas pra você colocar a mão na massa desde o primeiro dia!',
    codaS: 'ʃ',
    codaR: 'ɾ',
    finalR: 'ɾ',
    dropFinalR: true,
    strongR: 'x',
    intervocalicRR: 'x',
    plainDentalTiDi: true,
    keepFinalMidE: false,
    suppressPosttonicEpenthesis: true,
    openPretonicMidVowels: false,
    pretonicHarmonyE: false,
    raiseInitialEs: false,
    yodBeforeFinalS: false,
    aspirateSBeforeDn: false,
    baseSpeed: 1.03,
    defaultWarmthWeight: 0.60,
    defaultProsodyWeight: 0.84,
    eqWarmthDb: 1.1,
    eqAirDb: 2.2,
  },

  sul_gaucho: {
    id: 'sul_gaucho',
    macroRegion: 'Sul',
    shortBadge: 'Sul · RS / PR',
    label: 'Gaúcho & Paranaense',
    citiesLabel: 'Porto Alegre · Curitiba · Caxias do Sul · Londrina',
    bcp47Lect: 'pt-BR-x-sul',
    summary: 'Entonação firme e calorosa do Sul, vogal final -e pronunciada com clareza (noite, tarde) e tepe alveolar limpo.',
    phoneticMarkers: ['Final -e firme [ˈnojte]', 'Sem epêntese [ˈtɛkniku]', 'Coda /R/ tepe [ɾ]', 'Entonação sulista'],
    aoedeRegionalPrompt:
      'com sotaque sulista gaúcho e paranaense autêntico (Porto Alegre e Curitiba), pronunciando os finais em E de forma firme e clara, com entonação musical característica do Sul do Brasil',
    showcaseText:
      'Oi, tudo ótimo por aí? Aqui é a Bella, do Instituto Mix no Sul! As portas das turmas da tarde e da noite estão abertas hoje, com cursos técnicos e profissionalizantes pra você brilhar no mercado!',
    codaS: 's',
    codaR: 'ɾ',
    finalR: 'ɾ',
    dropFinalR: false,
    strongR: 'x',
    intervocalicRR: 'x',
    plainDentalTiDi: false,
    keepFinalMidE: true,
    suppressPosttonicEpenthesis: true,
    openPretonicMidVowels: false,
    pretonicHarmonyE: false,
    raiseInitialEs: false,
    yodBeforeFinalS: false,
    aspirateSBeforeDn: false,
    baseSpeed: 1.01,
    defaultWarmthWeight: 0.66,
    defaultProsodyWeight: 0.78,
    eqWarmthDb: 1.3,
    eqAirDb: 2.0,
  },

  sudeste_sp: {
    id: 'sudeste_sp',
    macroRegion: 'Sudeste',
    shortBadge: 'Sudeste · SP',
    label: 'Paulistano Urbano',
    citiesLabel: 'São Paulo · ABC · Campinas · Baixada',
    bcp47Lect: 'pt-BR-x-sp',
    summary: 'Ritmo ágil e articulado de comercial paulistano, tepe alveolar em coda e energia moderna de capital.',
    phoneticMarkers: ['Tepe urbano [ˈpɔɾtɐ]', 'Iodização [ˈtɾejs]', '<rr> sonoro [ɣ]', 'Ritmo ágil SP'],
    aoedeRegionalPrompt:
      'com sotaque paulistano jovem, urbano e dinâmico da capital São Paulo, articulando o R em porta e curso como tepe paulistano e ritmo moderno',
    showcaseText:
      'Oi! Aqui é a Bella, do Instituto Mix em São Paulo! Pra você que quer acelerar sua carreira e entrar rápido no mercado, temos três turmas novas começando agora com aula prática desde o primeiro dia!',
    codaS: 's',
    codaR: 'ɾ',
    finalR: 'ɾ',
    dropFinalR: true,
    strongR: 'x',
    intervocalicRR: 'ɣ',
    plainDentalTiDi: false,
    keepFinalMidE: false,
    suppressPosttonicEpenthesis: false,
    openPretonicMidVowels: false,
    pretonicHarmonyE: false,
    raiseInitialEs: true,
    yodBeforeFinalS: true,
    aspirateSBeforeDn: false,
    baseSpeed: 1.04,
    defaultWarmthWeight: 0.54,
    defaultProsodyWeight: 0.82,
    eqWarmthDb: 1.0,
    eqAirDb: 2.3,
  },

  sudeste_rj: {
    id: 'sudeste_rj',
    macroRegion: 'Sudeste',
    shortBadge: 'Sudeste · RJ',
    label: 'Carioca & Fluminense',
    citiesLabel: 'Rio de Janeiro · Niterói · Baixada Fluminense',
    bcp47Lect: 'pt-BR-x-rj',
    summary: 'Carisma solar carioca, chiado natural [ʃ / ʒ] nos ésses em fim de sílaba e R aspirado/velar autêntico.',
    phoneticMarkers: ['Chiado carioca [ˈfɛʃtɐ / ˈmeʒmu]', 'Coda /R/ velar [ˈpɔxtɐ]', 'Suingue solar RJ'],
    aoedeRegionalPrompt:
      'com sotaque carioca autêntico do Rio de Janeiro, chiado natural nos ésses finais como em cursos, três e portas, R aspirado carioca e carisma solar',
    showcaseText:
      'Oi! Aqui é a Bella, do Instituto Mix no Rio de Janeiro! As portas das nossas turmas da noite já estão abertas hoje, com três cursos incríveis pra você aprender na prática e mandar muito bem!',
    codaS: 'ʃ',
    codaR: 'x',
    finalR: 'h',
    dropFinalR: true,
    strongR: 'χ',
    intervocalicRR: 'χ',
    plainDentalTiDi: false,
    keepFinalMidE: false,
    suppressPosttonicEpenthesis: false,
    openPretonicMidVowels: false,
    pretonicHarmonyE: false,
    raiseInitialEs: true,
    yodBeforeFinalS: true,
    aspirateSBeforeDn: false,
    baseSpeed: 1.02,
    defaultWarmthWeight: 0.64,
    defaultProsodyWeight: 0.86,
    eqWarmthDb: 1.2,
    eqAirDb: 2.1,
  },

  sudeste_mg: {
    id: 'sudeste_mg',
    macroRegion: 'Sudeste',
    shortBadge: 'Sudeste · MG',
    label: 'Mineiro Acolhedor (Ouro Branco / BH)',
    citiesLabel: 'Ouro Branco · Belo Horizonte · Uberlândia · Juiz de Fora',
    bcp47Lect: 'pt-BR-x-mg',
    summary: 'Pegada calorosa do teaser de Ouro Branco/MG, com melodia mineira simpática, R aspirado leve e proximidade humana.',
    phoneticMarkers: ['Ref. Ouro Branco/MG', 'Harmonia [piˈʤidu]', 'Coda /R/ suave [ˈpɔhtɐ]', 'Melodia mineira'],
    aoedeRegionalPrompt:
      'com sotaque mineiro caloroso, simpático e acolhedor de Ouro Branco e Belo Horizonte em Minas Gerais, melodia cantada mineira suave e sorriso aberto na voz',
    showcaseText:
      'Ouro Branco e toda Minas Gerais, pode comemorar! Aqui é a Bella, do I-Ême! Temos Cursos Vip de Beleza, Saúde e Gestão esperando por você bem pertinho, com prática de verdade desde a primeira aula!',
    codaS: 's',
    codaR: 'h',
    finalR: 'h',
    dropFinalR: true,
    strongR: 'h',
    intervocalicRR: 'h',
    plainDentalTiDi: false,
    keepFinalMidE: false,
    suppressPosttonicEpenthesis: false,
    openPretonicMidVowels: false,
    pretonicHarmonyE: true,
    raiseInitialEs: true,
    yodBeforeFinalS: true,
    aspirateSBeforeDn: false,
    baseSpeed: 1.01,
    defaultWarmthWeight: 0.72,
    defaultProsodyWeight: 0.82,
    eqWarmthDb: 1.4,
    eqAirDb: 2.0,
  },

  nordeste_recife: {
    id: 'nordeste_recife',
    macroRegion: 'Nordeste',
    shortBadge: 'Nordeste · PE / PB',
    label: 'Pernambucano & Oriental',
    citiesLabel: 'Recife · João Pessoa · Natal · Maceió',
    bcp47Lect: 'pt-BR-x-recife',
    summary: 'Vogais pretônicas abertas [ɛ / ɔ], T e D dentais puros antes de I (noite, ótimo) e energia vibrante do Nordeste Oriental.',
    phoneticMarkers: ['Pretônicas abertas [ɛʃˈkɔlɐ]', 'Dentais puras [ˈnojti]', 'Chiado [ʃ / ʒ]', 'Energia NE'],
    aoedeRegionalPrompt:
      'com sotaque nordestino pernambucano autêntico de Recife e João Pessoa, vogais pretônicas abertas, T e D dentais puros sem chiado em palavras como noite, dia e ótimo, e entusiasmo caloroso',
    showcaseText:
      'Oi, minha gente! Aqui é a Bella, da escola do Instituto Mix no Nordeste! As portas das turmas da noite já estão abertas hoje, com cursos ótimos pra você aprender na prática e conquistar seu espaço!',
    codaS: 'ʃ',
    codaR: 'h',
    finalR: 'h',
    dropFinalR: true,
    strongR: 'h',
    intervocalicRR: 'h',
    plainDentalTiDi: true,
    keepFinalMidE: false,
    suppressPosttonicEpenthesis: false,
    openPretonicMidVowels: true,
    pretonicHarmonyE: false,
    raiseInitialEs: false,
    yodBeforeFinalS: true,
    aspirateSBeforeDn: false,
    baseSpeed: 1.02,
    defaultWarmthWeight: 0.68,
    defaultProsodyWeight: 0.85,
    eqWarmthDb: 1.3,
    eqAirDb: 2.1,
  },

  nordeste_bahia: {
    id: 'nordeste_bahia',
    macroRegion: 'Nordeste',
    shortBadge: 'Nordeste · BA / CE',
    label: 'Baiano & Cearense',
    citiesLabel: 'Salvador · Fortaleza · Feira de Santana · São Luís',
    bcp47Lect: 'pt-BR-x-bahia',
    summary: 'Vogais pretônicas abertas [ɛ / ɔ] combinadas à cadência solar acolhedora de Salvador e Fortaleza.',
    phoneticMarkers: ['Pretônicas abertas [mɛˈʎɔ]', 'Palatalização [ˈnojʧɪ]', 'Cadência solar BA/CE'],
    aoedeRegionalPrompt:
      'com sotaque baiano e nordestino solar autêntico de Salvador e Fortaleza, vogais abertas musicais, simpatia contagiante e sorriso largo na voz',
    showcaseText:
      'Oi, que alegria receber você! Aqui é a Bella, do Instituto Mix na Bahia e no Ceará! Temos turmas abertas em Gastronomia, Beleza e Saúde no melhor horário pra você transformar seu talento em profissão!',
    codaS: 's',
    codaR: 'h',
    finalR: 'h',
    dropFinalR: true,
    strongR: 'h',
    intervocalicRR: 'h',
    plainDentalTiDi: false,
    keepFinalMidE: false,
    suppressPosttonicEpenthesis: false,
    openPretonicMidVowels: true,
    pretonicHarmonyE: false,
    raiseInitialEs: false,
    yodBeforeFinalS: true,
    aspirateSBeforeDn: true,
    baseSpeed: 1.0,
    defaultWarmthWeight: 0.74,
    defaultProsodyWeight: 0.84,
    eqWarmthDb: 1.4,
    eqAirDb: 2.0,
  },

  norte_manaus: {
    id: 'norte_manaus',
    macroRegion: 'Norte',
    shortBadge: 'Norte · AM / PA',
    label: 'Amazônico (Manaus & Belém)',
    citiesLabel: 'Manaus · Belém · Porto Velho · Macapá',
    bcp47Lect: 'pt-BR-x-norte',
    summary: 'Sibilante palatal suave, vogais equilibradas e entonação acolhedora das unidades de Manaus e Belém.',
    phoneticMarkers: ['Unidades Manaus', 'Sibilante suave [ˈkuhsuʃ]', 'Coda /R/ glotal [h]', 'Melodia Norte'],
    aoedeRegionalPrompt:
      'com sotaque nortista manauara e paraense autêntico de Manaus e Belém, entonação suave e melodiosa do Norte do Brasil, chiado leve nos ésses finais e muita simpatia',
    showcaseText:
      'Alô, Manaus e toda a Região Norte! Aqui é a Bella, do Instituto Mix! Nossas unidades do Centro e da Cidade Nova estão com matrículas abertas e laboratórios completos esperando por você!',
    codaS: 'ʃ',
    codaR: 'h',
    finalR: 'h',
    dropFinalR: true,
    strongR: 'h',
    intervocalicRR: 'h',
    plainDentalTiDi: false,
    keepFinalMidE: false,
    suppressPosttonicEpenthesis: false,
    openPretonicMidVowels: false,
    pretonicHarmonyE: false,
    raiseInitialEs: true,
    yodBeforeFinalS: true,
    aspirateSBeforeDn: false,
    baseSpeed: 1.01,
    defaultWarmthWeight: 0.68,
    defaultProsodyWeight: 0.82,
    eqWarmthDb: 1.3,
    eqAirDb: 2.1,
  },

  centro_oeste: {
    id: 'centro_oeste',
    macroRegion: 'Centro-Oeste',
    shortBadge: 'Centro-Oeste · GO / DF / MT',
    label: 'Goiano, Sertanejo & Centro-Oeste (Posse / Goiânia)',
    citiesLabel: 'Posse · Goiânia · Brasília · Campo Grande · Cuiabá',
    bcp47Lect: 'pt-BR-x-caipira',
    summary: 'Pegada vibrante do teaser de Posse/GO, com R retroflexo suave em fim de sílaba (porta, curso) e hospitalidade do Brasil Central.',
    phoneticMarkers: ['Ref. Posse/GO', 'R retroflexo [ˈpɔɻtɐ / ˈkuɻsu]', 'Hospitalidade GO/DF'],
    aoedeRegionalPrompt:
      'com sotaque goiano e centro-oestino autêntico e caloroso de Posse, Goiânia e Brasília, pronunciando o R retroflexo suave do interior em palavras como porta, curso e aberto, com muita energia e sorriso na voz',
    showcaseText:
      'Alô, Posse, Goiânia e todo o Centro-Oeste! Aqui é a Bella, do Instituto Mix! As portas das nossas turmas estão abertas hoje, com cursos práticos pra você crescer de verdade na carreira!',
    codaS: 's',
    codaR: 'ɻ',
    finalR: 'ɻ',
    dropFinalR: true,
    strongR: 'h',
    intervocalicRR: 'h',
    plainDentalTiDi: false,
    keepFinalMidE: false,
    suppressPosttonicEpenthesis: false,
    openPretonicMidVowels: false,
    pretonicHarmonyE: false,
    raiseInitialEs: true,
    yodBeforeFinalS: true,
    aspirateSBeforeDn: false,
    baseSpeed: 1.02,
    defaultWarmthWeight: 0.66,
    defaultProsodyWeight: 0.83,
    eqWarmthDb: 1.3,
    eqAirDb: 2.1,
  },
};

export const MACRO_REGIONS_ORDER: MacroRegionBrazil[] = [
  'Sul',
  'Sudeste',
  'Nordeste',
  'Norte',
  'Centro-Oeste',
  'Nacional',
];

export function listAccentsByMacroRegion(region: MacroRegionBrazil): RegionalPhonologySpec[] {
  return Object.values(BRAZILIAN_ACCENT_SPECS).filter((s) => s.macroRegion === region);
}

export function inferAccentFromUnit(unitOrBusinessId: string, city?: string): BellaAccentId {
  const probe = `${unitOrBusinessId} ${city ?? ''}`
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');

  if (probe.includes('manaus') || probe.includes('belem') || probe.includes('amapa') || probe.includes('acre')) {
    return 'norte_manaus';
  }
  if (
    probe.includes('passo de torres') ||
    probe.includes('criciuma') ||
    probe.includes('veneza') ||
    probe.includes('florianopolis') ||
    probe.includes('joinville')
  ) {
    return 'sul_litoral';
  }
  if (probe.includes('porto alegre') || probe.includes('curitiba') || probe.includes('caxias') || probe.includes('londrina')) {
    return 'sul_gaucho';
  }
  if (probe.includes('rio de janeiro') || probe.includes('niteroi')) {
    return 'sudeste_rj';
  }
  if (
    probe.includes('ouro branco') ||
    probe.includes('belo horizonte') ||
    probe.includes('uberlandia') ||
    probe.includes('minas')
  ) {
    return 'sudeste_mg';
  }
  if (probe.includes('sao paulo') || probe.includes('campinas') || probe.includes('guarulhos')) {
    return 'sudeste_sp';
  }
  if (probe.includes('recife') || probe.includes('joao pessoa') || probe.includes('maceio') || probe.includes('natal')) {
    return 'nordeste_recife';
  }
  if (probe.includes('salvador') || probe.includes('fortaleza') || probe.includes('bahia') || probe.includes('ceara')) {
    return 'nordeste_bahia';
  }
  if (
    probe.includes('posse') ||
    probe.includes('goiania') ||
    probe.includes('brasilia') ||
    probe.includes('cuiaba') ||
    probe.includes('campo grande')
  ) {
    return 'centro_oeste';
  }
  return 'nacional';
}
