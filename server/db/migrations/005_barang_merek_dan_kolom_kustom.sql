-- ============================================================================
-- MIGRATION 005: Kolom Merek Barang & Kolom Kustom Barang yang Dapat Dikonfigurasi
-- ============================================================================

ALTER TABLE mst_barang
  ADD COLUMN IF NOT EXISTS merek VARCHAR(120) NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS kustom_json JSONB NOT NULL DEFAULT '{}'::jsonb;

CREATE INDEX IF NOT EXISTS idx_mst_barang_merek ON mst_barang(merek);

ALTER TABLE sys_pengaturan
  ADD COLUMN IF NOT EXISTS barang_fields_config JSONB NOT NULL DEFAULT '{"tampilkan_merek":true,"label_merek":"Merek","tampil_merek_di_tabel":true,"fields":[{"key":"deskripsi","label":"Deskripsi","aktif":true,"tampil_di_tabel":false,"placeholder":"Deskripsi singkat / spesifikasi barang"},{"key":"catatan","label":"Catatan Internal","aktif":true,"tampil_di_tabel":false,"placeholder":"Catatan khusus toko atau gudang"},{"key":"info_tambahan","label":"Info Tambahan","aktif":false,"tampil_di_tabel":false,"placeholder":"Informasi pelengkap lainnya"},{"key":"kustom_1","label":"Used for Vehicle","aktif":false,"tampil_di_tabel":true,"placeholder":"Mis: Avanza 2012-2020, Beat FI, Vario 125"},{"key":"kustom_2","label":"No. Part / OEM","aktif":false,"tampil_di_tabel":false,"placeholder":"Mis: 04465-BZ010"},{"key":"kustom_3","label":"Lokasi Rak / Bin","aktif":false,"tampil_di_tabel":false,"placeholder":"Mis: Rak A-03"},{"key":"kustom_4","label":"Kolom Kustom 4","aktif":false,"tampil_di_tabel":false,"placeholder":"Informasi tambahan kustom"}]}'::jsonb;
