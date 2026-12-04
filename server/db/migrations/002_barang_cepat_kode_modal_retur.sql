-- Migrasi 002: Barang Cepat, Kode Supplier, Pengaturan Kode Modal & Referensi Retur Pembelian
-- Aman dijalankan ulang (idempotent)

ALTER TABLE mst_barang
  ADD COLUMN IF NOT EXISTS supplier_id BIGINT REFERENCES mst_supplier(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_mst_barang_supplier ON mst_barang(supplier_id);

ALTER TABLE sys_pengaturan
  ADD COLUMN IF NOT EXISTS kode_modal_config JSONB NOT NULL DEFAULT '{"aktif":true,"huruf_angka":"abcdefghij","huruf_nol":"abcdefghijklmnopqrstuvwxyz"}'::jsonb;

ALTER TABLE sys_pengaturan
  ADD COLUMN IF NOT EXISTS barang_cepat_config JSONB NOT NULL DEFAULT '{"prefix_kode":"BRG","margin_default":20,"pembulatan":100}'::jsonb;

ALTER TABLE trx_beli_d
  ADD COLUMN IF NOT EXISTS ref_detail_id BIGINT;

CREATE INDEX IF NOT EXISTS idx_trx_jual_d_ref_detail ON trx_jual_d(ref_detail_id);
CREATE INDEX IF NOT EXISTS idx_trx_beli_d_ref_detail ON trx_beli_d(ref_detail_id);
