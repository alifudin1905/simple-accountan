import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import {
  getMasterBootstrap,
  listBarang,
  listPelanggan,
  listSupplier,
  upsertBarang,
} from '../server/db/masterRepo.ts';
import { fallbackToPreviewMode } from '../server/db/pool.ts';
import {
  getPreviewStore,
  savePreviewStore,
  type PreviewStore,
} from '../server/db/repository.ts';
import { listJurnal, listKartuStok } from '../server/db/trxInventoryAccRepo.ts';
import {
  cancelPembelian,
  createBayarHutang,
  createPembelian,
  updatePembelian,
} from '../server/db/trxPurchaseRepo.ts';
import {
  cancelPenjualan,
  createPenjualan,
  createTerimaPiutang,
  updatePenjualan,
} from '../server/db/trxSalesRepo.ts';
import { resolveEnvFilePath } from '../server/loadEnv.ts';
import { requireSuperadmin, type AuthRequest } from '../server/middleware/auth.ts';

const PREVIEW_PATH = path.resolve(process.cwd(), 'data', 'preview-store.json');
let originalRawPreview: string | null = null;

before(async () => {
  await fallbackToPreviewMode('Admin Edit Transaksi & Env Location tests run against isolated Preview store');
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

describe('Administrator Edit Transaksi & Secure .env Location', () => {
  it('1. resolveEnvFilePath membaca lokasi eksternal dari .env.location secara aman', () => {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'toko-env-loc-'));
    const secureFolder = path.join(tempDir, 'ProgramData', 'TokoApp');
    fs.mkdirSync(secureFolder, { recursive: true });
    const secureEnvPath = path.join(secureFolder, '.env');
    fs.writeFileSync(secureEnvPath, 'PORT=3000\n', 'utf-8');

    const pointerFile = path.join(tempDir, '.env.location');
    fs.writeFileSync(pointerFile, `# Komentar\n"${secureEnvPath}"\n`, 'utf-8');

    const prevDotenvConfigPath = process.env.DOTENV_CONFIG_PATH;
    delete process.env.DOTENV_CONFIG_PATH;
    try {
      const resolved = resolveEnvFilePath(tempDir);
      assert.equal(resolved, path.resolve(secureEnvPath));
    } finally {
      if (prevDotenvConfigPath !== undefined) {
        process.env.DOTENV_CONFIG_PATH = prevDotenvConfigPath;
      }
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });

  it('2. requireSuperadmin menolak user non-admin (403) dan mengizinkan Administrator', () => {
    let statusCode = 200;
    let bodyJson: unknown = null;
    let nextCalled = false;

    const fakeRes = {
      status(code: number) {
        statusCode = code;
        return this;
      },
      json(payload: unknown) {
        bodyJson = payload;
        return this;
      },
    };

    const kasirReq = {
      user: {
        id: 2,
        username: 'kasir',
        nama_lengkap: 'Kasir',
        role: 'KASIR',
        is_superadmin: false,
        aktif: true,
        shortcut_json: '{}',
        created_at: new Date().toISOString(),
      },
    } as unknown as AuthRequest;

    requireSuperadmin(kasirReq, fakeRes as never, () => {
      nextCalled = true;
    });
    assert.equal(nextCalled, false);
    assert.equal(statusCode, 403);
    assert.ok((bodyJson as { error?: string })?.error);

    statusCode = 200;
    nextCalled = false;
    const adminReq = {
      user: {
        id: 1,
        username: 'admin',
        nama_lengkap: 'Administrator',
        role: 'SUPERADMIN',
        is_superadmin: true,
        aktif: true,
        shortcut_json: '{}',
        created_at: new Date().toISOString(),
      },
    } as unknown as AuthRequest;

    requireSuperadmin(adminReq, fakeRes as never, () => {
      nextCalled = true;
    });
    assert.equal(nextCalled, true);
    assert.equal(statusCode, 200);
  });

  it('3. updatePenjualan menjaga no_bukti, menghitung ulang stok & jurnal net-zero setelah multi-edit dan pembatalan', async () => {
    const [bootstrap, pelanggans, suppliers] = await Promise.all([
      getMasterBootstrap(),
      listPelanggan(),
      listSupplier(),
    ]);
    const pelanggan = pelanggans[0];
    const supplier = suppliers[0];
    const gudang = bootstrap.gudang[0];
    const kategori = bootstrap.kategori[0];
    const satuan = bootstrap.satuan[0];
    assert.ok(pelanggan && supplier && gudang && kategori && satuan);

    const item = await upsertBarang(
      null,
      {
        kode: 'TST-EDIT-JUAL-01',
        barcode: '',
        nama: 'Barang Uji Edit Penjualan',
        kategori_id: kategori.id,
        satuan_dasar_id: satuan.id,
        gudang_default_id: gudang.id,
        supplier_id: supplier.id,
        harga_beli: 50000,
        hpp_terakhir: 50000,
        harga_jual: 75000,
        harga_grosir: 70000,
        stok_awal: 10,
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

    const created = await createPenjualan(
      {
        tanggal: '2026-12-03',
        pelanggan_id: pelanggan.id,
        sales_id: null,
        gudang_id: gudang.id,
        termin_id: null,
        cara_bayar: 'TUNAI',
        diskon_persen: 0,
        ppn_persen: 0,
        dibayar: 150000,
        keterangan: 'Penjualan awal',
        items: [
          {
            barang_id: item.id,
            satuan_id: satuan.id,
            qty: 2,
            harga_satuan: 75000,
            diskon_persen: 0,
          },
        ],
      },
      1
    );
    assert.equal(created.total, 150000);

    // Edit 1: ubah ke 4 pcs @ 80.000
    const edited1 = await updatePenjualan(
      created.id,
      {
        tanggal: '2026-12-03',
        pelanggan_id: pelanggan.id,
        sales_id: null,
        gudang_id: gudang.id,
        termin_id: null,
        cara_bayar: 'TUNAI',
        diskon_persen: 0,
        ppn_persen: 0,
        dibayar: 320000,
        keterangan: 'Edit ke-1 admin',
        items: [
          {
            barang_id: item.id,
            satuan_id: satuan.id,
            qty: 4,
            harga_satuan: 80000,
            diskon_persen: 0,
          },
        ],
      },
      1
    );
    assert.equal(edited1.no_bukti, created.no_bukti);
    assert.equal(edited1.total, 320000);

    let barangNow = (await listBarang()).find((b) => b.id === item.id);
    assert.equal(barangNow?.stok_total, 6);

    // Edit 2: ubah ke KREDIT 3 pcs @ 85.000 + PPN 10%
    const edited2 = await updatePenjualan(
      created.id,
      {
        tanggal: '2026-12-03',
        pelanggan_id: pelanggan.id,
        sales_id: null,
        gudang_id: gudang.id,
        termin_id: null,
        cara_bayar: 'KREDIT',
        diskon_persen: 0,
        ppn_persen: 10,
        dibayar: 0,
        keterangan: 'Edit ke-2 admin kredit',
        items: [
          {
            barang_id: item.id,
            satuan_id: satuan.id,
            qty: 3,
            harga_satuan: 85000,
            diskon_persen: 0,
          },
        ],
      },
      1
    );
    assert.equal(edited2.no_bukti, created.no_bukti);
    assert.equal(edited2.status, 'BELUM_LUNAS');
    assert.equal(edited2.sisa_piutang, 280500);

    barangNow = (await listBarang()).find((b) => b.id === item.id);
    assert.equal(barangNow?.stok_total, 7);

    // Pastikan jika ada pelunasan piutang aktif, edit ditolak
    const coaKas = bootstrap.coa.find((c) => c.tipe === 'ASET' && c.kode.startsWith('1-10'));
    await createTerimaPiutang(
      {
        tanggal: '2026-12-03',
        pelanggan_id: pelanggan.id,
        coa_kas_bank_id: coaKas?.id ?? null,
        keterangan: 'Pelunasan sebagian',
        alokasi: [{ jual_id: created.id, jumlah_bayar: 50000 }],
      },
      1
    );
    await assert.rejects(
      () =>
        updatePenjualan(
          created.id,
          {
            tanggal: '2026-12-03',
            pelanggan_id: pelanggan.id,
            sales_id: null,
            gudang_id: gudang.id,
            termin_id: null,
            cara_bayar: 'KREDIT',
            diskon_persen: 0,
            ppn_persen: 0,
            dibayar: 0,
            keterangan: 'Harus ditolak karena sudah ada terima piutang',
            items: [
              {
                barang_id: item.id,
                satuan_id: satuan.id,
                qty: 1,
                harga_satuan: 85000,
                diskon_persen: 0,
              },
            ],
          },
          1
        ),
      /penerimaan piutang/i
    );

    // Uji skenario bersih edit -> batal menghasilkan saldo jurnal & stok persis kembali 10
    const jualBersih = await createPenjualan(
      {
        tanggal: '2026-12-03',
        pelanggan_id: pelanggan.id,
        sales_id: null,
        gudang_id: gudang.id,
        termin_id: null,
        cara_bayar: 'TUNAI',
        diskon_persen: 0,
        ppn_persen: 0,
        dibayar: 75000,
        keterangan: 'Uji batal pasca edit',
        items: [
          {
            barang_id: item.id,
            satuan_id: satuan.id,
            qty: 1,
            harga_satuan: 75000,
            diskon_persen: 0,
          },
        ],
      },
      1
    );
    await updatePenjualan(
      jualBersih.id,
      {
        tanggal: '2026-12-03',
        pelanggan_id: pelanggan.id,
        sales_id: null,
        gudang_id: gudang.id,
        termin_id: null,
        cara_bayar: 'TUNAI',
        diskon_persen: 0,
        ppn_persen: 11,
        dibayar: 166500,
        keterangan: 'Edit sebelum batal',
        items: [
          {
            barang_id: item.id,
            satuan_id: satuan.id,
            qty: 2,
            harga_satuan: 75000,
            diskon_persen: 0,
          },
        ],
      },
      1
    );
    await cancelPenjualan(jualBersih.id, 'Uji batal pasca edit', 1);

    const barangAfterCancel = (await listBarang()).find((b) => b.id === item.id);
    assert.equal(barangAfterCancel?.stok_total, 7);

    // Total debet vs kredit per COA untuk jualBersih (PENJUALAN + KOREKSI_JUAL + BATAL_JUAL) harus 0
    const jurnals = (await listJurnal()).filter(
      (j) =>
        j.ref_id === jualBersih.id &&
        ['PENJUALAN', 'KOREKSI_JUAL', 'BATAL_JUAL'].includes(j.jenis_sumber)
    );
    const netByCoa = new Map<number, number>();
    for (const j of jurnals) {
      for (const d of j.details) {
        netByCoa.set(d.coa_id, (netByCoa.get(d.coa_id) || 0) + (d.debet - d.kredit));
      }
    }
    for (const net of netByCoa.values()) {
      assert.equal(Math.round(net), 0);
    }

    // Tidak bisa edit faktur yang sudah BATAL
    await assert.rejects(
      () =>
        updatePenjualan(
          jualBersih.id,
          {
            tanggal: '2026-12-03',
            pelanggan_id: pelanggan.id,
            sales_id: null,
            gudang_id: gudang.id,
            termin_id: null,
            cara_bayar: 'TUNAI',
            diskon_persen: 0,
            ppn_persen: 0,
            dibayar: 75000,
            keterangan: 'Harus ditolak',
            items: [
              {
                barang_id: item.id,
                satuan_id: satuan.id,
                qty: 1,
                harga_satuan: 75000,
                diskon_persen: 0,
              },
            ],
          },
          1
        ),
      /dibatalkan/i
    );
  });

  it('4. updatePembelian melakukan rollback HPP moving-average, menghitung ulang modal inc. PPN, & net-zero jurnal', async () => {
    const [bootstrap, suppliers] = await Promise.all([getMasterBootstrap(), listSupplier()]);
    const supplier = suppliers[0];
    const gudang = bootstrap.gudang[0];
    const kategori = bootstrap.kategori[0];
    const satuan = bootstrap.satuan[0];
    assert.ok(supplier && gudang && kategori && satuan);

    const item = await upsertBarang(
      null,
      {
        kode: 'TST-EDIT-BELI-01',
        barcode: '',
        nama: 'Barang Uji Edit Pembelian HPP',
        kategori_id: kategori.id,
        satuan_dasar_id: satuan.id,
        gudang_default_id: gudang.id,
        supplier_id: supplier.id,
        harga_beli: 200000,
        hpp_terakhir: 200000,
        harga_jual: 450000,
        harga_grosir: 420000,
        stok_awal: 1,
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

    // Pembelian awal lupa PPN: 350.000 diskon 18% PPN 0% = 287.000
    const created = await createPembelian(
      {
        tanggal: '2026-12-03',
        no_faktur_supplier: 'SUP-ERR-01',
        supplier_id: supplier.id,
        gudang_id: gudang.id,
        termin_id: null,
        cara_bayar: 'KREDIT',
        diskon_persen: 0,
        ppn_persen: 0,
        dibayar: 0,
        status: 'POSTED',
        keterangan: 'Lupa centang PPN 11%',
        items: [
          {
            barang_id: item.id,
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

    let barangNow = (await listBarang()).find((b) => b.id === item.id);
    assert.equal(barangNow?.stok_total, 2);
    // Moving avg (1 * 200.000 + 1 * 287.000) / 2 = 243.500
    assert.equal(barangNow?.hpp_terakhir, 243500);
    assert.equal(barangNow?.harga_beli, 287000);

    // Admin edit faktur pembelian: aktifkan PPN 11% -> 318.570!
    const edited = await updatePembelian(
      created.id,
      {
        tanggal: '2026-12-03',
        no_faktur_supplier: 'SUP-FIXED-01',
        supplier_id: supplier.id,
        gudang_id: gudang.id,
        termin_id: null,
        cara_bayar: 'KREDIT',
        diskon_persen: 0,
        ppn_persen: 11,
        dibayar: 0,
        status: 'POSTED',
        keterangan: 'Perbaikan PPN 11% oleh Admin',
        items: [
          {
            barang_id: item.id,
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
    assert.equal(edited.no_bukti, created.no_bukti);
    assert.equal(edited.total, 318570);
    assert.equal(edited.sisa_hutang, 318570);

    barangNow = (await listBarang()).find((b) => b.id === item.id);
    assert.equal(barangNow?.stok_total, 2);
    assert.equal(barangNow?.harga_beli, 318570);
    // Moving avg rollback ke (1 * 200.000), lalu + (1 * 318.570) => (518.570 / 2) = 259.285
    assert.equal(barangNow?.hpp_terakhir, 259285);

    const kartu = await listKartuStok({ barangId: item.id });
    assert.ok(
      kartu.some((k) => k.jenis_transaksi === 'KOREKSI_BELI' && k.no_bukti === created.no_bukti)
    );

    // Pastikan ditolak jika sudah ada pembayaran hutang
    const coaKas = bootstrap.coa.find((c) => c.tipe === 'ASET' && c.kode.startsWith('1-10'));
    await createBayarHutang(
      {
        tanggal: '2026-12-03',
        supplier_id: supplier.id,
        coa_kas_bank_id: coaKas?.id ?? null,
        keterangan: 'Cicil hutang',
        alokasi: [{ beli_id: created.id, jumlah_bayar: 100000 }],
      },
      1
    );

    await assert.rejects(
      () =>
        updatePembelian(
          created.id,
          {
            tanggal: '2026-12-03',
            no_faktur_supplier: 'SUP-FIXED-01',
            supplier_id: supplier.id,
            gudang_id: gudang.id,
            termin_id: null,
            cara_bayar: 'KREDIT',
            diskon_persen: 0,
            ppn_persen: 11,
            dibayar: 0,
            status: 'POSTED',
            keterangan: 'Harus ditolak',
            items: [
              {
                barang_id: item.id,
                satuan_id: satuan.id,
                qty: 2,
                harga_satuan: 350000,
                diskon1_persen: 18,
                diskon2_persen: 0,
                diskon3_persen: 0,
              },
            ],
          },
          1
        ),
      /pembayaran hutang/i
    );

    // Uji pembelian bersih: edit lalu batal menghasilkan net-zero journal dan stok tepat kembali
    const beliBersih = await createPembelian(
      {
        tanggal: '2026-12-03',
        no_faktur_supplier: 'SUP-BTL',
        supplier_id: supplier.id,
        gudang_id: gudang.id,
        termin_id: null,
        cara_bayar: 'TUNAI',
        diskon_persen: 0,
        ppn_persen: 0,
        dibayar: 100000,
        status: 'POSTED',
        keterangan: 'Beli bersih',
        items: [
          {
            barang_id: item.id,
            satuan_id: satuan.id,
            qty: 1,
            harga_satuan: 100000,
            diskon1_persen: 0,
            diskon2_persen: 0,
            diskon3_persen: 0,
          },
        ],
      },
      1
    );
    await updatePembelian(
      beliBersih.id,
      {
        tanggal: '2026-12-03',
        no_faktur_supplier: 'SUP-BTL-REV',
        supplier_id: supplier.id,
        gudang_id: gudang.id,
        termin_id: null,
        cara_bayar: 'TUNAI',
        diskon_persen: 0,
        ppn_persen: 11,
        dibayar: 222000,
        status: 'POSTED',
        keterangan: 'Edit beli bersih',
        items: [
          {
            barang_id: item.id,
            satuan_id: satuan.id,
            qty: 2,
            harga_satuan: 100000,
            diskon1_persen: 0,
            diskon2_persen: 0,
            diskon3_persen: 0,
          },
        ],
      },
      1
    );
    await cancelPembelian(beliBersih.id, 'Uji batal pasca edit beli', 1);

    const barangEnd = (await listBarang()).find((b) => b.id === item.id);
    assert.equal(barangEnd?.stok_total, 2);

    const jurnals = (await listJurnal()).filter(
      (j) =>
        j.ref_id === beliBersih.id &&
        ['PEMBELIAN', 'KOREKSI_BELI', 'BATAL_BELI'].includes(j.jenis_sumber)
    );
    const netByCoa = new Map<number, number>();
    for (const j of jurnals) {
      for (const d of j.details) {
        netByCoa.set(d.coa_id, (netByCoa.get(d.coa_id) || 0) + (d.debet - d.kredit));
      }
    }
    for (const net of netByCoa.values()) {
      assert.equal(Math.round(net), 0);
    }
  });
});
