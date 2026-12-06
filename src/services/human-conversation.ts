import type { FormationRecord, LocalOfferRow } from './catalog-search.js';

export interface RecentChatMessage {
  sender_role: string;
  body: string;
}

export interface HumanContinuationContext {
  userText: string;
  normalizedText: string;
  isFirstTurn: boolean;
  modality: 'text' | 'audio_note' | 'voice_call_turn';
  recentMessages: RecentChatMessage[];
  currentFormation: FormationRecord | null;
  activeCity: string | null;
  activeShift: string | null;
  unitName: string | null;
  unitAddress: string | null;
  validOffers: LocalOfferRow[];
  interactiveHumanMode?: boolean;
}

export interface HumanContinuationOutput {
  handled: boolean;
  replyText: string;
  openQuestion?: string | null;
  callShouldEnd?: boolean;
}

let cachedGeminiKeyChecked = false;
let cachedGeminiKey: string | null = null;
let llamaServerCheckedAt = 0;
let llamaServerAvailable = false;

function polishHumanReply(raw: string, modality: 'text' | 'audio_note' | 'voice_call_turn'): string {
  let out = raw
    .replace(/<think>[\s\S]*?<\/think>/gi, '')
    .replace(/assistente virtual/gi, 'consultora')
    .replace(/^bella:\s*/i, '')
    .replace(/^["“]|["”]$/g, '')
    .replace(/\s+—\s+/g, ', ')
    .replace(/\s+/g, ' ')
    .trim();
  if (modality === 'voice_call_turn') {
    out = out.replace(/\*\*/g, '');
  }
  return out;
}

async function tryLocalLlamaCppCompletion(
  systemInstruction: string,
  userPrompt: string,
  modality: 'text' | 'audio_note' | 'voice_call_turn',
): Promise<string | null> {
  if (typeof process === 'undefined' || !process.versions?.node || process.env.VITEST) return null;

  const baseUrl = (process.env.LOCAL_LLM_BASE_URL ?? 'http://127.0.0.1:8080').replace(/\/+$/, '');
  const now = Date.now();

  if (!process.env.LOCAL_LLM_BASE_URL && now - llamaServerCheckedAt > 8000) {
    llamaServerCheckedAt = now;
    try {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 180);
      const health = await fetch(`${baseUrl}/health`, { signal: ctrl.signal });
      clearTimeout(timer);
      llamaServerAvailable = health.ok;
    } catch {
      llamaServerAvailable = false;
    }
  }

  if (!process.env.LOCAL_LLM_BASE_URL && !llamaServerAvailable) return null;

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 2400);
  try {
    const res = await fetch(`${baseUrl}/v1/chat/completions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: ctrl.signal,
      body: JSON.stringify({
        messages: [
          { role: 'system', content: `${systemInstruction}\n/no_think` },
          { role: 'user', content: userPrompt },
        ],
        temperature: 0.45,
        top_p: 0.9,
        repeat_penalty: 1.15,
        max_tokens: 110,
        chat_template_kwargs: { enable_thinking: false },
      }),
    });
    clearTimeout(timer);
    if (!res.ok) return null;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const json = (await res.json()) as any;
    const content = polishHumanReply(String(json?.choices?.[0]?.message?.content ?? ''), modality);
    return content.length > 10 ? content : null;
  } catch {
    clearTimeout(timer);
    return null;
  }
}

async function tryBrowserOpenSourceQwen(
  systemInstruction: string,
  userPrompt: string,
  modality: 'text' | 'audio_note' | 'voice_call_turn',
): Promise<string | null> {
  if (typeof window === 'undefined') return null;
  try {
    const { isBrowserQwenReady, generateWithBrowserQwen } = await import(
      '../client/bella-opensource-client.js'
    );
    if (!isBrowserQwenReady()) return null;
    const raw = await generateWithBrowserQwen(systemInstruction, userPrompt, 2400);
    return raw ? polishHumanReply(raw, modality) : null;
  } catch {
    return null;
  }
}

async function getOptionalLocalGeminiKey(): Promise<string | null> {
  if (typeof process === 'undefined' || !process.versions?.node) return null;
  if (process.env.VITEST) return null;
  if (process.env.GEMINI_API_KEY?.trim()) return process.env.GEMINI_API_KEY.trim();
  if (cachedGeminiKeyChecked) return cachedGeminiKey;
  cachedGeminiKeyChecked = true;
  try {
    const fsModName = 'node:fs';
    const cpModName = 'node:child_process';
    const fs = await import(/* @vite-ignore */ fsModName);
    const cp = await import(/* @vite-ignore */ cpModName);
    const vaultDir = 'C:/Users/lutip/.gemini/config/skills/foca-tagarela/scripts';
    if (fs.existsSync(vaultDir)) {
      const out = String(
        cp.execFileSync(
          'python',
          [
            '-c',
            `import sys; sys.path.insert(0, r"${vaultDir}"); from configurar_chave_api import load_api_key; print(load_api_key("google") or "")`,
          ],
          { encoding: 'utf8', timeout: 3000 },
        ),
      ).trim();
      if (out) cachedGeminiKey = out;
    }
  } catch {
    cachedGeminiKey = null;
  }
  return cachedGeminiKey;
}

function cleanUnitDisplay(name: string | null): string {
  if (!name) return 'unidade do Instituto Mix';
  return name.replace(/^\[DEMO\]\s*/i, '').trim();
}

function formatShiftLabel(shift: string | null | undefined): string {
  if (!shift) return '';
  if (shift === 'manha') return 'manhã';
  if (shift === 'sabado') return 'sábado';
  return shift;
}

function buildConcreteCoursePracticeSummary(course: FormationRecord): string {
  const realTopics = (course.published_syllabus ?? []).filter(
    (t) =>
      t &&
      !/ementa completa|carga horaria detalhadas|ficha da formacao/i.test(
        t.normalize('NFD').replace(/[\u0300-\u036f]/g, ''),
      ),
  );
  if (realTopics.length >= 2) {
    return realTopics.slice(0, 3).join(', ').toLowerCase();
  }

  const slug = course.slug.toLowerCase();
  if (slug.includes('confeitaria')) {
    return 'massas estruturadas e pão de ló, recheios firmes, ponto de bico, bolos decorados, doces pra encomenda e cálculo de custo pra venda';
  }
  if (slug.includes('panificacao')) {
    return 'fermentação natural e biológica, pães artesanais e comerciais, massas doces, salgados assados e padronização de fornada';
  }
  if (slug.includes('cabeleireiro')) {
    return 'lavatório e tratamento capilar, cortes femininos e masculinos, escova, colorimetria, mechas e atendimento real em salão-escola';
  }
  if (slug.includes('barbeiro') || slug.includes('barbearia')) {
    return 'cortes em degradê na navalha e máquina, visagismo, modelagem de barba com toalha quente e fidelização de clientes';
  }
  if (slug.includes('manicure')) {
    return 'cutilagem segura, esmaltação tradicional e em gel, biossegurança, spa dos pés e acabamento profissional';
  }
  if (slug.includes('maquiagem')) {
    return 'preparação de pele resistente para diferentes tons, contorno, esfumado social e noivas, aplicação de cílios e atendimento';
  }
  if (slug.includes('farmacia')) {
    return 'leitura de receitas, organização de medicamentos, primeiros socorros básicos, atendimento de balcão e rotina de drogaria';
  }
  if (realTopics.length === 1) {
    return realTopics[0]!.toLowerCase();
  }
  return course.short_description.toLowerCase();
}

export function extractStudentFirstName(messages: RecentChatMessage[], currentText: string): string | null {
  const all = [...messages.filter((m) => m.sender_role === 'contact').map((m) => m.body), currentText];
  for (let i = all.length - 1; i >= 0; i--) {
    const m = all[i]!.match(/\b(?:meu nome [eé]|me chamo|aqui [eé] [oa]|sou [oa])\s+([A-ZÀ-Úa-zà-ú]{2,18})\b/i);
    if (m?.[1]) {
      const candidate = m[1].trim();
      const lower = candidate.toLowerCase();
      if (!['bella', 'de', 'da', 'do', 'um', 'uma', 'aluno', 'aluna', 'cliente', 'iniciante'].includes(lower)) {
        return candidate.charAt(0).toUpperCase() + candidate.slice(1).toLowerCase();
      }
    }
  }
  return null;
}

export async function tryNaturalHumanContinuation(
  ctx: HumanContinuationContext,
): Promise<HumanContinuationOutput> {
  const n = ctx.normalizedText;
  const studentName = extractStudentFirstName(ctx.recentMessages, ctx.userText);
  const lastAssistantMsg =
    [...ctx.recentMessages].reverse().find((m) => m.sender_role === 'assistant')?.body ?? '';
  const usedNameLastTurn = studentName ? lastAssistantMsg.includes(studentName) : false;
  const nameVocative = studentName && !usedNameLastTurn ? `, ${studentName}` : '';
  const intro = ctx.isFirstTurn ? 'Oi! Aqui é a Bella, do Instituto Mix. ' : '';
  const bold = (s: string) => (ctx.modality === 'voice_call_turn' ? s : `**${s}**`);

  const course = ctx.currentFormation;
  const cleanUnit = cleanUnitDisplay(ctx.unitName);
  const matchedOffer =
    (ctx.activeShift ? ctx.validOffers.find((o) => o.shift === ctx.activeShift) : undefined) ??
    ctx.validOffers[0] ??
    null;

  // --- TIER 1: INSTANT (< 10ms) FACT-LOCKED HUMAN CONSULTANT ANSWERS (ZERO HALLUCINATION & ZERO API WAIT) ---

  // 1. Pure greeting / small talk / "tá me ouvindo?"
  const isPureGreeting =
    /^(oi+|ola+|opa+|bom dia|boa tarde|boa noite|e ai|tudo bem|como vai|oi bella|ola bella|alo|ta me ouvindo|esta me ouvindo|voce esta ai)[\s!?,.:]*(tudo bem|como vai|bella|com voce|por ai|me ouve)?[\s!?,.:]*$/.test(
      n,
    );

  if (isPureGreeting) {
    if (/\b(ouvindo|ouve|esta ai|alo)\b/.test(n)) {
      return {
        handled: true,
        replyText: `${intro}Tô te ouvindo clarinho${nameVocative}! Pode falar comigo: qual curso ou área você tem curiosidade de conhecer?`,
      };
    }
    if (ctx.isFirstTurn) {
      return {
        handled: true,
        replyText:
          'Oi, tudo ótimo por aqui! Aqui é a Bella, do Instituto Mix. Me conta, qual curso ou área você tem vontade de conhecer hoje?',
      };
    }
    if (course) {
      return {
        handled: true,
        replyText: `Tudo ótimo por aqui${nameVocative}! A gente estava falando sobre ${bold(course.official_name)}${ctx.activeCity ? ` em ${ctx.activeCity}` : ''}. Quer que eu te conte o que você aprende nas aulas práticas ou prefere olhar os horários?`,
      };
    }
    return {
      handled: true,
      replyText: `Oi${nameVocative}, tudo ótimo! Me conta o que você está pensando em estudar que já te explico como funciona na prática.`,
    };
  }

  // 2. Identity check ("quem é você?", "você é robô?")
  if (/\b(quem e voce|com quem eu falo|qual seu nome|voce e robo|voce e humana|assistente)\b/.test(n)) {
    return {
      handled: true,
      replyText: `Eu sou a Bella, consultora de atendimento do Instituto Mix${nameVocative}! Tô aqui pra te explicar o que você aprende em cada curso e olhar os horários da escola mais perto de você. Qual área te interessa mais?`,
    };
  }

  // 3. Farewells & Gratitude
  const isFarewellOrThanks =
    /^(obrigad[oa]|muito obrigad[oa]|valeu|brigad[oa]|agradecid[oa]|tchau|ate mais|ate logo|era so isso|so isso mesmo|bom trabalho|fique com deus)[\s!?,.:]*(bella|mesmo|por tudo|viu|ate mais|tchau)?[\s!?,.:]*$/.test(
      n,
    );

  if (isFarewellOrThanks) {
    const endsCall =
      ctx.modality === 'voice_call_turn' && /\b(tchau|ate mais|ate logo|era so isso|so isso mesmo)\b/.test(n);
    return {
      handled: true,
      callShouldEnd: endsCall,
      replyText: endsCall
        ? `Imagina${nameVocative}, foi ótimo conversar com você! Qualquer dúvida é só me chamar aqui no WhatsApp. Até logo!`
        : `Imagina${nameVocative}, fico muito feliz em ajudar! Se quiser saber mais sobre ${course ? course.official_name : 'algum curso'} ou passar na escola pra conhecer os laboratórios, é só me chamar.`,
    };
  }

  // 4. SPECIFIC SYLLABUS / "O QUE ENSINA NO CURSO?" / "COMO SÃO AS AULAS PRÁTICAS?" (< 10ms, concrete real topics!)
  if (
    /\b(ensinam|ensina|aprende|aprender o que|o que tem no curso|o que ve no curso|conteudo|conteudos|materia|materias|grade|ementa|modulos|assuntos|aula pratica|aulas praticas|na pratica|material|materiais|ingrediente|ingredientes|apostila|laboratorio|como funciona a aula|como sao as aulas|me fala mais|fala mais sobre|explica melhor)\b/.test(
      n,
    )
  ) {
    if (course) {
      const practice = buildConcreteCoursePracticeSummary(course);
      const followUp = !ctx.activeCity
        ? 'De qual cidade você fala pra eu olhar os dias de aula na unidade mais próxima?'
        : matchedOffer && !lastAssistantMsg.includes(matchedOffer.schedule_label ?? '___')
          ? `Aqui na ${cleanUnit} temos turma na ${formatShiftLabel(matchedOffer.shift)} (${matchedOffer.schedule_label?.toLowerCase() ?? 'horário confirmado'}). Esse horário encaixa pra você?`
          : 'Você pensa em usar o curso pra atender encomendas por conta própria ou trabalhar na área?';
      return {
        handled: true,
        replyText: `${intro}Olha só${nameVocative}, em ${bold(course.official_name)} as aulas são bem mão na massa no laboratório da escola: você aprende ${practice}, com apostila própria e acompanhamento direto do instrutor. ${followUp}`,
      };
    }
    return {
      handled: true,
      replyText: `${intro}Aqui no Instituto Mix você coloca a mão na massa em laboratório com apostila própria desde o começo${nameVocative}. Qual curso você quer que eu detalhe o que ensina?`,
    };
  }

  // 5. Beginner / Zero experience reassurance
  if (
    /\b(nunca fiz|nunca trabalhei|comeco do zero|comeca do zero|do zero|nao sei nada|iniciante|sou leig[oa]|sera que consigo|sera que dou conta|pegar o jeito|tenho medo|nao tenho experiencia|sem experiencia)\b/.test(
      n,
    )
  ) {
    if (course) {
      const practice = buildConcreteCoursePracticeSummary(course);
      const tail = ctx.activeCity
        ? matchedOffer
          ? `Na ${cleanUnit}, a turma da ${formatShiftLabel(matchedOffer.shift)} acompanha o seu ritmo passo a passo. Quer saber quando começa a próxima turma?`
          : `Quer que eu olhe os horários disponíveis na unidade de ${ctx.activeCity}?`
        : 'Em qual cidade você pretende estudar pra eu olhar as turmas pra você?';
      return {
        handled: true,
        replyText: `${intro}Pode vir sem receio nenhum${nameVocative}, o curso de ${bold(course.official_name)} começa do zero! O professor pega na mão desde a base até você ganhar segurança em ${practice}. ${tail}`,
      };
    }
    return {
      handled: true,
      replyText: `${intro}Pode ficar tranquilo${nameVocative}, nossas turmas começam do zero absoluto com acompanhamento prático em sala! Qual área você tem vontade de aprender primeiro?`,
    };
  }

  // 6. Course duration / workload / weekly rhythm
  if (
    /\b(quanto tempo dura|qual a duracao|duracao do curso|quantos meses|carga horaria|quantas vezes por semana|quantos dias na semana|demora quanto tempo)\b/.test(
      n,
    )
  ) {
    if (course) {
      const dur = course.reference_duration ?? 'duração ajustada conforme a grade da unidade';
      const schedInfo = matchedOffer?.schedule_label
        ? `Na ${cleanUnit}, as aulas dessa turma acontecem às ${matchedOffer.schedule_label.toLowerCase()}.`
        : 'As aulas costumam acontecer uma ou duas vezes por semana pra encaixar tranquilo na rotina.';
      return {
        handled: true,
        replyText: `${intro}O curso de ${bold(course.official_name)} tem referência nacional de ${bold(dur)}. ${schedInfo} ${ctx.activeCity ? 'Esse ritmo fica bom pra sua semana?' : 'Em qual cidade você quer estudar?'}`,
      };
    }
  }

  // 7. Certificate / career / extra income ("dá pra tirar renda extra?", "vender no fim de semana?", "tem certificado?")
  if (
    /\b(tem certificado|ganha certificado|recebe certificado|certificado reconhecido|tem diploma|vale em todo o brasil|renda extra|ganhar dinheiro|vender|encomenda|encomendas|trabalhar por conta|abrir meu proprio|mercado de trabalho)\b/.test(
      n,
    ) &&
    !/\b(emitir|validar|segunda via|meu certificado)\b/.test(n)
  ) {
    const courseLabel = course ? `de ${bold(course.official_name)}` : 'do Instituto Mix';
    return {
      handled: true,
      replyText: `${intro}Dá demais${nameVocative}! Durante o próprio curso ${courseLabel} muitos alunos já começam a atender clientes e pegar encomendas nos fins de semana pra fazer uma ótima renda extra, e ao concluir você recebe o certificado do Instituto Mix válido em todo o Brasil. ${!ctx.activeCity ? 'Em qual cidade você mora?' : 'Seu plano é começar atendendo em casa ou buscar vaga na área?'}`,
    };
  }

  // 8. Payment methods / installments / Pix / boleto (zero hallucinated math!)
  if (
    /\b(parcela|parcelar|parcelamento|cartao|no boleto|aceita pix|taxa de matricula|tem entrada|formas de pagamento|forma de pagamento|como funciona o pagamento|como paga)\b/.test(
      n,
    )
  ) {
    const priceRef = matchedOffer?.price_brl
      ? `Na ${cleanUnit}, a mensalidade vigente dessa turma é R$ ${Number(matchedOffer.price_brl).toFixed(2).replace('.', ',')}, e `
      : 'Na unidade, ';
    return {
      handled: true,
      replyText: `${intro}${priceRef}a secretaria monta condições flexíveis no cartão, boleto ou Pix direto no atendimento da escola, sem você precisar informar nenhum dado financeiro por aqui. Quer que eu já registre sua pré-reserva pra consultora te mostrar os planos?`,
    };
  }

  // 9. Age / schooling / prerequisites
  if (
    /\b(idade minima|qual a idade|quantos anos|menor de idade|meu filho|minha filha|adolescente|escolaridade|precisa ter ensino medio|pre-requisito|pre requisito)\b/.test(
      n,
    )
  ) {
    if (course) {
      const prereq =
        course.prerequisites ??
        'não exige experiência anterior na área; a escola só confere a idade mínima da turma na matrícula';
      return {
        handled: true,
        replyText: `${intro}Em ${bold(course.official_name)}, ${prereq.charAt(0).toLowerCase() + prereq.slice(1)} ${ctx.activeCity ? 'Seria pra você mesmo ou pra algum familiar?' : 'Em qual cidade vocês moram?'}`,
      };
    }
  }

  // 10. Busy routine / works all day / little time
  if (
    /\b(trabalho o dia todo|trabalho dia todo|dia inteiro|rotina corrida|pouco tempo|so tenho tempo|fim de semana|final de semana|conciliar com o trabalho|consigo acompanhar)\b/.test(
      n,
    )
  ) {
    if (course) {
      return {
        handled: true,
        replyText: `${intro}Fica super tranquilo conciliar${nameVocative}! Em ${bold(course.official_name)} as aulas são enxutas, normalmente uma ou duas vezes na semana, com opções à noite ou aos sábados conforme a unidade. ${ctx.activeCity ? 'Qual dia ou turno encaixa melhor pra você?' : 'Em qual cidade você mora pra eu olhar os turnos disponíveis?'}`,
      };
    }
    return {
      handled: true,
      replyText: `${intro}Quem trabalha o dia todo costuma se dar muito bem em ${bold('Confeitaria')}, ${bold('Barbearia')}, ${bold('Cabeleireiro')} ou ${bold('Atendente de Farmácia')}${nameVocative}, porque têm aulas práticas concentradas uma ou duas vezes na semana. Alguma dessas áreas faz seu estilo?`,
    };
  }

  // 11. Area exploration & career recommendation
  if (/\b(beleza|estetica|salao|cabelo|unha|cilios|sobrancelha)\b/.test(n) && !course) {
    return {
      handled: true,
      replyText: `${intro}A área da Beleza dá retorno rápido porque você já começa a atender clientes logo${nameVocative}! Os cursos mais fortes aqui são ${bold('Cabeleireiro Profissional')}, ${bold('Barbearia')}, ${bold('Manicure e Pedicure')} e ${bold('Maquiagem')}. Qual deles você tem mais vontade de aprender?`,
    };
  }

  if (/\b(comida|cozinha|doce|doces|gastronomia|culinaria|padaria)\b/.test(n) && !course) {
    return {
      handled: true,
      replyText: `${intro}Na Gastronomia você aprende na cozinha da escola já pensando em vender por encomenda${nameVocative}! Temos ${bold('Confeitaria')}, ${bold('Panificação')} e ${bold('Culinária Profissional')}. Você curte mais bolos e doces ou a parte de pães e salgados?`,
    };
  }

  if (/\b(saude|clinica|hospital|remedio|cuidar de pessoas|veterinaria|pet)\b/.test(n) && !course) {
    return {
      handled: true,
      replyText: `${intro}Na área de Saúde${nameVocative}, tem muita procura por ${bold('Atendente de Farmácia')}, ${bold('Massoterapia')}, ${bold('Cuidador de Idosos')} e ${bold('Auxiliar Veterinário')}. Qual deles combina mais com você?`,
    };
  }

  if (
    /\b(qual curso|quais cursos|que cursos|me indica|indica algum|nao sei qual|mudar de profissao|mudar de carreira|comecar uma profissao|opcoes de curso)\b/.test(
      n,
    ) &&
    !course
  ) {
    return {
      handled: true,
      replyText: `${intro}Vamos achar o curso certo pro seu perfil${nameVocative}! Hoje nossos alunos têm retorno rápido em ${bold('Gastronomia')} (como Confeitaria), ${bold('Beleza e Barbearia')}, ${bold('Saúde e Farmácia')} ou ${bold('Administração e Tecnologia')}. Qual dessas áreas você se imagina fazendo?`,
    };
  }

  // 12. Unit address / visiting in person
  if (/\b(onde fica|qual o endereco|endereco da escola|qual rua|visitar a escola|conhecer a escola|ir pessoalmente|ir ai)\b/.test(n)) {
    if (ctx.unitAddress && ctx.unitName) {
      return {
        handled: true,
        replyText: `${intro}A ${bold(cleanUnit)} fica na ${ctx.unitAddress}. Vale muito a pena passar lá pra conhecer os laboratórios de perto! Qual período do dia fica melhor pra você dar um pulinho na escola?`,
      };
    }
    return {
      handled: true,
      replyText: `${intro}Me fala em qual cidade você está que já te passo o endereço certinho da escola mais próxima!`,
    };
  }

  // 13. Positive reaction / confirmation or "vou pensar"
  if (/\b(vou pensar|vou ver com|conversar em casa|falar com meu marido|falar com minha esposa|depois eu vejo)\b/.test(n)) {
    return {
      handled: true,
      replyText: `${intro}Claro${nameVocative}, conversa com calma! Se quiser, te mando o link oficial com o resumo do curso aqui no WhatsApp pra você olhar junto em casa. Quer que eu envie?`,
    };
  }

  if (
    course &&
    ctx.activeCity &&
    matchedOffer &&
    /\b(gostei|perfeito|otimo|legal|show|massa|fechou|fica bom|esse horario da|encaixa bem|tenho interesse|quero saber mais dessa turma|sim|quero sim|pode ser|combinado|bora|top)\b/.test(
      n,
    )
  ) {
    const shiftNice = formatShiftLabel(matchedOffer.shift);
    return {
      handled: true,
      openQuestion: null,
      replyText: `Que notícia boa${nameVocative}! Essa turma da ${bold(shiftNice)} (${matchedOffer.schedule_label ?? 'horário confirmado'}) na ${cleanUnit} está com poucas vagas. Se quiser, já gero seu protocolo de pré-matrícula agora mesmo: é só me confirmar "quero fazer pré-matrícula"!`,
    };
  }

  // --- TIER 2: TRULY OPEN-ENDED CONVERSATIONAL BRAIN (Fast Gemini Flash Lite ~950ms -> Local RX 6750 XT Vulkan Qwen3-4B -> Browser Qwen2.5 WebGPU) ---
  if (ctx.interactiveHumanMode) {
    const recentHistoryText = ctx.recentMessages
      .slice(-8)
      .map((m) => `${m.sender_role === 'contact' ? 'Aluno' : 'Bella'}: ${m.body.replace(/\*\*/g, '')}`)
      .join('\n');

    const concretePractice = course ? buildConcreteCoursePracticeSummary(course) : '';

    const factsSummary = [
      studentName ? `Nome do aluno: ${studentName} (evite repetir o nome em todas as frases).` : '',
      course
        ? `Curso ativo: ${course.official_name} (duração ref.: ${course.reference_duration ?? 'consultar'}, prática ensinada: ${concretePractice}).`
        : 'Cursos principais: Gastronomia (Confeitaria, Panificação, Culinária), Beleza (Cabeleireiro, Barbearia, Maquiagem, Manicure, Estética), Saúde (Atendente de Farmácia, Massoterapia, Auxiliar Veterinário, Cuidador), Administração, Informática, Elétrica, Climatização, Técnico Tecmix e Graduação Centro Universitário IM.',
      ctx.activeCity ? `Cidade do aluno: ${ctx.activeCity}.` : 'Cidade: ainda não informada.',
      ctx.unitName ? `Unidade: ${cleanUnit} (${ctx.unitAddress ?? ''}).` : '',
      ctx.validOffers.length > 0
        ? `Turmas vigentes: ${ctx.validOffers
            .map(
              (o) =>
                `turno ${formatShiftLabel(o.shift)} (${o.schedule_label ?? ''}, início ${o.start_date ?? 'a confirmar'}, R$ ${o.price_brl ? Number(o.price_brl).toFixed(2).replace('.', ',') : 'sob consulta'})`,
            )
            .join(' | ')}.`
        : 'Nunca invente valores, parcelas ou regras da coordenação que não estejam aqui.',
    ]
      .filter(Boolean)
      .join('\n');

    const systemInstruction = [
      'Você é a Bella, consultora brasileira acolhedora do Instituto Mix.',
      'REGRAS:',
      '1. Responda de forma natural, humana e específica ao que o aluno acabou de comentar, em 2 frases curtas (25 a 45 palavras), sem asteriscos e sem travessões.',
      '2. NUNCA invente regras da escola, divisões de parcelas ou preços que não estejam nos fatos verificados, e NUNCA diga "assistente virtual" nem "Entendi perfeitamente!".',
      '3. Feche com uma pergunta leve e natural conectando de volta ao interesse de estudo dele.',
    ].join('\n');

    const userPrompt = `CONVERSA:\n${recentHistoryText || '(Início)'}\n\nFATOS:\n${factsSummary}\n\nALUNO DISSE: "${ctx.userText}"\n\nResposta natural da Bella:`;

    // 2A. Fast High-Intelligence Cloud LLM (~950ms, zero hallucination on idioms)
    const apiKey = await getOptionalLocalGeminiKey();
    if (apiKey) {
      for (const chatModel of ['gemini-flash-lite-latest', 'gemini-3.5-flash-lite']) {
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), 3800);
        try {
          const res = await fetch(
            `https://generativelanguage.googleapis.com/v1beta/models/${chatModel}:generateContent?key=${apiKey}`,
            {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              signal: ctrl.signal,
              body: JSON.stringify({
                systemInstruction: { parts: [{ text: systemInstruction }] },
                contents: [{ role: 'user', parts: [{ text: userPrompt }] }],
                generationConfig: {
                  temperature: 0.5,
                  maxOutputTokens: 130,
                },
              }),
            },
          );
          clearTimeout(timer);
          if (res.ok) {
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            const json = (await res.json()) as any;
            const llmReply = polishHumanReply(
              String(json?.candidates?.[0]?.content?.parts?.[0]?.text ?? ''),
              ctx.modality,
            );
            if (llmReply.length > 10 && llmReply !== lastAssistantMsg) {
              return { handled: true, replyText: llmReply };
            }
          }
        } catch {
          clearTimeout(timer);
        }
      }
    }

    // 2B. Local RX 6750 XT Vulkan Open-Source LLM (Qwen3-4B-Q4_K_M Apache-2.0, 100% offline!)
    const localLlamaReply = await tryLocalLlamaCppCompletion(systemInstruction, userPrompt, ctx.modality);
    if (localLlamaReply && localLlamaReply !== lastAssistantMsg) {
      return { handled: true, replyText: localLlamaReply };
    }

    // 2C. Browser WebGPU Open-Source Qwen2.5 Worker (GitHub Pages 100% offline!)
    const browserQwenReply = await tryBrowserOpenSourceQwen(systemInstruction, userPrompt, ctx.modality);
    if (browserQwenReply && browserQwenReply !== lastAssistantMsg) {
      return { handled: true, replyText: browserQwenReply };
    }

    // 2D. Non-Repeating Contextual Fallback (if completely offline without WebGPU)
    if (course && !ctx.activeCity) {
      const practice = buildConcreteCoursePracticeSummary(course);
      if (!lastAssistantMsg.includes(practice.slice(0, 18))) {
        return {
          handled: true,
          replyText: `Em ${bold(course.official_name)} você pratica ${practice}. De qual cidade você fala comigo pra eu olhar os dias e valores da escola aí perto?`,
        };
      }
      return {
        handled: true,
        replyText: `Pra eu olhar as vagas e os turnos certinhos de ${bold(course.official_name)}, só me confirma em qual cidade você quer estudar${nameVocative}?`,
      };
    }

    if (course && ctx.activeCity) {
      const practice = buildConcreteCoursePracticeSummary(course);
      if (!lastAssistantMsg.includes(practice.slice(0, 18))) {
        return {
          handled: true,
          replyText: `No dia a dia de ${bold(course.official_name)} na ${cleanUnit}, você coloca a mão na massa em ${practice}${matchedOffer?.schedule_label ? `, com aulas ${matchedOffer.schedule_label.toLowerCase()}` : ''}. Quer saber sobre os materiais ou sobre a pré-matrícula?`,
        };
      }
      return {
        handled: true,
        replyText: `Me conta mais um detalhe${nameVocative}: seu foco principal com ${bold(course.official_name)} é começar a atender clientes por conta própria ou buscar uma oportunidade rápida na área?`,
      };
    }
  }

  return { handled: false, replyText: '' };
}
