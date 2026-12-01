import { createDatabase } from '../db/index.js';
import { importOfficialCatalogs } from '../catalog/importer.js';
import { seedDemoEnvironment } from '../catalog/seed-demo.js';
import { createApiApp } from './app.js';

async function startApiOnly() {
  const port = Number(process.env.PORT ?? 3080);
  const db = await createDatabase();
  await importOfficialCatalogs(db);
  await seedDemoEnvironment(db);
  const app = createApiApp(db);
  app.listen(port, '127.0.0.1', () => {
    console.log(`[API Server] Escutando em http://127.0.0.1:${port}`);
  });
}

startApiOnly().catch((err) => {
  console.error(err);
  process.exit(1);
});
