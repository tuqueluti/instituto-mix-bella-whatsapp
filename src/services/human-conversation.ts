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

async function tryLocalLlamaCppCompletion(
  systemInstruction: string,
  userPrompt: string,
): Promise<string | null> {
  if (typeof process === 'undefined' || !process.versions?.node || process.env.VITEST) return null;

  const baseUrl = (process.env.LOCAL_LLM_BASE_URL ?? 'http://127.0.0.1:8080').replace(/\/+$/, '');
  const now = Date.now();

  // Fast 220ms health check cached for 30s so we never add latency when llama-server isn't started
  if (!process.env.LOCAL_LLM_BASE_URL && now - llamaServerCheckedAt > 30000) {
    llamaServerCheckedAt = now;
    try {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 220);
      const health = await fetch(`${baseUrl}/health`, { signal: ctrl.signal });
      clearTimeout(timer);
      llamaServerAvailable = health.ok;
    } catch {
      llamaServerAvailable = false;
    }
  }

  if (!process.env.LOCAL_LLM_BASE_URL && !llamaServerAvailable) return null;

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 2200);
  try {
    const res = await fetch(`${baseUrl}/v1/chat/completions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: ctrl.signal,
      body: JSON.stringify({
        messages: [
          { role: 'system', content: systemInstruction },
          { role: 'user', content: userPrompt },
        ],
        temperature: 0.45,
        max_tokens: 110,
      }),
    });
    clearTimeout(timer);
    if (!res.ok) return null;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const json = (await res.json()) as any;
    const content = String(json?.choices?.[0]?.message?.content ?? '')
      .replace(/<think>[\s\S]*?<\/think>/gi, '')
      .replace(/assistente virtual/gi, 'consultora')
      .replace(/\s+/g, ' ')
      .trim();
    return content.length > 8 ? content : null;
  } catch {
    clearTimeout(timer);
    return null;
  }
}

async function tryBrowserOpenSourceQwen(
  systemInstruction: string,
  userPrompt: string,
): Promise<string | null> {
  if (typeof window === 'undefined') return null;
  try {
    const { isBrowserQwenReady, generateWithBrowserQwen } = await import(
      '../client/bella-opensource-client.js'
    );
    if (!isBrowserQwenReady()) return null;
    return await generateWithBrowserQwen(systemInstruction, userPrompt, 2400);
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
  const nameVocative = studentName ? `, ${studentName}` : '';
  const intro = ctx.isFirstTurn ? 'Oi! Aqui é a Bella, do Instituto Mix. ' : '';
  const lastAssistantMsg =
    [...ctx.recentMessages].reverse().find((m) => m.sender_role === 'assistant')?.body ?? '';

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
        replyText: `${intro}Tô te ouvindo super bem${nameVocative}! Pode me contar: qual curso ou área você tem vontade de conhecer no Instituto Mix?`,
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
        replyText: `Tudo ótimo por aqui${nameVocative}! Estávamos falando sobre **${course.official_name}**${ctx.activeCity ? ` em ${ctx.activeCity}` : ''}. Ficou alguma dúvida sobre como funcionam as aulas ou os horários?`,
      };
    }
    return {
      handled: true,
      replyText: `Oi${nameVocative}, tudo ótimo! Me diz o que você está pensando em estudar que eu já te explico direitinho.`,
    };
  }

  // 2. Identity check ("quem é você?", "com quem eu falo?", "você é robô?")
  if (/\b(quem e voce|com quem eu falo|qual seu nome|voce e robo|voce e humana|assistente)\b/.test(n)) {
    return {
      handled: true,
      replyText: `Eu sou a Bella, do atendimento do Instituto Mix${nameVocative}! Tô aqui pra te ajudar a escolher seu curso, tirar dúvidas sobre aulas práticas e ver turmas na sua cidade. Qual área mais chama sua atenção?`,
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
        ? `Imagina${nameVocative}, foi um prazer falar com você! Qualquer coisa é só me chamar aqui no WhatsApp. Até logo!`
        : `Imagina${nameVocative}, fico muito feliz em ajudar! Se pintar mais alguma dúvida sobre ${course ? course.official_name : 'os cursos'} ou quiser combinar uma visita na escola, é só me chamar aqui.`,
    };
  }

  // 4. Conversational LLMs when interactiveHumanMode is active:
  //    Priority: (A) Local llama.cpp Vulkan (MIT/Apache-2.0) -> (B) Browser Qwen2.5 WebGPU (Apache-2.0) -> (C) Fast Gemini Lite (< 2.6s)
  if (ctx.interactiveHumanMode) {
    const recentHistoryText = ctx.recentMessages
      .slice(-8)
      .map((m) => `${m.sender_role === 'contact' ? 'Aluno' : 'Bella'}: ${m.body}`)
      .join('\n');

    const factsSummary = [
      course
        ? `Curso em foco: ${course.official_name} (${course.line}, duração ref.: ${course.reference_duration ?? 'consultar'}, conteúdos: ${(course.published_syllabus ?? []).join('; ')}).`
        : 'Curso em foco: ainda aberto. Áreas do Instituto Mix: Gastronomia (Confeitaria, Panificação, Culinária), Beleza e Estética (Cabeleireiro, Barbearia, Maquiagem, Manicure, Estética), Saúde (Atendente de Farmácia, Massoterapia, Auxiliar Veterinário, Cuidador), Tecnologia, Administração, Construção Civil (Elétrica, Climatização), Técnico Tecmix, EJA e Graduação Centro Universitário IM.',
      ctx.activeCity ? `Cidade informada: ${ctx.activeCity}.` : 'Cidade: ainda não informada.',
      ctx.unitName ? `Unidade local: ${cleanUnit} (${ctx.unitAddress ?? ''}).` : '',
      ctx.validOffers.length > 0
        ? `Ofertas locais vigentes: ${ctx.validOffers
            .map(
              (o) =>
                `turno ${formatShiftLabel(o.shift)} (${o.schedule_label ?? ''}, início ${o.start_date ?? 'a confirmar'}, R$ ${o.price_brl ?? 'sob consulta'})`,
            )
            .join(' | ')}.`
        : 'Ofertas locais: caso pergunte preço/vaga sem oferta acima, diga que precisa confirmar a cidade/unidade sem inventar valores.',
    ]
      .filter(Boolean)
      .join('\n');

    const systemInstruction = [
      'Você é a Bella, consultora humana de atendimento do Instituto Mix no WhatsApp e em ligações.',
      'REGRAS INEGOCIÁVEIS:',
      '1. NUNCA diga "assistente virtual", "robô", "IA" ou "inteligência artificial". Você é simplesmente a Bella, do Instituto Mix (só se apresente no 1º turno).',
      '2. Responda de forma ágil, calorosa, natural e 100% humana em português do Brasil ao que o aluno acabou de dizer, continuando o assunto sem repetir frases anteriores.',
      '3. Seja concisa e responsiva (1 a 2 frases curtas, máximo 32 palavras), ideal para conversa falada rápida no telefone e WhatsApp, sem listas nem travessões.',
      '4. Use APENAS os fatos verificados do banco sobre cursos, horários e valores; se faltar cidade ou dado local, pergunte de forma simples sem inventar preços.',
      '5. Termine com uma pergunta curta e natural para manter o bate-papo fluindo.',
    ].join('\n');

    const userPrompt = `HISTÓRICO RECENTE:\n${recentHistoryText || '(Início da conversa)'}\n\nFATOS VERIFICADOS DO BANCO:\n${factsSummary}\n\nNOVA FALA DO ALUNO (${ctx.modality}): "${ctx.userText}"\n\nResposta curta e natural da Bella:`;

    // 4A. Local Open-Source llama.cpp Vulkan Server (ggml-org/llama.cpp + Qwen3/Qwen2.5)
    const localLlamaReply = await tryLocalLlamaCppCompletion(systemInstruction, userPrompt);
    if (localLlamaReply) {
      return { handled: true, replyText: localLlamaReply };
    }

    // 4B. In-Browser Open-Source Qwen2.5-0.5B WebGPU Worker (@huggingface/transformers)
    const browserQwenReply = await tryBrowserOpenSourceQwen(systemInstruction, userPrompt);
    if (browserQwenReply) {
      return { handled: true, replyText: browserQwenReply };
    }

    // 4C. Optional Fast Cloud Fallback (strict 2.6s timeout, single call so slow networks NEVER stall!)
    const apiKey = await getOptionalLocalGeminiKey();
    if (apiKey) {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 2600);
      try {
        const res = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent?key=${apiKey}`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            signal: ctrl.signal,
            body: JSON.stringify({
              systemInstruction: { parts: [{ text: systemInstruction }] },
              contents: [{ role: 'user', parts: [{ text: userPrompt }] }],
              generationConfig: {
                temperature: 0.5,
                maxOutputTokens: 120,
              },
            }),
          },
        );
        clearTimeout(timer);
        if (res.ok) {
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          const json = (await res.json()) as any;
          const llmReply = String(json?.candidates?.[0]?.content?.parts?.[0]?.text ?? '')
            .replace(/assistente virtual/gi, 'consultora')
            .replace(/\s+/g, ' ')
            .trim();
          if (llmReply.length > 8) {
            return { handled: true, replyText: llmReply };
          }
        }
      } catch {
        clearTimeout(timer);
      }
    }
  }

  // 5. Busy routine / works all day / little time ("trabalho o dia todo", "correria", "fim de semana", "só posso à noite")
  if (
    /\b(trabalho o dia todo|trabalho dia todo|dia inteiro|rotina corrida|pouco tempo|so tenho tempo|fim de semana|final de semana|conciliar com o trabalho)\b/.test(
      n,
    )
  ) {
    if (course) {
      return {
        handled: true,
        replyText: `${intro}Fica super tranquilo conciliar${nameVocative}! Em **${course.official_name}** as aulas são enxutas, geralmente uma ou duas vezes na semana, com opções à noite ou sábado conforme a unidade. ${ctx.activeCity ? 'Qual dia ou turno encaixa melhor pra você?' : 'Em qual cidade você mora pra eu olhar os turnos disponíveis?'}`,
      };
    }
    return {
      handled: true,
      replyText: `${intro}Entendo demais essa correria${nameVocative}! Quem trabalha o dia todo costuma adorar **Confeitaria**, **Barbearia**, **Cabeleireiro** ou **Atendente de Farmácia**, porque têm aulas práticas concentradas uma ou duas vezes na semana. Qual dessas áreas combina mais com você?`,
    };
  }

  // 6. Area exploration & career recommendation ("qual curso você indica", "quais cursos tem", "mudar de área", "beleza", "gastronomia", "saúde")
  if (/\b(beleza|estetica|salao|cabelo|unha|cilios|sobrancelha)\b/.test(n) && !course) {
    return {
      handled: true,
      replyText: `${intro}A área da Beleza tem retorno muito rápido${nameVocative}! Os cursos mais procurados aqui no Instituto Mix são **Cabeleireiro Profissional**, **Barbearia**, **Manicure e Pedicure** e **Maquiagem**. Algum desses te chama mais atenção?`,
    };
  }

  if (/\b(comida|cozinha|doce|doces|gastronomia|culinaria|padaria)\b/.test(n) && !course) {
    return {
      handled: true,
      replyText: `${intro}Gastronomia é uma delícia pra aprender e já vender por encomenda${nameVocative}! Temos **Confeitaria**, **Panificação** e **Culinária Profissional** com laboratório prático na escola. Você prefere a parte de bolos e doces ou salgados e pães?`,
    };
  }

  if (/\b(saude|clinica|hospital|remedio|cuidar de pessoas|veterinaria|pet)\b/.test(n) && !course) {
    return {
      handled: true,
      replyText: `${intro}Na área de Saúde e Bem-Estar${nameVocative}, muita gente entra rápido no mercado com **Atendente de Farmácia**, **Massoterapia**, **Cuidador de Idosos** ou **Auxiliar Veterinário**. Qual deles tem mais a ver com seu perfil?`,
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
      replyText: `${intro}Vamos descobrir juntos${nameVocative}! Hoje nossos alunos têm resultado muito rápido em **Gastronomia** (como Confeitaria), **Beleza e Barbearia**, **Saúde e Farmácia** ou **Administração e Tecnologia**. Qual dessas áreas combina mais com o seu jeito?`,
    };
  }

  // 7. Beginner / Zero experience reassurance
  if (
    /\b(nunca fiz|nunca trabalhei|comeco do zero|comeca do zero|do zero|nao sei nada|iniciante|sou leig[oa]|sera que consigo|sera que dou conta|tenho medo|nao tenho experiencia|sem experiencia)\b/.test(
      n,
    )
  ) {
    if (course) {
      const firstTopic = (course.published_syllabus ?? [])[0]?.toLowerCase() ?? 'a base fundamental';
      const tail = ctx.activeCity
        ? matchedOffer
          ? `Na ${cleanUnit}, a turma da ${formatShiftLabel(matchedOffer.shift)} acompanha seu ritmo de perto. Quer saber como funciona a pré-reserva?`
          : `Quer que eu verifique os horários disponíveis na sua unidade em ${ctx.activeCity}?`
        : 'Em qual cidade você pretende estudar pra eu olhar as turmas pra você?';
      return {
        handled: true,
        replyText: `${intro}Pode vir sem receio nenhum${nameVocative}, o curso de **${course.official_name}** foi pensado justamente pra quem está começando do zero! O instrutor acompanha passo a passo desde ${firstTopic} até você pegar segurança total na prática. ${tail}`,
      };
    }
    return {
      handled: true,
      replyText: `${intro}Pode vir sem receio nenhum${nameVocative}, nossos cursos começam do zero e têm acompanhamento passo a passo em sala! Qual área você tem vontade de aprender primeiro?`,
    };
  }

  // 8. Practical classes / materials / how classes work
  if (
    /\b(aula pratica|aulas praticas|na pratica|tem pratica|material|materiais|ingrediente|ingredientes|apostila|laboratorio|como funciona a aula|como sao as aulas|como funciona|presencial ou online)\b/.test(
      n,
    )
  ) {
    if (course) {
      const topics = (course.published_syllabus ?? []).slice(0, 2).join(' e ').toLowerCase();
      const modText = course.modality ? `na modalidade ${course.modality.toLowerCase()}` : 'com vivência prática guiada';
      const nextStep = !ctx.activeCity
        ? 'Em qual cidade você mora pra eu conferir a estrutura da unidade mais próxima?'
        : 'Qual turno encaixa melhor na sua rotina: manhã, tarde ou noite?';
      return {
        handled: true,
        replyText: `${intro}Em **${course.official_name}** você aprende colocando a mão na massa ${modText}, com apostila didática própria e prática direta em ${topics || 'projetos reais da profissão'}. Na primeira semana a escola já orienta tudo sobre o uso dos laboratórios e materiais de aula. ${nextStep}`,
      };
    }
    return {
      handled: true,
      replyText: `${intro}Aqui no Instituto Mix as aulas unem apostila própria e prática guiada em laboratório pra você aprender fazendo de verdade${nameVocative}! Qual curso ou área você gostaria de conhecer?`,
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
        ? `Na ${cleanUnit}, a turma vigente acontece às ${matchedOffer.schedule_label.toLowerCase()}.`
        : 'As aulas geralmente acontecem uma ou duas vezes por semana pra conciliar tranquilo com o trabalho.';
      return {
        handled: true,
        replyText: `${intro}O curso de **${course.official_name}** tem referência nacional de **${dur}**. ${schedInfo} ${ctx.activeCity ? 'Esse ritmo fica bom pra sua rotina?' : 'Em qual cidade você pretende estudar?'}`,
      };
    }
  }

  // 10. Prospective student asking about course certificate / career / income
  if (
    /\b(tem certificado|ganha certificado|recebe certificado|certificado reconhecido|tem diploma|vale em todo o brasil|renda extra|ganhar dinheiro|trabalhar por conta|abrir meu proprio|mercado de trabalho)\b/.test(
      n,
    ) &&
    !/\b(emitir|validar|segunda via|meu certificado)\b/.test(n)
  ) {
    const courseLabel = course ? `de **${course.official_name}**` : 'do Instituto Mix';
    return {
      handled: true,
      replyText: `${intro}Sim! Ao concluir o curso ${courseLabel}, você recebe o certificado do Instituto Mix válido em todo o território nacional, ótimo tanto pra currículo quanto pra quem quer atender clientes próprios e fazer renda extra já durante os estudos. ${!ctx.activeCity ? 'Em qual cidade você quer estudar?' : course ? 'Você pensa em trabalhar por conta própria ou buscar vaga na área?' : 'Qual área você tem mais vontade de fazer?'}`,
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
        'não exige experiência prévia na área; a secretaria apenas confere a faixa etária mínima da turma no ato da matrícula';
      return {
        handled: true,
        replyText: `${intro}Para **${course.official_name}**, o requisito de referência é: ${prereq.charAt(0).toLowerCase() + prereq.slice(1)} ${ctx.activeCity ? 'Quer que eu deixe uma pré-reserva pra você ou pro seu familiar conhecer a escola?' : 'Em qual cidade vocês moram?'}`,
      };
    }
    return {
      handled: true,
      replyText: `${intro}A maioria dos nossos cursos profissionalizantes aceita jovens e adultos sem exigir experiência anterior${nameVocative}. Seria pra você mesmo ou pra um familiar, e em qual área?`,
    };
  }

  // 12. Payment methods / installments / entry
  if (
    /\b(parcela|parcelar|parcelamento|cartao|no boleto|aceita pix|taxa de matricula|tem entrada|formas de pagamento|como funciona o pagamento)\b/.test(
      n,
    )
  ) {
    const priceRef = matchedOffer?.price_brl
      ? `A mensalidade vigente na ${cleanUnit} está em R$ ${Number(matchedOffer.price_brl).toFixed(2).replace('.', ',')}, e lá `
      : 'Na unidade ';
    return {
      handled: true,
      replyText: `${intro}${priceRef}a equipe de matrículas trabalha com opções flexíveis em cartão, boleto ou Pix direto no atendimento presencial ou pelo consultor, sem você precisar enviar nenhum dado financeiro por aqui. Quer que eu registre seu interesse pra consultora te passar as opções de parcelamento certinhas?`,
    };
  }

  // 13. Unit address / visiting in person
  if (/\b(onde fica|qual o endereco|endereco da escola|qual rua|visitar a escola|conhecer a escola|ir pessoalmente|ir ai)\b/.test(n)) {
    if (ctx.unitAddress && ctx.unitName) {
      return {
        handled: true,
        replyText: `${intro}A **${cleanUnit}** fica na ${ctx.unitAddress}. Será um prazer te receber pra conhecer os laboratórios pessoalmente! Prefere que eu já avise a recepção da sua visita ou quer deixar seu interesse pré-cadastrado?`,
      };
    }
    return {
      handled: true,
      replyText: `${intro}Me diz em qual cidade você está que eu já te passo o endereço certinho da unidade mais próxima pra você visitar!`,
    };
  }

  // 14. Positive shift/offer reaction or "vou pensar"
  if (/\b(vou pensar|vou ver com|conversar em casa|falar com meu marido|falar com minha esposa|depois eu vejo)\b/.test(n)) {
    return {
      handled: true,
      replyText: `${intro}Combinado${nameVocative}, conversa com calma sim! Se quiser, posso te mandar o link oficial com o resumo do curso aqui no chat pra ficar salvo com você. Quer que eu envie?`,
    };
  }

  if (
    course &&
    ctx.activeCity &&
    matchedOffer &&
    /\b(gostei|perfeito|otimo|legal|show|massa|fechou|fica bom|esse horario da|encaixa bem|tenho interesse|quero saber mais dessa turma|sim|quero sim|pode ser)\b/.test(
      n,
    )
  ) {
    const shiftNice = formatShiftLabel(matchedOffer.shift);
    return {
      handled: true,
      openQuestion: null,
      replyText: `Que notícia boa${nameVocative}! Essa turma da **${shiftNice}** (${matchedOffer.schedule_label ?? 'horário confirmado'}) na ${cleanUnit} está super procurada. Se quiser que eu já gere seu protocolo de pré-matrícula pra garantir prioridade na vaga, é só me dizer "quero fazer pré-matrícula", ou posso pedir pra te ligarem!`,
    };
  }

  // 15. Offline Anti-Repetition & Open-Ended Interactive Guard (prevents generic repeated menu dumps on GitHub Pages!)
  if (ctx.interactiveHumanMode) {
    if (course && !ctx.activeCity) {
      return {
        handled: true,
        replyText: `Boa${nameVocative}! Sobre o curso de **${course.official_name}**, me conta em qual cidade você mora pra eu já conferir os horários e turmas da unidade mais próxima de você.`,
      };
    }
    if (course && ctx.activeCity) {
      return {
        handled: true,
        replyText: `Entendi perfeitamente${nameVocative}! Sobre **${course.official_name}** na ${cleanUnit}, você prefere tirar mais alguma dúvida sobre as aulas práticas, receber a ficha por escrito aqui no WhatsApp ou já garantir sua pré-reserva?`,
      };
    }
    if (!course && lastAssistantMsg.includes('Posso ajudar você a encontrar')) {
      return {
        handled: true,
        replyText: `Me conta um pouquinho do que você gosta de fazer${nameVocative}: você se vê mais trabalhando com **Gastronomia**, **Beleza e Estética**, **Saúde** ou **Administração e Tecnologia**? Assim já te indico o curso ideal!`,
      };
    }
  }

  return { handled: false, replyText: '' };
}
