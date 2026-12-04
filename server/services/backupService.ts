import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import { z } from 'zod';
import { runPgWithAutoMigrate } from '../db/pgRunner.ts';
import { getActiveDbMode, loadDbConfigFromEnvOrFile } from '../db/pool.ts';
import {
  appendAuditLog,
  getPreviewStore,
  getSettings,
  savePreviewStore,
  type PreviewStore,
} from '../db/repository.ts';
import {
  emptyPreviewTrx,
  loadStoreWithTrx,
  saveStoreWithTrx,
  withPgTransaction,
} from '../db/trxCore.ts';

const execFileAsync = promisify(execFile);

const BACKUP_ROOT_BASE = path.resolve(process.cwd());
const SAFE_FILENAME_RE = /^toko-backup-[\w.-]+\.(sql|json)$/;

export interface BackupFileInfo {
  filename: string;
  sizeBytes: number;
  createdAt: string;
  format: 'sql' | 'json';
}

export function resolveBackupDir(rawLokasi?: string): string {
  const cleaned = (rawLokasi || './backups').trim() || './backups';
  const resolved = path.resolve(BACKUP_ROOT_BASE, cleaned);
  // Keep backup directory strictly inside project workspace to prevent arbitrary filesystem writes
  if (!resolved.startsWith(BACKUP_ROOT_BASE + path.sep) && resolved !== BACKUP_ROOT_BASE) {
    return path.resolve(BACKUP_ROOT_BASE, 'backups');
  }
  return resolved;
}

function ensureBackupDir(dir: string): void {
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
}

export async function checkPgDumpAvailable(): Promise<boolean> {
  try {
    await execFileAsync('pg_dump', ['--version'], { timeout: 3000 });
    return true;
  } catch {
    return false;
  }
}

function timestampSlug(): string {
  const d = new Date();
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  const hh = String(d.getHours()).padStart(2, '0');
  const mi = String(d.getMinutes()).padStart(2, '0');
  const ss = String(d.getSeconds()).padStart(2, '0');
  return `${yyyy}${mm}${dd}-${hh}${mi}${ss}`;
}

export async function listBackupFiles(): Promise<BackupFileInfo[]> {
  const settings = await getSettings();
  const dir = resolveBackupDir(settings.backup_config.lokasi);
  if (!fs.existsSync(dir)) return [];

  const entries = fs.readdirSync(dir, { withFileTypes: true });
  const files: BackupFileInfo[] = [];

  for (const e of entries) {
    if (!e.isFile() || !SAFE_FILENAME_RE.test(e.name)) continue;
    const full = path.join(dir, e.name);
    const stat = fs.statSync(full);
    files.push({
      filename: e.name,
      sizeBytes: stat.size,
      createdAt: stat.mtime.toISOString(),
      format: e.name.endsWith('.sql') ? 'sql' : 'json',
    });
  }

  return files.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export async function getSafeBackupFilePath(filename: string): Promise<string> {
  if (!SAFE_FILENAME_RE.test(filename)) {
    throw new Error('Nama file backup tidak valid.');
  }
  const settings = await getSettings();
  const dir = resolveBackupDir(settings.backup_config.lokasi);
  const full = path.resolve(dir, path.basename(filename));
  if (!full.startsWith(dir + path.sep)) {
    throw new Error('Akses file backup ditolak.');
  }
  if (!fs.existsSync(full)) {
    throw new Error('File backup tidak ditemukan.');
  }
  return full;
}

async function pruneOldBackups(dir: string, retention: number): Promise<void> {
  const maxKeep = Math.min(Math.max(retention || 10, 1), 100);
  const entries = fs
    .readdirSync(dir, { withFileTypes: true })
    .filter((e) => e.isFile() && SAFE_FILENAME_RE.test(e.name))
    .map((e) => {
      const full = path.join(dir, e.name);
      return { full, mtime: fs.statSync(full).mtimeMs };
    })
    .sort((a, b) => b.mtime - a.mtime);

  for (const old of entries.slice(maxKeep)) {
    try {
      fs.unlinkSync(old.full);
    } catch {
      // ignore delete errors on prune
    }
  }
}

export async function runDatabaseBackup(trigger: 'MANUAL' | 'AUTO_INTERVAL' | 'AUTO_EXIT' = 'MANUAL'): Promise<{
  filename: string;
  format: 'sql' | 'json';
  sizeBytes: number;
  engine: 'pg_dump' | 'json_snapshot';
}> {
  const settings = await getSettings();
  const dir = resolveBackupDir(settings.backup_config.lokasi);
  ensureBackupDir(dir);

  const slug = timestampSlug();
  const dbCfg = loadDbConfigFromEnvOrFile();
  const isPg = getActiveDbMode() === 'postgresql' && dbCfg !== null;
  const hasPgDump = isPg ? await checkPgDumpAvailable() : false;

  if (isPg && hasPgDump && dbCfg) {
    const filename = `toko-backup-${slug}.sql`;
    const outFile = path.join(dir, filename);
    const args = [
      '--no-owner',
      '--no-privileges',
      '--clean',
      '--if-exists',
      '-h',
      dbCfg.host,
      '-p',
      String(dbCfg.port),
      '-U',
      dbCfg.user,
      '-f',
      outFile,
      dbCfg.database,
    ];
    await execFileAsync('pg_dump', args, {
      timeout: 60_000,
      env: { ...process.env, PGPASSWORD: dbCfg.password || '' },
    });
    const stat = fs.statSync(outFile);
    await pruneOldBackups(dir, settings.backup_config.retensi);
    return { filename, format: 'sql', sizeBytes: stat.size, engine: 'pg_dump' };
  }

  // Fallback / Preview snapshot backup (JSON lengkap)
  const store = getPreviewStore();
  const snapshot = {
    meta: {
      app: 'TOKO',
      version: 1,
      trigger,
      exportedAt: new Date().toISOString(),
      dbMode: getActiveDbMode(),
    },
    data: store,
  };

  const filename = `toko-backup-${slug}.json`;
  const outFile = path.join(dir, filename);
  fs.writeFileSync(outFile, JSON.stringify(snapshot, null, 2), 'utf-8');
  const stat = fs.statSync(outFile);
  await pruneOldBackups(dir, settings.backup_config.retensi);

  return { filename, format: 'json', sizeBytes: stat.size, engine: 'json_snapshot' };
}

export async function deleteBackupFile(filename: string): Promise<void> {
  const full = await getSafeBackupFilePath(filename);
  fs.unlinkSync(full);
}

const snapshotSchema = z.object({
  meta: z
    .object({
      app: z.literal('TOKO').optional(),
    })
    .optional(),
  data: z.object({
    users: z.array(z.any()).min(1, 'Data pengguna di file backup kosong'),
    pengaturan: z.record(z.string(), z.any()),
    auditLogs: z.array(z.any()).optional().default([]),
    counts: z.record(z.string(), z.any()).optional(),
    master: z.any().optional(),
    trx: z.any().optional(),
  }),
});

export async function restoreFromSavedFile(filename: string): Promise<{ restoredFormat: 'sql' | 'json' }> {
  const full = await getSafeBackupFilePath(filename);
  if (filename.endsWith('.sql')) {
    const dbCfg = loadDbConfigFromEnvOrFile();
    if (getActiveDbMode() !== 'postgresql' || !dbCfg) {
      throw new Error('Restore file .sql hanya tersedia ketika koneksi PostgreSQL aktif.');
    }
    await execFileAsync(
      'psql',
      ['-v', 'ON_ERROR_STOP=1', '-h', dbCfg.host, '-p', String(dbCfg.port), '-U', dbCfg.user, '-d', dbCfg.database, '-f', full],
      {
        timeout: 90_000,
        env: { ...process.env, PGPASSWORD: dbCfg.password || '' },
      }
    );
    return { restoredFormat: 'sql' };
  }

  const rawText = fs.readFileSync(full, 'utf-8');
  const parsedJson = JSON.parse(rawText);
  await restoreFromJsonPayload(parsedJson);
  return { restoredFormat: 'json' };
}

export async function restoreFromJsonPayload(rawPayload: unknown): Promise<void> {
  const parsed = snapshotSchema.safeParse(rawPayload);
  if (!parsed.success) {
    throw new Error(parsed.error.issues[0]?.message || 'Format file backup JSON tidak valid.');
  }

  const store = parsed.data.data as unknown as PreviewStore;
  savePreviewStore(store);
}

// ============================================================================
// PERIODIC AUTO-BACKUP SCHEDULER
// ============================================================================

let schedulerTimer: NodeJS.Timeout | null = null;

export async function refreshBackupScheduler(): Promise<void> {
  if (schedulerTimer) {
    clearInterval(schedulerTimer);
    schedulerTimer = null;
  }

  try {
    const settings = await getSettings();
    const mins = Number(settings.backup_config?.intervalMinutes || 0);
    if (mins > 0) {
      const intervalMs = Math.max(mins, 1) * 60_000;
      schedulerTimer = setInterval(async () => {
        try {
          const res = await runDatabaseBackup('AUTO_INTERVAL');
          await appendAuditLog({
            userId: null,
            username: 'Sistem',
            modul: 'BACKUP',
            aksi: 'BACKUP',
            recordId: res.filename,
            dataBaru: { trigger: 'AUTO_INTERVAL', engine: res.engine, sizeBytes: res.sizeBytes },
          });
        } catch (err) {
          console.error('Auto backup failed:', err);
        }
      }, intervalMs);
      schedulerTimer.unref?.();
    }
  } catch {
    // Ignore scheduler initialization error if settings unavailable
  }
}

export type ClearDatabaseMode = 'transaksi' | 'toko_baru' | 'total';

export async function clearDatabaseData(params: {
  mode: ClearDatabaseMode;
  actorUserId: number;
  createBackup?: boolean;
}): Promise<{
  mode: ClearDatabaseMode;
  backupFilename: string | null;
  backupWarning: string | null;
}> {
  const { mode, actorUserId, createBackup = true } = params;
  let backupFilename: string | null = null;
  let backupWarning: string | null = null;

  if (createBackup) {
    const dbCfg = loadDbConfigFromEnvOrFile();
    const isPg = getActiveDbMode() === 'postgresql' && dbCfg !== null;
    if (isPg && !(await checkPgDumpAvailable())) {
      backupWarning =
        'Utilitas pg_dump tidak ditemukan di PATH server — backup SQL otomatis dilewati sebelum pembersihan.';
    } else {
      try {
        const res = await runDatabaseBackup('MANUAL');
        backupFilename = res.filename;
      } catch (err) {
        backupWarning =
          err instanceof Error
            ? `Backup otomatis sebelum reset gagal: ${err.message}`
            : 'Backup otomatis sebelum reset gagal.';
      }
    }
  }

  await runPgWithAutoMigrate(
    async (pool) => {
      await withPgTransaction(pool, async (client) => {
        // 1. Always clear all transactional, inventory movement, accounting & audit tables
        await client.query('DELETE FROM acc_jurnal_d');
        await client.query('DELETE FROM acc_jurnal_h');
        await client.query('DELETE FROM acc_tutup_buku');
        await client.query('DELETE FROM trx_bayar_hutang_d');
        await client.query('DELETE FROM trx_bayar_hutang_h');
        await client.query('DELETE FROM trx_retur_beli_d');
        await client.query('DELETE FROM trx_retur_beli_h');
        await client.query('DELETE FROM trx_beli_d');
        await client.query('DELETE FROM trx_beli_h');
        await client.query('DELETE FROM trx_terima_piutang_d');
        await client.query('DELETE FROM trx_terima_piutang_h');
        await client.query('DELETE FROM trx_retur_jual_d');
        await client.query('DELETE FROM trx_retur_jual_h');
        await client.query('DELETE FROM trx_jual_d');
        await client.query('UPDATE trx_jual_h SET ref_faktur_id = NULL WHERE ref_faktur_id IS NOT NULL');
        await client.query('DELETE FROM trx_jual_h');
        await client.query('DELETE FROM trx_mutasi_d');
        await client.query('DELETE FROM trx_mutasi_h');
        await client.query('DELETE FROM trx_opname_d');
        await client.query('DELETE FROM trx_opname_h');
        await client.query('DELETE FROM trx_kas_h');
        await client.query('DELETE FROM inv_kartu_stok');
        await client.query('DELETE FROM sys_sequence');
        await client.query('DELETE FROM sys_audit_log');
        await client.query(
          'UPDATE sys_pengaturan SET tgl_tutup_buku_terakhir = NULL, updated_at = NOW() WHERE id = 1'
        );

        if (mode === 'transaksi') {
          await client.query('UPDATE inv_stok_gudang SET qty = 0, updated_at = NOW()');
          await client.query(
            'UPDATE mst_barang SET stok_awal = 0, tgl_saldo_awal = NULL, updated_at = NOW()'
          );
          return;
        }

        // 2. Clear product, category & partner master data for fresh store / total reset
        await client.query('DELETE FROM inv_stok_gudang');
        await client.query('DELETE FROM mst_barang_satuan');
        await client.query('DELETE FROM mst_barang');
        await client.query('DELETE FROM mst_kategori');
        await client.query('DELETE FROM mst_supplier');
        await client.query('DELETE FROM mst_karyawan');

        if (mode === 'toko_baru') {
          await client.query("DELETE FROM mst_pelanggan WHERE UPPER(kode) <> 'PLG-UMUM'");
          await client.query(
            "UPDATE mst_pelanggan SET saldo_awal_piutang = 0, updated_at = NOW() WHERE UPPER(kode) = 'PLG-UMUM'"
          );
          return;
        }

        // 3. Total clean wipe (preserve current superadmin session user & sys_pengaturan core)
        await client.query('DELETE FROM mst_pelanggan');
        await client.query('DELETE FROM mst_termin');
        await client.query(
          `UPDATE sys_pengaturan
           SET coa_kas_id = NULL,
               coa_bank_id = NULL,
               coa_piutang_id = NULL,
               coa_hutang_id = NULL,
               coa_persediaan_id = NULL,
               coa_penjualan_id = NULL,
               coa_retur_jual_id = NULL,
               coa_hpp_id = NULL,
               coa_penyesuaian_stok_id = NULL,
               coa_modal_saldo_awal_id = NULL,
               coa_ppn_keluaran_id = NULL,
               coa_ppn_masukan_id = NULL,
               updated_at = NOW()
           WHERE id = 1`
        );
        await client.query('UPDATE mst_coa SET parent_id = NULL WHERE parent_id IS NOT NULL');
        await client.query('DELETE FROM mst_coa');
        await client.query('DELETE FROM mst_satuan');
        await client.query('DELETE FROM mst_gudang');
        await client.query('DELETE FROM sys_hak_akses WHERE user_id <> $1', [actorUserId]);
        await client.query('DELETE FROM sys_user WHERE id <> $1', [actorUserId]);
      });
    },
    () => {
      const { store } = loadStoreWithTrx();
      store.trx = emptyPreviewTrx();
      store.auditLogs = [];
      store.pengaturan.tgl_tutup_buku_terakhir = null;
      store.pengaturan.updated_at = new Date().toISOString();

      const m = store.master!;
      m.kartuStok = [];

      if (mode === 'transaksi') {
        m.stokGudang = m.stokGudang.map((sg) => ({ ...sg, qty: 0 }));
        m.barang = m.barang.map((b) => ({ ...b, stok_awal: 0, tgl_saldo_awal: null }));
      } else if (mode === 'toko_baru') {
        m.stokGudang = [];
        m.barangSatuan = [];
        m.barang = [];
        m.kategori = [];
        m.supplier = [];
        m.karyawan = [];
        m.pelanggan = m.pelanggan
          .filter((p) => p.kode.toUpperCase() === 'PLG-UMUM')
          .map((p) => ({ ...p, saldo_awal_piutang: 0 }));
      } else {
        m.stokGudang = [];
        m.barangSatuan = [];
        m.barang = [];
        m.kategori = [];
        m.supplier = [];
        m.karyawan = [];
        m.pelanggan = [];
        m.termin = [];
        m.coa = [];
        m.satuan = [];
        m.gudang = [];
        store.users = store.users.filter((u) => Number(u.id) === Number(actorUserId));
        m.hakAkses = m.hakAkses.filter((a) => Number(a.user_id) === Number(actorUserId));
      }

      saveStoreWithTrx(store);
    }
  );

  return { mode, backupFilename, backupWarning };
}
