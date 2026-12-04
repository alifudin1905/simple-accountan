import { Router } from 'express';
import { z } from 'zod';
import { ensureDatabaseAndMigrate } from '../db/migrate.ts';
import {
  getActiveDbMode,
  getLastDbError,
  loadDbConfigFromEnvOrFile,
  switchToPgPool,
  testPgConnection,
  type DbConfig,
} from '../db/pool.ts';
import { appendAuditLog } from '../db/repository.ts';
import { requireAuth, requireSuperadmin, type AuthRequest } from '../middleware/auth.ts';

export const databaseRouter = Router();

databaseRouter.use(requireAuth, requireSuperadmin);

const dbConfigSchema = z.object({
  host: z.string().trim().min(1, 'Host PostgreSQL wajib diisi').max(255),
  port: z.coerce.number().int().min(1).max(65535).default(5432),
  database: z
    .string()
    .trim()
    .min(1, 'Nama database wajib diisi')
    .max(63)
    .regex(/^[a-zA-Z_][a-zA-Z0-9_]*$/, 'Nama database hanya boleh huruf, angka, dan underscore'),
  user: z.string().trim().min(1, 'User database wajib diisi').max(63),
  password: z.string().max(255).default(''),
  ssl: z.boolean().default(false),
});

databaseRouter.get('/', (_req, res) => {
  const cfg = loadDbConfigFromEnvOrFile();
  res.json({
    dbMode: getActiveDbMode(),
    lastError: getLastDbError(),
    config: cfg
      ? {
          host: cfg.host,
          port: cfg.port,
          database: cfg.database,
          user: cfg.user,
          hasPassword: Boolean(cfg.password),
          ssl: cfg.ssl,
        }
      : {
          host: 'localhost',
          port: 5432,
          database: 'toko_db',
          user: 'toko_user',
          hasPassword: false,
          ssl: false,
        },
  });
});

function resolveDbConfigInput(body: unknown): DbConfig {
  const parsed = dbConfigSchema.parse(body);
  const existing = loadDbConfigFromEnvOrFile();
  // Keep saved password if password input left blank when re-saving existing host/user
  const password =
    parsed.password === '' && existing && existing.host === parsed.host && existing.user === parsed.user
      ? existing.password
      : parsed.password;
  return {
    host: parsed.host,
    port: parsed.port,
    database: parsed.database,
    user: parsed.user,
    password,
    ssl: parsed.ssl,
  };
}

databaseRouter.post('/test', async (req, res) => {
  try {
    const cfg = resolveDbConfigInput(req.body);
    const result = await testPgConnection(cfg);
    if (!result.ok) {
      res.status(400).json({ ok: false, error: result.error });
      return;
    }
    res.json({
      ok: true,
      version: result.version,
      schemaReady: Boolean(result.schemaReady),
      hasData: Boolean(result.hasData),
    });
  } catch (err) {
    if (err instanceof z.ZodError) {
      res.status(400).json({ ok: false, error: err.issues[0]?.message || 'Konfigurasi tidak valid.' });
      return;
    }
    res.status(500).json({ ok: false, error: 'Gagal menguji koneksi database.' });
  }
});

databaseRouter.post('/migrate', async (req: AuthRequest, res) => {
  try {
    const cfg = resolveDbConfigInput(req.body);
    const result = await ensureDatabaseAndMigrate(cfg);
    await switchToPgPool(cfg);

    await appendAuditLog({
      userId: req.user!.id,
      username: req.user!.username,
      modul: 'DATABASE',
      aksi: 'PENGATURAN',
      recordId: cfg.database,
      dataBaru: {
        host: cfg.host,
        database: cfg.database,
        createdDatabase: result.createdDatabase,
        migratedFiles: result.migratedFiles,
        seeded: result.seeded,
      },
      perangkat: req.headers['user-agent']?.slice(0, 100) || 'Web',
      ipAddress: req.ip,
    });

    res.json({
      ok: true,
      ...result,
      dbMode: getActiveDbMode(),
    });
  } catch (err) {
    if (err instanceof z.ZodError) {
      res.status(400).json({ ok: false, error: err.issues[0]?.message || 'Konfigurasi tidak valid.' });
      return;
    }
    res.status(400).json({
      ok: false,
      error: err instanceof Error ? err.message : 'Gagal membuat database atau menjalankan migrasi.',
    });
  }
});

databaseRouter.post('/save', async (req: AuthRequest, res) => {
  try {
    const cfg = resolveDbConfigInput(req.body);
    const test = await testPgConnection(cfg);
    if (!test.ok) {
      // Allow creating database automatically if error is 'database does not exist'
      const migFallback = await ensureDatabaseAndMigrate(cfg).catch(() => null);
      if (!migFallback) {
        res.status(400).json({
          ok: false,
          error: `Koneksi PostgreSQL gagal: ${test.error}`,
        });
        return;
      }
      const retest = await testPgConnection(cfg);
      await switchToPgPool(cfg);
      await appendAuditLog({
        userId: req.user!.id,
        username: req.user!.username,
        modul: 'DATABASE',
        aksi: 'PENGATURAN',
        recordId: cfg.database,
        dataBaru: {
          host: cfg.host,
          port: cfg.port,
          database: cfg.database,
          ssl: cfg.ssl,
          ...migFallback,
        },
        perangkat: req.headers['user-agent']?.slice(0, 100) || 'Web',
        ipAddress: req.ip,
      });
      res.json({
        ok: true,
        dbMode: getActiveDbMode(),
        version: retest.version || 'PostgreSQL',
        ...migFallback,
      });
      return;
    }

    const migResult = await ensureDatabaseAndMigrate(cfg);
    await switchToPgPool(cfg);

    await appendAuditLog({
      userId: req.user!.id,
      username: req.user!.username,
      modul: 'DATABASE',
      aksi: 'PENGATURAN',
      recordId: cfg.database,
      dataBaru: {
        host: cfg.host,
        port: cfg.port,
        database: cfg.database,
        ssl: cfg.ssl,
        migratedFiles: migResult.migratedFiles,
        seeded: migResult.seeded,
      },
      perangkat: req.headers['user-agent']?.slice(0, 100) || 'Web',
      ipAddress: req.ip,
    });

    res.json({
      ok: true,
      dbMode: getActiveDbMode(),
      version: test.version,
      ...migResult,
    });
  } catch (err) {
    if (err instanceof z.ZodError) {
      res.status(400).json({ ok: false, error: err.issues[0]?.message || 'Konfigurasi tidak valid.' });
      return;
    }
    res.status(400).json({
      ok: false,
      error: err instanceof Error ? err.message : 'Gagal menyimpan konfigurasi database.',
    });
  }
});
