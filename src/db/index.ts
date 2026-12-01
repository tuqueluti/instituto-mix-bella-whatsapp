import fs from 'node:fs';
import path from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import pg from 'pg';

export interface DbQueryResult<T = Record<string, unknown>> {
  rows: T[];
  rowCount: number;
}

export interface SqlExecutor {
  query<T = Record<string, unknown>>(
    text: string,
    params?: unknown[],
  ): Promise<DbQueryResult<T>>;
  exec(sql: string): Promise<void>;
}

export interface AppDatabase extends SqlExecutor {
  readonly engine: 'postgresql-pool' | 'pglite-postgres';
  transaction<R>(fn: (tx: SqlExecutor) => Promise<R>): Promise<R>;
  close(): Promise<void>;
}

export interface CreateDbOptions {
  databaseUrl?: string;
  pgliteDir?: string;
  inMemory?: boolean;
  migrationsDir?: string;
}

export async function createDatabase(options: CreateDbOptions = {}): Promise<AppDatabase> {
  const databaseUrl = options.databaseUrl ?? process.env.DATABASE_URL?.trim();
  const migrationsDir =
    options.migrationsDir ?? path.resolve(process.cwd(), 'migrations');

  let db: AppDatabase;

  if (databaseUrl && !options.inMemory) {
    const pool = new pg.Pool({
      connectionString: databaseUrl,
      max: 16,
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 8_000,
    });

    db = {
      engine: 'postgresql-pool',
      async query<T = Record<string, unknown>>(
        text: string,
        params: unknown[] = [],
      ): Promise<DbQueryResult<T>> {
        const res = await pool.query(text, params);
        return { rows: res.rows as T[], rowCount: res.rowCount ?? res.rows.length };
      },
      async exec(sql: string): Promise<void> {
        await pool.query(sql);
      },
      async transaction<R>(fn: (tx: SqlExecutor) => Promise<R>): Promise<R> {
        const client = await pool.connect();
        try {
          await client.query('BEGIN');
          const tx: SqlExecutor = {
            async query<T = Record<string, unknown>>(
              text: string,
              params: unknown[] = [],
            ): Promise<DbQueryResult<T>> {
              const res = await client.query(text, params);
              return { rows: res.rows as T[], rowCount: res.rowCount ?? res.rows.length };
            },
            async exec(sql: string): Promise<void> {
              await client.query(sql);
            },
          };
          const out = await fn(tx);
          await client.query('COMMIT');
          return out;
        } catch (err) {
          await client.query('ROLLBACK');
          throw err;
        } finally {
          client.release();
        }
      },
      async close(): Promise<void> {
        await pool.end();
      },
    };
  } else {
    const dataDir = options.inMemory
      ? undefined
      : path.resolve(
          process.cwd(),
          options.pgliteDir ?? process.env.PGLITE_DATA_DIR ?? './data/pgdata',
        );
    if (dataDir) {
      fs.mkdirSync(path.dirname(dataDir), { recursive: true });
    }
    const pglite = new PGlite(dataDir);
    await pglite.waitReady;

    db = {
      engine: 'pglite-postgres',
      async query<T = Record<string, unknown>>(
        text: string,
        params: unknown[] = [],
      ): Promise<DbQueryResult<T>> {
        const res = await pglite.query<T>(text, params);
        return {
          rows: res.rows,
          rowCount: res.affectedRows ?? res.rows.length,
        };
      },
      async exec(sql: string): Promise<void> {
        await pglite.exec(sql);
      },
      async transaction<R>(fn: (tx: SqlExecutor) => Promise<R>): Promise<R> {
        return pglite.transaction(async (pgTx) => {
          const tx: SqlExecutor = {
            async query<T = Record<string, unknown>>(
              text: string,
              params: unknown[] = [],
            ): Promise<DbQueryResult<T>> {
              const res = await pgTx.query<T>(text, params);
              return {
                rows: res.rows,
                rowCount: res.affectedRows ?? res.rows.length,
              };
            },
            async exec(sql: string): Promise<void> {
              await pgTx.exec(sql);
            },
          };
          return fn(tx);
        });
      },
      async close(): Promise<void> {
        await pglite.close();
      },
    };
  }

  await runMigrations(db, migrationsDir);
  return db;
}

export async function runMigrations(db: AppDatabase, migrationsDir: string): Promise<void> {
  if (!fs.existsSync(migrationsDir)) return;
  await db.exec(`
    create table if not exists schema_migrations (
      version text primary key,
      applied_at timestamptz not null default now()
    );
  `);

  const files = fs
    .readdirSync(migrationsDir)
    .filter((f) => f.endsWith('.sql'))
    .sort();

  for (const file of files) {
    const existing = await db.query<{ version: string }>(
      'select version from schema_migrations where version = $1',
      [file],
    );
    if (existing.rows.length > 0) continue;

    const sql = fs.readFileSync(path.join(migrationsDir, file), 'utf-8');
    await db.exec(sql);
    await db.query('insert into schema_migrations (version) values ($1)', [file]);
  }
}
