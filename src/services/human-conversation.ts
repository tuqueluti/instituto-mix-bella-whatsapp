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
          { encoding: 'utf8', timeout: 4000 },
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

  // 1. Pure greeting / small talk ("oi", "olá", "tudo bem?", "boa tarde", "oi bella")
  const isPureGreeting =
    /^(oi+|ola+|opa+|bom dia|boa tarde|boa noite|e ai|tudo bem|como vai|oi bella|ola bella|alo)[\s!?,.:]*(tudo bem|como vai|bella|com voce|por ai)?[\s!?,.:]*$/.test(
      n,
    );

  if (isPureGreeting) {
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

  // 2. Farewells & Gratitude ("obrigado", "valeu", "tchau", "até mais", "era só isso")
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

  // Live Gemini 3.5 Flash Lite Conversational Brain FIRST when online (< 950ms, genuine human replies without canned templates!)
  if (ctx.interactiveHumanMode) {
    const apiKey = await getOptionalLocalGeminiKey();
    if (apiKey) {
      try {
        const recentHistoryText = ctx.recentMessages
          .slice(-8)
          .map((m) => `${m.sender_role === 'contact' ? 'Aluno' : 'Bella'}: ${m.body}`)
          .join('\n');

        const factsSummary = [
          course
            ? `Curso em foco: ${course.official_name} (${course.line}, duração ref.: ${course.reference_duration ?? 'consultar'}, conteúdos: ${(course.published_syllabus ?? []).join('; ')}).`
            : 'Curso em foco: ainda aberto. Áreas do Instituto Mix: Gastronomia (Confeitaria, Panificação, Culinária), Beleza e Estética (Cabeleireiro, Barbeiro, Maquiagem, Manicure, Estética), Saúde (Atendente de Farmácia, Massoterapia, Auxiliar Veterinário, Cuidador), Tecnologia, Administração, Construção Civil (Elétrica, Climatização), Técnico Tecmix, EJA e Graduação Centro Universitário IM.',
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
          '3. Seja MUITO concisa e responsiva (1 a 2 frases curtas, máximo 32 palavras), ideal para conversa falada rápida no telefone e WhatsApp, sem listas nem travessões.',
          '4. Use APENAS os fatos verificados do banco sobre cursos, horários e valores; se faltar cidade ou dado local, pergunte de forma simples sem inventar preços.',
          '5. Termine com uma pergunta curta e natural para manter o bate-papo fluindo.',
        ].join('\n');

        const userPrompt = `HISTÓRICO RECENTE:\n${recentHistoryText || '(Início da conversa)'}\n\nFATOS VERIFICADOS DO BANCO:\n${factsSummary}\n\nNOVA FALA DO ALUNO (${ctx.modality}): "${ctx.userText}"\n\nResposta curta e natural da Bella:`;

        for (const chatModel of ['gemini-3.5-flash-lite', 'gemini-3.1-flash-lite', 'gemini-flash-lite-latest']) {
          const ctrl = new AbortController();
          const timer = setTimeout(() => ctrl.abort(), 4200);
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
              const llmReply = String(json?.candidates?.[0]?.content?.parts?.[0]?.text ?? '')
                .replace(/assistente virtual/gi, 'consultora')
                .replace(/\s+/g, ' ')
                .trim();
              if (llmReply.length > 8) {
                return {
                  handled: true,
                  replyText: llmReply,
                };
              }
            }
          } catch {
            clearTimeout(timer);
          }
        }
      } catch {
        // Fallback smoothly to offline deterministic rules below
      }
    }
  }

  // 3. Beginner / Zero experience reassurance ("nunca fiz", "começo do zero", "não sei nada", "tenho medo")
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

  // 4. Practical classes / materials / how classes work ("aula prática", "material", "ingredientes", "como funciona a aula")
  if (
    /\b(aula pratica|aulas praticas|na pratica|tem pratica|material|materiais|ingrediente|ingredientes|apostila|laboratorio|como funciona a aula|como sao as aulas|presencial ou online)\b/.test(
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
  }

  // 5. Course duration / workload / weekly rhythm ("quanto tempo dura", "quantos meses", "carga horária", "vezes por semana")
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

  // 6. Prospective student asking about course certificate / career / income ("tem certificado?", "ganha diploma?", "dá dinheiro?", "renda extra")
  if (
    /\b(tem certificado|ganha certificado|recebe certificado|certificado reconhecido|tem diploma|vale em todo o brasil|renda extra|ganhar dinheiro|trabalhar por conta|abrir meu proprio|mercado de trabalho)\b/.test(
      n,
    ) &&
    !/\b(emitir|validar|segunda via|meu certificado)\b/.test(n)
  ) {
    const courseLabel = course ? `de **${course.official_name}**` : 'do Instituto Mix';
    return {
      handled: true,
      replyText: `${intro}Sim! Ao concluir o curso ${courseLabel}, você recebe o certificado do Instituto Mix válido em todo o território nacional, ótimo tanto pra currículo quanto pra quem quer atender clientes próprios e fazer renda extra já durante os estudos. ${!ctx.activeCity ? 'Em qual cidade você quer estudar?' : 'Você pensa em trabalhar por conta própria ou buscar vaga na área?'}`,
    };
  }

  // 7. Age / schooling / prerequisites ("quantos anos", "idade mínima", "menor de idade", "meu filho", "escolaridade")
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
  }

  // 8. Payment methods / installments / entry ("parcelar", "cartão", "boleto", "pix", "taxa de matrícula")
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

  // 9. Unit address / visiting in person ("onde fica", "qual o endereço", "posso visitar", "conhecer a escola")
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

  // 10. Positive shift/offer reaction or "vou pensar" ("gostei", "esse horário fica ótimo", "vou pensar", "vou ver com meu marido")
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
    /\b(gostei|perfeito|otimo|legal|show|massa|fechou|fica bom|esse horario da|encaixa bem|tenho interesse|quero saber mais dessa turma)\b/.test(
      n,
    )
  ) {
    const shiftNice = formatShiftLabel(matchedOffer.shift);
    return {
      handled: true,
      openQuestion: null,
      replyText: `Que notícia boa${nameVocative}! Essa turma da **${shiftNice}** (${matchedOffer.schedule_label ?? 'horário confirmado'}) na ${cleanUnit} está super procurada. Se quiser que eu já gere seu protocolo de pré-matrícula pra garantir prioridade na vaga, é só me dizer "quero fazer pré-matrícula", ou se preferir posso pedir pra te ligarem!`,
    };
  }

  // 11. Offline Anti-Repetition Guard: if the default engine would repeat the exact same offer block already sent in the previous turn!
  if (
    course &&
    ctx.activeCity &&
    lastAssistantMsg.includes('Você prefere registrar interesse nessa turma') &&
    !/\b(qual o valor|quanto custa|preco|mensalidade|horario|vagas|quando comeca|turma)\b/.test(n)
  ) {
    return {
      handled: true,
      replyText: `Entendi perfeitamente${nameVocative}! Sobre **${course.official_name}** na ${cleanUnit}, você prefere tirar alguma dúvida sobre o conteúdo das aulas práticas, receber a ficha por escrito aqui no WhatsApp ou já deixar seu interesse pré-registrado?`,
    };
  }

  return { handled: false, replyText: '' };
}
