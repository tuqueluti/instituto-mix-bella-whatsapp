import fs from 'node:fs';
import { spawn, type ChildProcess } from 'node:child_process';
import { createServer as createViteServer } from 'vite';
import { createDatabase } from '../db/index.js';
import { importOfficialCatalogs } from '../catalog/importer.js';
import { seedDemoEnvironment } from '../catalog/seed-demo.js';
import { createApiApp } from '../server/app.js';
import { startVoiceGatewayServer } from '../voice/gateway.js';
import { processNextDueCallback } from '../services/permissions-and-queue.js';

const LOCAL_GGUF_PATH = 'C:/Users/lutip/Documents/Codex/models/gguf/Qwen3-4B-Q4_K_M.gguf';

async function startLocalVulkanLlmIfAvailable(port = 8080): Promise<ChildProcess | null> {
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 350);
    const existing = await fetch(`http://127.0.0.1:${port}/health`, { signal: ctrl.signal });
    clearTimeout(timer);
    if (existing.ok) {
      console.log(`[Llama.cpp Vulkan] Servidor open-source já ativo em http://127.0.0.1:${port}`);
      return null;
    }
  } catch {
    // Not running yet; spawn below if GGUF is present
  }

  if (!fs.existsSync(LOCAL_GGUF_PATH)) {
    return null;
  }

  try {
    const proc = spawn(
      'llama-server',
      [
        '-m',
        LOCAL_GGUF_PATH,
        '--host',
        '127.0.0.1',
        '--port',
        String(port),
        '-ngl',
        '99',
        '-c',
        '4096',
        '--reasoning',
        'off',
        '--reasoning-budget',
        '0',
      ],
      { stdio: ['ignore', 'ignore', 'ignore'] },
    );
    proc.once('error', () => {
      // Ignore if llama-server is not in PATH on another machine
    });
    console.log(
      `[Llama.cpp Vulkan · RX 6750 XT] Carregando Qwen3-4B-Q4_K_M (Apache-2.0) em http://127.0.0.1:${port}...`,
    );
    return proc;
  } catch {
    return null;
  }
}

async function main() {
  const apiPort = Number(process.env.PORT ?? 3080);
  const voicePort = Number(process.env.VOICE_GATEWAY_PORT ?? 3081);
  const uiPort = Number(process.env.UI_PORT ?? 5173);
  const llmPort = Number(process.env.LOCAL_LLM_PORT ?? 8080);
  const workerPollMs = Number(process.env.WORKER_POLL_MS ?? 2500);

  // 0. Start Open-Source Local Vulkan GGUF LLM (Qwen3-4B Apache-2.0 on RX 6750 XT) in parallel!
  const llamaProc = await startLocalVulkanLlmIfAvailable(llmPort);

  console.log('[Instituto Mix Central] Inicializando banco PostgreSQL...');
  const db = await createDatabase();

  console.log('[Instituto Mix Central] Importando catálogos oficiais verificados...');
  const importReport = await importOfficialCatalogs(db);
  console.log(
    `[Instituto Mix Central] Catálogo carregado: ${importReport.nationalCardsFound} fichas nacionais, ${importReport.franchisorTitlesListed} títulos franqueadora, ${importReport.graduacoesImported} graduações, ${importReport.tecmixImported} Tecmix, ${importReport.transitoImported} trânsito, ${importReport.programsAndChannelsImported} programas/canais.`,
  );

  await seedDemoEnvironment(db);

  // 1. Start persistent WebRTC / Live Voice Gateway
  const voiceGateway = await startVoiceGatewayServer(db, voicePort);
  console.log(`[Voice Gateway WebRTC/Live] Ativo em ws://127.0.0.1:${voiceGateway.port}/ws/voice`);

  // 2. Start durable Queue Worker loop
  let workerStopped = false;
  const workerTimer = setInterval(async () => {
    if (workerStopped) return;
    try {
      await processNextDueCallback(db, { workerId: 'worker-local-01' });
    } catch (err) {
      console.error('[Queue Worker] Erro no ciclo:', err);
    }
  }, workerPollMs);

  // 3. Start Backend API & Webhook Server
  const apiApp = createApiApp(db, { voiceGatewayPort: voiceGateway.port });
  const apiServer = apiApp.listen(apiPort, '127.0.0.1', () => {
    console.log(`[API & Webhooks] Ativo em http://127.0.0.1:${apiPort}`);
  });

  // 4. Start Vite React Operational Dashboard + Simulator
  const vite = await createViteServer({
    server: { host: '127.0.0.1', port: uiPort, strictPort: true },
  });
  await vite.listen();
  console.log(`[Painel Operacional & Simulador WhatsApp] Disponível em http://localhost:${uiPort}`);

  const shutdown = async () => {
    workerStopped = true;
    clearInterval(workerTimer);
    try {
      llamaProc?.kill();
    } catch {
      // ignore
    }
    await vite.close();
    await voiceGateway.close();
    apiServer.close();
    await db.close();
    process.exit(0);
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

main().catch((err) => {
  console.error('Falha fatal na inicialização:', err);
  process.exit(1);
});
