import { Router, type NextFunction, type Response } from 'express';
import { z } from 'zod';
import {
  formatZodError,
  zNonNegNum,
  zNullablePosId,
  zNum,
  zPercentNum,
  zPosId,
  zPosNum,
} from './zodHelpers.ts';
import { getUserPermissionsMap } from '../db/masterRepo.ts';
import { appendAuditLog } from '../db/repository.ts';
import {
  bukaUlangPeriode,
  cancelKas,
  cancelOpname,
  createJurnalUmum,
  createKas,
  createMutasi,
  createOpname,
  getOpnameItemsByKategori,
  getTutupBukuStatus,
  listJurnal,
  listKartuStok,
  listKas,
  listMutasi,
  listOpname,
  postOpnameDraft,
  reverseJurnal,
  StokSistemBerubahError,
  tutupBukuPeriode,
  updateOpnameDraft,
} from '../db/trxInventoryAccRepo.ts';
import {
  cancelPembelian,
  createBayarHutang,
  createPembelian,
  createReturBeli,
  listBayarHutang,
  listHutangTerbuka,
  listPembelian,
  listReferensiReturBeli,
  listReturBeli,
  postPembelianDraft,
  updatePembelian,
} from '../db/trxPurchaseRepo.ts';
import {
  cancelPenjualan,
  createPenjualan,
  createReturJual,
  createTerimaPiutang,
  listPenjualan,
  listPiutangTerbuka,
  listReferensiReturJual,
  listReturJual,
  listTerimaPiutang,
  updatePenjualan,
} from '../db/trxSalesRepo.ts';
import {
  requireAuth,
  requirePermission,
  requireSuperadmin,
  type AuthRequest,
  type PermissionAction,
} from '../middleware/auth.ts';
import {
  triggerLowStockCheckAsync,
  triggerSaleNotificationAsync,
} from '../services/whatsappService.ts';

export const transaksiRouter = Router();
transaksiRouter.use(requireAuth);

function requireOpnamePermission(actions: PermissionAction | PermissionAction[]) {
  const actionList = Array.isArray(actions) ? actions : [actions];
  return async (req: AuthRequest, res: Response, next: NextFunction): Promise<void> => {
    if (!req.user) {
      res.status(401).json({ error: 'Sesi tidak valid.' });
      return;
    }
    if (req.user.is_superadmin) {
      next();
      return;
    }
    try {
      const map = await getUserPermissionsMap(req.user.id);
      const perm = map.get('STOK_OPNAME') || map.get('PERSEDIAAN');
      const allowed = actionList.some((action) => Boolean(perm && perm[`bisa_${action}` as const]));
      if (!allowed) {
        res.status(403).json({
          error: `Anda tidak memiliki hak akses (${actionList.join('/')}) pada modul Stok Opname.`,
        });
        return;
      }
      next();
    } catch {
      res.status(500).json({ error: 'Gagal memverifikasi hak akses.' });
    }
  };
}

function parseId(raw: string): number {
  const n = Number(raw);
  if (!Number.isInteger(n) || n <= 0) throw new Error('ID tidak valid.');
  return n;
}

function handleErr(res: Response, err: unknown) {
  if (err instanceof StokSistemBerubahError) {
    res.status(409).json({
      error: err.message,
      code: err.code,
      changedItems: err.changedItems,
    });
    return;
  }
  if (err instanceof z.ZodError) {
    res.status(400).json({ error: formatZodError(err, 'Input transaksi tidak valid.') });
    return;
  }
  const msg = err instanceof Error ? err.message : 'Gagal memproses transaksi.';
  res.status(400).json({ error: msg });
}

const cancelReasonSchema = z.object({
  alasan: z.string().trim().min(3, 'Alasan pembatalan wajib diisi minimal 3 karakter').max(500),
});

// ============================================================================
// PENJUALAN, RETUR JUAL & PENERIMAAN PIUTANG
// ============================================================================

export const penjualanSchema = z.object({
  tanggal: z.string().min(8),
  pelanggan_id: zPosId('Pelanggan harus valid'),
  sales_id: zNullablePosId('Sales harus valid').default(null),
  gudang_id: zPosId('Gudang harus valid'),
  termin_id: zNullablePosId('Termin harus valid').default(null),
  cara_bayar: z.enum(['TUNAI', 'KREDIT']),
  diskon_persen: zPercentNum().default(0),
  ppn_persen: zPercentNum().default(0),
  dibayar: zNum().default(0),
  keterangan: z.string().max(500).default(''),
  items: z
    .array(
      z.object({
        barang_id: zPosId('Barang harus valid'),
        satuan_id: zPosId('Satuan harus valid'),
        qty: zNum(z.number().refine((v) => v !== 0, 'Qty tidak boleh 0')),
        harga_satuan: zNonNegNum('Harga satuan minimal 0'),
        diskon_persen: zPercentNum().default(0),
        ref_detail_id: zNullablePosId().optional().default(null),
      })
    )
    .min(1, 'Minimal 1 barang dalam transaksi penjualan'),
});

transaksiRouter.get('/penjualan', requirePermission('PENJUALAN', 'lihat'), async (_req, res) => {
  try {
    res.json({ items: await listPenjualan() });
  } catch (err) {
    handleErr(res, err);
  }
});

transaksiRouter.get('/penjualan/referensi-retur', requirePermission('PENJUALAN', 'lihat'), async (req, res) => {
  try {
    const pelangganId = req.query.pelangganId ? Number(req.query.pelangganId) : undefined;
    const barangId = req.query.barangId ? Number(req.query.barangId) : undefined;
    res.json({ items: await listReferensiReturJual(pelangganId, barangId) });
  } catch (err) {
    handleErr(res, err);
  }
});

transaksiRouter.post('/penjualan', requirePermission('PENJUALAN', 'tambah'), async (req: AuthRequest, res) => {
  try {
    const parsed = penjualanSchema.parse(req.body);
    const created = await createPenjualan(parsed, req.user!.id);
    await appendAuditLog({
      userId: req.user!.id,
      username: req.user!.username,
      modul: 'PENJUALAN',
      aksi: 'TAMBAH',
      recordId: created.no_bukti,
      dataBaru: { no_bukti: created.no_bukti, total: created.total, status: created.status },
      ipAddress: req.ip,
    });
    triggerSaleNotificationAsync({
      no_bukti: created.no_bukti,
      tanggal: created.tanggal,
      cara_bayar: created.cara_bayar,
      total: created.total,
      status: created.status,
    });
    triggerLowStockCheckAsync(parsed.items.map((item) => item.barang_id));
    res.status(201).json(created);
  } catch (err) {
    handleErr(res, err);
  }
});

transaksiRouter.put('/penjualan/:id', requireSuperadmin, async (req: AuthRequest, res) => {
  try {
    const id = parseId(String(req.params.id));
    const parsed = penjualanSchema.parse(req.body);
    const updated = await updatePenjualan(id, parsed, req.user!.id);
    await appendAuditLog({
      userId: req.user!.id,
      username: req.user!.username,
      modul: 'PENJUALAN',
      aksi: 'UBAH',
      recordId: updated.no_bukti,
      dataBaru: { no_bukti: updated.no_bukti, total: updated.total, status: updated.status },
      ipAddress: req.ip,
    });
    res.json(updated);
  } catch (err) {
    handleErr(res, err);
  }
});

transaksiRouter.post('/penjualan/:id/batal', requirePermission('PENJUALAN', 'hapus'), async (req: AuthRequest, res) => {
  try {
    const id = parseId(String(req.params.id));
    const { alasan } = cancelReasonSchema.parse(req.body);
    await cancelPenjualan(id, alasan, req.user!.id);
    await appendAuditLog({
      userId: req.user!.id,
      username: req.user!.username,
      modul: 'PENJUALAN',
      aksi: 'HAPUS',
      recordId: String(id),
      dataBaru: { alasan_batal: alasan },
      ipAddress: req.ip,
    });
    res.json({ ok: true });
  } catch (err) {
    handleErr(res, err);
  }
});

export const returJualSchema = z.object({
  tanggal: z.string().min(8),
  jual_id: zNullablePosId().default(null),
  pelanggan_id: zPosId('Pelanggan harus valid'),
  gudang_id: zPosId('Gudang harus valid'),
  keterangan: z.string().max(500).default(''),
  items: z
    .array(
      z.object({
        barang_id: zPosId('Barang harus valid'),
        satuan_id: zPosId('Satuan harus valid'),
        qty: zPosNum('Qty retur harus > 0'),
        harga_satuan: zNonNegNum('Harga satuan minimal 0'),
      })
    )
    .min(1, 'Minimal 1 barang diretur'),
});

transaksiRouter.get('/retur-jual', requirePermission('PENJUALAN', 'lihat'), async (_req, res) => {
  try {
    res.json({ items: await listReturJual() });
  } catch (err) {
    handleErr(res, err);
  }
});

transaksiRouter.post('/retur-jual', requirePermission('PENJUALAN', 'tambah'), async (req: AuthRequest, res) => {
  try {
    const parsed = returJualSchema.parse(req.body);
    const created = await createReturJual(parsed, req.user!.id);
    await appendAuditLog({
      userId: req.user!.id,
      username: req.user!.username,
      modul: 'RETUR_JUAL',
      aksi: 'TAMBAH',
      recordId: created.no_bukti,
      dataBaru: { no_bukti: created.no_bukti, total: created.total },
      ipAddress: req.ip,
    });
    res.status(201).json(created);
  } catch (err) {
    handleErr(res, err);
  }
});

transaksiRouter.get('/piutang-terbuka', requirePermission('PENJUALAN', 'lihat'), async (req, res) => {
  try {
    const pelangganId = req.query.pelangganId ? Number(req.query.pelangganId) : undefined;
    res.json({ items: await listPiutangTerbuka(pelangganId) });
  } catch (err) {
    handleErr(res, err);
  }
});

transaksiRouter.get('/terima-piutang', requirePermission('PENJUALAN', 'lihat'), async (_req, res) => {
  try {
    res.json({ items: await listTerimaPiutang() });
  } catch (err) {
    handleErr(res, err);
  }
});

export const terimaPiutangSchema = z.object({
  tanggal: z.string().min(8),
  pelanggan_id: zPosId('Pelanggan harus valid'),
  coa_kas_bank_id: zNullablePosId('Akun kas/bank harus valid').default(null),
  keterangan: z.string().max(500).default(''),
  alokasi: z
    .array(
      z.object({
        jual_id: zPosId('ID faktur harus valid'),
        jumlah_bayar: zPosNum('Jumlah bayar harus > 0'),
      })
    )
    .min(1, 'Minimal pilih 1 faktur piutang'),
});

transaksiRouter.post('/terima-piutang', requirePermission('PENJUALAN', 'tambah'), async (req: AuthRequest, res) => {
  try {
    const parsed = terimaPiutangSchema.parse(req.body);
    const created = await createTerimaPiutang(parsed, req.user!.id);
    await appendAuditLog({
      userId: req.user!.id,
      username: req.user!.username,
      modul: 'TERIMA_PIUTANG',
      aksi: 'TAMBAH',
      recordId: created.no_bukti,
      dataBaru: { no_bukti: created.no_bukti, total_terima: created.total_terima },
      ipAddress: req.ip,
    });
    res.status(201).json(created);
  } catch (err) {
    handleErr(res, err);
  }
});

// ============================================================================
// PEMBELIAN, RETUR BELI & PEMBAYARAN HUTANG
// ============================================================================

export const pembelianSchema = z.object({
  tanggal: z.string().min(8),
  no_faktur_supplier: z.string().max(80).default(''),
  supplier_id: zPosId('Supplier harus valid'),
  gudang_id: zPosId('Gudang harus valid'),
  termin_id: zNullablePosId('Termin harus valid').default(null),
  cara_bayar: z.enum(['TUNAI', 'KREDIT']),
  diskon_persen: zPercentNum().default(0),
  ppn_persen: zPercentNum().default(0),
  dibayar: zNum().default(0),
  status: z.enum(['DRAFT', 'POSTED']).default('POSTED'),
  keterangan: z.string().max(500).default(''),
  items: z
    .array(
      z.object({
        barang_id: zPosId('Barang harus valid'),
        satuan_id: zPosId('Satuan harus valid'),
        qty: zNum(z.number().refine((v) => v !== 0, 'Qty tidak boleh 0')),
        harga_satuan: zNonNegNum('Harga satuan minimal 0'),
        diskon1_persen: zPercentNum().default(0),
        diskon2_persen: zPercentNum().default(0),
        diskon3_persen: zPercentNum().default(0),
        ref_detail_id: zNullablePosId().optional().default(null),
      })
    )
    .min(1, 'Minimal 1 barang dalam transaksi pembelian'),
});

transaksiRouter.get('/pembelian', requirePermission('PEMBELIAN', 'lihat'), async (_req, res) => {
  try {
    res.json({ items: await listPembelian() });
  } catch (err) {
    handleErr(res, err);
  }
});

transaksiRouter.get('/pembelian/referensi-retur', requirePermission('PEMBELIAN', 'lihat'), async (req, res) => {
  try {
    const supplierId = req.query.supplierId ? Number(req.query.supplierId) : undefined;
    const barangId = req.query.barangId ? Number(req.query.barangId) : undefined;
    res.json({ items: await listReferensiReturBeli(supplierId, barangId) });
  } catch (err) {
    handleErr(res, err);
  }
});

transaksiRouter.post('/pembelian', requirePermission('PEMBELIAN', 'tambah'), async (req: AuthRequest, res) => {
  try {
    const parsed = pembelianSchema.parse(req.body);
    const created = await createPembelian(parsed, req.user!.id);
    await appendAuditLog({
      userId: req.user!.id,
      username: req.user!.username,
      modul: 'PEMBELIAN',
      aksi: 'TAMBAH',
      recordId: created.no_bukti,
      dataBaru: { no_bukti: created.no_bukti, total: created.total, status: created.status },
      ipAddress: req.ip,
    });
    res.status(201).json(created);
  } catch (err) {
    handleErr(res, err);
  }
});

transaksiRouter.put('/pembelian/:id', requireSuperadmin, async (req: AuthRequest, res) => {
  try {
    const id = parseId(String(req.params.id));
    const parsed = pembelianSchema.parse(req.body);
    const updated = await updatePembelian(id, parsed, req.user!.id);
    await appendAuditLog({
      userId: req.user!.id,
      username: req.user!.username,
      modul: 'PEMBELIAN',
      aksi: 'UBAH',
      recordId: updated.no_bukti,
      dataBaru: { no_bukti: updated.no_bukti, total: updated.total, status: updated.status },
      ipAddress: req.ip,
    });
    res.json(updated);
  } catch (err) {
    handleErr(res, err);
  }
});

transaksiRouter.post('/pembelian/:id/post', requirePermission('PEMBELIAN', 'ubah'), async (req: AuthRequest, res) => {
  try {
    const id = parseId(String(req.params.id));
    await postPembelianDraft(id, req.user!.id);
    await appendAuditLog({
      userId: req.user!.id,
      username: req.user!.username,
      modul: 'PEMBELIAN',
      aksi: 'UBAH',
      recordId: String(id),
      dataBaru: { status: 'POSTED' },
      ipAddress: req.ip,
    });
    res.json({ ok: true });
  } catch (err) {
    handleErr(res, err);
  }
});

transaksiRouter.post('/pembelian/:id/batal', requirePermission('PEMBELIAN', 'hapus'), async (req: AuthRequest, res) => {
  try {
    const id = parseId(String(req.params.id));
    const { alasan } = cancelReasonSchema.parse(req.body);
    await cancelPembelian(id, alasan, req.user!.id);
    await appendAuditLog({
      userId: req.user!.id,
      username: req.user!.username,
      modul: 'PEMBELIAN',
      aksi: 'HAPUS',
      recordId: String(id),
      dataBaru: { alasan_batal: alasan },
      ipAddress: req.ip,
    });
    res.json({ ok: true });
  } catch (err) {
    handleErr(res, err);
  }
});

export const returBeliSchema = z.object({
  tanggal: z.string().min(8),
  beli_id: zNullablePosId().default(null),
  supplier_id: zPosId('Supplier harus valid'),
  gudang_id: zPosId('Gudang harus valid'),
  keterangan: z.string().max(500).default(''),
  items: z
    .array(
      z.object({
        barang_id: zPosId('Barang harus valid'),
        satuan_id: zPosId('Satuan harus valid'),
        qty: zPosNum('Qty retur harus > 0'),
        harga_satuan: zNonNegNum('Harga satuan minimal 0'),
      })
    )
    .min(1, 'Minimal 1 barang diretur'),
});

transaksiRouter.get('/retur-beli', requirePermission('PEMBELIAN', 'lihat'), async (_req, res) => {
  try {
    res.json({ items: await listReturBeli() });
  } catch (err) {
    handleErr(res, err);
  }
});

transaksiRouter.post('/retur-beli', requirePermission('PEMBELIAN', 'tambah'), async (req: AuthRequest, res) => {
  try {
    const parsed = returBeliSchema.parse(req.body);
    const created = await createReturBeli(parsed, req.user!.id);
    await appendAuditLog({
      userId: req.user!.id,
      username: req.user!.username,
      modul: 'RETUR_BELI',
      aksi: 'TAMBAH',
      recordId: created.no_bukti,
      dataBaru: { no_bukti: created.no_bukti, total: created.total },
      ipAddress: req.ip,
    });
    res.status(201).json(created);
  } catch (err) {
    handleErr(res, err);
  }
});

transaksiRouter.get('/hutang-terbuka', requirePermission('PEMBELIAN', 'lihat'), async (req, res) => {
  try {
    const supplierId = req.query.supplierId ? Number(req.query.supplierId) : undefined;
    res.json({ items: await listHutangTerbuka(supplierId) });
  } catch (err) {
    handleErr(res, err);
  }
});

transaksiRouter.get('/bayar-hutang', requirePermission('PEMBELIAN', 'lihat'), async (_req, res) => {
  try {
    res.json({ items: await listBayarHutang() });
  } catch (err) {
    handleErr(res, err);
  }
});

export const bayarHutangSchema = z.object({
  tanggal: z.string().min(8),
  supplier_id: zPosId('Supplier harus valid'),
  coa_kas_bank_id: zNullablePosId('Akun kas/bank harus valid').default(null),
  keterangan: z.string().max(500).default(''),
  alokasi: z
    .array(
      z.object({
        beli_id: zPosId('ID pembelian harus valid'),
        jumlah_bayar: zPosNum('Jumlah bayar harus > 0'),
      })
    )
    .min(1, 'Minimal pilih 1 faktur hutang'),
});

transaksiRouter.post('/bayar-hutang', requirePermission('PEMBELIAN', 'tambah'), async (req: AuthRequest, res) => {
  try {
    const parsed = bayarHutangSchema.parse(req.body);
    const created = await createBayarHutang(parsed, req.user!.id);
    await appendAuditLog({
      userId: req.user!.id,
      username: req.user!.username,
      modul: 'BAYAR_HUTANG',
      aksi: 'TAMBAH',
      recordId: created.no_bukti,
      dataBaru: { no_bukti: created.no_bukti, total_bayar: created.total_bayar },
      ipAddress: req.ip,
    });
    res.status(201).json(created);
  } catch (err) {
    handleErr(res, err);
  }
});

// ============================================================================
// PERSEDIAAN: MUTASI GUDANG, STOK OPNAME & KARTU STOK
// ============================================================================

transaksiRouter.get('/mutasi', requirePermission('PERSEDIAAN', 'lihat'), async (_req, res) => {
  try {
    res.json({ items: await listMutasi() });
  } catch (err) {
    handleErr(res, err);
  }
});

export const mutasiSchema = z.object({
  tanggal: z.string().min(8),
  gudang_asal_id: zPosId('Gudang asal harus valid'),
  gudang_tujuan_id: zPosId('Gudang tujuan harus valid'),
  keterangan: z.string().max(500).default(''),
  items: z
    .array(
      z.object({
        barang_id: zPosId('Barang harus valid'),
        satuan_id: zPosId('Satuan harus valid'),
        qty: zPosNum('Qty mutasi harus > 0'),
      })
    )
    .min(1, 'Minimal 1 barang dimutasi'),
});

transaksiRouter.post('/mutasi', requirePermission('PERSEDIAAN', 'tambah'), async (req: AuthRequest, res) => {
  try {
    const parsed = mutasiSchema.parse(req.body);
    const created = await createMutasi(parsed, req.user!.id);
    await appendAuditLog({
      userId: req.user!.id,
      username: req.user!.username,
      modul: 'MUTASI_GUDANG',
      aksi: 'TAMBAH',
      recordId: created.no_bukti,
      dataBaru: { no_bukti: created.no_bukti },
      ipAddress: req.ip,
    });
    res.status(201).json(created);
  } catch (err) {
    handleErr(res, err);
  }
});

transaksiRouter.get('/opname', requireOpnamePermission('lihat'), async (req, res) => {
  try {
    const tglMulai = typeof req.query.tglMulai === 'string' && req.query.tglMulai ? req.query.tglMulai : undefined;
    const tglSelesai = typeof req.query.tglSelesai === 'string' && req.query.tglSelesai ? req.query.tglSelesai : undefined;
    const gudangId = req.query.gudangId ? Number(req.query.gudangId) : undefined;
    const kategoriId = req.query.kategoriId ? Number(req.query.kategoriId) : undefined;
    const status = typeof req.query.status === 'string' && req.query.status ? req.query.status : undefined;
    res.json({ items: await listOpname({ tglMulai, tglSelesai, gudangId, kategoriId, status }) });
  } catch (err) {
    handleErr(res, err);
  }
});

transaksiRouter.get('/opname/items-by-kategori', requireOpnamePermission('lihat'), async (req, res) => {
  try {
    const gudangId = Number(req.query.gudangId);
    const kategoriId = Number(req.query.kategoriId);
    if (!Number.isInteger(gudangId) || gudangId <= 0) {
      res.status(400).json({ error: 'Gudang tidak valid.' });
      return;
    }
    if (!Number.isInteger(kategoriId) || kategoriId <= 0) {
      res.status(400).json({ error: 'Kategori tidak valid.' });
      return;
    }
    res.json({ items: await getOpnameItemsByKategori(gudangId, kategoriId) });
  } catch (err) {
    handleErr(res, err);
  }
});

export const opnameLineSchema = z.object({
  barang_id: zPosId('Barang harus valid'),
  stok_fisik: z.preprocess(
    (v) => (v === null ? null : zNonNegNum('Stok fisik tidak boleh negatif').safeParse(v).success ? Number(v) : v),
    z.number().min(0, 'Stok fisik tidak boleh negatif').nullable()
  ),
  sudah_dihitung: z.boolean().optional(),
  snapshot_stok_sistem: zNum().nullable().optional(),
  keterangan: z.string().max(300).default(''),
});

export const opnameSchema = z.object({
  tanggal: z.string().min(8),
  gudang_id: zPosId('Gudang harus valid'),
  kategori_id: zNullablePosId('Kategori harus valid').optional().default(null),
  jenis: z.enum(['OPNAME', 'PENYESUAIAN']).default('OPNAME'),
  status: z.enum(['DRAFT', 'POSTED']).default('POSTED'),
  hitung_buta: z.boolean().default(false),
  force_stok_berubah: z.boolean().default(false),
  keterangan: z.string().max(500).default(''),
  items: z.array(opnameLineSchema).min(1, 'Minimal 1 barang dalam dokumen stok opname'),
});

transaksiRouter.post('/opname', requireOpnamePermission('tambah'), async (req: AuthRequest, res) => {
  try {
    const parsed = opnameSchema.parse(req.body);
    const created = await createOpname(parsed, req.user!.id);
    await appendAuditLog({
      userId: req.user!.id,
      username: req.user!.username,
      modul: 'OPNAME_STOK',
      aksi: 'TAMBAH',
      recordId: created.no_bukti,
      dataBaru: {
        no_bukti: created.no_bukti,
        jenis: created.jenis,
        status: created.status,
        kategori_id: created.kategori_id,
      },
      ipAddress: req.ip,
    });
    res.status(201).json(created);
  } catch (err) {
    handleErr(res, err);
  }
});

transaksiRouter.put('/opname/:id', requireOpnamePermission('ubah'), async (req: AuthRequest, res) => {
  try {
    const id = parseId(String(req.params.id));
    const parsed = opnameSchema.parse({ ...req.body, status: 'DRAFT' });
    const updated = await updateOpnameDraft(id, parsed);
    await appendAuditLog({
      userId: req.user!.id,
      username: req.user!.username,
      modul: 'OPNAME_STOK',
      aksi: 'UBAH',
      recordId: updated.no_bukti,
      dataBaru: {
        no_bukti: updated.no_bukti,
        status: updated.status,
        kategori_id: updated.kategori_id,
      },
      ipAddress: req.ip,
    });
    res.json(updated);
  } catch (err) {
    handleErr(res, err);
  }
});

export const opnamePostDraftSchema = z
  .object({
    tanggal: z.string().min(8).optional(),
    gudang_id: zPosId('Gudang harus valid').optional(),
    kategori_id: zNullablePosId('Kategori harus valid').optional(),
    hitung_buta: z.boolean().optional(),
    force_stok_berubah: z.boolean().optional().default(false),
    keterangan: z.string().max(500).optional(),
    items: z.array(opnameLineSchema).optional(),
  })
  .optional();

transaksiRouter.post('/opname/:id/posting', requireOpnamePermission(['tambah', 'ubah']), async (req: AuthRequest, res) => {
  try {
    const id = parseId(String(req.params.id));
    const parsed = opnamePostDraftSchema.parse(req.body && Object.keys(req.body).length > 0 ? req.body : undefined);
    const posted = await postOpnameDraft(id, parsed ?? null, req.user!.id);
    await appendAuditLog({
      userId: req.user!.id,
      username: req.user!.username,
      modul: 'OPNAME_STOK',
      aksi: 'UBAH',
      recordId: posted.no_bukti,
      dataBaru: { no_bukti: posted.no_bukti, status: posted.status, action: 'POSTING' },
      ipAddress: req.ip,
    });
    res.json(posted);
  } catch (err) {
    handleErr(res, err);
  }
});

transaksiRouter.post('/opname/:id/batal', requireOpnamePermission('hapus'), async (req: AuthRequest, res) => {
  try {
    const id = parseId(String(req.params.id));
    const { alasan } = cancelReasonSchema.parse(req.body);
    await cancelOpname(id, alasan, req.user!.id);
    await appendAuditLog({
      userId: req.user!.id,
      username: req.user!.username,
      modul: 'OPNAME_STOK',
      aksi: 'HAPUS',
      recordId: String(id),
      dataBaru: { alasan_batal: alasan },
      ipAddress: req.ip,
    });
    res.json({ ok: true });
  } catch (err) {
    handleErr(res, err);
  }
});

transaksiRouter.get('/kartu-stok', requirePermission('PERSEDIAAN', 'lihat'), async (req, res) => {
  try {
    const barangId = req.query.barangId ? Number(req.query.barangId) : undefined;
    const gudangId = req.query.gudangId ? Number(req.query.gudangId) : undefined;
    const limit = req.query.limit ? Number(req.query.limit) : 120;
    res.json({ items: await listKartuStok({ barangId, gudangId, limit }) });
  } catch (err) {
    handleErr(res, err);
  }
});

// ============================================================================
// KAS MASUK/KELUAR, JURNAL UMUM & TUTUP BUKU
// ============================================================================

transaksiRouter.get('/kas', requirePermission('KAS_JURNAL', 'lihat'), async (_req, res) => {
  try {
    res.json({ items: await listKas() });
  } catch (err) {
    handleErr(res, err);
  }
});

export const kasSchema = z.object({
  tanggal: z.string().min(8),
  jenis: z.enum(['MASUK', 'KELUAR']),
  coa_kas_id: zPosId('Akun kas harus valid'),
  coa_lawan_id: zPosId('Akun lawan harus valid'),
  nominal: zPosNum('Nominal harus > 0'),
  status: z.enum(['DRAFT', 'POSTED']).default('POSTED'),
  keterangan: z.string().max(500).default(''),
});

transaksiRouter.post('/kas', requirePermission('KAS_JURNAL', 'tambah'), async (req: AuthRequest, res) => {
  try {
    const parsed = kasSchema.parse(req.body);
    const created = await createKas(parsed, req.user!.id);
    await appendAuditLog({
      userId: req.user!.id,
      username: req.user!.username,
      modul: 'KAS',
      aksi: 'TAMBAH',
      recordId: created.no_bukti,
      dataBaru: { no_bukti: created.no_bukti, jenis: created.jenis, nominal: created.nominal },
      ipAddress: req.ip,
    });
    res.status(201).json(created);
  } catch (err) {
    handleErr(res, err);
  }
});

transaksiRouter.post('/kas/:id/batal', requirePermission('KAS_JURNAL', 'hapus'), async (req: AuthRequest, res) => {
  try {
    const id = parseId(String(req.params.id));
    const { alasan } = cancelReasonSchema.parse(req.body);
    await cancelKas(id, alasan, req.user!.id);
    await appendAuditLog({
      userId: req.user!.id,
      username: req.user!.username,
      modul: 'KAS',
      aksi: 'HAPUS',
      recordId: String(id),
      dataBaru: { alasan_batal: alasan },
      ipAddress: req.ip,
    });
    res.json({ ok: true });
  } catch (err) {
    handleErr(res, err);
  }
});

transaksiRouter.get('/jurnal', requirePermission('KAS_JURNAL', 'lihat'), async (_req, res) => {
  try {
    res.json({ items: await listJurnal() });
  } catch (err) {
    handleErr(res, err);
  }
});

export const jurnalSchema = z.object({
  tanggal: z.string().min(8),
  keterangan: z.string().trim().min(1, 'Keterangan jurnal wajib diisi').max(500),
  lines: z
    .array(
      z.object({
        coa_id: zPosId('Akun COA harus valid'),
        debet: zNonNegNum('Debet minimal 0'),
        kredit: zNonNegNum('Kredit minimal 0'),
        keterangan: z.string().max(300).default(''),
      })
    )
    .min(2, 'Minimal 2 baris jurnal (debet & kredit)'),
});

transaksiRouter.post('/jurnal', requirePermission('KAS_JURNAL', 'tambah'), async (req: AuthRequest, res) => {
  try {
    const parsed = jurnalSchema.parse(req.body);
    const created = await createJurnalUmum(parsed, req.user!.id);
    await appendAuditLog({
      userId: req.user!.id,
      username: req.user!.username,
      modul: 'JURNAL_UMUM',
      aksi: 'TAMBAH',
      recordId: created.no_bukti,
      dataBaru: { no_bukti: created.no_bukti, total_debet: created.total_debet },
      ipAddress: req.ip,
    });
    res.status(201).json(created);
  } catch (err) {
    handleErr(res, err);
  }
});

transaksiRouter.post('/jurnal/:id/balik', requirePermission('KAS_JURNAL', 'hapus'), async (req: AuthRequest, res) => {
  try {
    const id = parseId(String(req.params.id));
    const { alasan } = cancelReasonSchema.parse(req.body);
    await reverseJurnal(id, alasan, req.user!.id);
    await appendAuditLog({
      userId: req.user!.id,
      username: req.user!.username,
      modul: 'JURNAL_UMUM',
      aksi: 'HAPUS',
      recordId: String(id),
      dataBaru: { alasan },
      ipAddress: req.ip,
    });
    res.json({ ok: true });
  } catch (err) {
    handleErr(res, err);
  }
});

transaksiRouter.get('/tutup-buku', requirePermission('KAS_JURNAL', 'lihat'), async (_req, res) => {
  try {
    res.json(await getTutupBukuStatus());
  } catch (err) {
    handleErr(res, err);
  }
});

transaksiRouter.post('/tutup-buku', requirePermission('KAS_JURNAL', 'tambah'), async (req: AuthRequest, res) => {
  try {
    const body = z
      .object({
        periode_sampai: z.string().min(8),
        catatan: z.string().max(500).default(''),
      })
      .parse(req.body);
    const result = await tutupBukuPeriode(body.periode_sampai, body.catatan, req.user!.id);
    await appendAuditLog({
      userId: req.user!.id,
      username: req.user!.username,
      modul: 'TUTUP_BUKU',
      aksi: 'TUTUP_BUKU',
      recordId: result.tgl_tutup_buku_terakhir,
      dataBaru: result,
      ipAddress: req.ip,
    });
    res.json(result);
  } catch (err) {
    handleErr(res, err);
  }
});

transaksiRouter.post('/tutup-buku/buka-ulang', requirePermission('KAS_JURNAL', 'buka_ulang'), async (req: AuthRequest, res) => {
  try {
    const { alasan } = cancelReasonSchema.parse(req.body);
    const result = await bukaUlangPeriode(alasan, req.user!.id);
    await appendAuditLog({
      userId: req.user!.id,
      username: req.user!.username,
      modul: 'TUTUP_BUKU',
      aksi: 'BUKA_ULANG',
      recordId: result.tgl_tutup_buku_terakhir || 'TERBUKA',
      dataBaru: { alasan, ...result },
      ipAddress: req.ip,
    });
    res.json(result);
  } catch (err) {
    handleErr(res, err);
  }
});
