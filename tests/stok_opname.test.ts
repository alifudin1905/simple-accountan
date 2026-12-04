import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import {
  getMasterBootstrap,
  listBarang,
  upsertBarang,
} from '../server/db/masterRepo.ts';
import { fallbackToPreviewMode } from '../server/db/pool.ts';
import { getPreviewStore, savePreviewStore, type PreviewStore } from '../server/db/repository.ts';
import {
  cancelOpname,
  createOpname,
  getOpnameItemsByKategori,
  listJurnal,
  listKartuStok,
  listOpname,
  postOpnameDraft,
  StokSistemBerubahError,
  tutupBukuPeriode,
  updateOpnameDraft,
} from '../server/db/trxInventoryAccRepo.ts';
import { resolveOpnameGridKeyCommand } from '../src/lib/gridNavigation.ts';

const PREVIEW_PATH = path.resolve(process.cwd(), 'data', 'preview-store.json');
let originalRawPreview: string | null = null;

before(async () => {
  await fallbackToPreviewMode('Stok Opname test suite runs against isolated Preview store');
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

describe('Stok Opname — Kategori, Draft, Posting, Snapshot Conflict, Batal & Keyboard', () => {
  it('1. getOpnameItemsByKategori memuat hanya barang aktif kategori terpilih terurut A-Z beserta stok gudang', async () => {
    const bootstrap = await getMasterBootstrap();
    const categories = bootstrap.kategori;
    const warehouses = bootstrap.gudang;
    assert.ok(categories.length > 0);
    assert.ok(warehouses.length > 0);

    const cat = categories[0];
    const gdg = warehouses[0];

    const barangAll = await listBarang();
    const baseItem = barangAll[0];
    const inactiveItem = await upsertBarang(
      null,
      {
        kode: 'OPN-INACT',
        barcode: '',
        nama: 'AAA Barang Nonaktif Opname',
        kategori_id: cat.id,
        satuan_dasar_id: baseItem.satuan_dasar_id,
        supplier_id: baseItem.supplier_id,
        gudang_default_id: gdg.id,
        harga_beli: 5000,
        hpp_terakhir: 5000,
        harga_jual: 8000,
        harga_grosir: 7500,
        stok_awal: 0,
        gudang_saldo_awal_id: gdg.id,
        stok_minimum: 0,
        aktif: false,
        boleh_minus: false,
        deskripsi: '',
        catatan: '',
        info_tambahan: '',
        satuan_list: [],
      },
      1
    );

    const items = await getOpnameItemsByKategori(gdg.id, cat.id);
    assert.ok(items.length > 0, 'Kategori harus memuat barang aktif');
    assert.equal(
      items.some((x) => x.barang_id === inactiveItem.id),
      false,
      'Barang nonaktif tidak boleh ikut dimuat'
    );
    assert.ok(
      items.every((x) => x.kategori_id === cat.id),
      'Semua item harus berasal dari kategori terpilih'
    );

    const sortedNames = [...items].sort((a, b) =>
      a.nama.toLowerCase().localeCompare(b.nama.toLowerCase()) || a.kode.localeCompare(b.kode)
    );
    assert.deepEqual(
      items.map((i) => i.barang_id),
      sortedNames.map((i) => i.barang_id),
      'Urutan default harus A-Z berdasarkan nama'
    );

    const emptyCategoryItems = await getOpnameItemsByKategori(gdg.id, 999999);
    assert.deepEqual(emptyCategoryItems, []);
  });

  it('2. Draft menyimpan baris terhitung (termasuk 0) & belum dihitung tanpa ubah stok/jurnal, lalu Posting hanya sesuaikan baris terhitung', async () => {
    const bootstrap = await getMasterBootstrap();
    const warehouses = bootstrap.gudang;
    const categories = bootstrap.kategori;
    const gdgId = warehouses[0].id;
    const catId = categories[0].id;

    const allBarang = await listBarang();
    const catItems = allBarang.filter((b) => b.aktif && b.kategori_id === catId);
    assert.ok(catItems.length >= 2, 'Butuh minimal 2 barang aktif di kategori pertama untuk uji draft/posting');

    const itemCountedZero = catItems[0];
    const itemUncounted = catItems[1];

    const getGdgStock = (bId: number, items: typeof allBarang) =>
      items.find((b) => b.id === bId)?.stok_per_gudang.find((s) => s.gudang_id === gdgId)?.qty ?? 0;

    const stockZeroBefore = getGdgStock(itemCountedZero.id, allBarang);
    const stockUncountedBefore = getGdgStock(itemUncounted.id, allBarang);
    const kartuBefore = (await listKartuStok({ limit: 500 })).length;
    const jurnalBefore = (await listJurnal()).length;

    // A. Simpan Draft dengan 1 baris stok_fisik = 0 (sudah dihitung!) & 1 baris belum dihitung (null)
    const draft = await createOpname(
      {
        tanggal: '2026-05-01',
        gudang_id: gdgId,
        kategori_id: catId,
        jenis: 'OPNAME',
        status: 'DRAFT',
        hitung_buta: true,
        keterangan: 'Uji simpan draft opname',
        items: [
          {
            barang_id: itemCountedZero.id,
            sudah_dihitung: true,
            stok_fisik: 0,
            snapshot_stok_sistem: stockZeroBefore,
            keterangan: 'Kosong di rak',
          },
          {
            barang_id: itemUncounted.id,
            sudah_dihitung: false,
            stok_fisik: null,
            snapshot_stok_sistem: stockUncountedBefore,
            keterangan: 'Belum dicek',
          },
        ],
      },
      1
    );

    assert.equal(draft.status, 'DRAFT');
    assert.equal(draft.hitung_buta, true);
    assert.equal(draft.details[0].sudah_dihitung, true);
    assert.equal(draft.details[0].stok_fisik, 0);
    assert.equal(draft.details[1].sudah_dihitung, false);
    assert.equal(draft.details[1].stok_fisik, null);

    // Pastikan stok, kartu stok, dan jurnal BELUM berubah saat status DRAFT
    const barangAfterDraft = await listBarang();
    assert.equal(getGdgStock(itemCountedZero.id, barangAfterDraft), stockZeroBefore);
    assert.equal(getGdgStock(itemUncounted.id, barangAfterDraft), stockUncountedBefore);
    assert.equal((await listKartuStok({ limit: 500 })).length, kartuBefore);
    assert.equal((await listJurnal()).length, jurnalBefore);

    // B. Update Draft terlebih dahulu sebelum posting
    const updatedDraft = await updateOpnameDraft(draft.id, {
      tanggal: '2026-05-02',
      gudang_id: gdgId,
      kategori_id: catId,
      jenis: 'OPNAME',
      status: 'DRAFT',
      hitung_buta: false,
      keterangan: 'Uji update draft',
      items: [
        {
          barang_id: itemCountedZero.id,
          sudah_dihitung: true,
          stok_fisik: 0,
          snapshot_stok_sistem: stockZeroBefore,
          keterangan: 'Tetap nol',
        },
        {
          barang_id: itemUncounted.id,
          sudah_dihitung: false,
          stok_fisik: null,
          snapshot_stok_sistem: stockUncountedBefore,
          keterangan: 'Dilewati',
        },
      ],
    });
    assert.equal(updatedDraft.tanggal, '2026-05-02');
    assert.equal(updatedDraft.hitung_buta, false);

    // C. Posting Draft -> hanya itemCountedZero yang berubah jadi 0, itemUncounted tetap tidak tersentuh
    const posted = await postOpnameDraft(draft.id, null, 1);
    assert.equal(posted.status, 'POSTED');

    const barangAfterPost = await listBarang();
    assert.equal(getGdgStock(itemCountedZero.id, barangAfterPost), 0, 'Stok fisik 0 harus memposting stok menjadi 0');
    assert.equal(
      getGdgStock(itemUncounted.id, barangAfterPost),
      stockUncountedBefore,
      'Baris belum dihitung tidak boleh mengubah stok'
    );

    const kartuZero = await listKartuStok({ barangId: itemCountedZero.id, limit: 20 });
    const kartuUncounted = await listKartuStok({ barangId: itemUncounted.id, limit: 20 });
    if (stockZeroBefore !== 0) {
      assert.ok(kartuZero.some((k) => k.no_bukti === posted.no_bukti && k.jenis_transaksi === 'OPNAME'));
    }
    assert.equal(
      kartuUncounted.some((k) => k.no_bukti === posted.no_bukti),
      false,
      'Baris belum dihitung tidak boleh masuk kartu stok'
    );

    const jurnals = await listJurnal();
    const jurnalOpname = jurnals.find((j) => j.ref_no_bukti === posted.no_bukti);
    if (stockZeroBefore !== 0) {
      assert.ok(jurnalOpname, 'Jurnal penyesuaian harus dibuat');
      assert.equal(jurnalOpname.total_debet, jurnalOpname.total_kredit);
    }

    // D. Batalkan dokumen opname -> stok harus kembali ke semula & jurnal dibalik
    await cancelOpname(posted.id, 'Koreksi input salah hitung', 1);
    const afterCancelList = await listOpname({ status: 'BATAL' });
    const canceledDoc = afterCancelList.find((o) => o.id === posted.id);
    assert.ok(canceledDoc);
    assert.equal(canceledDoc.alasan_batal, 'Koreksi input salah hitung');

    const barangAfterCancel = await listBarang();
    assert.equal(getGdgStock(itemCountedZero.id, barangAfterCancel), stockZeroBefore);
    if (stockZeroBefore !== 0) {
      const kartuBatal = await listKartuStok({ barangId: itemCountedZero.id, limit: 20 });
      assert.ok(kartuBatal.some((k) => k.jenis_transaksi === 'BATAL_OPNAME' && k.no_bukti === posted.no_bukti));
      const jrList = await listJurnal();
      assert.ok(jrList.some((j) => j.no_bukti.startsWith('JR-') && j.keterangan.includes(posted.no_bukti)));
    }
  });

  it('3. Validasi menolak stok fisik negatif, barang duplikat, dan posting tanpa baris terhitung', async () => {
    const { gudang: warehouses } = await getMasterBootstrap();
    const barang = (await listBarang()).filter((b) => b.aktif);
    const gdgId = warehouses[0].id;

    await assert.rejects(
      () =>
        createOpname(
          {
            tanggal: '2026-05-03',
            gudang_id: gdgId,
            status: 'DRAFT',
            keterangan: '',
            items: [{ barang_id: barang[0].id, sudah_dihitung: true, stok_fisik: -3, keterangan: '' }],
          },
          1
        ),
      /tidak boleh negatif/i
    );

    await assert.rejects(
      () =>
        createOpname(
          {
            tanggal: '2026-05-03',
            gudang_id: gdgId,
            status: 'DRAFT',
            keterangan: '',
            items: [
              { barang_id: barang[0].id, sudah_dihitung: true, stok_fisik: 5, keterangan: '' },
              { barang_id: barang[0].id, sudah_dihitung: true, stok_fisik: 6, keterangan: '' },
            ],
          },
          1
        ),
      /dua kali/i
    );

    await assert.rejects(
      () =>
        createOpname(
          {
            tanggal: '2026-05-03',
            gudang_id: gdgId,
            status: 'POSTED',
            keterangan: '',
            items: [{ barang_id: barang[0].id, sudah_dihitung: false, stok_fisik: null, keterangan: '' }],
          },
          1
        ),
      /Minimal 1 barang harus diisi Stok Fisik/i
    );
  });

  it('4. Deteksi perubahan stok sistem saat posting (StokSistemBerubahError) dan override force_stok_berubah', async () => {
    const { gudang: warehouses } = await getMasterBootstrap();
    const gdgAsal = warehouses[0];

    const targetItem = (await listBarang()).find(
      (b) => b.aktif && (b.stok_per_gudang.find((s) => s.gudang_id === gdgAsal.id)?.qty ?? 0) >= 5
    )!;
    assert.ok(targetItem, 'Butuh barang dengan stok >= 5 di gudang pertama');

    const snapshotStock = targetItem.stok_per_gudang.find((s) => s.gudang_id === gdgAsal.id)!.qty;

    // Simulasi stok berubah di gudang setelah opname dimuat (transaksi lain mengurangi 2 unit)
    await createOpname(
      {
        tanggal: '2026-05-04',
        gudang_id: gdgAsal.id,
        jenis: 'PENYESUAIAN',
        status: 'POSTED',
        keterangan: 'Penyesuaian di tengah hitung opname',
        items: [{ barang_id: targetItem.id, sudah_dihitung: true, stok_fisik: snapshotStock - 2, keterangan: '' }],
      },
      1
    );

    // Posting tanpa force_stok_berubah harus melempar StokSistemBerubahError
    await assert.rejects(
      () =>
        createOpname(
          {
            tanggal: '2026-05-04',
            gudang_id: gdgAsal.id,
            status: 'POSTED',
            keterangan: 'Snapshot lama',
            items: [
              {
                barang_id: targetItem.id,
                sudah_dihitung: true,
                stok_fisik: snapshotStock + 1,
                snapshot_stok_sistem: snapshotStock,
                keterangan: '',
              },
            ],
          },
          1
        ),
      (err: unknown) => {
        assert.ok(err instanceof StokSistemBerubahError);
        assert.equal(err.code, 'STOK_SISTEM_BERUBAH');
        assert.equal(err.changedItems.length, 1);
        assert.equal(err.changedItems[0].snapshot_stok_sistem, snapshotStock);
        assert.equal(err.changedItems[0].live_stok_sistem, snapshotStock - 2);
        return true;
      }
    );

    // Dengan force_stok_berubah: true -> selisih dihitung dari stok terkini (snapshotStock - 2)
    const forced = await createOpname(
      {
        tanggal: '2026-05-04',
        gudang_id: gdgAsal.id,
        status: 'POSTED',
        force_stok_berubah: true,
        keterangan: 'Paksa posting dengan stok terkini',
        items: [
          {
            barang_id: targetItem.id,
            sudah_dihitung: true,
            stok_fisik: snapshotStock + 1,
            snapshot_stok_sistem: snapshotStock,
            keterangan: '',
          },
        ],
      },
      1
    );
    assert.equal(forced.details[0].stok_sistem, snapshotStock - 2);
    assert.equal(forced.details[0].selisih, 3);
  });

  it('5. Pembatalan opname menghormati kunci periode tutup buku', async () => {
    const { gudang: warehouses } = await getMasterBootstrap();
    const item = (await listBarang()).find((b) => b.aktif)!;
    const posted = await createOpname(
      {
        tanggal: '2026-05-05',
        gudang_id: warehouses[0].id,
        status: 'POSTED',
        keterangan: 'Uji tutup buku',
        items: [{ barang_id: item.id, sudah_dihitung: true, stok_fisik: 10, keterangan: '' }],
      },
      1
    );

    await tutupBukuPeriode('2026-05-10', 'Kunci Mei awal', 1);

    await assert.rejects(
      () => cancelOpname(posted.id, 'Coba batal setelah tutup buku', 1),
      /tutup buku/i
    );
  });

  it('6. Keyboard grid khusus opname (resolveOpnameGridKeyCommand): Enter di Stok Fisik turun ke baris berikut', () => {
    // Enter saat editing di kolom Stok Fisik (col 2) -> turun ke row berikut col 2
    assert.deepEqual(
      resolveOpnameGridKeyCommand({
        key: 'Enter',
        editing: true,
        autocompleteOpen: false,
        rowCount: 5,
        colCount: 4,
        pos: { row: 1, col: 2 },
        stokFisikCol: 2,
      }),
      { type: 'COMMIT_AND_NEXT', nextPos: { row: 2, col: 2 } }
    );

    // Enter saat tidak editing di Stok Fisik -> mulai edit
    assert.deepEqual(
      resolveOpnameGridKeyCommand({
        key: 'Enter',
        editing: false,
        autocompleteOpen: false,
        rowCount: 5,
        colCount: 4,
        pos: { row: 1, col: 2 },
        stokFisikCol: 2,
      }),
      { type: 'ENTER_EDIT' }
    );

    // Insert menyisipkan baris di bawah, Delete saat !editing menghapus baris
    assert.deepEqual(
      resolveOpnameGridKeyCommand({
        key: 'Insert',
        editing: false,
        autocompleteOpen: false,
        rowCount: 3,
        colCount: 4,
        pos: { row: 0, col: 2 },
        stokFisikCol: 2,
      }),
      { type: 'INSERT_ROW_BELOW', insertAt: 1 }
    );

    assert.deepEqual(
      resolveOpnameGridKeyCommand({
        key: 'Delete',
        editing: false,
        autocompleteOpen: false,
        rowCount: 3,
        colCount: 4,
        pos: { row: 2, col: 2 },
        stokFisikCol: 2,
      }),
      { type: 'DELETE_ROW', deleteAt: 2, nextFocusRow: 1 }
    );

    // Tab pindah bagian ke PEMBAYARAN (Footer), Shift+Tab ke HEADER
    assert.deepEqual(
      resolveOpnameGridKeyCommand({
        key: 'Tab',
        shiftKey: false,
        editing: false,
        autocompleteOpen: false,
        rowCount: 3,
        colCount: 4,
        pos: { row: 1, col: 2 },
        stokFisikCol: 2,
      }),
      { type: 'FOCUS_SECTION', section: 'PEMBAYARAN' }
    );

    assert.deepEqual(
      resolveOpnameGridKeyCommand({
        key: 'Tab',
        shiftKey: true,
        editing: false,
        autocompleteOpen: false,
        rowCount: 3,
        colCount: 4,
        pos: { row: 0, col: 0 },
        stokFisikCol: 2,
      }),
      { type: 'FOCUS_SECTION', section: 'HEADER' }
    );
  });
});
