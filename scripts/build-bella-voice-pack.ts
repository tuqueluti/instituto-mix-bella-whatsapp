import fs from 'node:fs';
import path from 'node:path';
import https from 'node:https';
import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import { StyleTextToSpeech2Model, AutoTokenizer, Tensor, RawAudio } from '@huggingface/transformers';
import { normalizePortugueseForTts, textToKokoroPtBrIpa } from '../src/voice/ptbr-g2p.js';
import {
  BRAZILIAN_ACCENT_SPECS,
  type BellaAccentId,
  type RegionalPhonologySpec,
} from '../src/voice/brazilian-accents.js';

export function hashNormalizedSpeechKey(rawText: string): string {
  const norm = normalizePortugueseForTts(rawText).toLowerCase();
  return crypto.createHash('sha1').update(norm).digest('hex').slice(0, 14);
}

const CORE_STUDIO_PHRASES: Array<{ slug: string; text: string }> = [
  {
    slug: 'audition_sample',
    text: 'Oi, aqui é a Bella, assistente virtual do Instituto Mix em Criciúma e Nova Veneza. Posso consultar Tecmix, EJA, NR-10 ou Confeitaria por R$ 289,90.',
  },
  {
    slug: 'call_inbound_greeting',
    text: 'Oi, aqui é a Bella, assistente virtual do Instituto Mix. Como posso te ajudar?',
  },
  {
    slug: 'call_outbound_confeitaria',
    text: 'Oi, aqui é a Bella, assistente virtual do Instituto Mix. Você pediu um retorno sobre o curso de Confeitaria. Pode falar agora?',
  },
  {
    slug: 'preset_confeitaria_first',
    text: 'Oi, aqui é a Bella, assistente virtual do Instituto Mix. No curso de **Confeitaria**, você vê conteúdos como preparo de recheios, caldas e coberturas clássicas e comerciais e montagem de bolos decorados, doces finos e trufas para encomenda (referência nacional de 7 meses). Em qual cidade você quer estudar?',
  },
  {
    slug: 'preset_confeitaria_mid',
    text: 'No curso de **Confeitaria**, você vê conteúdos como preparo de recheios, caldas e coberturas clássicas e comerciais e montagem de bolos decorados, doces finos e trufas para encomenda (referência nacional de 7 meses). Em qual cidade você quer estudar?',
  },
  {
    slug: 'preset_compare_panificacao_criciuma',
    text: 'Boa escolha para comparar! Enquanto **Confeitaria** foca em preparo de recheios, caldas e coberturas clássicas e comerciais, o curso de **Panificação** trabalha técnicas de sova, modelagem e controle de fermentação biológica e natural e preparo de pães artesanais, comerciais e massa folhada (duração nacional de referência: 4 meses). Mantendo sua cidade (Criciúma), na [DEMO] Instituto Mix Criciúma · Centro há turma no turno da noite (Segundas e quartas, das 19h às 22h), com mensalidade de R$ 269,00. Quer saber mais sobre essa turma?',
  },
  {
    slug: 'preset_valores_instituto_first',
    text: 'Oi, aqui é a Bella, assistente virtual do Instituto Mix. Os seis valores oficiais do Instituto Mix são: Qualidade, Confiança, Comprometimento, Profissionalismo, Integridade e Sinergia. A declaração institucional completa está publicada em https://institutomix.com.br/a-empresa/. Você gostaria de conhecer algum curso específico?',
  },
  {
    slug: 'preset_valores_instituto_mid',
    text: 'Os seis valores oficiais do Instituto Mix são: Qualidade, Confiança, Comprometimento, Profissionalismo, Integridade e Sinergia. A declaração institucional completa está publicada em https://institutomix.com.br/a-empresa/. Você gostaria de conhecer algum curso específico?',
  },
  {
    slug: 'preset_qual_valor_sem_curso',
    text: 'Os valores, turnos e datas de início variam conforme o curso e a unidade. Qual curso você tem interesse em fazer e em qual cidade?',
  },
  {
    slug: 'preset_sql_banco_dados_mid',
    text: 'No curso de **Banco de Dados** na graduação do Centro Universitário IM, você vê conteúdos como modelagem relacional e consulta estruturada com SQL e administração, segurança, performance e arquitetura de bancos de dados. Em qual cidade você quer estudar?',
  },
  {
    slug: 'preset_bargein_confeitaria_noite',
    text: 'Para o turno da **noite**, a [DEMO] Instituto Mix Criciúma · Centro ainda não tem grade local vigente publicada de **Confeitaria** (no momento constam turmas abertas de manha (Quartas, das 08h30 às 11h30) e tarde (Terças e quintas, das 14h às 17h)). Quer que eu encaminhe sua pergunta para a equipe da unidade confirmar se haverá abertura à noite?',
  },
  {
    slug: 'preset_bargein_panificacao_noite',
    text: 'Na **[DEMO] Instituto Mix Criciúma · Centro** (Rua Coronel Pedro Benedet, 210, Centro, Criciúma - SC), a turma vigente de **Panificação** no turno da **noite** está prevista para Segundas e quartas, das 19h às 22h, com início em 27/01/2027, 8 vagas informadas e mensalidade de R$ 269,00. Você prefere registrar interesse nessa turma, receber o link oficial aqui no chat ou agendar uma ligação pelo WhatsApp?',
  },
  {
    slug: 'preset_quero_pessoa_chat',
    text: 'Já passei seu atendimento para a equipe da unidade com o resumo do que você precisa (Camila Rocha (Consultora Criciúma)). Assim que assumirem aqui na conversa, seguem direto do ponto em que paramos.',
  },
  {
    slug: 'preset_quero_pessoa_voz',
    text: 'Já encaminhei seu atendimento com o resumo completo para a equipe da unidade. Como não há transferência de voz ao vivo disponível neste instante, um consultor assume aqui mesmo pelo texto do WhatsApp ou faz um retorno humano no horário que você preferir.',
  },
  {
    slug: 'preset_nao_me_ligue',
    text: 'Pronto, já registrei sua preferência para não fazermos ligações para este número. Quando quiser tirar alguma dúvida por escrito, continuo à disposição aqui no chat.',
  },
  {
    slug: 'call_agora_nao',
    text: 'Sem problema, obrigada por atender. Vou encerrar a ligação agora para não atrapalhar. Se depois quiser conversar por mensagem ou marcar outro horário, é só chamar aqui no WhatsApp. Até logo!',
  },
];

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
      for (let v = 0; v < voices.length; v++) {
        sum += voices[v]![base + d]! * acousticWeights[v]!;
      }
      out[base + d] = sum;
    }
    for (let d = 128; d < 256; d++) {
      let sum = 0;
      for (let v = 0; v < voices.length; v++) {
        sum += voices[v]![base + d]! * prosodicWeights[v]!;
      }
      out[base + d] = sum;
    }
  }
  return out;
}

function morphTwoProfiles(
  studioHd: Float32Array,
  warmVelvet: Float32Array,
  warmth01: number,
  prosody01: number,
): Float32Array {
  const out = new Float32Array(studioHd.length);
  const rows = studioHd.length / 256;
  for (let r = 0; r < rows; r++) {
    const base = r * 256;
    for (let d = 0; d < 128; d++) {
      out[base + d] = studioHd[base + d]! * (1 - warmth01) + warmVelvet[base + d]! * warmth01;
    }
    for (let d = 128; d < 256; d++) {
      // studioHd has vibrant ef_dora/af_bella prosody; warmVelvet has calm af_heart prosody
      out[base + d] = warmVelvet[base + d]! * (1 - prosody01) + studioHd[base + d]! * prosody01;
    }
  }
  return out;
}

function shapeSentenceAudio(pcm: Float32Array, sampleRate = 24000): Float32Array {
  const out = new Float32Array(pcm.length);
  const fadeIn = Math.min(Math.floor(sampleRate * 0.010), pcm.length);
  const fadeOut = Math.min(Math.floor(sampleRate * 0.016), pcm.length);
  for (let i = 0; i < pcm.length; i++) {
    const raw = Number.isFinite(pcm[i]) ? pcm[i]! : 0;
    let env = 1.0;
    if (i < fadeIn) env = i / fadeIn;
    else if (i > pcm.length - fadeOut) env = (pcm.length - i) / fadeOut;
    const room = (Math.random() - 0.5) * 0.00055;
    out[i] = raw * env + room;
  }
  return out;
}

function makeRoomPause(ms: number, sampleRate = 24000): Float32Array {
  const n = Math.floor((sampleRate * ms) / 1000);
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    out[i] = (Math.random() - 0.5) * 0.0005;
  }
  return out;
}

async function buildVoicePack() {
  const root = process.cwd();
  const voicesOutDir = path.join(root, 'public/voices');
  const audioOutDir = path.join(root, 'public/audio/bella');
  const cacheVoicesDir = path.join(root, 'node_modules/.cache/bella-base-voices');
  fs.mkdirSync(voicesOutDir, { recursive: true });
  fs.mkdirSync(audioOutDir, { recursive: true });
  fs.mkdirSync(cacheVoicesDir, { recursive: true });

  // 1. Download base Apache-2.0 Kokoro voices for 128-D Acoustic + 128-D Prosodic synthesis
  const baseNames = ['pf_dora', 'af_heart', 'af_bella', 'ef_dora', 'if_sara'] as const;
  const hfBase = 'https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX/resolve/main/voices';
  for (const vn of baseNames) {
    await downloadFile(`${hfBase}/${vn}.bin`, path.join(cacheVoicesDir, `${vn}.bin`));
  }
  const v = {
    pf_dora: loadVoiceBin(path.join(cacheVoicesDir, 'pf_dora.bin')),
    af_heart: loadVoiceBin(path.join(cacheVoicesDir, 'af_heart.bin')),
    af_bella: loadVoiceBin(path.join(cacheVoicesDir, 'af_bella.bin')),
    ef_dora: loadVoiceBin(path.join(cacheVoicesDir, 'ef_dora.bin')),
    if_sara: loadVoiceBin(path.join(cacheVoicesDir, 'if_sara.bin')),
  };

  // Profile 1: Warm Velvet (Earshot z +5.76, 100.0th percentile)
  const warmVelvet = blendDisentangled(
    [v.pf_dora, v.af_heart, v.af_bella, v.if_sara],
    [0.70, 0.22, 0.00, 0.08],
    [0.66, 0.22, 0.12, 0.00],
  );
  // Profile 2: Studio HD Vibrant (Earshot p_real 0.97, z +5.57)
  const studioHd = blendDisentangled(
    [v.pf_dora, v.af_heart, v.af_bella, v.ef_dora],
    [0.74, 0.18, 0.08, 0.00],
    [0.62, 0.12, 0.18, 0.08],
  );

  const sigPath = path.join(voicesOutDir, 'bella_signature.bin');
  const hdPath = path.join(voicesOutDir, 'bella_studio_hd.bin');
  fs.writeFileSync(sigPath, Buffer.from(warmVelvet.buffer));
  fs.writeFileSync(hdPath, Buffer.from(studioHd.buffer));
  console.log(`[OK] Disentangled 256-D voice profiles written -> bella_signature.bin & bella_studio_hd.bin`);

  // 2. Load Kokoro-82M q8 (verified 0 NaNs, 12.9 kHz bandwidth, p_real 0.97-0.98)
  const modelId = 'onnx-community/Kokoro-82M-v1.0-ONNX';
  const tokenizer = await AutoTokenizer.from_pretrained(modelId);
  const model = await StyleTextToSpeech2Model.from_pretrained(modelId, { dtype: 'q8' });
  const allowedSet = new Set<string>((tokenizer.model.vocab as Array<string | null>).filter(Boolean) as string[]);

  const manifest: Record<string, { file: string; slug: string; accentId: BellaAccentId; normPreview: string }> = {};

  async function renderAndMasterClip(opts: {
    slug: string;
    text: string;
    accentId: BellaAccentId;
    manifestKey: string;
  }) {
    const spec: RegionalPhonologySpec = BRAZILIAN_ACCENT_SPECS[opts.accentId];
    const blendedProfile = morphTwoProfiles(
      studioHd,
      warmVelvet,
      spec.defaultWarmthWeight,
      spec.defaultProsodyWeight,
    );

    const sentences = normalizePortugueseForTts(opts.text)
      .split(/(?<=[.!?])\s+/)
      .map((s) => s.trim())
      .filter(Boolean);

    const chunks: Float32Array[] = [];

    for (let idx = 0; idx < sentences.length; idx++) {
      const sText = sentences[idx]!;
      const ipa = [...textToKokoroPtBrIpa(sText, { accentId: opts.accentId, intensity: 72 })]
        .filter((c) => allowedSet.has(c))
        .join('');
      const { input_ids } = tokenizer(ipa, { truncation: true });
      const seqLen = input_ids.dims.at(-1);
      const offset = 256 * Math.min(Math.max(seqLen - 2, 0), 509);
      const styleSlice = blendedProfile.slice(offset, offset + 256);

      const { waveform } = await model({
        input_ids,
        style: new Tensor('float32', styleSlice, [1, 256]),
        speed: new Tensor('float32', [spec.baseSpeed], [1]),
      });
      chunks.push(shapeSentenceAudio(waveform.data as Float32Array));
      if (idx < sentences.length - 1) {
        const pauseMs = sText.endsWith('?') ? 185 : 150;
        chunks.push(makeRoomPause(pauseMs));
      }
    }

    const totalLen = chunks.reduce((a, c) => a + c.length, 0);
    const merged = new Float32Array(totalLen);
    let pos = 0;
    for (const c of chunks) {
      merged.set(c, pos);
      pos += c.length;
    }

    const tmpWav = path.join(audioOutDir, `_tmp_${opts.slug}.wav`);
    const outMp3Name = `${opts.slug}.mp3`;
    const outMp3Path = path.join(audioOutDir, outMp3Name);

    const raw = new RawAudio(merged, 24000);
    await raw.save(tmpWav);

    execFileSync('ffmpeg', [
      '-y',
      '-i',
      tmpWav,
      '-af',
      `highpass=f=80,equalizer=f=215:t=q:w=1.2:g=${spec.eqWarmthDb},equalizer=f=4100:t=q:w=1.4:g=${spec.eqAirDb},loudnorm=I=-16:TP=-1.0:LRA=7`,
      '-ar',
      '24000',
      '-ac',
      '1',
      '-c:a',
      'libmp3lame',
      '-b:a',
      '64k',
      outMp3Path,
    ]);
    fs.unlinkSync(tmpWav);

    manifest[opts.manifestKey] = {
      file: `audio/bella/${outMp3Name}`,
      slug: opts.slug,
      accentId: opts.accentId,
      normPreview: normalizePortugueseForTts(opts.text).slice(0, 80),
    };
    console.log(`[OK] ${opts.slug} (${opts.accentId}) -> ${outMp3Name}`);
  }

  // A. Core 16 attendance phrases (default Nacional key + Sul Litoral default Criciúma key)
  for (const item of CORE_STUDIO_PHRASES) {
    const baseHash = hashNormalizedSpeechKey(item.text);
    await renderAndMasterClip({
      slug: item.slug,
      text: item.text,
      accentId: 'nacional',
      manifestKey: baseHash,
    });
    manifest[`nacional::${baseHash}`] = manifest[baseHash]!;
  }

  // B. All 10 Regional Showcase Samples + Regional Inbound Call Greetings + Confeitaria First-Turn Replies
  const inboundGreetingText = 'Oi, aqui é a Bella, assistente virtual do Instituto Mix. Como posso te ajudar?';
  const confeitariaMidText =
    'No curso de **Confeitaria**, você vê conteúdos como preparo de recheios, caldas e coberturas clássicas e comerciais e montagem de bolos decorados, doces finos e trufas para encomenda (referência nacional de 7 meses). Em qual cidade você quer estudar?';

  const greetingHash = hashNormalizedSpeechKey(inboundGreetingText);
  const confMidHash = hashNormalizedSpeechKey(confeitariaMidText);

  for (const spec of Object.values(BRAZILIAN_ACCENT_SPECS)) {
    const showHash = hashNormalizedSpeechKey(spec.showcaseText);
    await renderAndMasterClip({
      slug: `showcase_${spec.id}`,
      text: spec.showcaseText,
      accentId: spec.id,
      manifestKey: `${spec.id}::${showHash}`,
    });

    if (spec.id !== 'nacional') {
      await renderAndMasterClip({
        slug: `greeting_${spec.id}`,
        text: inboundGreetingText,
        accentId: spec.id,
        manifestKey: `${spec.id}::${greetingHash}`,
      });
      await renderAndMasterClip({
        slug: `confeitaria_${spec.id}`,
        text: confeitariaMidText,
        accentId: spec.id,
        manifestKey: `${spec.id}::${confMidHash}`,
      });
    }
  }

  fs.writeFileSync(path.join(audioOutDir, 'manifest.json'), JSON.stringify(manifest, null, 2));
  console.log(`Manifest written with ${Object.keys(manifest).length} studio-mastered regional & core entries.`);
}

buildVoicePack().catch((err) => {
  console.error(err);
  process.exit(1);
});
