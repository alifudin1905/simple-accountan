import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import {
  DEFAULT_APP_KODE_MODAL_CONFIG,
  DEFAULT_KODE_MODAL_CONFIG,
  encodeKodeModal,
  normalizeAppKodeModalConfig,
  roundKodeModalAmount,
} from '../shared/kodeModal.ts';
import {
  getMasterBootstrap,
  listBarang,
  listSupplier,
  upsertBarang,
} from '../server/db/masterRepo.ts';
import { fallbackToPreviewMode } from '../server/db/pool.ts';
import { getPreviewStore, getSettings, savePreviewStore, type PreviewStore } from '../server/db/repository.ts';
import { listJurnal, listKartuStok } from '../server/db/trxInventoryAccRepo.ts';
import { createPembelian } from '../server/db/trxPurchaseRepo.ts';

const PREVIEW_PATH = path.resolve(process.cwd(), 'data', 'preview-store.json');
let originalRawPreview: string | null = null;

before(async () => {
  await fallbackToPreviewMode('Harga Modal PPN test suite runs against isolated Preview store');
  originalRawPreview = fs.existsSync(PREVIEW_PATH) ? fs.readFileSync(PREVIEW_PATH, 'utf-8') : null;
  getPreviewStore();
});

after(() => {
  if (originalRawPreview !== null) {
    const parsed = JSON.parse(originalRawPreview) as PreviewStore;
    savePreviewStore(parsed);
    fs.writeFileSync(PREVIEW_PATH, originalRawPreview, 'utf-8');
  } else if (fs.existsSync(PREVIEW_PATH)) {
    fs.unlinkSync(PREVIEW_PATH);
  }
});

describe('Harga Modal Termasuk PPN & Pembulatan Kode Modal', () => {
  it('1. encodeKodeModal membulatkan 318.570 ke Rp 1.000 menjadi 319.000 -> "caijc"', () => {
    const appCfg = normalizeAppKodeModalConfig(DEFAULT_APP_KODE_MODAL_CONFIG);
    assert.equal(appCfg.pembulatan, 1000);
    assert.equal(normalizeAppKodeModalConfig({ ...DEFAULT_KODE_MODAL_CONFIG, pembulatan: undefined }).pembulatan, 1000);
    assert.equal(roundKodeModalAmount(318570, 1000), 319000);
    assert.equal(encodeKodeModal(318570, appCfg), 'caijc');

    // Variasi pembulatan lain & pengaman nominal kecil (< 1000 tidak menjadi 0)
    assert.equal(encodeKodeModal(318570, { ...appCfg, pembulatan: 0 }), 'cahegja');
    assert.equal(encodeKodeModal(318570, { ...appCfg, pembulatan: 500 }), 'cahejb');
    assert.equal(encodeKodeModal(318570, { ...appCfg, pembulatan: 100 }), 'cahfjb');
    assert.equal(roundKodeModalAmount(450, 1000), 500);
    assert.equal(encodeKodeModal(450, appCfg), 'ejb');
    assert.equal(roundKodeModalAmount(75, 1000), 75);
  });

  it('2. Pembelian Rp 350.000 diskon 18% + PPN 11% mencatat harga_beli & hpp_terakhir Rp 318.570 ("caijc")', async () => {
    const [bootstrap, suppliers] = await Promise.all([getMasterBootstrap(), listSupplier()]);
    const supplier = suppliers[0];
    const gudang = bootstrap.gudang[0];
    const kategori = bootstrap.kategori[0];
    const satuan = bootstrap.satuan[0];
    assert.ok(supplier && gudang && kategori && satuan);

    const freshItem = await upsertBarang(
      null,
      {
        kode: 'TST-PPN-01',
        barcode: '',
        nama: 'Barang Uji PPN Modal',
        kategori_id: kategori.id,
        satuan_dasar_id: satuan.id,
        gudang_default_id: gudang.id,
        supplier_id: supplier.id,
        harga_beli: 0,
        hpp_terakhir: 0,
        harga_jual: 400000,
        harga_grosir: 380000,
        stok_awal: 0,
        gudang_saldo_awal_id: gudang.id,
        stok_minimum: 0,
        boleh_minus: false,
        merek: '',
        deskripsi: '',
        catatan: '',
        info_tambahan: '',
        aktif: true,
        satuan_list: [],
      },
      1
    );

    const beliRec = await createPembelian(
      {
        tanggal: '2026-12-03',
        no_faktur_supplier: 'SUP-318570',
        supplier_id: supplier.id,
        gudang_id: gudang.id,
        termin_id: null,
        cara_bayar: 'TUNAI',
        diskon_persen: 0,
        ppn_persen: 11,
        dibayar: 318570,
        status: 'POSTED',
        keterangan: 'Uji modal jadi inc. PPN',
        items: [
          {
            barang_id: freshItem.id,
            satuan_id: satuan.id,
            qty: 1,
            harga_satuan: 350000,
            diskon1_persen: 18,
            diskon2_persen: 0,
            diskon3_persen: 0,
          },
        ],
      },
      1
    );

    const barangAfter = (await listBarang()).find((b) => b.id === freshItem.id);
    assert.ok(barangAfter);
    assert.equal(barangAfter.harga_beli, 318570);
    assert.equal(barangAfter.hpp_terakhir, 318570);

    const settings = await getSettings();
    assert.equal(settings.kode_modal_config.pembulatan, 1000);
    assert.equal(encodeKodeModal(barangAfter.hpp_terakhir, settings.kode_modal_config), 'caijc');

    const kartu = (await listKartuStok({ barangId: freshItem.id })).filter(
      (k) => k.no_bukti === beliRec.no_bukti
    );
    assert.equal(kartu.length, 1);
    assert.equal(kartu[0].hpp_satuan, 318570);

    const jurnals = await listJurnal();
    const jurnal = jurnals.find((j) => j.jenis_sumber === 'PEMBELIAN' && j.ref_id === beliRec.id);
    assert.ok(jurnal);
    const totalDebet = jurnal.details.reduce((sum, d) => sum + d.debet, 0);
    const totalKredit = jurnal.details.reduce((sum, d) => sum + d.kredit, 0);
    assert.equal(totalDebet, 318570);
    assert.equal(totalKredit, 318570);
  });

  it('3. Pembelian multi-satuan dengan diskon nota + PPN 11% menghitung modal satuan dasar secara akurat', async () => {
    const [bootstrap, suppliers] = await Promise.all([getMasterBootstrap(), listSupplier()]);
    const supplier = suppliers[0];
    const gudang = bootstrap.gudang[0];
    const kategori = bootstrap.kategori[0];
    const pcs = bootstrap.satuan[0];
    const box = bootstrap.satuan.find((s) => s.id !== pcs.id) || pcs;

    const useKonversi = box.id !== pcs.id;
    const item = await upsertBarang(
      null,
      {
        kode: 'TST-PPN-02',
        barcode: '',
        nama: 'Barang Uji Multi Satuan PPN',
        kategori_id: kategori.id,
        satuan_dasar_id: pcs.id,
        gudang_default_id: gudang.id,
        supplier_id: supplier.id,
        harga_beli: 0,
        hpp_terakhir: 0,
        harga_jual: 120000,
        harga_grosir: 110000,
        stok_awal: 0,
        gudang_saldo_awal_id: gudang.id,
        stok_minimum: 0,
        boleh_minus: false,
        merek: '',
        deskripsi: '',
        catatan: '',
        info_tambahan: '',
        aktif: true,
        satuan_list: useKonversi
          ? [
              {
                satuan_id: box.id,
                faktor_konversi: 10,
                harga_jual_level: 1150000,
                barcode_satuan: '',
                is_default_jual: false,
                is_default_beli: true,
              },
            ]
          : [],
      },
      1
    );

    const qtyInput = useKonversi ? 1 : 10;
    const hargaInput = useKonversi ? 1000000 : 100000;

    // 1.000.000 - 10% = 900.000; - 5% nota = 855.000; + 11% PPN = 949.050 -> / 10 pcs = 94.905/pcs
    const beliRec = await createPembelian(
      {
        tanggal: '2026-12-03',
        no_faktur_supplier: 'SUP-94905',
        supplier_id: supplier.id,
        gudang_id: gudang.id,
        termin_id: null,
        cara_bayar: 'TUNAI',
        diskon_persen: 5,
        ppn_persen: 11,
        dibayar: 949050,
        status: 'POSTED',
        keterangan: 'Uji diskon nota + PPN multi satuan',
        items: [
          {
            barang_id: item.id,
            satuan_id: useKonversi ? box.id : pcs.id,
            qty: qtyInput,
            harga_satuan: hargaInput,
            diskon1_persen: 10,
            diskon2_persen: 0,
            diskon3_persen: 0,
          },
        ],
      },
      1
    );

    const barangAfter = (await listBarang()).find((b) => b.id === item.id);
    assert.ok(barangAfter);
    assert.equal(barangAfter.harga_beli, 94905);
    assert.equal(barangAfter.hpp_terakhir, 94905);

    const jurnal = (await listJurnal()).find(
      (j) => j.jenis_sumber === 'PEMBELIAN' && j.ref_id === beliRec.id
    );
    assert.ok(jurnal);
    const totalDebet = jurnal.details.reduce((sum, d) => sum + d.debet, 0);
    const totalKredit = jurnal.details.reduce((sum, d) => sum + d.kredit, 0);
    assert.equal(totalDebet, 949050);
    assert.equal(totalKredit, 949050);
  });
});
