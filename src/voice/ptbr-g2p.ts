/**
 * Native Brazilian Portuguese (pt-BR) Text Normalizer & Grapheme-to-Phoneme (G2P)
 * calibrated directly for Kokoro-82M v1.0 IPA vocabulary (pf_dora / Bella style vectors).
 * Zero WASM dependencies, MIT-clean, works identically in Node.js and Browser Web Workers.
 */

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
  mas: 'mɐs',
};

// High-frequency & domain lexicon overrides (open/closed mid vowels ɛ/e, ɔ/o & brand terms)
const LEXICON_PTBR_IPA: Record<string, string> = {
  oi: 'ˈoj',
  olá: 'olˈa',
  ola: 'olˈa',
  aqui: 'akˈi',
  é: 'ˈɛ',
  está: 'estˈa',
  esta: 'ˈestɐ',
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
  nova: 'nˈɔvɐ',
  novo: 'nˈovʊ',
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
  noite: 'nˈojʧɪ',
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
  própria: 'pɾˈɔpɾiɐ',
  próprio: 'pɾˈɔpɾiʊ',
  próxima: 'pɾˈɔsimɐ',
  próximo: 'pɾˈɔsimʊ',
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
  meta: 'mˈɛtɐ',
  metas: 'mˈɛtɐs',
  regra: 'hˈɛɡɾɐ',
  regras: 'hˈɛɡɾɐs',
  peça: 'pˈɛsɐ',
  peças: 'pˈɛsɐs',
  média: 'mˈɛʤiɐ',
  técnica: 'tˈɛknikɐ',
  técnicas: 'tˈɛknikɐs',
  técnico: 'tˈɛknikʊ',
  técnicos: 'tˈɛknikʊs',
  elétrica: 'elˈɛtɾikɐ',
  estética: 'estˈɛʧikɐ',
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
  let s = raw
    .replace(/\*\*/g, '')
    .replace(/\[DEMO\]\s*/gi, '')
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
 * Converts a single lowercase Brazilian Portuguese word into Kokoro-compatible IPA.
 */
export function wordToPtBrIpa(rawWord: string): string {
  const w = rawWord.toLowerCase().trim();
  if (!w) return '';
  if (UNSTRESSED_FUNCTION_WORDS[w]) return UNSTRESSED_FUNCTION_WORDS[w]!;
  if (LEXICON_PTBR_IPA[w]) return LEXICON_PTBR_IPA[w]!;

  // Step 1: Tokenize word into phonological segments, marking vowel nuclei so we can place primary stress ˈ accurately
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

    // Silent initial h
    if (ch === 'h' && i === 0) {
      i += 1;
      continue;
    }

    // Consonant digraphs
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
    if (ch === 's' && (next === 'c' || next === 'ç') && (next2 === 'e' || next2 === 'i' || next2 === 'é' || next2 === 'ê' || next2 === 'í')) {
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

    // Nasal diphthongs ão, ãe, õe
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

    // Word-final -em / -ens / -ém / -éns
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
    // Word-final unstressed -am in verbs (e.g. falam -> fˈalɐ̃w̃)
    if (ch === 'a' && next === 'm' && i + 2 === len && len > 3) {
      tokens.push({ ipa: 'ɐ̃w̃', isVowel: true, explicitStress: false });
      i += 2;
      continue;
    }

    // Vowel + nasal coda (m/n before consonant or end of word)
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

    // Oral diphthongs (ai, ei, oi, ui, au, eu, iu, ou) when second char has no hiatus accent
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

    // Single vowels
    if (isVowel(ch)) {
      const isFinalUnstressed =
        !hasExplicitAccent(ch) &&
        (i === len - 1 || (i === len - 2 && w[len - 1] === 's'));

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

    // Consonants with Brazilian Portuguese positional allophony
    if (ch === 't') {
      const palatal =
        next === 'i' ||
        next === 'í' ||
        (next === 'e' && (i + 1 === len - 1 || (i + 2 === len - 1 && w[len - 1] === 's')) && !hasExplicitAccent(next));
      tokens.push({ ipa: palatal ? 'ʧ' : 't', isVowel: false, explicitStress: false });
      i += 1;
      continue;
    }
    if (ch === 'd') {
      const palatal =
        next === 'i' ||
        next === 'í' ||
        (next === 'e' && (i + 1 === len - 1 || (i + 2 === len - 1 && w[len - 1] === 's')) && !hasExplicitAccent(next));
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
      // Syllable-final l vocalizes to [w] in Brazilian Portuguese!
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

  // Determine which vowel token receives primary stress ˈ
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

const TOKEN_SPLIT_RE = /([a-zA-ZÀ-ÿ]+|[;:,.!?—…"«»“”()]+)/g;

export function textToKokoroPtBrIpa(rawText: string): string {
  const normalized = normalizePortugueseForTts(rawText);
  const parts: string[] = [];
  const matches = normalized.match(TOKEN_SPLIT_RE) ?? [];

  for (const tok of matches) {
    if (/^[;:,.!?—…"«»“”()]+$/.test(tok)) {
      if (parts.length > 0) {
        parts[parts.length - 1] += tok[0]!;
      }
    } else {
      const ipa = wordToPtBrIpa(tok);
      if (ipa) parts.push(ipa);
    }
  }

  return parts.join(' ').trim();
}
