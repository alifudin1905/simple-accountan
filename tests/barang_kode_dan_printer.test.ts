import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import {
  DEFAULT_BARANG_KODE_CONFIG,
  computeNextSequentialBarangKode,
  suggestStorePrefix,
  validateBarangKodeConfig,
} from '../shared/barangKode.ts';
import {
  createBarangCepatBatch,
  getMasterBootstrap,
  getNextBarangKodeSuggestion,
  listBarang,
  listPelanggan,
  upsertBarang,
} from '../server/db/masterRepo.ts';
import { fallbackToPreviewMode } from '../server/db/pool.ts';
import {
  getPreviewStore,
  getSettings,
  savePreviewStore,
  updateAppBrandingSettings,
  updateBarangKodeConfig,
  type PreviewStore,
} from '../server/db/repository.ts';
import { createPenjualan, listPenjualan } from '../server/db/trxSalesRepo.ts';

const PREVIEW_PATH = path.resolve(process.cwd(), 'data', 'preview-store.json');
let originalRawPreview: string | null = null;

function restorePreviewSnapshot() {
  if (originalRawPreview !== null) {
    const parsed = JSON.parse(originalRawPreview) as PreviewStore;
    savePreviewStore(parsed);
    fs.writeFileSync(PREVIEW_PATH, originalRawPreview, 'utf-8');
  } else if (fs.existsSync(PREVIEW_PATH)) {
    fs.unlinkSync(PREVIEW_PATH);
  }
}

before(async () => {
  await fallbackToPreviewMode('Barang kode & printer orientation tests run against isolated Preview store');
  originalRawPreview = fs.existsSync(PREVIEW_PATH) ? fs.readFileSync(PREVIEW_PATH, 'utf-8') : null;
  getPreviewStore();
});

after(() => {
  restorePreviewSnapshot();
});

describe('Penomoran Kode Barang Berurutan, Celah (Gap-Filling), & Awalan Toko', () => {
  it('menghasilkan inisial awalan toko secara otomatis (Sumber Jaya -> SJ-) dan memvalidasi konfigurasi', () => {
    assert.equal(suggestStorePrefix('Sumber Jaya'), 'SJ-');
    assert.equal(suggestStorePrefix('Toko Sumber Jaya Abadi'), 'SJA-');
    assert.equal(suggestStorePrefix(''), 'TK-');

    const invalid = validateBarangKodeConfig({
      pakai_awalan: true,
      awalan_kode: '   ',
      panjang_nomor: 6,
      mulai_dari: 1,
    });
    assert.equal(invalid.ok, false);

    const valid = validateBarangKodeConfig({
      pakai_awalan: true,
      awalan_kode: 'sj-',
      panjang_nomor: 6,
      mulai_dari: 1,
    });
    assert.equal(valid.ok, true);
    if (valid.ok) {
      assert.equal(valid.config.awalan_kode, 'SJ-');
    }
  });

  it('mengisi celah nomor terlewati (000001, 000002, lompat ke 000100 -> rekomendasi 000003) di Master Barang & Barang Cepat', async () => {
    restorePreviewSnapshot();
    await updateBarangKodeConfig({ ...DEFAULT_BARANG_KODE_CONFIG });

    const boot = await getMasterBootstrap();
    const firstSuggested = await getNextBarangKodeSuggestion();
    assert.equal(firstSuggested.nextKode, '000001');

    // Input 1 -> 000001
    await upsertBarang(
      null,
      {
        kode: firstSuggested.nextKode,
        barcode: '',
        nama: 'Barang Urut Pertama',
        kategori_id: boot.kategori[0]?.id ?? null,
        satuan_dasar_id: boot.satuan[0]?.id ?? 1,
        gudang_default_id: boot.gudang[0]?.id ?? 1,
        supplier_id: null,
        harga_beli: 10000,
        hpp_terakhir: 10000,
        harga_jual: 15000,
        harga_grosir: 14000,
        stok_awal: 5,
        gudang_saldo_awal_id: boot.gudang[0]?.id ?? 1,
        stok_minimum: 1,
        boleh_minus: false,
        merek: '',
        deskripsi: '',
        catatan: '',
        info_tambahan: '',
        kustom_json: {},
        aktif: true,
        satuan_list: [],
      },
      1
    );

    const secondSuggested = await getNextBarangKodeSuggestion();
    assert.equal(secondSuggested.nextKode, '000002');

    // Input 2 -> 000002
    await upsertBarang(
      null,
      {
        kode: secondSuggested.nextKode,
        barcode: '',
        nama: 'Barang Urut Kedua',
        kategori_id: boot.kategori[0]?.id ?? null,
        satuan_dasar_id: boot.satuan[0]?.id ?? 1,
        gudang_default_id: boot.gudang[0]?.id ?? 1,
        supplier_id: null,
        harga_beli: 10000,
        hpp_terakhir: 10000,
        harga_jual: 15000,
        harga_grosir: 14000,
        stok_awal: 5,
        gudang_saldo_awal_id: boot.gudang[0]?.id ?? 1,
        stok_minimum: 1,
        boleh_minus: false,
        merek: '',
        deskripsi: '',
        catatan: '',
        info_tambahan: '',
        kustom_json: {},
        aktif: true,
        satuan_list: [],
      },
      1
    );

    // Lompat manual ke 000100 (nomor 3..99 kosong)
    await upsertBarang(
      null,
      {
        kode: '000100',
        barcode: '',
        nama: 'Barang Lompat Seratus',
        kategori_id: boot.kategori[0]?.id ?? null,
        satuan_dasar_id: boot.satuan[0]?.id ?? 1,
        gudang_default_id: boot.gudang[0]?.id ?? 1,
        supplier_id: null,
        harga_beli: 12000,
        hpp_terakhir: 12000,
        harga_jual: 18000,
        harga_grosir: 17000,
        stok_awal: 5,
        gudang_saldo_awal_id: boot.gudang[0]?.id ?? 1,
        stok_minimum: 1,
        boleh_minus: false,
        merek: '',
        deskripsi: '',
        catatan: '',
        info_tambahan: '',
        kustom_json: {},
        aktif: true,
        satuan_list: [],
      },
      1
    );

    // Rekomendasi berikutnya harus kembali ke 000003!
    const gapSuggested = await getNextBarangKodeSuggestion();
    assert.equal(gapSuggested.nextKode, '000003');

    // Barang Cepat tanpa override harus mengikuti urutan gap-filling yang sama: 000003 lalu 000004
    const batchRes = await createBarangCepatBatch(
      [
        { nama: 'Cepat Isi Celah Tiga', harga_modal: 5000, stok: 2 },
        { nama: 'Cepat Isi Celah Empat', harga_modal: 6000, stok: 2 },
      ],
      {},
      { id: 1, username: 'admin' }
    );
    assert.deepEqual(
      batchRes.items.map((x) => x.kode),
      ['000003', '000004']
    );

    // Simulasi melompati kode yang penuh sampai tepat sebelum 000100 -> 000099 lalu lompat ke 000101
    const simulated = computeNextSequentialBarangKode(
      ['000001', '000002', '000003', '000100'],
      { ...DEFAULT_BARANG_KODE_CONFIG, mulai_dari: 99 }
    );
    assert.equal(simulated.nextKode, '000099');
    const skipExisting = computeNextSequentialBarangKode(
      ['000099', '000100'],
      { ...DEFAULT_BARANG_KODE_CONFIG, mulai_dari: 99 }
    );
    assert.equal(skipExisting.nextKode, '000101');
  });

  it('mendukung saklar aktif/nonaktif awalan identitas toko (SJ-000001) tanpa merusak kode lama', async () => {
    restorePreviewSnapshot();

    // Aktifkan awalan SJ-
    await updateBarangKodeConfig({
      pakai_awalan: true,
      awalan_kode: 'SJ-',
      panjang_nomor: 6,
      mulai_dari: 1,
    });

    const s1 = await getNextBarangKodeSuggestion();
    assert.equal(s1.nextKode, 'SJ-000001');

    const batch1 = await createBarangCepatBatch(
      [
        { nama: 'Barang Toko SJ 1', harga_modal: 10000, stok: 1 },
        { nama: 'Barang Toko SJ 2', harga_modal: 10000, stok: 1 },
      ],
      {},
      { id: 1, username: 'admin' }
    );
    assert.deepEqual(
      batch1.items.map((x) => x.kode),
      ['SJ-000001', 'SJ-000002']
    );

    // Lompat ke SJ-000100
    const boot = await getMasterBootstrap();
    await upsertBarang(
      null,
      {
        kode: 'SJ-000100',
        barcode: '',
        nama: 'Barang SJ Seratus',
        kategori_id: boot.kategori[0]?.id ?? null,
        satuan_dasar_id: boot.satuan[0]?.id ?? 1,
        gudang_default_id: boot.gudang[0]?.id ?? 1,
        supplier_id: null,
        harga_beli: 10000,
        hpp_terakhir: 10000,
        harga_jual: 15000,
        harga_grosir: 14000,
        stok_awal: 2,
        gudang_saldo_awal_id: boot.gudang[0]?.id ?? 1,
        stok_minimum: 1,
        boleh_minus: false,
        merek: '',
        deskripsi: '',
        catatan: '',
        info_tambahan: '',
        kustom_json: {},
        aktif: true,
        satuan_list: [],
      },
      1
    );

    const sGap = await getNextBarangKodeSuggestion();
    assert.equal(sGap.nextKode, 'SJ-000003');

    // Nonaktifkan awalan toko -> kembali ke angka murni 000001
    await updateBarangKodeConfig({
      pakai_awalan: false,
      awalan_kode: 'SJ-',
      panjang_nomor: 6,
      mulai_dari: 1,
    });
    const sNoPrefix = await getNextBarangKodeSuggestion();
    assert.equal(sNoPrefix.nextKode, '000001');
  });
});

describe('Edit Kode Barang Setelah Penjualan & Orientasi Printer A4/A5', () => {
  it('mengizinkan pengeditan kode barang setelah terjadi penjualan dan mencegah kode duplikat', async () => {
    restorePreviewSnapshot();
    const allBarang = await listBarang();
    const pelangganList = await listPelanggan();
    assert.ok(allBarang.length >= 2);
    assert.ok(pelangganList.length >= 1);

    const target = allBarang[0];
    const other = allBarang[1];
    const pelanggan = pelangganList[0];

    const faktur = await createPenjualan(
      {
        tanggal: '2026-05-12',
        pelanggan_id: pelanggan.id,
        sales_id: null,
        gudang_id: target.gudang_default_id || 1,
        termin_id: null,
        cara_bayar: 'TUNAI',
        diskon_persen: 0,
        ppn_persen: 0,
        dibayar: target.harga_jual,
        keterangan: 'Tes edit kode setelah terjual',
        items: [
          {
            barang_id: target.id,
            satuan_id: target.satuan_dasar_id,
            qty: 1,
            harga_satuan: target.harga_jual,
            diskon_persen: 0,
          },
        ],
      },
      1
    );

    // Edit kode barang target setelah terjual
    const newCode = 'SJ-EDIT-9001';
    const updated = await upsertBarang(
      target.id,
      {
        kode: newCode,
        barcode: target.barcode,
        nama: target.nama,
        kategori_id: target.kategori_id,
        satuan_dasar_id: target.satuan_dasar_id,
        gudang_default_id: target.gudang_default_id,
        supplier_id: target.supplier_id,
        harga_beli: target.harga_beli ?? 0,
        hpp_terakhir: target.hpp_terakhir ?? 0,
        harga_jual: target.harga_jual,
        harga_grosir: target.harga_grosir,
        stok_awal: target.stok_awal,
        gudang_saldo_awal_id: target.gudang_saldo_awal_id,
        stok_minimum: target.stok_minimum,
        boleh_minus: target.boleh_minus,
        merek: target.merek,
        deskripsi: target.deskripsi,
        catatan: target.catatan,
        info_tambahan: target.info_tambahan,
        kustom_json: target.kustom_json || {},
        aktif: target.aktif,
        satuan_list: target.satuan_list.map((s) => ({
          satuan_id: s.satuan_id,
          faktor_konversi: s.faktor_konversi,
          barcode_satuan: s.barcode_satuan,
          harga_jual_level: s.harga_jual_level,
          is_default_jual: s.is_default_jual,
          is_default_beli: s.is_default_beli,
        })),
      },
      1
    );

    assert.equal(updated.kode, newCode);

    // Pastikan faktur lama tetap valid dan menampilkan kode baru via relasi barang_id
    const sales = await listPenjualan();
    const foundFaktur = sales.find((f) => f.id === faktur.id);
    assert.ok(foundFaktur);
    assert.equal(foundFaktur.details[0]?.barang_kode, newCode);

    // Pastikan kode duplikat dengan barang lain ditolak dengan pesan ramah
    await assert.rejects(
      () =>
        upsertBarang(
          target.id,
          {
            kode: other.kode,
            barcode: target.barcode,
            nama: target.nama,
            kategori_id: target.kategori_id,
            satuan_dasar_id: target.satuan_dasar_id,
            gudang_default_id: target.gudang_default_id,
            supplier_id: target.supplier_id,
            harga_beli: target.harga_beli ?? 0,
            hpp_terakhir: target.hpp_terakhir ?? 0,
            harga_jual: target.harga_jual,
            harga_grosir: target.harga_grosir,
            stok_awal: target.stok_awal,
            gudang_saldo_awal_id: target.gudang_saldo_awal_id,
            stok_minimum: target.stok_minimum,
            boleh_minus: target.boleh_minus,
            merek: target.merek,
            deskripsi: target.deskripsi,
            catatan: target.catatan,
            info_tambahan: target.info_tambahan,
            kustom_json: target.kustom_json || {},
            aktif: target.aktif,
            satuan_list: [],
          },
          1
        ),
      /sudah digunakan/i
    );
  });

  it('menyimpan orientasi cetak A4/A5 (Portrait / Landscape) pada pengaturan aplikasi', async () => {
    restorePreviewSnapshot();
    await updateAppBrandingSettings({
      nama_perusahaan: 'Sumber Jaya',
      alamat: 'Jl. Merdeka 1',
      telepon: '08123456789',
      npwp: '',
      printer_ukuran_kertas: 'A4',
      printer_orientasi: 'LANDSCAPE',
      footer_nota: 'Terima kasih',
      tema_default: 'light',
      date_region: 'id-ID',
    });

    const settings = await getSettings();
    assert.equal(settings.printer_ukuran_kertas, 'A4');
    assert.equal(settings.printer_orientasi, 'LANDSCAPE');
  });
});
