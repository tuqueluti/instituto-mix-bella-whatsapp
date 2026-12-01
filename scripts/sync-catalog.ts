import { createDatabase } from '../src/db/index.js';
import { importOfficialCatalogs } from '../src/catalog/importer.js';

async function sync() {
  const db = await createDatabase();
  const report = await importOfficialCatalogs(db);
  console.log(JSON.stringify(report, null, 2));
  await db.close();
}

sync().catch((err) => {
  console.error(err);
  process.exit(1);
});
