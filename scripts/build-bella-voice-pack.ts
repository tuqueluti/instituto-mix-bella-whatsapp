import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import { StyleTextToSpeech2Model, AutoTokenizer, Tensor, RawAudio } from '@huggingface/transformers';
import { normalizePortugueseForTts, textToKokoroPtBrIpa } from '../src/voice/ptbr-g2p.js';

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

async function buildVoicePack() {
  const root = process.cwd();
  const voicesOutDir = path.join(root, 'public/voices');
  const audioOutDir = path.join(root, 'public/audio/bella');
  fs.mkdirSync(voicesOutDir, { recursive: true });
  fs.mkdirSync(audioOutDir, { recursive: true });

  // 1. Build signature blended style vector: 76% pf_dora + 24% af_heart (winner in Earshot A/B: z +4.12, p_real 0.92!)
  const pfDoraBuf = fs.readFileSync(path.join(root, 'node_modules/kokoro-js/voices/pf_dora.bin'));
  const afHeartBuf = fs.readFileSync(path.join(root, 'node_modules/kokoro-js/voices/af_heart.bin'));
  const pfDora = new Float32Array(pfDoraBuf.buffer, pfDoraBuf.byteOffset, pfDoraBuf.byteLength / 4);
  const afHeart = new Float32Array(afHeartBuf.buffer, afHeartBuf.byteOffset, afHeartBuf.byteLength / 4);

  const signature = new Float32Array(pfDora.length);
  for (let i = 0; i < pfDora.length; i++) {
    signature[i] = pfDora[i]! * 0.76 + afHeart[i]! * 0.24;
  }
  const sigPath = path.join(voicesOutDir, 'bella_signature.bin');
  fs.writeFileSync(sigPath, Buffer.from(signature.buffer));
  console.log(`Saved signature style vector (${(signature.byteLength / 1024).toFixed(1)} KB) -> ${sigPath}`);

  // 2. Load Kokoro-82M q8
  const modelId = 'onnx-community/Kokoro-82M-v1.0-ONNX';
  const tokenizer = await AutoTokenizer.from_pretrained(modelId);
  const model = await StyleTextToSpeech2Model.from_pretrained(modelId, { dtype: 'q8' });
  const allowedSet = new Set<string>((tokenizer.model.vocab as Array<string | null>).filter(Boolean) as string[]);

  const manifest: Record<string, { file: string; slug: string; normPreview: string }> = {};

  for (const item of CORE_STUDIO_PHRASES) {
    const key = hashNormalizedSpeechKey(item.text);
    const sentences = normalizePortugueseForTts(item.text)
      .split(/(?<=[.!?])\s+/)
      .map((s) => s.trim())
      .filter(Boolean);

    const chunks: Float32Array[] = [];
    const pauseSamples = new Float32Array(Math.floor(24000 * 0.14));

    for (let idx = 0; idx < sentences.length; idx++) {
      const ipa = [...textToKokoroPtBrIpa(sentences[idx]!)].filter((c) => allowedSet.has(c)).join('');
      const { input_ids } = tokenizer(ipa, { truncation: true });
      const seqLen = input_ids.dims.at(-1);
      const offset = 256 * Math.min(Math.max(seqLen - 2, 0), 509);
      const styleSlice = signature.slice(offset, offset + 256);

      const { waveform } = await model({
        input_ids,
        style: new Tensor('float32', styleSlice, [1, 256]),
        speed: new Tensor('float32', [1.03], [1]),
      });
      chunks.push(waveform.data as Float32Array);
      if (idx < sentences.length - 1) chunks.push(pauseSamples);
    }

    const totalLen = chunks.reduce((a, c) => a + c.length, 0);
    const merged = new Float32Array(totalLen);
    let pos = 0;
    for (const c of chunks) {
      merged.set(c, pos);
      pos += c.length;
    }

    const tmpWav = path.join(audioOutDir, `_tmp_${item.slug}.wav`);
    const outMp3Name = `${item.slug}.mp3`;
    const outMp3Path = path.join(audioOutDir, outMp3Name);

    const raw = new RawAudio(merged, 24000);
    await raw.save(tmpWav);

    // Master with FFmpeg: subtle analog warmth + broadcast loudness normalization (-16 LUFS, -1.0 dBTP)
    execFileSync('ffmpeg', [
      '-y',
      '-i',
      tmpWav,
      '-af',
      'highpass=f=80,equalizer=f=215:t=q:w=1.2:g=1.4,equalizer=f=4100:t=q:w=1.4:g=1.5,loudnorm=I=-16:TP=-1.0:LRA=7',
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

    manifest[key] = {
      file: `audio/bella/${outMp3Name}`,
      slug: item.slug,
      normPreview: normalizePortugueseForTts(item.text).slice(0, 80),
    };
    console.log(`[OK] ${item.slug} -> ${outMp3Name} (key=${key})`);
  }

  fs.writeFileSync(path.join(audioOutDir, 'manifest.json'), JSON.stringify(manifest, null, 2));
  console.log(`Manifest written with ${Object.keys(manifest).length} studio-mastered clips.`);
}

buildVoicePack().catch((err) => {
  console.error(err);
  process.exit(1);
});
