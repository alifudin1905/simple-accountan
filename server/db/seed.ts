import bcrypt from 'bcryptjs';
import crypto from 'node:crypto';
import type { Pool } from 'pg';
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

export async function seedPostgreSQL(pool: Pool): Promise<boolean> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    // Check if already seeded
    const userCount = await client.query('SELECT COUNT(*)::int AS cnt FROM sys_user');
    if ((userCount.rows[0]?.cnt ?? 0) > 0) {
      await client.query('COMMIT');
      return false;
    }

    // 1. Seed superadmin (admin / admin)
    const adminHash = await bcrypt.hash('admin', 10);
    const adminRes = await client.query(
      `INSERT INTO sys_user (username, nama_lengkap, email, password_hash, role, is_superadmin, must_change_password, tema_preferensi)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       RETURNING id`,
      ['admin', 'Administrator Utama', 'admin@toko.local', adminHash, 'SUPERADMIN', true, true, 'system']
    );
    const adminId = adminRes.rows[0].id as number;

    // 2. Gudang
    const gudangMap = new Map<string, number>();
    for (const g of SEED_GUDANG) {
      const res = await client.query(
        'INSERT INTO mst_gudang (kode, nama, alamat, penanggung_jawab) VALUES ($1, $2, $3, $4) RETURNING id',
        [g.kode, g.nama, g.alamat, g.penanggungJawab]
      );
      gudangMap.set(g.kode, res.rows[0].id);
    }
    const gudangUtamaId = gudangMap.get('GDG-01')!;

    // 3. Kategori
    const kategoriMap = new Map<string, number>();
    for (const k of SEED_KATEGORI) {
      const res = await client.query(
        'INSERT INTO mst_kategori (kode, nama, deskripsi) VALUES ($1, $2, $3) RETURNING id',
        [k.kode, k.nama, k.deskripsi]
      );
      kategoriMap.set(k.kode, res.rows[0].id);
    }

    // 4. Satuan
    const satuanMap = new Map<string, number>();
    for (const s of SEED_SATUAN) {
      const res = await client.query(
        'INSERT INTO mst_satuan (kode, nama) VALUES ($1, $2) RETURNING id',
        [s.kode, s.nama]
      );
      satuanMap.set(s.kode, res.rows[0].id);
    }

    // 5. Termin
    const terminMap = new Map<string, number>();
    for (const t of SEED_TERMIN) {
      const res = await client.query(
        'INSERT INTO mst_termin (kode, nama, jumlah_hari) VALUES ($1, $2, $3) RETURNING id',
        [t.kode, t.nama, t.jumlahHari]
      );
      terminMap.set(t.kode, res.rows[0].id);
    }

    // 6. COA
    const coaMap = new Map<string, number>();
    for (const c of SEED_COA) {
      const res = await client.query(
        'INSERT INTO mst_coa (kode, nama, tipe, saldo_normal, is_header) VALUES ($1, $2, $3, $4, $5) RETURNING id',
        [c.kode, c.nama, c.tipe, c.saldoNormal, c.isHeader]
      );
      coaMap.set(c.kode, res.rows[0].id);
    }

    // 7. Pengaturan (1 row)
    const connToken = crypto.randomBytes(24).toString('hex');
    await client.query(
      `INSERT INTO sys_pengaturan (
        id, nama_perusahaan, alamat, telepon, npwp, printer_ukuran_kertas, footer_nota,
        coa_kas_id, coa_bank_id, coa_piutang_id, coa_hutang_id, coa_persediaan_id,
        coa_penjualan_id, coa_retur_jual_id, coa_hpp_id, coa_penyesuaian_stok_id,
        coa_modal_saldo_awal_id, coa_ppn_keluaran_id, coa_ppn_masukan_id,
        tema_default, connection_token
      ) VALUES (
        1, $1, $2, $3, $4, $5, $6,
        $7, $8, $9, $10, $11,
        $12, $13, $14, $15,
        $16, $17, $18,
        $19, $20
      )`,
      [
        'TOKO',
        'Jl. Raya Perdagangan No. 10, Jakarta',
        '(021) 555-0199',
        '01.000.000.0-000.000',
        '80MM',
        'Terima kasih telah berbelanja. Barang yang sudah dibeli dapat ditukar sesuai ketentuan.',
        coaMap.get('1-1001'),
        coaMap.get('1-1002'),
        coaMap.get('1-1201'),
        coaMap.get('2-1001'),
        coaMap.get('1-1301'),
        coaMap.get('4-1001'),
        coaMap.get('4-1002'),
        coaMap.get('5-1001'),
        coaMap.get('6-1001'),
        coaMap.get('3-1002'),
        coaMap.get('2-1101'),
        coaMap.get('1-1401'),
        'light',
        connToken,
      ]
    );

    // 8. Pelanggan
    for (const p of SEED_PELANGGAN) {
      await client.query(
        `INSERT INTO mst_pelanggan (kode, nama, kontak, telepon, email, alamat, level_harga, limit_kredit, termin_id)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
        [p.kode, p.nama, p.kontak, p.telepon, p.email, p.alamat, p.levelHarga, p.limitKredit, terminMap.get(p.terminKode) ?? null]
      );
    }

    // 9. Supplier
    for (const s of SEED_SUPPLIER) {
      await client.query(
        `INSERT INTO mst_supplier (kode, nama, kontak, telepon, email, alamat, npwp, termin_id)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
        [s.kode, s.nama, s.kontak, s.telepon, s.email, s.alamat, s.npwp, terminMap.get(s.terminKode) ?? null]
      );
    }

    // 10. 10 Contoh Barang + Stok Awal + Kartu Stok
    const today = new Date().toISOString().slice(0, 10);
    for (const b of SEED_BARANG) {
      const katId = kategoriMap.get(b.kategoriKode) ?? null;
      const satId = satuanMap.get(b.satuanKode)!;
      const brgRes = await client.query(
        `INSERT INTO mst_barang (
          kode, barcode, nama, kategori_id, satuan_dasar_id, gudang_default_id,
          harga_beli, hpp_terakhir, harga_jual, harga_grosir,
          stok_awal, tgl_saldo_awal, gudang_saldo_awal_id, stok_minimum, boleh_minus
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)
        RETURNING id`,
        [
          b.kode, b.barcode, b.nama, katId, satId, gudangUtamaId,
          b.hargaBeli, b.hargaBeli, b.hargaJual, b.hargaGrosir,
          b.stokAwal, today, gudangUtamaId, b.stokMinimum, false,
        ]
      );
      const barangId = brgRes.rows[0].id as number;

      await client.query(
        `INSERT INTO mst_barang_satuan (barang_id, satuan_id, faktor_konversi, barcode_satuan, harga_jual_level, is_default_jual, is_default_beli)
         VALUES ($1, $2, 1, $3, $4, true, true)`,
        [barangId, satId, b.barcode, b.hargaJual]
      );

      await client.query(
        `INSERT INTO inv_stok_gudang (barang_id, gudang_id, qty) VALUES ($1, $2, $3)`,
        [barangId, gudangUtamaId, b.stokAwal]
      );

      await client.query(
        `INSERT INTO inv_kartu_stok (tanggal, barang_id, gudang_id, jenis_transaksi, ref_id, no_bukti, qty_masuk, qty_keluar, saldo_akhir, hpp_satuan, keterangan, user_id)
         VALUES ($1, $2, $3, 'SALDO_AWAL', $4, $5, $6, 0, $6, $7, 'Saldo awal seed sistem', $8)`,
        [today, barangId, gudangUtamaId, barangId, `SA-${b.kode}`, b.stokAwal, b.hargaBeli, adminId]
      );
    }

    await client.query(
      `INSERT INTO sys_audit_log (user_id, username, modul, aksi, record_id, data_baru, perangkat)
       VALUES ($1, 'admin', 'SISTEM', 'TAMBAH', 'SEED', $2, 'Server CLI')`,
      [adminId, JSON.stringify({ keterangan: 'Inisialisasi data awal TOKO berhasil' })]
    );

    await client.query('COMMIT');
    return true;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}
