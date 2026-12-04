import bcrypt from 'bcryptjs';
import type { Pool } from 'pg';
import { runPgWithAutoMigrate } from './pgRunner.ts';
import { getPool } from './pool.ts';
import {
  appendAuditLog,
  getPreviewStore,
  getSettings,
  type PreviewStore,
  type SafeUser,
  sanitizeUser,
  savePreviewStore,
  type UserRecord,
} from './repository.ts';
import {
  SEED_BARANG,
  SEED_COA,
  SEED_GUDANG,
  SEED_KATEGORI,
  SEED_PELANGGAN,
  SEED_SATUAN,
  SEED_SUPPLIER,
  SEED_TERMIN,
} from './seedData.ts';
import { isValidSupplierKode } from '../../shared/kodeModal.ts';
import { sanitizeKustomJson } from '../../shared/barangCustomFields.ts';
import { computeNextSequentialBarangKode } from '../../shared/barangKode.ts';
import {
  loadStoreWithTrx,
  postJournalPG,
  postJournalPreview,
  resolveCoaMappingPG,
  resolveCoaMappingPreview,
  roundMoney,
  roundQty,
  saveStoreWithTrx,
} from './trxCore.ts';

// ============================================================================
// TYPES
// ============================================================================

export interface KategoriItem {
  id: number;
  kode: string;
  nama: string;
  deskripsi: string;
  aktif: boolean;
}

export interface SatuanItem {
  id: number;
  kode: string;
  nama: string;
  aktif: boolean;
}

export interface GudangItem {
  id: number;
  kode: string;
  nama: string;
  alamat: string;
  penanggung_jawab: string;
  aktif: boolean;
}

export interface TerminItem {
  id: number;
  kode: string;
  nama: string;
  jumlah_hari: number;
  aktif: boolean;
}

export interface CoaItem {
  id: number;
  kode: string;
  nama: string;
  tipe: 'ASET' | 'KEWAJIBAN' | 'MODAL' | 'PENDAPATAN' | 'HPP' | 'BEBAN';
  parent_id: number | null;
  saldo_normal: 'DEBET' | 'KREDIT';
  is_header: boolean;
  aktif: boolean;
}

export interface SupplierItem {
  id: number;
  kode: string;
  nama: string;
  kontak: string;
  telepon: string;
  email: string;
  alamat: string;
  npwp: string;
  termin_id: number | null;
  termin_nama?: string;
  saldo_awal_hutang: number;
  aktif: boolean;
}

export interface PelangganItem {
  id: number;
  kode: string;
  nama: string;
  kontak: string;
  telepon: string;
  email: string;
  alamat: string;
  level_harga: 'UMUM' | 'GROSIR' | 'MEMBER';
  limit_kredit: number;
  saldo_awal_piutang: number;
  termin_id: number | null;
  termin_nama?: string;
  aktif: boolean;
}

export interface KaryawanItem {
  id: number;
  kode: string;
  nama: string;
  jabatan: string;
  telepon: string;
  email: string;
  alamat: string;
  komisi_persen: number;
  aktif: boolean;
}

export interface BarangSatuanInput {
  satuan_id: number;
  satuan_kode?: string;
  satuan_nama?: string;
  faktor_konversi: number;
  barcode_satuan: string;
  harga_jual_level: number;
  is_default_jual: boolean;
  is_default_beli: boolean;
}

export interface BarangItem {
  id: number;
  kode: string;
  barcode: string;
  nama: string;
  kategori_id: number | null;
  kategori_nama?: string;
  satuan_dasar_id: number;
  satuan_kode?: string;
  satuan_nama?: string;
  gudang_default_id: number | null;
  gudang_nama?: string;
  supplier_id: number | null;
  supplier_kode?: string;
  supplier_nama?: string;
  harga_beli: number;
  hpp_terakhir: number;
  harga_jual: number;
  harga_grosir: number;
  stok_awal: number;
  tgl_saldo_awal: string | null;
  gudang_saldo_awal_id: number | null;
  stok_minimum: number;
  boleh_minus: boolean;
  merek: string;
  deskripsi: string;
  catatan: string;
  info_tambahan: string;
  kustom_json: Record<string, string>;
  aktif: boolean;
  stok_total: number;
  stok_per_gudang: Array<{ gudang_id: number; gudang_nama: string; qty: number }>;
  satuan_list: BarangSatuanInput[];
}

export interface HakAksesItem {
  modul: string;
  bisa_lihat: boolean;
  bisa_tambah: boolean;
  bisa_ubah: boolean;
  bisa_hapus: boolean;
  bisa_buka_ulang: boolean;
  bisa_cetak: boolean;
  bisa_export: boolean;
}

export interface UserWithAccess extends SafeUser {
  hak_akses: HakAksesItem[];
}

export const ALL_MODULES = [
  'DASHBOARD',
  'BARANG',
  'BARANG_CEPAT',
  'LIHAT_HARGA_MODAL',
  'KATEGORI_SATUAN',
  'SUPPLIER',
  'PELANGGAN',
  'KARYAWAN',
  'GUDANG_TERMIN',
  'COA',
  'PENJUALAN',
  'PEMBELIAN',
  'PERSEDIAAN',
  'STOK_OPNAME',
  'KAS_JURNAL',
  'LAPORAN',
  'IMPORT_EXPORT',
  'BACKUP',
  'PENGATURAN',
  'USER_AKSES',
] as const;

// ============================================================================
// PREVIEW STORE EXTENSION (JSON PERSISTENCE)
// ============================================================================

export interface StokGudangRow {
  id: number;
  barang_id: number;
  gudang_id: number;
  qty: number;
}

export interface KartuStokRow {
  id: number;
  tanggal: string;
  barang_id: number;
  gudang_id: number;
  jenis_transaksi: string;
  ref_id: number | null;
  no_bukti: string;
  qty_masuk: number;
  qty_keluar: number;
  saldo_akhir: number;
  hpp_satuan: number;
  keterangan: string;
  user_id: number | null;
}

export interface BarangSatuanRow extends BarangSatuanInput {
  id: number;
  barang_id: number;
}

export interface MasterPreviewData {
  kategori: KategoriItem[];
  satuan: SatuanItem[];
  gudang: GudangItem[];
  termin: TerminItem[];
  coa: CoaItem[];
  supplier: SupplierItem[];
  pelanggan: PelangganItem[];
  karyawan: KaryawanItem[];
  barang: Omit<BarangItem, 'stok_total' | 'stok_per_gudang' | 'satuan_list' | 'kategori_nama' | 'satuan_kode' | 'satuan_nama' | 'gudang_nama'>[];
  barangSatuan: BarangSatuanRow[];
  stokGudang: StokGudangRow[];
  kartuStok: KartuStokRow[];
  hakAkses: Array<HakAksesItem & { id: number; user_id: number }>;
}

export interface PreviewStoreFile extends Omit<PreviewStore, 'master'> {
  master?: MasterPreviewData;
  trx?: unknown;
}

async function runWithDb<T>(
  pgTask: (pool: Pool) => Promise<T>,
  previewTask: () => T | Promise<T>
): Promise<T> {
  return runPgWithAutoMigrate(pgTask, previewTask);
}

function buildInitialMasterData(): MasterPreviewData {
  const kategori: KategoriItem[] = SEED_KATEGORI.map((k, idx) => ({
    id: idx + 1,
    kode: k.kode,
    nama: k.nama,
    deskripsi: k.deskripsi,
    aktif: true,
  }));

  const satuan: SatuanItem[] = SEED_SATUAN.map((s, idx) => ({
    id: idx + 1,
    kode: s.kode,
    nama: s.nama,
    aktif: true,
  }));

  const gudang: GudangItem[] = SEED_GUDANG.map((g, idx) => ({
    id: idx + 1,
    kode: g.kode,
    nama: g.nama,
    alamat: g.alamat,
    penanggung_jawab: g.penanggungJawab,
    aktif: true,
  }));

  const termin: TerminItem[] = SEED_TERMIN.map((t, idx) => ({
    id: idx + 1,
    kode: t.kode,
    nama: t.nama,
    jumlah_hari: t.jumlahHari,
    aktif: true,
  }));

  const coa: CoaItem[] = SEED_COA.map((c, idx) => ({
    id: idx + 1,
    kode: c.kode,
    nama: c.nama,
    tipe: c.tipe as CoaItem['tipe'],
    parent_id: null,
    saldo_normal: c.saldoNormal as CoaItem['saldo_normal'],
    is_header: c.isHeader,
    aktif: true,
  }));

  const terminByKode = new Map(termin.map((t) => [t.kode, t.id]));
  const katByKode = new Map(kategori.map((k) => [k.kode, k.id]));
  const satByKode = new Map(satuan.map((s) => [s.kode, s.id]));
  const gudangUtamaId = gudang[0].id;

  const supplier: SupplierItem[] = SEED_SUPPLIER.map((s, idx) => ({
    id: idx + 1,
    kode: s.kode,
    nama: s.nama,
    kontak: s.kontak,
    telepon: s.telepon,
    email: s.email,
    alamat: s.alamat,
    npwp: s.npwp,
    termin_id: terminByKode.get(s.terminKode) ?? null,
    saldo_awal_hutang: 0,
    aktif: true,
  }));

  const pelanggan: PelangganItem[] = SEED_PELANGGAN.map((p, idx) => ({
    id: idx + 1,
    kode: p.kode,
    nama: p.nama,
    kontak: p.kontak,
    telepon: p.telepon,
    email: p.email,
    alamat: p.alamat,
    level_harga: p.levelHarga as PelangganItem['level_harga'],
    limit_kredit: p.limitKredit,
    saldo_awal_piutang: 0,
    termin_id: terminByKode.get(p.terminKode) ?? null,
    aktif: true,
  }));

  const karyawan: KaryawanItem[] = [
    {
      id: 1,
      kode: 'KRY-001',
      nama: 'Rizky Pratama',
      jabatan: 'Sales & Kasir',
      telepon: '081200001111',
      email: 'rizky@toko.local',
      alamat: 'Jakarta Selatan',
      komisi_persen: 1.5,
      aktif: true,
    },
  ];

  const today = new Date().toISOString().slice(0, 10);
  const barang: MasterPreviewData['barang'] = [];
  const barangSatuan: BarangSatuanRow[] = [];
  const stokGudang: StokGudangRow[] = [];
  const kartuStok: KartuStokRow[] = [];

  const dusId = satByKode.get('DUS');
  SEED_BARANG.forEach((b, idx) => {
    const id = idx + 1;
    const satId = satByKode.get(b.satuanKode)!;
    barang.push({
      id,
      kode: b.kode,
      barcode: b.barcode,
      nama: b.nama,
      kategori_id: katByKode.get(b.kategoriKode) ?? null,
      satuan_dasar_id: satId,
      gudang_default_id: gudangUtamaId,
      supplier_id: null,
      harga_beli: b.hargaBeli,
      hpp_terakhir: b.hargaBeli,
      harga_jual: b.hargaJual,
      harga_grosir: b.hargaGrosir,
      stok_awal: b.stokAwal,
      tgl_saldo_awal: today,
      gudang_saldo_awal_id: gudangUtamaId,
      stok_minimum: b.stokMinimum,
      boleh_minus: false,
      merek: '',
      deskripsi: '',
      catatan: '',
      info_tambahan: '',
      kustom_json: {},
      aktif: true,
    });

    barangSatuan.push({
      id: barangSatuan.length + 1,
      barang_id: id,
      satuan_id: satId,
      faktor_konversi: 1,
      barcode_satuan: b.barcode,
      harga_jual_level: b.hargaJual,
      is_default_jual: true,
      is_default_beli: true,
    });

    // Add secondary DUS unit for beverage/snack examples
    if (dusId && satId !== dusId && (b.kategoriKode === 'KAT-02' || b.kategoriKode === 'KAT-03')) {
      barangSatuan.push({
        id: barangSatuan.length + 1,
        barang_id: id,
        satuan_id: dusId,
        faktor_konversi: 24,
        barcode_satuan: `${b.barcode}-DUS`,
        harga_jual_level: Math.round(b.hargaGrosir * 24),
        is_default_jual: false,
        is_default_beli: false,
      });
    }

    stokGudang.push({
      id: idx + 1,
      barang_id: id,
      gudang_id: gudangUtamaId,
      qty: b.stokAwal,
    });

    kartuStok.push({
      id: idx + 1,
      tanggal: today,
      barang_id: id,
      gudang_id: gudangUtamaId,
      jenis_transaksi: 'SALDO_AWAL',
      ref_id: id,
      no_bukti: `SA-${b.kode}`,
      qty_masuk: b.stokAwal,
      qty_keluar: 0,
      saldo_akhir: b.stokAwal,
      hpp_satuan: b.hargaBeli,
      keterangan: 'Saldo awal seed sistem',
      user_id: 1,
    });
  });

  return {
    kategori,
    satuan,
    gudang,
    termin,
    coa,
    supplier,
    pelanggan,
    karyawan,
    barang,
    barangSatuan,
    stokGudang,
    kartuStok,
    hakAkses: [],
  };
}

export function loadStoreWithMaster(): PreviewStoreFile {
  const store = getPreviewStore() as unknown as PreviewStoreFile;
  if (!store.master) {
    store.master = buildInitialMasterData();
    saveStoreWithMaster(store);
  }
  return store;
}

export function saveStoreWithMaster(store: PreviewStoreFile): void {
  if (store.master) {
    const activeBarang = store.master.barang.filter((b) => b.aktif);
    const stokByBarang = new Map<number, number>();
    for (const sg of store.master.stokGudang) {
      stokByBarang.set(sg.barang_id, (stokByBarang.get(sg.barang_id) ?? 0) + Number(sg.qty));
    }
    const totalNilaiStok = activeBarang.reduce(
      (acc, b) => acc + Number(b.hpp_terakhir) * (stokByBarang.get(b.id) ?? 0),
      0
    );
    const stokMinimumCount = activeBarang.filter(
      (b) => (stokByBarang.get(b.id) ?? 0) <= Number(b.stok_minimum)
    ).length;

    store.counts = {
      barang: activeBarang.length,
      pelanggan: store.master.pelanggan.filter((p) => p.aktif).length,
      supplier: store.master.supplier.filter((s) => s.aktif).length,
      gudang: store.master.gudang.filter((g) => g.aktif).length,
      kategori: store.master.kategori.filter((k) => k.aktif).length,
      satuan: store.master.satuan.filter((s) => s.aktif).length,
      termin: store.master.termin.filter((t) => t.aktif).length,
      coa: store.master.coa.filter((c) => c.aktif).length,
      totalNilaiStok,
      stokMinimumCount,
    };
  }
  savePreviewStore(store as unknown as PreviewStore);
}

export function nextId(rows: Array<{ id: number }>): number {
  return rows.reduce((max, r) => Math.max(max, Number(r.id)), 0) + 1;
}

// ============================================================================
// BOOTSTRAP LOOKUPS
// ============================================================================

export function mapKategoriRow(r: Record<string, unknown>): KategoriItem {
  return {
    id: Number(r.id),
    kode: String(r.kode || ''),
    nama: String(r.nama || ''),
    deskripsi: String(r.deskripsi || ''),
    aktif: Boolean(r.aktif),
  };
}

export function mapSatuanRow(r: Record<string, unknown>): SatuanItem {
  return {
    id: Number(r.id),
    kode: String(r.kode || ''),
    nama: String(r.nama || ''),
    aktif: Boolean(r.aktif),
  };
}

export function mapGudangRow(r: Record<string, unknown>): GudangItem {
  return {
    id: Number(r.id),
    kode: String(r.kode || ''),
    nama: String(r.nama || ''),
    alamat: String(r.alamat || ''),
    penanggung_jawab: String(r.penanggung_jawab || ''),
    aktif: Boolean(r.aktif),
  };
}

export function mapTerminRow(r: Record<string, unknown>): TerminItem {
  return {
    id: Number(r.id),
    kode: String(r.kode || ''),
    nama: String(r.nama || ''),
    jumlah_hari: Number(r.jumlah_hari || 0),
    aktif: Boolean(r.aktif),
  };
}

export function mapCoaRow(r: Record<string, unknown>): CoaItem {
  return {
    id: Number(r.id),
    kode: String(r.kode || ''),
    nama: String(r.nama || ''),
    tipe: r.tipe as CoaItem['tipe'],
    parent_id: r.parent_id !== null && r.parent_id !== undefined ? Number(r.parent_id) : null,
    saldo_normal: r.saldo_normal as CoaItem['saldo_normal'],
    is_header: Boolean(r.is_header),
    aktif: Boolean(r.aktif),
  };
}

export function mapSupplierRow(r: Record<string, unknown>): SupplierItem {
  return {
    id: Number(r.id),
    kode: String(r.kode || ''),
    nama: String(r.nama || ''),
    kontak: String(r.kontak || ''),
    telepon: String(r.telepon || ''),
    email: String(r.email || ''),
    alamat: String(r.alamat || ''),
    npwp: String(r.npwp || ''),
    termin_id: r.termin_id !== null && r.termin_id !== undefined ? Number(r.termin_id) : null,
    termin_nama: r.termin_nama ? String(r.termin_nama) : undefined,
    saldo_awal_hutang: Number(r.saldo_awal_hutang || 0),
    aktif: Boolean(r.aktif),
  };
}

export function mapPelangganRow(r: Record<string, unknown>): PelangganItem {
  return {
    id: Number(r.id),
    kode: String(r.kode || ''),
    nama: String(r.nama || ''),
    kontak: String(r.kontak || ''),
    telepon: String(r.telepon || ''),
    email: String(r.email || ''),
    alamat: String(r.alamat || ''),
    level_harga: (r.level_harga || 'UMUM') as PelangganItem['level_harga'],
    limit_kredit: Number(r.limit_kredit || 0),
    saldo_awal_piutang: Number(r.saldo_awal_piutang || 0),
    termin_id: r.termin_id !== null && r.termin_id !== undefined ? Number(r.termin_id) : null,
    termin_nama: r.termin_nama ? String(r.termin_nama) : undefined,
    aktif: Boolean(r.aktif),
  };
}

export function mapKaryawanRow(r: Record<string, unknown>): KaryawanItem {
  return {
    id: Number(r.id),
    kode: String(r.kode || ''),
    nama: String(r.nama || ''),
    jabatan: String(r.jabatan || ''),
    telepon: String(r.telepon || ''),
    email: String(r.email || ''),
    alamat: String(r.alamat || ''),
    komisi_persen: Number(r.komisi_persen || 0),
    aktif: Boolean(r.aktif),
  };
}

export async function getMasterBootstrap() {
  return runWithDb(
    async (pool) => {
      const [kat, sat, gdg, trm, coa] = await Promise.all([
        pool.query('SELECT * FROM mst_kategori ORDER BY kode'),
        pool.query('SELECT * FROM mst_satuan ORDER BY kode'),
        pool.query('SELECT * FROM mst_gudang ORDER BY kode'),
        pool.query('SELECT * FROM mst_termin ORDER BY jumlah_hari, kode'),
        pool.query('SELECT * FROM mst_coa ORDER BY kode'),
      ]);
      return {
        kategori: kat.rows.map((r) => mapKategoriRow(r as Record<string, unknown>)),
        satuan: sat.rows.map((r) => mapSatuanRow(r as Record<string, unknown>)),
        gudang: gdg.rows.map((r) => mapGudangRow(r as Record<string, unknown>)),
        termin: trm.rows.map((r) => mapTerminRow(r as Record<string, unknown>)),
        coa: coa.rows.map((r) => mapCoaRow(r as Record<string, unknown>)),
      };
    },
    () => {
      const m = loadStoreWithMaster().master!;
      return {
        kategori: m.kategori,
        satuan: m.satuan,
        gudang: m.gudang,
        termin: m.termin,
        coa: m.coa,
      };
    }
  );
}

// ============================================================================
// KATEGORI, SATUAN, GUDANG, TERMIN, COA CRUD
// ============================================================================

export async function upsertKategori(
  id: number | null,
  input: { kode: string; nama: string; deskripsi: string; aktif: boolean }
): Promise<KategoriItem> {
  return runWithDb(
    async (pool) => {
      if (id) {
        const res = await pool.query(
          'UPDATE mst_kategori SET kode=$1, nama=$2, deskripsi=$3, aktif=$4 WHERE id=$5 RETURNING *',
          [input.kode, input.nama, input.deskripsi, input.aktif, id]
        );
        return mapKategoriRow(res.rows[0] as Record<string, unknown>);
      }
      const res = await pool.query(
        'INSERT INTO mst_kategori (kode, nama, deskripsi, aktif) VALUES ($1, $2, $3, $4) RETURNING *',
        [input.kode, input.nama, input.deskripsi, input.aktif]
      );
      return mapKategoriRow(res.rows[0] as Record<string, unknown>);
    },
    () => {
      const store = loadStoreWithMaster();
      const list = store.master!.kategori;
      if (list.some((k) => k.kode.toLowerCase() === input.kode.toLowerCase() && k.id !== id)) {
        throw new Error(`Kode kategori "${input.kode}" sudah digunakan.`);
      }
      if (id) {
        const item = list.find((k) => k.id === id);
        if (!item) throw new Error('Kategori tidak ditemukan.');
        Object.assign(item, input);
        saveStoreWithMaster(store);
        return item;
      }
      const created: KategoriItem = { id: nextId(list), ...input };
      list.push(created);
      saveStoreWithMaster(store);
      return created;
    }
  );
}

export async function deleteKategori(id: number): Promise<void> {
  return runWithDb(
    async (pool) => {
      await pool.query('UPDATE mst_kategori SET aktif = FALSE WHERE id = $1', [id]);
    },
    () => {
      const store = loadStoreWithMaster();
      const item = store.master!.kategori.find((k) => k.id === id);
      if (item) item.aktif = false;
      saveStoreWithMaster(store);
    }
  );
}

export async function upsertSatuan(
  id: number | null,
  input: { kode: string; nama: string; aktif: boolean }
): Promise<SatuanItem> {
  return runWithDb(
    async (pool) => {
      if (id) {
        const res = await pool.query(
          'UPDATE mst_satuan SET kode=$1, nama=$2, aktif=$3 WHERE id=$4 RETURNING *',
          [input.kode, input.nama, input.aktif, id]
        );
        return mapSatuanRow(res.rows[0] as Record<string, unknown>);
      }
      const res = await pool.query(
        'INSERT INTO mst_satuan (kode, nama, aktif) VALUES ($1, $2, $3) RETURNING *',
        [input.kode, input.nama, input.aktif]
      );
      return mapSatuanRow(res.rows[0] as Record<string, unknown>);
    },
    () => {
      const store = loadStoreWithMaster();
      const list = store.master!.satuan;
      if (list.some((s) => s.kode.toLowerCase() === input.kode.toLowerCase() && s.id !== id)) {
        throw new Error(`Kode satuan "${input.kode}" sudah digunakan.`);
      }
      if (id) {
        const item = list.find((s) => s.id === id);
        if (!item) throw new Error('Satuan tidak ditemukan.');
        Object.assign(item, input);
        saveStoreWithMaster(store);
        return item;
      }
      const created: SatuanItem = { id: nextId(list), ...input };
      list.push(created);
      saveStoreWithMaster(store);
      return created;
    }
  );
}

export async function deleteSatuan(id: number): Promise<void> {
  return runWithDb(
    async (pool) => {
      await pool.query('UPDATE mst_satuan SET aktif = FALSE WHERE id = $1', [id]);
    },
    () => {
      const store = loadStoreWithMaster();
      const item = store.master!.satuan.find((s) => s.id === id);
      if (item) item.aktif = false;
      saveStoreWithMaster(store);
    }
  );
}

export async function upsertGudang(
  id: number | null,
  input: { kode: string; nama: string; alamat: string; penanggung_jawab: string; aktif: boolean }
): Promise<GudangItem> {
  return runWithDb(
    async (pool) => {
      if (id) {
        const res = await pool.query(
          'UPDATE mst_gudang SET kode=$1, nama=$2, alamat=$3, penanggung_jawab=$4, aktif=$5 WHERE id=$6 RETURNING *',
          [input.kode, input.nama, input.alamat, input.penanggung_jawab, input.aktif, id]
        );
        return mapGudangRow(res.rows[0] as Record<string, unknown>);
      }
      const res = await pool.query(
        'INSERT INTO mst_gudang (kode, nama, alamat, penanggung_jawab, aktif) VALUES ($1, $2, $3, $4, $5) RETURNING *',
        [input.kode, input.nama, input.alamat, input.penanggung_jawab, input.aktif]
      );
      return mapGudangRow(res.rows[0] as Record<string, unknown>);
    },
    () => {
      const store = loadStoreWithMaster();
      const list = store.master!.gudang;
      if (list.some((g) => g.kode.toLowerCase() === input.kode.toLowerCase() && g.id !== id)) {
        throw new Error(`Kode gudang "${input.kode}" sudah digunakan.`);
      }
      if (id) {
        const item = list.find((g) => g.id === id);
        if (!item) throw new Error('Gudang tidak ditemukan.');
        Object.assign(item, input);
        saveStoreWithMaster(store);
        return item;
      }
      const created: GudangItem = { id: nextId(list), ...input };
      list.push(created);
      saveStoreWithMaster(store);
      return created;
    }
  );
}

export async function deleteGudang(id: number): Promise<void> {
  return runWithDb(
    async (pool) => {
      await pool.query('UPDATE mst_gudang SET aktif = FALSE WHERE id = $1', [id]);
    },
    () => {
      const store = loadStoreWithMaster();
      const item = store.master!.gudang.find((g) => g.id === id);
      if (item) item.aktif = false;
      saveStoreWithMaster(store);
    }
  );
}

export async function upsertTermin(
  id: number | null,
  input: { kode: string; nama: string; jumlah_hari: number; aktif: boolean }
): Promise<TerminItem> {
  return runWithDb(
    async (pool) => {
      if (id) {
        const res = await pool.query(
          'UPDATE mst_termin SET kode=$1, nama=$2, jumlah_hari=$3, aktif=$4 WHERE id=$5 RETURNING *',
          [input.kode, input.nama, input.jumlah_hari, input.aktif, id]
        );
        return mapTerminRow(res.rows[0] as Record<string, unknown>);
      }
      const res = await pool.query(
        'INSERT INTO mst_termin (kode, nama, jumlah_hari, aktif) VALUES ($1, $2, $3, $4) RETURNING *',
        [input.kode, input.nama, input.jumlah_hari, input.aktif]
      );
      return mapTerminRow(res.rows[0] as Record<string, unknown>);
    },
    () => {
      const store = loadStoreWithMaster();
      const list = store.master!.termin;
      if (list.some((t) => t.kode.toLowerCase() === input.kode.toLowerCase() && t.id !== id)) {
        throw new Error(`Kode termin "${input.kode}" sudah digunakan.`);
      }
      if (id) {
        const item = list.find((t) => t.id === id);
        if (!item) throw new Error('Termin tidak ditemukan.');
        Object.assign(item, input);
        saveStoreWithMaster(store);
        return item;
      }
      const created: TerminItem = { id: nextId(list), ...input };
      list.push(created);
      saveStoreWithMaster(store);
      return created;
    }
  );
}

export async function deleteTermin(id: number): Promise<void> {
  return runWithDb(
    async (pool) => {
      await pool.query('UPDATE mst_termin SET aktif = FALSE WHERE id = $1', [id]);
    },
    () => {
      const store = loadStoreWithMaster();
      const item = store.master!.termin.find((t) => t.id === id);
      if (item) item.aktif = false;
      saveStoreWithMaster(store);
    }
  );
}

export async function upsertCoa(
  id: number | null,
  input: Omit<CoaItem, 'id'>
): Promise<CoaItem> {
  return runWithDb(
    async (pool) => {
      if (id) {
        const res = await pool.query(
          `UPDATE mst_coa SET kode=$1, nama=$2, tipe=$3, parent_id=$4, saldo_normal=$5, is_header=$6, aktif=$7
           WHERE id=$8 RETURNING *`,
          [input.kode, input.nama, input.tipe, input.parent_id, input.saldo_normal, input.is_header, input.aktif, id]
        );
        return mapCoaRow(res.rows[0] as Record<string, unknown>);
      }
      const res = await pool.query(
        `INSERT INTO mst_coa (kode, nama, tipe, parent_id, saldo_normal, is_header, aktif)
         VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING *`,
        [input.kode, input.nama, input.tipe, input.parent_id, input.saldo_normal, input.is_header, input.aktif]
      );
      return mapCoaRow(res.rows[0] as Record<string, unknown>);
    },
    () => {
      const store = loadStoreWithMaster();
      const list = store.master!.coa;
      if (list.some((c) => c.kode.toLowerCase() === input.kode.toLowerCase() && c.id !== id)) {
        throw new Error(`Kode akun COA "${input.kode}" sudah digunakan.`);
      }
      if (id) {
        const item = list.find((c) => c.id === id);
        if (!item) throw new Error('Akun COA tidak ditemukan.');
        Object.assign(item, input);
        saveStoreWithMaster(store);
        return item;
      }
      const created: CoaItem = { id: nextId(list), ...input };
      list.push(created);
      saveStoreWithMaster(store);
      return created;
    }
  );
}

export async function deleteCoa(id: number): Promise<void> {
  return runWithDb(
    async (pool) => {
      await pool.query('UPDATE mst_coa SET aktif = FALSE WHERE id = $1', [id]);
    },
    () => {
      const store = loadStoreWithMaster();
      const item = store.master!.coa.find((c) => c.id === id);
      if (item) item.aktif = false;
      saveStoreWithMaster(store);
    }
  );
}

// ============================================================================
// SUPPLIER, PELANGGAN, KARYAWAN CRUD
// ============================================================================

export async function listSupplier(): Promise<SupplierItem[]> {
  return runWithDb(
    async (pool) => {
      const res = await pool.query(`
        SELECT s.*, t.nama AS termin_nama
        FROM mst_supplier s
        LEFT JOIN mst_termin t ON t.id = s.termin_id
        ORDER BY s.kode
      `);
      return res.rows.map((r) => mapSupplierRow(r as Record<string, unknown>));
    },
    () => {
      const m = loadStoreWithMaster().master!;
      const terminMap = new Map(m.termin.map((t) => [t.id, t.nama]));
      return m.supplier.map((s) => ({
        ...s,
        termin_nama: s.termin_id ? terminMap.get(s.termin_id) || '-' : '-',
      }));
    }
  );
}

export async function upsertSupplier(id: number | null, input: Omit<SupplierItem, 'id' | 'termin_nama'>): Promise<SupplierItem> {
  const normalizedKode = (input.kode || '').trim().toUpperCase();
  if (!isValidSupplierKode(normalizedKode)) {
    throw new Error('Kode supplier wajib 3–4 huruf besar (A–Z), misalnya ABC atau MJA.');
  }
  const cleanInput = { ...input, kode: normalizedKode };

  return runWithDb(
    async (pool) => {
      if (id) {
        const res = await pool.query(
          `UPDATE mst_supplier SET kode=$1, nama=$2, kontak=$3, telepon=$4, email=$5, alamat=$6, npwp=$7, termin_id=$8, saldo_awal_hutang=$9, aktif=$10, updated_at=NOW()
           WHERE id=$11 RETURNING *`,
          [cleanInput.kode, cleanInput.nama, cleanInput.kontak, cleanInput.telepon, cleanInput.email, cleanInput.alamat, cleanInput.npwp, cleanInput.termin_id, cleanInput.saldo_awal_hutang, cleanInput.aktif, id]
        );
        return mapSupplierRow(res.rows[0] as Record<string, unknown>);
      }
      const res = await pool.query(
        `INSERT INTO mst_supplier (kode, nama, kontak, telepon, email, alamat, npwp, termin_id, saldo_awal_hutang, aktif)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING *`,
        [cleanInput.kode, cleanInput.nama, cleanInput.kontak, cleanInput.telepon, cleanInput.email, cleanInput.alamat, cleanInput.npwp, cleanInput.termin_id, cleanInput.saldo_awal_hutang, cleanInput.aktif]
      );
      return mapSupplierRow(res.rows[0] as Record<string, unknown>);
    },
    () => {
      const store = loadStoreWithMaster();
      const list = store.master!.supplier;
      if (list.some((s) => s.kode.toLowerCase() === cleanInput.kode.toLowerCase() && s.id !== id)) {
        throw new Error(`Kode supplier "${cleanInput.kode}" sudah digunakan.`);
      }
      if (id) {
        const item = list.find((s) => s.id === id);
        if (!item) throw new Error('Supplier tidak ditemukan.');
        Object.assign(item, cleanInput);
        saveStoreWithMaster(store);
        return item;
      }
      const created: SupplierItem = { id: nextId(list), ...cleanInput };
      list.push(created);
      saveStoreWithMaster(store);
      return created;
    }
  );
}

export async function deleteSupplier(id: number): Promise<void> {
  return runWithDb(
    async (pool) => {
      await pool.query('UPDATE mst_supplier SET aktif = FALSE, updated_at = NOW() WHERE id = $1', [id]);
    },
    () => {
      const store = loadStoreWithMaster();
      const item = store.master!.supplier.find((s) => s.id === id);
      if (item) item.aktif = false;
      saveStoreWithMaster(store);
    }
  );
}

export async function listPelanggan(): Promise<PelangganItem[]> {
  return runWithDb(
    async (pool) => {
      const res = await pool.query(`
        SELECT p.*, t.nama AS termin_nama
        FROM mst_pelanggan p
        LEFT JOIN mst_termin t ON t.id = p.termin_id
        ORDER BY p.kode
      `);
      return res.rows.map((r) => mapPelangganRow(r as Record<string, unknown>));
    },
    () => {
      const m = loadStoreWithMaster().master!;
      const terminMap = new Map(m.termin.map((t) => [t.id, t.nama]));
      return m.pelanggan.map((p) => ({
        ...p,
        termin_nama: p.termin_id ? terminMap.get(p.termin_id) || '-' : '-',
      }));
    }
  );
}

export async function upsertPelanggan(id: number | null, input: Omit<PelangganItem, 'id' | 'termin_nama'>): Promise<PelangganItem> {
  return runWithDb(
    async (pool) => {
      if (id) {
        const res = await pool.query(
          `UPDATE mst_pelanggan SET kode=$1, nama=$2, kontak=$3, telepon=$4, email=$5, alamat=$6, level_harga=$7, limit_kredit=$8, saldo_awal_piutang=$9, termin_id=$10, aktif=$11, updated_at=NOW()
           WHERE id=$12 RETURNING *`,
          [input.kode, input.nama, input.kontak, input.telepon, input.email, input.alamat, input.level_harga, input.limit_kredit, input.saldo_awal_piutang, input.termin_id, input.aktif, id]
        );
        return mapPelangganRow(res.rows[0] as Record<string, unknown>);
      }
      const res = await pool.query(
        `INSERT INTO mst_pelanggan (kode, nama, kontak, telepon, email, alamat, level_harga, limit_kredit, saldo_awal_piutang, termin_id, aktif)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING *`,
        [input.kode, input.nama, input.kontak, input.telepon, input.email, input.alamat, input.level_harga, input.limit_kredit, input.saldo_awal_piutang, input.termin_id, input.aktif]
      );
      return mapPelangganRow(res.rows[0] as Record<string, unknown>);
    },
    () => {
      const store = loadStoreWithMaster();
      const list = store.master!.pelanggan;
      if (list.some((p) => p.kode.toLowerCase() === input.kode.toLowerCase() && p.id !== id)) {
        throw new Error(`Kode pelanggan "${input.kode}" sudah digunakan.`);
      }
      if (id) {
        const item = list.find((p) => p.id === id);
        if (!item) throw new Error('Pelanggan tidak ditemukan.');
        Object.assign(item, input);
        saveStoreWithMaster(store);
        return item;
      }
      const created: PelangganItem = { id: nextId(list), ...input };
      list.push(created);
      saveStoreWithMaster(store);
      return created;
    }
  );
}

export async function deletePelanggan(id: number): Promise<void> {
  return runWithDb(
    async (pool) => {
      await pool.query('UPDATE mst_pelanggan SET aktif = FALSE, updated_at = NOW() WHERE id = $1', [id]);
    },
    () => {
      const store = loadStoreWithMaster();
      const item = store.master!.pelanggan.find((p) => p.id === id);
      if (item) item.aktif = false;
      saveStoreWithMaster(store);
    }
  );
}

export async function listKaryawan(): Promise<KaryawanItem[]> {
  return runWithDb(
    async (pool) => {
      const res = await pool.query('SELECT * FROM mst_karyawan ORDER BY kode');
      return res.rows.map((r) => mapKaryawanRow(r as Record<string, unknown>));
    },
    () => loadStoreWithMaster().master!.karyawan
  );
}

export async function upsertKaryawan(id: number | null, input: Omit<KaryawanItem, 'id'>): Promise<KaryawanItem> {
  return runWithDb(
    async (pool) => {
      if (id) {
        const res = await pool.query(
          'UPDATE mst_karyawan SET kode=$1, nama=$2, jabatan=$3, telepon=$4, email=$5, alamat=$6, komisi_persen=$7, aktif=$8 WHERE id=$9 RETURNING *',
          [input.kode, input.nama, input.jabatan, input.telepon, input.email, input.alamat, input.komisi_persen, input.aktif, id]
        );
        return mapKaryawanRow(res.rows[0] as Record<string, unknown>);
      }
      const res = await pool.query(
        'INSERT INTO mst_karyawan (kode, nama, jabatan, telepon, email, alamat, komisi_persen, aktif) VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *',
        [input.kode, input.nama, input.jabatan, input.telepon, input.email, input.alamat, input.komisi_persen, input.aktif]
      );
      return mapKaryawanRow(res.rows[0] as Record<string, unknown>);
    },
    () => {
      const store = loadStoreWithMaster();
      const list = store.master!.karyawan;
      if (list.some((k) => k.kode.toLowerCase() === input.kode.toLowerCase() && k.id !== id)) {
        throw new Error(`Kode karyawan "${input.kode}" sudah digunakan.`);
      }
      if (id) {
        const item = list.find((k) => k.id === id);
        if (!item) throw new Error('Karyawan tidak ditemukan.');
        Object.assign(item, input);
        saveStoreWithMaster(store);
        return item;
      }
      const created: KaryawanItem = { id: nextId(list), ...input };
      list.push(created);
      saveStoreWithMaster(store);
      return created;
    }
  );
}

export async function deleteKaryawan(id: number): Promise<void> {
  return runWithDb(
    async (pool) => {
      await pool.query('UPDATE mst_karyawan SET aktif = FALSE WHERE id = $1', [id]);
    },
    () => {
      const store = loadStoreWithMaster();
      const item = store.master!.karyawan.find((k) => k.id === id);
      if (item) item.aktif = false;
      saveStoreWithMaster(store);
    }
  );
}

// ============================================================================
// BARANG, MULTI-SATUAN & SIMULASI HARGA
// ============================================================================

export async function listBarang(includeInactive = false): Promise<BarangItem[]> {
  return runWithDb(
    async (pool) => {
      const [brgRes, satRes, stokRes] = await Promise.all([
        pool.query(`
          SELECT b.*, k.nama AS kategori_nama, s.kode AS satuan_kode, s.nama AS satuan_nama,
                 g.nama AS gudang_nama, sup.kode AS supplier_kode, sup.nama AS supplier_nama
          FROM mst_barang b
          LEFT JOIN mst_kategori k ON k.id = b.kategori_id
          LEFT JOIN mst_satuan s ON s.id = b.satuan_dasar_id
          LEFT JOIN mst_gudang g ON g.id = b.gudang_default_id
          LEFT JOIN mst_supplier sup ON sup.id = b.supplier_id
          ${includeInactive ? '' : 'WHERE b.aktif = TRUE'}
          ORDER BY b.kode
        `),
        pool.query(`
          SELECT bs.*, s.kode AS satuan_kode, s.nama AS satuan_nama
          FROM mst_barang_satuan bs
          JOIN mst_satuan s ON s.id = bs.satuan_id
          ORDER BY bs.faktor_konversi
        `),
        pool.query(`
          SELECT sg.barang_id, sg.gudang_id, g.nama AS gudang_nama, sg.qty
          FROM inv_stok_gudang sg
          JOIN mst_gudang g ON g.id = sg.gudang_id
        `),
      ]);

      const satuanMap = new Map<number, BarangSatuanInput[]>();
      for (const r of satRes.rows) {
        const bid = Number(r.barang_id);
        const arr = satuanMap.get(bid) || [];
        arr.push({
          satuan_id: Number(r.satuan_id),
          satuan_kode: r.satuan_kode,
          satuan_nama: r.satuan_nama,
          faktor_konversi: Number(r.faktor_konversi),
          barcode_satuan: r.barcode_satuan || '',
          harga_jual_level: Number(r.harga_jual_level),
          is_default_jual: Boolean(r.is_default_jual),
          is_default_beli: Boolean(r.is_default_beli),
        });
        satuanMap.set(bid, arr);
      }

      const stokMap = new Map<number, Array<{ gudang_id: number; gudang_nama: string; qty: number }>>();
      for (const r of stokRes.rows) {
        const bid = Number(r.barang_id);
        const arr = stokMap.get(bid) || [];
        arr.push({
          gudang_id: Number(r.gudang_id),
          gudang_nama: r.gudang_nama,
          qty: Number(r.qty),
        });
        stokMap.set(bid, arr);
      }

      return brgRes.rows.map((r) => {
        const id = Number(r.id);
        const perGudang = stokMap.get(id) || [];
        const stokTotal = perGudang.reduce((sum, g) => sum + g.qty, 0);
        return {
          id,
          kode: r.kode,
          barcode: r.barcode || '',
          nama: r.nama,
          kategori_id: r.kategori_id ? Number(r.kategori_id) : null,
          kategori_nama: r.kategori_nama || '-',
          satuan_dasar_id: Number(r.satuan_dasar_id),
          satuan_kode: r.satuan_kode || '',
          satuan_nama: r.satuan_nama || '',
          gudang_default_id: r.gudang_default_id ? Number(r.gudang_default_id) : null,
          gudang_nama: r.gudang_nama || '-',
          supplier_id: r.supplier_id ? Number(r.supplier_id) : null,
          supplier_kode: r.supplier_kode || '',
          supplier_nama: r.supplier_nama || '',
          harga_beli: Number(r.harga_beli),
          hpp_terakhir: Number(r.hpp_terakhir),
          harga_jual: Number(r.harga_jual),
          harga_grosir: Number(r.harga_grosir),
          stok_awal: Number(r.stok_awal),
          tgl_saldo_awal: r.tgl_saldo_awal ? String(r.tgl_saldo_awal).slice(0, 10) : null,
          gudang_saldo_awal_id: r.gudang_saldo_awal_id ? Number(r.gudang_saldo_awal_id) : null,
          stok_minimum: Number(r.stok_minimum),
          boleh_minus: Boolean(r.boleh_minus),
          merek: r.merek || '',
          deskripsi: r.deskripsi || '',
          catatan: r.catatan || '',
          info_tambahan: r.info_tambahan || '',
          kustom_json: sanitizeKustomJson(r.kustom_json),
          aktif: Boolean(r.aktif),
          stok_total: stokTotal,
          stok_per_gudang: perGudang,
          satuan_list: satuanMap.get(id) || [],
        };
      });
    },
    () => {
      const m = loadStoreWithMaster().master!;
      const katMap = new Map(m.kategori.map((k) => [k.id, k.nama]));
      const satMap = new Map(m.satuan.map((s) => [s.id, s]));
      const gdgMap = new Map(m.gudang.map((g) => [g.id, g.nama]));
      const supMap = new Map(m.supplier.map((s) => [s.id, s]));

      return m.barang
        .filter((b) => includeInactive || b.aktif)
        .map((b) => {
          const sat = satMap.get(b.satuan_dasar_id);
          const sup = b.supplier_id ? supMap.get(b.supplier_id) : undefined;
          const perGudang = m.stokGudang
            .filter((sg) => sg.barang_id === b.id)
            .map((sg) => ({
              gudang_id: sg.gudang_id,
              gudang_nama: gdgMap.get(sg.gudang_id) || 'Gudang',
              qty: Number(sg.qty),
            }));
          const stokTotal = perGudang.reduce((sum, g) => sum + g.qty, 0);
          const satuanList = m.barangSatuan
            .filter((bs) => bs.barang_id === b.id)
            .map((bs) => {
              const u = satMap.get(bs.satuan_id);
              return {
                satuan_id: bs.satuan_id,
                satuan_kode: u?.kode || '',
                satuan_nama: u?.nama || '',
                faktor_konversi: Number(bs.faktor_konversi),
                barcode_satuan: bs.barcode_satuan || '',
                harga_jual_level: Number(bs.harga_jual_level),
                is_default_jual: Boolean(bs.is_default_jual),
                is_default_beli: Boolean(bs.is_default_beli),
              };
            });

          return {
            ...b,
            merek: b.merek || '',
            kustom_json: sanitizeKustomJson(b.kustom_json),
            supplier_id: b.supplier_id ?? null,
            supplier_kode: sup?.kode || '',
            supplier_nama: sup?.nama || '',
            kategori_nama: b.kategori_id ? katMap.get(b.kategori_id) || '-' : '-',
            satuan_kode: sat?.kode || '',
            satuan_nama: sat?.nama || '',
            gudang_nama: b.gudang_default_id ? gdgMap.get(b.gudang_default_id) || '-' : '-',
            stok_total: stokTotal,
            stok_per_gudang: perGudang,
            satuan_list: satuanList,
          };
        });
    }
  );
}

export interface UpsertBarangInput {
  kode: string;
  barcode: string;
  nama: string;
  kategori_id: number | null;
  satuan_dasar_id: number;
  gudang_default_id: number | null;
  supplier_id?: number | null;
  harga_beli: number;
  hpp_terakhir: number;
  harga_jual: number;
  harga_grosir: number;
  stok_awal: number;
  gudang_saldo_awal_id: number | null;
  stok_minimum: number;
  boleh_minus: boolean;
  merek?: string | null;
  deskripsi: string;
  catatan: string;
  info_tambahan: string;
  kustom_json?: Record<string, string> | null;
  aktif: boolean;
  satuan_list: BarangSatuanInput[];
}

export async function upsertBarang(
  id: number | null,
  input: UpsertBarangInput,
  userId: number
): Promise<BarangItem> {
  const today = new Date().toISOString().slice(0, 10);

  // Ensure base unit is always in satuan_list with faktor_konversi = 1
  const normalizedUnits: BarangSatuanInput[] = [];
  const hasBase = input.satuan_list.some((s) => Number(s.satuan_id) === Number(input.satuan_dasar_id));
  if (!hasBase) {
    normalizedUnits.push({
      satuan_id: input.satuan_dasar_id,
      faktor_konversi: 1,
      barcode_satuan: input.barcode,
      harga_jual_level: input.harga_jual,
      is_default_jual: true,
      is_default_beli: true,
    });
  }
  for (const u of input.satuan_list) {
    if (!normalizedUnits.some((x) => Number(x.satuan_id) === Number(u.satuan_id))) {
      normalizedUnits.push({
        ...u,
        faktor_konversi: Number(u.satuan_id) === Number(input.satuan_dasar_id) ? 1 : u.faktor_konversi,
      });
    }
  }

  const supplierId = input.supplier_id ?? null;
  const merekStr = String(input.merek ?? '').trim().slice(0, 120);
  const kustomJson = sanitizeKustomJson(input.kustom_json);

  return runWithDb(
    async (pool) => {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const dupRes = await client.query(
          `SELECT id FROM mst_barang WHERE UPPER(kode) = UPPER($1) AND ($2::bigint IS NULL OR id <> $2) LIMIT 1`,
          [input.kode.trim(), id ?? null]
        );
        if ((dupRes.rowCount ?? 0) > 0) {
          throw new Error(`Kode barang "${input.kode}" sudah digunakan.`);
        }
        let barangId = id;

        if (barangId) {
          await client.query(
            `UPDATE mst_barang SET
              kode=$1, barcode=$2, nama=$3, kategori_id=$4, satuan_dasar_id=$5, gudang_default_id=$6, supplier_id=$7,
              harga_beli=$8, hpp_terakhir=$9, harga_jual=$10, harga_grosir=$11,
              stok_minimum=$12, boleh_minus=$13, merek=$14, deskripsi=$15, catatan=$16, info_tambahan=$17, kustom_json=$18::jsonb, aktif=$19, updated_at=NOW()
             WHERE id=$20`,
            [
              input.kode, input.barcode || null, input.nama, input.kategori_id, input.satuan_dasar_id, input.gudang_default_id, supplierId,
              input.harga_beli, input.hpp_terakhir || input.harga_beli, input.harga_jual, input.harga_grosir,
              input.stok_minimum, input.boleh_minus, merekStr, input.deskripsi, input.catatan, input.info_tambahan, JSON.stringify(kustomJson), input.aktif,
              barangId,
            ]
          );
          await client.query('DELETE FROM mst_barang_satuan WHERE barang_id = $1', [barangId]);
        } else {
          const gudangAwalId = input.gudang_saldo_awal_id || input.gudang_default_id;
          const insRes = await client.query(
            `INSERT INTO mst_barang (
              kode, barcode, nama, kategori_id, satuan_dasar_id, gudang_default_id, supplier_id,
              harga_beli, hpp_terakhir, harga_jual, harga_grosir,
              stok_awal, tgl_saldo_awal, gudang_saldo_awal_id, stok_minimum, boleh_minus,
              merek, deskripsi, catatan, info_tambahan, kustom_json, aktif
            ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21::jsonb,$22)
            RETURNING id`,
            [
              input.kode, input.barcode || null, input.nama, input.kategori_id, input.satuan_dasar_id, input.gudang_default_id, supplierId,
              input.harga_beli, input.hpp_terakhir || input.harga_beli, input.harga_jual, input.harga_grosir,
              input.stok_awal, today, gudangAwalId, input.stok_minimum, input.boleh_minus,
              merekStr, input.deskripsi, input.catatan, input.info_tambahan, JSON.stringify(kustomJson), input.aktif,
            ]
          );
          barangId = Number(insRes.rows[0].id);

          if (gudangAwalId) {
            await client.query(
              `INSERT INTO inv_stok_gudang (barang_id, gudang_id, qty)
               VALUES ($1, $2, $3)
               ON CONFLICT (barang_id, gudang_id) DO UPDATE SET qty = EXCLUDED.qty, updated_at = NOW()`,
              [barangId, gudangAwalId, input.stok_awal]
            );
            if (input.stok_awal !== 0) {
              await client.query(
                `INSERT INTO inv_kartu_stok (tanggal, barang_id, gudang_id, jenis_transaksi, ref_id, no_bukti, qty_masuk, qty_keluar, saldo_akhir, hpp_satuan, keterangan, user_id)
                 VALUES ($1, $2, $3, 'SALDO_AWAL', $4, $5, $6, 0, $6, $7, 'Saldo awal barang baru', $8)`,
                [today, barangId, gudangAwalId, barangId, `SA-${input.kode}`, input.stok_awal, input.hpp_terakhir || input.harga_beli, userId]
              );
            }
          }
        }

        for (const u of normalizedUnits) {
          await client.query(
            `INSERT INTO mst_barang_satuan (barang_id, satuan_id, faktor_konversi, barcode_satuan, harga_jual_level, is_default_jual, is_default_beli)
             VALUES ($1, $2, $3, $4, $5, $6, $7)`,
            [barangId, u.satuan_id, u.faktor_konversi, u.barcode_satuan || null, u.harga_jual_level, u.is_default_jual, u.is_default_beli]
          );
        }

        await client.query('COMMIT');
        const all = await listBarang(true);
        return all.find((x) => x.id === barangId)!;
      } catch (err) {
        await client.query('ROLLBACK');
        throw err;
      } finally {
        client.release();
      }
    },
    async () => {
      const store = loadStoreWithMaster();
      const m = store.master!;
      if (m.barang.some((b) => b.kode.toLowerCase() === input.kode.toLowerCase() && b.id !== id)) {
        throw new Error(`Kode barang "${input.kode}" sudah digunakan.`);
      }

      let barangId = id;
      if (barangId) {
        const existing = m.barang.find((b) => b.id === barangId);
        if (!existing) throw new Error('Barang tidak ditemukan.');
        Object.assign(existing, {
          kode: input.kode,
          barcode: input.barcode,
          nama: input.nama,
          kategori_id: input.kategori_id,
          satuan_dasar_id: input.satuan_dasar_id,
          gudang_default_id: input.gudang_default_id,
          supplier_id: supplierId,
          harga_beli: input.harga_beli,
          hpp_terakhir: input.hpp_terakhir || input.harga_beli,
          harga_jual: input.harga_jual,
          harga_grosir: input.harga_grosir,
          stok_minimum: input.stok_minimum,
          boleh_minus: input.boleh_minus,
          merek: merekStr,
          deskripsi: input.deskripsi,
          catatan: input.catatan,
          info_tambahan: input.info_tambahan,
          kustom_json: kustomJson,
          aktif: input.aktif,
        });
        m.barangSatuan = m.barangSatuan.filter((bs) => bs.barang_id !== barangId);
      } else {
        barangId = nextId(m.barang);
        const gudangAwalId = input.gudang_saldo_awal_id || input.gudang_default_id || m.gudang[0]?.id || 1;
        m.barang.push({
          id: barangId,
          kode: input.kode,
          barcode: input.barcode,
          nama: input.nama,
          kategori_id: input.kategori_id,
          satuan_dasar_id: input.satuan_dasar_id,
          gudang_default_id: input.gudang_default_id || gudangAwalId,
          supplier_id: supplierId,
          harga_beli: input.harga_beli,
          hpp_terakhir: input.hpp_terakhir || input.harga_beli,
          harga_jual: input.harga_jual,
          harga_grosir: input.harga_grosir,
          stok_awal: input.stok_awal,
          tgl_saldo_awal: today,
          gudang_saldo_awal_id: gudangAwalId,
          stok_minimum: input.stok_minimum,
          boleh_minus: input.boleh_minus,
          merek: merekStr,
          deskripsi: input.deskripsi,
          catatan: input.catatan,
          info_tambahan: input.info_tambahan,
          kustom_json: kustomJson,
          aktif: input.aktif,
        });

        m.stokGudang.push({
          id: nextId(m.stokGudang),
          barang_id: barangId,
          gudang_id: gudangAwalId,
          qty: input.stok_awal,
        });
        if (input.stok_awal !== 0) {
          m.kartuStok.push({
            id: nextId(m.kartuStok),
            tanggal: today,
            barang_id: barangId,
            gudang_id: gudangAwalId,
            jenis_transaksi: 'SALDO_AWAL',
            ref_id: barangId,
            no_bukti: `SA-${input.kode}`,
            qty_masuk: input.stok_awal,
            qty_keluar: 0,
            saldo_akhir: input.stok_awal,
            hpp_satuan: input.hpp_terakhir || input.harga_beli,
            keterangan: 'Saldo awal barang baru',
            user_id: userId,
          });
        }
      }

      for (const u of normalizedUnits) {
        m.barangSatuan.push({
          id: nextId(m.barangSatuan),
          barang_id: barangId,
          ...u,
        });
      }

      saveStoreWithMaster(store);
      const all = await listBarang(true);
      return all.find((x) => x.id === barangId)!;
    }
  );
}

export async function deleteBarang(id: number): Promise<void> {
  return runWithDb(
    async (pool) => {
      await pool.query('UPDATE mst_barang SET aktif = FALSE, updated_at = NOW() WHERE id = $1', [id]);
    },
    () => {
      const store = loadStoreWithMaster();
      const item = store.master!.barang.find((b) => b.id === id);
      if (item) item.aktif = false;
      saveStoreWithMaster(store);
    }
  );
}

export async function applyBarangPrices(
  items: Array<{ id: number; harga_jual_baru: number }>,
  actor: { id: number; username: string },
  meta: { perangkat?: string; ipAddress?: string; isUndo?: boolean }
): Promise<{
  updatedCount: number;
  previousPrices: Array<{ id: number; kode: string; nama: string; harga_jual_lama: number; harga_jual_baru: number }>;
}> {
  const previousPrices: Array<{
    id: number;
    kode: string;
    nama: string;
    harga_jual_lama: number;
    harga_jual_baru: number;
  }> = [];

  await runWithDb(
    async (pool) => {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        for (const item of items) {
          const curRes = await client.query(
            'SELECT id, kode, nama, harga_jual FROM mst_barang WHERE id = $1 FOR UPDATE',
            [item.id]
          );
          if ((curRes.rowCount ?? 0) === 0) continue;
          const cur = curRes.rows[0];
          const oldPrice = Number(cur.harga_jual);
          const newPrice = Math.round(Number(item.harga_jual_baru) * 100) / 100;
          if (oldPrice === newPrice) continue;

          await client.query(
            'UPDATE mst_barang SET harga_jual = $1, updated_at = NOW() WHERE id = $2',
            [newPrice, item.id]
          );
          // Sync default base unit price if exists
          await client.query(
            `UPDATE mst_barang_satuan SET harga_jual_level = $1
             WHERE barang_id = $2 AND faktor_konversi = 1`,
            [newPrice, item.id]
          );

          previousPrices.push({
            id: Number(cur.id),
            kode: cur.kode,
            nama: cur.nama,
            harga_jual_lama: oldPrice,
            harga_jual_baru: newPrice,
          });
        }
        await client.query('COMMIT');
      } catch (err) {
        await client.query('ROLLBACK');
        throw err;
      } finally {
        client.release();
      }
    },
    () => {
      const store = loadStoreWithMaster();
      const m = store.master!;
      for (const item of items) {
        const cur = m.barang.find((b) => b.id === item.id);
        if (!cur) continue;
        const oldPrice = Number(cur.harga_jual);
        const newPrice = Math.round(Number(item.harga_jual_baru) * 100) / 100;
        if (oldPrice === newPrice) continue;

        cur.harga_jual = newPrice;
        for (const bs of m.barangSatuan) {
          if (bs.barang_id === cur.id && Number(bs.faktor_konversi) === 1) {
            bs.harga_jual_level = newPrice;
          }
        }
        previousPrices.push({
          id: cur.id,
          kode: cur.kode,
          nama: cur.nama,
          harga_jual_lama: oldPrice,
          harga_jual_baru: newPrice,
        });
      }
      saveStoreWithMaster(store);
    }
  );

  if (previousPrices.length > 0) {
    await appendAuditLog({
      userId: actor.id,
      username: actor.username,
      modul: 'SIMULASI_HARGA',
      aksi: 'UBAH',
      recordId: previousPrices.length === 1 ? String(previousPrices[0].id) : 'MASSAL',
      dataLama: previousPrices.map((p) => ({ id: p.id, kode: p.kode, harga_jual: p.harga_jual_lama })),
      dataBaru: {
        keterangan: meta.isUndo ? 'Urungkan penerapan harga jual' : 'Terapkan simulasi harga jual',
        items: previousPrices.map((p) => ({ id: p.id, kode: p.kode, harga_jual: p.harga_jual_baru })),
      },
      perangkat: meta.perangkat,
      ipAddress: meta.ipAddress,
    });
  }

  return {
    updatedCount: previousPrices.length,
    previousPrices,
  };
}

// ============================================================================
// USERS & HAK AKSES
// ============================================================================

export async function listUsersWithAccess(): Promise<UserWithAccess[]> {
  return runWithDb(
    async (pool) => {
      const [usersRes, accessRes] = await Promise.all([
        pool.query('SELECT * FROM sys_user ORDER BY id'),
        pool.query('SELECT * FROM sys_hak_akses'),
      ]);
      const accessByUser = new Map<number, HakAksesItem[]>();
      for (const r of accessRes.rows) {
        const uid = Number(r.user_id);
        const arr = accessByUser.get(uid) || [];
        arr.push({
          modul: r.modul,
          bisa_lihat: Boolean(r.bisa_lihat),
          bisa_tambah: Boolean(r.bisa_tambah),
          bisa_ubah: Boolean(r.bisa_ubah),
          bisa_hapus: Boolean(r.bisa_hapus),
          bisa_buka_ulang: Boolean(r.bisa_buka_ulang),
          bisa_cetak: Boolean(r.bisa_cetak),
          bisa_export: Boolean(r.bisa_export),
        });
        accessByUser.set(uid, arr);
      }

      return usersRes.rows.map((u) => {
        const safe = sanitizeUser(u as UserRecord);
        return {
          ...safe,
          hak_akses: accessByUser.get(safe.id) || [],
        };
      });
    },
    () => {
      const store = loadStoreWithMaster();
      const accessList = store.master!.hakAkses;
      return store.users.map((u) => {
        const safe = sanitizeUser(u);
        return {
          ...safe,
          hak_akses: accessList
            .filter((a) => a.user_id === safe.id)
            .map(({ id: _id, user_id: _uid, ...rest }) => rest),
        };
      });
    }
  );
}

export async function upsertUserWithAccess(
  id: number | null,
  input: {
    username: string;
    nama_lengkap: string;
    email: string | null;
    password?: string;
    role: string;
    is_superadmin: boolean;
    aktif: boolean;
    hak_akses: HakAksesItem[];
  }
): Promise<UserWithAccess> {
  const passwordHash = input.password ? await bcrypt.hash(input.password, 10) : null;

  return runWithDb(
    async (pool) => {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        let userId = id;
        if (userId) {
          if (passwordHash) {
            await client.query(
              `UPDATE sys_user SET username=$1, nama_lengkap=$2, email=$3, password_hash=$4, role=$5, is_superadmin=$6, aktif=$7, updated_at=NOW()
               WHERE id=$8`,
              [input.username, input.nama_lengkap, input.email, passwordHash, input.role, input.is_superadmin, input.aktif, userId]
            );
          } else {
            await client.query(
              `UPDATE sys_user SET username=$1, nama_lengkap=$2, email=$3, role=$4, is_superadmin=$5, aktif=$6, updated_at=NOW()
               WHERE id=$7`,
              [input.username, input.nama_lengkap, input.email, input.role, input.is_superadmin, input.aktif, userId]
            );
          }
          await client.query('DELETE FROM sys_hak_akses WHERE user_id = $1', [userId]);
        } else {
          if (!passwordHash) throw new Error('Password wajib diisi untuk pengguna baru.');
          const res = await client.query(
            `INSERT INTO sys_user (username, nama_lengkap, email, password_hash, role, is_superadmin, must_change_password, aktif)
             VALUES ($1, $2, $3, $4, $5, $6, FALSE, $7) RETURNING id`,
            [input.username, input.nama_lengkap, input.email, passwordHash, input.role, input.is_superadmin, input.aktif]
          );
          userId = Number(res.rows[0].id);
        }

        for (const a of input.hak_akses) {
          await client.query(
            `INSERT INTO sys_hak_akses (user_id, modul, bisa_lihat, bisa_tambah, bisa_ubah, bisa_hapus, bisa_buka_ulang, bisa_cetak, bisa_export)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
            [userId, a.modul, a.bisa_lihat, a.bisa_tambah, a.bisa_ubah, a.bisa_hapus, a.bisa_buka_ulang, a.bisa_cetak, a.bisa_export]
          );
        }

        await client.query('COMMIT');
        const all = await listUsersWithAccess();
        return all.find((u) => u.id === userId)!;
      } catch (err) {
        await client.query('ROLLBACK');
        throw err;
      } finally {
        client.release();
      }
    },
    async () => {
      const store = loadStoreWithMaster();
      if (store.users.some((u) => u.username.toLowerCase() === input.username.toLowerCase() && u.id !== id)) {
        throw new Error(`Username "${input.username}" sudah terdaftar.`);
      }
      let userId = id;
      if (userId) {
        const existing = store.users.find((u) => u.id === userId);
        if (!existing) throw new Error('Pengguna tidak ditemukan.');
        existing.username = input.username;
        existing.nama_lengkap = input.nama_lengkap;
        existing.email = input.email;
        existing.role = input.role;
        existing.is_superadmin = input.is_superadmin;
        existing.aktif = input.aktif;
        if (passwordHash) existing.password_hash = passwordHash;
        store.master!.hakAkses = store.master!.hakAkses.filter((a) => a.user_id !== userId);
      } else {
        if (!passwordHash) throw new Error('Password wajib diisi untuk pengguna baru.');
        userId = nextId(store.users);
        store.users.push({
          id: userId,
          username: input.username,
          nama_lengkap: input.nama_lengkap,
          email: input.email,
          password_hash: passwordHash,
          role: input.role,
          is_superadmin: input.is_superadmin,
          must_change_password: false,
          tema_preferensi: 'system',
          shortcut_json: {},
          aktif: input.aktif,
          last_login_at: null,
        });
      }

      for (const a of input.hak_akses) {
        store.master!.hakAkses.push({
          id: nextId(store.master!.hakAkses),
          user_id: userId,
          ...a,
        });
      }
      saveStoreWithMaster(store);
      const all = await listUsersWithAccess();
      return all.find((u) => u.id === userId)!;
    }
  );
}

export async function deleteUserWithAccess(
  id: number,
  actorUserId: number
): Promise<{ id: number; username: string }> {
  if (Number(id) === Number(actorUserId)) {
    throw new Error('Tidak dapat menghapus akun yang sedang Anda gunakan.');
  }

  return runWithDb(
    async (pool) => {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const targetRes = await client.query(
          'SELECT id, username, is_superadmin, aktif FROM sys_user WHERE id = $1 FOR UPDATE',
          [id]
        );
        if (targetRes.rowCount === 0) {
          throw new Error('Pengguna tidak ditemukan.');
        }
        const target = targetRes.rows[0] as {
          id: number;
          username: string;
          is_superadmin: boolean;
          aktif: boolean;
        };

        if (target.is_superadmin && target.aktif) {
          const countRes = await client.query(
            'SELECT COUNT(*)::int AS cnt FROM sys_user WHERE is_superadmin = TRUE AND aktif = TRUE AND id <> $1',
            [id]
          );
          if (Number(countRes.rows[0]?.cnt ?? 0) === 0) {
            throw new Error('Tidak dapat menghapus satu-satunya Superadmin aktif.');
          }
        }

        await client.query('DELETE FROM sys_hak_akses WHERE user_id = $1', [id]);
        await client.query('DELETE FROM sys_user WHERE id = $1', [id]);
        await client.query('COMMIT');
        return { id: Number(target.id), username: String(target.username) };
      } catch (err) {
        await client.query('ROLLBACK').catch(() => undefined);
        throw err;
      } finally {
        client.release();
      }
    },
    () => {
      const store = loadStoreWithMaster();
      const target = store.users.find((u) => Number(u.id) === Number(id));
      if (!target) {
        throw new Error('Pengguna tidak ditemukan.');
      }
      if (target.is_superadmin && target.aktif) {
        const otherActiveSuperadmin = store.users.some(
          (u) => Number(u.id) !== Number(id) && u.is_superadmin && u.aktif
        );
        if (!otherActiveSuperadmin) {
          throw new Error('Tidak dapat menghapus satu-satunya Superadmin aktif.');
        }
      }
      store.users = store.users.filter((u) => Number(u.id) !== Number(id));
      store.master!.hakAkses = store.master!.hakAkses.filter(
        (a) => Number(a.user_id) !== Number(id)
      );
      saveStoreWithMaster(store);
      return { id: Number(target.id), username: target.username };
    }
  );
}

export async function getUserPermissionsMap(userId: number): Promise<Map<string, HakAksesItem>> {
  const users = await listUsersWithAccess();
  const target = users.find((u) => u.id === userId);
  const map = new Map<string, HakAksesItem>();
  if (target) {
    for (const a of target.hak_akses) {
      map.set(a.modul, a);
    }
  }
  return map;
}

export interface BarangCepatRowInput {
  nama: string;
  harga_modal: number;
  stok?: number | null;
  kode_supplier?: string | null;
  supplier_nama_baru?: string | null;
  barcode?: string;
}

export interface BarangCepatDefaultsInput {
  pakai_awalan?: boolean;
  prefix_kode?: string;
  margin_default?: number;
  pembulatan?: number;
  gudang_id?: number | null;
  kategori_id?: number | null;
  satuan_id?: number | null;
}

function calcHargaJualCepat(modal: number, margin: number, pembulatan: number): number {
  const raw = Math.max(0, modal) * (1 + Math.max(0, margin) / 100);
  if (pembulatan > 0) {
    return Math.round(raw / pembulatan) * pembulatan;
  }
  return Math.round(raw);
}

export async function getNextBarangKodeSuggestion(override?: {
  pakai_awalan?: boolean;
  prefix_kode?: string | null;
}): Promise<{
  nextKode: string;
  nextNumber: number;
  effectivePrefix: string;
  panjangNomor: number;
}> {
  const settings = await getSettings();
  const existingCodes = await runWithDb(
    async (pool) => {
      const res = await pool.query('SELECT kode FROM mst_barang');
      return res.rows.map((r) => String(r.kode));
    },
    () => {
      const store = getPreviewStore();
      const m = store.master as { barang?: Array<{ kode: string }> } | undefined;
      return m?.barang ? m.barang.map((b) => b.kode) : SEED_BARANG.map((b) => b.kode);
    }
  );
  const effectiveOverride =
    override && (override.pakai_awalan !== undefined || override.prefix_kode !== undefined)
      ? {
          pakai_awalan:
            override.pakai_awalan !== undefined
              ? override.pakai_awalan
              : Boolean(override.prefix_kode && override.prefix_kode.trim()),
          prefix_kode: override.prefix_kode,
        }
      : undefined;
  return computeNextSequentialBarangKode(existingCodes, settings.barang_kode_config, effectiveOverride);
}

export async function createBarangCepatBatch(
  rows: BarangCepatRowInput[],
  defaultsOverride: BarangCepatDefaultsInput,
  actor: { id: number; username: string }
): Promise<{
  items: BarangItem[];
  createdSuppliers: SupplierItem[];
}> {
  if (!rows.length) throw new Error('Minimal 1 barang harus diisi.');
  const settings = await getSettings();
  const cfg = settings.barang_cepat_config;
  const kodeCfg = settings.barang_kode_config;
  const kodeOverride =
    defaultsOverride.pakai_awalan !== undefined || defaultsOverride.prefix_kode !== undefined
      ? {
          pakai_awalan:
            defaultsOverride.pakai_awalan !== undefined
              ? defaultsOverride.pakai_awalan
              : Boolean(defaultsOverride.prefix_kode && defaultsOverride.prefix_kode.trim()),
          prefix_kode: defaultsOverride.prefix_kode,
        }
      : undefined;
  const marginDefault =
    defaultsOverride.margin_default !== undefined ? defaultsOverride.margin_default : cfg.margin_default;
  const pembulatan =
    defaultsOverride.pembulatan !== undefined ? defaultsOverride.pembulatan : cfg.pembulatan;
  const today = new Date().toISOString().slice(0, 10);

  for (const row of rows) {
    if (!row.nama?.trim()) throw new Error('Nama barang wajib diisi.');
    if (!Number.isFinite(Number(row.harga_modal)) || Number(row.harga_modal) < 0) {
      throw new Error(`Harga modal "${row.nama}" tidak valid (>= 0).`);
    }
    if (row.stok !== null && row.stok !== undefined) {
      if (!Number.isFinite(Number(row.stok)) || Number(row.stok) < 0) {
        throw new Error(`Stok awal "${row.nama}" tidak boleh negatif.`);
      }
    }
    if (row.kode_supplier?.trim()) {
      const supKode = row.kode_supplier.trim().toUpperCase();
      if (!isValidSupplierKode(supKode)) {
        throw new Error(`Kode supplier "${supKode}" wajib 3–4 huruf besar (A–Z).`);
      }
    }
  }

  const createdBarangIds: number[] = [];
  const createdSuppliers: SupplierItem[] = [];

  await runWithDb(
    async (pool) => {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const coaMap = await resolveCoaMappingPG(client);

        // Resolve or create kategori "Umum"
        let kategoriId = defaultsOverride.kategori_id ?? null;
        if (!kategoriId) {
          const katRes = await client.query(
            `SELECT id FROM mst_kategori WHERE LOWER(nama) = 'umum' OR UPPER(kode) = 'UMUM' LIMIT 1`
          );
          if (katRes.rows[0]) {
            kategoriId = Number(katRes.rows[0].id);
          } else {
            const insKat = await client.query(
              `INSERT INTO mst_kategori (kode, nama, deskripsi, aktif) VALUES ('UMUM', 'Umum', 'Kategori default Barang Cepat', TRUE) RETURNING id`
            );
            kategoriId = Number(insKat.rows[0].id);
          }
        }

        // Resolve satuan "Pcs"
        let satuanId = defaultsOverride.satuan_id ?? null;
        if (!satuanId) {
          const satRes = await client.query(
            `SELECT id FROM mst_satuan WHERE UPPER(kode) = 'PCS' OR LOWER(nama) = 'pcs' ORDER BY id LIMIT 1`
          );
          if (satRes.rows[0]) {
            satuanId = Number(satRes.rows[0].id);
          } else {
            const anySat = await client.query('SELECT id FROM mst_satuan WHERE aktif = TRUE ORDER BY id LIMIT 1');
            if (anySat.rows[0]) {
              satuanId = Number(anySat.rows[0].id);
            } else {
              const insSat = await client.query(
                `INSERT INTO mst_satuan (kode, nama, aktif) VALUES ('PCS', 'Pieces', TRUE) RETURNING id`
              );
              satuanId = Number(insSat.rows[0].id);
            }
          }
        }

        // Resolve gudang default
        let gudangId = defaultsOverride.gudang_id ?? null;
        if (!gudangId) {
          const gdgRes = await client.query('SELECT id FROM mst_gudang WHERE aktif = TRUE ORDER BY id LIMIT 1');
          gudangId = gdgRes.rows[0] ? Number(gdgRes.rows[0].id) : null;
        }

        const existingCodesRes = await client.query('SELECT kode FROM mst_barang');
        const existingCodes = existingCodesRes.rows.map((r) => String(r.kode));

        const supRes = await client.query('SELECT id, kode, nama FROM mst_supplier');
        const supByKode = new Map<string, { id: number; kode: string; nama: string }>();
        for (const s of supRes.rows) {
          supByKode.set(String(s.kode).toUpperCase(), {
            id: Number(s.id),
            kode: String(s.kode),
            nama: String(s.nama),
          });
        }

        for (let i = 0; i < rows.length; i++) {
          const row = rows[i];
          const kode = computeNextSequentialBarangKode(existingCodes, kodeCfg, kodeOverride).nextKode;
          existingCodes.push(kode);

          let supplierId: number | null = null;
          if (row.kode_supplier?.trim()) {
            const supKode = row.kode_supplier.trim().toUpperCase();
            const foundSup = supByKode.get(supKode);
            if (foundSup) {
              supplierId = foundSup.id;
            } else if (row.supplier_nama_baru?.trim()) {
              const insSup = await client.query(
                `INSERT INTO mst_supplier (kode, nama, kontak, telepon, email, alamat, npwp, termin_id, saldo_awal_hutang, aktif)
                 VALUES ($1,$2,'','','','','',NULL,0,TRUE) RETURNING *`,
                [supKode, row.supplier_nama_baru.trim()]
              );
              const sRow = insSup.rows[0] as SupplierItem;
              supplierId = Number(sRow.id);
              supByKode.set(supKode, { id: supplierId, kode: supKode, nama: row.supplier_nama_baru.trim() });
              createdSuppliers.push({ ...sRow, id: supplierId, saldo_awal_hutang: 0 });
            } else {
              throw new Error(
                `Supplier dengan kode "${supKode}" belum terdaftar. Buat supplier baru terlebih dahulu atau kosongkan kode supplier.`
              );
            }
          }

          const modal = roundMoney(Number(row.harga_modal));
          const hargaJual = calcHargaJualCepat(modal, marginDefault, pembulatan);
          const hasStok = row.stok !== null && row.stok !== undefined;
          const stokNum = hasStok ? roundQty(Number(row.stok)) : 0;

          const insBrg = await client.query(
            `INSERT INTO mst_barang (
              kode, barcode, nama, kategori_id, satuan_dasar_id, gudang_default_id, supplier_id,
              harga_beli, hpp_terakhir, harga_jual, harga_grosir,
              stok_awal, tgl_saldo_awal, gudang_saldo_awal_id, stok_minimum, boleh_minus,
              deskripsi, catatan, info_tambahan, aktif
            ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,0,FALSE,'','','Input cepat',TRUE)
            RETURNING id`,
            [
              kode,
              row.barcode?.trim() || null,
              row.nama.trim(),
              kategoriId,
              satuanId,
              gudangId,
              supplierId,
              modal,
              modal,
              hargaJual,
              hargaJual,
              stokNum,
              hasStok ? today : null,
              hasStok ? gudangId : null,
            ]
          );
          const barangId = Number(insBrg.rows[0].id);
          createdBarangIds.push(barangId);

          await client.query(
            `INSERT INTO mst_barang_satuan (barang_id, satuan_id, faktor_konversi, barcode_satuan, harga_jual_level, is_default_jual, is_default_beli)
             VALUES ($1,$2,1,$3,$4,TRUE,TRUE)`,
            [barangId, satuanId, row.barcode?.trim() || null, hargaJual]
          );

          if (hasStok && gudangId) {
            await client.query(
              `INSERT INTO inv_stok_gudang (barang_id, gudang_id, qty)
               VALUES ($1,$2,$3)
               ON CONFLICT (barang_id, gudang_id) DO UPDATE SET qty = EXCLUDED.qty, updated_at = NOW()`,
              [barangId, gudangId, stokNum]
            );
            if (stokNum > 0) {
              await client.query(
                `INSERT INTO inv_kartu_stok (tanggal, barang_id, gudang_id, jenis_transaksi, ref_id, no_bukti, qty_masuk, qty_keluar, saldo_akhir, hpp_satuan, keterangan, user_id)
                 VALUES ($1,$2,$3,'STOK_AWAL',$4,$5,$6,0,$6,$7,'Stok awal dari Barang Cepat',$8)`,
                [today, barangId, gudangId, barangId, `BC-${kode}`, stokNum, modal, actor.id]
              );
              const nilai = roundMoney(stokNum * modal);
              if (nilai > 0) {
                await postJournalPG(client, {
                  tanggal: today,
                  jenis_sumber: 'BARANG_CEPAT',
                  ref_id: barangId,
                  ref_no_bukti: kode,
                  keterangan: `Stok awal Barang Cepat ${kode} - ${row.nama.trim()}`,
                  user_id: actor.id,
                  lines: [
                    { coa_id: coaMap.persediaanId, debet: nilai, kredit: 0, keterangan: `Persediaan awal ${kode}` },
                    { coa_id: coaMap.modalSaldoAwalId, debet: 0, kredit: nilai, keterangan: `Saldo awal ${kode}` },
                  ],
                });
              }
            }
          }
        }

        await client.query('COMMIT');
      } catch (err) {
        await client.query('ROLLBACK');
        throw err;
      } finally {
        client.release();
      }
    },
    () => {
      const store = loadStoreWithTrx().store;
      const m = store.master!;
      const coaMap = resolveCoaMappingPreview(store);

      // Kategori Umum
      let kategoriId = defaultsOverride.kategori_id ?? null;
      if (!kategoriId) {
        const foundKat = m.kategori.find((k) => k.nama.toLowerCase() === 'umum' || k.kode.toUpperCase() === 'UMUM');
        if (foundKat) {
          kategoriId = foundKat.id;
        } else {
          kategoriId = nextId(m.kategori);
          m.kategori.push({
            id: kategoriId,
            kode: 'UMUM',
            nama: 'Umum',
            deskripsi: 'Kategori default Barang Cepat',
            aktif: true,
          });
        }
      }

      // Satuan Pcs
      let satuanId = defaultsOverride.satuan_id ?? null;
      if (!satuanId) {
        const foundSat = m.satuan.find((s) => s.kode.toUpperCase() === 'PCS' || s.nama.toLowerCase() === 'pcs') || m.satuan.find((s) => s.aktif);
        if (foundSat) {
          satuanId = foundSat.id;
        } else {
          satuanId = nextId(m.satuan);
          m.satuan.push({ id: satuanId, kode: 'PCS', nama: 'Pieces', aktif: true });
        }
      }

      // Gudang
      let gudangId = defaultsOverride.gudang_id ?? null;
      if (!gudangId) {
        gudangId = m.gudang.find((g) => g.aktif)?.id ?? m.gudang[0]?.id ?? null;
      }

      const existingCodes = m.barang.map((b) => b.kode);
      const supByKode = new Map(m.supplier.map((s) => [s.kode.toUpperCase(), s]));

      for (const row of rows) {
        const kode = computeNextSequentialBarangKode(existingCodes, kodeCfg, kodeOverride).nextKode;
        existingCodes.push(kode);

        let supplierId: number | null = null;
        if (row.kode_supplier?.trim()) {
          const supKode = row.kode_supplier.trim().toUpperCase();
          const foundSup = supByKode.get(supKode);
          if (foundSup) {
            supplierId = foundSup.id;
          } else if (row.supplier_nama_baru?.trim()) {
            const newSup: SupplierItem = {
              id: nextId(m.supplier),
              kode: supKode,
              nama: row.supplier_nama_baru.trim(),
              kontak: '',
              telepon: '',
              email: '',
              alamat: '',
              npwp: '',
              termin_id: null,
              saldo_awal_hutang: 0,
              aktif: true,
            };
            m.supplier.push(newSup);
            supByKode.set(supKode, newSup);
            supplierId = newSup.id;
            createdSuppliers.push(newSup);
          } else {
            throw new Error(
              `Supplier dengan kode "${supKode}" belum terdaftar. Buat supplier baru terlebih dahulu atau kosongkan kode supplier.`
            );
          }
        }

        const modal = roundMoney(Number(row.harga_modal));
        const hargaJual = calcHargaJualCepat(modal, marginDefault, pembulatan);
        const hasStok = row.stok !== null && row.stok !== undefined;
        const stokNum = hasStok ? roundQty(Number(row.stok)) : 0;

        const barangId = nextId(m.barang);
        m.barang.push({
          id: barangId,
          kode,
          barcode: row.barcode?.trim() || '',
          nama: row.nama.trim(),
          kategori_id: kategoriId,
          satuan_dasar_id: satuanId,
          gudang_default_id: gudangId,
          supplier_id: supplierId,
          harga_beli: modal,
          hpp_terakhir: modal,
          harga_jual: hargaJual,
          harga_grosir: hargaJual,
          stok_awal: stokNum,
          tgl_saldo_awal: hasStok ? today : null,
          gudang_saldo_awal_id: hasStok ? gudangId : null,
          stok_minimum: 0,
          boleh_minus: false,
          merek: '',
          deskripsi: '',
          catatan: '',
          info_tambahan: 'Input cepat',
          kustom_json: {},
          aktif: true,
        });
        createdBarangIds.push(barangId);

        m.barangSatuan.push({
          id: nextId(m.barangSatuan),
          barang_id: barangId,
          satuan_id: satuanId,
          faktor_konversi: 1,
          barcode_satuan: row.barcode?.trim() || '',
          harga_jual_level: hargaJual,
          is_default_jual: true,
          is_default_beli: true,
        });

        if (hasStok && gudangId) {
          m.stokGudang.push({
            id: nextId(m.stokGudang),
            barang_id: barangId,
            gudang_id: gudangId,
            qty: stokNum,
          });
          if (stokNum > 0) {
            m.kartuStok.push({
              id: nextId(m.kartuStok),
              tanggal: today,
              barang_id: barangId,
              gudang_id: gudangId,
              jenis_transaksi: 'STOK_AWAL',
              ref_id: barangId,
              no_bukti: `BC-${kode}`,
              qty_masuk: stokNum,
              qty_keluar: 0,
              saldo_akhir: stokNum,
              hpp_satuan: modal,
              keterangan: 'Stok awal dari Barang Cepat',
              user_id: actor.id,
            });
            const nilai = roundMoney(stokNum * modal);
            if (nilai > 0) {
              postJournalPreview(store, store.trx!, {
                tanggal: today,
                jenis_sumber: 'BARANG_CEPAT',
                ref_id: barangId,
                ref_no_bukti: kode,
                keterangan: `Stok awal Barang Cepat ${kode} - ${row.nama.trim()}`,
                user_id: actor.id,
                lines: [
                  { coa_id: coaMap.persediaanId, debet: nilai, kredit: 0, keterangan: `Persediaan awal ${kode}` },
                  { coa_id: coaMap.modalSaldoAwalId, debet: 0, kredit: nilai, keterangan: `Saldo awal ${kode}` },
                ],
              });
            }
          }
        }
      }

      saveStoreWithTrx(store);
    }
  );

  const all = await listBarang(true);
  const createdSet = new Set(createdBarangIds);
  return {
    items: all.filter((b) => createdSet.has(b.id)),
    createdSuppliers,
  };
}

export async function undoBarangCepat(
  barangId: number,
  actor: { id: number; username: string }
): Promise<void> {
  await runWithDb(
    async (pool) => {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const usedJual = await client.query('SELECT 1 FROM trx_jual_d WHERE barang_id = $1 LIMIT 1', [barangId]);
        const usedBeli = await client.query('SELECT 1 FROM trx_beli_d WHERE barang_id = $1 LIMIT 1', [barangId]);
        if ((usedJual.rowCount ?? 0) > 0 || (usedBeli.rowCount ?? 0) > 0) {
          throw new Error('Barang sudah digunakan pada transaksi sehingga tidak dapat dibatalkan.');
        }

        await client.query(`DELETE FROM inv_kartu_stok WHERE barang_id = $1 AND jenis_transaksi IN ('STOK_AWAL', 'SALDO_AWAL')`, [barangId]);
        await client.query('DELETE FROM inv_stok_gudang WHERE barang_id = $1', [barangId]);
        await client.query(
          `UPDATE acc_jurnal_h SET status = 'BATAL' WHERE jenis_sumber = 'BARANG_CEPAT' AND ref_id = $1`,
          [barangId]
        );
        await client.query('DELETE FROM mst_barang WHERE id = $1', [barangId]);
        await client.query('COMMIT');
      } catch (err) {
        await client.query('ROLLBACK');
        throw err;
      } finally {
        client.release();
      }
    },
    () => {
      const { store, trx } = loadStoreWithTrx();
      const m = store.master!;
      if (trx.jualD.some((d) => d.barang_id === barangId) || trx.beliD.some((d) => d.barang_id === barangId)) {
        throw new Error('Barang sudah digunakan pada transaksi sehingga tidak dapat dibatalkan.');
      }
      m.kartuStok = m.kartuStok.filter(
        (k) => !(k.barang_id === barangId && (k.jenis_transaksi === 'STOK_AWAL' || k.jenis_transaksi === 'SALDO_AWAL'))
      );
      m.stokGudang = m.stokGudang.filter((s) => s.barang_id !== barangId);
      for (const j of trx.jurnalH) {
        if (j.jenis_sumber === 'BARANG_CEPAT' && j.ref_id === barangId) {
          j.status = 'BATAL';
        }
      }
      m.barangSatuan = m.barangSatuan.filter((bs) => bs.barang_id !== barangId);
      m.barang = m.barang.filter((b) => b.id !== barangId);
      saveStoreWithTrx(store);
    }
  );

  await appendAuditLog({
    userId: actor.id,
    username: actor.username,
    modul: 'BARANG_CEPAT',
    aksi: 'HAPUS',
    recordId: String(barangId),
    dataBaru: { aksi: 'Urungkan input Barang Cepat' },
  });
}

export async function updateBarangCepat(
  barangId: number,
  row: BarangCepatRowInput,
  defaultsOverride: BarangCepatDefaultsInput,
  actor: { id: number; username: string }
): Promise<{
  item: BarangItem;
  createdSuppliers: SupplierItem[];
}> {
  if (!row.nama?.trim()) throw new Error('Nama barang wajib diisi.');
  if (!Number.isFinite(Number(row.harga_modal)) || Number(row.harga_modal) < 0) {
    throw new Error('Harga modal tidak valid (>= 0).');
  }
  if (row.stok !== null && row.stok !== undefined) {
    if (!Number.isFinite(Number(row.stok)) || Number(row.stok) < 0) {
      throw new Error('Stok awal tidak boleh negatif.');
    }
  }
  if (row.kode_supplier?.trim()) {
    const supKode = row.kode_supplier.trim().toUpperCase();
    if (!isValidSupplierKode(supKode)) {
      throw new Error(`Kode supplier "${supKode}" wajib 3–4 huruf besar (A–Z).`);
    }
  }

  const settings = await getSettings();
  const cfg = settings.barang_cepat_config;
  const marginDefault =
    defaultsOverride.margin_default !== undefined ? defaultsOverride.margin_default : cfg.margin_default;
  const pembulatan =
    defaultsOverride.pembulatan !== undefined ? defaultsOverride.pembulatan : cfg.pembulatan;
  const today = new Date().toISOString().slice(0, 10);
  const modal = roundMoney(Number(row.harga_modal));
  const hargaJual = calcHargaJualCepat(modal, marginDefault, pembulatan);
  const hasStok = row.stok !== null && row.stok !== undefined;
  const stokNum = hasStok ? roundQty(Number(row.stok)) : 0;

  const createdSuppliers: SupplierItem[] = [];

  await runWithDb(
    async (pool) => {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const brgRes = await client.query('SELECT * FROM mst_barang WHERE id = $1', [barangId]);
        if (!brgRes.rows[0]) throw new Error('Barang tidak ditemukan.');
        const existingBrg = brgRes.rows[0] as Record<string, unknown>;
        const kode = String(existingBrg.kode);

        const usedJual = await client.query('SELECT 1 FROM trx_jual_d WHERE barang_id = $1 LIMIT 1', [barangId]);
        const usedBeli = await client.query('SELECT 1 FROM trx_beli_d WHERE barang_id = $1 LIMIT 1', [barangId]);
        const hasTransactions = (usedJual.rowCount ?? 0) > 0 || (usedBeli.rowCount ?? 0) > 0;
        if (hasTransactions && Math.abs(stokNum - Number(existingBrg.stok_awal || 0)) > 0.0001) {
          throw new Error('Barang sudah dipakai transaksi sehingga stok awal tidak dapat diubah di Barang Cepat.');
        }

        let supplierId: number | null = null;
        if (row.kode_supplier?.trim()) {
          const supKode = row.kode_supplier.trim().toUpperCase();
          const supFound = await client.query('SELECT id FROM mst_supplier WHERE UPPER(kode) = $1 LIMIT 1', [supKode]);
          if (supFound.rows[0]) {
            supplierId = Number(supFound.rows[0].id);
          } else if (row.supplier_nama_baru?.trim()) {
            const insSup = await client.query(
              `INSERT INTO mst_supplier (kode, nama, kontak, telepon, email, alamat, npwp, termin_id, saldo_awal_hutang, aktif)
               VALUES ($1,$2,'','','','','',NULL,0,TRUE) RETURNING *`,
              [supKode, row.supplier_nama_baru.trim()]
            );
            const sRow = insSup.rows[0] as SupplierItem;
            supplierId = Number(sRow.id);
            createdSuppliers.push({ ...sRow, id: supplierId, saldo_awal_hutang: 0 });
          } else {
            throw new Error(`Supplier dengan kode "${supKode}" belum terdaftar.`);
          }
        }

        let gudangId =
          defaultsOverride.gudang_id ??
          (existingBrg.gudang_saldo_awal_id ? Number(existingBrg.gudang_saldo_awal_id) : null) ??
          (existingBrg.gudang_default_id ? Number(existingBrg.gudang_default_id) : null);
        if (!gudangId) {
          const gdgRes = await client.query('SELECT id FROM mst_gudang WHERE aktif = TRUE ORDER BY id LIMIT 1');
          gudangId = gdgRes.rows[0] ? Number(gdgRes.rows[0].id) : null;
        }

        await client.query(
          `UPDATE mst_barang SET
             nama = $2,
             supplier_id = $3,
             harga_beli = $4,
             hpp_terakhir = CASE WHEN $5 THEN hpp_terakhir ELSE $4 END,
             harga_jual = $6,
             harga_grosir = $6,
             stok_awal = CASE WHEN $5 THEN stok_awal ELSE $7 END,
             tgl_saldo_awal = CASE WHEN $5 THEN tgl_saldo_awal ELSE $8 END,
             gudang_saldo_awal_id = CASE WHEN $5 THEN gudang_saldo_awal_id ELSE $9 END,
             updated_at = NOW()
           WHERE id = $1`,
          [
            barangId,
            row.nama.trim(),
            supplierId,
            modal,
            hasTransactions,
            hargaJual,
            stokNum,
            hasStok ? today : null,
            hasStok ? gudangId : null,
          ]
        );

        await client.query(
          `UPDATE mst_barang_satuan SET harga_jual_level = $2 WHERE barang_id = $1 AND faktor_konversi = 1`,
          [barangId, hargaJual]
        );

        if (!hasTransactions && gudangId) {
          await client.query(`DELETE FROM inv_kartu_stok WHERE barang_id = $1 AND jenis_transaksi = 'STOK_AWAL'`, [barangId]);
          await client.query(`DELETE FROM inv_stok_gudang WHERE barang_id = $1`, [barangId]);
          await client.query(`UPDATE acc_jurnal_h SET status = 'BATAL' WHERE jenis_sumber = 'BARANG_CEPAT' AND ref_id = $1 AND status = 'POSTED'`, [barangId]);

          if (hasStok) {
            await client.query(
              `INSERT INTO inv_stok_gudang (barang_id, gudang_id, qty) VALUES ($1,$2,$3)`,
              [barangId, gudangId, stokNum]
            );
            if (stokNum > 0) {
              await client.query(
                `INSERT INTO inv_kartu_stok (tanggal, barang_id, gudang_id, jenis_transaksi, ref_id, no_bukti, qty_masuk, qty_keluar, saldo_akhir, hpp_satuan, keterangan, user_id)
                 VALUES ($1,$2,$3,'STOK_AWAL',$4,$5,$6,0,$6,$7,'Stok awal dari Barang Cepat',$8)`,
                [today, barangId, gudangId, barangId, `BC-${kode}`, stokNum, modal, actor.id]
              );
              const nilai = roundMoney(stokNum * modal);
              if (nilai > 0) {
                const coaMap = await resolveCoaMappingPG(client);
                await postJournalPG(client, {
                  tanggal: today,
                  jenis_sumber: 'BARANG_CEPAT',
                  ref_id: barangId,
                  ref_no_bukti: `${kode}-E${Date.now().toString().slice(-4)}`,
                  keterangan: `Penyesuaian Barang Cepat ${kode} - ${row.nama.trim()}`,
                  user_id: actor.id,
                  lines: [
                    { coa_id: coaMap.persediaanId, debet: nilai, kredit: 0, keterangan: `Persediaan awal ${kode}` },
                    { coa_id: coaMap.modalSaldoAwalId, debet: 0, kredit: nilai, keterangan: `Saldo awal ${kode}` },
                  ],
                });
              }
            }
          }
        }

        await client.query('COMMIT');
      } catch (err) {
        await client.query('ROLLBACK');
        throw err;
      } finally {
        client.release();
      }
    },
    () => {
      const { store, trx } = loadStoreWithTrx();
      const m = store.master!;
      const brg = m.barang.find((b) => b.id === barangId);
      if (!brg) throw new Error('Barang tidak ditemukan.');

      const hasTransactions =
        trx.jualD.some((d) => d.barang_id === barangId) ||
        trx.beliD.some((d) => d.barang_id === barangId);
      if (hasTransactions && Math.abs(stokNum - Number(brg.stok_awal || 0)) > 0.0001) {
        throw new Error('Barang sudah dipakai transaksi sehingga stok awal tidak dapat diubah di Barang Cepat.');
      }

      let supplierId: number | null = null;
      if (row.kode_supplier?.trim()) {
        const supKode = row.kode_supplier.trim().toUpperCase();
        const foundSup = m.supplier.find((s) => s.kode.toUpperCase() === supKode);
        if (foundSup) {
          supplierId = foundSup.id;
        } else if (row.supplier_nama_baru?.trim()) {
          const newSup: SupplierItem = {
            id: nextId(m.supplier),
            kode: supKode,
            nama: row.supplier_nama_baru.trim(),
            kontak: '',
            telepon: '',
            email: '',
            alamat: '',
            npwp: '',
            termin_id: null,
            saldo_awal_hutang: 0,
            aktif: true,
          };
          m.supplier.push(newSup);
          supplierId = newSup.id;
          createdSuppliers.push(newSup);
        } else {
          throw new Error(`Supplier dengan kode "${supKode}" belum terdaftar.`);
        }
      }

      const gudangId =
        defaultsOverride.gudang_id ??
        brg.gudang_saldo_awal_id ??
        brg.gudang_default_id ??
        m.gudang.find((g) => g.aktif)?.id ??
        m.gudang[0]?.id ??
        null;

      brg.nama = row.nama.trim();
      brg.supplier_id = supplierId;
      brg.harga_beli = modal;
      brg.harga_jual = hargaJual;
      brg.harga_grosir = hargaJual;
      if (!hasTransactions) {
        brg.hpp_terakhir = modal;
        brg.stok_awal = stokNum;
        brg.tgl_saldo_awal = hasStok ? today : null;
        brg.gudang_saldo_awal_id = hasStok ? gudangId : null;
      }

      for (const bs of m.barangSatuan) {
        if (bs.barang_id === barangId && bs.faktor_konversi === 1) {
          bs.harga_jual_level = hargaJual;
        }
      }

      if (!hasTransactions && gudangId) {
        m.kartuStok = m.kartuStok.filter(
          (k) => !(k.barang_id === barangId && k.jenis_transaksi === 'STOK_AWAL')
        );
        m.stokGudang = m.stokGudang.filter((s) => s.barang_id !== barangId);
        for (const j of trx.jurnalH) {
          if (j.jenis_sumber === 'BARANG_CEPAT' && j.ref_id === barangId && j.status === 'POSTED') {
            j.status = 'BATAL';
          }
        }
        if (hasStok) {
          m.stokGudang.push({
            id: nextId(m.stokGudang),
            barang_id: barangId,
            gudang_id: gudangId,
            qty: stokNum,
          });
          if (stokNum > 0) {
            m.kartuStok.push({
              id: nextId(m.kartuStok),
              tanggal: today,
              barang_id: barangId,
              gudang_id: gudangId,
              jenis_transaksi: 'STOK_AWAL',
              ref_id: barangId,
              no_bukti: `BC-${brg.kode}`,
              qty_masuk: stokNum,
              qty_keluar: 0,
              saldo_akhir: stokNum,
              hpp_satuan: modal,
              keterangan: 'Stok awal dari Barang Cepat',
              user_id: actor.id,
            });
            const nilai = roundMoney(stokNum * modal);
            if (nilai > 0) {
              const coaMap = resolveCoaMappingPreview(store);
              postJournalPreview(store, store.trx!, {
                tanggal: today,
                jenis_sumber: 'BARANG_CEPAT',
                ref_id: barangId,
                ref_no_bukti: `${brg.kode}-E${Date.now().toString().slice(-4)}`,
                keterangan: `Penyesuaian Barang Cepat ${brg.kode} - ${row.nama.trim()}`,
                user_id: actor.id,
                lines: [
                  { coa_id: coaMap.persediaanId, debet: nilai, kredit: 0, keterangan: `Persediaan awal ${brg.kode}` },
                  { coa_id: coaMap.modalSaldoAwalId, debet: 0, kredit: nilai, keterangan: `Saldo awal ${brg.kode}` },
                ],
              });
            }
          }
        }
      }

      saveStoreWithTrx(store);
    }
  );

  await appendAuditLog({
    userId: actor.id,
    username: actor.username,
    modul: 'BARANG_CEPAT',
    aksi: 'UBAH',
    recordId: String(barangId),
    dataBaru: { nama: row.nama.trim(), harga_modal: modal, harga_jual: hargaJual, stok: hasStok ? stokNum : null },
  });

  const all = await listBarang(true);
  const updated = all.find((b) => b.id === barangId);
  if (!updated) throw new Error('Barang tidak ditemukan setelah diperbarui.');
  return { item: updated, createdSuppliers };
}
