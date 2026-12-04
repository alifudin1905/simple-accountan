import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import {
  createBarangCepatBatch,
  listBarang,
  listPelanggan,
  listSupplier,
  upsertSupplier,
} from '../server/db/masterRepo.ts';
import { fallbackToPreviewMode, isPgUnavailableError } from '../server/db/pool.ts';
import { getPreviewStore, savePreviewStore, type PreviewStore } from '../server/db/repository.ts';
import { listJurnal, listKartuStok } from '../server/db/trxInventoryAccRepo.ts';
import { createPembelian } from '../server/db/trxPurchaseRepo.ts';
import { createPenjualan } from '../server/db/trxSalesRepo.ts';
import {
  decodeKodeModal,
  DEFAULT_KODE_MODAL_CONFIG,
  encodeKodeModal,
  type KodeModalConfig,
} from '../shared/kodeModal.ts';
import {
  applyRowDelete,
  applyRowInsert,
  resolveGridKeyCommand,
} from '../src/lib/gridNavigation.ts';

const PREVIEW_PATH = path.resolve(process.cwd(), 'data', 'preview-store.json');
let originalRawPreview: string | null = null;

before(async () => {
  await fallbackToPreviewMode('Automated test suite runs against isolated Preview store');
  originalRawPreview = fs.existsSync(PREVIEW_PATH) ? fs.readFileSync(PREVIEW_PATH, 'utf-8') : null;
  // Ensure previewCache is initialized cleanly before tests run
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

describe('1. Penjualan dengan qty negatif (Retur inline)', () => {
  it('menambah stok, membuat jurnal seimbang, dan mengurangi piutang pelanggan', async () => {
    const barangAll = await listBarang();
    const pelangganAll = await listPelanggan();
    assert.ok(barangAll.length > 0);
    assert.ok(pelangganAll.length > 0);

    const targetBarang = barangAll[0];
    const targetPelanggan = pelangganAll[0];
    const gudangId = targetBarang.gudang_default_id || 1;
    const satuanId = targetBarang.satuan_dasar_id;

    // 1. Buat penjualan kredit 5 unit terlebih dahulu agar pelanggan punya sisa piutang
    const fakturJual = await createPenjualan(
      {
        tanggal: '2026-04-10',
        pelanggan_id: targetPelanggan.id,
        sales_id: null,
        gudang_id: gudangId,
        termin_id: null,
        cara_bayar: 'KREDIT',
        diskon_persen: 0,
        ppn_persen: 0,
        dibayar: 0,
        keterangan: 'Tes jual awal sebelum retur minus',
        items: [
          {
            barang_id: targetBarang.id,
            satuan_id: satuanId,
            qty: 5,
            harga_satuan: targetBarang.harga_jual,
            diskon_persen: 0,
          },
        ],
      },
      1
    );
    assert.equal(fakturJual.sisa_piutang, fakturJual.total);

    const stokSebelumRetur = (await listBarang()).find((b) => b.id === targetBarang.id)!.stok_total;

    // 2. Buat faktur penjualan kredit dengan qty -2 (retur)
    const fakturRetur = await createPenjualan(
      {
        tanggal: '2026-04-11',
        pelanggan_id: targetPelanggan.id,
        sales_id: null,
        gudang_id: gudangId,
        termin_id: null,
        cara_bayar: 'KREDIT',
        diskon_persen: 0,
        ppn_persen: 0,
        dibayar: 0,
        keterangan: 'Tes retur qty negatif',
        items: [
          {
            barang_id: targetBarang.id,
            satuan_id: satuanId,
            qty: -2,
            harga_satuan: targetBarang.harga_jual,
            diskon_persen: 0,
            ref_detail_id: fakturJual.details[0].id,
          },
        ],
      },
      1
    );

    assert.equal(fakturRetur.details[0].is_retur, true);
    assert.ok(fakturRetur.total < 0);

    // Stok harus bertambah +2
    const stokSesudahRetur = (await listBarang()).find((b) => b.id === targetBarang.id)!.stok_total;
    assert.equal(stokSesudahRetur, stokSebelumRetur + 2);

    // Jurnal terkait harus balance (total_debet === total_kredit > 0)
    const jurnals = await listJurnal();
    const jurnalRetur = jurnals.find((j) => j.ref_no_bukti === fakturRetur.no_bukti);
    assert.ok(jurnalRetur, 'Jurnal untuk faktur retur penjualan harus dibuat');
    assert.equal(jurnalRetur.total_debet, jurnalRetur.total_kredit);
    assert.ok(jurnalRetur.total_debet > 0);

    // Piutang pelanggan berkurang sebesar nilai retur (faktur awal terpotong FIFO)
    const store = getPreviewStore() as PreviewStore & {
      trx: { jualH: Array<{ id: number; sisa_piutang: number }> };
    };
    const updatedFakturJual = store.trx.jualH.find((j) => j.id === fakturJual.id)!;
    const expectedReduced = Math.max(0, fakturJual.total - Math.abs(fakturRetur.total));
    assert.equal(updatedFakturJual.sisa_piutang, expectedReduced);
  });
});

describe('2. Pembelian dengan qty negatif (Retur beli inline)', () => {
  it('menurunkan stok, mengurangi hutang supplier, tidak mengubah HPP rata-rata, dan menolak stok kurang', async () => {
    const barangAll = await listBarang();
    const supplierAll = await listSupplier();
    const targetBarang = barangAll.find((b) => !b.boleh_minus) || barangAll[0];
    const targetSupplier = supplierAll[0];
    const gudangId = targetBarang.gudang_default_id || 1;
    const satuanId = targetBarang.satuan_dasar_id;

    // 1. Pembelian kredit 6 unit untuk pastikan hutang & stok tersedia
    const beliAwal = await createPembelian(
      {
        tanggal: '2026-04-10',
        no_faktur_supplier: 'INV-TEST-01',
        supplier_id: targetSupplier.id,
        gudang_id: gudangId,
        termin_id: null,
        cara_bayar: 'KREDIT',
        diskon_persen: 0,
        ppn_persen: 0,
        dibayar: 0,
        status: 'POSTED',
        keterangan: 'Beli awal sebelum retur',
        items: [
          {
            barang_id: targetBarang.id,
            satuan_id: satuanId,
            qty: 6,
            harga_satuan: targetBarang.harga_beli,
            diskon1_persen: 0,
            diskon2_persen: 0,
            diskon3_persen: 0,
          },
        ],
      },
      1
    );

    const beforeBarang = (await listBarang()).find((b) => b.id === targetBarang.id)!;
    const stokSebelum = beforeBarang.stok_total;
    const hppSebelum = beforeBarang.hpp_terakhir;

    // 2. Pembelian qty -2 dengan harga berbeda tidak boleh mengubah HPP rata-rata
    const beliRetur = await createPembelian(
      {
        tanggal: '2026-04-11',
        no_faktur_supplier: 'RET-TEST-01',
        supplier_id: targetSupplier.id,
        gudang_id: gudangId,
        termin_id: null,
        cara_bayar: 'KREDIT',
        diskon_persen: 0,
        ppn_persen: 0,
        dibayar: 0,
        status: 'POSTED',
        keterangan: 'Retur beli qty minus',
        items: [
          {
            barang_id: targetBarang.id,
            satuan_id: satuanId,
            qty: -2,
            harga_satuan: targetBarang.harga_beli + 5000,
            diskon1_persen: 0,
            diskon2_persen: 0,
            diskon3_persen: 0,
            ref_detail_id: beliAwal.details[0].id,
          },
        ],
      },
      1
    );

    assert.equal(beliRetur.details[0].is_retur, true);
    assert.ok(beliRetur.total < 0);

    const afterBarang = (await listBarang()).find((b) => b.id === targetBarang.id)!;
    assert.equal(afterBarang.stok_total, stokSebelum - 2);
    assert.equal(afterBarang.hpp_terakhir, hppSebelum);

    // Hutang supplier pada beliAwal harus berkurang
    const store = getPreviewStore() as PreviewStore & {
      trx: { beliH: Array<{ id: number; sisa_hutang: number }> };
    };
    const updatedBeliAwal = store.trx.beliH.find((b) => b.id === beliAwal.id)!;
    assert.equal(
      updatedBeliAwal.sisa_hutang,
      Math.max(0, beliAwal.total - Math.abs(beliRetur.total))
    );

    // 3. Tolak qty negatif melebihi stok bila boleh_minus = false
    if (!afterBarang.boleh_minus) {
      await assert.rejects(
        () =>
          createPembelian(
            {
              tanggal: '2026-04-11',
              no_faktur_supplier: 'RET-OVER',
              supplier_id: targetSupplier.id,
              gudang_id: gudangId,
              termin_id: null,
              cara_bayar: 'TUNAI',
              diskon_persen: 0,
              ppn_persen: 0,
              dibayar: 0,
              status: 'POSTED',
              keterangan: 'Harus ditolak karena stok kurang',
              items: [
                {
                  barang_id: targetBarang.id,
                  satuan_id: satuanId,
                  qty: -(afterBarang.stok_total + 50),
                  harga_satuan: targetBarang.harga_beli,
                  diskon1_persen: 0,
                  diskon2_persen: 0,
                  diskon3_persen: 0,
                },
              ],
            },
            1
          ),
        /tidak mencukupi|kurang/i
      );
    }
  });
});

describe('3. Barang Cepat & Aturan Kode Supplier 3-4 Huruf', () => {
  it('membuat barang dengan stok awal (kartu stok & jurnal) vs tanpa stok awal, serta validasi kode supplier', async () => {
    const existingSuppliers = await listSupplier();
    const firstSupKode = existingSuppliers[0].kode; // mungkin format data lama atau 3-4 huruf
    // Pastikan kita punya supplier valid 3 huruf dulu
    const supValid = await upsertSupplier(null, {
      kode: 'ABC',
      nama: 'PT Abadi Bersinar Cahaya',
      kontak: '',
      telepon: '',
      email: '',
      alamat: '',
      npwp: '',
      termin_id: null,
      saldo_awal_hutang: 0,
      aktif: true,
    });
    assert.equal(supValid.kode, 'ABC');

    const jurnalBeforeCount = (await listJurnal()).length;

    // A. Barang Cepat DENGAN stok awal + supplier kode sudah ada ('ABC')
    const resWithStock = await createBarangCepatBatch(
      [
        {
          nama: 'Tes Barang Cepat Stok',
          harga_modal: 15000,
          stok: 10,
          kode_supplier: 'ABC',
        },
      ],
      {},
      { id: 1, username: 'admin' }
    );
    const brgWithStock = resWithStock.items[0];
    assert.equal(brgWithStock.stok_total, 10);
    assert.equal(brgWithStock.supplier_id, supValid.id);

    const kartu = await listKartuStok({ barangId: brgWithStock.id, limit: 20 });
    assert.ok(
      kartu.some((k) => k.jenis_transaksi === 'STOK_AWAL' && k.qty_masuk === 10),
      'Kartu stok STOK_AWAL harus tercatat'
    );

    const jurnalsAfterA = await listJurnal();
    assert.equal(jurnalsAfterA.length, jurnalBeforeCount + 1);
    assert.equal(jurnalsAfterA[0].jenis_sumber, 'BARANG_CEPAT');
    assert.equal(jurnalsAfterA[0].total_debet, 150000);
    assert.equal(jurnalsAfterA[0].total_kredit, 150000);

    // B. Barang Cepat TANPA stok awal (null) + kode supplier baru ('MAJU')
    const resNoStock = await createBarangCepatBatch(
      [
        {
          nama: 'Tes Barang Cepat Kosong',
          harga_modal: 20000,
          stok: null,
          kode_supplier: 'MAJU',
          supplier_nama_baru: 'CV Maju Terus',
        },
      ],
      {},
      { id: 1, username: 'admin' }
    );
    assert.equal(resNoStock.createdSuppliers.length, 1);
    assert.equal(resNoStock.createdSuppliers[0].kode, 'MAJU');
    const brgNoStock = resNoStock.items[0];
    assert.equal(brgNoStock.stok_total, 0);
    assert.equal(brgNoStock.supplier_id, resNoStock.createdSuppliers[0].id);

    const kartuEmpty = await listKartuStok({ barangId: brgNoStock.id, limit: 20 });
    assert.equal(kartuEmpty.length, 0, 'Stok kosong tidak boleh membuat kartu stok');
    assert.equal(
      (await listJurnal()).length,
      jurnalsAfterA.length,
      'Stok kosong tidak boleh membuat jurnal'
    );

    // C. Barang Cepat dengan kode supplier kosong (null)
    const resEmptySup = await createBarangCepatBatch(
      [
        {
          nama: 'Tes Barang Tanpa Supplier',
          harga_modal: 10000,
          stok: null,
          kode_supplier: null,
        },
      ],
      {},
      { id: 1, username: 'admin' }
    );
    assert.equal(resEmptySup.items[0].supplier_id, null);

    // D. Tolak kode supplier < 3 huruf atau > 4 huruf
    await assert.rejects(
      () =>
        createBarangCepatBatch(
          [{ nama: 'Invalid Sup 2', harga_modal: 1000, stok: null, kode_supplier: 'AB' }],
          {},
          { id: 1, username: 'admin' }
        ),
      /3–4 huruf/i
    );
    await assert.rejects(
      () =>
        createBarangCepatBatch(
          [{ nama: 'Invalid Sup 5', harga_modal: 1000, stok: null, kode_supplier: 'ABCDE' }],
          {},
          { id: 1, username: 'admin' }
        ),
      /3–4 huruf/i
    );
    await assert.rejects(
      () =>
        upsertSupplier(null, {
          kode: 'XY',
          nama: 'Invalid',
          kontak: '',
          telepon: '',
          email: '',
          alamat: '',
          npwp: '',
          termin_id: null,
          saldo_awal_hutang: 0,
          aktif: true,
        }),
      /3–4 huruf/i
    );
    assert.ok(firstSupKode.length > 0);
  });
});

describe('4. Navigasi Tab antar bagian form (Header ↔ Grid ↔ Pembayaran)', () => {
  it('Tab keluar grid ke Pembayaran, Shift+Tab ke Header, dan Tab saat autocomplete terbuka tetap di baris', () => {
    const cmdToPembayaran = resolveGridKeyCommand({
      key: 'Tab',
      shiftKey: false,
      editing: false,
      autocompleteOpen: false,
      rowCount: 3,
      colCount: 6,
      pos: { row: 1, col: 2 },
    });
    assert.deepEqual(cmdToPembayaran, { type: 'FOCUS_SECTION', section: 'PEMBAYARAN' });

    const cmdToHeader = resolveGridKeyCommand({
      key: 'Tab',
      shiftKey: true,
      editing: false,
      autocompleteOpen: false,
      rowCount: 3,
      colCount: 6,
      pos: { row: 0, col: 0 },
    });
    assert.deepEqual(cmdToHeader, { type: 'FOCUS_SECTION', section: 'HEADER' });

    const cmdSelectStay = resolveGridKeyCommand({
      key: 'Tab',
      shiftKey: false,
      editing: true,
      autocompleteOpen: true,
      rowCount: 3,
      colCount: 6,
      pos: { row: 0, col: 1 },
    });
    assert.deepEqual(cmdSelectStay, { type: 'SELECT_AUTOCOMPLETE_STAY' });
  });
});

describe('5. Operasi Grid ala Excel (Insert, Delete, Ctrl+Z, Panah)', () => {
  it('Insert menyisipkan baris di bawah aktif, Delete hanya saat !editing, Ctrl+Z undo, panah pindah sel', () => {
    // Insert menyisipkan tepat di bawah baris 1 (index 2)
    const insertCmd = resolveGridKeyCommand({
      key: 'Insert',
      editing: false,
      autocompleteOpen: false,
      rowCount: 3,
      colCount: 6,
      pos: { row: 1, col: 3 },
    });
    assert.deepEqual(insertCmd, { type: 'INSERT_ROW_BELOW', insertAt: 2 });

    const inserted = applyRowInsert(['r0', 'r1', 'r2'], insertCmd.insertAt, 'rNew');
    assert.deepEqual(inserted, ['r0', 'r1', 'rNew', 'r2']);

    // Delete saat editing: true TIDAK menghapus baris
    const deleteWhileEditing = resolveGridKeyCommand({
      key: 'Delete',
      editing: true,
      autocompleteOpen: false,
      rowCount: 4,
      colCount: 6,
      pos: { row: 1, col: 1 },
    });
    assert.deepEqual(deleteWhileEditing, { type: 'NONE' });

    // Delete saat editing: false menghapus baris aktif & pindah fokus ke atasnya
    const deleteCmd = resolveGridKeyCommand({
      key: 'Delete',
      editing: false,
      autocompleteOpen: false,
      rowCount: 4,
      colCount: 6,
      pos: { row: 2, col: 1 },
    });
    assert.deepEqual(deleteCmd, { type: 'DELETE_ROW', deleteAt: 2, nextFocusRow: 1 });

    const delResult = applyRowDelete(inserted, deleteCmd.deleteAt, () => 'empty');
    assert.deepEqual(delResult.rows, ['r0', 'r1', 'r2']);
    assert.equal(delResult.nextFocusRow, 1);

    // Ctrl+Z saat !editing memicu UNDO
    const undoCmd = resolveGridKeyCommand({
      key: 'z',
      ctrlKey: true,
      editing: false,
      autocompleteOpen: false,
      rowCount: 3,
      colCount: 6,
      pos: { row: 1, col: 1 },
    });
    assert.deepEqual(undoCmd, { type: 'UNDO' });

    // Panah berpindah antar kolom/baris saat !editing
    assert.deepEqual(
      resolveGridKeyCommand({
        key: 'ArrowRight',
        editing: false,
        autocompleteOpen: false,
        rowCount: 3,
        colCount: 6,
        pos: { row: 1, col: 2 },
      }),
      { type: 'MOVE_CELL', pos: { row: 1, col: 3 } }
    );
    assert.deepEqual(
      resolveGridKeyCommand({
        key: 'ArrowLeft',
        editing: false,
        autocompleteOpen: false,
        rowCount: 3,
        colCount: 6,
        pos: { row: 1, col: 2 },
      }),
      { type: 'MOVE_CELL', pos: { row: 1, col: 1 } }
    );
    assert.deepEqual(
      resolveGridKeyCommand({
        key: 'ArrowDown',
        editing: false,
        autocompleteOpen: false,
        rowCount: 3,
        colCount: 6,
        pos: { row: 0, col: 4 },
      }),
      { type: 'MOVE_CELL', pos: { row: 1, col: 4 } }
    );
    assert.deepEqual(
      resolveGridKeyCommand({
        key: 'ArrowUp',
        editing: false,
        autocompleteOpen: true,
        rowCount: 3,
        colCount: 6,
        pos: { row: 1, col: 1 },
      }),
      { type: 'MOVE_AUTOCOMPLETE', direction: 'up' }
    );
  });
});

describe('6. Kode Modal Khusus (Encode & Decode)', () => {
  it('mencocokkan contoh default dan melakukan round-trip lengkap', () => {
    assert.equal(encodeKodeModal(20000, DEFAULT_KODE_MODAL_CONFIG), 'bjd');
    assert.equal(encodeKodeModal(20500, DEFAULT_KODE_MODAL_CONFIG), 'bjejb');
    assert.equal(encodeKodeModal(15200, DEFAULT_KODE_MODAL_CONFIG), 'aebjb');
    assert.equal(encodeKodeModal(1750, DEFAULT_KODE_MODAL_CONFIG), 'ageja');
    assert.equal(encodeKodeModal(1750000, DEFAULT_KODE_MODAL_CONFIG), 'agejd');
    assert.equal(encodeKodeModal(100, DEFAULT_KODE_MODAL_CONFIG), 'ajb');
    assert.equal(encodeKodeModal(1, DEFAULT_KODE_MODAL_CONFIG), 'aa');

    const numbers = [1, 10, 100, 1750, 15200, 20000, 20500, 1750000, 12000000];
    for (const n of numbers) {
      const encoded = encodeKodeModal(n, DEFAULT_KODE_MODAL_CONFIG);
      const decoded = decodeKodeModal(encoded, DEFAULT_KODE_MODAL_CONFIG);
      assert.equal(decoded.valid, true, `Gagal decode ${encoded} untuk ${n}`);
      if (decoded.valid) {
        assert.equal(decoded.nilai, n);
      }
    }
  });

  it('mendukung pengaturan huruf kustom dan menolak kode tidak valid', () => {
    const customCfg: KodeModalConfig = {
      aktif: true,
      huruf_angka: 'zxcvbnmlkj', // 1=z,2=x,3=c,4=v,5=b,6=n,7=m,8=l,9=k,0=j
      huruf_nol: 'qwert', // 0=q,1=w,2=e,3=r,4=t
    };

    // 20500 -> digits "2050" + 1 extra zero ('w') => "xjbjw"
    const encoded = encodeKodeModal(20500, customCfg);
    assert.equal(encoded, 'xjbjw');
    const decoded = decodeKodeModal(encoded, customCfg);
    assert.deepEqual(decoded, { valid: true, nilai: 20500 });

    assert.equal(decodeKodeModal('', customCfg).valid, false);
    assert.equal(decodeKodeModal('a', customCfg).valid, false);
    assert.equal(decodeKodeModal('ab!', customCfg).valid, false);
  });
});

describe('7. PostgreSQL fallback detection (Connection terminated unexpectedly)', () => {
  it('mendeteksi Connection terminated unexpectedly dan error koneksi sebagai fallback ke Preview', () => {
    assert.equal(isPgUnavailableError(new Error('Connection terminated unexpectedly')), true);
    assert.equal(isPgUnavailableError(Object.assign(new Error('reset'), { code: 'ECONNRESET' })), true);
    assert.equal(isPgUnavailableError(Object.assign(new Error('shutdown'), { code: '57P01' })), true);
    assert.equal(isPgUnavailableError(Object.assign(new Error('conn fail'), { code: '08006' })), true);
    // Error aplikasi biasa (mis. duplicate key 23505) tidak boleh memicu fallback
    assert.equal(isPgUnavailableError(Object.assign(new Error('duplicate key'), { code: '23505' })), false);
  });
});
