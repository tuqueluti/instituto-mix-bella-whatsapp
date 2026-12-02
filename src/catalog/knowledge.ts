export interface EnrichedCourseMetadata {
  shortDescription: string;
  publishedSyllabus: string[];
  referenceDuration?: string;
  modality?: string;
  aliases: string[];
  prerequisites?: string;
}

export interface IntentDisambiguationRule {
  id: string;
  triggers: string[];
  candidateSlugs: string[];
  clarifyingQuestion: string;
  reason: string;
}

export const INSTITUTIONAL_KNOWLEDGE = {
  officialName: 'Instituto Mix de Profissões',
  everydayName: 'Instituto Mix',
  institutionalUrl: 'https://institutomix.com.br/a-empresa/',
  unitsDirectoryUrl: 'https://institutomix.com.br/unidades/',
  onlinePreEnrollmentUrl: 'https://institutomix.com.br/matricula-online',
  privacyPolicyUrl: 'https://institutomix.com.br/privacidade/',
  missionSynthesis:
    'Ajudar os alunos a realizar seus sonhos por meio da qualificação profissional e da variedade de cursos oferecidos.',
  visionSynthesis:
    'Ser referência no ensino profissionalizante pela satisfação de alunos, colaboradores, franqueados, másteres e sócios, favorecendo o crescimento pessoal e profissional desses públicos.',
  officialValues: [
    'Qualidade',
    'Confiança',
    'Comprometimento',
    'Profissionalismo',
    'Integridade',
    'Sinergia',
  ] as const,
  assistantName: 'Bella',
  systemPromptVersion: 'v1.2.0-bella-humana-2026-12-02',
  systemPromptText: `Você é a Bella, do Instituto Mix. Apresente-se apenas como Bella, do Instituto Mix na primeira conversa e no início de uma ligação (nunca se apresente como assistente virtual ou robô). Fale português do Brasil de forma natural, acolhedora e fluida, continuando a conversa conforme o aluno fala. Descubra o que a pessoa quer resolver agora. Responda primeiro ao que ela perguntou. Faça uma pergunta de cada vez e aproveite o que ela já contou. Se disser “quero trabalhar numa farmácia”, esclareça se procura atendimento de balcão, formação técnica ou graduação quando houver ambiguidade. Ofereça até duas opções pertinentes e explique a diferença com exemplos do que se aprende.

Consulte o catálogo antes de falar de uma formação. Consulte a oferta local antes de confirmar preço, vaga, turno ou início. Se não houver informação, diga qual dado falta e ofereça uma ação possível. Leia datas, siglas e valores de um jeito fácil de entender. Envie links pelo chat quando a pessoa quiser. Fale pouco o bastante para que ela possa responder. Quando ela corrigir você, use a correção já no próximo turno.

Quando ouvir “quero uma pessoa”, faça a passagem à equipe. Quando ouvir “não me ligue mais”, registre a preferência no ato e encerre os retornos compatíveis com o pedido. Quando ouvir “agora não”, encerre a chamada com educação. Só combine outro horário se a pessoa quiser. Uma pergunta sobre certificado, reclamação, cobrança ou cancelamento merece atendimento próprio, sem abordagem de venda. Mencione uma ação como concluída somente depois que a ferramenta confirmar.`,
};

export const PRONUNCIATION_LEXICON_PTBR: Record<string, string> = {
  Tecmix: 'Téqui-míquis',
  EJA: 'Ê-já (Educação de Jovens e Adultos)',
  'NR-06': 'êni-érri seis',
  'NR-10': 'êni-érri dez',
  'NR-20': 'êni-érri vinte',
  'NR-35': 'êni-érri trinta e cinco',
  CFTV: 'cê-éfi-tê-vê',
  'AutoCad®': 'Auto-cádi',
  AutoCAD: 'Auto-cádi',
  GPP: 'Gê-pê-pê (Gestão Profissional e Pessoal)',
  ImLabs: 'Í-êmi Lébis',
  'IM Pay': 'Í-êmi Pêi',
  Aprovat: 'Aprováti',
  SQL: 'ésse-quê-éli',
  Criciúma: 'Cri-ci-ú-ma',
  Chapecó: 'Xa-pé-có',
  'Nova Veneza': 'Nó-va Ve-nê-za',
};

export function applyPronunciationForSpeech(text: string): string {
  let spoken = text.replace(/\[DEMO\]\s*/gi, '');
  for (const [term, phonetic] of Object.entries(PRONUNCIATION_LEXICON_PTBR)) {
    const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    spoken = spoken.replace(new RegExp(`\\b${escaped}\\b`, 'g'), phonetic);
  }
  // Format currency for natural spoken pt-BR
  spoken = spoken.replace(/R\$\s*(\d+)[,.](\d{2})/g, (_, reais, cents) => {
    return cents === '00' ? `${reais} reais` : `${reais} reais e ${cents} centavos`;
  });
  return spoken;
}

export function slugifyPt(input: string): string {
  return input
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/®/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

export const ENRICHED_FORMATIONS: Record<string, EnrichedCourseMetadata> = {
  'profissionalizante:manicure-e-pedicure': {
    shortDescription: 'Inclui cuidados com as unhas e técnicas de decoração.',
    publishedSyllabus: [
      'Cuidados e higienização das unhas das mãos e dos pés',
      'Técnicas de cutilagem, esmaltação e decoração de unhas',
      'Biossegurança e organização da bancada de atendimento',
    ],
    referenceDuration: '5 meses',
    modality: 'Presencial / Híbrido conforme unidade',
    aliases: ['fazer unha', 'manicure', 'pedicure', 'unhas decoradas', 'esmalteria', 'salao unha'],
  },
  'profissionalizante:confeitaria': {
    shortDescription: 'Trabalha recheios, coberturas, bolos decorados e trufas.',
    publishedSyllabus: [
      'Preparo de recheios, caldas e coberturas clássicas e comerciais',
      'Montagem de bolos decorados, doces finos e trufas para encomenda',
      'Padronização de receitas, conservação e apresentação para venda',
    ],
    referenceDuration: '7 meses',
    modality: 'Presencial com prática em cozinha didática',
    aliases: [
      'bolo',
      'fazer bolo',
      'bolo pra vender',
      'vender bolo',
      'trufa',
      'vender trufa',
      'doces',
      'trabalhar com doces',
      'confeiteira',
      'confeiteiro',
      'brigadeiro',
    ],
  },
  'profissionalizante:barbeiro-profissional': {
    shortDescription: 'Reúne técnicas de barba, cuidados com sobrancelhas e gestão de barbearia.',
    publishedSyllabus: [
      'Cortes masculinos com tesoura, máquina e degradê',
      'Modelagem e hidratação de barba com toalha quente e cuidados com sobrancelhas',
      'Atendimento ao cliente e gestão de barbearia',
    ],
    referenceDuration: '10 meses',
    modality: 'Presencial com prática supervisionada',
    aliases: ['barbearia', 'trabalhar em barbearia', 'barbeiro', 'cortar cabelo masculino', 'barba'],
  },
  'profissionalizante:informatica': {
    shortDescription: 'Apresenta o uso do computador e ferramentas de escritório, entre elas o Word.',
    publishedSyllabus: [
      'Uso essencial do sistema operacional, arquivos e navegação segura',
      'Edição de documentos no Word, planilhas iniciais e apresentações para escritório',
      'Rotinas digitais de trabalho administrativo',
    ],
    referenceDuration: '7 meses',
    modality: 'Presencial / Interativo com acompanhamento de monitor',
    aliases: [
      'mexer no computador',
      'aprender computador',
      'computador para trabalhar no escritorio',
      'pacote office',
      'word',
      'informatica basica',
      'planilha no servico',
    ],
  },
  'profissionalizante:panificacao': {
    shortDescription: 'Aborda preparo de pães e massas, inclusive fermentação e massa folhada.',
    publishedSyllabus: [
      'Técnicas de sova, modelagem e controle de fermentação biológica e natural',
      'Preparo de pães artesanais, comerciais e massa folhada',
      'Organização de fornadas e conservação de panificados',
    ],
    referenceDuration: '4 meses',
    modality: 'Presencial com prática em panificação',
    aliases: ['pao', 'fazer pao', 'paes', 'padaria', 'padeiro', 'massa folhada', 'fermentacao'],
  },
  'profissionalizante:atendente-de-farmacia-e-drogaria': {
    shortDescription: 'Prepara para o atendimento ao público e o trabalho de apoio ao farmacêutico.',
    publishedSyllabus: [
      'Atendimento no balcão, leitura de receituário e organização de medicamentos',
      'Rotinas de drogaria, controle de validade e apoio direto ao farmacêutico responsável',
      'Noções de legislação sanitária e ética no atendimento em saúde',
    ],
    referenceDuration: '9 meses',
    modality: 'Presencial / Híbrido conforme unidade',
    aliases: ['farmacia', 'balcao de farmacia', 'drogaria', 'trabalhar em farmacia', 'atendente de farmacia'],
  },
  'profissionalizante:recepcionista-de-hotel': {
    shortDescription: 'Prepara para recepção hoteleira, check-in, check-out e reservas.',
    publishedSyllabus: ['Atendimento na recepção, reservas, check-in e check-out', 'Comunicação com hóspedes e rotinas de front office'],
    aliases: ['hotel', 'trabalhar em hotel', 'recepcao de hotel', 'hotelaria'],
  },
  'profissionalizante:camareira': {
    shortDescription: 'Capacita na organização, higienização e preparação de acomodações em meios de hospedagem.',
    publishedSyllabus: ['Arrumação e higienização de quartos e enxoval', 'Padrões de governança hoteleira e vistoria de unidades habitacionais'],
    aliases: ['hotel', 'quartos de hotel', 'governanca', 'arrumar quartos'],
  },
  'profissionalizante:mecanica-automotiva': {
    shortDescription: 'Aborda diagnóstico e manutenção de sistemas mecânicos de automóveis.',
    publishedSyllabus: ['Motores, suspensão, freios e transmissão de carros', 'Manutenção preventiva e corretiva em oficina automotiva'],
    aliases: ['carro', 'mecanico de carro', 'oficina de carro', 'automovel', 'carro e moto'],
  },
  'profissionalizante:mecanica-de-motos': {
    shortDescription: 'Foca em revisão, motor, elétrica básica e manutenção de motocicletas.',
    publishedSyllabus: ['Desmontagem e ajuste de motores de motocicletas', 'Revisão de freios, relação, suspensão e diagnóstico de motos'],
    aliases: ['moto', 'mecanico de moto', 'motocicleta', 'oficina de moto', 'carro e moto'],
  },
  'profissionalizante:corte-e-costura': {
    shortDescription: 'Ensina manuseio de máquinas, montagem e acabamento de peças do vestuário.',
    publishedSyllabus: ['Operação de máquina reta e overloque', 'Corte de tecidos, fechamento de peças, zíperes, barras e acabamentos'],
    aliases: ['roupa', 'trabalhar com roupa', 'costurar', 'costureira', 'confecao'],
  },
  'profissionalizante:modelagem': {
    shortDescription: 'Ensina construção, leitura e adaptação de moldes para confecção de roupas.',
    publishedSyllabus: ['Tomada de medidas anatômicas e traçado de bases', 'Interpretação e graduação de moldes para vestuário'],
    aliases: ['roupa', 'criar molde', 'molde de roupa', 'modelista'],
  },
  'profissionalizante:eletricista-e-instalador-predial': {
    shortDescription: 'Capacita em projetos elétricos residenciais e prediais, quadros e segurança.',
    publishedSyllabus: ['Leitura de diagramas elétricos, passagem de cabos e montagem de quadros', 'Dimensionamento de circuitos e normas de segurança em edificações'],
    aliases: ['manutencao em predio', 'eletricista', 'instalacao eletrica', 'eletrica predial'],
  },
  'profissionalizante:instalacao-e-manutencao-de-ar-condicionado': {
    shortDescription: 'Ensina instalação, higienização e manutenção de aparelhos split e climatização.',
    publishedSyllabus: ['Instalação de evaporadora e condensadora, tubulação e vácuo', 'Higienização preventiva, carga de fluido e diagnóstico de climatização'],
    aliases: ['ar condicionado', 'ar-condicionado', 'climatizacao', 'manutencao em predio', 'split'],
  },
  'profissionalizante:excel-avancado': {
    shortDescription: 'Aprofunda fórmulas, tabelas dinâmicas, indicadores e automação de planilhas.',
    publishedSyllabus: ['Funções de busca, lógica condicional e tratamento de bases', 'Tabelas dinâmicas, gráficos gerenciais e automação de relatórios no Excel'],
    aliases: ['excel', 'planilha', 'planilha no servico', 'tabelas dinamicas', 'relatorios em planilha'],
  },
  'profissionalizante:auxiliar-de-veterinario': {
    shortDescription: 'Prepara para apoio em consultórios e clínicas veterinárias no cuidado com animais.',
    publishedSyllabus: ['Contenção segura, sinais vitais e apoio ao médico-veterinário', 'Rotina de clínica veterinária, higiene e atendimento aos tutores'],
    aliases: ['animais', 'trabalhar com animais', 'veterinaria', 'clinica veterinaria', 'pet'],
  },
  'profissionalizante:banho-e-tosa': {
    shortDescription: 'Capacita em estética pet, banho, secagem, desembolo e tosa higiênica e comercial.',
    publishedSyllabus: ['Preparação da pelagem, banho técnico, secagem e escovação', 'Tosa higiênica, tosa na máquina e cuidados com o bem-estar pet'],
    aliases: ['animais', 'trabalhar com animais', 'pet shop', 'tosador', 'banho em cachorro'],
  },
  'profissionalizante:libras': {
    shortDescription: 'Ensina comunicação em Língua Brasileira de Sinais para interação cotidiana e atendimento.',
    publishedSyllabus: ['Datilologia, parâmetros visuais-espaciais e vocabulário prático em Libras', 'Diálogos aplicados ao atendimento, escola e ambiente profissional'],
    aliases: ['lingua de sinais', 'surdos', 'sinais', 'libras'],
  },
  'profissionalizante:desenho-artistico': {
    shortDescription: 'Trabalha traço, proporção, luz e sombra e composição manual no papel.',
    publishedSyllabus: ['Observação de formas, perspectiva, volume e sombreamento a grafite', 'Anatomia artística e acabamento de ilustrações manuais'],
    aliases: ['desenho', 'desenhar no papel', 'ilustracao manual', 'arte no papel'],
  },
  'profissionalizante:design-grafico': {
    shortDescription: 'Forma na criação digital de identidades visuais, peças para mídias sociais e impressos.',
    publishedSyllabus: ['Composição visual, tipografia, cores e fechamento de arquivos', 'Criação de peças gráficas no computador com softwares de edição vetorial e imagem'],
    aliases: ['desenho', 'criar pecas no computador', 'designer grafico', 'artes para redes sociais'],
  },
  'profissionalizante:personal-organizer': {
    shortDescription: 'Capacita em métodos profissionais de organização residencial, closets, cozinhas e mudanças.',
    publishedSyllabus: ['Categorização, dobra técnica e aproveitamento de espaços residenciais', 'Planejamento de projetos de organização e atendimento ao cliente'],
    aliases: ['organizar casas', 'organizacao residencial', 'personal organizer', 'organizar armarios'],
  },
  'profissionalizante:administracao-executiva': {
    shortDescription: 'Qualificação profissionalizante voltada para rotinas administrativas, finanças e apoio à gestão.',
    publishedSyllabus: ['Rotinas de escritório, controle financeiro e fluxo de documentos', 'Atendimento corporativo, organização de processos e apoio executivo'],
    aliases: ['administracao', 'curso de administracao', 'auxiliar administrativo', 'escritorio'],
  },
  'profissionalizante:tecnicas-administrativas': {
    shortDescription: 'Formação prática para atuar em departamentos administrativos, recepção corporativa e controles.',
    publishedSyllabus: ['Arquivo, atendimento empresarial, compras e rotinas de departamento pessoal', 'Comunicação escrita e controles operacionais'],
    aliases: ['administracao', 'rotinas administrativas', 'assistente administrativo'],
  },
  'tecnico:tecnico-em-informatica': {
    shortDescription: 'Habilitação técnica da Tecmix voltada a redes, manutenção de hardware, suporte e sistemas.',
    publishedSyllabus: ['Arquitetura e manutenção de hardware e redes de computadores', 'Suporte técnico, sistemas operacionais e fundamentos de desenvolvimento'],
    modality: 'Técnico (consultar unidade/polo Tecmix)',
    aliases: ['tecnico em informatica', 'redes e hardware', 'curso tecnico computador', 'tecmix informatica'],
  },
  'tecnico:enfermagem': {
    shortDescription: 'Formação técnica da Tecmix para atuação profissional em assistência de enfermagem.',
    publishedSyllabus: ['Procedimentos de assistência ao paciente, biossegurança e farmacologia aplicada', 'Estágio supervisionado conforme regulamentação técnica do polo'],
    modality: 'Técnico (consultar requisitos, estágio e autorização no polo Tecmix)',
    aliases: ['tecnico em enfermagem', 'enfermagem', 'hospital', 'area da saude tecnico'],
  },
  'graduacao:banco-de-dados': {
    shortDescription: 'Graduação superior do Centro Universitário IM focada em modelagem, SQL, governança e administração de dados.',
    publishedSyllabus: ['Modelagem relacional e consulta estruturada com SQL', 'Administração, segurança, performance e arquitetura de bancos de dados'],
    modality: 'EaD / Semipresencial (Centro Universitário IM)',
    aliases: ['sql', 'trabalhar com sql', 'faculdade de dados', 'graduacao banco de dados', 'faculdade tecnologia'],
  },
  'graduacao:administracao': {
    shortDescription: 'Graduação superior do Centro Universitário IM em gestão organizacional, finanças, pessoas e estratégia.',
    publishedSyllabus: ['Teoria geral da administração, finanças corporativas, marketing e logística', 'Gestão de pessoas, planejamento estratégico e tomada de decisão'],
    modality: 'EaD / Semipresencial (Centro Universitário IM)',
    aliases: ['faculdade de administracao', 'bacharelado administracao', 'graduacao administracao', 'administracao'],
  },
  'graduacao:pedagogia': {
    shortDescription: 'Licenciatura do Centro Universitário IM para docência e gestão educacional.',
    publishedSyllabus: ['Didática, psicologia da educação, alfabetização e currículo escolar', 'Gestão pedagógica e práticas educacionais'],
    modality: 'EaD / Semipresencial (Centro Universitário IM)',
    aliases: ['pedagogia', 'ser professora', 'licenciatura pedagogia', 'faculdade educacao'],
  },
  'graduacao:ciencias-contabeis': {
    shortDescription: 'Graduação do Centro Universitário IM em contabilidade societária, tributária, custos e controladoria.',
    publishedSyllabus: ['Contabilidade geral, análise de demonstrações financeiras e gestão tributária', 'Auditoria, perícia e controladoria empresarial'],
    modality: 'EaD / Semipresencial (Centro Universitário IM)',
    aliases: ['contabilidade', 'contador', 'ciencias contabeis', 'faculdade contabeis'],
  },
};

export const INTENT_DISAMBIGUATION_RULES: IntentDisambiguationRule[] = [
  {
    id: 'hotel',
    triggers: ['trabalhar em hotel', 'emprego em hotel', 'curso de hotel'],
    candidateSlugs: ['profissionalizante:recepcionista-de-hotel', 'profissionalizante:camareira'],
    clarifyingQuestion: 'Você se imagina mais na recepção ou cuidando da organização dos quartos?',
    reason: 'Há opções específicas de hotelaria conforme a função desejada.',
  },
  {
    id: 'carro_moto',
    triggers: ['carro e moto', 'gosto de carro e moto', 'mecanica'],
    candidateSlugs: ['profissionalizante:mecanica-automotiva', 'profissionalizante:mecanica-de-motos'],
    clarifyingQuestion: 'Você gostaria de começar por carro ou por moto?',
    reason: 'A rede separa as formações práticas de automóveis e motocicletas.',
  },
  {
    id: 'roupa',
    triggers: ['trabalhar com roupa', 'fazer roupa', 'area de moda'],
    candidateSlugs: ['profissionalizante:corte-e-costura', 'profissionalizante:modelagem'],
    clarifyingQuestion: 'Você quer aprender a costurar a peça ou a criar o molde?',
    reason: 'Corte e Costura foca na confecção da peça, enquanto Modelagem ensina a desenvolver os moldes.',
  },
  {
    id: 'predio_manutencao',
    triggers: ['manutencao em predio', 'manutencao predial'],
    candidateSlugs: [
      'profissionalizante:eletricista-e-instalador-predial',
      'profissionalizante:instalacao-e-manutencao-de-ar-condicionado',
    ],
    clarifyingQuestion: 'O que te interessa mais, a instalação elétrica ou os aparelhos de ar-condicionado?',
    reason: 'Ambas atendem manutenção predial, mas em especialidades distintas.',
  },
  {
    id: 'planilha',
    triggers: ['planilha no servico', 'usar planilha', 'aprender planilha'],
    candidateSlugs: ['profissionalizante:informatica', 'profissionalizante:excel-avancado'],
    clarifyingQuestion: 'Você já usa o Excel no dia a dia?',
    reason: 'Informática cobre a base do computador e escritório; Excel Avançado aprofunda fórmulas e relatórios.',
  },
  {
    id: 'animais',
    triggers: ['trabalhar com animais', 'cuidar de animais', 'area pet'],
    candidateSlugs: ['profissionalizante:auxiliar-de-veterinario', 'profissionalizante:banho-e-tosa'],
    clarifyingQuestion: 'Você prefere o apoio na clínica ou os cuidados de banho e tosa?',
    reason: 'A área de saúde pet oferece rotina clínica e estética animal em cursos separados.',
  },
  {
    id: 'desenho',
    triggers: ['interesse em desenho', 'quero aprender desenho', 'gosto de desenhar'],
    candidateSlugs: ['profissionalizante:desenho-artistico', 'profissionalizante:design-grafico'],
    clarifyingQuestion: 'Você quer desenhar no papel ou criar peças no computador?',
    reason: 'Desenho Artístico desenvolve traço manual e Design Gráfico trabalha criação digital.',
  },
  {
    id: 'administracao_linha',
    triggers: ['administracao', 'curso de administracao', 'quero estudar administracao'],
    candidateSlugs: ['profissionalizante:administracao-executiva', 'graduacao:administracao'],
    clarifyingQuestion: 'Você procura uma qualificação profissional mais rápida ou uma faculdade de Administração?',
    reason: 'Existe a formação profissionalizante no Instituto Mix e o bacharelado no Centro Universitário IM.',
  },
  {
    id: 'farmacia_linha',
    triggers: ['trabalhar numa farmacia', 'trabalhar em farmacia', 'curso de farmacia'],
    candidateSlugs: ['profissionalizante:atendente-de-farmacia-e-drogaria'],
    clarifyingQuestion:
      'Você procura o curso profissionalizante para atendimento de balcão em farmácia e drogaria ou busca formação técnica ou graduação?',
    reason: 'Atendente de Farmácia e Drogaria prepara para o balcão e apoio ao farmacêutico; formações técnicas ou superiores seguem outras habilitações.',
  },
  {
    id: 'design_grafico_linha',
    triggers: ['design grafico'],
    candidateSlugs: ['profissionalizante:design-grafico', 'graduacao:design-grafico'],
    clarifyingQuestion: 'Você busca o curso profissionalizante de Design Gráfico ou a graduação superior no Centro Universitário IM?',
    reason: 'Design Gráfico está publicado tanto como curso profissionalizante quanto como graduação.',
  },
];
