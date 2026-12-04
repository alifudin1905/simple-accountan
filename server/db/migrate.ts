import fs from 'node:fs';
import path from 'node:path';
import { Pool } from 'pg';
import { buildPgPoolConfig, type DbConfig } from './pool.ts';
import { seedPostgreSQL } from './seed.ts';

function validateDbIdentifier(name: string): boolean {
  return /^[a-zA-Z_][a-zA-Z0-9_]*$/.test(name);
}

export async function runMigrationsAndSeedOnPool(targetPool: Pool): Promise<{
  migratedFiles: string[];
  seeded: boolean;
}> {
  const migrationsDir = path.resolve(process.cwd(), 'server', 'db', 'migrations');
  const files = fs
    .readdirSync(migrationsDir)
    .filter((f) => f.endsWith('.sql'))
    .sort();

  const migratedFiles: string[] = [];
  const client = await targetPool.connect();
  try {
    await client.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        version VARCHAR(64) PRIMARY KEY,
        applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);

    for (const file of files) {
      const applied = await client.query(
        'SELECT 1 FROM schema_migrations WHERE version = $1',
        [file]
      );
      if ((applied.rowCount ?? 0) === 0) {
        const sql = fs.readFileSync(path.join(migrationsDir, file), 'utf-8');
        await client.query('BEGIN');
        try {
          await client.query(sql);
          await client.query(
            'INSERT INTO schema_migrations (version) VALUES ($1)',
            [file]
          );
          await client.query('COMMIT');
          migratedFiles.push(file);
        } catch (err) {
          await client.query('ROLLBACK').catch(() => undefined);
          throw err;
        }
      }
    }
  } finally {
    client.release();
  }

  const seeded = await seedPostgreSQL(targetPool);
  return { migratedFiles, seeded };
}

export async function ensureDatabaseAndMigrate(cfg: DbConfig): Promise<{
  createdDatabase: boolean;
  migratedFiles: string[];
  seeded: boolean;
}> {
  if (!validateDbIdentifier(cfg.database)) {
    throw new Error('Nama database hanya boleh berisi huruf, angka, dan garis bawah (underscore).');
  }

  let createdDatabase = false;

  // 1. Check if target database is already reachable directly (works even without privileges on 'postgres' DB)
  let needsCreateDb = false;
  const directCheckPool = new Pool({
    ...buildPgPoolConfig(cfg),
    max: 1,
    connectionTimeoutMillis: 8000,
  });
  try {
    await directCheckPool.query('SELECT 1');
  } catch (err) {
    const code = (err as { code?: string } | null)?.code;
    if (code === '3D000') {
      needsCreateDb = true;
    } else {
      throw err;
    }
  } finally {
    await directCheckPool.end().catch(() => undefined);
  }

  // 2. Connect to 'postgres' maintenance database only if target DB does not exist yet
  if (needsCreateDb) {
    const adminPool = new Pool({
      ...buildPgPoolConfig({ ...cfg, database: 'postgres' }),
      max: 1,
      connectionTimeoutMillis: 8000,
    });

    try {
      const existsRes = await adminPool.query(
        'SELECT 1 FROM pg_database WHERE datname = $1',
        [cfg.database]
      );
      if (existsRes.rowCount === 0) {
        // Safe because validateDbIdentifier guarantees strict identifier characters
        await adminPool.query(`CREATE DATABASE "${cfg.database}"`);
        createdDatabase = true;
      }
    } finally {
      await adminPool.end().catch(() => undefined);
    }
  }

  // 3. Connect to target database and run pending migrations + seed
  const targetPool = new Pool({
    ...buildPgPoolConfig(cfg),
    max: 3,
    connectionTimeoutMillis: 10000,
  });

  try {
    const { migratedFiles, seeded } = await runMigrationsAndSeedOnPool(targetPool);
    return { createdDatabase, migratedFiles, seeded };
  } finally {
    await targetPool.end().catch(() => undefined);
  }
}
