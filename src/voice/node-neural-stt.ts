import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import readline from 'node:readline';
import { execFileSync, spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';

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
        { encoding: 'utf8', timeout: 3500 },
      ).trim();
      cachedGoogleKey = out || null;
      return cachedGoogleKey;
    } catch {
      cachedGoogleKey = null;
    }
  }
  return null;
}

const FASTER_WHISPER_DAEMON_SCRIPT = `
import sys, json

model = None
model_name = "unavailable"
for candidate in ("small", "base"):
    try:
        from faster_whisper import WhisperModel
        try:
            model = WhisperModel(candidate, device="cpu", compute_type="int8", local_files_only=True)
        except Exception:
            model = WhisperModel(candidate, device="cpu", compute_type="int8")
        model_name = f"faster-whisper-{candidate}-int8"
        break
    except Exception:
        continue

print(json.dumps({"ready": model is not None, "engine": model_name}), flush=True)

if model is None:
    sys.exit(0)

HALLUCINATIONS = (
    "obrigado por assistir",
    "obrigada por assistir",
    "legendas pela comunidade",
    "amara.org",
    "inscreva-se",
)

for raw_line in sys.stdin:
    audio_path = raw_line.strip()
    if not audio_path:
        continue
    try:
        segments, _ = model.transcribe(
            audio_path,
            language="pt",
            beam_size=2,
            vad_filter=True,
            condition_on_previous_text=False,
        )
        kept = []
        for seg in segments:
            if getattr(seg, "no_speech_prob", 0.0) > 0.72:
                continue
            txt = seg.text.strip()
            if txt:
                kept.append(txt)
        joined = " ".join(kept).strip()
        low = joined.lower()
        if any(h in low for h in HALLUCINATIONS):
            joined = ""
        print(json.dumps({"ok": True, "text": joined, "engine": model_name}), flush=True)
    except Exception as exc:
        print(json.dumps({"ok": False, "text": "", "error": str(exc)}), flush=True)
`;

interface PendingWhisperJob {
  resolve: (res: { text: string; engine: string } | null) => void;
  timer: NodeJS.Timeout;
}

let whisperProc: ChildProcessWithoutNullStreams | null = null;
let whisperReadyPromise: Promise<boolean> | null = null;
let whisperEngineName = 'faster-whisper-small-int8';
const pendingQueue: PendingWhisperJob[] = [];

function ensurePersistentFasterWhisper(): Promise<boolean> {
  if (whisperReadyPromise) return whisperReadyPromise;

  whisperReadyPromise = new Promise<boolean>((resolveReady) => {
    let resolvedInit = false;
    try {
      const proc = spawn('python', ['-u', '-c', FASTER_WHISPER_DAEMON_SCRIPT], {
        stdio: ['pipe', 'pipe', 'pipe'],
      });
      proc.stderr.resume();
      whisperProc = proc;

      const rl = readline.createInterface({ input: proc.stdout });
      const bootTimer = setTimeout(() => {
        if (!resolvedInit) {
          resolvedInit = true;
          resolveReady(false);
        }
      }, 12000);

      rl.on('line', (line) => {
        const trimmed = line.trim();
        if (!trimmed.startsWith('{')) return;
        try {
          const msg = JSON.parse(trimmed) as {
            ready?: boolean;
            ok?: boolean;
            text?: string;
            engine?: string;
          };
          if ('ready' in msg && !resolvedInit) {
            clearTimeout(bootTimer);
            resolvedInit = true;
            if (msg.engine) whisperEngineName = msg.engine;
            if (!msg.ready) {
              whisperProc = null;
              whisperReadyPromise = null;
            }
            resolveReady(Boolean(msg.ready));
            return;
          }
          const job = pendingQueue.shift();
          if (job) {
            clearTimeout(job.timer);
            job.resolve({
              text: (msg.text ?? '').trim(),
              engine: msg.engine ?? whisperEngineName,
            });
          }
        } catch {
          // ignore malformed stdout line
        }
      });

      const handleExit = () => {
        whisperProc = null;
        whisperReadyPromise = null;
        if (!resolvedInit) {
          clearTimeout(bootTimer);
          resolvedInit = true;
          resolveReady(false);
        }
        while (pendingQueue.length > 0) {
          const job = pendingQueue.shift()!;
          clearTimeout(job.timer);
          job.resolve(null);
        }
      };

      proc.once('error', handleExit);
      proc.once('exit', handleExit);
    } catch {
      whisperProc = null;
      whisperReadyPromise = null;
      resolveReady(false);
    }
  });

  return whisperReadyPromise;
}

process.once('exit', () => {
  try {
    whisperProc?.kill();
  } catch {
    // ignore
  }
});

async function transcribeViaPersistentFasterWhisper(
  tmpFile: string,
): Promise<{ text: string; engine: string } | null> {
  const ready = await ensurePersistentFasterWhisper();
  if (!ready || !whisperProc || whisperProc.killed) return null;

  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      const idx = pendingQueue.findIndex((j) => j.timer === timer);
      if (idx >= 0) pendingQueue.splice(idx, 1);
      resolve(null);
    }, 7500);

    pendingQueue.push({ resolve, timer });
    try {
      whisperProc!.stdin.write(`${tmpFile}\n`);
    } catch {
      clearTimeout(timer);
      pendingQueue.pop();
      resolve(null);
    }
  });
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
  const ext = rawMime.includes('wav')
    ? 'wav'
    : rawMime.includes('mp4')
      ? 'mp4'
      : rawMime.includes('ogg')
        ? 'ogg'
        : 'webm';
  const tmpFile = path.join(os.tmpdir(), `bella_stt_${crypto.randomUUID().slice(0, 8)}.${ext}`);

  // 1. Primary Open-Source Engine: Persistent Faster-Whisper (Systran/faster-whisper-small MIT, ~320ms warm, zero API quota!)
  try {
    fs.writeFileSync(tmpFile, Buffer.from(cleanB64, 'base64'));
    const localWhisper = await transcribeViaPersistentFasterWhisper(tmpFile);
    try {
      if (fs.existsSync(tmpFile)) fs.unlinkSync(tmpFile);
    } catch {
      // ignore
    }
    if (localWhisper !== null) {
      return {
        transcript: localWhisper.text,
        engine: localWhisper.engine,
        durationMs: Date.now() - t0,
      };
    }
  } catch {
    try {
      if (fs.existsSync(tmpFile)) fs.unlinkSync(tmpFile);
    } catch {
      // ignore
    }
  }

  // 2. Optional Cloud Fallback (gemini-3.5-transcribe) if Python/Faster-Whisper is unavailable
  const apiKey = getGoogleApiKey();
  if (apiKey) {
    const prompt =
      'Analise o áudio em português do Brasil e responda APENAS em JSON válido no formato {"hasSpeech": true, "text": "..."}. Se houver apenas ruído de fundo, chiado, clique, respiração ou som sem fala humana clara, retorne {"hasSpeech": false, "text": ""}. Nunca invente nomes nem frases.';

    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 4500);
    try {
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-transcribe:generateContent?key=${apiKey}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: ctrl.signal,
          body: JSON.stringify({
            contents: [
              {
                parts: [{ inlineData: { mimeType: rawMime, data: cleanB64 } }, { text: prompt }],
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
          return {
            transcript: parsed.hasSpeech && parsed.text ? parsed.text.trim() : '',
            engine: 'gemini-3.5-transcribe',
            durationMs: Date.now() - t0,
          };
        } catch {
          return { transcript: rawOut, engine: 'gemini-3.5-transcribe', durationMs: Date.now() - t0 };
        }
      }
    } catch {
      clearTimeout(timer);
    }
  }

  return { transcript: '', engine: 'unavailable', durationMs: Date.now() - t0 };
}
