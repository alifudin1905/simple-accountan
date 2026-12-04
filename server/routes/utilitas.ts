import { Router } from 'express';
import { z } from 'zod';
import {
  getMasterBootstrap,
  getUserPermissionsMap,
  listBarang,
  listPelanggan,
  listSupplier,
  upsertBarang,
  upsertPelanggan,
  upsertSupplier,
} from '../db/masterRepo.ts';
import { appendAuditLog, getSettings, updateBackupConfig } from '../db/repository.ts';
import { encodeKodeModal } from '../../shared/kodeModal.ts';
import { listPembelian } from '../db/trxPurchaseRepo.ts';
import { listPenjualan } from '../db/trxSalesRepo.ts';
import { requireAuth, requirePermission, requireSuperadmin, type AuthRequest } from '../middleware/auth.ts';
import {
  checkPgDumpAvailable,
  clearDatabaseData,
  deleteBackupFile,
  getSafeBackupFilePath,
  listBackupFiles,
  refreshBackupScheduler,
  restoreFromJsonPayload,
  restoreFromSavedFile,
  runDatabaseBackup,
} from '../services/backupService.ts';

export const utilitasRouter = Router();
utilitasRouter.use(requireAuth);

function handleErr(res: import('express').Response, err: unknown) {
  if (err instanceof z.ZodError) {
    res.status(400).json({ error: err.issues[0]?.message || 'Input utilitas tidak valid.' });
    return;
  }
  const msg = err instanceof Error ? err.message : 'Gagal memproses utilitas.';
  res.status(400).json({ error: msg });
}

// ============================================================================
// EXPORT DATA MASSAL (MASTER & TRANSAKSI)
// ============================================================================

utilitasRouter.get('/export/:entity', requirePermission('IMPORT_EXPORT', 'export'), async (req: AuthRequest, res) => {
  try {
    const entity = String(req.params.entity);
    if (entity === 'barang') {
      const [items, settings, permMap] = await Promise.all([
        listBarang(),
        getSettings(),
        req.user!.is_superadmin ? Promise.resolve(null) : getUserPermissionsMap(req.user!.id),
      ]);
      const canViewModalCost =
        req.user!.is_superadmin || Boolean(permMap?.get('LIHAT_HARGA_MODAL')?.bisa_lihat);
      const kmCfg = settings.kode_modal_config;
      const fieldsCfg = settings.barang_fields_config;

      const rows = items.map((b) => {
        const extraCols: Record<string, string> = {};
        for (const f of fieldsCfg.fields) {
          if (f.aktif) {
            if (f.key === 'deskripsi') extraCols.deskripsi = b.deskripsi || '';
            else if (f.key === 'catatan') extraCols.catatan = b.catatan || '';
            else if (f.key === 'info_tambahan') extraCols.info_tambahan = b.info_tambahan || '';
            else extraCols[f.key] = b.kustom_json?.[f.key] || '';
          }
        }
        return {
          kode: b.kode,
          barcode: b.barcode || '',
          nama: b.nama,
          ...(fieldsCfg.tampilkan_merek ? { merek: b.merek || '' } : {}),
          kategori_kode: b.kategori_nama || '',
          satuan_kode: b.satuan_kode || '',
          supplier_kode: b.supplier_kode || '',
          kode_modal: kmCfg.aktif ? encodeKodeModal(b.harga_beli, kmCfg) : '',
          ...(canViewModalCost || !kmCfg.aktif
            ? {
                harga_beli: b.harga_beli,
                hpp_terakhir: b.hpp_terakhir,
              }
            : {}),
          harga_jual: b.harga_jual,
          harga_grosir: b.harga_grosir,
          stok_total: b.stok_total,
          stok_minimum: b.stok_minimum,
          boleh_minus: b.boleh_minus ? 'YA' : 'TIDAK',
          ...extraCols,
          aktif: b.aktif ? 'YA' : 'TIDAK',
        };
      });
      res.json({ entity, rows });
      return;
    }

    if (entity === 'pelanggan') {
      const items = await listPelanggan();
      const rows = items.map((p) => ({
        kode: p.kode,
        nama: p.nama,
        kontak: p.kontak || '',
        telepon: p.telepon || '',
        email: p.email || '',
        alamat: p.alamat || '',
        level_harga: p.level_harga,
        limit_kredit: p.limit_kredit,
        saldo_awal_piutang: p.saldo_awal_piutang,
        aktif: p.aktif ? 'YA' : 'TIDAK',
      }));
      res.json({ entity, rows });
      return;
    }

    if (entity === 'supplier') {
      const items = await listSupplier();
      const rows = items.map((s) => ({
        kode: s.kode,
        nama: s.nama,
        kontak: s.kontak || '',
        telepon: s.telepon || '',
        email: s.email || '',
        alamat: s.alamat || '',
        npwp: s.npwp || '',
        saldo_awal_hutang: s.saldo_awal_hutang,
        aktif: s.aktif ? 'YA' : 'TIDAK',
      }));
      res.json({ entity, rows });
      return;
    }

    if (entity === 'penjualan') {
      const items = await listPenjualan();
      const rows = items.map((j) => ({
        no_bukti: j.no_bukti,
        tanggal: j.tanggal,
        pelanggan: j.pelanggan_nama || '',
        gudang: j.gudang_nama || '',
        cara_bayar: j.cara_bayar,
        subtotal: j.subtotal,
        diskon_nominal: j.diskon_nominal,
        ppn_nominal: j.ppn_nominal,
        total: j.total,
        dibayar: j.dibayar,
        sisa_piutang: j.sisa_piutang,
        status: j.status,
      }));
      res.json({ entity, rows });
      return;
    }

    if (entity === 'pembelian') {
      const items = await listPembelian();
      const rows = items.map((b) => ({
        no_bukti: b.no_bukti,
        no_faktur_supplier: b.no_faktur_supplier || '',
        tanggal: b.tanggal,
        supplier: b.supplier_nama || '',
        gudang: b.gudang_nama || '',
        cara_bayar: b.cara_bayar,
        subtotal: b.subtotal,
        diskon_nominal: b.diskon_nominal,
        ppn_nominal: b.ppn_nominal,
        total: b.total,
        dibayar: b.dibayar,
        sisa_hutang: b.sisa_hutang,
        status: b.status,
      }));
      res.json({ entity, rows });
      return;
    }

    res.status(400).json({ error: 'Entitas export tidak dikenal.' });
  } catch (err) {
    handleErr(res, err);
  }
});

// ============================================================================
// IMPORT MASSAL DENGAN PRATINJAU & VALIDASI
// ============================================================================

const importEntityEnum = z.enum(['barang', 'pelanggan', 'supplier']);

function toBool(v: unknown, def = true): boolean {
  if (typeof v === 'boolean') return v;
  const s = String(v ?? '').trim().toUpperCase();
  if (!s) return def;
  return ['YA', 'YES', 'TRUE', '1', 'AKTIF'].includes(s);
}

function toNum(v: unknown, def = 0): number {
  if (typeof v === 'number' && !Number.isNaN(v)) return v;
  const s = String(v ?? '').replace(/[^\d.,-]/g, '').replace(',', '.').trim();
  if (!s) return def;
  const n = Number(s);
  return Number.isFinite(n) ? n : def;
}

interface PreviewValidatedRow {
  rowIndex: number;
  kode: string;
  nama: string;
  action: 'BARU' | 'UPDATE' | 'ERROR';
  error: string | null;
  normalized: Record<string, unknown> | null;
}

async function validateImportRows(
  entity: 'barang' | 'pelanggan' | 'supplier',
  rawRows: Array<Record<string, unknown>>
): Promise<PreviewValidatedRow[]> {
  const [boot, settings] = await Promise.all([getMasterBootstrap(), getSettings()]);
  if (entity === 'barang') {
    const fieldsCfg = settings.barang_fields_config;
    const existing = await listBarang();
    const byKode = new Map(existing.map((b) => [b.kode.toUpperCase(), b]));
    const katByCode = new Map(boot.kategori.map((k) => [k.kode.toUpperCase(), k.id]));
    const katByName = new Map(boot.kategori.map((k) => [k.nama.toUpperCase(), k.id]));
    const satByCode = new Map(boot.satuan.map((s) => [s.kode.toUpperCase(), s.id]));
    const defaultSatId = boot.satuan[0]?.id;
    const defaultGdgId = boot.gudang[0]?.id ?? null;

    return rawRows.map((r, i) => {
      const kode = String(r.kode || r.Kode || '').trim();
      const nama = String(r.nama || r.Nama || r.nama_barang || '').trim();
      if (!kode || !nama) {
        return {
          rowIndex: i + 1,
          kode: kode || '-',
          nama: nama || '-',
          action: 'ERROR',
          error: 'Kolom kode dan nama barang wajib diisi.',
          normalized: null,
        };
      }
      const satStr = String(r.satuan_kode || r.satuan || r.Satuan || '').trim().toUpperCase();
      const satuanId = satStr ? satByCode.get(satStr) || defaultSatId : defaultSatId;
      if (!satuanId) {
        return {
          rowIndex: i + 1,
          kode,
          nama,
          action: 'ERROR',
          error: 'Satuan dasar tidak ditemukan di master satuan.',
          normalized: null,
        };
      }
      const katStr = String(r.kategori_kode || r.kategori || r.Kategori || '').trim().toUpperCase();
      const katId = katStr ? katByCode.get(katStr) ?? katByName.get(katStr) ?? null : null;
      const hargaBeli = Math.max(0, toNum(r.harga_beli ?? r.HargaBeli, 0));
      const hargaJual = Math.max(0, toNum(r.harga_jual ?? r.HargaJual, 0));
      const hargaGrosir = Math.max(0, toNum(r.harga_grosir ?? r.HargaGrosir, hargaJual));
      const stokAwal = Math.max(0, toNum(r.stok_awal ?? r.stok_total ?? r.Stok, 0));
      const stokMin = Math.max(0, toNum(r.stok_minimum ?? r.StokMinimum, 0));

      const match = byKode.get(kode.toUpperCase());
      const merekFieldLabel = fieldsCfg.label_merek;
      const merekRaw =
        r.merek ?? r.Merek ?? (merekFieldLabel ? r[merekFieldLabel] : undefined) ?? match?.merek ?? '';
      const kustomJson: Record<string, string> = { ...(match?.kustom_json || {}) };
      for (const f of fieldsCfg.fields) {
        if (f.key === 'deskripsi' || f.key === 'catatan' || f.key === 'info_tambahan') continue;
        const val = r[f.key] ?? r[f.label];
        if (val !== undefined && val !== null) {
          const s = String(val).trim().slice(0, 1000);
          if (s) kustomJson[f.key] = s;
          else delete kustomJson[f.key];
        }
      }
      const deskripsiLabel = fieldsCfg.fields.find((f) => f.key === 'deskripsi')?.label;
      const catatanLabel = fieldsCfg.fields.find((f) => f.key === 'catatan')?.label;
      const infoLabel = fieldsCfg.fields.find((f) => f.key === 'info_tambahan')?.label;

      return {
        rowIndex: i + 1,
        kode,
        nama,
        action: match ? 'UPDATE' : 'BARU',
        error: null,
        normalized: {
          existingId: match?.id ?? null,
          kode,
          barcode: String(r.barcode ?? r.Barcode ?? match?.barcode ?? '').trim(),
          nama,
          kategori_id: katId ?? match?.kategori_id ?? null,
          satuan_dasar_id: satuanId,
          gudang_default_id: match?.gudang_default_id ?? defaultGdgId,
          harga_beli: hargaBeli,
          hpp_terakhir: match ? match.hpp_terakhir : hargaBeli,
          harga_jual: hargaJual,
          harga_grosir: hargaGrosir,
          stok_awal: match ? match.stok_awal : stokAwal,
          gudang_saldo_awal_id: match?.gudang_saldo_awal_id ?? defaultGdgId,
          stok_minimum: stokMin,
          boleh_minus: toBool(r.boleh_minus, match?.boleh_minus ?? false),
          merek: String(merekRaw ?? '').trim().slice(0, 120),
          deskripsi: String(r.deskripsi ?? r.Deskripsi ?? (deskripsiLabel ? r[deskripsiLabel] : undefined) ?? match?.deskripsi ?? '').trim(),
          catatan: String(r.catatan ?? r.Catatan ?? (catatanLabel ? r[catatanLabel] : undefined) ?? match?.catatan ?? '').trim(),
          info_tambahan: String(r.info_tambahan ?? (infoLabel ? r[infoLabel] : undefined) ?? match?.info_tambahan ?? '').trim(),
          kustom_json: kustomJson,
          aktif: toBool(r.aktif, match?.aktif ?? true),
          satuan_list: match?.satuan_list ?? [],
        },
      };
    });
  }

  if (entity === 'pelanggan') {
    const existing = await listPelanggan();
    const byKode = new Map(existing.map((p) => [p.kode.toUpperCase(), p]));

    return rawRows.map((r, i) => {
      const kode = String(r.kode || r.Kode || '').trim();
      const nama = String(r.nama || r.Nama || '').trim();
      if (!kode || !nama) {
        return {
          rowIndex: i + 1,
          kode: kode || '-',
          nama: nama || '-',
          action: 'ERROR',
          error: 'Kolom kode dan nama pelanggan wajib diisi.',
          normalized: null,
        };
      }
      const lvlRaw = String(r.level_harga || 'UMUM').trim().toUpperCase();
      const levelHarga = lvlRaw === 'GROSIR' || lvlRaw === 'MEMBER' ? lvlRaw : 'UMUM';
      const match = byKode.get(kode.toUpperCase());

      return {
        rowIndex: i + 1,
        kode,
        nama,
        action: match ? 'UPDATE' : 'BARU',
        error: null,
        normalized: {
          existingId: match?.id ?? null,
          kode,
          nama,
          kontak: String(r.kontak ?? match?.kontak ?? '').trim(),
          telepon: String(r.telepon ?? match?.telepon ?? '').trim(),
          email: String(r.email ?? match?.email ?? '').trim(),
          alamat: String(r.alamat ?? match?.alamat ?? '').trim(),
          level_harga: levelHarga,
          limit_kredit: Math.max(0, toNum(r.limit_kredit, match?.limit_kredit ?? 0)),
          saldo_awal_piutang: Math.max(0, toNum(r.saldo_awal_piutang, match?.saldo_awal_piutang ?? 0)),
          termin_id: match?.termin_id ?? null,
          aktif: toBool(r.aktif, match?.aktif ?? true),
        },
      };
    });
  }

  const existing = await listSupplier();
  const byKode = new Map(existing.map((s) => [s.kode.toUpperCase(), s]));

  return rawRows.map((r, i) => {
    const kode = String(r.kode || r.Kode || '').trim();
    const nama = String(r.nama || r.Nama || '').trim();
    if (!kode || !nama) {
      return {
        rowIndex: i + 1,
        kode: kode || '-',
        nama: nama || '-',
        action: 'ERROR',
        error: 'Kolom kode dan nama supplier wajib diisi.',
        normalized: null,
      };
    }
    const match = byKode.get(kode.toUpperCase());
    return {
      rowIndex: i + 1,
      kode,
      nama,
      action: match ? 'UPDATE' : 'BARU',
      error: null,
      normalized: {
        existingId: match?.id ?? null,
        kode,
        nama,
        kontak: String(r.kontak ?? match?.kontak ?? '').trim(),
        telepon: String(r.telepon ?? match?.telepon ?? '').trim(),
        email: String(r.email ?? match?.email ?? '').trim(),
        alamat: String(r.alamat ?? match?.alamat ?? '').trim(),
        npwp: String(r.npwp ?? match?.npwp ?? '').trim(),
        termin_id: match?.termin_id ?? null,
        saldo_awal_hutang: Math.max(0, toNum(r.saldo_awal_hutang, match?.saldo_awal_hutang ?? 0)),
        aktif: toBool(r.aktif, match?.aktif ?? true),
      },
    };
  });
}

const importBodySchema = z.object({
  entity: importEntityEnum,
  rows: z.array(z.record(z.string(), z.unknown())).min(1, 'File tidak berisi baris data').max(2000, 'Maksimal 2000 baris per import'),
});

utilitasRouter.post('/import/preview', requirePermission('IMPORT_EXPORT', 'tambah'), async (req, res) => {
  try {
    const parsed = importBodySchema.parse(req.body);
    const preview = await validateImportRows(parsed.entity, parsed.rows);
    res.json({
      entity: parsed.entity,
      total: preview.length,
      baru: preview.filter((r) => r.action === 'BARU').length,
      update: preview.filter((r) => r.action === 'UPDATE').length,
      error: preview.filter((r) => r.action === 'ERROR').length,
      rows: preview,
    });
  } catch (err) {
    handleErr(res, err);
  }
});

utilitasRouter.post('/import/commit', requirePermission('IMPORT_EXPORT', 'tambah'), async (req: AuthRequest, res) => {
  try {
    const parsed = importBodySchema.parse(req.body);
    const validated = await validateImportRows(parsed.entity, parsed.rows);
    let created = 0;
    let updated = 0;
    let skipped = 0;

    for (const row of validated) {
      if (row.action === 'ERROR' || !row.normalized) {
        skipped += 1;
        continue;
      }
      const { existingId, ...payload } = row.normalized;
      const id = typeof existingId === 'number' ? existingId : null;
      if (parsed.entity === 'barang') {
        await upsertBarang(id, payload as any, req.user!.id);
      } else if (parsed.entity === 'pelanggan') {
        await upsertPelanggan(id, payload as any);
      } else {
        await upsertSupplier(id, payload as any);
      }
      if (id) updated += 1;
      else created += 1;
    }

    await appendAuditLog({
      userId: req.user!.id,
      username: req.user!.username,
      modul: `IMPORT_${parsed.entity.toUpperCase()}`,
      aksi: 'IMPORT',
      recordId: parsed.entity,
      dataBaru: { created, updated, skipped },
      perangkat: req.headers['user-agent']?.slice(0, 100) || 'Web',
      ipAddress: req.ip,
    });

    res.json({ created, updated, skipped });
  } catch (err) {
    handleErr(res, err);
  }
});

// ============================================================================
// BACKUP & RESTORE DATABASE (PG_DUMP / SNAPSHOT JSON)
// ============================================================================

utilitasRouter.get('/backup/config', requirePermission('BACKUP', 'lihat'), async (_req, res) => {
  try {
    const [settings, files, pgDumpAvailable] = await Promise.all([
      getSettings(),
      listBackupFiles(),
      checkPgDumpAvailable(),
    ]);
    res.json({
      config: settings.backup_config,
      pgDumpAvailable,
      files,
    });
  } catch (err) {
    handleErr(res, err);
  }
});

const backupConfigSchema = z.object({
  lokasi: z.string().trim().min(1).max(120).default('./backups'),
  autoOnExit: z.boolean().default(false),
  intervalMinutes: z.number().int().min(0).max(1440).default(0),
  retensi: z.number().int().min(1).max(100).default(10),
});

utilitasRouter.put('/backup/config', requireSuperadmin, async (req: AuthRequest, res) => {
  try {
    const parsed = backupConfigSchema.parse(req.body);
    const updated = await updateBackupConfig(parsed);
    await refreshBackupScheduler();
    await appendAuditLog({
      userId: req.user!.id,
      username: req.user!.username,
      modul: 'BACKUP',
      aksi: 'PENGATURAN',
      recordId: 'CONFIG',
      dataBaru: parsed,
      perangkat: req.headers['user-agent']?.slice(0, 100) || 'Web',
      ipAddress: req.ip,
    });
    res.json({ config: updated.backup_config });
  } catch (err) {
    handleErr(res, err);
  }
});

utilitasRouter.post('/backup/run', requirePermission('BACKUP', 'tambah'), async (req: AuthRequest, res) => {
  try {
    const result = await runDatabaseBackup('MANUAL');
    await appendAuditLog({
      userId: req.user!.id,
      username: req.user!.username,
      modul: 'BACKUP',
      aksi: 'BACKUP',
      recordId: result.filename,
      dataBaru: result,
      perangkat: req.headers['user-agent']?.slice(0, 100) || 'Web',
      ipAddress: req.ip,
    });
    res.status(201).json(result);
  } catch (err) {
    handleErr(res, err);
  }
});

utilitasRouter.post('/backup/auto-exit', async (req: AuthRequest, res) => {
  try {
    const settings = await getSettings();
    if (!settings.backup_config.autoOnExit) {
      res.json({ skipped: true });
      return;
    }
    const result = await runDatabaseBackup('AUTO_EXIT');
    await appendAuditLog({
      userId: req.user!.id,
      username: req.user!.username,
      modul: 'BACKUP',
      aksi: 'BACKUP',
      recordId: result.filename,
      dataBaru: { trigger: 'AUTO_EXIT', ...result },
      perangkat: req.headers['user-agent']?.slice(0, 100) || 'Web',
      ipAddress: req.ip,
    });
    res.json(result);
  } catch (err) {
    handleErr(res, err);
  }
});

utilitasRouter.get('/backup/download/:filename', requirePermission('BACKUP', 'lihat'), async (req, res) => {
  try {
    const full = await getSafeBackupFilePath(String(req.params.filename));
    res.download(full);
  } catch (err) {
    handleErr(res, err);
  }
});

utilitasRouter.delete('/backup/:filename', requireSuperadmin, async (req: AuthRequest, res) => {
  try {
    const filename = String(req.params.filename);
    await deleteBackupFile(filename);
    await appendAuditLog({
      userId: req.user!.id,
      username: req.user!.username,
      modul: 'BACKUP',
      aksi: 'HAPUS',
      recordId: filename,
      perangkat: req.headers['user-agent']?.slice(0, 100) || 'Web',
      ipAddress: req.ip,
    });
    res.json({ ok: true });
  } catch (err) {
    handleErr(res, err);
  }
});

utilitasRouter.post('/backup/restore', requireSuperadmin, async (req: AuthRequest, res) => {
  try {
    const filename = typeof req.body?.filename === 'string' ? req.body.filename : '';
    if (filename) {
      const result = await restoreFromSavedFile(filename);
      await appendAuditLog({
        userId: req.user!.id,
        username: req.user!.username,
        modul: 'BACKUP',
        aksi: 'RESTORE',
        recordId: filename,
        dataBaru: result,
        perangkat: req.headers['user-agent']?.slice(0, 100) || 'Web',
        ipAddress: req.ip,
      });
      res.json({ ok: true, ...result });
      return;
    }

    if (req.body?.snapshot) {
      await restoreFromJsonPayload(req.body.snapshot);
      await appendAuditLog({
        userId: req.user!.id,
        username: req.user!.username,
        modul: 'BACKUP',
        aksi: 'RESTORE',
        recordId: 'UPLOAD_JSON',
        perangkat: req.headers['user-agent']?.slice(0, 100) || 'Web',
        ipAddress: req.ip,
      });
      res.json({ ok: true, restoredFormat: 'json' });
      return;
    }

    res.status(400).json({ error: 'Pilih file backup atau unggah snapshot JSON untuk restore.' });
  } catch (err) {
    handleErr(res, err);
  }
});

const clearDbSchema = z.object({
  mode: z.enum(['transaksi', 'toko_baru', 'total']),
  confirmText: z
    .string()
    .trim()
    .refine((v) => v.toUpperCase() === 'HAPUS', 'Ketik kata HAPUS untuk mengonfirmasi pembersihan database.'),
  createBackup: z.boolean().default(true),
});

utilitasRouter.post('/database/clear', requireSuperadmin, async (req: AuthRequest, res) => {
  try {
    const parsed = clearDbSchema.parse(req.body);
    const result = await clearDatabaseData({
      mode: parsed.mode,
      actorUserId: req.user!.id,
      createBackup: parsed.createBackup,
    });
    await appendAuditLog({
      userId: req.user!.id,
      username: req.user!.username,
      modul: 'DATABASE',
      aksi: 'HAPUS',
      recordId: parsed.mode.toUpperCase(),
      dataBaru: {
        mode: result.mode,
        backupFilename: result.backupFilename,
      },
      perangkat: req.headers['user-agent']?.slice(0, 100) || 'Web',
      ipAddress: req.ip,
    });
    res.json({ ok: true, ...result });
  } catch (err) {
    handleErr(res, err);
  }
});
