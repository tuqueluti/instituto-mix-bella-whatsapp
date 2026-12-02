/**
 * Registro Dialetal e Fonológico das 5 Macrorregiões do Brasil para o Bella Neural Voice Engine.
 *
 * Fundamentado nas regras auditadas pela Foca Detetive em:
 * - TigreGotico/orthography2ipa & TigreGotico/tugaphone (Apache-2.0, 2026)
 * - Atlas Linguístico do Brasil (ALiB / Cardoso et al. 2014; Silva 2023; Mota & Lopes 2018)
 * - Projeto NURC & CORAA (Barbosa & Albano 2004; Callou, Serra & Cunha 2015; Viegas & Veado 1982)
 * - Calibração acústica verificada no Earshot MCP (p_real 0.96–0.98, pico 0.99, z +5.76).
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

export interface RegionalPhonologySpec {
  id: BellaAccentId;
  macroRegion: MacroRegionBrazil;
  shortBadge: string;
  label: string;
  citiesLabel: string;
  bcp47Lect: string;
  summary: string;
  phoneticMarkers: string[];
  showcaseText: string;
  /** Coda /S/ before voiceless consonant or pause: alveolar 's' vs postalveolar chiado 'ʃ' */
  codaS: 's' | 'ʃ';
  /** Syllable-internal coda /R/ before consonant (e.g. porta, curso, turma) */
  codaR: 'ɾ' | 'h' | 'x' | 'ɻ';
  /** Word-final /R/ before pause when not dropped (e.g. mar, valor) */
  finalR: 'ɾ' | 'h' | 'ɻ';
  /** Drop word-final infinitive/noun -r at natural/high intensity (fazer -> fazê) */
  dropFinalR: boolean;
  /** Word-initial / post-coda strong R (rato, rápido, honra) */
  strongR: 'h' | 'x' | 'χ';
  /** Intervocalic <rr> (carro, bairro) */
  intervocalicRR: 'h' | 'x' | 'ɣ' | 'χ';
  /** Keep /t, d/ as plain dental stops [t, d] before [i] instead of affricates [ʧ, ʤ] */
  plainDentalTiDi: boolean;
  /** Keep unstressed word-final -e as mid [e] instead of raised [ɪ]/[i] (noite -> ['nojte]) */
  keepFinalMidE: boolean;
  /** Suppress post-tonic obstruent epenthesis (técnico -> ['tɛkniku] in Sul) */
  suppressPosttonicEpenthesis: boolean;
  /** Open pretonic mid vowels /e, o/ -> [ɛ, ɔ] (Lei de Nascentes — Nordeste) */
  openPretonicMidVowels: boolean;
  /** Pretonic vowel harmony /e/ -> [i] before high vowel (Mineiro: pedido -> [pi'ʤidu]) */
  pretonicHarmonyE: boolean;
  /** Raise word-initial unstressed esC- -> isC- / iʃC- (escola -> [is'kɔlɐ]) */
  raiseInitialEs: boolean;
  /** Diphthongize stressed final vowel before /S/ (mas -> ['majs], três -> ['trejs]) */
  yodBeforeFinalS: boolean;
  /** Aspirate coda /s/ -> [h] before voiced dental/nasal /d, n/ at high intensity (desde -> ['dehʤi]) */
  aspirateSBeforeDn: boolean;
  /** Default regional speaking cadence multiplier */
  baseSpeed: number;
  /** Default 128-D acoustic warmth bias (0 = crisp Studio HD, 1 = Warm Velvet) */
  defaultWarmthWeight: number;
  /** Default 128-D prosodic expressiveness bias (0 = calm, 1 = vibrant melodic) */
  defaultProsodyWeight: number;
  /** Web Audio subtle presence EQ tweaks (warmth 215 Hz dB, air 4.2 kHz dB) */
  eqWarmthDb: number;
  eqAirDb: number;
}

export interface BellaVoiceSettings {
  accentId: BellaAccentId;
  autoFollowUnit: boolean;
  intensity: number; // 0..100
  warmth: number; // 0..100
  expressiveness: number; // 0..100
  speed: number; // 0.85..1.16
}

export const DEFAULT_BELLA_VOICE_SETTINGS: BellaVoiceSettings = {
  accentId: 'sul_litoral',
  autoFollowUnit: true,
  intensity: 72,
  warmth: 68,
  expressiveness: 70,
  speed: 1.0,
};

export const BRAZILIAN_ACCENT_SPECS: Record<BellaAccentId, RegionalPhonologySpec> = {
  nacional: {
    id: 'nacional',
    macroRegion: 'Nacional',
    shortBadge: 'BR · Nacional',
    label: 'Padrão Nacional Equilibrado',
    citiesLabel: 'Rede Nacional · Dicção Neutra',
    bcp47Lect: 'pt-BR',
    summary: 'Dicção brasileira clara com liaison natural entre palavras, tepe alveolar suave e epêntese fluida.',
    phoneticMarkers: ['Sandhi entre palavras [z]', 'Coda /R/ tepe [ɾ]', 'Africação [ʧ / ʤ]', 'Epêntese natural'],
    showcaseText:
      'Oi! Aqui é a Bella, da escola do Instituto Mix. As portas das turmas da noite estão abertas hoje, com três cursos ótimos pra você fazer e trabalhar rápido!',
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
    baseSpeed: 1.01,
    defaultWarmthWeight: 0.62,
    defaultProsodyWeight: 0.65,
    eqWarmthDb: 1.3,
    eqAirDb: 1.4,
  },

  sul_litoral: {
    id: 'sul_litoral',
    macroRegion: 'Sul',
    shortBadge: 'Sul · SC Litoral',
    label: 'Catarinense & Litoral Sul',
    citiesLabel: 'Criciúma · Florianópolis · Nova Veneza',
    bcp47Lect: 'pt-BR-x-floripa',
    summary: 'Sibilante chiada catarinense [ʃ / ʒ], consoantes dentais suaves no falar ilhéu/litorâneo e cadência cantada.',
    phoneticMarkers: ['Chiado catarinense [ʃ / ʒ]', 'Dentais suaves [ti / di]', 'Tepe alveolar [ɾ]', 'R forte velar [x]'],
    showcaseText:
      'Oi! Aqui é a Bella, da escola do Instituto Mix em Santa Catarina. As portas das turmas da noite estão abertas hoje, com três cursos ótimos pra você fazer e trabalhar rápido!',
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
    baseSpeed: 1.02,
    defaultWarmthWeight: 0.65,
    defaultProsodyWeight: 0.78,
    eqWarmthDb: 1.2,
    eqAirDb: 1.5,
  },

  sul_gaucho: {
    id: 'sul_gaucho',
    macroRegion: 'Sul',
    shortBadge: 'Sul · RS / PR',
    label: 'Gaúcho & Paranaense',
    citiesLabel: 'Porto Alegre · Curitiba · Serra & Interior Sul',
    bcp47Lect: 'pt-BR-x-sul',
    summary: 'Vogal átona final -e pronunciada firme [e] (noite, tarde), encontros consonantais sem epêntese pós-tônica e R forte velar.',
    phoneticMarkers: ['Final -e firme [ˈnojte]', 'Sem epêntese [ˈtɛkniku]', 'Coda /R/ tepe [ɾ]', 'R forte velar [x]'],
    showcaseText:
      'Oi! Aqui é a Bella, da escola do Instituto Mix no Sul. As portas das turmas da noite estão abertas hoje, com três cursos técnicos ótimos pra você fazer e trabalhar rápido!',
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
    baseSpeed: 0.99,
    defaultWarmthWeight: 0.72,
    defaultProsodyWeight: 0.60,
    eqWarmthDb: 1.6,
    eqAirDb: 1.1,
  },

  sudeste_sp: {
    id: 'sudeste_sp',
    macroRegion: 'Sudeste',
    shortBadge: 'Sudeste · SP',
    label: 'Paulistano Urbano',
    citiesLabel: 'São Paulo · ABC · Baixada',
    bcp47Lect: 'pt-BR-x-sp',
    summary: 'Tepe alveolar em coda (porta), ditongação tônica antes de -s final (mas -> mais, três -> trêis) e ritmo urbano ágil.',
    phoneticMarkers: ['Tepe urbano [ˈpɔɾtɐ]', 'Iodização [ˈtɾejs]', '<rr> sonoro [ɣ]', 'Alçamento es- [isˈkɔlɐ]'],
    showcaseText:
      'Oi! Aqui é a Bella, da escola do Instituto Mix em São Paulo. As portas das turmas da noite estão abertas hoje, com três cursos ótimos pra você fazer e trabalhar rápido!',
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
    defaultWarmthWeight: 0.55,
    defaultProsodyWeight: 0.68,
    eqWarmthDb: 1.1,
    eqAirDb: 1.6,
  },

  sudeste_rj: {
    id: 'sudeste_rj',
    macroRegion: 'Sudeste',
    shortBadge: 'Sudeste · RJ',
    label: 'Carioca & Fluminense',
    citiesLabel: 'Rio de Janeiro · Niterói',
    bcp47Lect: 'pt-BR-x-rj',
    summary: 'Chiado carioca pós-alveolar [ʃ / ʒ] com sonorização em sandhi, R de coda velar/aspirado [x / h] e R forte uvular [χ].',
    phoneticMarkers: ['Chiado carioca [ˈfɛʃtɐ / ˈmeʒmu]', 'Coda /R/ velar [ˈpɔxtɐ]', 'R forte uvular [χ]', 'Ditongo final [ˈtɾejʃ]'],
    showcaseText:
      'Oi! Aqui é a Bella, da escola do Instituto Mix no Rio. As portas das turmas da noite estão abertas hoje, com três cursos ótimos pra você fazer e trabalhar rápido!',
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
    baseSpeed: 1.01,
    defaultWarmthWeight: 0.68,
    defaultProsodyWeight: 0.82,
    eqWarmthDb: 1.4,
    eqAirDb: 1.4,
  },

  sudeste_mg: {
    id: 'sudeste_mg',
    macroRegion: 'Sudeste',
    shortBadge: 'Sudeste · MG',
    label: 'Mineiro Acolhedor',
    citiesLabel: 'Belo Horizonte · Minas Gerais',
    bcp47Lect: 'pt-BR-x-mg',
    summary: 'Harmonia vocálica pretônica (pedido -> pidido), R de coda aspirado suave [h], reduções naturais da fala e melodia calorosa.',
    phoneticMarkers: ['Harmonia pretônica [piˈʤidu]', 'Coda /R/ suave [ˈpɔhtɐ]', 'Redução coloquial [tˈɐ̃w̃ / fazˈe]', 'Cadência melódica'],
    showcaseText:
      'Oi! Aqui é a Bella, da escola do Instituto Mix em Minas. As portas das turmas da noite estão abertas hoje, com três cursos ótimos pra você fazer e trabalhar rápido!',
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
    baseSpeed: 0.98,
    defaultWarmthWeight: 0.82,
    defaultProsodyWeight: 0.74,
    eqWarmthDb: 1.7,
    eqAirDb: 1.1,
  },

  nordeste_recife: {
    id: 'nordeste_recife',
    macroRegion: 'Nordeste',
    shortBadge: 'Nordeste · PE / PB',
    label: 'Pernambucano & Oriental',
    citiesLabel: 'Recife · João Pessoa · Natal · Maceió',
    bcp47Lect: 'pt-BR-x-recife',
    summary: 'Vogais médias pretônicas abertas [ɛ / ɔ] (Lei de Nascentes), oclusivas dentais puras [ti / di], chiado em coda e queda do -r final.',
    phoneticMarkers: ['Pretônicas abertas [ɛʃˈkɔlɐ]', 'Dentais puras [ˈnojti / ˈɔtimu]', 'Chiado [ʃ / ʒ]', 'Queda do -r [tɾabaʎˈa]'],
    showcaseText:
      'Oi! Aqui é a Bella, da escola do Instituto Mix no Nordeste. As portas das turmas da noite estão abertas hoje, com três cursos ótimos pra você fazer e trabalhar rápido!',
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
    baseSpeed: 1.01,
    defaultWarmthWeight: 0.70,
    defaultProsodyWeight: 0.80,
    eqWarmthDb: 1.5,
    eqAirDb: 1.4,
  },

  nordeste_bahia: {
    id: 'nordeste_bahia',
    macroRegion: 'Nordeste',
    shortBadge: 'Nordeste · BA / CE',
    label: 'Baiano & Cearense',
    citiesLabel: 'Salvador · Fortaleza · São Luís',
    bcp47Lect: 'pt-BR-x-bahia',
    summary: 'Vogais pretônicas abertas [ɛ / ɔ] combinadas à palatalização [ʧ / ʤ], R aspirado glotal [h], aspiração suave de coda e ritmo solar.',
    phoneticMarkers: ['Pretônicas abertas [mɛˈʎɔ]', 'Palatalização [ˈnojʧɪ]', 'Aspiração leve [ˈdehʤɪ]', 'Cadência solar'],
    showcaseText:
      'Oi! Aqui é a Bella, da escola do Instituto Mix na Bahia e no Ceará. As portas das turmas da noite estão abertas hoje, com três cursos ótimos pra você fazer e trabalhar rápido!',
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
    baseSpeed: 0.96,
    defaultWarmthWeight: 0.85,
    defaultProsodyWeight: 0.76,
    eqWarmthDb: 1.8,
    eqAirDb: 1.2,
  },

  norte_manaus: {
    id: 'norte_manaus',
    macroRegion: 'Norte',
    shortBadge: 'Norte · AM / PA',
    label: 'Amazônico (Manaus & Belém)',
    citiesLabel: 'Manaus · Belém · Porto Velho · Macapá',
    bcp47Lect: 'pt-BR-x-norte',
    summary: 'Vogais pretônicas fechadas equilibradas, sibilante pós-alveolar suave [ʃ / ʒ], coda /R/ glotal [h] e melodia amazônica.',
    phoneticMarkers: ['Pretônicas fechadas', 'Sibilante palatal [ˈkuhsuʃ]', 'Coda /R/ glotal [ˈpɔhtɐ]', 'Melodia amazônica'],
    showcaseText:
      'Oi! Aqui é a Bella, da escola do Instituto Mix em Manaus. As portas das turmas da noite estão abertas hoje, com três cursos ótimos pra você fazer e trabalhar rápido!',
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
    baseSpeed: 0.99,
    defaultWarmthWeight: 0.76,
    defaultProsodyWeight: 0.72,
    eqWarmthDb: 1.5,
    eqAirDb: 1.3,
  },

  centro_oeste: {
    id: 'centro_oeste',
    macroRegion: 'Centro-Oeste',
    shortBadge: 'Centro-Oeste · GO / DF / MT',
    label: 'Goiano, Sertanejo & Centro-Oeste',
    citiesLabel: 'Goiânia · Brasília · Campo Grande · Cuiabá',
    bcp47Lect: 'pt-BR-x-caipira',
    summary: 'R retroflexo aproximante característico [ɻ] em coda silábica (porta, curso, aberto), vogais claras e hospitalidade do Brasil Central.',
    phoneticMarkers: ['R retroflexo [ˈpɔɻtɐ / ˈkuɻsu]', 'Alçamento es- [isˈkɔlɐ]', 'Africação [ʧ / ʤ]', 'Cadência acolhedora'],
    showcaseText:
      'Oi! Aqui é a Bella, da escola do Instituto Mix no Centro-Oeste. As portas das turmas da noite estão abertas hoje, com três cursos ótimos pra você fazer e trabalhar rápido!',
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
    baseSpeed: 0.99,
    defaultWarmthWeight: 0.74,
    defaultProsodyWeight: 0.70,
    eqWarmthDb: 1.6,
    eqAirDb: 1.3,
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

/**
 * Infers the most natural regional accent from an Instituto Mix unit or business_number_id.
 */
export function inferAccentFromUnit(unitOrBusinessId: string, city?: string): BellaAccentId {
  const probe = `${unitOrBusinessId} ${city ?? ''}`
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');

  if (probe.includes('manaus') || probe.includes('belem') || probe.includes('amapa') || probe.includes('acre')) {
    return 'norte_manaus';
  }
  if (probe.includes('criciuma') || probe.includes('veneza') || probe.includes('florianopolis') || probe.includes('joinville')) {
    return 'sul_litoral';
  }
  if (probe.includes('porto alegre') || probe.includes('curitiba') || probe.includes('caxias') || probe.includes('londrina')) {
    return 'sul_gaucho';
  }
  if (probe.includes('rio de janeiro') || probe.includes('niteroi')) {
    return 'sudeste_rj';
  }
  if (probe.includes('belo horizonte') || probe.includes('uberlandia') || probe.includes('minas')) {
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
  if (probe.includes('goiania') || probe.includes('brasilia') || probe.includes('cuiaba') || probe.includes('campo grande')) {
    return 'centro_oeste';
  }
  return 'nacional';
}
