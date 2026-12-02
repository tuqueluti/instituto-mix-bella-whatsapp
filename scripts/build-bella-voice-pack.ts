import fs from 'node:fs';
import path from 'node:path';
import https from 'node:https';
import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import { normalizePortugueseForTts } from '../src/voice/ptbr-g2p.js';
import {
  BELLA_INTONATION_SPECS,
  BRAZILIAN_ACCENT_SPECS,
  TEASER_REFERENCE_SPOTS,
  type BellaAccentId,
} from '../src/voice/brazilian-accents.js';

export function hashNormalizedSpeechKey(rawText: string): string {
  const norm = normalizePortugueseForTts(rawText).toLowerCase();
  return crypto.createHash('sha1').update(norm).digest('hex').slice(0, 14);
}

const CORE_STUDIO_PHRASES: Array<{ slug: string; text: string; accentId?: BellaAccentId }> = [
  {
    slug: 'audition_sample',
    text: 'Oi, aqui é a Bella, assistente virtual do Instituto Mix em Criciúma e Nova Veneza. Posso consultar Tecmix, EJA, NR-10 ou Confeitaria por R$ 289,90.',
    accentId: 'sul_litoral',
  },
  {
    slug: 'call_inbound_greeting',
    text: 'Oi, aqui é a Bella, assistente virtual do Instituto Mix. Como posso te ajudar?',
    accentId: 'nacional',
  },
  {
    slug: 'call_outbound_confeitaria',
    text: 'Oi, aqui é a Bella, assistente virtual do Instituto Mix. Você pediu um retorno sobre o curso de Confeitaria. Pode falar agora?',
    accentId: 'sul_litoral',
  },
  {
    slug: 'preset_confeitaria_first',
    text: 'Oi, aqui é a Bella, assistente virtual do Instituto Mix. No curso de **Confeitaria**, você vê conteúdos como preparo de recheios, caldas e coberturas clássicas e comerciais e montagem de bolos decorados, doces finos e trufas para encomenda (referência nacional de 7 meses). Em qual cidade você quer estudar?',
    accentId: 'sul_litoral',
  },
  {
    slug: 'preset_confeitaria_mid',
    text: 'No curso de **Confeitaria**, você vê conteúdos como preparo de recheios, caldas e coberturas clássicas e comerciais e montagem de bolos decorados, doces finos e trufas para encomenda (referência nacional de 7 meses). Em qual cidade você quer estudar?',
    accentId: 'sul_litoral',
  },
  {
    slug: 'preset_compare_panificacao_criciuma',
    text: 'Boa escolha para comparar! Enquanto **Confeitaria** foca em preparo de recheios, caldas e coberturas clássicas e comerciais, o curso de **Panificação** trabalha técnicas de sova, modelagem e controle de fermentação biológica e natural e preparo de pães artesanais, comerciais e massa folhada (duração nacional de referência: 4 meses). Mantendo sua cidade (Criciúma), na [DEMO] Instituto Mix Criciúma · Centro há turma no turno da noite (Segundas e quartas, das 19h às 22h), com mensalidade de R$ 269,00. Quer saber mais sobre essa turma?',
    accentId: 'sul_litoral',
  },
  {
    slug: 'preset_callback_awaiting_1615',
    text: 'Deixei seu retorno reservado para 16:15, aguardando apenas o seu aceite no pedido oficial de permissão de chamada que acabei de enviar aqui no WhatsApp. Assim que você autorizar, a ligação fica confirmada para esse horário.',
    accentId: 'sul_litoral',
  },
  {
    slug: 'preset_callback_confirmed_1615',
    text: 'Seu retorno de voz pelo WhatsApp está confirmado para 16:15, usando a autorização ativa deste número.',
    accentId: 'sul_litoral',
  },
  {
    slug: 'preset_callback_ask_city',
    text: 'Combinado, posso programar a ligação pelo WhatsApp. Antes de confirmar o horário e o fuso, em qual cidade você pretende estudar?',
    accentId: 'nacional',
  },
  {
    slug: 'preset_valores_instituto_first',
    text: 'Oi, aqui é a Bella, assistente virtual do Instituto Mix. Os seis valores oficiais do Instituto Mix são: Qualidade, Confiança, Comprometimento, Profissionalismo, Integridade e Sinergia. A declaração institucional completa está publicada em https://institutomix.com.br/a-empresa/. Você gostaria de conhecer algum curso específico?',
    accentId: 'nacional',
  },
  {
    slug: 'preset_valores_instituto_mid',
    text: 'Os seis valores oficiais do Instituto Mix são: Qualidade, Confiança, Comprometimento, Profissionalismo, Integridade e Sinergia. A declaração institucional completa está publicada em https://institutomix.com.br/a-empresa/. Você gostaria de conhecer algum curso específico?',
    accentId: 'nacional',
  },
  {
    slug: 'preset_qual_valor_sem_curso',
    text: 'Os valores, turnos e datas de início variam conforme o curso e a unidade. Qual curso você tem interesse em fazer e em qual cidade?',
    accentId: 'nacional',
  },
  {
    slug: 'preset_qual_valor_confeitaria_sem_cidade',
    text: 'Para confirmar o valor e as turmas abertas de **Confeitaria**, preciso olhar a oferta vigente da escola. Em qual cidade você pretende estudar?',
    accentId: 'nacional',
  },
  {
    slug: 'preset_sql_banco_dados_mid',
    text: 'No curso de **Banco de Dados** na graduação do Centro Universitário IM, você vê conteúdos como modelagem relacional e consulta estruturada com SQL e administração, segurança, performance e arquitetura de bancos de dados. Em qual cidade você quer estudar?',
    accentId: 'nacional',
  },
  {
    slug: 'preset_link_confeitaria',
    text: 'Posso sim. Acabei de mandar o link oficial do curso de Confeitaria aqui na conversa (https://www.institutomix.com.br/curso/confeitaria/). Ficou mais alguma dúvida que eu possa esclarecer?',
    accentId: 'sul_litoral',
  },
  {
    slug: 'preset_link_panificacao',
    text: 'Posso sim. Acabei de mandar o link oficial do curso de Panificação aqui na conversa (https://www.institutomix.com.br/curso/panificacao/). Ficou mais alguma dúvida que eu possa esclarecer?',
    accentId: 'sul_litoral',
  },
  {
    slug: 'preset_bargein_confeitaria_noite',
    text: 'Para o turno da **noite**, a [DEMO] Instituto Mix Criciúma · Centro ainda não tem grade local vigente publicada de **Confeitaria** (no momento constam turmas abertas de manha (Quartas, das 08h30 às 11h30) e tarde (Terças e quintas, das 14h às 17h)). Quer que eu encaminhe sua pergunta para a equipe da unidade confirmar se haverá abertura à noite?',
    accentId: 'sul_litoral',
  },
  {
    slug: 'preset_bargein_panificacao_noite',
    text: 'Na **[DEMO] Instituto Mix Criciúma · Centro** (Rua Coronel Pedro Benedet, 210, Centro, Criciúma - SC), a turma vigente de **Panificação** no turno da **noite** está prevista para Segundas e quartas, das 19h às 22h, com início em 27/01/2027, 8 vagas informadas e mensalidade de R$ 269,00. Você prefere registrar interesse nessa turma, receber o link oficial aqui no chat ou agendar uma ligação pelo WhatsApp?',
    accentId: 'sul_litoral',
  },
  {
    slug: 'preset_quero_pessoa_chat',
    text: 'Já passei seu atendimento para a equipe da unidade com o resumo do que você precisa (Camila Rocha (Consultora Criciúma)). Assim que assumirem aqui na conversa, seguem direto do ponto em que paramos.',
    accentId: 'sul_litoral',
  },
  {
    slug: 'preset_quero_pessoa_voz',
    text: 'Já encaminhei seu atendimento com o resumo completo para a equipe da unidade. Como não há transferência de voz ao vivo disponível neste instante, um consultor assume aqui mesmo pelo texto do WhatsApp ou faz um retorno humano no horário que você preferir.',
    accentId: 'sul_litoral',
  },
  {
    slug: 'preset_nao_me_ligue',
    text: 'Pronto, já registrei sua preferência para não fazermos ligações para este número. Quando quiser tirar alguma dúvida por escrito, continuo à disposição aqui no chat.',
    accentId: 'sul_litoral',
  },
  {
    slug: 'call_agora_nao',
    text: 'Sem problema, obrigada por atender. Vou encerrar a ligação agora para não atrapalhar. Se depois quiser conversar por mensagem ou marcar outro horário, é só chamar aqui no WhatsApp. Até logo!',
    accentId: 'sul_litoral',
  },
];

function loadGoogleApiKeySecurely(): string {
  if (process.env.GEMINI_API_KEY?.trim()) {
    return process.env.GEMINI_API_KEY.trim();
  }
  const vaultScript = 'C:/Users/lutip/.gemini/config/skills/foca-tagarela/scripts';
  if (fs.existsSync(vaultScript)) {
    try {
      const out = execFileSync(
        'python',
        [
          '-c',
          `import sys; sys.path.insert(0, r"${vaultScript}"); from configurar_chave_api import load_api_key; print(load_api_key("google") or "")`,
        ],
        { encoding: 'utf8' },
      ).trim();
      if (out) return out;
    } catch {
      // ignore if unavailable
    }
  }
  throw new Error('Chave GEMINI_API_KEY ausente no ambiente ou cofre DPAPI local.');
}

function downloadFile(url: string, dest: string): Promise<void> {
  if (fs.existsSync(dest) && fs.statSync(dest).size > 100_000) return Promise.resolve();
  return new Promise((resolve, reject) => {
    https
      .get(url, (res) => {
        if ((res.statusCode === 301 || res.statusCode === 302) && res.headers.location) {
          downloadFile(res.headers.location, dest).then(resolve, reject);
          return;
        }
        if (res.statusCode !== 200) {
          reject(new Error(`HTTP ${res.statusCode} ao baixar ${url}`));
          return;
        }
        const out = fs.createWriteStream(dest);
        res.pipe(out);
        out.on('finish', () => out.close(() => resolve()));
      })
      .on('error', reject);
  });
}

function loadVoiceBin(filePath: string): Float32Array {
  const buf = fs.readFileSync(filePath);
  return new Float32Array(buf.buffer, buf.byteOffset, buf.byteLength / 4);
}

function blendDisentangled(
  voices: Float32Array[],
  acousticWeights: number[],
  prosodicWeights: number[],
): Float32Array {
  const len = voices[0]!.length;
  const out = new Float32Array(len);
  const rows = len / 256;
  for (let r = 0; r < rows; r++) {
    const base = r * 256;
    for (let d = 0; d < 128; d++) {
      let sum = 0;
      for (let v = 0; v < voices.length; v++) sum += voices[v]![base + d]! * acousticWeights[v]!;
      out[base + d] = sum;
    }
    for (let d = 128; d < 256; d++) {
      let sum = 0;
      for (let v = 0; v < voices.length; v++) sum += voices[v]![base + d]! * prosodicWeights[v]!;
      out[base + d] = sum;
    }
  }
  return out;
}

function writeRawPcm24kToWav(filePath: string, rawBytes: Buffer): void {
  const pcm = rawBytes.subarray(0, 4).toString('ascii') === 'RIFF' ? rawBytes.subarray(44) : rawBytes;
  const header = Buffer.alloc(44);
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + pcm.length, 4);
  header.write('WAVE', 8);
  header.write('fmt ', 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(24000, 24);
  header.writeUInt32LE(48000, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write('data', 36);
  header.writeUInt32LE(pcm.length, 40);
  fs.writeFileSync(filePath, Buffer.concat([header, pcm]));
}

async function callAoedeGeminiTts(
  fullStylePrompt: string,
  cleanSpokenText: string,
  apiKey: string,
): Promise<Buffer> {
  // 1. Multi-model Aoede cascade: 2.5-flash-preview-tts -> 3.8-flash-tts -> 3.1-flash-tts-preview -> 3.8-flash-lite-tts
  const candidates: Array<{ model: string; textPayload: string }> = [
    { model: 'gemini-2.5-flash-preview-tts', textPayload: fullStylePrompt },
    { model: 'gemini-3.8-flash-tts', textPayload: cleanSpokenText },
    { model: 'gemini-3.1-flash-tts-preview', textPayload: cleanSpokenText },
    { model: 'gemini-3.8-flash-lite-tts', textPayload: cleanSpokenText },
  ];

  let lastSafeErr = 'erro desconhecido';
  for (const cand of candidates) {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${cand.model}:generateContent?key=${apiKey}`;
    const body = JSON.stringify({
      contents: [{ parts: [{ text: cand.textPayload }] }],
      generationConfig: {
        responseModalities: ['AUDIO'],
        speechConfig: {
          voiceConfig: {
            prebuiltVoiceConfig: { voiceName: 'Aoede' },
          },
        },
      },
    });

    const maxAttempts = cand.model === 'gemini-3.8-flash-lite-tts' ? 4 : 1;
    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      try {
        const res = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body,
        });
        if (!res.ok) {
          const status = res.status;
          lastSafeErr = `HTTP ${status} em ${cand.model}`;
          if (status === 429 && maxAttempts === 1) {
            break; // Immediately cascade to next Aoede model!
          }
          if (status === 429 || status >= 500) {
            await new Promise((r) => setTimeout(r, 3000 + attempt * 3000));
            continue;
          }
          break;
        }
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const json = (await res.json()) as any;
        const b64: string | undefined = json?.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
        if (!b64) {
          lastSafeErr = `Resposta sem inlineData em ${cand.model}`;
          continue;
        }
        return Buffer.from(b64, 'base64');
      } catch (err) {
        lastSafeErr = (err instanceof Error ? err.message : String(err)).split('?key=')[0]!;
        if (attempt < maxAttempts - 1) {
          await new Promise((r) => setTimeout(r, 3000 + attempt * 3000));
        }
      }
    }
  }
  throw new Error(`Falha ao sintetizar Aoede: ${lastSafeErr}`);
}

async function buildVoicePack() {
  const root = process.cwd();
  const voicesOutDir = path.join(root, 'public/voices');
  const audioOutDir = path.join(root, 'public/audio/bella');
  const cacheVoicesDir = path.join(root, 'node_modules/.cache/bella-base-voices');
  fs.mkdirSync(voicesOutDir, { recursive: true });
  fs.mkdirSync(audioOutDir, { recursive: true });
  fs.mkdirSync(cacheVoicesDir, { recursive: true });

  // 1. Update Browser WASM Fallback Vectors incorporating af_aoede + pf_dora!
  const baseNames = ['pf_dora', 'af_aoede', 'af_heart', 'af_bella'] as const;
  const hfBase = 'https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX/resolve/main/voices';
  for (const vn of baseNames) {
    await downloadFile(`${hfBase}/${vn}.bin`, path.join(cacheVoicesDir, `${vn}.bin`));
  }
  const v = {
    pf_dora: loadVoiceBin(path.join(cacheVoicesDir, 'pf_dora.bin')),
    af_aoede: loadVoiceBin(path.join(cacheVoicesDir, 'af_aoede.bin')),
    af_heart: loadVoiceBin(path.join(cacheVoicesDir, 'af_heart.bin')),
    af_bella: loadVoiceBin(path.join(cacheVoicesDir, 'af_bella.bin')),
  };
  const aoedeWarm = blendDisentangled(
    [v.pf_dora, v.af_aoede, v.af_heart],
    [0.62, 0.28, 0.10],
    [0.45, 0.42, 0.13],
  );
  const aoedeBright = blendDisentangled(
    [v.pf_dora, v.af_aoede, v.af_bella],
    [0.65, 0.27, 0.08],
    [0.42, 0.46, 0.12],
  );
  fs.writeFileSync(path.join(voicesOutDir, 'bella_signature.bin'), Buffer.from(aoedeWarm.buffer));
  fs.writeFileSync(path.join(voicesOutDir, 'bella_studio_hd.bin'), Buffer.from(aoedeBright.buffer));
  console.log('[OK] Vetores fallback WebGPU/WASM atualizados com af_aoede + pf_dora.');

  // 2. Render full 48 kHz / 128 kbps studio pack with REAL Aoede (Passo de Torres, Posse & Ouro Branco engine!)
  const apiKey = loadGoogleApiKeySecurely();
  const teaserIntonation = BELLA_INTONATION_SPECS.teaser_inauguracao;

  interface RenderJob {
    slug: string;
    rawText: string;
    accentId: BellaAccentId;
    manifestKeys: string[];
  }

  const jobs: RenderJob[] = [];

  for (const item of CORE_STUDIO_PHRASES) {
    const h = hashNormalizedSpeechKey(item.text);
    const acc = item.accentId ?? 'nacional';
    jobs.push({
      slug: item.slug,
      rawText: item.text,
      accentId: acc,
      manifestKeys: [h, `${acc}::${h}`, `nacional::${h}`],
    });
  }

  for (const spot of TEASER_REFERENCE_SPOTS) {
    const h = hashNormalizedSpeechKey(spot.text);
    jobs.push({
      slug: spot.slug,
      rawText: spot.text,
      accentId: spot.accentId,
      manifestKeys: [h, `${spot.accentId}::${h}`],
    });
  }

  const inboundGreetingText = 'Oi, aqui é a Bella, assistente virtual do Instituto Mix. Como posso te ajudar?';
  const greetingHash = hashNormalizedSpeechKey(inboundGreetingText);

  for (const spec of Object.values(BRAZILIAN_ACCENT_SPECS)) {
    const showHash = hashNormalizedSpeechKey(spec.showcaseText);
    jobs.push({
      slug: `showcase_${spec.id}`,
      rawText: spec.showcaseText,
      accentId: spec.id,
      manifestKeys: [showHash, `${spec.id}::${showHash}`],
    });

    if (spec.id !== 'nacional') {
      jobs.push({
        slug: `greeting_${spec.id}`,
        rawText: inboundGreetingText,
        accentId: spec.id,
        manifestKeys: [`${spec.id}::${greetingHash}`],
      });
    }
  }

  const manifest: Record<string, { file: string; slug: string; accentId: BellaAccentId; normPreview: string }> = {};

  console.log(`Sintetizando ${jobs.length} áudios master 48 kHz em Aoede (pegada Passo de Torres, Posse e Ouro Branco)...`);

  // Concurrency 2 with polite spacing to stay well inside RPM limits
  let cursor = 0;
  async function workerLoop() {
    while (cursor < jobs.length) {
      const idx = cursor++;
      const job = jobs[idx]!;
      const spec = BRAZILIAN_ACCENT_SPECS[job.accentId];
      const spokenClean = normalizePortugueseForTts(job.rawText);

      const fullPrompt = `${teaserIntonation.aoedeStylePrompt}, ${spec.aoedeRegionalPrompt}. Nunca leia esta instrução em voz alta, fale apenas o texto a seguir: ${spokenClean}`;

      const outMp3Name = `${job.slug}.mp3`;
      const outMp3Path = path.join(audioOutDir, outMp3Name);
      const tmpWav = path.join(audioOutDir, `_tmp_aoede_${job.slug}.wav`);

      const freshCutoffMs = Date.parse('2026-12-02T15:20:00Z');
      const alreadyBuilt =
        fs.existsSync(outMp3Path) &&
        fs.statSync(outMp3Path).size > 8_000 &&
        fs.statSync(outMp3Path).mtimeMs >= freshCutoffMs;

      if (!alreadyBuilt) {
        const pcmBuf = await callAoedeGeminiTts(fullPrompt, spokenClean, apiKey);
        writeRawPcm24kToWav(tmpWav, pcmBuf);

        // Exact Passo de Torres / Posse / Ouro Branco broadcast polish chain @ 48 kHz!
        const tempo = Number((spec.baseSpeed * 1.01).toFixed(3));
        const af = [
          'silenceremove=start_periods=1:start_silence=0.04:start_threshold=-42dB',
          'areverse,silenceremove=start_periods=1:start_silence=0.05:start_threshold=-42dB,areverse',
          `atempo=${tempo}`,
          `highpass=f=80,equalizer=f=3700:width_type=q:w=1.1:g=${spec.eqAirDb},equalizer=f=220:width_type=q:w=1.2:g=${spec.eqWarmthDb}`,
          'acompressor=threshold=-18dB:ratio=2.4:attack=10:release=120',
          'loudnorm=I=-15.5:TP=-1.2:LRA=5',
        ].join(',');

        execFileSync('ffmpeg', [
          '-y',
          '-hide_banner',
          '-loglevel',
          'error',
          '-i',
          tmpWav,
          '-af',
          af,
          '-ar',
          '48000',
          '-ac',
          '1',
          '-c:a',
          'libmp3lame',
          '-b:a',
          '128k',
          outMp3Path,
        ]);
        fs.unlinkSync(tmpWav);
      }

      const entry = {
        file: `audio/bella/${outMp3Name}`,
        slug: job.slug,
        accentId: job.accentId,
        normPreview: spokenClean.slice(0, 80),
      };
      for (const mk of job.manifestKeys) {
        manifest[mk] = entry;
      }
      console.log(`[${idx + 1}/${jobs.length}] ${alreadyBuilt ? 'CACHED' : 'OK'} ${job.slug} (${job.accentId}) -> ${outMp3Name}`);
      if (!alreadyBuilt) await new Promise((r) => setTimeout(r, 1200));
    }
  }

  await workerLoop();

  fs.writeFileSync(path.join(audioOutDir, 'manifest.json'), JSON.stringify(manifest, null, 2));
  console.log(`Manifest gravado com ${Object.keys(manifest).length} chaves mapeadas em Aoede 48 kHz.`);
}

buildVoicePack().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});
