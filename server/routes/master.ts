import { Router } from 'express';
import { z } from 'zod';
import {
  applyBarangPrices,
  createBarangCepatBatch,
  deleteBarang,
  deleteCoa,
  deleteGudang,
  deleteKaryawan,
  deletePelanggan,
  deleteSatuan,
  deleteSupplier,
  deleteTermin,
  deleteKategori,
  getMasterBootstrap,
  getNextBarangKodeSuggestion,
  getUserPermissionsMap,
  listBarang,
  listKaryawan,
  listPelanggan,
  listSupplier,
  undoBarangCepat,
  updateBarangCepat,
  upsertBarang,
  upsertCoa,
  upsertGudang,
  upsertKaryawan,
  upsertKategori,
  upsertPelanggan,
  upsertSatuan,
  upsertSupplier,
  upsertTermin,
} from '../db/masterRepo.ts';
import { appendAuditLog, getSettings } from '../db/repository.ts';
import { requireAnyPermission, requireAuth, requirePermission, type AuthRequest } from '../middleware/auth.ts';
import { encodeKodeModal, isValidSupplierKode } from '../../shared/kodeModal.ts';
import {
  formatZodError,
  zInt,
  zNonNegNum,
  zNullableInt,
  zNullablePosId,
  zNum,
  zPercentNum,
  zPosId,
  zPosNum,
} from './zodHelpers.ts';

export const masterRouter = Router();
masterRouter.use(requireAuth);

function parseId(raw: string): number {
  const n = Number(raw);
  if (!Number.isInteger(n) || n <= 0) throw new Error('ID tidak valid.');
  return n;
}

function handleErr(res: import('express').Response, err: unknown) {
  if (err instanceof z.ZodError) {
    res.status(400).json({ error: formatZodError(err, 'Input tidak valid.') });
    return;
  }
  const msg = err instanceof Error ? err.message : 'Terjadi kesalahan server.';
  res.status(400).json({ error: msg });
}

// Bootstrap all reference tables
masterRouter.get('/bootstrap', async (_req, res) => {
  try {
    const data = await getMasterBootstrap();
    res.json(data);
  } catch (err) {
    handleErr(res, err);
  }
});

// ============================================================================
// KATEGORI
// ============================================================================
const kategoriSchema = z.object({
  kode: z.string().trim().min(1, 'Kode wajib diisi').max(30),
  nama: z.string().trim().min(1, 'Nama kategori wajib diisi').max(100),
  deskripsi: z.string().max(500).default(''),
  aktif: z.boolean().default(true),
});

masterRouter.post('/kategori', requirePermission('KATEGORI_SATUAN', 'tambah'), async (req: AuthRequest, res) => {
  try {
    const parsed = kategoriSchema.parse(req.body);
    const created = await upsertKategori(null, parsed);
    await appendAuditLog({ userId: req.user!.id, username: req.user!.username, modul: 'KATEGORI', aksi: 'TAMBAH', recordId: String(created.id), dataBaru: created, ipAddress: req.ip });
    res.status(201).json(created);
  } catch (err) {
    handleErr(res, err);
  }
});

masterRouter.put('/kategori/:id', requirePermission('KATEGORI_SATUAN', 'ubah'), async (req: AuthRequest, res) => {
  try {
    const id = parseId(String(req.params.id));
    const parsed = kategoriSchema.parse(req.body);
    const updated = await upsertKategori(id, parsed);
    await appendAuditLog({ userId: req.user!.id, username: req.user!.username, modul: 'KATEGORI', aksi: 'UBAH', recordId: String(id), dataBaru: updated, ipAddress: req.ip });
    res.json(updated);
  } catch (err) {
    handleErr(res, err);
  }
});

masterRouter.delete('/kategori/:id', requirePermission('KATEGORI_SATUAN', 'hapus'), async (req: AuthRequest, res) => {
  try {
    const id = parseId(String(req.params.id));
    await deleteKategori(id);
    await appendAuditLog({ userId: req.user!.id, username: req.user!.username, modul: 'KATEGORI', aksi: 'HAPUS', recordId: String(id), ipAddress: req.ip });
    res.json({ ok: true });
  } catch (err) {
    handleErr(res, err);
  }
});

// ============================================================================
// SATUAN
// ============================================================================
const satuanSchema = z.object({
  kode: z.string().trim().min(1, 'Kode satuan wajib diisi').max(20),
  nama: z.string().trim().min(1, 'Nama satuan wajib diisi').max(60),
  aktif: z.boolean().default(true),
});

masterRouter.post('/satuan', requirePermission('KATEGORI_SATUAN', 'tambah'), async (req: AuthRequest, res) => {
  try {
    const parsed = satuanSchema.parse(req.body);
    const created = await upsertSatuan(null, parsed);
    await appendAuditLog({ userId: req.user!.id, username: req.user!.username, modul: 'SATUAN', aksi: 'TAMBAH', recordId: String(created.id), dataBaru: created, ipAddress: req.ip });
    res.status(201).json(created);
  } catch (err) {
    handleErr(res, err);
  }
});

masterRouter.put('/satuan/:id', requirePermission('KATEGORI_SATUAN', 'ubah'), async (req: AuthRequest, res) => {
  try {
    const id = parseId(String(req.params.id));
    const parsed = satuanSchema.parse(req.body);
    const updated = await upsertSatuan(id, parsed);
    await appendAuditLog({ userId: req.user!.id, username: req.user!.username, modul: 'SATUAN', aksi: 'UBAH', recordId: String(id), dataBaru: updated, ipAddress: req.ip });
    res.json(updated);
  } catch (err) {
    handleErr(res, err);
  }
});

masterRouter.delete('/satuan/:id', requirePermission('KATEGORI_SATUAN', 'hapus'), async (req: AuthRequest, res) => {
  try {
    const id = parseId(String(req.params.id));
    await deleteSatuan(id);
    await appendAuditLog({ userId: req.user!.id, username: req.user!.username, modul: 'SATUAN', aksi: 'HAPUS', recordId: String(id), ipAddress: req.ip });
    res.json({ ok: true });
  } catch (err) {
    handleErr(res, err);
  }
});

// ============================================================================
// GUDANG
// ============================================================================
const gudangSchema = z.object({
  kode: z.string().trim().min(1, 'Kode gudang wajib diisi').max(20),
  nama: z.string().trim().min(1, 'Nama gudang wajib diisi').max(100),
  alamat: z.string().max(500).default(''),
  penanggung_jawab: z.string().max(100).default(''),
  aktif: z.boolean().default(true),
});

masterRouter.post('/gudang', requirePermission('GUDANG_TERMIN', 'tambah'), async (req: AuthRequest, res) => {
  try {
    const parsed = gudangSchema.parse(req.body);
    const created = await upsertGudang(null, parsed);
    await appendAuditLog({ userId: req.user!.id, username: req.user!.username, modul: 'GUDANG', aksi: 'TAMBAH', recordId: String(created.id), dataBaru: created, ipAddress: req.ip });
    res.status(201).json(created);
  } catch (err) {
    handleErr(res, err);
  }
});

masterRouter.put('/gudang/:id', requirePermission('GUDANG_TERMIN', 'ubah'), async (req: AuthRequest, res) => {
  try {
    const id = parseId(String(req.params.id));
    const parsed = gudangSchema.parse(req.body);
    const updated = await upsertGudang(id, parsed);
    await appendAuditLog({ userId: req.user!.id, username: req.user!.username, modul: 'GUDANG', aksi: 'UBAH', recordId: String(id), dataBaru: updated, ipAddress: req.ip });
    res.json(updated);
  } catch (err) {
    handleErr(res, err);
  }
});

masterRouter.delete('/gudang/:id', requirePermission('GUDANG_TERMIN', 'hapus'), async (req: AuthRequest, res) => {
  try {
    const id = parseId(String(req.params.id));
    await deleteGudang(id);
    await appendAuditLog({ userId: req.user!.id, username: req.user!.username, modul: 'GUDANG', aksi: 'HAPUS', recordId: String(id), ipAddress: req.ip });
    res.json({ ok: true });
  } catch (err) {
    handleErr(res, err);
  }
});

// ============================================================================
// TERMIN
// ============================================================================
const terminSchema = z.object({
  kode: z.string().trim().min(1, 'Kode termin wajib diisi').max(20),
  nama: z.string().trim().min(1, 'Nama termin wajib diisi').max(80),
  jumlah_hari: zInt(0, 'Jumlah hari minimal 0'),
  aktif: z.boolean().default(true),
});

masterRouter.post('/termin', requirePermission('GUDANG_TERMIN', 'tambah'), async (req: AuthRequest, res) => {
  try {
    const parsed = terminSchema.parse(req.body);
    const created = await upsertTermin(null, parsed);
    await appendAuditLog({ userId: req.user!.id, username: req.user!.username, modul: 'TERMIN', aksi: 'TAMBAH', recordId: String(created.id), dataBaru: created, ipAddress: req.ip });
    res.status(201).json(created);
  } catch (err) {
    handleErr(res, err);
  }
});

masterRouter.put('/termin/:id', requirePermission('GUDANG_TERMIN', 'ubah'), async (req: AuthRequest, res) => {
  try {
    const id = parseId(String(req.params.id));
    const parsed = terminSchema.parse(req.body);
    const updated = await upsertTermin(id, parsed);
    await appendAuditLog({ userId: req.user!.id, username: req.user!.username, modul: 'TERMIN', aksi: 'UBAH', recordId: String(id), dataBaru: updated, ipAddress: req.ip });
    res.json(updated);
  } catch (err) {
    handleErr(res, err);
  }
});

masterRouter.delete('/termin/:id', requirePermission('GUDANG_TERMIN', 'hapus'), async (req: AuthRequest, res) => {
  try {
    const id = parseId(String(req.params.id));
    await deleteTermin(id);
    await appendAuditLog({ userId: req.user!.id, username: req.user!.username, modul: 'TERMIN', aksi: 'HAPUS', recordId: String(id), ipAddress: req.ip });
    res.json({ ok: true });
  } catch (err) {
    handleErr(res, err);
  }
});

// ============================================================================
// COA (CHART OF ACCOUNTS)
// ============================================================================
const coaSchema = z.object({
  kode: z.string().trim().min(1, 'Kode akun wajib diisi').max(30),
  nama: z.string().trim().min(1, 'Nama akun wajib diisi').max(120),
  tipe: z.enum(['ASET', 'KEWAJIBAN', 'MODAL', 'PENDAPATAN', 'HPP', 'BEBAN']),
  parent_id: zNullableInt().default(null),
  saldo_normal: z.enum(['DEBET', 'KREDIT']),
  is_header: z.boolean().default(false),
  aktif: z.boolean().default(true),
});

masterRouter.post('/coa', requirePermission('COA', 'tambah'), async (req: AuthRequest, res) => {
  try {
    const parsed = coaSchema.parse(req.body);
    const created = await upsertCoa(null, parsed);
    await appendAuditLog({ userId: req.user!.id, username: req.user!.username, modul: 'COA', aksi: 'TAMBAH', recordId: String(created.id), dataBaru: created, ipAddress: req.ip });
    res.status(201).json(created);
  } catch (err) {
    handleErr(res, err);
  }
});

masterRouter.put('/coa/:id', requirePermission('COA', 'ubah'), async (req: AuthRequest, res) => {
  try {
    const id = parseId(String(req.params.id));
    const parsed = coaSchema.parse(req.body);
    const updated = await upsertCoa(id, parsed);
    await appendAuditLog({ userId: req.user!.id, username: req.user!.username, modul: 'COA', aksi: 'UBAH', recordId: String(id), dataBaru: updated, ipAddress: req.ip });
    res.json(updated);
  } catch (err) {
    handleErr(res, err);
  }
});

masterRouter.delete('/coa/:id', requirePermission('COA', 'hapus'), async (req: AuthRequest, res) => {
  try {
    const id = parseId(String(req.params.id));
    await deleteCoa(id);
    await appendAuditLog({ userId: req.user!.id, username: req.user!.username, modul: 'COA', aksi: 'HAPUS', recordId: String(id), ipAddress: req.ip });
    res.json({ ok: true });
  } catch (err) {
    handleErr(res, err);
  }
});

// ============================================================================
// SUPPLIER, PELANGGAN, KARYAWAN
// ============================================================================
const supplierSchema = z.object({
  kode: z
    .string()
    .trim()
    .transform((s) => s.toUpperCase())
    .refine((s) => isValidSupplierKode(s), 'Kode supplier harus tepat 3–4 huruf besar (A–Z), mis. ABC atau MJA.'),
  nama: z.string().trim().min(1, 'Nama supplier wajib diisi').max(160),
  kontak: z.string().max(100).default(''),
  telepon: z.string().max(50).default(''),
  email: z.string().max(120).default(''),
  alamat: z.string().max(500).default(''),
  npwp: z.string().max(50).default(''),
  termin_id: zNullableInt().default(null),
  saldo_awal_hutang: zNonNegNum('Saldo awal hutang minimal 0').default(0),
  aktif: z.boolean().default(true),
});

masterRouter.get(
  '/supplier',
  requireAnyPermission(['SUPPLIER', 'BARANG_CEPAT', 'PEMBELIAN', 'BARANG', 'LAPORAN', 'PERSEDIAAN'], 'lihat'),
  async (_req, res) => {
    try {
      res.json({ items: await listSupplier() });
    } catch (err) {
      handleErr(res, err);
    }
  }
);

masterRouter.post('/supplier', requirePermission('SUPPLIER', 'tambah'), async (req: AuthRequest, res) => {
  try {
    const parsed = supplierSchema.parse(req.body);
    const created = await upsertSupplier(null, parsed);
    await appendAuditLog({ userId: req.user!.id, username: req.user!.username, modul: 'SUPPLIER', aksi: 'TAMBAH', recordId: String(created.id), dataBaru: created, ipAddress: req.ip });
    res.status(201).json(created);
  } catch (err) {
    handleErr(res, err);
  }
});

masterRouter.put('/supplier/:id', requirePermission('SUPPLIER', 'ubah'), async (req: AuthRequest, res) => {
  try {
    const id = parseId(String(req.params.id));
    const parsed = supplierSchema.parse(req.body);
    const updated = await upsertSupplier(id, parsed);
    await appendAuditLog({ userId: req.user!.id, username: req.user!.username, modul: 'SUPPLIER', aksi: 'UBAH', recordId: String(id), dataBaru: updated, ipAddress: req.ip });
    res.json(updated);
  } catch (err) {
    handleErr(res, err);
  }
});

masterRouter.delete('/supplier/:id', requirePermission('SUPPLIER', 'hapus'), async (req: AuthRequest, res) => {
  try {
    const id = parseId(String(req.params.id));
    await deleteSupplier(id);
    await appendAuditLog({ userId: req.user!.id, username: req.user!.username, modul: 'SUPPLIER', aksi: 'HAPUS', recordId: String(id), ipAddress: req.ip });
    res.json({ ok: true });
  } catch (err) {
    handleErr(res, err);
  }
});

const pelangganSchema = z.object({
  kode: z.string().trim().min(1, 'Kode pelanggan wajib diisi').max(40),
  nama: z.string().trim().min(1, 'Nama pelanggan wajib diisi').max(160),
  kontak: z.string().max(100).default(''),
  telepon: z.string().max(50).default(''),
  email: z.string().max(120).default(''),
  alamat: z.string().max(500).default(''),
  level_harga: z.enum(['UMUM', 'GROSIR', 'MEMBER']).default('UMUM'),
  limit_kredit: zNonNegNum('Limit kredit minimal 0').default(0),
  saldo_awal_piutang: zNonNegNum('Saldo awal piutang minimal 0').default(0),
  termin_id: zNullableInt().default(null),
  aktif: z.boolean().default(true),
});

masterRouter.get(
  '/pelanggan',
  requireAnyPermission(['PELANGGAN', 'PENJUALAN', 'LAPORAN'], 'lihat'),
  async (_req, res) => {
    try {
      res.json({ items: await listPelanggan() });
    } catch (err) {
      handleErr(res, err);
    }
  }
);

masterRouter.post('/pelanggan', requirePermission('PELANGGAN', 'tambah'), async (req: AuthRequest, res) => {
  try {
    const parsed = pelangganSchema.parse(req.body);
    const created = await upsertPelanggan(null, parsed);
    await appendAuditLog({ userId: req.user!.id, username: req.user!.username, modul: 'PELANGGAN', aksi: 'TAMBAH', recordId: String(created.id), dataBaru: created, ipAddress: req.ip });
    res.status(201).json(created);
  } catch (err) {
    handleErr(res, err);
  }
});

masterRouter.put('/pelanggan/:id', requirePermission('PELANGGAN', 'ubah'), async (req: AuthRequest, res) => {
  try {
    const id = parseId(String(req.params.id));
    const parsed = pelangganSchema.parse(req.body);
    const updated = await upsertPelanggan(id, parsed);
    await appendAuditLog({ userId: req.user!.id, username: req.user!.username, modul: 'PELANGGAN', aksi: 'UBAH', recordId: String(id), dataBaru: updated, ipAddress: req.ip });
    res.json(updated);
  } catch (err) {
    handleErr(res, err);
  }
});

masterRouter.delete('/pelanggan/:id', requirePermission('PELANGGAN', 'hapus'), async (req: AuthRequest, res) => {
  try {
    const id = parseId(String(req.params.id));
    await deletePelanggan(id);
    await appendAuditLog({ userId: req.user!.id, username: req.user!.username, modul: 'PELANGGAN', aksi: 'HAPUS', recordId: String(id), ipAddress: req.ip });
    res.json({ ok: true });
  } catch (err) {
    handleErr(res, err);
  }
});

const karyawanSchema = z.object({
  kode: z.string().trim().min(1, 'Kode karyawan wajib diisi').max(40),
  nama: z.string().trim().min(1, 'Nama karyawan wajib diisi').max(120),
  jabatan: z.string().max(80).default(''),
  telepon: z.string().max(50).default(''),
  email: z.string().max(120).default(''),
  alamat: z.string().max(500).default(''),
  komisi_persen: zPercentNum().default(0),
  aktif: z.boolean().default(true),
});

masterRouter.get(
  '/karyawan',
  requireAnyPermission(['KARYAWAN', 'PENJUALAN', 'PEMBELIAN', 'LAPORAN'], 'lihat'),
  async (_req, res) => {
    try {
      res.json({ items: await listKaryawan() });
    } catch (err) {
      handleErr(res, err);
    }
  }
);

masterRouter.post('/karyawan', requirePermission('KARYAWAN', 'tambah'), async (req: AuthRequest, res) => {
  try {
    const parsed = karyawanSchema.parse(req.body);
    const created = await upsertKaryawan(null, parsed);
    await appendAuditLog({ userId: req.user!.id, username: req.user!.username, modul: 'KARYAWAN', aksi: 'TAMBAH', recordId: String(created.id), dataBaru: created, ipAddress: req.ip });
    res.status(201).json(created);
  } catch (err) {
    handleErr(res, err);
  }
});

masterRouter.put('/karyawan/:id', requirePermission('KARYAWAN', 'ubah'), async (req: AuthRequest, res) => {
  try {
    const id = parseId(String(req.params.id));
    const parsed = karyawanSchema.parse(req.body);
    const updated = await upsertKaryawan(id, parsed);
    await appendAuditLog({ userId: req.user!.id, username: req.user!.username, modul: 'KARYAWAN', aksi: 'UBAH', recordId: String(id), dataBaru: updated, ipAddress: req.ip });
    res.json(updated);
  } catch (err) {
    handleErr(res, err);
  }
});

masterRouter.delete('/karyawan/:id', requirePermission('KARYAWAN', 'hapus'), async (req: AuthRequest, res) => {
  try {
    const id = parseId(String(req.params.id));
    await deleteKaryawan(id);
    await appendAuditLog({ userId: req.user!.id, username: req.user!.username, modul: 'KARYAWAN', aksi: 'HAPUS', recordId: String(id), ipAddress: req.ip });
    res.json({ ok: true });
  } catch (err) {
    handleErr(res, err);
  }
});

// ============================================================================
// BARANG & SIMULASI HARGA
// ============================================================================
const barangSatuanSchema = z.object({
  satuan_id: zPosId('Satuan harus valid'),
  faktor_konversi: zPosNum('Faktor konversi harus > 0'),
  barcode_satuan: z.string().max(80).default(''),
  harga_jual_level: zNonNegNum('Harga jual level minimal 0').default(0),
  is_default_jual: z.boolean().default(false),
  is_default_beli: z.boolean().default(false),
});

const barangSchema = z.object({
  kode: z.string().trim().min(1, 'Kode barang wajib diisi').max(50),
  barcode: z.string().max(80).default(''),
  nama: z.string().trim().min(1, 'Nama barang wajib diisi').max(200),
  kategori_id: zNullableInt().default(null),
  satuan_dasar_id: zPosId('Satuan dasar wajib dipilih'),
  gudang_default_id: zNullableInt().default(null),
  supplier_id: zNullableInt().optional().default(null),
  harga_beli: zNonNegNum('Harga beli minimal 0').nullable().optional().default(null),
  hpp_terakhir: zNonNegNum('HPP terakhir minimal 0').nullable().optional().default(null),
  harga_jual: zNonNegNum('Harga jual minimal 0'),
  harga_grosir: zNonNegNum('Harga grosir minimal 0').default(0),
  stok_awal: zNum().default(0),
  gudang_saldo_awal_id: zNullableInt().default(null),
  stok_minimum: zNonNegNum('Stok minimum minimal 0').default(0),
  boleh_minus: z.boolean().default(false),
  merek: z.string().max(120).nullable().optional().transform((v) => (v ?? '').trim()),
  deskripsi: z.string().max(1000).default(''),
  catatan: z.string().max(1000).default(''),
  info_tambahan: z.string().max(1000).default(''),
  kustom_json: z.record(z.string(), z.string().max(1000)).nullable().optional().transform((v) => v ?? {}),
  aktif: z.boolean().default(true),
  satuan_list: z.array(barangSatuanSchema).default([]),
});

masterRouter.get(
  '/barang',
  requireAnyPermission(['BARANG', 'BARANG_CEPAT', 'PENJUALAN', 'PEMBELIAN', 'PERSEDIAAN', 'LAPORAN'], 'lihat'),
  async (req: AuthRequest, res) => {
  try {
    const includeInactive = req.query.includeInactive === 'true';
    const [rawItems, settings, permMap] = await Promise.all([
      listBarang(includeInactive),
      getSettings(),
      req.user!.is_superadmin ? Promise.resolve(null) : getUserPermissionsMap(req.user!.id),
    ]);
    const canViewModalCost =
      req.user!.is_superadmin || Boolean(permMap?.get('LIHAT_HARGA_MODAL')?.bisa_lihat);
    const kmCfg = settings.kode_modal_config;

    const items = rawItems.map((b) => {
      const kodeModal = kmCfg.aktif ? encodeKodeModal(b.harga_beli, kmCfg) : '';
      const kodeHpp = kmCfg.aktif ? encodeKodeModal(b.hpp_terakhir, kmCfg) : '';
      if (!canViewModalCost && kmCfg.aktif) {
        return {
          ...b,
          harga_beli: null,
          hpp_terakhir: null,
          kode_modal: kodeModal,
          kode_hpp: kodeHpp,
        };
      }
      return {
        ...b,
        kode_modal: kodeModal,
        kode_hpp: kodeHpp,
      };
    });
    res.json({ items, canViewModalCost });
  } catch (err) {
    handleErr(res, err);
  }
});

masterRouter.get(
  '/barang/next-kode',
  requireAnyPermission(['BARANG', 'BARANG_CEPAT'], 'lihat'),
  async (req: AuthRequest, res) => {
    try {
      const pakaiAwalanParam = req.query.pakai_awalan;
      const prefixParam = req.query.prefix_kode;
      const override: { pakai_awalan?: boolean; prefix_kode?: string | null } = {};
      if (pakaiAwalanParam === 'true') override.pakai_awalan = true;
      else if (pakaiAwalanParam === 'false') override.pakai_awalan = false;
      if (typeof prefixParam === 'string') {
        override.prefix_kode = prefixParam;
      }
      const suggestion = await getNextBarangKodeSuggestion(override);
      res.json(suggestion);
    } catch (err) {
      handleErr(res, err);
    }
  }
);

masterRouter.post('/barang', requirePermission('BARANG', 'tambah'), async (req: AuthRequest, res) => {
  try {
    const parsed = barangSchema.parse(req.body);
    const created = await upsertBarang(
      null,
      {
        ...parsed,
        harga_beli: parsed.harga_beli ?? 0,
        hpp_terakhir: parsed.hpp_terakhir ?? parsed.harga_beli ?? 0,
      },
      req.user!.id
    );
    await appendAuditLog({ userId: req.user!.id, username: req.user!.username, modul: 'BARANG', aksi: 'TAMBAH', recordId: String(created.id), dataBaru: { kode: created.kode, nama: created.nama, harga_jual: created.harga_jual }, ipAddress: req.ip });
    res.status(201).json(created);
  } catch (err) {
    handleErr(res, err);
  }
});

masterRouter.put('/barang/:id', requirePermission('BARANG', 'ubah'), async (req: AuthRequest, res) => {
  try {
    const id = parseId(String(req.params.id));
    const parsed = barangSchema.parse(req.body);
    const allBefore = await listBarang(true);
    const before = allBefore.find((b) => b.id === id);
    const permMap = req.user!.is_superadmin ? null : await getUserPermissionsMap(req.user!.id);
    const canViewCost =
      req.user!.is_superadmin || Boolean(permMap?.get('LIHAT_HARGA_MODAL')?.bisa_lihat);
    const updated = await upsertBarang(
      id,
      {
        ...parsed,
        harga_beli:
          canViewCost && parsed.harga_beli !== null && parsed.harga_beli !== undefined
            ? parsed.harga_beli
            : (before?.harga_beli ?? 0),
        hpp_terakhir:
          canViewCost && parsed.hpp_terakhir !== null && parsed.hpp_terakhir !== undefined
            ? parsed.hpp_terakhir
            : (before?.hpp_terakhir ?? before?.harga_beli ?? 0),
      },
      req.user!.id
    );
    await appendAuditLog({
      userId: req.user!.id,
      username: req.user!.username,
      modul: 'BARANG',
      aksi: 'UBAH',
      recordId: String(id),
      dataLama: before ? { kode: before.kode, nama: before.nama, harga_jual: before.harga_jual } : null,
      dataBaru: { kode: updated.kode, nama: updated.nama, harga_jual: updated.harga_jual },
      ipAddress: req.ip,
    });
    res.json(updated);
  } catch (err) {
    handleErr(res, err);
  }
});

masterRouter.delete('/barang/:id', requirePermission('BARANG', 'hapus'), async (req: AuthRequest, res) => {
  try {
    const id = parseId(String(req.params.id));
    await deleteBarang(id);
    await appendAuditLog({ userId: req.user!.id, username: req.user!.username, modul: 'BARANG', aksi: 'HAPUS', recordId: String(id), ipAddress: req.ip });
    res.json({ ok: true });
  } catch (err) {
    handleErr(res, err);
  }
});

const applyPricesSchema = z.object({
  items: z
    .array(
      z.object({
        id: zPosId('ID barang harus valid'),
        harga_jual_baru: zNonNegNum('Harga jual tidak boleh negatif'),
      })
    )
    .min(1, 'Minimal 1 barang dipilih'),
  isUndo: z.boolean().optional(),
});

masterRouter.post('/barang/apply-prices', requirePermission('BARANG', 'ubah'), async (req: AuthRequest, res) => {
  try {
    const parsed = applyPricesSchema.parse(req.body);
    const result = await applyBarangPrices(
      parsed.items,
      { id: req.user!.id, username: req.user!.username },
      {
        perangkat: req.headers['user-agent']?.slice(0, 100) || 'Web',
        ipAddress: req.ip,
        isUndo: parsed.isUndo,
      }
    );
    res.json(result);
  } catch (err) {
    handleErr(res, err);
  }
});

// ============================================================================
// BARANG CEPAT (INPUT 4 FIELD)
// ============================================================================
const barangCepatRowSchema = z.object({
  nama: z.string().trim().min(1, 'Nama barang wajib diisi').max(200),
  harga_modal: zNonNegNum('Harga modal minimal 0'),
  stok: zNonNegNum('Stok awal tidak boleh negatif').nullable().optional(),
  kode_supplier: z.string().trim().max(10).nullable().optional(),
  supplier_nama_baru: z.string().trim().max(160).nullable().optional(),
  barcode: z.string().trim().max(80).optional(),
});

const barangCepatDefaultsSchema = z.object({
  pakai_awalan: z.boolean().optional(),
  prefix_kode: z.string().trim().max(15).optional(),
  margin_default: zNum(z.number().min(0).max(500)).optional(),
  pembulatan: zNum(z.number().int().min(0).max(10000)).optional(),
  gudang_id: zNullablePosId().optional(),
  kategori_id: zNullablePosId().optional(),
  satuan_id: zNullablePosId().optional(),
});

masterRouter.post('/barang-cepat', requirePermission('BARANG_CEPAT', 'tambah'), async (req: AuthRequest, res) => {
  try {
    const bodySchema = z.object({
      item: barangCepatRowSchema,
      defaults: barangCepatDefaultsSchema.optional(),
    });
    const parsed = bodySchema.parse(req.body);
    const result = await createBarangCepatBatch(
      [parsed.item],
      parsed.defaults || {},
      { id: req.user!.id, username: req.user!.username }
    );
    const created = result.items[0];
    await appendAuditLog({
      userId: req.user!.id,
      username: req.user!.username,
      modul: 'BARANG_CEPAT',
      aksi: 'TAMBAH',
      recordId: String(created.id),
      dataBaru: {
        kode: created.kode,
        nama: created.nama,
        harga_jual: created.harga_jual,
        stok: created.stok_total,
        supplier_kode: created.supplier_kode,
      },
      ipAddress: req.ip,
    });
    res.status(201).json({ item: created, createdSuppliers: result.createdSuppliers });
  } catch (err) {
    handleErr(res, err);
  }
});

masterRouter.post('/barang-cepat/batch', requirePermission('BARANG_CEPAT', 'tambah'), async (req: AuthRequest, res) => {
  try {
    const bodySchema = z.object({
      items: z.array(barangCepatRowSchema).min(1, 'Minimal 1 barang').max(200),
      defaults: barangCepatDefaultsSchema.optional(),
    });
    const parsed = bodySchema.parse(req.body);
    const result = await createBarangCepatBatch(
      parsed.items,
      parsed.defaults || {},
      { id: req.user!.id, username: req.user!.username }
    );
    await appendAuditLog({
      userId: req.user!.id,
      username: req.user!.username,
      modul: 'BARANG_CEPAT',
      aksi: 'TAMBAH',
      recordId: `BATCH-${result.items.length}`,
      dataBaru: {
        jumlah: result.items.length,
        kode_pertama: result.items[0]?.kode,
        kode_terakhir: result.items[result.items.length - 1]?.kode,
      },
      ipAddress: req.ip,
    });
    res.status(201).json(result);
  } catch (err) {
    handleErr(res, err);
  }
});

masterRouter.put('/barang-cepat/:id', requirePermission('BARANG_CEPAT', 'tambah'), async (req: AuthRequest, res) => {
  try {
    const id = parseId(String(req.params.id));
    const bodySchema = z.object({
      item: barangCepatRowSchema,
      defaults: barangCepatDefaultsSchema.optional(),
    });
    const parsed = bodySchema.parse(req.body);
    const result = await updateBarangCepat(
      id,
      parsed.item,
      parsed.defaults || {},
      { id: req.user!.id, username: req.user!.username }
    );
    res.json(result);
  } catch (err) {
    handleErr(res, err);
  }
});

masterRouter.delete('/barang-cepat/:id', requirePermission('BARANG_CEPAT', 'tambah'), async (req: AuthRequest, res) => {
  try {
    const id = parseId(String(req.params.id));
    await undoBarangCepat(id, { id: req.user!.id, username: req.user!.username });
    res.json({ ok: true });
  } catch (err) {
    handleErr(res, err);
  }
});
