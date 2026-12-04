import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  mapCoaRow,
  mapGudangRow,
  mapKaryawanRow,
  mapKategoriRow,
  mapPelangganRow,
  mapSatuanRow,
  mapSupplierRow,
  mapTerminRow,
} from '../server/db/masterRepo.ts';
import {
  bayarHutangSchema,
  jurnalSchema,
  kasSchema,
  mutasiSchema,
  opnameSchema,
  pembelianSchema,
  penjualanSchema,
  returBeliSchema,
  returJualSchema,
  terimaPiutangSchema,
} from '../server/routes/transaksi.ts';
import { coerceFiniteNumber, formatZodError } from '../server/routes/zodHelpers.ts';

describe('Validasi Angka & Koersi PostgreSQL BIGINT/NUMERIC pada Transaksi & Master', () => {
  it('1. coerceFiniteNumber mengonversi string angka valid dan mempertahankan string kosong/invalid', () => {
    assert.equal(coerceFiniteNumber(42), 42);
    assert.equal(coerceFiniteNumber('1'), 1);
    assert.equal(coerceFiniteNumber(' 15000.5 '), 15000.5);
    assert.equal(coerceFiniteNumber('0'), 0);
    assert.equal(coerceFiniteNumber(''), '');
    assert.equal(coerceFiniteNumber('   '), '   ');
    assert.equal(coerceFiniteNumber('abc'), 'abc');
    assert.equal(coerceFiniteNumber(null), null);
    assert.equal(coerceFiniteNumber(undefined), undefined);
  });

  it('2. penjualanSchema & pembelianSchema menerima ID dan nominal berbentuk string angka (mis. PG BIGINT)', () => {
    const jualParsed = penjualanSchema.parse({
      tanggal: '2026-12-01',
      pelanggan_id: '1',
      sales_id: '2',
      gudang_id: '1',
      termin_id: null,
      cara_bayar: 'TUNAI',
      diskon_persen: '5',
      ppn_persen: '11',
      dibayar: '50000',
      keterangan: 'Tes jual string ID',
      items: [
        {
          barang_id: '10',
          satuan_id: '1',
          qty: '2.5',
          harga_satuan: '15000',
          diskon_persen: '0',
          ref_detail_id: null,
        },
      ],
    });

    assert.equal(typeof jualParsed.pelanggan_id, 'number');
    assert.equal(jualParsed.pelanggan_id, 1);
    assert.equal(jualParsed.gudang_id, 1);
    assert.equal(jualParsed.items[0].barang_id, 10);
    assert.equal(jualParsed.items[0].qty, 2.5);
    assert.equal(jualParsed.items[0].harga_satuan, 15000);

    const beliParsed = pembelianSchema.parse({
      tanggal: '2026-12-01',
      supplier_id: '3',
      gudang_id: '2',
      termin_id: '1',
      cara_bayar: 'KREDIT',
      diskon_persen: '0',
      ppn_persen: '11',
      dibayar: '0',
      status: 'POSTED',
      items: [
        {
          barang_id: '4',
          satuan_id: '1',
          qty: '12',
          harga_satuan: '8500.50',
          diskon1_persen: '2',
          diskon2_persen: '0',
          diskon3_persen: '0',
        },
      ],
    });
    assert.equal(beliParsed.supplier_id, 3);
    assert.equal(beliParsed.gudang_id, 2);
    assert.equal(beliParsed.items[0].harga_satuan, 8500.5);
  });

  it('3. opnameSchema, kasSchema, jurnalSchema, retur & pembayaran hutang/piutang menerima ID string angka', () => {
    const op = opnameSchema.parse({
      tanggal: '2026-12-01',
      gudang_id: '1',
      kategori_id: '2',
      items: [
        { barang_id: '5', stok_fisik: '0', sudah_dihitung: true, snapshot_stok_sistem: '3' },
        { barang_id: '6', stok_fisik: null, sudah_dihitung: false, snapshot_stok_sistem: '10' },
      ],
    });
    assert.equal(op.gudang_id, 1);
    assert.equal(op.kategori_id, 2);
    assert.equal(op.items[0].stok_fisik, 0);
    assert.equal(op.items[1].stok_fisik, null);

    const kas = kasSchema.parse({
      tanggal: '2026-12-01',
      jenis: 'KELUAR',
      coa_kas_id: '2',
      coa_lawan_id: '14',
      nominal: '125000',
    });
    assert.equal(kas.coa_kas_id, 2);
    assert.equal(kas.nominal, 125000);

    const jur = jurnalSchema.parse({
      tanggal: '2026-12-01',
      keterangan: 'Penyesuaian kas',
      lines: [
        { coa_id: '2', debet: '50000', kredit: '0' },
        { coa_id: '14', debet: '0', kredit: '50000' },
      ],
    });
    assert.equal(jur.lines[0].coa_id, 2);
    assert.equal(jur.lines[0].debet, 50000);

    const retJual = returJualSchema.parse({
      tanggal: '2026-12-01',
      jual_id: '8',
      pelanggan_id: '1',
      gudang_id: '1',
      items: [{ barang_id: '3', satuan_id: '1', qty: '1', harga_satuan: '5000' }],
    });
    assert.equal(retJual.jual_id, 8);

    const retBeli = returBeliSchema.parse({
      tanggal: '2026-12-01',
      beli_id: null,
      supplier_id: '2',
      gudang_id: '1',
      items: [{ barang_id: '3', satuan_id: '1', qty: '2', harga_satuan: '4000' }],
    });
    assert.equal(retBeli.supplier_id, 2);

    const tp = terimaPiutangSchema.parse({
      tanggal: '2026-12-01',
      pelanggan_id: '1',
      coa_kas_bank_id: '2',
      alokasi: [{ jual_id: '9', jumlah_bayar: '25000' }],
    });
    assert.equal(tp.alokasi[0].jual_id, 9);

    const bh = bayarHutangSchema.parse({
      tanggal: '2026-12-01',
      supplier_id: '1',
      coa_kas_bank_id: '2',
      alokasi: [{ beli_id: '4', jumlah_bayar: '75000' }],
    });
    assert.equal(bh.alokasi[0].beli_id, 4);

    const mut = mutasiSchema.parse({
      tanggal: '2026-12-01',
      gudang_asal_id: '1',
      gudang_tujuan_id: '2',
      items: [{ barang_id: '7', satuan_id: '1', qty: '5' }],
    });
    assert.equal(mut.gudang_asal_id, 1);
  });

  it('4. Input kosong/non-angka/negatif ditolak dan formatZodError menampilkan nama field dengan jelas', () => {
    const resEmpty = penjualanSchema.safeParse({
      tanggal: '2026-12-01',
      pelanggan_id: 1,
      gudang_id: '',
      cara_bayar: 'TUNAI',
      items: [{ barang_id: 1, satuan_id: 1, qty: 1, harga_satuan: 1000 }],
    });
    assert.equal(resEmpty.success, false);
    if (!resEmpty.success) {
      const msg = formatZodError(resEmpty.error);
      assert.ok(msg.includes('gudang_id'), `Pesan error harus menyebut gudang_id, dapat: ${msg}`);
      assert.ok(msg.includes('angka'), `Pesan error harus bahasa Indonesia, dapat: ${msg}`);
    }

    const resNested = penjualanSchema.safeParse({
      tanggal: '2026-12-01',
      pelanggan_id: 1,
      gudang_id: 1,
      cara_bayar: 'TUNAI',
      items: [{ barang_id: 1, satuan_id: 1, qty: 1, harga_satuan: 'abc' }],
    });
    assert.equal(resNested.success, false);
    if (!resNested.success) {
      const msg = formatZodError(resNested.error);
      assert.ok(msg.includes('items[0].harga_satuan'), `Harus menampilkan path nested, dapat: ${msg}`);
    }

    const resZeroQty = penjualanSchema.safeParse({
      tanggal: '2026-12-01',
      pelanggan_id: 1,
      gudang_id: 1,
      cara_bayar: 'TUNAI',
      items: [{ barang_id: 1, satuan_id: 1, qty: 0, harga_satuan: 1000 }],
    });
    assert.equal(resZeroQty.success, false);

    const resNegOpname = opnameSchema.safeParse({
      tanggal: '2026-12-01',
      gudang_id: 1,
      items: [{ barang_id: 1, stok_fisik: -1 }],
    });
    assert.equal(resNegOpname.success, false);
  });

  it('5. Row mapper PG di masterRepo mengonversi seluruh BIGINT/NUMERIC string menjadi JS number', () => {
    const kat = mapKategoriRow({ id: '1', kode: 'K1', nama: 'Minuman', deskripsi: '', aktif: true });
    assert.strictEqual(kat.id, 1);

    const sat = mapSatuanRow({ id: '2', kode: 'PCS', nama: 'Pcs', aktif: true });
    assert.strictEqual(sat.id, 2);

    const gdg = mapGudangRow({ id: '1', kode: 'GDG-01', nama: 'Utama', alamat: '', penanggung_jawab: '', aktif: true });
    assert.strictEqual(gdg.id, 1);

    const trm = mapTerminRow({ id: '3', kode: 'NET30', nama: 'Net 30', jumlah_hari: '30', aktif: true });
    assert.strictEqual(trm.id, 3);
    assert.strictEqual(trm.jumlah_hari, 30);

    const coa = mapCoaRow({
      id: '10',
      kode: '1-101',
      nama: 'Kas Kecil',
      tipe: 'ASET',
      parent_id: '1',
      saldo_normal: 'DEBET',
      is_header: false,
      aktif: true,
    });
    assert.strictEqual(coa.id, 10);
    assert.strictEqual(coa.parent_id, 1);

    const sup = mapSupplierRow({
      id: '4',
      kode: 'ABC',
      nama: 'PT ABC',
      termin_id: '3',
      saldo_awal_hutang: '250000.50',
      aktif: true,
    });
    assert.strictEqual(sup.id, 4);
    assert.strictEqual(sup.termin_id, 3);
    assert.strictEqual(sup.saldo_awal_hutang, 250000.5);

    const plg = mapPelangganRow({
      id: '5',
      kode: 'UMUM',
      nama: 'Pelanggan Umum',
      level_harga: 'UMUM',
      limit_kredit: '1000000',
      saldo_awal_piutang: '0',
      termin_id: null,
      aktif: true,
    });
    assert.strictEqual(plg.id, 5);
    assert.strictEqual(plg.limit_kredit, 1000000);
    assert.strictEqual(plg.termin_id, null);

    const kry = mapKaryawanRow({ id: '6', kode: 'K-1', nama: 'Budi', komisi_persen: '2.5', aktif: true });
    assert.strictEqual(kry.id, 6);
    assert.strictEqual(kry.komisi_persen, 2.5);
  });
});
