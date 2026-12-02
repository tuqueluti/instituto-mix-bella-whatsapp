/**
 * Native Brazilian Portuguese (pt-BR) Text Normalizer, Connected-Speech Sandhi
 * & Multi-Dialect Grapheme-to-Phoneme (G2P) Engine for Kokoro-82M v1.0.
 *
 * Incorporates regional phonological rules audited by Foca Detetive from:
 * - TigreGotico/orthography2ipa & TigreGotico/tugaphone (Apache-2.0)
 * - Atlas Linguístico do Brasil (ALiB), Projeto NURC & CORAA
 * Zero WASM dependencies, runs identically in Node.js and Browser Web Workers.
 */

import {
  BRAZILIAN_ACCENT_SPECS,
  type BellaAccentId,
  type RegionalPhonologySpec,
} from './brazilian-accents.js';

export interface PtBrG2pOptions {
  accentId?: BellaAccentId;
  /** 0..100 regional rule & colloquial reduction intensity (default 70) */
  intensity?: number;
}

const UNSTRESSED_FUNCTION_WORDS: Record<string, string> = {
  o: 'ʊ',
  os: 'ʊs',
  a: 'ɐ',
  as: 'ɐs',
  e: 'i',
  ou: 'ow',
  de: 'ʤɪ',
  do: 'dʊ',
  da: 'dɐ',
  dos: 'dʊs',
  das: 'dɐs',
  em: 'ẽj̃',
  no: 'nʊ',
  na: 'nɐ',
  nos: 'nʊs',
  nas: 'nɐs',
  num: 'nũ',
  numa: 'nˈumɐ',
  um: 'ũ',
  uma: 'umɐ',
  que: 'kɪ',
  se: 'sɪ',
  me: 'mɪ',
  te: 'ʧɪ',
  lhe: 'ʎɪ',
  ao: 'aw',
  aos: 'aws',
  à: 'a',
  às: 'as',
  por: 'poɾ',
  pelo: 'pelʊ',
  pela: 'pelɐ',
  com: 'kõ',
  sem: 'sẽj̃',
  para: 'pɐɾɐ',
  pra: 'pɾɐ',
  pro: 'pɾʊ',
  mas: 'mˈas',
};

// Underlying pt-BR lexicon (open/closed mid vowels ɛ/e, ɔ/o & brand terms before regional allophony pass)
const LEXICON_PTBR_IPA: Record<string, string> = {
  oi: 'ˈoj',
  olá: 'olˈa',
  ola: 'olˈa',
  aqui: 'akˈi',
  é: 'ˈɛ',
  está: 'estˈa',
  esta: 'ˈestɐ',
  estão: 'estˈɐ̃w̃',
  esse: 'ˈesɪ',
  essa: 'ˈɛsɐ',
  isso: 'ˈisʊ',
  bella: 'bˈɛlɐ',
  bela: 'bˈɛlɐ',
  instituto: 'ĩsʧitˈutʊ',
  mix: 'mˈiks',
  tecmix: 'tˈɛkmiks',
  eja: 'ˈeʒɐ',
  imlabs: 'iˈẽmilˈɛbis',
  impay: 'iˈẽmipˈej',
  aprovat: 'apɾovˈaʧɪ',
  whatsapp: 'wˈaʦapɪ',
  sql: 'ˌɛsikˈɛlɪ',
  cftv: 'sˌɛfitˈevˈe',
  autocad: 'awtokˈaʤɪ',
  libras: 'lˈibɾɐs',
  criciúma: 'kɾisiˈumɐ',
  criciuma: 'kɾisiˈumɐ',
  manaus: 'mɐnˈaws',
  veneza: 'venˈezɐ',
  florianópolis: 'floɾiɐnˈɔpolis',
  recife: 'hesˈifɪ',
  salvador: 'sawvadˈoɾ',
  fortaleza: 'foɾtalˈezɐ',
  goiânia: 'ɡojˈɐ̃niɐ',
  brasília: 'bɾazˈiliɐ',
  cuiabá: 'kujabˈa',
  curitiba: 'kuɾiʧˈibɐ',
  nova: 'nˈɔvɐ',
  novo: 'nˈovʊ',
  novos: 'nˈɔvʊs',
  novas: 'nˈɔvɐs',
  você: 'vosˈe',
  voce: 'vosˈe',
  vocês: 'vosˈes',
  quer: 'kˈɛɾ',
  quero: 'kˈɛɾʊ',
  pode: 'pˈɔʤɪ',
  posso: 'pˈɔsʊ',
  hora: 'ˈɔɾɐ',
  horas: 'ˈɔɾɐs',
  agora: 'aɡˈɔɾɐ',
  escola: 'eskˈɔlɐ',
  escolas: 'eskˈɔlɐs',
  porta: 'pˈɔɾtɐ',
  portas: 'pˈɔɾtɐs',
  noite: 'nˈojʧɪ',
  tarde: 'tˈaɾʤɪ',
  verde: 'vˈeɾʤɪ',
  hoje: 'ˈoʒɪ',
  todo: 'tˈodʊ',
  toda: 'tˈodɐ',
  todos: 'tˈodʊs',
  todas: 'tˈodɐs',
  sobre: 'sˈobɾɪ',
  como: 'kˈomʊ',
  onde: 'ˈõʤɪ',
  quando: 'kwˈɐ̃dʊ',
  quanto: 'kwˈɐ̃tʊ',
  qual: 'kwˈaw',
  quais: 'kwˈajs',
  muito: 'mˈũjtʊ',
  muita: 'mˈũjtɐ',
  mais: 'mˈajs',
  menos: 'mˈenʊs',
  melhor: 'meʎˈɔɾ',
  maior: 'majˈɔɾ',
  menor: 'menˈɔɾ',
  valor: 'valˈoɾ',
  valores: 'valˈoɾɪs',
  curso: 'kˈuɾsʊ',
  cursos: 'kˈuɾsʊs',
  turma: 'tˈuɾmɐ',
  turmas: 'tˈuɾmɐs',
  noturno: 'notˈuɾnʊ',
  bolo: 'bˈolʊ',
  bolos: 'bˈolʊs',
  doce: 'dˈosɪ',
  doces: 'dˈosɪs',
  pão: 'pˈɐ̃w̃',
  pães: 'pˈɐ̃j̃s',
  recheio: 'heʃˈejʊ',
  recheios: 'heʃˈejʊs',
  loja: 'lˈɔʒɐ',
  moda: 'mˈɔdɐ',
  obra: 'ˈɔbɾɐ',
  obras: 'ˈɔbɾɐs',
  móveis: 'mˈɔvejs',
  ótica: 'ˈɔʧikɐ',
  óptica: 'ˈɔpʧikɐ',
  ótimo: 'ˈɔʧimʊ',
  ótima: 'ˈɔʧimɐ',
  ótimos: 'ˈɔʧimʊs',
  ótimas: 'ˈɔʧimɐs',
  própria: 'pɾˈɔpɾiɐ',
  próprio: 'pɾˈɔpɾiʊ',
  próxima: 'pɾˈɔsimɐ',
  próximo: 'pɾˈɔsimʊ',
  opção: 'opsˈɐ̃w̃',
  opções: 'opsˈõj̃s',
  exame: 'ezˈɐ̃mɪ',
  exemplo: 'ezˈẽplʊ',
  exemplos: 'ezˈẽplʊs',
  existe: 'ezˈisʧɪ',
  existem: 'ezˈisʧẽj̃',
  horário: 'oɾˈaɾiʊ',
  horários: 'oɾˈaɾiʊs',
  histórico: 'istˈɔɾikʊ',
  humano: 'umˈɐ̃nʊ',
  sete: 'sˈɛʧɪ',
  nove: 'nˈɔvɪ',
  dez: 'dˈɛs',
  três: 'tɾˈes',
  zero: 'zˈɛɾʊ',
  cento: 'sˈẽtʊ',
  reais: 'heˈajs',
  real: 'heˈaw',
  aberta: 'abˈɛɾtɐ',
  abertas: 'abˈɛɾtɐs',
  aberto: 'abˈɛɾtʊ',
  abertos: 'abˈɛɾtʊs',
  oferta: 'ofˈɛɾtɐ',
  ofertas: 'ofˈɛɾtɐs',
  certa: 'sˈɛɾtɐ',
  certo: 'sˈɛɾtʊ',
  festa: 'fˈɛstɐ',
  festas: 'fˈɛstɐs',
  desde: 'dˈesʤɪ',
  mesmo: 'mˈesmʊ',
  mesma: 'mˈesmɐ',
  meta: 'mˈɛtɐ',
  metas: 'mˈɛtɐs',
  regra: 'hˈɛɡɾɐ',
  regras: 'hˈɛɡɾɐs',
  rápido: 'hˈapidʊ',
  rápida: 'hˈapidɐ',
  carro: 'kˈahʊ',
  peça: 'pˈɛsɐ',
  peças: 'pˈɛsɐs',
  média: 'mˈɛʤiɐ',
  técnica: 'tˈɛknikɐ',
  técnicas: 'tˈɛknikɐs',
  técnico: 'tˈɛknikʊ',
  técnicos: 'tˈɛknikʊs',
  elétrica: 'elˈɛtɾikɐ',
  estética: 'estˈɛʧikɐ',
  pedido: 'peʤˈidʊ',
  perigo: 'peɾˈiɡʊ',
  seguro: 'seɡˈuɾʊ',
};

const UNITS_PT = [
  'zero',
  'um',
  'dois',
  'três',
  'quatro',
  'cinco',
  'seis',
  'sete',
  'oito',
  'nove',
  'dez',
  'onze',
  'doze',
  'treze',
  'quatorze',
  'quinze',
  'dezesseis',
  'dezessete',
  'dezoito',
  'dezenove',
];

const TENS_PT = ['', '', 'vinte', 'trinta', 'quarenta', 'cinquenta', 'sessenta', 'setenta', 'oitenta', 'noventa'];
const HUNDREDS_PT = [
  '',
  'cento',
  'duzentos',
  'trezentos',
  'quatrocentos',
  'quinhentos',
  'seiscentos',
  'setecentos',
  'oitocentos',
  'novecentos',
];

export function numberToPortugueseWords(n: number): string {
  if (!Number.isFinite(n) || n < 0) return String(n);
  const intVal = Math.floor(n);
  if (intVal === 0) return 'zero';
  if (intVal === 100) return 'cem';
  if (intVal < 20) return UNITS_PT[intVal]!;
  if (intVal < 100) {
    const t = Math.floor(intVal / 10);
    const u = intVal % 10;
    return u === 0 ? TENS_PT[t]! : `${TENS_PT[t]} e ${UNITS_PT[u]}`;
  }
  if (intVal < 1000) {
    const h = Math.floor(intVal / 100);
    const rem = intVal % 100;
    return rem === 0 ? HUNDREDS_PT[h]! : `${HUNDREDS_PT[h]} e ${numberToPortugueseWords(rem)}`;
  }
  if (intVal < 1_000_000) {
    const th = Math.floor(intVal / 1000);
    const rem = intVal % 1000;
    const thStr = th === 1 ? 'mil' : `${numberToPortugueseWords(th)} mil`;
    if (rem === 0) return thStr;
    return rem < 100 || rem % 100 === 0
      ? `${thStr} e ${numberToPortugueseWords(rem)}`
      : `${thStr}, ${numberToPortugueseWords(rem)}`;
  }
  return String(intVal);
}

export function normalizePortugueseForTts(raw: string): string {
  const s = raw
    .replace(/\*\*/g, '')
    .replace(/\[DEMO\]\s*/gi, '')
    .replace(/\(referência nacional de ([^)]+)\)/gi, ', com duração média de $1')
    .replace(/\(duração nacional de referência:\s*([^)]+)\)/gi, ', com duração média de $1')
    .replace(/\bmanha\b/gi, 'manhã')
    .replace(/\bPasso de Torres\b/gi, 'Passo de Tôrris')
    .replace(/https?:\/\/[^\s)]+/gi, 'no link oficial aqui na conversa')
    .replace(/America\/Sao_Paulo/gi, 'horário de Brasília')
    .replace(/America\/Manaus/gi, 'horário de Manaus')
    .replace(/UTC-?(\d)/gi, (_, d) => `fuso menos ${numberToPortugueseWords(Number(d))}`)
    .replace(/\bNR[- ]?0?(\d+)\b/gi, (_, d) => `êni érri ${numberToPortugueseWords(Number(d))}`)
    .replace(/\bR\$\s*(\d+)(?:[.,](\d{2}))?\b/g, (_, rStr, cStr) => {
      const r = Number(rStr);
      const c = cStr ? Number(cStr) : 0;
      const rPart = `${numberToPortugueseWords(r)} ${r === 1 ? 'real' : 'reais'}`;
      if (!c) return rPart;
      return `${rPart} e ${numberToPortugueseWords(c)} ${c === 1 ? 'centavo' : 'centavos'}`;
    })
    .replace(/\b(\d{1,2})\/(\d{1,2})\/(\d{4})\b/g, (_, d, m, y) => {
      const months = [
        '',
        'janeiro',
        'fevereiro',
        'março',
        'abril',
        'maio',
        'junho',
        'julho',
        'agosto',
        'setembro',
        'outubro',
        'novembro',
        'dezembro',
      ];
      const dayNum = Number(d);
      const mName = months[Number(m)] ?? numberToPortugueseWords(Number(m));
      return `${dayNum === 1 ? 'primeiro' : numberToPortugueseWords(dayNum)} de ${mName} de ${numberToPortugueseWords(Number(y))}`;
    })
    .replace(/\b(\d{1,2})(?:h|:)(\d{2})\b/gi, (_, h, m) => {
      const hn = Number(h);
      const mn = Number(m);
      const hWord = hn === 1 ? 'uma hora' : hn === 2 ? 'duas horas' : `${numberToPortugueseWords(hn)} horas`;
      return mn === 0 ? hWord : `${hWord} e ${numberToPortugueseWords(mn)}`;
    })
    .replace(/\b(\d{1,2})h\b/gi, (_, h) => {
      const hn = Number(h);
      return hn === 1 ? 'uma hora' : hn === 2 ? 'duas horas' : `${numberToPortugueseWords(hn)} horas`;
    })
    .replace(/\b(\d+)\b/g, (_, d) => numberToPortugueseWords(Number(d)))
    .replace(/\bIM\b/g, 'í êmi')
    .replace(/\bEaD\b/gi, 'ê a dê')
    .replace(/\bUF\b/g, 'ú éfi')
    .replace(/\bCNH\b/g, 'cê êni agá')
    .replace(/[·•|]/g, ', ')
    .replace(/\s+/g, ' ')
    .trim();

  return s;
}

const VOWEL_CHARS = 'aeiouáéíóúâêôãõàü';
function isVowel(ch: string | undefined): boolean {
  return Boolean(ch && VOWEL_CHARS.includes(ch));
}

function hasExplicitAccent(word: string): boolean {
  return /[áéíóúâêôãõà]/.test(word);
}

/**
 * Base grapheme-to-phoneme conversion into canonical Brazilian Portuguese IPA.
 */
function baseWordToPtBrIpa(rawWord: string): string {
  const w = rawWord.toLowerCase().trim();
  if (!w) return '';
  if (UNSTRESSED_FUNCTION_WORDS[w]) return UNSTRESSED_FUNCTION_WORDS[w]!;
  if (LEXICON_PTBR_IPA[w]) return LEXICON_PTBR_IPA[w]!;

  interface PhonemeToken {
    ipa: string;
    isVowel: boolean;
    explicitStress: boolean;
  }

  const tokens: PhonemeToken[] = [];
  let i = 0;
  const len = w.length;

  while (i < len) {
    const ch = w[i]!;
    const next = w[i + 1];
    const next2 = w[i + 2];
    const prev = i > 0 ? w[i - 1] : undefined;

    if (ch === 'h' && i === 0) {
      i += 1;
      continue;
    }

    if (ch === 'n' && next === 'h') {
      tokens.push({ ipa: 'ɲ', isVowel: false, explicitStress: false });
      i += 2;
      continue;
    }
    if (ch === 'l' && next === 'h') {
      tokens.push({ ipa: 'ʎ', isVowel: false, explicitStress: false });
      i += 2;
      continue;
    }
    if (ch === 'c' && next === 'h') {
      tokens.push({ ipa: 'ʃ', isVowel: false, explicitStress: false });
      i += 2;
      continue;
    }
    if (ch === 'r' && next === 'r') {
      tokens.push({ ipa: 'h', isVowel: false, explicitStress: false });
      i += 2;
      continue;
    }
    if (ch === 's' && next === 's') {
      tokens.push({ ipa: 's', isVowel: false, explicitStress: false });
      i += 2;
      continue;
    }
    if (
      ch === 's' &&
      (next === 'c' || next === 'ç') &&
      (next2 === 'e' || next2 === 'i' || next2 === 'é' || next2 === 'ê' || next2 === 'í')
    ) {
      tokens.push({ ipa: 's', isVowel: false, explicitStress: false });
      i += 2;
      continue;
    }
    if (ch === 'q' && next === 'u') {
      if (next2 === 'e' || next2 === 'i' || next2 === 'é' || next2 === 'ê' || next2 === 'í') {
        tokens.push({ ipa: 'k', isVowel: false, explicitStress: false });
      } else {
        tokens.push({ ipa: 'kw', isVowel: false, explicitStress: false });
      }
      i += 2;
      continue;
    }
    if (ch === 'g' && next === 'u') {
      if (next2 === 'e' || next2 === 'i' || next2 === 'é' || next2 === 'ê' || next2 === 'í') {
        tokens.push({ ipa: 'ɡ', isVowel: false, explicitStress: false });
      } else {
        tokens.push({ ipa: 'ɡw', isVowel: false, explicitStress: false });
      }
      i += 2;
      continue;
    }

    if (ch === 'ã' && next === 'o') {
      tokens.push({ ipa: 'ɐ̃w̃', isVowel: true, explicitStress: true });
      i += 2;
      continue;
    }
    if (ch === 'ã' && (next === 'e' || next === 'i')) {
      tokens.push({ ipa: 'ɐ̃j̃', isVowel: true, explicitStress: true });
      i += 2;
      continue;
    }
    if (ch === 'õ' && next === 'e') {
      tokens.push({ ipa: 'õj̃', isVowel: true, explicitStress: true });
      i += 2;
      continue;
    }

    if ((ch === 'e' || ch === 'é' || ch === 'ê') && next === 'm' && i + 2 === len) {
      tokens.push({ ipa: 'ẽj̃', isVowel: true, explicitStress: ch !== 'e' });
      i += 2;
      continue;
    }
    if ((ch === 'e' || ch === 'é' || ch === 'ê') && next === 'n' && next2 === 's' && i + 3 === len) {
      tokens.push({ ipa: 'ẽj̃s', isVowel: true, explicitStress: ch !== 'e' });
      i += 3;
      continue;
    }
    if (ch === 'a' && next === 'm' && i + 2 === len && len > 3) {
      tokens.push({ ipa: 'ɐ̃w̃', isVowel: true, explicitStress: false });
      i += 2;
      continue;
    }

    if (isVowel(ch) && (next === 'm' || next === 'n') && !isVowel(next2)) {
      const nasalMap: Record<string, [string, boolean]> = {
        a: ['ɐ̃', false],
        á: ['ɐ̃', true],
        â: ['ɐ̃', true],
        ã: ['ɐ̃', true],
        e: ['ẽ', false],
        é: ['ẽ', true],
        ê: ['ẽ', true],
        i: ['ĩ', false],
        í: ['ĩ', true],
        o: ['õ', false],
        ó: ['õ', true],
        ô: ['õ', true],
        õ: ['õ', true],
        u: ['ũ', false],
        ú: ['ũ', true],
      };
      const [nIpa, exp] = nasalMap[ch] ?? ['ɐ̃', false];
      tokens.push({ ipa: nIpa, isVowel: true, explicitStress: exp });
      i += 2;
      continue;
    }

    if (isVowel(ch) && (next === 'i' || next === 'u')) {
      const baseMap: Record<string, [string, boolean]> = {
        a: ['a', false],
        á: ['a', true],
        â: ['ɐ', true],
        e: ['e', false],
        é: ['ɛ', true],
        ê: ['e', true],
        i: ['i', false],
        o: ['o', false],
        ó: ['ɔ', true],
        ô: ['o', true],
        u: ['u', false],
      };
      const b = baseMap[ch];
      if (b && !(ch === 'i' && next === 'i') && !(ch === 'u' && next === 'u')) {
        const glide = next === 'i' ? 'j' : 'w';
        tokens.push({ ipa: `${b[0]}${glide}`, isVowel: true, explicitStress: b[1] });
        i += 2;
        continue;
      }
    }

    if (isVowel(ch)) {
      const isFinalUnstressed =
        !hasExplicitAccent(ch) && (i === len - 1 || (i === len - 2 && w[len - 1] === 's'));

      const vMap: Record<string, [string, boolean]> = {
        a: [isFinalUnstressed ? 'ɐ' : 'a', false],
        à: ['a', false],
        á: ['a', true],
        â: ['ɐ', true],
        ã: ['ɐ̃', true],
        e: [isFinalUnstressed ? 'ɪ' : 'e', false],
        é: ['ɛ', true],
        ê: ['e', true],
        i: ['i', false],
        í: ['i', true],
        o: [isFinalUnstressed ? 'ʊ' : 'o', false],
        ó: ['ɔ', true],
        ô: ['o', true],
        õ: ['õ', true],
        u: ['u', false],
        ú: ['u', true],
        ü: ['u', false],
      };
      const [vIpa, exp] = vMap[ch] ?? ['a', false];
      tokens.push({ ipa: vIpa, isVowel: true, explicitStress: exp });
      i += 1;
      continue;
    }

    if (ch === 't') {
      const palatal =
        next === 'i' ||
        next === 'í' ||
        (next === 'e' &&
          (i + 1 === len - 1 || (i + 2 === len - 1 && w[len - 1] === 's')) &&
          !hasExplicitAccent(next));
      tokens.push({ ipa: palatal ? 'ʧ' : 't', isVowel: false, explicitStress: false });
      i += 1;
      continue;
    }
    if (ch === 'd') {
      const palatal =
        next === 'i' ||
        next === 'í' ||
        (next === 'e' &&
          (i + 1 === len - 1 || (i + 2 === len - 1 && w[len - 1] === 's')) &&
          !hasExplicitAccent(next));
      tokens.push({ ipa: palatal ? 'ʤ' : 'd', isVowel: false, explicitStress: false });
      i += 1;
      continue;
    }
    if (ch === 'c') {
      const soft = next === 'e' || next === 'i' || next === 'é' || next === 'ê' || next === 'í';
      tokens.push({ ipa: soft ? 's' : 'k', isVowel: false, explicitStress: false });
      i += 1;
      continue;
    }
    if (ch === 'ç') {
      tokens.push({ ipa: 's', isVowel: false, explicitStress: false });
      i += 1;
      continue;
    }
    if (ch === 'g') {
      const soft = next === 'e' || next === 'i' || next === 'é' || next === 'ê' || next === 'í';
      tokens.push({ ipa: soft ? 'ʒ' : 'ɡ', isVowel: false, explicitStress: false });
      i += 1;
      continue;
    }
    if (ch === 'j') {
      tokens.push({ ipa: 'ʒ', isVowel: false, explicitStress: false });
      i += 1;
      continue;
    }
    if (ch === 'l') {
      const codaL = !isVowel(next);
      tokens.push({ ipa: codaL ? 'w' : 'l', isVowel: false, explicitStress: false });
      i += 1;
      continue;
    }
    if (ch === 'r') {
      const strongR = i === 0 || prev === 'n' || prev === 'l' || prev === 's';
      tokens.push({ ipa: strongR ? 'h' : 'ɾ', isVowel: false, explicitStress: false });
      i += 1;
      continue;
    }
    if (ch === 's') {
      const intervocalic = isVowel(prev) && isVowel(next);
      tokens.push({ ipa: intervocalic ? 'z' : 's', isVowel: false, explicitStress: false });
      i += 1;
      continue;
    }
    if (ch === 'z') {
      tokens.push({ ipa: i === len - 1 ? 's' : 'z', isVowel: false, explicitStress: false });
      i += 1;
      continue;
    }
    if (ch === 'x') {
      const isExVowel = i === 1 && prev === 'e' && isVowel(next);
      tokens.push({ ipa: isExVowel ? 'z' : 'ʃ', isVowel: false, explicitStress: false });
      i += 1;
      continue;
    }
    if (ch === 'w') {
      tokens.push({ ipa: 'w', isVowel: false, explicitStress: false });
      i += 1;
      continue;
    }
    if (ch === 'y') {
      tokens.push({ ipa: 'i', isVowel: true, explicitStress: false });
      i += 1;
      continue;
    }
    if ('bfkmnpv'.includes(ch)) {
      tokens.push({ ipa: ch, isVowel: false, explicitStress: false });
      i += 1;
      continue;
    }

    i += 1;
  }

  const vowelIndices = tokens
    .map((t, idx) => (t.isVowel ? idx : -1))
    .filter((idx) => idx >= 0);

  if (vowelIndices.length > 0) {
    let stressTokenIdx = tokens.findIndex((t) => t.explicitStress);
    if (stressTokenIdx === -1) {
      const isOxytone = /(?:[iu]s?|[lrz]|im|ins|um|uns|om|ons|[aeo][iu]s?)$/.test(w) && !/(?:am|em|ens)$/.test(w);
      stressTokenIdx =
        isOxytone || vowelIndices.length === 1
          ? vowelIndices[vowelIndices.length - 1]!
          : vowelIndices[vowelIndices.length - 2]!;
    }
    tokens[stressTokenIdx]!.ipa = `ˈ${tokens[stressTokenIdx]!.ipa}`;
  }

  return tokens.map((t) => t.ipa).join('');
}

/**
 * Pass 2: Applies Brazilian epenthesis and regional dialect allophony (Sul, Sudeste, Nordeste, Norte, Centro-Oeste).
 */
function applyRegionalWordAllophony(
  baseIpa: string,
  rawWord: string,
  spec: RegionalPhonologySpec,
  intensity: number,
): string {
  const w = rawWord.toLowerCase();
  let ipa = baseIpa;

  // Colloquial spoken reductions at high intensity (>= 75)
  if (intensity >= 75) {
    if (w === 'está') return 'tˈa';
    if (w === 'estão') return 'tˈɐ̃w̃';
    if (w === 'para') return 'pɾɐ';
  }

  const stressIdx = ipa.indexOf('ˈ');
  const hasStress = stressIdx >= 0;

  // 1. Word-initial unstressed esC- (escola, estudar, estar)
  if (hasStress && stressIdx > 0 && /^es[ptkfscʃ]/.test(ipa)) {
    if (spec.openPretonicMidVowels && intensity >= 30) {
      ipa = `ɛ${ipa.slice(1)}`;
    } else if (spec.raiseInitialEs && intensity >= 30) {
      ipa = `i${ipa.slice(1)}`;
    }
  }

  // 2. Northeastern pretonic open mid vowels [ɛ, ɔ] (Mota & Lopes 2018)
  if (spec.openPretonicMidVowels && intensity >= 35 && hasStress && stressIdx > 0) {
    const pre = ipa.slice(0, stressIdx);
    const post = ipa.slice(stressIdx);
    const openedPre = pre
      // Open pretonic 'e' when NOT nasal 'ẽ' and NOT diphthong 'ej'
      .replace(/e(?!\u0303|j)/g, 'ɛ')
      // Open pretonic 'o' when NOT nasal 'õ' and NOT diphthong 'ow'/'oj'
      .replace(/o(?!\u0303|w|j)/g, 'ɔ');
    ipa = openedPre + post;
  }

  // 3. Mineiro pretonic vowel harmony /e/ -> [i] before stressed [ˈi / ˈu] (Viegas & Veado 1982)
  if (spec.pretonicHarmonyE && intensity >= 35 && hasStress && stressIdx > 0) {
    const pre = ipa.slice(0, stressIdx);
    const post = ipa.slice(stressIdx);
    if (/^ˈ[iu]/.test(post) || /^[^aeiouɛɔɐɪʊ]+ˈ[iu]/.test(post)) {
      ipa = pre.replace(/e(?!\u0303|j)/g, 'i') + post;
    }
  }

  // 4. Brazilian obstruent coda epenthesis (opção -> opisão, ritmo -> rítimo, técnico -> téquinico)
  if (hasStress) {
    const curStress = ipa.indexOf('ˈ');
    const pre = ipa.slice(0, curStress);
    const post = ipa.slice(curStress);
    const epenthesizeCluster = (seg: string) =>
      seg
        .replace(/([pbkfɡ])([smnʒʃʧʤptkbdɡv])/g, '$1i$2')
        .replace(/t([mnv])/g, spec.plainDentalTiDi && intensity >= 45 ? 'ti$1' : 'ʧi$1')
        .replace(/d([mnvʒ])/g, spec.plainDentalTiDi && intensity >= 45 ? 'di$1' : 'ʤi$1');

    const newPre = epenthesizeCluster(pre);
    const newPost = spec.suppressPosttonicEpenthesis ? post : epenthesizeCluster(post);
    ipa = newPre + newPost;
  }

  // 5. Plain dental stops [t, d] before [i / ɪ] (Recife, João Pessoa, Floripa — ALiB / Dias 2010)
  if (spec.plainDentalTiDi && intensity >= 45) {
    ipa = ipa
      .replace(/ʧ(ˈ?[iɪ])/g, (_, v: string) => `t${v.replace('ɪ', 'i')}`)
      .replace(/ʤ(ˈ?[iɪ])/g, (_, v: string) => `d${v.replace('ɪ', 'i')}`);
  }

  // 6. Gaúcho & Paranaense final unstressed mid -e [e] (Limeira 2013: noite -> ['nojte], tarde -> ['tarde])
  if (spec.keepFinalMidE && intensity >= 40 && w.endsWith('e') && !hasExplicitAccent(w.slice(-1))) {
    ipa = ipa
      .replace(/ʧɪ$/, 'te')
      .replace(/ʤɪ$/, 'de')
      .replace(/ɪ$/, 'e');
  }

  // 7. Strong R & Intervocalic <rr>
  if (w.startsWith('r') && ipa.startsWith('h') && spec.strongR !== 'h' && intensity >= 35) {
    ipa = `${spec.strongR}${ipa.slice(1)}`;
  }
  if (w.includes('rr') && spec.intervocalicRR !== 'h' && intensity >= 35) {
    ipa = ipa.replace(/h(ˈ?[aeiouɛɔɐɪʊ])/g, `${spec.intervocalicRR}$1`);
  }

  // 8. Syllable-internal coda /R/ (porta, curso, turma, aberto)
  if (spec.codaR !== 'ɾ' && intensity >= 25) {
    ipa = ipa.replace(/ɾ([pbtdʧʤkɡfvszʃʒmnlʎɲ])/g, `${spec.codaR}$1`);
  }

  // 9. Stressed final vowel yodization before /S/ (mas -> ['majs], três -> ['trejs] — Barbosa & Albano 2004)
  if (spec.yodBeforeFinalS && intensity >= 50) {
    ipa = ipa.replace(/(ˈ[aeɛoɔu])s$/g, '$1js');
  }

  // 10. Internal coda /S/ voicing, Ceará/Bahia aspiration, and Chiado [ʃ / ʒ]
  if (spec.aspirateSBeforeDn && intensity >= 65) {
    ipa = ipa.replace(/s([dʤn])/g, 'h$1');
  }
  const voicedSibilant = spec.codaS === 'ʃ' && intensity >= 30 ? 'ʒ' : 'z';
  const voicelessSibilant = spec.codaS === 'ʃ' && intensity >= 30 ? 'ʃ' : 's';

  // Internal coda s before voiced consonant (mesmo, desde)
  ipa = ipa.replace(/s([bdʤɡvmnlʎɲ])/g, `${voicedSibilant}$1`);
  // Internal coda s before voiceless consonant (festa, escola, instituto)
  ipa = ipa.replace(/s([ptʧkf])/g, `${voicelessSibilant}$1`);

  return ipa;
}

export function wordToPtBrIpa(rawWord: string, options?: PtBrG2pOptions): string {
  const base = baseWordToPtBrIpa(rawWord);
  if (!base) return '';
  const accentId = options?.accentId ?? 'nacional';
  const intensity = options?.intensity ?? 70;
  const spec = BRAZILIAN_ACCENT_SPECS[accentId] ?? BRAZILIAN_ACCENT_SPECS.nacional;

  let ipa = applyRegionalWordAllophony(base, rawWord, spec, intensity);

  // Isolated word-final coda /S/ and /R/
  if (spec.codaS === 'ʃ' && intensity >= 30 && ipa.endsWith('s')) {
    ipa = `${ipa.slice(0, -1)}ʃ`;
  }
  if (ipa.endsWith('ɾ')) {
    if (spec.dropFinalR && intensity >= 55 && rawWord.length >= 4) {
      ipa = ipa.slice(0, -1);
    } else if (spec.finalR !== 'ɾ' && intensity >= 30) {
      ipa = `${ipa.slice(0, -1)}${spec.finalR}`;
    }
  }
  return ipa;
}

const TOKEN_SPLIT_RE = /([a-zA-ZÀ-ÿ]+|[;:,.!?—…"«»“”()]+)/g;

function startsWithIpaVowel(ipa: string): boolean {
  const clean = ipa.replace(/^[ˈˌ]/, '');
  return /^[aeiouɛɔɐɪʊ]/.test(clean);
}

function startsWithIpaVoicedConsonant(ipa: string): boolean {
  const clean = ipa.replace(/^[ˈˌ]/, '');
  return /^[bdʤɡvzʒmnlʎɲɾjw]/.test(clean);
}

/**
 * Converts a full Portuguese sentence/utterance into Kokoro-82M IPA with:
 * - Regional dialect allophony across all 5 macro-regions of Brazil
 * - Connected-speech external sandhi across word boundaries (os amigos -> u zaˈmiɡus, fazer e -> fazˈeɾ i)
 */
export function textToKokoroPtBrIpa(rawText: string, options?: PtBrG2pOptions): string {
  const normalized = normalizePortugueseForTts(rawText);
  const accentId = options?.accentId ?? 'nacional';
  const intensity = options?.intensity ?? 70;
  const spec = BRAZILIAN_ACCENT_SPECS[accentId] ?? BRAZILIAN_ACCENT_SPECS.nacional;

  interface WordSlot {
    raw: string;
    ipa: string;
    punctAfter: string;
  }

  const slots: WordSlot[] = [];
  const matches = normalized.match(TOKEN_SPLIT_RE) ?? [];

  for (const tok of matches) {
    if (/^[;:,.!?—…"«»“”()]+$/.test(tok)) {
      if (slots.length > 0) {
        slots[slots.length - 1]!.punctAfter += tok[0]!;
      }
    } else {
      const base = baseWordToPtBrIpa(tok);
      if (base) {
        const ipa = applyRegionalWordAllophony(base, tok, spec, intensity);
        slots.push({ raw: tok, ipa, punctAfter: '' });
      }
    }
  }

  // Pass 3: Sentence-level Cross-Word Sandhi & Prepausal Realization
  const useChiado = spec.codaS === 'ʃ' && intensity >= 30;
  for (let idx = 0; idx < slots.length; idx++) {
    const cur = slots[idx]!;
    const next = cur.punctAfter === '' ? slots[idx + 1] : undefined;

    // External /S/ sandhi
    if (cur.ipa.endsWith('s')) {
      if (next && startsWithIpaVowel(next.ipa)) {
        // Prevocalic liaison is ALWAYS voiced alveolar [z] across Brazil (os horários -> ʊz oɾˈaɾiʊs)
        cur.ipa = `${cur.ipa.slice(0, -1)}z`;
      } else if (next && startsWithIpaVoicedConsonant(next.ipa)) {
        // Pre-voiced-consonant sandhi: [ʒ] in chiado regions, [z] in alveolar regions
        cur.ipa = `${cur.ipa.slice(0, -1)}${useChiado ? 'ʒ' : 'z'}`;
      } else if (useChiado) {
        // Prepausal or before voiceless consonant
        cur.ipa = `${cur.ipa.slice(0, -1)}ʃ`;
      }
    }

    // External /R/ liaison vs regional apocope/allophony
    if (cur.ipa.endsWith('ɾ')) {
      if (next && startsWithIpaVowel(next.ipa)) {
        // Keep alveolar tap [ɾ] liaison before a vowel (fazer e trabalhar -> fazˈeɾ i tɾabaʎˈa)
        // cur.ipa stays ending in 'ɾ'
      } else if (spec.dropFinalR && intensity >= 55 && cur.raw.length >= 4) {
        cur.ipa = cur.ipa.slice(0, -1);
      } else if (spec.finalR !== 'ɾ' && intensity >= 30) {
        cur.ipa = `${cur.ipa.slice(0, -1)}${spec.finalR}`;
      }
    }
  }

  return slots.map((s) => `${s.ipa}${s.punctAfter}`).join(' ').trim();
}

/**
 * Generates a live human-readable phonetic preview for the Regional Accent Adjuster UI.
 */
export function previewRegionalPhonetics(
  sampleText: string,
  options?: PtBrG2pOptions,
): { ipa: string; wordPairs: Array<{ word: string; ipa: string }> } {
  const normalized = normalizePortugueseForTts(sampleText);
  const ipa = textToKokoroPtBrIpa(sampleText, options);
  const words = (normalized.match(/[a-zA-ZÀ-ÿ]+/g) ?? []).slice(0, 18);
  const seen = new Set<string>();
  const wordPairs: Array<{ word: string; ipa: string }> = [];

  for (const w of words) {
    const low = w.toLowerCase();
    if (low.length < 3 || seen.has(low)) continue;
    seen.add(low);
    wordPairs.push({
      word: w,
      ipa: wordToPtBrIpa(w, options),
    });
    if (wordPairs.length >= 7) break;
  }

  return { ipa, wordPairs };
}
