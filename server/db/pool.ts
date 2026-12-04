import { Pool, type PoolConfig } from 'pg';
import fs from 'node:fs';
import path from 'node:path';

export interface DbConfig {
  host: string;
  port: number;
  database: string;
  user: string;
  password: string;
  ssl: boolean;
}

const DATA_DIR = path.resolve(process.cwd(), 'data');
const DB_CONFIG_PATH = path.join(DATA_DIR, 'db-config.json');

let activePool: Pool | null = null;
let activeDbMode: 'postgresql' | 'preview' = 'preview';
let lastDbError: string | null = null;
let envFallbackTriggered = false;

function ensureDataDir(): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
}

export function hasSavedDbConfigFile(): boolean {
  return fs.existsSync(DB_CONFIG_PATH);
}

export function loadDbConfigFromEnvOrFile(): DbConfig | null {
  // 1. Check runtime saved config first
  if (fs.existsSync(DB_CONFIG_PATH)) {
    try {
      const raw = fs.readFileSync(DB_CONFIG_PATH, 'utf-8');
      const parsed = JSON.parse(raw) as Partial<DbConfig>;
      if (parsed.host && parsed.database && parsed.user) {
        return {
          host: parsed.host,
          port: Number(parsed.port || 5432),
          database: parsed.database,
          user: parsed.user,
          password: parsed.password || '',
          ssl: Boolean(parsed.ssl),
        };
      }
    } catch {
      // Ignore malformed config file
    }
  }

  // 2. Fallback to environment variables if configured
  const host = process.env.PGHOST;
  const database = process.env.PGDATABASE;
  const user = process.env.PGUSER;
  if (host && database && user) {
    return {
      host,
      port: Number(process.env.PGPORT || 5432),
      database,
      user,
      password: process.env.PGPASSWORD || '',
      ssl: process.env.PGSSL === 'true',
    };
  }

  return null;
}

export function saveDbConfigToFile(cfg: DbConfig): void {
  ensureDataDir();
  fs.writeFileSync(DB_CONFIG_PATH, JSON.stringify(cfg, null, 2), 'utf-8');
}

export function isPgUnavailableError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const e = err as { code?: string; message?: string };
  const code = e.code || '';
  const msg = e.message || '';
  return (
    code === 'ECONNREFUSED' ||
    code === 'ECONNRESET' ||
    code === 'EPIPE' ||
    code === 'ENOTFOUND' ||
    code === 'ETIMEDOUT' ||
    code === 'EHOSTUNREACH' ||
    code === 'ENETUNREACH' ||
    code === 'EAI_AGAIN' ||
    code === '3D000' || // database does not exist
    code === '42P01' || // relation does not exist (not yet migrated)
    code === '28P01' || // password authentication failed
    code === '28000' || // invalid authorization specification
    code === '57P01' || // admin shutdown
    code === '57P02' || // crash shutdown
    code === '57P03' || // cannot connect now
    code.startsWith('08') || // PostgreSQL connection exceptions
    /ECONNREFUSED|ECONNRESET|EPIPE|ETIMEDOUT|timeout|does not exist|connection terminated|connection closed|socket hang up|server closed the connection|cannot connect now|database system is starting up|no pg_hba\.conf entry|self-signed certificate/i.test(
      msg
    )
  );
}

export function buildPgPoolConfig(cfg: DbConfig): PoolConfig {
  return {
    host: cfg.host,
    port: cfg.port,
    database: cfg.database,
    user: cfg.user,
    password: cfg.password,
    ssl: cfg.ssl ? { rejectUnauthorized: false } : false,
    max: 15,
    connectionTimeoutMillis: 4000,
    idleTimeoutMillis: 15000,
    keepAlive: true,
    keepAliveInitialDelayMillis: 10000,
  };
}

export function getActiveDbMode(): 'postgresql' | 'preview' {
  return activeDbMode;
}

export function getLastDbError(): string | null {
  return lastDbError;
}

export async function closeActivePool(): Promise<void> {
  if (activePool) {
    const oldPool = activePool;
    activePool = null;
    try {
      await oldPool.end();
    } catch {
      // ignore close errors
    }
  }
}

export async function fallbackToPreviewMode(reason: string): Promise<void> {
  lastDbError = reason;
  activeDbMode = 'preview';
  envFallbackTriggered = true;
  await closeActivePool();
}

export function initPoolIfConfigured(): Pool | null {
  if (activePool) return activePool;
  if (envFallbackTriggered) {
    activeDbMode = 'preview';
    return null;
  }
  const cfg = loadDbConfigFromEnvOrFile();
  if (!cfg) {
    activeDbMode = 'preview';
    return null;
  }
  activePool = new Pool(buildPgPoolConfig(cfg));
  activePool.on('error', (err) => {
    lastDbError = err.message;
    console.error('PostgreSQL pool idle error:', err.message);
  });
  activeDbMode = 'postgresql';
  return activePool;
}

export function isPgSchemaMissingError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const code = (err as { code?: string }).code || '';
  return code === '42P01' || code === '42703';
}

export async function testPgConnection(cfg: DbConfig): Promise<{
  ok: boolean;
  version?: string;
  schemaReady?: boolean;
  hasData?: boolean;
  error?: string;
}> {
  const testPool = new Pool({
    ...buildPgPoolConfig(cfg),
    max: 2,
    connectionTimeoutMillis: 6000,
  });
  try {
    const res = await testPool.query('SELECT version() AS version');
    const version = (res.rows[0]?.version as string | undefined) || 'PostgreSQL';
    let schemaReady = false;
    let hasData = false;
    try {
      const tblRes = await testPool.query<{ has_pengaturan: boolean; has_user: boolean }>(
        `SELECT
           to_regclass('public.sys_pengaturan') IS NOT NULL AS has_pengaturan,
           to_regclass('public.sys_user') IS NOT NULL AS has_user`
      );
      schemaReady = Boolean(tblRes.rows[0]?.has_pengaturan && tblRes.rows[0]?.has_user);
      if (schemaReady) {
        const cntRes = await testPool.query<{ cnt: number }>('SELECT COUNT(*)::int AS cnt FROM sys_user');
        hasData = Number(cntRes.rows[0]?.cnt || 0) > 0;
      }
    } catch {
      schemaReady = false;
    }
    return { ok: true, version, schemaReady, hasData };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Gagal terhubung ke PostgreSQL',
    };
  } finally {
    await testPool.end().catch(() => undefined);
  }
}

export async function switchToPgPool(cfg: DbConfig): Promise<Pool> {
  await closeActivePool();
  saveDbConfigToFile(cfg);
  envFallbackTriggered = false;
  activePool = new Pool(buildPgPoolConfig(cfg));
  activePool.on('error', (err) => {
    lastDbError = err.message;
    console.error('PostgreSQL pool idle error:', err.message);
  });
  activeDbMode = 'postgresql';
  lastDbError = null;
  return activePool;
}

export function getPool(): Pool | null {
  return initPoolIfConfigured();
}
