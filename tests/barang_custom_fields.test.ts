import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import {
  DEFAULT_BARANG_FIELDS_CONFIG,
  SPARE_PART_BARANG_FIELDS_PRESET,
  getBarangFieldValue,
  normalizeBarangFieldsConfig,
  sanitizeKustomJson,
  validateBarangFieldsConfig,
} from '../shared/barangCustomFields.ts';
import {
  createBarangCepatBatch,
  getMasterBootstrap,
  listBarang,
  upsertBarang,
} from '../server/db/masterRepo.ts';
import { fallbackToPreviewMode } from '../server/db/pool.ts';
import {
  getPreviewStore,
  getSettings,
  savePreviewStore,
  updateBarangFieldsConfig,
  type PreviewStore,
} from '../server/db/repository.ts';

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
  await fallbackToPreviewMode('Barang merek & kolom kustom suite runs against isolated Preview store');
  originalRawPreview = fs.existsSync(PREVIEW_PATH) ? fs.readFileSync(PREVIEW_PATH, 'utf-8') : null;
  getPreviewStore();
});

after(() => {
  restorePreviewSnapshot();
});

describe('Konfigurasi Kolom Merek & Kolom Kustom Barang', () => {
  it('mendukung preset Spare Part (Used for Vehicle, No. Part / OEM, Lokasi Rak) dan validasi', () => {
    const preset = normalizeBarangFieldsConfig(SPARE_PART_BARANG_FIELDS_PRESET);
    const vehicleField = preset.fields.find((f) => f.key === 'kustom_1');
    assert.equal(vehicleField?.label, 'Used for Vehicle');
    assert.equal(vehicleField?.aktif, true);
    assert.equal(vehicleField?.tampil_di_tabel, true);

    const check = validateBarangFieldsConfig(preset);
    assert.equal(check.ok, true);

    const badCheck = validateBarangFieldsConfig({
      ...DEFAULT_BARANG_FIELDS_CONFIG,
      label_merek: '   ',
      tampilkan_merek: true,
    });
    // normalize falls back to default label_merek when empty/whitespace, so check remain valid
    assert.equal(badCheck.ok, true);
  });

  it('menyimpan dan memuat perubahan barang_fields_config melalui repository', async () => {
    restorePreviewSnapshot();
    const updatedCfg = {
      ...SPARE_PART_BARANG_FIELDS_PRESET,
      tampilkan_merek: true,
      label_merek: 'Brand / Merek',
      tampil_merek_di_tabel: true,
      fields: SPARE_PART_BARANG_FIELDS_PRESET.fields.map((f) =>
        f.key === 'kustom_4'
          ? { ...f, label: 'Garansi Resmi', aktif: true, tampil_di_tabel: true }
          : f.key === 'catatan'
            ? { ...f, aktif: false }
            : f
      ),
    };

    await updateBarangFieldsConfig(updatedCfg);
    const loaded = await getSettings();
    assert.equal(loaded.barang_fields_config.label_merek, 'Brand / Merek');
    assert.equal(
      loaded.barang_fields_config.fields.find((f) => f.key === 'kustom_1')?.label,
      'Used for Vehicle'
    );
    assert.equal(
      loaded.barang_fields_config.fields.find((f) => f.key === 'kustom_4')?.label,
      'Garansi Resmi'
    );
    assert.equal(
      loaded.barang_fields_config.fields.find((f) => f.key === 'catatan')?.aktif,
      false
    );
  });

  it('mengizinkan barang disimpan dengan merek kosong maupun terisi beserta kustom_json', async () => {
    restorePreviewSnapshot();
    const boot = await getMasterBootstrap();
    const satuanId = boot.satuan[0].id;
    const gudangId = boot.gudang[0].id;

    // 1. Barang tanpa merek (dikosongkan karena tidak jelas) + Used for Vehicle
    const noBrandItem = await upsertBarang(
      null,
      {
        kode: 'SP-NONAME-01',
        barcode: '',
        nama: 'Baut Oli Mesin M12 Universal',
        kategori_id: boot.kategori[0]?.id ?? null,
        satuan_dasar_id: satuanId,
        gudang_default_id: gudangId,
        harga_beli: 4000,
        hpp_terakhir: 4000,
        harga_jual: 7000,
        harga_grosir: 6000,
        stok_awal: 20,
        gudang_saldo_awal_id: gudangId,
        stok_minimum: 5,
        boleh_minus: false,
        merek: '',
        deskripsi: 'Baut drain plug universal',
        catatan: '',
        info_tambahan: '',
        kustom_json: {
          kustom_1: 'Avanza, Xenia, Rush, Terios',
          kustom_2: 'OEM-90341-12012',
        },
        aktif: true,
        satuan_list: [],
      },
      1
    );

    assert.equal(noBrandItem.merek, '');
    assert.equal(getBarangFieldValue(noBrandItem, 'kustom_1'), 'Avanza, Xenia, Rush, Terios');
    assert.equal(getBarangFieldValue(noBrandItem, 'kustom_2'), 'OEM-90341-12012');

    // 2. Update untuk mengisi merek lalu mengosongkannya kembali
    const withBrand = await upsertBarang(
      noBrandItem.id,
      {
        kode: noBrandItem.kode,
        barcode: '',
        nama: noBrandItem.nama,
        kategori_id: noBrandItem.kategori_id,
        satuan_dasar_id: noBrandItem.satuan_dasar_id,
        gudang_default_id: noBrandItem.gudang_default_id,
        harga_beli: 4000,
        hpp_terakhir: 4000,
        harga_jual: 7000,
        harga_grosir: 6000,
        stok_awal: 20,
        gudang_saldo_awal_id: gudangId,
        stok_minimum: 5,
        boleh_minus: false,
        merek: 'Denso',
        deskripsi: noBrandItem.deskripsi,
        catatan: '',
        info_tambahan: '',
        kustom_json: noBrandItem.kustom_json,
        aktif: true,
        satuan_list: noBrandItem.satuan_list,
      },
      1
    );
    assert.equal(withBrand.merek, 'Denso');

    const clearedBrand = await upsertBarang(
      noBrandItem.id,
      {
        kode: noBrandItem.kode,
        barcode: '',
        nama: noBrandItem.nama,
        kategori_id: noBrandItem.kategori_id,
        satuan_dasar_id: noBrandItem.satuan_dasar_id,
        gudang_default_id: noBrandItem.gudang_default_id,
        harga_beli: 4000,
        hpp_terakhir: 4000,
        harga_jual: 7000,
        harga_grosir: 6000,
        stok_awal: 20,
        gudang_saldo_awal_id: gudangId,
        stok_minimum: 5,
        boleh_minus: false,
        merek: null,
        deskripsi: noBrandItem.deskripsi,
        catatan: '',
        info_tambahan: '',
        kustom_json: { kustom_1: 'Universal Toyota/Daihatsu' },
        aktif: true,
        satuan_list: noBrandItem.satuan_list,
      },
      1
    );
    assert.equal(clearedBrand.merek, '');
    assert.equal(getBarangFieldValue(clearedBrand, 'kustom_1'), 'Universal Toyota/Daihatsu');

    // 3. Pastikan sanitizeKustomJson membuang key tak dikenal dan nilai kosong
    assert.deepEqual(
      sanitizeKustomJson({ kustom_1: ' Beat FI ', kustom_2: '   ', evil_key: 'hack' }),
      { kustom_1: 'Beat FI' }
    );
  });

  it('menjamin Barang Cepat menghasilkan merek kosong dan kustom_json valid', async () => {
    restorePreviewSnapshot();
    const res = await createBarangCepatBatch(
      [{ nama: 'Kampas Rem Depan', harga_modal: 35000, stok: 10 }],
      {},
      { id: 1, username: 'admin' }
    );
    assert.equal(res.items.length, 1);
    const list = await listBarang(true);
    const created = list.find((b) => b.id === res.items[0].id);
    assert.ok(created);
    assert.equal(created.merek, '');
    assert.deepEqual(created.kustom_json, {});
  });
});
