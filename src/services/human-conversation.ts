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
        temperature: 0.55,
        top_p: 0.9,
        repeat_penalty: 1.12,
        max_tokens: 135,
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
    const raw = await generateWithBrowserQwen(systemInstruction, userPrompt, 2600);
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
    return realTopics.slice(0, 4).join(', ').toLowerCase();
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
  // Only use student's name occasionally (if not used in Bella's immediately previous message!) so it sounds natural, never repetitive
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
        replyText: `Tudo ótimo por aqui${nameVocative}! A gente estava falando sobre ${bold(course.official_name)}${ctx.activeCity ? ` em ${ctx.activeCity}` : ''}. O que você quer que eu te explique melhor: o que aprende nas aulas práticas ou os horários da turma?`,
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

  // 4. Open-Source Local Vulkan LLM (Qwen3-4B ~300ms!) + Fast Cloud / WebGPU Conversational Brain
  if (ctx.interactiveHumanMode) {
    const recentHistoryText = ctx.recentMessages
      .slice(-8)
      .map((m) => `${m.sender_role === 'contact' ? 'Aluno' : 'Bella'}: ${m.body.replace(/\*\*/g, '')}`)
      .join('\n');

    const concretePractice = course ? buildConcreteCoursePracticeSummary(course) : '';

    const factsSummary = [
      studentName ? `Nome do aluno: ${studentName} (só use o nome se não tiver usado na fala anterior).` : '',
      course
        ? `Curso ativo: ${course.official_name} (linha: ${course.line}, duração ref.: ${course.reference_duration ?? 'consultar na unidade'}, prática e conteúdos ensinados: ${concretePractice}).`
        : 'Curso ainda em escolha. Opções fortes do Instituto Mix: Gastronomia (Confeitaria, Panificação, Culinária), Beleza e Estética (Cabeleireiro Profissional, Barbearia, Maquiagem, Manicure e Pedicure, Estética), Saúde (Atendente de Farmácia, Massoterapia, Auxiliar Veterinário, Cuidador de Idosos), Administração, Informática, Elétrica, Climatização, Técnico Tecmix e Graduação Centro Universitário IM.',
      ctx.activeCity ? `Cidade do aluno: ${ctx.activeCity}.` : 'Cidade do aluno: ainda não informada.',
      ctx.unitName ? `Unidade: ${cleanUnit} (${ctx.unitAddress ?? ''}).` : '',
      ctx.validOffers.length > 0
        ? `Turmas vigentes nesta unidade: ${ctx.validOffers
            .map(
              (o) =>
                `turno ${formatShiftLabel(o.shift)} (${o.schedule_label ?? ''}, início ${o.start_date ?? 'a confirmar'}, ${o.known_seats ?? 'vagas sob consulta'} vagas, mensalidade R$ ${o.price_brl ? Number(o.price_brl).toFixed(2).replace('.', ',') : 'sob consulta'})`,
            )
            .join(' | ')}.`
        : 'Turmas locais: se o aluno perguntar preço exato ou vaga e não houver oferta listada acima, diga com transparência que precisa checar a tabela vigente da unidade na cidade dele, sem inventar valores.',
    ]
      .filter(Boolean)
      .join('\n');

    const systemInstruction = [
      'Você é a Bella, consultora brasileira experiente e acolhedora do Instituto Mix, conversando ao vivo com um futuro aluno.',
      'COMO FALAR COMO GENTE DE VERDADE:',
      '1. Responda DIRETO à pergunta exata do aluno com informações concretas da ficha (se ele perguntar o que ensina no curso, cite 3 ou 4 práticas reais ensinadas nas aulas, nunca diga apenas "e muito mais").',
      '2. PROIBIDO clichês vagos ou frases engessadas de robô: nunca use "Entendi perfeitamente!", "incríveis e muito mais", "fantástica", "assistente virtual", nem menus triplos como "você prefere A, B ou C?".',
      '3. Use português falado natural do Brasil ("olha só", "na prática", "pra você", "tranquilo"), em 2 frases fluidas (28 a 52 palavras), sem asteriscos, sem listas e sem travessões.',
      '4. Nunca repita o que você já disse na fala anterior e nunca invente preços que não estejam nos fatos verificados.',
      '5. Feche com uma única pergunta simples e espontânea que continue o assunto do aluno.',
    ].join('\n');

    const userPrompt = `CONVERSA ATÉ AGORA:\n${recentHistoryText || '(Início da ligação/conversa)'}\n\nFATOS VERIFICADOS:\n${factsSummary}\n\nALUNO DISSE AGORA: "${ctx.userText}"\n\nResposta humana, específica e natural da Bella:`;

    // 4A. Local RX 6750 XT Vulkan Open-Source LLM (Qwen3-4B-Q4_K_M Apache-2.0 -> ~300ms, zero rate limits!)
    const localLlamaReply = await tryLocalLlamaCppCompletion(systemInstruction, userPrompt, ctx.modality);
    if (localLlamaReply && localLlamaReply !== lastAssistantMsg) {
      return { handled: true, replyText: localLlamaReply };
    }

    // 4B. In-Browser Qwen2.5 WebGPU Open-Source Worker
    const browserQwenReply = await tryBrowserOpenSourceQwen(systemInstruction, userPrompt, ctx.modality);
    if (browserQwenReply && browserQwenReply !== lastAssistantMsg) {
      return { handled: true, replyText: browserQwenReply };
    }

    // 4C. Fast Cloud LLM Fallback (gemini-flash-lite-latest ~1.1s + gemini-3.5-flash-lite)
    const apiKey = await getOptionalLocalGeminiKey();
    if (apiKey) {
      for (const chatModel of ['gemini-flash-lite-latest', 'gemini-3.5-flash-lite']) {
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), 4500);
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
                  temperature: 0.55,
                  maxOutputTokens: 150,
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
  }

  // 5. SPECIFIC SYLLABUS / "O QUE ENSINA NO CURSO?" / "COMO FUNCIONA A AULA PRÁTICA?"
  if (
    /\b(ensinam|ensina|aprende|aprender o que|o que tem no curso|o que ve no curso|conteudo|conteudos|materia|materias|grade|ementa|modulos|assuntos|aula pratica|aulas praticas|na pratica|material|materiais|ingrediente|ingredientes|apostila|laboratorio|como funciona a aula|como sao as aulas|como funciona|me fala mais|fala mais sobre|explica melhor)\b/.test(
      n,
    )
  ) {
    if (course) {
      const practice = buildConcreteCoursePracticeSummary(course);
      const followUp = !ctx.activeCity
        ? 'Em qual cidade você mora pra eu olhar os dias de aula na unidade mais próxima?'
        : matchedOffer
          ? `Aqui na ${cleanUnit} temos turma na ${formatShiftLabel(matchedOffer.shift)} (${matchedOffer.schedule_label?.toLowerCase() ?? 'horário confirmado'}). Esse dia fica bom pra você?`
          : 'Você busca fazer pra trabalhar por conta própria ou entrar rápido numa vaga da área?';
      return {
        handled: true,
        replyText: `${intro}Olha só${nameVocative}, em ${bold(course.official_name)} as aulas são bem mão na massa no laboratório da escola: você aprende ${practice}, tudo acompanhado de perto pelo instrutor e com apostila própria. ${followUp}`,
      };
    }
    return {
      handled: true,
      replyText: `${intro}Aqui no Instituto Mix você aprende praticando direto em laboratório com apostila própria desde as primeiras semanas${nameVocative}. Qual curso você quer que eu te detalhe o conteúdo?`,
    };
  }

  // 6. Busy routine / works all day / little time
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

  // 7. Area exploration & career recommendation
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

  // 8. Beginner / Zero experience reassurance
  if (
    /\b(nunca fiz|nunca trabalhei|comeco do zero|comeca do zero|do zero|nao sei nada|iniciante|sou leig[oa]|sera que consigo|sera que dou conta|tenho medo|nao tenho experiencia|sem experiencia)\b/.test(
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
        replyText: `${intro}Pode vir sem receio nenhum${nameVocative}, o curso de ${bold(course.official_name)} começa do zero! O professor pega na mão desde a base até você dominar ${practice}. ${tail}`,
      };
    }
    return {
      handled: true,
      replyText: `${intro}Pode ficar tranquilo${nameVocative}, nossas turmas começam do zero absoluto com acompanhamento prático em sala! Qual área você tem vontade de aprender primeiro?`,
    };
  }

  // 9. Course duration / workload / weekly rhythm
  if (
    /\b(quanto tempo dura|qual a duracao|duracao do curso|quantos meses|carga horaria|quantas vezes por semana|quantos dias na semana|demora quanto tempo)\b/.test(
      n,
    )
  ) {
    if (course) {
      const dur = course.reference_duration ?? 'duração ajustada conforme a grade da unidade';
      const schedInfo = matchedOffer?.schedule_label
        ? `Na ${cleanUnit}, as aulas dessa turma rolam às ${matchedOffer.schedule_label.toLowerCase()}.`
        : 'As aulas costumam acontecer uma ou duas vezes por semana pra encaixar tranquilo na rotina.';
      return {
        handled: true,
        replyText: `${intro}O curso de ${bold(course.official_name)} tem duração média de referência de ${bold(dur)}. ${schedInfo} ${ctx.activeCity ? 'Esse ritmo fica bom pra sua semana?' : 'Em qual cidade você quer estudar?'}`,
      };
    }
  }

  // 10. Certificate / career / extra income
  if (
    /\b(tem certificado|ganha certificado|recebe certificado|certificado reconhecido|tem diploma|vale em todo o brasil|renda extra|ganhar dinheiro|trabalhar por conta|abrir meu proprio|mercado de trabalho)\b/.test(
      n,
    ) &&
    !/\b(emitir|validar|segunda via|meu certificado)\b/.test(n)
  ) {
    const courseLabel = course ? `de ${bold(course.official_name)}` : 'do Instituto Mix';
    return {
      handled: true,
      replyText: `${intro}Recebe sim! Ao concluir o curso ${courseLabel} você sai com certificado do Instituto Mix válido em todo o Brasil, e muitos alunos já começam a pegar encomendas ou clientes durante as próprias aulas práticas. ${!ctx.activeCity ? 'Em qual cidade você mora?' : 'Seu plano é trabalhar por conta própria ou buscar vaga na área?'}`,
    };
  }

  // 11. Age / schooling / prerequisites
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

  // 12. Payment methods / installments / entry
  if (
    /\b(parcela|parcelar|parcelamento|cartao|no boleto|aceita pix|taxa de matricula|tem entrada|formas de pagamento|como funciona o pagamento)\b/.test(
      n,
    )
  ) {
    const priceRef = matchedOffer?.price_brl
      ? `Na ${cleanUnit}, a mensalidade vigente dessa turma é R$ ${Number(matchedOffer.price_brl).toFixed(2).replace('.', ',')}, e `
      : 'Na unidade, ';
    return {
      handled: true,
      replyText: `${intro}${priceRef}você consegue parcelar no cartão, boleto ou Pix direto com a secretaria, sem precisar passar nenhum dado financeiro aqui pelo chat. Quer que eu já deixe seu contato pré-reservado pra consultora te mostrar os planos?`,
    };
  }

  // 13. Unit address / visiting in person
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

  // 14. Positive reaction / confirmation ("gostei", "sábado fica ótimo", "quero", "pode ser", "sim")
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
      replyText: `Que notícia boa${nameVocative}! Essa turma da ${bold(shiftNice)} (${matchedOffer.schedule_label ?? 'horário confirmado'}) na ${cleanUnit} está com poucas vagas. Quer que eu já gere seu protocolo de pré-matrícula agora mesmo pra segurar sua prioridade?`,
    };
  }

  // 15. Contextual Non-Repeating Human Continuation (NEVER outputs canned "Entendi perfeitamente!" twice!)
  if (ctx.interactiveHumanMode) {
    if (course && !ctx.activeCity) {
      const practice = buildConcreteCoursePracticeSummary(course);
      if (!lastAssistantMsg.includes(practice.slice(0, 18))) {
        return {
          handled: true,
          replyText: `Em ${bold(course.official_name)} você pratica ${practice}. Me diz em qual cidade você mora pra eu conferir os dias e valores da escola aí perto!`,
        };
      }
      return {
        handled: true,
        replyText: `Pra eu olhar as vagas e os turnos certinhos de ${bold(course.official_name)}, só me confirma de qual cidade você está falando comigo${nameVocative}?`,
      };
    }

    if (course && ctx.activeCity) {
      const practice = buildConcreteCoursePracticeSummary(course);
      if (!lastAssistantMsg.includes(practice.slice(0, 18))) {
        return {
          handled: true,
          replyText: `No dia a dia de ${bold(course.official_name)} na ${cleanUnit}, você coloca a mão na massa em ${practice}${matchedOffer?.schedule_label ? `, com aulas ${matchedOffer.schedule_label.toLowerCase()}` : ''}. Quer que eu te explique sobre os materiais ou sobre a pré-matrícula?`,
        };
      }
      if (matchedOffer && !lastAssistantMsg.includes('pré-matrícula')) {
        return {
          handled: true,
          replyText: `Nessa turma da ${formatShiftLabel(matchedOffer.shift)} na ${cleanUnit}${matchedOffer.price_brl ? ` (R$ ${Number(matchedOffer.price_brl).toFixed(2).replace('.', ',')} por mês)` : ''}, a gente consegue deixar sua vaga pré-reservada sem compromisso. Quer que eu gere seu protocolo ou prefere receber a ficha por escrito?`,
        };
      }
      return {
        handled: true,
        replyText: `Me conta mais um detalhe${nameVocative}: seu objetivo principal com ${bold(course.official_name)} é começar a atender clientes por conta própria ou buscar uma oportunidade rápida na área?`,
      };
    }

    if (!course && lastAssistantMsg.includes('Posso ajudar você a encontrar')) {
      return {
        handled: true,
        replyText: `Me conta um pouquinho do que você gosta${nameVocative}: você se vê mais na parte prática de ${bold('Gastronomia')} e ${bold('Beleza')}, ou prefere ${bold('Saúde')} e ${bold('Administração')}?`,
      };
    }
  }

  return { handled: false, replyText: '' };
}
