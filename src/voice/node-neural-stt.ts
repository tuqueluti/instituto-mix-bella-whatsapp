import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';

let cachedKeyChecked = false;
let cachedGoogleKey: string | null = null;

function getGoogleApiKey(): string | null {
  if (process.env.GEMINI_API_KEY?.trim()) return process.env.GEMINI_API_KEY.trim();
  if (cachedKeyChecked) return cachedGoogleKey;
  cachedKeyChecked = true;
  const vaultDir = 'C:/Users/lutip/.gemini/config/skills/foca-tagarela/scripts';
  if (fs.existsSync(vaultDir)) {
    try {
      const out = execFileSync(
        'python',
        [
          '-c',
          `import sys; sys.path.insert(0, r"${vaultDir}"); from configurar_chave_api import load_api_key; print(load_api_key("google") or "")`,
        ],
        { encoding: 'utf8', timeout: 4000 },
      ).trim();
      cachedGoogleKey = out || null;
      return cachedGoogleKey;
    } catch {
      cachedGoogleKey = null;
    }
  }
  return null;
}

export async function transcribeBellaUserAudio(params: {
  audioBase64: string;
  mimeType?: string;
}): Promise<{ transcript: string; engine: string; durationMs: number }> {
  const t0 = Date.now();
  const cleanB64 = params.audioBase64.replace(/^data:[^;]+;base64,/, '').trim();
  if (!cleanB64 || cleanB64.length < 400) {
    return { transcript: '', engine: 'empty', durationMs: Date.now() - t0 };
  }

  const rawMime = (params.mimeType || 'audio/webm').split(';')[0]!.trim() || 'audio/webm';
  const apiKey = getGoogleApiKey();

  // 1. Dedicated ASR first (gemini-3.5-transcribe) with strict anti-hallucination JSON guard!
  if (apiKey) {
    const prompt =
      'Analise o áudio em português do Brasil e responda APENAS em JSON válido no formato {"hasSpeech": true, "text": "..."}. Se houver apenas ruído de fundo, chiado, clique, respiração ou som sem fala humana clara, retorne {"hasSpeech": false, "text": ""}. Nunca invente nomes nem frases.';

    for (const model of ['gemini-3.5-transcribe', 'gemini-3.5-flash-lite']) {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 5500);
      try {
        const res = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            signal: ctrl.signal,
            body: JSON.stringify({
              contents: [
                {
                  parts: [
                    { inlineData: { mimeType: rawMime, data: cleanB64 } },
                    { text: prompt },
                  ],
                },
              ],
              generationConfig: {
                temperature: 0.0,
                responseMimeType: 'application/json',
                maxOutputTokens: 150,
              },
            }),
          },
        );
        clearTimeout(timer);
        if (res.ok) {
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          const json = (await res.json()) as any;
          const rawOut = String(json?.candidates?.[0]?.content?.parts?.[0]?.text ?? '').trim();
          try {
            const parsed = JSON.parse(rawOut) as { hasSpeech?: boolean; text?: string };
            if (!parsed.hasSpeech || !parsed.text?.trim()) {
              return { transcript: '', engine: model, durationMs: Date.now() - t0 };
            }
            return { transcript: parsed.text.trim(), engine: model, durationMs: Date.now() - t0 };
          } catch {
            if (!rawOut || /vazio|hasSpeech.*false/i.test(rawOut)) {
              return { transcript: '', engine: model, durationMs: Date.now() - t0 };
            }
            return { transcript: rawOut, engine: model, durationMs: Date.now() - t0 };
          }
        }
      } catch {
        clearTimeout(timer);
      }
    }
  }

  // 2. Local offline fallback via Faster-Whisper (pt)
  const tmpFile = path.join(os.tmpdir(), `bella_stt_${crypto.randomUUID().slice(0, 8)}.webm`);
  try {
    fs.writeFileSync(tmpFile, Buffer.from(cleanB64, 'base64'));
    const pyOut = execFileSync(
      'python',
      [
        '-c',
        `import sys; from faster_whisper import WhisperModel; m = WhisperModel("base", device="cpu", compute_type="int8"); segs, _ = m.transcribe(sys.argv[1], language="pt", vad_filter=True); print(" ".join(s.text.strip() for s in segs).strip())`,
        tmpFile,
      ],
      { encoding: 'utf8', timeout: 10000 },
    ).trim();
    fs.unlinkSync(tmpFile);
    return { transcript: pyOut, engine: 'faster-whisper-local', durationMs: Date.now() - t0 };
  } catch {
    try {
      if (fs.existsSync(tmpFile)) fs.unlinkSync(tmpFile);
    } catch {
      // ignore
    }
    return { transcript: '', engine: 'unavailable', durationMs: Date.now() - t0 };
  }
}
