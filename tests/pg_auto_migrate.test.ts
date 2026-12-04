import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { Pool } from 'pg';
import { runPgWithAutoMigrate } from '../server/db/pgRunner.ts';
import { isPgSchemaMissingError } from '../server/db/pool.ts';

describe('PostgreSQL Auto-Migrate saat Tabel/Kolom Belum Ada (42P01 / 42703)', () => {
  it('1. isPgSchemaMissingError mendeteksi kode error 42P01 dan 42703', () => {
    assert.equal(isPgSchemaMissingError({ code: '42P01', message: 'relasi « sys_pengaturan » tidak ada' }), true);
    assert.equal(isPgSchemaMissingError({ code: '42703', message: 'column "date_region" does not exist' }), true);
    assert.equal(isPgSchemaMissingError({ code: 'ECONNREFUSED', message: 'connect ECONNREFUSED' }), false);
  });

  it('2. Menjalankan migrasi otomatis dan mengulang query saat 42P01 tanpa jatuh ke Mode Preview', async () => {
    const fakePool = {} as Pool;
    let migrated = false;
    let migratorCalls = 0;
    let fallbackCalled = false;
    let previewCalled = false;

    const result = await runPgWithAutoMigrate(
      async () => {
        if (!migrated) {
          throw Object.assign(new Error('relasi « sys_pengaturan » tidak ada'), { code: '42P01' });
        }
        return 'ok-from-postgres';
      },
      () => {
        previewCalled = true;
        return 'from-preview';
      },
      {
        getPool: () => fakePool,
        getActiveDbMode: () => 'postgresql',
        fallbackToPreviewMode: async () => {
          fallbackCalled = true;
        },
        migrator: async () => {
          migratorCalls += 1;
          migrated = true;
          return { migratedFiles: ['001_initial_schema.sql'], seeded: true };
        },
      }
    );

    assert.equal(result, 'ok-from-postgres');
    assert.equal(migratorCalls, 1);
    assert.equal(fallbackCalled, false);
    assert.equal(previewCalled, false);
  });

  it('3. Tetap jatuh ke Mode Preview saat koneksi PostgreSQL benar-benar putus (ECONNREFUSED)', async () => {
    const fakePool = {} as Pool;
    let migratorCalls = 0;
    let fallbackReason = '';

    const result = await runPgWithAutoMigrate(
      async () => {
        throw Object.assign(new Error('connect ECONNREFUSED 127.0.0.1:5432'), { code: 'ECONNREFUSED' });
      },
      () => 'from-preview',
      {
        getPool: () => fakePool,
        getActiveDbMode: () => 'postgresql',
        fallbackToPreviewMode: async (reason) => {
          fallbackReason = reason;
        },
        migrator: async () => {
          migratorCalls += 1;
          return { migratedFiles: [], seeded: false };
        },
      }
    );

    assert.equal(result, 'from-preview');
    assert.equal(migratorCalls, 0);
    assert.match(fallbackReason, /ECONNREFUSED/);
  });
});
