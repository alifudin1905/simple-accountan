-- Migrasi Skema Awal PostgreSQL untuk Aplikasi TOKO
-- PostgreSQL 14+

CREATE TABLE IF NOT EXISTS schema_migrations (
  version VARCHAR(64) PRIMARY KEY,
  applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ============================================================================
-- 1. SISTEM & PENGGUNA
-- ============================================================================

CREATE TABLE IF NOT EXISTS sys_user (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  username VARCHAR(60) NOT NULL UNIQUE,
  nama_lengkap VARCHAR(120) NOT NULL,
  email VARCHAR(150),
  password_hash TEXT NOT NULL,
  role VARCHAR(40) NOT NULL DEFAULT 'KASIR',
  is_superadmin BOOLEAN NOT NULL DEFAULT FALSE,
  must_change_password BOOLEAN NOT NULL DEFAULT TRUE,
  tema_preferensi VARCHAR(16) NOT NULL DEFAULT 'system' CHECK (tema_preferensi IN ('light', 'dark', 'system')),
  shortcut_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  aktif BOOLEAN NOT NULL DEFAULT TRUE,
  last_login_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS sys_hak_akses (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id BIGINT NOT NULL REFERENCES sys_user(id) ON DELETE CASCADE,
  modul VARCHAR(60) NOT NULL,
  bisa_lihat BOOLEAN NOT NULL DEFAULT FALSE,
  bisa_tambah BOOLEAN NOT NULL DEFAULT FALSE,
  bisa_ubah BOOLEAN NOT NULL DEFAULT FALSE,
  bisa_hapus BOOLEAN NOT NULL DEFAULT FALSE,
  bisa_buka_ulang BOOLEAN NOT NULL DEFAULT FALSE,
  bisa_cetak BOOLEAN NOT NULL DEFAULT FALSE,
  bisa_export BOOLEAN NOT NULL DEFAULT FALSE,
  UNIQUE (user_id, modul)
);

CREATE TABLE IF NOT EXISTS sys_audit_log (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  waktu TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  user_id BIGINT REFERENCES sys_user(id) ON DELETE SET NULL,
  username VARCHAR(60),
  modul VARCHAR(60) NOT NULL,
  aksi VARCHAR(30) NOT NULL CHECK (aksi IN ('TAMBAH', 'UBAH', 'HAPUS', 'BUKA_ULANG', 'TUTUP_BUKU', 'IMPORT', 'RESTORE', 'LOGIN', 'BACKUP', 'PENGATURAN')),
  record_id VARCHAR(80),
  data_lama JSONB,
  data_baru JSONB,
  perangkat VARCHAR(120),
  ip_address VARCHAR(64)
);

CREATE INDEX IF NOT EXISTS idx_sys_audit_log_waktu ON sys_audit_log(waktu DESC);
CREATE INDEX IF NOT EXISTS idx_sys_audit_log_user ON sys_audit_log(user_id);
CREATE INDEX IF NOT EXISTS idx_sys_audit_log_modul ON sys_audit_log(modul);

CREATE TABLE IF NOT EXISTS sys_sequence (
  jenis VARCHAR(20) NOT NULL,
  periode VARCHAR(6) NOT NULL,
  last_number INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (jenis, periode)
);

-- ============================================================================
-- 2. MASTER DATA
-- ============================================================================

CREATE TABLE IF NOT EXISTS mst_kategori (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  kode VARCHAR(30) NOT NULL UNIQUE,
  nama VARCHAR(100) NOT NULL,
  deskripsi TEXT,
  aktif BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS mst_satuan (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  kode VARCHAR(20) NOT NULL UNIQUE,
  nama VARCHAR(60) NOT NULL,
  aktif BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS mst_gudang (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  kode VARCHAR(20) NOT NULL UNIQUE,
  nama VARCHAR(100) NOT NULL,
  alamat TEXT,
  penanggung_jawab VARCHAR(100),
  aktif BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS mst_termin (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  kode VARCHAR(20) NOT NULL UNIQUE,
  nama VARCHAR(80) NOT NULL,
  jumlah_hari INTEGER NOT NULL DEFAULT 0 CHECK (jumlah_hari >= 0),
  aktif BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS mst_coa (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  kode VARCHAR(30) NOT NULL UNIQUE,
  nama VARCHAR(120) NOT NULL,
  tipe VARCHAR(30) NOT NULL CHECK (tipe IN ('ASET', 'KEWAJIBAN', 'MODAL', 'PENDAPATAN', 'HPP', 'BEBAN')),
  parent_id BIGINT REFERENCES mst_coa(id) ON DELETE SET NULL,
  saldo_normal VARCHAR(10) NOT NULL CHECK (saldo_normal IN ('DEBET', 'KREDIT')),
  is_header BOOLEAN NOT NULL DEFAULT FALSE,
  aktif BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS sys_pengaturan (
  id SMALLINT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  nama_perusahaan VARCHAR(150) NOT NULL DEFAULT 'TOKO',
  alamat TEXT DEFAULT '',
  telepon VARCHAR(50) DEFAULT '',
  npwp VARCHAR(50) DEFAULT '',
  logo_url TEXT DEFAULT '',
  logo_data TEXT DEFAULT '',
  printer_ukuran_kertas VARCHAR(10) NOT NULL DEFAULT '80MM' CHECK (printer_ukuran_kertas IN ('58MM', '80MM', 'A5', 'A4')),
  footer_nota TEXT DEFAULT 'Terima kasih telah berbelanja.',
  tgl_tutup_buku_terakhir DATE,
  coa_kas_id BIGINT REFERENCES mst_coa(id) ON DELETE SET NULL,
  coa_bank_id BIGINT REFERENCES mst_coa(id) ON DELETE SET NULL,
  coa_piutang_id BIGINT REFERENCES mst_coa(id) ON DELETE SET NULL,
  coa_hutang_id BIGINT REFERENCES mst_coa(id) ON DELETE SET NULL,
  coa_persediaan_id BIGINT REFERENCES mst_coa(id) ON DELETE SET NULL,
  coa_penjualan_id BIGINT REFERENCES mst_coa(id) ON DELETE SET NULL,
  coa_retur_jual_id BIGINT REFERENCES mst_coa(id) ON DELETE SET NULL,
  coa_hpp_id BIGINT REFERENCES mst_coa(id) ON DELETE SET NULL,
  coa_penyesuaian_stok_id BIGINT REFERENCES mst_coa(id) ON DELETE SET NULL,
  coa_modal_saldo_awal_id BIGINT REFERENCES mst_coa(id) ON DELETE SET NULL,
  coa_ppn_keluaran_id BIGINT REFERENCES mst_coa(id) ON DELETE SET NULL,
  coa_ppn_masukan_id BIGINT REFERENCES mst_coa(id) ON DELETE SET NULL,
  tema_default VARCHAR(16) NOT NULL DEFAULT 'light' CHECK (tema_default IN ('light', 'dark', 'system')),
  backup_config JSONB NOT NULL DEFAULT '{"lokasi": "./backups", "autoOnExit": false, "intervalMinutes": 0, "retensi": 10}'::jsonb,
  shortcut_default JSONB NOT NULL DEFAULT '{"tambah_penjualan": "F5", "tambah_pembelian": "F6", "cari": "Ctrl+K", "simpan": "Ctrl+S", "tutup": "Escape"}'::jsonb,
  connection_token VARCHAR(128) NOT NULL DEFAULT '',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS mst_barang (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  kode VARCHAR(50) NOT NULL UNIQUE,
  barcode VARCHAR(80),
  nama VARCHAR(200) NOT NULL,
  kategori_id BIGINT REFERENCES mst_kategori(id) ON DELETE SET NULL,
  satuan_dasar_id BIGINT NOT NULL REFERENCES mst_satuan(id) ON DELETE RESTRICT,
  gudang_default_id BIGINT REFERENCES mst_gudang(id) ON DELETE SET NULL,
  harga_beli NUMERIC(18,2) NOT NULL DEFAULT 0 CHECK (harga_beli >= 0),
  hpp_terakhir NUMERIC(18,2) NOT NULL DEFAULT 0 CHECK (hpp_terakhir >= 0),
  harga_jual NUMERIC(18,2) NOT NULL DEFAULT 0 CHECK (harga_jual >= 0),
  harga_grosir NUMERIC(18,2) NOT NULL DEFAULT 0 CHECK (harga_grosir >= 0),
  stok_awal NUMERIC(18,4) NOT NULL DEFAULT 0,
  tgl_saldo_awal DATE,
  gudang_saldo_awal_id BIGINT REFERENCES mst_gudang(id) ON DELETE SET NULL,
  stok_minimum NUMERIC(18,4) NOT NULL DEFAULT 0,
  boleh_minus BOOLEAN NOT NULL DEFAULT FALSE,
  deskripsi TEXT DEFAULT '',
  catatan TEXT DEFAULT '',
  info_tambahan TEXT DEFAULT '',
  aktif BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_mst_barang_barcode ON mst_barang(barcode);
CREATE INDEX IF NOT EXISTS idx_mst_barang_kategori ON mst_barang(kategori_id);
CREATE INDEX IF NOT EXISTS idx_mst_barang_nama ON mst_barang(nama);

CREATE TABLE IF NOT EXISTS mst_barang_satuan (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  barang_id BIGINT NOT NULL REFERENCES mst_barang(id) ON DELETE CASCADE,
  satuan_id BIGINT NOT NULL REFERENCES mst_satuan(id) ON DELETE RESTRICT,
  faktor_konversi NUMERIC(18,4) NOT NULL CHECK (faktor_konversi > 0),
  barcode_satuan VARCHAR(80),
  harga_jual_level NUMERIC(18,2) NOT NULL DEFAULT 0 CHECK (harga_jual_level >= 0),
  is_default_jual BOOLEAN NOT NULL DEFAULT FALSE,
  is_default_beli BOOLEAN NOT NULL DEFAULT FALSE,
  UNIQUE (barang_id, satuan_id)
);

CREATE TABLE IF NOT EXISTS mst_supplier (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  kode VARCHAR(40) NOT NULL UNIQUE,
  nama VARCHAR(160) NOT NULL,
  kontak VARCHAR(100),
  telepon VARCHAR(50),
  email VARCHAR(120),
  alamat TEXT,
  npwp VARCHAR(50),
  termin_id BIGINT REFERENCES mst_termin(id) ON DELETE SET NULL,
  saldo_awal_hutang NUMERIC(18,2) NOT NULL DEFAULT 0,
  aktif BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS mst_pelanggan (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  kode VARCHAR(40) NOT NULL UNIQUE,
  nama VARCHAR(160) NOT NULL,
  kontak VARCHAR(100),
  telepon VARCHAR(50),
  email VARCHAR(120),
  alamat TEXT,
  level_harga VARCHAR(30) NOT NULL DEFAULT 'UMUM' CHECK (level_harga IN ('UMUM', 'GROSIR', 'MEMBER')),
  limit_kredit NUMERIC(18,2) NOT NULL DEFAULT 0,
  saldo_awal_piutang NUMERIC(18,2) NOT NULL DEFAULT 0,
  termin_id BIGINT REFERENCES mst_termin(id) ON DELETE SET NULL,
  aktif BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS mst_karyawan (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  kode VARCHAR(40) NOT NULL UNIQUE,
  nama VARCHAR(120) NOT NULL,
  jabatan VARCHAR(80),
  telepon VARCHAR(50),
  email VARCHAR(120),
  alamat TEXT,
  komisi_persen NUMERIC(6,2) NOT NULL DEFAULT 0,
  aktif BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ============================================================================
-- 3. PERSEDIAAN
-- ============================================================================

CREATE TABLE IF NOT EXISTS inv_stok_gudang (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  barang_id BIGINT NOT NULL REFERENCES mst_barang(id) ON DELETE CASCADE,
  gudang_id BIGINT NOT NULL REFERENCES mst_gudang(id) ON DELETE CASCADE,
  qty NUMERIC(18,4) NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (barang_id, gudang_id)
);

CREATE INDEX IF NOT EXISTS idx_inv_stok_gudang_bg ON inv_stok_gudang(barang_id, gudang_id);

CREATE TABLE IF NOT EXISTS inv_kartu_stok (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  tanggal DATE NOT NULL,
  barang_id BIGINT NOT NULL REFERENCES mst_barang(id) ON DELETE CASCADE,
  gudang_id BIGINT NOT NULL REFERENCES mst_gudang(id) ON DELETE CASCADE,
  jenis_transaksi VARCHAR(30) NOT NULL,
  ref_id BIGINT,
  no_bukti VARCHAR(60) NOT NULL,
  qty_masuk NUMERIC(18,4) NOT NULL DEFAULT 0,
  qty_keluar NUMERIC(18,4) NOT NULL DEFAULT 0,
  saldo_akhir NUMERIC(18,4) NOT NULL DEFAULT 0,
  hpp_satuan NUMERIC(18,2) NOT NULL DEFAULT 0,
  keterangan TEXT,
  user_id BIGINT REFERENCES sys_user(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_inv_kartu_stok_tanggal ON inv_kartu_stok(tanggal);
CREATE INDEX IF NOT EXISTS idx_inv_kartu_stok_bg ON inv_kartu_stok(barang_id, gudang_id);
CREATE INDEX IF NOT EXISTS idx_inv_kartu_stok_nobukti ON inv_kartu_stok(no_bukti);

-- ============================================================================
-- 4. TRANSAKSI PEMBELIAN & HUTANG
-- ============================================================================

CREATE TABLE IF NOT EXISTS trx_beli_h (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  no_bukti VARCHAR(60) NOT NULL UNIQUE,
  no_faktur_supplier VARCHAR(80),
  tanggal DATE NOT NULL,
  supplier_id BIGINT NOT NULL REFERENCES mst_supplier(id) ON DELETE RESTRICT,
  gudang_id BIGINT NOT NULL REFERENCES mst_gudang(id) ON DELETE RESTRICT,
  termin_id BIGINT REFERENCES mst_termin(id) ON DELETE SET NULL,
  tgl_jatuh_tempo DATE,
  cara_bayar VARCHAR(16) NOT NULL CHECK (cara_bayar IN ('TUNAI', 'KREDIT')),
  subtotal NUMERIC(18,2) NOT NULL DEFAULT 0,
  diskon_persen NUMERIC(6,2) NOT NULL DEFAULT 0,
  diskon_nominal NUMERIC(18,2) NOT NULL DEFAULT 0,
  ppn_persen NUMERIC(6,2) NOT NULL DEFAULT 0,
  ppn_nominal NUMERIC(18,2) NOT NULL DEFAULT 0,
  total NUMERIC(18,2) NOT NULL DEFAULT 0,
  dibayar NUMERIC(18,2) NOT NULL DEFAULT 0,
  sisa_hutang NUMERIC(18,2) NOT NULL DEFAULT 0,
  status VARCHAR(20) NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT', 'POSTED', 'BATAL')),
  alasan_batal TEXT,
  batal_by BIGINT REFERENCES sys_user(id) ON DELETE SET NULL,
  batal_at TIMESTAMPTZ,
  keterangan TEXT,
  user_id BIGINT REFERENCES sys_user(id) ON DELETE SET NULL,
  updated_by BIGINT REFERENCES sys_user(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_trx_beli_h_tanggal ON trx_beli_h(tanggal);
CREATE INDEX IF NOT EXISTS idx_trx_beli_h_supplier ON trx_beli_h(supplier_id);
CREATE INDEX IF NOT EXISTS idx_trx_beli_h_nobukti ON trx_beli_h(no_bukti);

CREATE TABLE IF NOT EXISTS trx_beli_d (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  beli_id BIGINT NOT NULL REFERENCES trx_beli_h(id) ON DELETE CASCADE,
  no_urut INTEGER NOT NULL,
  barang_id BIGINT NOT NULL REFERENCES mst_barang(id) ON DELETE RESTRICT,
  satuan_id BIGINT NOT NULL REFERENCES mst_satuan(id) ON DELETE RESTRICT,
  faktor_konversi NUMERIC(18,4) NOT NULL DEFAULT 1,
  qty NUMERIC(18,4) NOT NULL,
  qty_dasar NUMERIC(18,4) NOT NULL,
  harga_satuan NUMERIC(18,2) NOT NULL,
  diskon1_persen NUMERIC(6,2) NOT NULL DEFAULT 0,
  diskon2_persen NUMERIC(6,2) NOT NULL DEFAULT 0,
  diskon3_persen NUMERIC(6,2) NOT NULL DEFAULT 0,
  subtotal NUMERIC(18,2) NOT NULL,
  is_retur BOOLEAN NOT NULL DEFAULT FALSE
);

CREATE TABLE IF NOT EXISTS trx_retur_beli_h (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  no_bukti VARCHAR(60) NOT NULL UNIQUE,
  tanggal DATE NOT NULL,
  beli_id BIGINT REFERENCES trx_beli_h(id) ON DELETE SET NULL,
  supplier_id BIGINT NOT NULL REFERENCES mst_supplier(id) ON DELETE RESTRICT,
  gudang_id BIGINT NOT NULL REFERENCES mst_gudang(id) ON DELETE RESTRICT,
  total NUMERIC(18,2) NOT NULL DEFAULT 0,
  status VARCHAR(20) NOT NULL DEFAULT 'POSTED' CHECK (status IN ('POSTED', 'BATAL')),
  alasan_batal TEXT,
  batal_by BIGINT REFERENCES sys_user(id) ON DELETE SET NULL,
  batal_at TIMESTAMPTZ,
  keterangan TEXT,
  user_id BIGINT REFERENCES sys_user(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS trx_retur_beli_d (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  retur_beli_id BIGINT NOT NULL REFERENCES trx_retur_beli_h(id) ON DELETE CASCADE,
  no_urut INTEGER NOT NULL,
  barang_id BIGINT NOT NULL REFERENCES mst_barang(id) ON DELETE RESTRICT,
  satuan_id BIGINT NOT NULL REFERENCES mst_satuan(id) ON DELETE RESTRICT,
  faktor_konversi NUMERIC(18,4) NOT NULL DEFAULT 1,
  qty NUMERIC(18,4) NOT NULL,
  qty_dasar NUMERIC(18,4) NOT NULL,
  harga_satuan NUMERIC(18,2) NOT NULL,
  subtotal NUMERIC(18,2) NOT NULL
);

CREATE TABLE IF NOT EXISTS trx_bayar_hutang_h (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  no_bukti VARCHAR(60) NOT NULL UNIQUE,
  tanggal DATE NOT NULL,
  supplier_id BIGINT NOT NULL REFERENCES mst_supplier(id) ON DELETE RESTRICT,
  coa_kas_bank_id BIGINT REFERENCES mst_coa(id) ON DELETE SET NULL,
  total_bayar NUMERIC(18,2) NOT NULL DEFAULT 0,
  status VARCHAR(20) NOT NULL DEFAULT 'POSTED' CHECK (status IN ('POSTED', 'BATAL')),
  keterangan TEXT,
  user_id BIGINT REFERENCES sys_user(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS trx_bayar_hutang_d (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  bayar_hutang_id BIGINT NOT NULL REFERENCES trx_bayar_hutang_h(id) ON DELETE CASCADE,
  beli_id BIGINT NOT NULL REFERENCES trx_beli_h(id) ON DELETE RESTRICT,
  jumlah_bayar NUMERIC(18,2) NOT NULL CHECK (jumlah_bayar > 0)
);

-- ============================================================================
-- 5. TRANSAKSI PENJUALAN & PIUTANG
-- ============================================================================

CREATE TABLE IF NOT EXISTS trx_jual_h (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  no_bukti VARCHAR(60) NOT NULL UNIQUE,
  tanggal DATE NOT NULL,
  pelanggan_id BIGINT NOT NULL REFERENCES mst_pelanggan(id) ON DELETE RESTRICT,
  sales_id BIGINT REFERENCES mst_karyawan(id) ON DELETE SET NULL,
  gudang_id BIGINT NOT NULL REFERENCES mst_gudang(id) ON DELETE RESTRICT,
  termin_id BIGINT REFERENCES mst_termin(id) ON DELETE SET NULL,
  tgl_jatuh_tempo DATE,
  cara_bayar VARCHAR(16) NOT NULL CHECK (cara_bayar IN ('TUNAI', 'KREDIT')),
  subtotal NUMERIC(18,2) NOT NULL DEFAULT 0,
  diskon_persen NUMERIC(6,2) NOT NULL DEFAULT 0,
  diskon_nominal NUMERIC(18,2) NOT NULL DEFAULT 0,
  ppn_persen NUMERIC(6,2) NOT NULL DEFAULT 0,
  ppn_nominal NUMERIC(18,2) NOT NULL DEFAULT 0,
  total NUMERIC(18,2) NOT NULL DEFAULT 0,
  dibayar NUMERIC(18,2) NOT NULL DEFAULT 0,
  kembalian NUMERIC(18,2) NOT NULL DEFAULT 0,
  sisa_piutang NUMERIC(18,2) NOT NULL DEFAULT 0,
  status VARCHAR(20) NOT NULL DEFAULT 'LUNAS' CHECK (status IN ('LUNAS', 'BELUM_LUNAS', 'BATAL')),
  ref_faktur_id BIGINT REFERENCES trx_jual_h(id) ON DELETE SET NULL,
  alasan_batal TEXT,
  batal_by BIGINT REFERENCES sys_user(id) ON DELETE SET NULL,
  batal_at TIMESTAMPTZ,
  keterangan TEXT,
  user_id BIGINT REFERENCES sys_user(id) ON DELETE SET NULL,
  updated_by BIGINT REFERENCES sys_user(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_trx_jual_h_tanggal ON trx_jual_h(tanggal);
CREATE INDEX IF NOT EXISTS idx_trx_jual_h_pelanggan ON trx_jual_h(pelanggan_id);
CREATE INDEX IF NOT EXISTS idx_trx_jual_h_nobukti ON trx_jual_h(no_bukti);

CREATE TABLE IF NOT EXISTS trx_jual_d (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  jual_id BIGINT NOT NULL REFERENCES trx_jual_h(id) ON DELETE CASCADE,
  no_urut INTEGER NOT NULL,
  barang_id BIGINT NOT NULL REFERENCES mst_barang(id) ON DELETE RESTRICT,
  satuan_id BIGINT NOT NULL REFERENCES mst_satuan(id) ON DELETE RESTRICT,
  faktor_konversi NUMERIC(18,4) NOT NULL DEFAULT 1,
  qty NUMERIC(18,4) NOT NULL,
  qty_dasar NUMERIC(18,4) NOT NULL,
  harga_satuan NUMERIC(18,2) NOT NULL,
  diskon_persen NUMERIC(6,2) NOT NULL DEFAULT 0,
  subtotal NUMERIC(18,2) NOT NULL,
  hpp NUMERIC(18,2) NOT NULL DEFAULT 0,
  is_retur BOOLEAN NOT NULL DEFAULT FALSE,
  ref_detail_id BIGINT
);

CREATE TABLE IF NOT EXISTS trx_retur_jual_h (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  no_bukti VARCHAR(60) NOT NULL UNIQUE,
  tanggal DATE NOT NULL,
  jual_id BIGINT REFERENCES trx_jual_h(id) ON DELETE SET NULL,
  pelanggan_id BIGINT NOT NULL REFERENCES mst_pelanggan(id) ON DELETE RESTRICT,
  gudang_id BIGINT NOT NULL REFERENCES mst_gudang(id) ON DELETE RESTRICT,
  total NUMERIC(18,2) NOT NULL DEFAULT 0,
  status VARCHAR(20) NOT NULL DEFAULT 'POSTED' CHECK (status IN ('POSTED', 'BATAL')),
  alasan_batal TEXT,
  batal_by BIGINT REFERENCES sys_user(id) ON DELETE SET NULL,
  batal_at TIMESTAMPTZ,
  keterangan TEXT,
  user_id BIGINT REFERENCES sys_user(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS trx_retur_jual_d (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  retur_jual_id BIGINT NOT NULL REFERENCES trx_retur_jual_h(id) ON DELETE CASCADE,
  no_urut INTEGER NOT NULL,
  barang_id BIGINT NOT NULL REFERENCES mst_barang(id) ON DELETE RESTRICT,
  satuan_id BIGINT NOT NULL REFERENCES mst_satuan(id) ON DELETE RESTRICT,
  faktor_konversi NUMERIC(18,4) NOT NULL DEFAULT 1,
  qty NUMERIC(18,4) NOT NULL,
  qty_dasar NUMERIC(18,4) NOT NULL,
  harga_satuan NUMERIC(18,2) NOT NULL,
  hpp NUMERIC(18,2) NOT NULL DEFAULT 0,
  subtotal NUMERIC(18,2) NOT NULL
);

CREATE TABLE IF NOT EXISTS trx_terima_piutang_h (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  no_bukti VARCHAR(60) NOT NULL UNIQUE,
  tanggal DATE NOT NULL,
  pelanggan_id BIGINT NOT NULL REFERENCES mst_pelanggan(id) ON DELETE RESTRICT,
  coa_kas_bank_id BIGINT REFERENCES mst_coa(id) ON DELETE SET NULL,
  total_terima NUMERIC(18,2) NOT NULL DEFAULT 0,
  status VARCHAR(20) NOT NULL DEFAULT 'POSTED' CHECK (status IN ('POSTED', 'BATAL')),
  keterangan TEXT,
  user_id BIGINT REFERENCES sys_user(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS trx_terima_piutang_d (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  terima_piutang_id BIGINT NOT NULL REFERENCES trx_terima_piutang_h(id) ON DELETE CASCADE,
  jual_id BIGINT NOT NULL REFERENCES trx_jual_h(id) ON DELETE RESTRICT,
  jumlah_bayar NUMERIC(18,2) NOT NULL CHECK (jumlah_bayar > 0)
);

-- ============================================================================
-- 6. MUTASI GUDANG, STOK OPNAME & KAS
-- ============================================================================

CREATE TABLE IF NOT EXISTS trx_mutasi_h (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  no_bukti VARCHAR(60) NOT NULL UNIQUE,
  tanggal DATE NOT NULL,
  gudang_asal_id BIGINT NOT NULL REFERENCES mst_gudang(id) ON DELETE RESTRICT,
  gudang_tujuan_id BIGINT NOT NULL REFERENCES mst_gudang(id) ON DELETE RESTRICT,
  status VARCHAR(20) NOT NULL DEFAULT 'POSTED' CHECK (status IN ('POSTED', 'BATAL')),
  keterangan TEXT,
  user_id BIGINT REFERENCES sys_user(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS trx_mutasi_d (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  mutasi_id BIGINT NOT NULL REFERENCES trx_mutasi_h(id) ON DELETE CASCADE,
  no_urut INTEGER NOT NULL,
  barang_id BIGINT NOT NULL REFERENCES mst_barang(id) ON DELETE RESTRICT,
  satuan_id BIGINT NOT NULL REFERENCES mst_satuan(id) ON DELETE RESTRICT,
  faktor_konversi NUMERIC(18,4) NOT NULL DEFAULT 1,
  qty NUMERIC(18,4) NOT NULL,
  qty_dasar NUMERIC(18,4) NOT NULL
);

CREATE TABLE IF NOT EXISTS trx_opname_h (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  no_bukti VARCHAR(60) NOT NULL UNIQUE,
  tanggal DATE NOT NULL,
  gudang_id BIGINT NOT NULL REFERENCES mst_gudang(id) ON DELETE RESTRICT,
  jenis VARCHAR(20) NOT NULL DEFAULT 'OPNAME' CHECK (jenis IN ('OPNAME', 'PENYESUAIAN')),
  status VARCHAR(20) NOT NULL DEFAULT 'POSTED' CHECK (status IN ('DRAFT', 'POSTED', 'BATAL')),
  keterangan TEXT,
  user_id BIGINT REFERENCES sys_user(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS trx_opname_d (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  opname_id BIGINT NOT NULL REFERENCES trx_opname_h(id) ON DELETE CASCADE,
  no_urut INTEGER NOT NULL,
  barang_id BIGINT NOT NULL REFERENCES mst_barang(id) ON DELETE RESTRICT,
  stok_sistem NUMERIC(18,4) NOT NULL DEFAULT 0,
  stok_fisik NUMERIC(18,4) NOT NULL DEFAULT 0,
  selisih NUMERIC(18,4) NOT NULL DEFAULT 0,
  hpp_satuan NUMERIC(18,2) NOT NULL DEFAULT 0,
  nilai_selisih NUMERIC(18,2) NOT NULL DEFAULT 0,
  keterangan TEXT
);

CREATE TABLE IF NOT EXISTS trx_kas_h (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  no_bukti VARCHAR(60) NOT NULL UNIQUE,
  tanggal DATE NOT NULL,
  jenis VARCHAR(16) NOT NULL CHECK (jenis IN ('MASUK', 'KELUAR')),
  coa_kas_id BIGINT NOT NULL REFERENCES mst_coa(id) ON DELETE RESTRICT,
  coa_lawan_id BIGINT NOT NULL REFERENCES mst_coa(id) ON DELETE RESTRICT,
  nominal NUMERIC(18,2) NOT NULL CHECK (nominal > 0),
  status VARCHAR(20) NOT NULL DEFAULT 'POSTED' CHECK (status IN ('DRAFT', 'POSTED', 'BATAL')),
  alasan_batal TEXT,
  batal_by BIGINT REFERENCES sys_user(id) ON DELETE SET NULL,
  batal_at TIMESTAMPTZ,
  keterangan TEXT,
  user_id BIGINT REFERENCES sys_user(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ============================================================================
-- 7. AKUNTANSI & TUTUP BUKU
-- ============================================================================

CREATE TABLE IF NOT EXISTS acc_jurnal_h (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  no_bukti VARCHAR(60) NOT NULL UNIQUE,
  tanggal DATE NOT NULL,
  jenis_sumber VARCHAR(30) NOT NULL DEFAULT 'UMUM',
  ref_id BIGINT,
  ref_no_bukti VARCHAR(60),
  keterangan TEXT,
  total_debet NUMERIC(18,2) NOT NULL DEFAULT 0,
  total_kredit NUMERIC(18,2) NOT NULL DEFAULT 0,
  status VARCHAR(20) NOT NULL DEFAULT 'POSTED' CHECK (status IN ('POSTED', 'BATAL')),
  user_id BIGINT REFERENCES sys_user(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (total_debet = total_kredit)
);

CREATE INDEX IF NOT EXISTS idx_acc_jurnal_h_tanggal ON acc_jurnal_h(tanggal);
CREATE INDEX IF NOT EXISTS idx_acc_jurnal_h_nobukti ON acc_jurnal_h(no_bukti);

CREATE TABLE IF NOT EXISTS acc_jurnal_d (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  jurnal_id BIGINT NOT NULL REFERENCES acc_jurnal_h(id) ON DELETE CASCADE,
  no_urut INTEGER NOT NULL,
  coa_id BIGINT NOT NULL REFERENCES mst_coa(id) ON DELETE RESTRICT,
  debet NUMERIC(18,2) NOT NULL DEFAULT 0 CHECK (debet >= 0),
  kredit NUMERIC(18,2) NOT NULL DEFAULT 0 CHECK (kredit >= 0),
  keterangan TEXT
);

CREATE TABLE IF NOT EXISTS acc_tutup_buku (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  periode_sampai DATE NOT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'TERTUTUP' CHECK (status IN ('TERTUTUP', 'DIBUKA_ULANG')),
  catatan TEXT,
  user_id BIGINT REFERENCES sys_user(id) ON DELETE SET NULL,
  dibuka_ulang_by BIGINT REFERENCES sys_user(id) ON DELETE SET NULL,
  dibuka_ulang_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
