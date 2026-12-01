import { createDatabase } from '../db/index.js';
import { processNextDueCallback } from '../services/permissions-and-queue.js';

async function startWorkerOnly() {
  const pollMs = Number(process.env.WORKER_POLL_MS ?? 1500);
  const workerId = `worker-${process.pid}`;
  const db = await createDatabase();
  console.log(`[Queue Worker ${workerId}] Monitorando retornos duráveis com PostgreSQL SKIP LOCKED...`);

  setInterval(async () => {
    const res = await processNextDueCallback(db, { workerId });
    if (res.processed) {
      console.log(`[Queue Worker ${workerId}] Processado ${res.callbackId}: ${res.outcome} (${res.reason ?? ''})`);
    }
  }, pollMs);
}

startWorkerOnly().catch((err) => {
  console.error(err);
  process.exit(1);
});
