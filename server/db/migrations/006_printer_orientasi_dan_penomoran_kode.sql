-- ============================================================================
-- MIGRATION 006: Orientasi Kertas Cetak (Portrait/Landscape) & Penomoran Kode Barang
-- ============================================================================

ALTER TABLE sys_pengaturan
  ADD COLUMN IF NOT EXISTS printer_orientasi VARCHAR(16) NOT NULL DEFAULT 'PORTRAIT',
  ADD COLUMN IF NOT EXISTS barang_kode_config JSONB NOT NULL DEFAULT '{"pakai_awalan":false,"awalan_kode":"","panjang_nomor":6,"mulai_dari":1}'::jsonb;
