import { Router } from 'express';
import { z } from 'zod';
import { encodeKodeModal, type KodeModalConfig } from '../../shared/kodeModal.ts';
import { getUserPermissionsMap } from '../db/masterRepo.ts';
import { appendAuditLog, getSettings } from '../db/repository.ts';
import {
  checkStockConsistency,
  getAgingReport,
  getDashboardAnalytics,
  getFinanceReport,
  getInventoryReport,
  getPurchaseReport,
  getReturnAndGrossProfitReport,
  getSalesReport,
  reconcileStockConsistency,
  type ReportMode,
} from '../db/reportRepo.ts';
import { requireAuth, requirePermission, type AuthRequest } from '../middleware/auth.ts';

export const laporanRouter = Router();
laporanRouter.use(requireAuth);

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

function monthStartIso(): string {
  const now = new Date();
  return `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, '0')}-01`;
}

function optInt(raw: unknown): number | undefined {
  if (raw === undefined || raw === null || raw === '') return undefined;
  const n = Number(raw);
  return Number.isInteger(n) && n > 0 ? n : undefined;
}

function handleErr(res: import('express').Response, err: unknown) {
  if (err instanceof z.ZodError) {
    res.status(400).json({ error: err.issues[0]?.message || 'Parameter laporan tidak valid.' });
    return;
  }
  const msg = err instanceof Error ? err.message : 'Gagal memuat laporan.';
  res.status(400).json({ error: msg });
}

async function resolveModalContext(req: AuthRequest): Promise<{
  canViewModalCost: boolean;
  kmCfg: KodeModalConfig;
}> {
  const [settings, permMap] = await Promise.all([
    getSettings(),
    req.user!.is_superadmin ? Promise.resolve(null) : getUserPermissionsMap(req.user!.id),
  ]);
  const canViewModalCost =
    req.user!.is_superadmin || Boolean(permMap?.get('LIHAT_HARGA_MODAL')?.bisa_lihat);
  return { canViewModalCost, kmCfg: settings.kode_modal_config };
}

function encodeSigned(val: number, cfg: KodeModalConfig): string {
  if (!cfg.aktif) return '';
  const absCode = encodeKodeModal(Math.abs(val), cfg);
  return val < 0 ? `-${absCode}` : absCode;
}

laporanRouter.get('/dashboard', async (req, res) => {
  try {
    const tglMulai = typeof req.query.tglMulai === 'string' && req.query.tglMulai ? req.query.tglMulai : undefined;
    const tglSelesai = typeof req.query.tglSelesai === 'string' && req.query.tglSelesai ? req.query.tglSelesai : undefined;
    const data = await getDashboardAnalytics(tglMulai, tglSelesai);
    res.json(data);
  } catch (err) {
    handleErr(res, err);
  }
});

const modeEnum = z.enum(['HARIAN', 'DAFTAR_FAKTUR', 'RINCIAN_FAKTUR', 'RINCIAN_BARANG']);

laporanRouter.get('/penjualan', requirePermission('LAPORAN', 'lihat'), async (req: AuthRequest, res) => {
  try {
    const tglMulai = typeof req.query.tglMulai === 'string' && req.query.tglMulai ? req.query.tglMulai : monthStartIso();
    const tglSelesai = typeof req.query.tglSelesai === 'string' && req.query.tglSelesai ? req.query.tglSelesai : todayIso();
    const mode = modeEnum.catch('DAFTAR_FAKTUR').parse(req.query.mode) as ReportMode;
    const [result, { canViewModalCost, kmCfg }] = await Promise.all([
      getSalesReport({
        tglMulai,
        tglSelesai,
        mode,
        gudangId: optInt(req.query.gudangId),
        pelangganId: optInt(req.query.pelangganId),
        salesId: optInt(req.query.salesId),
        caraBayar: typeof req.query.caraBayar === 'string' && req.query.caraBayar ? req.query.caraBayar : undefined,
        status: typeof req.query.status === 'string' && req.query.status ? req.query.status : undefined,
        hanyaRetur: req.query.hanyaRetur === 'true',
        q: typeof req.query.q === 'string' ? req.query.q : undefined,
      }),
      resolveModalContext(req),
    ]);

    const hideCost = !canViewModalCost && kmCfg.aktif;
    const rows = (result.rows as Array<Record<string, any>>).map((r) => {
      const next: Record<string, any> = { ...r };
      if (typeof r.hpp_satuan === 'number') {
        next.kode_hpp_satuan = encodeSigned(r.hpp_satuan, kmCfg);
        if (hideCost) next.hpp_satuan = null;
      }
      if (typeof r.hpp_total === 'number') {
        next.kode_hpp = encodeSigned(r.hpp_total, kmCfg);
        if (hideCost) next.hpp_total = null;
      }
      if (typeof r.hpp === 'number') {
        next.kode_hpp = encodeSigned(r.hpp, kmCfg);
        if (hideCost) next.hpp = null;
      }
      if (hideCost) {
        if ('laba_kotor' in next) next.laba_kotor = null;
        if ('margin_persen' in next) next.margin_persen = null;
      }
      if (Array.isArray(r.details)) {
        next.details = r.details.map((d: Record<string, any>) => ({
          ...d,
          kode_hpp_satuan: encodeSigned(Number(d.hpp_satuan || 0), kmCfg),
          kode_hpp: encodeSigned(Number(d.hpp_total || 0), kmCfg),
          hpp_satuan: hideCost ? null : d.hpp_satuan,
          hpp_total: hideCost ? null : d.hpp_total,
          laba_kotor: hideCost ? null : d.laba_kotor,
        }));
      }
      return next;
    });

    const summary = {
      ...result.summary,
      kode_total_hpp: encodeSigned(result.summary.total_hpp, kmCfg),
      total_hpp: hideCost ? null : result.summary.total_hpp,
      total_laba_kotor: hideCost ? null : result.summary.total_laba_kotor,
    };

    res.json({ ...result, summary, rows, canViewModalCost });
  } catch (err) {
    handleErr(res, err);
  }
});

laporanRouter.get('/pembelian', requirePermission('LAPORAN', 'lihat'), async (req: AuthRequest, res) => {
  try {
    const tglMulai = typeof req.query.tglMulai === 'string' && req.query.tglMulai ? req.query.tglMulai : monthStartIso();
    const tglSelesai = typeof req.query.tglSelesai === 'string' && req.query.tglSelesai ? req.query.tglSelesai : todayIso();
    const mode = modeEnum.catch('DAFTAR_FAKTUR').parse(req.query.mode) as ReportMode;
    const [result, { canViewModalCost, kmCfg }] = await Promise.all([
      getPurchaseReport({
        tglMulai,
        tglSelesai,
        mode,
        gudangId: optInt(req.query.gudangId),
        supplierId: optInt(req.query.supplierId),
        caraBayar: typeof req.query.caraBayar === 'string' && req.query.caraBayar ? req.query.caraBayar : undefined,
        status: typeof req.query.status === 'string' && req.query.status ? req.query.status : undefined,
        hanyaRetur: req.query.hanyaRetur === 'true',
        q: typeof req.query.q === 'string' ? req.query.q : undefined,
      }),
      resolveModalContext(req),
    ]);

    const hideCost = !canViewModalCost && kmCfg.aktif;
    const rows = (result.rows as Array<Record<string, any>>).map((r) => {
      const next: Record<string, any> = { ...r };
      if (typeof r.harga_rata === 'number') {
        next.kode_harga_rata = encodeSigned(r.harga_rata, kmCfg);
        if (hideCost) next.harga_rata = null;
      }
      if (typeof r.harga_satuan === 'number') {
        next.kode_harga_satuan = encodeSigned(r.harga_satuan, kmCfg);
        if (hideCost) next.harga_satuan = null;
      }
      if (Array.isArray(r.details)) {
        next.details = r.details.map((d: Record<string, any>) => ({
          ...d,
          kode_harga_satuan: encodeSigned(Number(d.harga_satuan || 0), kmCfg),
          harga_satuan: hideCost ? null : d.harga_satuan,
        }));
      }
      return next;
    });

    res.json({ ...result, rows, canViewModalCost });
  } catch (err) {
    handleErr(res, err);
  }
});

laporanRouter.get('/persediaan', requirePermission('LAPORAN', 'lihat'), async (req: AuthRequest, res) => {
  try {
    const mode = req.query.mode === 'HISTORIS' ? 'HISTORIS' : 'SAAT_INI';
    const perTanggal = typeof req.query.perTanggal === 'string' && req.query.perTanggal ? req.query.perTanggal : todayIso();
    const [result, { canViewModalCost, kmCfg }] = await Promise.all([
      getInventoryReport({
        mode,
        perTanggal,
        gudangId: optInt(req.query.gudangId),
        kategoriId: optInt(req.query.kategoriId),
        hanyaMinimum: req.query.hanyaMinimum === 'true',
        q: typeof req.query.q === 'string' ? req.query.q : undefined,
      }),
      resolveModalContext(req),
    ]);

    const hideCost = !canViewModalCost && kmCfg.aktif;
    const rows = result.rows.map((r) => ({
      ...r,
      kode_hpp_satuan: encodeSigned(r.hpp_satuan, kmCfg),
      kode_nilai_persediaan: encodeSigned(r.nilai_persediaan, kmCfg),
      hpp_satuan: hideCost ? null : r.hpp_satuan,
      nilai_persediaan: hideCost ? null : r.nilai_persediaan,
    }));

    const summary = {
      ...result.summary,
      kode_total_nilai: encodeSigned(result.summary.totalNilai, kmCfg),
      totalNilai: hideCost ? null : result.summary.totalNilai,
    };

    res.json({ ...result, summary, rows, canViewModalCost });
  } catch (err) {
    handleErr(res, err);
  }
});

laporanRouter.get('/retur-laba', requirePermission('LAPORAN', 'lihat'), async (req: AuthRequest, res) => {
  try {
    const tglMulai = typeof req.query.tglMulai === 'string' && req.query.tglMulai ? req.query.tglMulai : monthStartIso();
    const tglSelesai = typeof req.query.tglSelesai === 'string' && req.query.tglSelesai ? req.query.tglSelesai : todayIso();
    const [result, { canViewModalCost, kmCfg }] = await Promise.all([
      getReturnAndGrossProfitReport(tglMulai, tglSelesai),
      resolveModalContext(req),
    ]);

    const hideCost = !canViewModalCost && kmCfg.aktif;
    const labaKotorList = result.labaKotorList.map((r) => ({
      ...r,
      kode_hpp: encodeSigned(r.hpp, kmCfg),
      hpp: hideCost ? null : r.hpp,
      laba_kotor: hideCost ? null : r.laba_kotor,
      margin_persen: hideCost ? null : r.margin_persen,
    }));

    const summary = {
      ...result.summary,
      kode_total_hpp: encodeSigned(result.summary.totalHpp, kmCfg),
      totalHpp: hideCost ? null : result.summary.totalHpp,
      labaKotor: hideCost ? null : result.summary.labaKotor,
    };

    res.json({ ...result, summary, labaKotorList, canViewModalCost });
  } catch (err) {
    handleErr(res, err);
  }
});

laporanRouter.get('/piutang-aging', requirePermission('LAPORAN', 'lihat'), async (req, res) => {
  try {
    const perTanggal = typeof req.query.perTanggal === 'string' && req.query.perTanggal ? req.query.perTanggal : todayIso();
    res.json(await getAgingReport('PIUTANG', perTanggal));
  } catch (err) {
    handleErr(res, err);
  }
});

laporanRouter.get('/hutang-aging', requirePermission('LAPORAN', 'lihat'), async (req, res) => {
  try {
    const perTanggal = typeof req.query.perTanggal === 'string' && req.query.perTanggal ? req.query.perTanggal : todayIso();
    res.json(await getAgingReport('HUTANG', perTanggal));
  } catch (err) {
    handleErr(res, err);
  }
});

laporanRouter.get('/keuangan', requirePermission('LAPORAN', 'lihat'), async (req, res) => {
  try {
    const jenis = z.enum(['BUKU_BESAR', 'NERACA', 'LABA_RUGI']).catch('LABA_RUGI').parse(req.query.jenis);
    const tglMulai = typeof req.query.tglMulai === 'string' && req.query.tglMulai ? req.query.tglMulai : monthStartIso();
    const tglSelesai = typeof req.query.tglSelesai === 'string' && req.query.tglSelesai ? req.query.tglSelesai : todayIso();
    const result = await getFinanceReport({
      jenis,
      tglMulai,
      tglSelesai,
      coaId: optInt(req.query.coaId),
    });
    res.json(result);
  } catch (err) {
    handleErr(res, err);
  }
});

laporanRouter.get('/konsistensi-stok', requirePermission('LAPORAN', 'lihat'), async (_req, res) => {
  try {
    res.json(await checkStockConsistency());
  } catch (err) {
    handleErr(res, err);
  }
});

laporanRouter.post('/konsistensi-stok/rekonsiliasi', requirePermission('LAPORAN', 'ubah'), async (req: AuthRequest, res) => {
  try {
    const result = await reconcileStockConsistency();
    await appendAuditLog({
      userId: req.user!.id,
      username: req.user!.username,
      modul: 'LAPORAN',
      aksi: 'UBAH',
      recordId: 'REKONSILIASI_STOK',
      dataBaru: result,
      ipAddress: req.ip,
    });
    res.json(result);
  } catch (err) {
    handleErr(res, err);
  }
});
