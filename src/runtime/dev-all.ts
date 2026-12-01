import { createServer as createViteServer } from 'vite';
import { createDatabase } from '../db/index.js';
import { importOfficialCatalogs } from '../catalog/importer.js';
import { seedDemoEnvironment } from '../catalog/seed-demo.js';
import { createApiApp } from '../server/app.js';
import { startVoiceGatewayServer } from '../voice/gateway.js';
import { processNextDueCallback } from '../services/permissions-and-queue.js';

async function main() {
  const apiPort = Number(process.env.PORT ?? 3080);
  const voicePort = Number(process.env.VOICE_GATEWAY_PORT ?? 3081);
  const uiPort = Number(process.env.UI_PORT ?? 5173);
  const workerPollMs = Number(process.env.WORKER_POLL_MS ?? 2500);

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
