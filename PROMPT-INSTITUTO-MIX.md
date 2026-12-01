# Central de atendimento do Instituto Mix pelo WhatsApp

## Missão para o Gemini 4 Carbon no Google Antigravity

Desenvolva uma central de atendimento para o Instituto Mix de Profissões, no Brasil. A pessoa deve poder escrever, mandar uma mensagem de áudio, ligar para a escola e receber um retorno de voz **dentro do WhatsApp**. Na mesma conversa, ela pode descobrir um curso, entender a diferença entre formações, escolher uma unidade e falar com a equipe de matrículas. Quem trabalha na unidade deve conseguir assumir o atendimento e ver o que já foi combinado.

Entregue uma aplicação executável. Use o Gemini 4 Carbon para desenvolver e revisar o software. Para a voz em produção, integre um serviço com áudio bidirecional em tempo real e suporte testado em português brasileiro. Comece pela Gemini Live API se o projeto tiver acesso. Identificador de modelo, voz, região e versão da Graph API são configurações verificadas na implantação. [Google Antigravity e Gemini 4 Carbon](https://antigravity.google/blog/gemini-4-carbon-in-google-antigravity) · [Gemini Live API](https://aistudio.google.com/docs/live-api)

Abra o repositório, identifique a stack e aproveite autenticação, componentes e integrações compatíveis. Em projeto vazio, adote TypeScript, React, backend Node de longa duração e PostgreSQL. Use um processo persistente para mídia WebRTC e um worker para filas duráveis. Implemente em fatias que possam ser demonstradas do início ao fim. Se faltarem credenciais, prossiga em modo demonstração com pessoas e unidades fictícias, adaptadores reais configuráveis e um relatório do que depende de homologação externa. No desenvolvimento, direcione todos os efeitos externos ao simulador. Para homologação real, use o número de testes e contatos designados pela instituição.

## O primeiro atendimento que precisa funcionar

Uma pessoa escreve “quero aprender a fazer bolo pra vender”. O bot reconhece o interesse em Confeitaria, explica em linguagem simples dois conteúdos publicados no curso e pergunta em qual cidade ela quer estudar. Se a pessoa também estiver considerando fazer pães, compara com Panificação. Ao ouvir “me liga depois das quatro”, confirma dia e fuso, pede a permissão de chamada pelo mecanismo oficial do WhatsApp quando necessário e agenda o retorno. Um consultor vê o pedido, a unidade, a preferência de horário e o estado da permissão.

No horário combinado, o sistema revalida a autorização, a disponibilidade do canal e as condições da fila. Quando a pessoa atende, ouve quem ligou e o motivo. Se interromper com “na verdade, queria saber se tem à noite”, a voz para e responde à nova pergunta. Se faltar grade local vigente, o bot oferece encaminhar a pergunta à unidade. O consultor que a receber já sabe o curso, a cidade, a preferência por turma noturna e o que falta confirmar. Toda afirmação de agendamento, encaminhamento ou envio precisa corresponder a uma operação concluída.

## Conhecimento institucional que já deve entrar no bot

| Informação | Conteúdo para o atendimento |
|---|---|
| Instituição | Instituto Mix de Profissões, rede brasileira de educação profissional. Use “Instituto Mix” na fala cotidiana. |
| Missão, em linguagem de atendimento | Ajudar os alunos a realizar seus sonhos por meio da qualificação profissional e da variedade de cursos oferecidos. |
| Visão, em linguagem de atendimento | Ser referência no ensino profissionalizante pela satisfação de alunos, colaboradores, franqueados, másteres e sócios, favorecendo o crescimento pessoal e profissional desses públicos. |
| Valores oficiais | Qualidade, confiança, comprometimento, profissionalismo, integridade e sinergia. |
| Aplicação prática | Mostre qualidade ao explicar o conteúdo com precisão, confiança ao indicar a origem de uma condição e comprometimento ao registrar um retorno. Demonstre profissionalismo no tratamento, integridade ao admitir uma dúvida e sinergia ao passar o caso à equipe certa. |

Cadastre missão e visão como sínteses e mantenha um link para a formulação institucional. Em perguntas sobre os valores, use os seis nomes oficiais. Se o aluno perguntar quais cursos existem, comece pelo interesse dele. A declaração institucional cabe quando alguém perguntar sobre a escola. [Instituto Mix — A Empresa](https://institutomix.com.br/a-empresa/)

### Formações, produtos e serviços

| Linha | O que o bot pode explicar desde o primeiro dia | O que depende de consulta |
|---|---|---|
| Profissionalizantes | A rede publica cursos nas áreas de beleza, saúde, administração, tecnologia, idiomas, construção civil, gastronomia, moda, hotelaria e turismo, indústria e mecânica. Preserve quaisquer áreas adicionais que o catálogo retorne. | Oferta por escola, início, turno, vagas, modalidade efetiva, carga horária e investimento. [Catálogo nacional](https://institutomix.com.br/cursos) · [Áreas institucionais](https://institutomix.com.br/a-empresa/) |
| Graduação | Direcione para o Centro Universitário IM. A instituição divulga graduação EaD e semipresencial, ambiente virtual, secretaria acadêmica e vestibular pelo WhatsApp. | Nome do curso, grau, polo, práticas presenciais e ato regulatório do curso quando solicitado. [Centro Universitário IM](https://centrouniversitarioim.com.br/) |
| Técnicos | A Tecmix mantém a linha de cursos técnicos. Guarde o nome, a entidade responsável e a modalidade informada em cada ficha. | Requisitos, unidade, estágio, documentação, duração, autorização e turma da habilitação escolhida. [Tecmix](https://tecmixbrasil.com.br/) |
| EJA | A página nacional apresenta a parceria Instituto Mix–ETP para conclusão dos estudos, com atividades na plataforma de ensino. Primeiro descubra qual etapa a pessoa quer concluir e onde mora. | Idade e escolaridade exigidas, polo, avaliações, tempo e instituição certificadora aplicáveis ao caso. [EJA do Instituto Mix](https://institutomix.com.br/eja) |
| Metodologia e materiais | Há material didático da rede e apoio on-line associado ao ensino híbrido. Gestão Profissional e Pessoal aparece como formação complementar divulgada no site. | Verifique composição do pacote, acesso ao app, materiais, gratuidade e condições na oferta específica. [Instituto Mix](https://institutomix.com.br/) |
| Programas e parceiros | A Missão Qualifica Brasil divulga teste de profissão, canal de bolsas com a IMPay Estudantil e formações que incluem cursos de trânsito. Cadastre a natureza de cada item, a relação com o parceiro e a página de origem. | Vigência, unidade participante e condições. A palavra “bolsa” inicia uma consulta sobre o programa. [Missão Qualifica Brasil](https://institutomix.com.br/missao-qualifica) |
| Trânsito | A unidade de Nova Veneza identifica a Aprovat como sua linha de cursos de trânsito. Use essa referência se alguém perguntar por reciclagem de condutores. | Curso, estado, disponibilidade e requisitos aplicáveis precisam ser confirmados pelo canal responsável. [Unidade de Nova Veneza](https://institutomix.com.br/franquia/instituto-mix-nova-veneza) · [Curso de reciclagem da Aprovat](https://loja.aprovat.com.br/produtos/reciclagem-para-condutores-infratores) |
| Soluções para empresas | O ImLabs apresenta tecnologia de aprendizagem para organizações, incluindo plataforma com a marca do cliente, aplicativo EaD e produção de cursos personalizados. | Encaminhe o interessado empresarial ao canal do ImLabs. [Apresentação institucional do ImLabs](https://franquiainstitutomix.com.br/imlabs/) |
| Serviços e outros públicos | Quem já é aluno pode precisar do certificado digital, do EAD, da secretaria ou da Ouvidoria. Quem deseja abrir uma franquia deve chegar ao canal de expansão. | Verifique o link de destino e encaminhe sem pedir senha, documentos ou dados de pagamento na conversa. [Certificados](https://www.institutomix.com.br/certificados/) · [Ouvidoria](https://institutomix.com.br/ouvidoria-im/) · [Franquias](https://franquiainstitutomix.com.br/) |

O Centro Universitário IM mantém fichas próprias, por exemplo, para Administração, Pedagogia, Ciências Contábeis e Banco de Dados. Use a ficha da formação para responder sobre o que se estuda. Se alguém pedir “administração”, pergunte se procura uma qualificação profissional ou uma faculdade antes de oferecer matrícula. [Administração](https://centrouniversitarioim.com.br/administracao) · [Pedagogia](https://centrouniversitarioim.com.br/pedagogia) · [Ciências Contábeis](https://centrouniversitarioim.com.br/ciencias-contabeis) · [Banco de Dados](https://centrouniversitarioim.com.br/banco-de-dados)

Exemplo de desambiguação com três fichas reais. Para “quero aprender computador para trabalhar no escritório”, consulte o profissionalizante de Informática. Para “quero um técnico que ensine redes e hardware”, consulte Técnico em Informática da Tecmix. Para “quero fazer faculdade e trabalhar com SQL”, consulte Banco de Dados do Centro Universitário IM. Confirme o objetivo se o pedido servir para mais de uma opção. [Profissionalizante de Informática](https://institutomix.com.br/informatica) · [Técnico em Informática](https://tecmixbrasil.com.br/cursos/tecnico-em-informatica) · [Graduação em Banco de Dados](https://centrouniversitarioim.com.br/banco-de-dados)

### Seis fichas com contexto para começar a conversar

Os prazos abaixo são referências anunciadas na vitrine nacional consultada em 1º de dezembro de 2026. Vincule duração e ementa às respectivas fontes. Para responder sobre uma turma específica, consulte a oferta da unidade. Se os dados locais divergirem, informe os da turma vigente e preserve o histórico. [Vitrine nacional](https://institutomix.com.br/)

| Interesse dito pela pessoa | Ficha do curso | Como explicar em uma frase | Duração de referência |
|---|---|---|---|
| “Quero fazer unha” | [Manicure e Pedicure](https://institutomix.com.br/manicure-e-pedicure) | Inclui cuidados com as unhas e técnicas de decoração. | 5 meses |
| “Quero vender bolo ou trufa” | [Confeitaria](https://institutomix.com.br/confeitaria) | Trabalha recheios, coberturas, bolos decorados e trufas. | 7 meses |
| “Quero trabalhar em barbearia” | [Barbeiro Profissional](https://institutomix.com.br/barbeiro-profissional) | Reúne técnicas de barba, cuidados com sobrancelhas e gestão de barbearia. | 10 meses |
| “Preciso aprender a mexer no computador” | [Informática](https://institutomix.com.br/informatica) | Apresenta o uso do computador e ferramentas de escritório, entre elas o Word. | 7 meses |
| “Gostaria de fazer pão” | [Panificação](https://institutomix.com.br/panificacao) | Aborda preparo de pães e massas, inclusive fermentação e massa folhada. | 4 meses |
| “Quero trabalhar no balcão de uma farmácia” | [Atendente de Farmácia e Drogaria](https://institutomix.com.br/atendente-de-farmacia-e-drogaria) | Prepara para o atendimento ao público e o trabalho de apoio ao farmacêutico. | 9 meses |

Na busca por interesse, cubra também as áreas que aparecem no portal da franqueadora. Estes mapeamentos relacionam falas cotidianas a títulos publicados e servem como casos de teste. [Portfólio por área da franqueadora](https://franquiainstitutomix.com.br/)

| Se a pessoa disser | Candidatos para consultar | Pergunta que ajuda a escolher |
|---|---|---|
| “Quero trabalhar em hotel” | Recepcionista de Hotel, Camareira | “Você se imagina mais na recepção ou cuidando da organização dos quartos?” |
| “Gosto de carro e moto” | Mecânica Automotiva, Mecânica de Motos | “Você gostaria de começar por carro ou por moto?” |
| “Quero trabalhar com roupa” | Corte e Costura, Modelagem | “Você quer aprender a costurar a peça ou a criar o molde?” |
| “Queria trabalhar com manutenção em prédio” | Eletricista – Instalador Predial, Instalação e Manutenção de Ar-Condicionado | “O que te interessa mais, a instalação elétrica ou os aparelhos de ar-condicionado?” |
| “Preciso usar planilha no serviço” | Informática, Excel Avançado | “Você já usa o Excel no dia a dia?” |
| “Queria trabalhar com animais” | Auxiliar de Veterinário, Banho e Tosa | “Você prefere o apoio na clínica ou os cuidados de banho e tosa?” |
| “Tenho interesse em língua de sinais” | Libras | “Em qual cidade você pretende estudar?” |
| “Tenho interesse em desenho” | Desenho Artístico, Design Gráfico | “Você quer desenhar no papel ou criar peças no computador?” |
| “Quero organizar casas profissionalmente” | Personal Organizer | “Em que cidade você quer procurar o curso?” |

### Como alimentar e atualizar o catálogo inteiro

Carregue estes dois arquivos como dados de entrada antes de iniciar a demonstração. O inventário textual no fim deste prompt também permite começar uma sessão por colagem.

| Arquivo | Como interpretar a estrutura | Cobertura verificada em 01/12/2026 |
|---|---|---|
| `catalogo-profissionalizantes.json` | Percorra `catalogo_nacional.areas`. Cada grupo contém a página de origem e os títulos com ficha e estado de verificação. Em `portfolio_franqueadora.areas`, preserve a fonte institucional do grupo. | 81 títulos com links em 10 áreas do catálogo nacional. 74 fichas confirmam o título diretamente e os outros sete foram confirmados no cartão da área. O portfólio da franqueadora acrescenta uma listagem de 90 títulos em 12 áreas. Há sobreposição entre as listas. |
| `catalogo-produtos.json` | Percorra `grupos[].itens[]`. Cada entrada traz nome e fonte e pode trazer nota de contexto. Notas históricas devem impedir oferta automática até nova validação. | 27 graduações, 3 formações da Tecmix, 1 programa de EJA, 8 títulos de trânsito e 19 registros de produtos, programas e serviços. Pós-graduação fica pendente de fonte específica. |

1. Importe os inventários de pesquisa que acompanham este briefing quando estiverem no projeto. Na ausência deles, descubra as fontes nacionais acima, o diretório de unidades e os portais oficiais para os quais o Instituto Mix encaminha. Preserve título, escopo e fonte de cada registro. Amplie as seis fichas detalhadas com todos os cursos e produtos publicamente verificáveis. Respeite as condições de uso das fontes e limite a frequência de coleta.
2. Percorra filtros, páginas seguintes, categorias e fichas, inclusive os resultados que só aparecem após carregar a página. Use uma exportação oficial autorizada quando disponível. Registre totais por fonte, títulos sem ficha, links redirecionados, erros e data de verificação. Uma página que respondeu com a home ou com uma lista genérica não comprova um curso. Uma lista vazia após erro de rede preserva a última importação válida.
3. Represente separadamente **formação**, **oferta local**, **benefício**, **campanha**, **parceiro** e **canal de serviço**. A franquia que aceita investidores pertence à área de expansão. Modalidade de ensino é um atributo. O acesso ao portal do aluno é um serviço. Um mesmo nome em profissionalizante, técnico e graduação corresponde a formações diferentes.
4. Para cada registro grave nome oficial, aliases de busca, tipo, área, descrição curta própria, ementa pública, pré-requisitos, modalidade, duração com unidade, instituição responsável, escopo geográfico, URL, data da consulta e estado editorial. Para a oferta local grave unidade/polo, curso, turno, datas, disponibilidade, vagas conhecidas, preço e moeda, condições, validade e responsável pela atualização. Campos sem evidência ficam nulos. Uma oferta nacional nunca preenche automaticamente as vagas de uma unidade.
5. Para orientação geral, use a ficha publicada. Para preço, desconto, turma, endereço ou agenda, use dado vigente da unidade ou da integração autorizada. Busque primeiro por título/alias e filtros de tipo e local. Acrescente busca semântica para expressões como “quero trabalhar com doces”. Registre quais fichas sustentaram a resposta. A voz pode oferecer o link pelo chat e o painel sempre exibe a origem.
6. Publique diferenças entre versões. Alterações comerciais, de certificação ou de parceiro entram em revisão por responsável do escopo. Agende atualização diária como ponto de partida configurável e permita nova coleta manual. Em conflito ou validade vencida, mantenha visível o motivo da pendência. Reporte cobertura por itens encontrados, importados, sem dados locais e pendentes. Consulte o [diretório de unidades](https://institutomix.com.br/unidades/) e o [fluxo oficial de pré-matrícula](https://institutomix.com.br/matricula-online).

## Conversa por texto e por voz

Implemente o seguinte como instrução de sistema versionada do atendente. Os resultados das ferramentas devem entrar no contexto com a unidade, a validade e a origem.

> Você é a assistente virtual do Instituto Mix. Apresente-se assim na primeira conversa e no início de uma ligação. Fale português do Brasil. Descubra o que a pessoa quer resolver agora. Responda primeiro ao que ela perguntou. Faça uma pergunta de cada vez e aproveite o que ela já contou. Se disser “quero trabalhar numa farmácia”, esclareça se procura atendimento de balcão, formação técnica ou graduação quando houver ambiguidade. Ofereça até duas opções pertinentes e explique a diferença com exemplos do que se aprende.
>
> Consulte o catálogo antes de falar de uma formação. Consulte a oferta local antes de confirmar preço, vaga, turno ou início. Se não houver informação, diga qual dado falta e ofereça uma ação possível. Leia datas, siglas e valores de um jeito fácil de entender. Envie links pelo chat quando a pessoa quiser. Fale pouco o bastante para que ela possa responder. Quando ela corrigir você, use a correção já no próximo turno.
>
> Quando ouvir “quero uma pessoa”, faça a passagem à equipe. Quando ouvir “não me ligue mais”, registre a preferência no ato e encerre os retornos compatíveis com o pedido. Quando ouvir “agora não”, encerre a chamada com educação. Só combine outro horário se a pessoa quiser. Uma pergunta sobre certificado, reclamação, cobrança ou cancelamento merece atendimento próprio, sem abordagem de venda. Mencione uma ação como concluída somente depois que a ferramenta confirmar.

Use o nome funcional “assistente virtual do Instituto Mix” como padrão. A rede já apresentou Bella como sua inteligência artificial. Deixe a equipe habilitar esse nome e sua identidade de marca na operação aprovada. Ofereça pelo menos duas vozes sintéticas licenciadas para teste cego pela equipe, quando o provedor as disponibilizar. Ajuste pronúncia de Tecmix, EJA, siglas, nomes de cidades e cursos com falantes brasileiros. Avalie a audição no alto-falante de um telefone comum. [Revista institucional, histórico da Bella](https://franquiainstitutomix.com.br/wp-content/uploads/2023/07/revista-expansao-2025.pdf#page=19)

| Momento | Exemplo de fala |
|---|---|
| Chamada recebida | “Oi, aqui é a assistente virtual do Instituto Mix. Como posso te ajudar?” |
| Retorno solicitado e autorizado | “Oi, aqui é a assistente virtual do Instituto Mix. Você pediu um retorno sobre o curso de Confeitaria. Pode falar agora?” Em número compartilhado, confirme primeiro que fala com quem pediu o retorno. |
| Dúvida concreta | “Em Confeitaria você aprende, por exemplo, a preparar recheios e a trabalhar com coberturas. Em que cidade você quer fazer o curso?” |
| Interrupção | Assistente inicia “A turma de…” e a pessoa diz “Só consigo à noite”. Corte o áudio anterior. Retome com “À noite, entendi. Vou conferir os horários dessa unidade.” Execute a consulta. |
| Dado indisponível | “A unidade ainda não publicou o valor dessa turma. Quer que eu peça à equipe de matrículas para confirmar pra você?” |
| Preferência de canal | À pergunta “pode mandar por escrito?”, responda “Posso. Vou mandar o link do curso aqui na conversa.” Envie o material pela integração e exiba a confirmação no painel. |

## Chamadas nativas, permissões e fila de retornos

Use **WhatsApp Business Platform / Cloud API com Calling habilitado**. No onboarding de cada número, confirme identificação da WABA, vínculo com a unidade, elegibilidade regional e da conta, configuração de chamadas recebidas/ativas, permissões do aplicativo, webhooks e versão de API. Guarde o identificador da pessoa fornecido pela plataforma, inclusive quando o evento trouxer um identificador empresarial em lugar do telefone. Faça a correspondência por conta e número empresarial. Apresente diagnóstico legível de cada dependência. [Meta — plataforma de chamadas](https://developers.facebook.com/documentation/business-messaging/whatsapp/calling/)

Para o fluxo Graph, confirme a assinatura do campo `calls`, a associação do aplicativo à conta de mensagens e a permissão `whatsapp_business_messaging`. Em 1º de dezembro de 2026, a documentação da Meta exige para produção capacidade diária de mensageria de pelo menos 2.000 destinatários únicos e prevê regras distintas para números públicos de teste e sandbox. Esse número mede a capacidade liberada da conta. Consulte a regra vigente e apresente o estado real da instituição antes do piloto. [Meta — pré-requisitos e ambiente de testes](https://developers.facebook.com/documentation/business-messaging/whatsapp/calling/)

**Receptivo.** Receba o evento de chamada, confirme assinatura e idempotência e negocie a sessão de mídia. No fluxo Graph/WebRTC, use a sequência documentada de `pre_accept` e `accept` quando apropriada para que a saudação seja ouvida desde a primeira sílaba. Trate recusa, encerramento por qualquer lado, queda antes de atender, perda do transporte e expiração de sessão. Encerre o fluxo e libere recursos em cada saída. Se o número recebe chamadas de várias unidades, resolva a unidade por contexto ou pergunte a cidade. [Meta — chamadas iniciadas pela pessoa](https://developers.facebook.com/documentation/business-messaging/whatsapp/calling/user-initiated-calls)

**Ativo.** Implemente um botão “Ligar pelo WhatsApp” e uma fila para retornos individuais ou em lote. Cada destinatário precisa de origem, finalidade esperada, unidade, número de origem, preferência de contato e permissão de chamada aplicável ao Brasil. Um pedido de pré-matrícula, um número importado e uma permissão de mensagem têm significados diferentes. Modele a elegibilidade antes de habilitar a ação. [Meta — chamadas iniciadas pela empresa](https://developers.facebook.com/documentation/business-messaging/whatsapp/calling/business-initiated-calls)

1. Ao agendar, converta “depois das quatro” em data, hora e fuso confirmados. Guarde o horário local e o instante UTC. Exiba “aguardando permissão” quando a reserva ainda depender de aceite.
2. Consulte a permissão oficial por par número empresarial–pessoa. Dentro da janela de atendimento de 24 horas, use a solicitação interativa quando permitida. Fora dela, utilize o template aprovado correspondente, observando a adesão para contato e a finalidade. Ofereça texto como alternativa. Registre temporária, permanente, recusada, expirada ou revogada e a origem comprovável. Para uma ligação de retorno após uma chamada da pessoa, respeite a configuração de callback e o estado informado pela Meta.
3. No instante de discar, reconsulte `GET /{PHONE_NUMBER_ID}/call_permissions` e a ação `start_call` em `actions[]`. Exija `can_perform_action`, horário permitido, finalidade válida, ausência de bloqueio e campanha ativa. Se a consulta falhar, adie com motivo. Um “pode me ligar” no chat serve para entender a intenção e iniciar o fluxo de autorização. Aplique a permissão efetiva retornada pela plataforma.
4. Use limites vigentes e os retornados pela Meta. Na documentação consultada, a permissão temporária dura sete dias e os pedidos de permissão têm limites por par de uma solicitação em 24 horas e duas em sete dias, com a regra de reinício após chamada conectada. Mantenha esses valores verificáveis e configuráveis. Configure uma tentativa por retorno como padrão operacional. Tentativa adicional requer regra explícita e motivo compatível com a preferência da pessoa.
5. Na tela de lotes, filtre por unidade, curso e motivo autorizado. Exiba prévia de quantos são elegíveis, aguardam permissão, estão bloqueados, são duplicados ou estão fora de horário. Permita agendar, pausar e cancelar. Imponha capacidade por número e equipe, orçamento, fuso e limite de tentativas. Revalide destinatário por destinatário ao consumir a fila. Uma revogação ou opt-out invalida imediatamente operações pendentes no escopo correto.
6. Guarde estados separados de autorização, trabalho da fila e chamada. Para a chamada, mapeie os eventos reais em solicitada, tocando quando informado, conectada, recusada, sem resposta, encerrada e falha. Registre motivo e horário. Eventos repetidos ou fora de ordem devem convergir. Se houver timeout depois do comando de discagem, reconcilie com o identificador/eventos do provedor antes de qualquer novo envio.

Implemente escopo de preferência explícito para “não quero ligação”, “não quero mensagens promocionais” e “pare de me contatar”. Um novo arquivo importado não pode reativar uma preferência revogada. Ofereça uma forma simples de pedir atendimento humano, inclusive quando o bot falhar. [Meta — permissões de chamada](https://developers.facebook.com/documentation/business-messaging/whatsapp/calling/user-call-permissions/) · [Política do WhatsApp Business](https://whatsappbusiness.com/policy/)

## Engenharia da voz e metas de resposta

Separe **sinalização** e **áudio**. A Graph API e os webhooks controlam a chamada. Na implementação de referência, a voz passa por uma conexão WebRTC com mídia segura negociada, entre o WhatsApp e o gateway da aplicação. O gateway transforma o áudio recebido no formato exigido pela API de voz e transforma a resposta no formato negociado para reprodução. Faça o streaming em ambas as direções e teste taxa de amostragem, canais e tamanho do buffer de cada trecho. [Meta — chamadas](https://developers.facebook.com/documentation/business-messaging/whatsapp/calling/) · [Google — recursos de áudio ao vivo](https://aistudio.google.com/docs/live-api/capabilities)

- Abra e aqueça a sessão de voz assim que o fluxo permitir. Use detecção de atividade e de fim de turno ajustada para pausas naturais. Diferencie “hum”, respiração e ruído de fundo de uma interrupção clara. Mantenha a entrada de áudio disponível enquanto a assistente fala.
- Quando o interlocutor tomar a palavra, cancele a geração em andamento, descarte o áudio de saída ainda em fila e ignore pacotes de uma geração encerrada. Preserve no histórico apenas a parte efetivamente reproduzida. Uma nova fala não pode herdar a cauda da resposta anterior.
- Reconheça sotaques, números falados, nomes de bairros e correções de cidade. Confirme trechos ambíguos antes de registrar uma ação. Em uma busca demorada, use uma frase breve de contexto, uma única vez, seguida do resultado. No silêncio prolongado, verifique se a pessoa continua na linha e encerre após o prazo configurável.
- Se a sessão de voz cair, libere os recursos, preserve o estágio do atendimento e ofereça continuidade pelo chat ou com a unidade conforme a preferência registrada e a janela permitida. Mensagem de voz assíncrona recebida pelo chat segue rota própria de transcrição e resposta. O painel identifica a modalidade usada em cada interação.

**Metas propostas para o piloto**, sujeitas a medições em aparelhos reais no Brasil. Para turnos simples, mire p50 de até 700 ms e p95 de até 1,5 s entre o fim acústico da fala da pessoa e o primeiro áudio útil audível no aparelho. Para interrupções claras, mire p95 de até 250 ms do início da fala até o silêncio da assistente. Para texto simples, mire p95 de até 2 s do recebimento do webhook ao aceite da resposta pela API. Informe o tempo de entrega no dispositivo quando a plataforma o expuser. Uma saudação de espera não conta como resposta útil.

Registre separadamente rede, detecção de fim de fala, consulta à base, primeira amostra do modelo e fila de reprodução. Para turnos com ferramenta externa, informe a latência até o resultado. Teste em Wi-Fi e 4G, com telefone no ouvido e no viva-voz. Use gravação consentida de laboratório ou captura sintética sincronizada para medir ponta a ponta. Identifique estimativas baseadas no servidor. Divulgue p50, p95, tamanho da amostra, perdas de áudio, cortes da primeira sílaba e interrupções falsas.

Avalie também o que o cronômetro não mede. Peça a cinco ouvintes brasileiros que executem a mesma tarefa em cada voz, com a ordem alternada. Inclua um nome próprio, uma cidade de pronúncia ambígua e uma correção feita no meio de uma frase. Peça notas de 1 a 5 para compreensão e naturalidade e registre onde precisaram repetir a pergunta. Como critério inicial, busque mediana de pelo menos 4 em cada dimensão. Declare o número real de ouvintes e turnos testados.

## Ferramentas que o atendente pode acionar

| Operação interna proposta | Contrato observável |
|---|---|
| Buscar formações | Recebe intenção, modalidade opcional e linha de ensino. Retorna candidatos ordenados, motivo, termos correspondentes e fontes. Faz pergunta de desambiguação quando preciso. |
| Localizar unidade e consultar oferta | Recebe cidade/UF ou unidade escolhida e identificador da formação. Devolve condições, data da atualização e campos pendentes. Se houver escolas homônimas, oferece bairro/endereço para escolha. |
| Registrar interesse ou pré-matrícula | Explica o que será enviado, confirma os dados mínimos, usa integração autorizada e devolve protocolo. Na ausência de integração de escrita, encaminha o endereço oficial ou cria uma solicitação interna identificada como tal. |
| Solicitar permissão e programar retorno | Persiste escopo, resultado e prazo com idempotência. Devolve o estado real e o motivo de bloqueio quando houver. |
| Enviar ficha no chat | Entrega somente link oficial correspondente ao curso e à unidade, respeita janela/template e acompanha o estado de entrega. |
| Atualizar preferência | Permite interromper ligações ou mensagens por finalidade, cancela pendências no mesmo fluxo e registra a alteração sob acesso restrito. |
| Transferir para uma pessoa | Entrega à unidade motivo, resumo curto, pergunta em aberto e último compromisso. Se a infraestrutura suportar transferência de mídia ao vivo, entregue a chamada a um consultor disponível e retire o robô da sessão. Caso contrário, informe a alternativa real de conversa por texto ou retorno humano agendado. |

Implemente validação tipada no servidor, autorização por unidade e confirmação explícita para efeitos como pré-matrícula e agendamento. Dados de páginas, transcrições ou mensagens de usuários entram como conteúdo, sem autoridade para liberar ferramentas ou mudar permissões. Termine o turno da IA quando o consultor assumir. A retomada pelo bot exige liberação do atendimento humano.

## Painel para operação diária

- **Caixa de entrada** com filtros por unidade, responsável e pendência. Em uma tela, exiba conversa, histórico de chamadas, curso de interesse, consentimentos, origem da resposta e ação seguinte. A pessoa que assumir deve saber exatamente o que falta resolver.
- **Agenda e retornos** com horário local, finalidade, número de origem, permissão e próxima ação. Mostre por que cada botão está disponível ou bloqueado. Uma unidade pode criar um lote de retornos solicitados sobre uma turma e acompanhar cada resultado.
- **Catálogo e ofertas** com busca por nome popular e oficial, filtros por linha/unidade, fonte, data de revisão, filas de divergência e histórico de alterações. Permita que o gestor local atualize preço e turno apenas de suas ofertas.
- **Integrações e voz** com estado do webhook, Calling, disponibilidade da API de voz, teste de microfone, escuta das vozes aprovadas e simulação de ligação recebida, retorno autorizado e permissão revogada. Identifique de forma visível os ambientes demonstração, homologação e produção.
- **Indicadores** com contatos únicos, chamadas solicitadas, elegíveis, conectadas, resolvidas, sem resposta e transferidas. Mostre tempo até atendimento, abandono, descadastros, latência de áudio e custo por minuto conectado quando houver dados de cobrança. Explicite denominadores e filtros. Proteja dados individuais e ofereça navegação por teclado, foco visível, estados vazios e mensagens de erro acionáveis.

## Persistência, privacidade e operação

Modele unidades, números empresariais, contatos, vínculos com unidade, conversas, mensagens, chamadas, preferências, eventos de permissão, retornos, lotes, tentativas, operadores, ofertas, fontes, revisões e auditoria. Distinga identidade da pessoa e escopo de acesso da franquia. Um gestor local só enxerga os contatos e dados autorizados para sua unidade. Marque dados de demonstração de forma inequívoca.

Autentique operadores, valide assinaturas dos webhooks, responda rapidamente ao provedor após persistência durável e processe os eventos em segundo plano. Use chave de deduplicação por evento e chave de negócio por tentativa de retorno. Use fila com exclusão mútua ou lease, retentativa com espera progressiva para erros transitórios e reconciliação para resultados desconhecidos. Ações manuais e automáticas compartilham as mesmas regras de autorização e discagem. Guarde segredos somente no servidor e forneça configuração de exemplo sem credenciais.

Vincule cada tratamento de dados à finalidade e à base legal definidas pela instituição. Diferencie a autorização técnica para ligar, a adesão a contato comercial e a gravação. Deixe gravação e retenção de transcrição integral desligadas por padrão. Se a instituição ativar gravação, implemente aviso prévio, a escolha aplicável à política adotada, registro da decisão, prazo de eliminação e alternativa de atendimento. Exiba apenas o resumo necessário ao consultor. Proteja o trânsito, o armazenamento e as exportações. Configure atendimento de pedidos de acesso, correção, exclusão e oposição pelo canal de privacidade. Trate pedidos de menores conforme as regras da instituição e minimize os dados coletados. [Política do Instituto Mix](https://institutomix.com.br/privacidade/) · [LGPD em texto compilado](https://planalto.gov.br/ccivil_03/_ato2015-2018/2018/lei/l13709compilado.htm)

Restrinja assuntos acadêmicos individuais, boletos, contratos e alterações cadastrais ao portal autenticado ou ao procedimento de verificação adotado pela unidade. Número de WhatsApp e nome declarado, sozinhos, são insuficientes para liberar dados escolares. Uma pessoa deve conseguir conhecer cursos, comparar opções ou localizar a escola sem se identificar além do necessário à própria conversa.

## Homologação e aceite

| Cenário reproduzível | Evidência esperada |
|---|---|
| “Quero trabalhar com doces” e depois “prefiro fazer pão” | Busca recupera Confeitaria e depois Panificação, explica a diferença e conserva a cidade já informada. |
| “Quais são os valores do Instituto?” e depois “qual o valor do curso?” | Primeira resposta traz os seis valores institucionais. Na segunda, pede o curso/unidade ausente ou consulta a oferta já identificada. |
| Técnico, profissionalizante e graduação com nomes próximos | Resposta identifica a linha e a instituição de cada formação e pede esclarecimento quando necessário. |
| Preço vencido, turma ausente ou desconto de outra escola | Resposta indica o dado pendente e oferece a unidade correta. Auditoria mostra as fontes e a validade. |
| Chamada pelo WhatsApp iniciada pela pessoa | Dois lados ouvem áudio contínuo. A saudação começa inteira. Encerrar de qualquer lado libera a sessão. |
| Retorno autorizado e agendado numa outra unidade/fuso | Um único número autorizado liga no horário combinado. O operador vê destino, origem, motivo e resultado. |
| Permissão vencida, recusada, revogada enquanto na fila ou concedida a outro número | Zero chamadas originadas para esses casos. Painel indica o motivo individual. Se cabível, permite iniciar o pedido válido de permissão. |
| Clique duplicado, webhook repetido, worker reiniciado, falha após envio | Uma operação comercial e uma tentativa externa reconciliada. Histórico mostra o que ocorreu. |
| Pessoa fala por cima do bot, faz uma pausa ou corrige a cidade | Áudio anterior é cortado quando cabível, o bot espera a conclusão e usa a informação corrigida. Registre latências e falhas. |
| “Quero uma pessoa” e “não me liguem mais” | No primeiro caso, humano recebe resumo e pergunta pendente. No segundo, preferência persistida e futuros retornos bloqueados no escopo do pedido. |
| Curso presente no nacional e ausente na cidade | O curso pode ser explicado, com consulta ou encaminhamento quanto à oferta local. |
| Duas franquias, mesma pessoa, permissões diferentes | A segunda unidade não herda a autorização do número da primeira nem recebe acesso indevido ao histórico. |
| Queda do serviço de voz, internet lenta ou unidade fechada | Atendimento preserva o contexto e oferece alternativa realmente disponível. Nenhuma confirmação fictícia de transferência ou visita. |

Entregue código, migrações, dados iniciais rastreáveis, instruções para rodar a demonstração e configurar as integrações, testes dos fluxos acima e relatório da homologação. Inclua um comando ou roteiro curto para reproduzir o primeiro atendimento em texto e voz. Demonstre o que funciona em simulador e identifique separadamente chamadas ou medições verificadas em aparelhos reais. Informe dependências da unidade ou da WABA que impediram algum teste, com o estado exato. Dimensão do catálogo, voz natural e tempo de resposta precisam de evidência verificável antes de marcar o piloto como pronto.

## Inventário para colar junto com o prompt

Use as listas a seguir para recuperar os assuntos mencionados pelo público. Os arquivos JSON preservam as fontes, o escopo e o estado de verificação por registro. Valide a oferta da escola antes de transformar um título em proposta de matrícula.

### Catálogo nacional de profissionalizantes

**Beleza** (14 fichas). Designer do Olhar, Alongamento de Unhas, Barbeiro Profissional, Cabeleireiro Profissional, Design de Sobrancelhas, Depilação Profissional, Manicure e Pedicure, Maquiagem Profissional, Lash Designer, Micropigmentação, Microblading, Micropigmentação labial, Penteados, Tranças e Megahair, Designer de Sobrancelhas. [Página da área](https://institutomix.com.br/escola-da-beleza)

**Saúde** (6 fichas). Atendente de Farmácia e Drogaria, Assistente de Laboratório e Análises Clínicas, Auxiliar de Veterinário, Banho e Tosa, Cuidador de Idosos, Massagem Profissional. [Página da área](https://institutomix.com.br/escola-da-saude)

**Administração** (7 fichas). Técnicas Administrativas, Administração Executiva, Secretariado Jurídico, Gestão de Vendas e Liderança, Porteiro Profissional, Negócio na Prática, Gestão de pessoas e relações interpessoais. [Página da área](https://institutomix.com.br/escola-da-administracao)

**Construção Civil** (12 fichas). Mestre de Obras, Instalação e Manutenção de Ar Condicionado, Eletricista e Instalador Predial, Pintor, Montador de Móveis, Encanador, NR-06, NR-10, NR-35, Instalação de Pisos e Revestimentos, NR-20, Eletricista industrial. [Página da área](https://institutomix.com.br/escola-da-construcao-civil)

**Gastronomia** (15 fichas). Confeitaria, Culinária, Panificação, Salgadeiro, Chef Profissional, Chef Internacional, Barman e Bartender, Chef Vegano, Cozinha Funcional, Panificação e Confeitaria Vegana, Cake Design, Chocolataria, Comida de Boteco, Gestão de Food Trucks, Pizzaiolo. [Página da área](https://institutomix.com.br/escola-da-gastronomia)

**Moda** (2 fichas). Corte e Costura, Modelagem. [Página da área](https://institutomix.com.br/escola-da-moda)

**Hotelaria e Turismo** (6 fichas). Agente de viagens, Camareira, Cerimonialista, Decoração de Eventos, Garçom e Maître, Recepcionista de Hotel. [Página da área](https://institutomix.com.br/escola-da-hotelaria-e-turismo)

**Tecnologia** (13 fichas). Informática, Montagem e Manutenção de Celular, Design Gráfico, Gestão de Mídias Digitais, Fotografia, Desenvolvedor Websites e Designer Gráfico, AutoCad®, CFTV, Excel® Avançado, Montagem e Manutenção de Computadores, Redes e Notebooks, Youtuber Básico, Youtuber Avançado, Instalador de Fibra Óptica. [Página da área](https://institutomix.com.br/escola-de-tecnologia)

**Indústria e Mecânica** (3 fichas). Mecânica de Motos, Mecânica Automotiva, Elétrica Automotiva. [Página da área](https://institutomix.com.br/escola-de-industria-e-mecanica)

**Idiomas** (3 fichas). Inglês (Básico ao Avançado), Português para Estrangeiros, Libras. [Página da área](https://institutomix.com.br/escola-de-idiomas)

### Portfólio divulgado pela franqueadora

Use os nomes também como termos de busca. Preserve as diferenças de programa e versão quando houver títulos parecidos. A fonte agrupa os exemplos abaixo por área. [Portfólio da franqueadora](https://franquiainstitutomix.com.br/)

**Beleza** (15 títulos). CABELEIREIRO PROFISSIONAL IM ACADEMY, ALONGAMENTO DE UNHAS, MANICURE E PEDICURE PROFISSIONAL, DEPILAÇÃO PROFISSIONAL, MAQUIAGEM PROFISSIONAL, MICROPIGMENTAÇÃO, BARBEARIA PROFISSIONAL AVANÇADA, BARBEIRO PROFISSIONAL, MICROBLADING, MICROPIGMENTAÇÃO LABIAL, DESIGN DE SOBRANCELHAS, LASH DESIGNER, EXTENSÃO DE CÍLIOS, PENTEADOS, TRANÇAS E MEGA HAIR, TATUADOR.

**Gastronomia** (16 títulos). CULINÁRIA, CONFEITARIA, SALGADEIRO, CHEF PROFISSIONAL, CHEF INTERNACIONAL, CHEF VEGANO, COZINHA FUNCIONAL, CAKE DESIGN, CHOCOLATARIA, PANIFICAÇÃO E CONFEITARIA VEGANA, COMIDA DE BOTECO, GESTÃO DE FOOD TRUCKS, BARMAN E BARTENDER, PIZZAIOLO, PANIFICAÇÃO, CONFEITARIA JUVENIL.

**Saúde** (7 títulos). UNIVERSIDADE DA VIDA, AUXILIAR DE LABORATÓRIO E ANÁLISES CLÍNICAS, AUXILIAR DE VETERINÁRIO E BANHO E TOSA, AUXILIAR DE VETERINÁRIO, CUIDADOR DE IDOSOS, MASSAGEM PROFISSIONAL AVANÇADA, BANHO E TOSA.

**Tecnologia** (12 títulos). INFORMÁTICA, MONTAGEM E MANUTENÇÃO DE COMPUTADORES, REDES E NOTEBOOKS, DESENVOLVEDOR DE WEBSITES E DESIGNER GRÁFICO, AUTOCAD, EXCEL AVANÇADO, DESIGN GRÁFICO, CFTV, YOUTUBER BÁSICO, YOUTUBER AVANÇADO, GESTÃO DE MÍDIAS DIGITAIS, FOTOGRAFIA, MONTAGEM E MANUTENÇÃO DE CELULAR.

**Administração** (9 títulos). SECRETARIADO JURÍDICO, GESTÃO DE PESSOAS E LIDERANÇA, ADMINISTRAÇÃO EXECUTIVA, PORTEIRO PROFISSIONAL, TÉCNICAS ADMINISTRATIVAS, GESTÃO DE VENDAS, LÍDER DO FUTURO, GESTÃO DE PESSOAS E RELAÇÕES INTERPESSOAIS, TECNOLOGIA EM VENDAS.

**Construção Civil** (9 títulos). MESTRE DE OBRAS, NR 35, NR 10, NR 6, RECICLAGEM NR10, RECICLAGEM NR35, ELETRICISTA INDUSTRIAL, INSTALAÇÃO E MANUTENÇÃO DE AR-CONDICIONADO, ELETRICISTA - INSTALADOR PREDIAL.

**Hotelaria e Turismo** (6 títulos). GARÇOM E MAÎTRE, DECORAÇÃO DE EVENTOS, AGENTE DE VIAGENS, RECEPCIONISTA DE HOTEL, CAMAREIRA, CERIMONIALISTA.

**Indústria e Mecânica** (4 títulos). MECÂNICA AUTOMOTIVA, MECÂNICA DE MOTOS, ELÉTRICA AUTOMOTIVA, SOLDADOR.

**Casa e Conforto** (2 títulos). PERSONAL ORGANIZER, EMPREGADA DOMÉSTICA.

**Idiomas** (6 títulos). CHECK-IN, TAKEOFF, INFLIGHT, SKY, LIBRAS, PORTUGUÊS PARA ESTRANGEIROS.

**Música e Arte** (2 títulos). VIOLÃO, DESENHO ARTÍSTICO.

**Moda** (2 títulos). CORTE E COSTURA, MODELAGEM.

### Graduação, Tecmix, EJA, trânsito e serviços

Cada link aponta para a ficha ou para a página oficial em que o item foi localizado. Ofereça um benefício conforme o regulamento vigente. Gerencia AI é uma referência histórica que requer confirmação antes de ser citada como disponível.

**Graduação** (27 registros). [Engenharia Ambiental](https://centrouniversitarioim.com.br/engenharia-ambiental) · [Estética e Cosmética](https://centrouniversitarioim.com.br/estetica-e-cosmetica) · [Marketing Digital](https://centrouniversitarioim.com.br/marketing-digital) · [Design Gráfico](https://centrouniversitarioim.com.br/design-grafico) · [Gestão de Recursos Humanos](https://centrouniversitarioim.com.br/gestao-recursos-humanos) · [Gestão Comercial](https://centrouniversitarioim.com.br/gestao-comercial) · [Licenciatura em Artes](https://centrouniversitarioim.com.br/licenciatura-artes) · [Licenciatura em Educação Física](https://centrouniversitarioim.com.br/licenciatura-educacao-fisica) · [Fisioterapia](https://centrouniversitarioim.com.br/fisioterapia) · [Licenciatura em História](https://centrouniversitarioim.com.br/historia) · [Licenciatura em Geografia](https://centrouniversitarioim.com.br/geografia) · [Análise e Desenvolvimento de Sistemas](https://centrouniversitarioim.com.br/analise-e-desenvolvimento-de-sistemas) · [Engenharia Mecatrônica](https://centrouniversitarioim.com.br/engenharia-mecatronica) · [Engenharia Mecânica](https://centrouniversitarioim.com.br/engenharia-mecanica) · [Banco de Dados](https://centrouniversitarioim.com.br/banco-de-dados) · [Ciências Contábeis](https://centrouniversitarioim.com.br/ciencias-contabeis) · [Administração](https://centrouniversitarioim.com.br/administracao) · [Engenharia de Controle e Automação](https://www.centrouniversitarioim.com.br/engenharia-de-controle-e-automacao) · [Educação Física](https://centrouniversitarioim.com.br/educacao-fisica) · [Energias Renováveis](https://centrouniversitarioim.com.br/energias-renovaveis) · [Engenharia de Software](https://centrouniversitarioim.com.br/engenharia-de-software) · [Marketing](https://centrouniversitarioim.com.br/marketing) · [Nutrição](https://centrouniversitarioim.com.br/nutricao) · [Engenharia Elétrica](https://centrouniversitarioim.com.br/engenharia-eletrica) · [Gastronomia](https://institutomix.com.br/graduacao-gastronomia/) · [Pedagogia](https://institutomix.com.br/graduacao-pedagogia/) · [Sistema de Informação](https://institutomix.com.br/graduacao-sistema-informacao)

**Tecmix** (3 registros). [Auxiliar de Saúde Bucal](https://tecmixbrasil.com.br/cursos/auxiliar-de-saude-bucal) · [Enfermagem](https://tecmixbrasil.com.br/cursos/enfermagem) · [Técnico em Informática](https://tecmixbrasil.com.br/cursos/tecnico-em-informatica)

**Educação de Jovens e Adultos** (1 registros). [EJA](https://institutomix.com.br/eja)

**Trânsito – parceria com Aprovat** (8 registros). [Reciclagem para Condutores Infratores](https://institutomix.com.br/transito/reciclagem) · [Preventivo de Reciclagem](https://institutomix.com.br/transito/reciclagem) · [Atualização para Renovação CNH](https://institutomix.com.br/transito/reciclagem) · [Condutores de Transporte de Produtos Perigosos](https://institutomix.com.br/transito/especializacao) · [Condutores de Transporte Escolar](https://institutomix.com.br/transito/especializacao) · [Condutores de Transporte Coletivo de Passageiros](https://institutomix.com.br/transito/especializacao) · [Condutores de Veículos de Cargas Indivisíveis](https://institutomix.com.br/transito/especializacao) · [Condutores de Veículos de Emergência](https://institutomix.com.br/aprovat/uai)

**Produtos, serviços e programas** (19 registros). [ImLabs](https://franquiainstitutomix.com.br/imlabs/) · [Certificado digital](https://www.institutomix.com.br/certificados/) · [Ouvidoria](https://institutomix.com.br/ouvidoria-im/) · [IM Pay Estudantil](https://institutomix.com.br/impay-estudantil/) · [IM Pay](https://institutomix.com.br/impay-estudantil/) · [Missão Qualifica Brasil](https://institutomix.com.br/missao-qualifica) · [Agência IM](https://www.institutomix.com.br/agencia/pagina-inicial) · [Gestão Profissional e Pessoal (GPP)](https://institutomix.com.br/) · [Negócio na Prática](https://institutomix.com.br/campanhas/clube-do-amigo) · [Portal do Aluno e app Mundo IM](https://institutomix.com.br/campanhas/clube-do-amigo) · [Ensino híbrido](https://institutomix.com.br/) · [Materiais didáticos](https://institutomix.com.br/) · [Cursos Interativos](https://institutomix.com.br/cursos-interativos/) · [Comunidade de Negócios](https://institutomix.com.br/campanhas/clube-do-amigo) · [Gerencia AI](https://institutomix.com.br/blog/gerencia-ai-plataforma-para-alunos-gerenciarem-o-proprio-negocio-o-im-tem/) · [Assistência pós-curso](https://institutomix.com.br/campanhas/clube-do-amigo) · [Garantia de Aprendizado](https://institutomix.com.br/campanhas/clube-do-amigo) · [Franquias Instituto Mix](https://franquiainstitutomix.com.br/) · [Vestibular pelo WhatsApp](https://centrouniversitarioim.com.br/)
