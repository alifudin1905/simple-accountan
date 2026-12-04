import type { Pool } from 'pg';
import { runMigrationsAndSeedOnPool } from './migrate.ts';
import {
  fallbackToPreviewMode,
  getActiveDbMode,
  getPool,
  isPgSchemaMissingError,
  isPgUnavailableError,
} from './pool.ts';

const migratedPools = new WeakSet<Pool>();
const inflightMigrations = new WeakMap<Pool, Promise<void>>();

export async function ensurePoolSchemaMigrated(
  pool: Pool,
  migrator: (p: Pool) => Promise<{ migratedFiles: string[]; seeded: boolean }> = runMigrationsAndSeedOnPool
): Promise<void> {
  if (migratedPools.has(pool)) return;

  let pending = inflightMigrations.get(pool);
  if (!pending) {
    pending = (async () => {
      const result = await migrator(pool);
      if (result.migratedFiles.length > 0 || result.seeded) {
        console.log(
          `Migrasi otomatis PostgreSQL selesai: ${result.migratedFiles.join(', ') || 'skema mutakhir'}${
            result.seeded ? ' (data awal diisi)' : ''
          }`
        );
      }
      migratedPools.add(pool);
    })().finally(() => {
      inflightMigrations.delete(pool);
    });
    inflightMigrations.set(pool, pending);
  }

  await pending;
}

export async function runPgWithAutoMigrate<T>(
  pgTask: (pool: Pool) => Promise<T>,
  previewTask: () => T | Promise<T>,
  deps?: {
    getPool?: () => Pool | null;
    getActiveDbMode?: () => 'postgresql' | 'preview';
    fallbackToPreviewMode?: (reason: string) => Promise<void>;
    migrator?: (p: Pool) => Promise<{ migratedFiles: string[]; seeded: boolean }>;
  }
): Promise<T> {
  const resolvePool = deps?.getPool || getPool;
  const resolveMode = deps?.getActiveDbMode || getActiveDbMode;
  const doFallback = deps?.fallbackToPreviewMode || fallbackToPreviewMode;
  const migrator = deps?.migrator || runMigrationsAndSeedOnPool;

  const pool = resolvePool();
  if (pool && resolveMode() === 'postgresql') {
    try {
      return await pgTask(pool);
    } catch (err) {
      if (isPgSchemaMissingError(err) && !migratedPools.has(pool)) {
        try {
          await ensurePoolSchemaMigrated(pool, migrator);
          return await pgTask(pool);
        } catch (retryErr) {
          if (isPgUnavailableError(retryErr)) {
            const msg = retryErr instanceof Error ? retryErr.message : 'PostgreSQL tidak terjangkau';
            console.warn('PostgreSQL tidak aktif, beralih ke Mode Preview Lokal:', msg);
            await doFallback(msg);
            return await previewTask();
          }
          throw retryErr;
        }
      }

      if (isPgUnavailableError(err)) {
        const msg = err instanceof Error ? err.message : 'PostgreSQL tidak terjangkau';
        console.warn('PostgreSQL tidak aktif, beralih ke Mode Preview Lokal:', msg);
        await doFallback(msg);
        return await previewTask();
      }
      throw err;
    }
  }

  return await previewTask();
}
