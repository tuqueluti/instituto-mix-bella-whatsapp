import { createDatabase } from '../db/index.js';
import { startVoiceGatewayServer } from './gateway.js';

async function startVoiceOnly() {
  const port = Number(process.env.VOICE_GATEWAY_PORT ?? 3081);
  const db = await createDatabase();
  const handle = await startVoiceGatewayServer(db, port);
  console.log(`[Voice Gateway] Persistente em ws://127.0.0.1:${handle.port}/ws/voice`);
}

startVoiceOnly().catch((err) => {
  console.error(err);
  process.exit(1);
});
