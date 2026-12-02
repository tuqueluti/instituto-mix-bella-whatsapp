import fs from 'node:fs';
import path from 'node:path';
import https from 'node:https';
import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import { normalizePortugueseForTts } from '../src/voice/ptbr-g2p.js';
import {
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
    text: 'Oi! Aqui é a Bella, do Instituto Mix em Criciúma e Nova Veneza. Posso te explicar na hora os cursos profissionalizantes, Tecmix, EJA ou Confeitaria por R$ 289,90.',
    accentId: 'sul_litoral',
  },
  {
    slug: 'call_inbound_greeting',
    text: 'Oi! Aqui é a Bella, do Instituto Mix. Como posso te ajudar?',
    accentId: 'sul_litoral',
  },
  {
    slug: 'call_outbound_confeitaria',
    text: 'Oi! Aqui é a Bella, do Instituto Mix. Você pediu um retorno sobre o curso de Confeitaria. Pode falar agora?',
    accentId: 'sul_litoral',
  },
  {
    slug: 'preset_oi_tudo_bem',
    text: 'Oi, tudo ótimo por aqui! Aqui é a Bella, do Instituto Mix. Me conta, qual curso ou área você tem vontade de conhecer hoje?',
    accentId: 'sul_litoral',
  },
  {
    slug: 'preset_confeitaria_first',
    text: 'Oi! Aqui é a Bella, do Instituto Mix. No curso de **Confeitaria**, você vê conteúdos como preparo de recheios, caldas e coberturas clássicas e comerciais e montagem de bolos decorados, doces finos e trufas para encomenda (referência nacional de 7 meses). Em qual cidade você quer estudar?',
    accentId: 'sul_litoral',
  },
  {
    slug: 'preset_confeitaria_mid',
    text: 'No curso de **Confeitaria**, você vê conteúdos como preparo de recheios, caldas e coberturas clássicas e comerciais e montagem de bolos decorados, doces finos e trufas para encomenda (referência nacional de 7 meses). Em qual cidade você quer estudar?',
    accentId: 'sul_litoral',
  },
  {
    slug: 'preset_comeco_do_zero_confeitaria',
    text: 'Pode ficar super tranquila, o curso de **Confeitaria** foi pensado justamente pra quem está começando do zero! O instrutor acompanha passo a passo desde preparo de recheios, caldas e coberturas clássicas e comerciais até você pegar segurança total na prática. Em qual cidade você pretende estudar pra eu olhar as turmas pra você?',
    accentId: 'sul_litoral',
  },
  {
    slug: 'preset_aulas_praticas_confeitaria_criciuma',
    text: 'Em **Confeitaria** você aprende colocando a mão na massa na modalidade presencial com prática em cozinha-escola, com apostila didática própria e prática direta em preparo de recheios, caldas e coberturas clássicas e comerciais e montagem de bolos decorados, doces finos e trufas para encomenda. Na primeira semana a escola já orienta tudo sobre o uso dos laboratórios e materiais de aula. Qual turno encaixa melhor na sua rotina: manhã, tarde ou noite?',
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
    text: 'Oi! Aqui é a Bella, do Instituto Mix. Os seis valores oficiais do Instituto Mix são: Qualidade, Confiança, Comprometimento, Profissionalismo, Integridade e Sinergia. A declaração institucional completa está publicada em https://institutomix.com.br/a-empresa/. Você gostaria de conhecer algum curso específico?',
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
      // ignore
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

async function callSingleLockedAoedeModel(cleanSpokenText: string, apiKey: string): Promise<Buffer> {
  // Strictly lock to gemini-3.8-flash-lite-tts with patient RPM retry so 100% of clips share ONE identical voice!
  const model = 'gemini-3.8-flash-lite-tts';
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`;
  const body = JSON.stringify({
    contents: [{ parts: [{ text: cleanSpokenText }] }],
    generationConfig: {
      responseModalities: ['AUDIO'],
      speechConfig: {
        voiceConfig: {
          prebuiltVoiceConfig: { voiceName: 'Aoede' },
        },
      },
    },
  });

  let lastSafeErr = 'erro desconhecido';
  for (let attempt = 0; attempt < 8; attempt++) {
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body,
      });
      if (!res.ok) {
        const status = res.status;
        lastSafeErr = `HTTP ${status} em ${model}`;
        if (status === 429 || status >= 500) {
          const waitMs = 6500 + attempt * 5500;
          await new Promise((r) => setTimeout(r, waitMs));
          continue;
        }
        break;
      }
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const json = (await res.json()) as any;
      const b64: string | undefined = json?.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
      if (!b64) {
        lastSafeErr = `Resposta sem inlineData em ${model}`;
        await new Promise((r) => setTimeout(r, 4000));
        continue;
      }
      return Buffer.from(b64, 'base64');
    } catch (err) {
      lastSafeErr = (err instanceof Error ? err.message : String(err)).split('?key=')[0]!;
      await new Promise((r) => setTimeout(r, 4000 + attempt * 4000));
    }
  }
  throw new Error(`Falha ao sintetizar Aoede consistente: ${lastSafeErr}`);
}

async function buildVoicePack() {
  const root = process.cwd();
  const voicesOutDir = path.join(root, 'public/voices');
  const audioOutDir = path.join(root, 'public/audio/bella');
  const cacheVoicesDir = path.join(root, 'node_modules/.cache/bella-base-voices');
  fs.mkdirSync(voicesOutDir, { recursive: true });
  fs.mkdirSync(audioOutDir, { recursive: true });
  fs.mkdirSync(cacheVoicesDir, { recursive: true });

  // Clean up old multi-greeting files that caused voice variation across units
  for (const existing of fs.readdirSync(audioOutDir)) {
    if (existing.startsWith('greeting_') && existing.endsWith('.mp3')) {
      fs.unlinkSync(path.join(audioOutDir, existing));
    }
  }

  // 1. Offline Browser WASM Fallback Vectors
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
  const aoedeLocked = blendDisentangled(
    [v.pf_dora, v.af_aoede, v.af_heart],
    [0.64, 0.28, 0.08],
    [0.44, 0.44, 0.12],
  );
  // Both fallback slots share the exact same vector so offline worker never changes timbre either!
  fs.writeFileSync(path.join(voicesOutDir, 'bella_signature.bin'), Buffer.from(aoedeLocked.buffer));
  fs.writeFileSync(path.join(voicesOutDir, 'bella_studio_hd.bin'), Buffer.from(aoedeLocked.buffer));

  // 2. Render 48 kHz / 128 kbps studio pack with ONE single locked Aoede model
  const apiKey = loadGoogleApiKeySecurely();

  interface RenderJob {
    slug: string;
    rawText: string;
    accentId: BellaAccentId;
    manifestKeys: string[];
  }

  const jobs: RenderJob[] = [];
  const inboundGreetingText = 'Oi! Aqui é a Bella, do Instituto Mix. Como posso te ajudar?';
  const greetingHash = hashNormalizedSpeechKey(inboundGreetingText);
  const allAccentGreetingKeys = Object.keys(BRAZILIAN_ACCENT_SPECS).map((acc) => `${acc}::${greetingHash}`);

  for (const item of CORE_STUDIO_PHRASES) {
    const h = hashNormalizedSpeechKey(item.text);
    const acc = item.accentId ?? 'nacional';
    const extraKeys = item.slug === 'call_inbound_greeting' ? allAccentGreetingKeys : [];
    jobs.push({
      slug: item.slug,
      rawText: item.text,
      accentId: acc,
      manifestKeys: Array.from(new Set([h, `${acc}::${h}`, `nacional::${h}`, ...extraKeys])),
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

  for (const spec of Object.values(BRAZILIAN_ACCENT_SPECS)) {
    const showHash = hashNormalizedSpeechKey(spec.showcaseText);
    jobs.push({
      slug: `showcase_${spec.id}`,
      rawText: spec.showcaseText,
      accentId: spec.id,
      manifestKeys: [showHash, `${spec.id}::${showHash}`],
    });
  }

  const manifest: Record<string, { file: string; slug: string; accentId: BellaAccentId; normPreview: string }> = {};
  const freshCutoffMs = Date.parse('2026-12-02T15:20:00Z');

  console.log(`Sintetizando ${jobs.length} áudios master 48 kHz em modelo único Aoede consistente...`);

  for (let idx = 0; idx < jobs.length; idx++) {
    const job = jobs[idx]!;
    const spokenClean = normalizePortugueseForTts(job.rawText);
    const outMp3Name = `${job.slug}.mp3`;
    const outMp3Path = path.join(audioOutDir, outMp3Name);
    const tmpWav = path.join(audioOutDir, `_tmp_aoede_${job.slug}.wav`);

    const alreadyBuilt =
      fs.existsSync(outMp3Path) &&
      fs.statSync(outMp3Path).size > 8_000 &&
      fs.statSync(outMp3Path).mtimeMs >= freshCutoffMs;

    if (!alreadyBuilt) {
      const pcmBuf = await callSingleLockedAoedeModel(spokenClean, apiKey);
      writeRawPcm24kToWav(tmpWav, pcmBuf);

      // Uniform 48 kHz broadcast chain identical to live node-neural-tts.ts (zero voice or volume jump!)
      const af = [
        'silenceremove=start_periods=1:start_silence=0.04:start_threshold=-42dB',
        'areverse,silenceremove=start_periods=1:start_silence=0.05:start_threshold=-42dB,areverse',
        'atempo=1.02',
        'highpass=f=80,equalizer=f=3700:width_type=q:w=1.1:g=2.0,equalizer=f=220:width_type=q:w=1.2:g=1.0',
        'acompressor=threshold=-18dB:ratio=2.2:attack=10:release=120',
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
    console.log(`[${idx + 1}/${jobs.length}] ${alreadyBuilt ? 'CACHED' : 'OK'} ${job.slug} -> ${outMp3Name}`);
    if (!alreadyBuilt) await new Promise((r) => setTimeout(r, 3800));
  }

  fs.writeFileSync(path.join(audioOutDir, 'manifest.json'), JSON.stringify(manifest, null, 2));
  console.log(`Manifest gravado com ${Object.keys(manifest).length} chaves em modelo Aoede único 48 kHz.`);
}

buildVoicePack().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});
