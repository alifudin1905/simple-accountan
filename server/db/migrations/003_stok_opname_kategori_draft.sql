-- Migrasi 003: Stok Opname Berbasis Kategori, Draf, Hitung Buta & Pembatalan
-- Aman dijalankan ulang (idempotent)

ALTER TABLE trx_opname_h
  ADD COLUMN IF NOT EXISTS kategori_id BIGINT REFERENCES mst_kategori(id) ON DELETE SET NULL;

ALTER TABLE trx_opname_h
  ADD COLUMN IF NOT EXISTS hitung_buta BOOLEAN NOT NULL DEFAULT FALSE;

ALTER TABLE trx_opname_h
  ADD COLUMN IF NOT EXISTS alasan_batal TEXT;

ALTER TABLE trx_opname_h
  ADD COLUMN IF NOT EXISTS batal_by BIGINT REFERENCES sys_user(id) ON DELETE SET NULL;

ALTER TABLE trx_opname_h
  ADD COLUMN IF NOT EXISTS batal_at TIMESTAMPTZ;

ALTER TABLE trx_opname_h
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

ALTER TABLE trx_opname_d
  ADD COLUMN IF NOT EXISTS sudah_dihitung BOOLEAN NOT NULL DEFAULT TRUE;

ALTER TABLE trx_opname_d
  ALTER COLUMN stok_fisik DROP NOT NULL;

CREATE INDEX IF NOT EXISTS idx_trx_opname_h_tanggal ON trx_opname_h(tanggal);
CREATE INDEX IF NOT EXISTS idx_trx_opname_h_gudang ON trx_opname_h(gudang_id);
CREATE INDEX IF NOT EXISTS idx_trx_opname_h_kategori ON trx_opname_h(kategori_id);
CREATE INDEX IF NOT EXISTS idx_trx_opname_d_opname ON trx_opname_d(opname_id);

-- Salin hak akses awal STOK_OPNAME dari modul PERSEDIAAN untuk user yang sudah ada
INSERT INTO sys_hak_akses (
  user_id,
  modul,
  bisa_lihat,
  bisa_tambah,
  bisa_ubah,
  bisa_hapus,
  bisa_buka_ulang,
  bisa_cetak,
  bisa_export
)
SELECT
  user_id,
  'STOK_OPNAME',
  bisa_lihat,
  bisa_tambah,
  bisa_ubah,
  bisa_hapus,
  bisa_buka_ulang,
  bisa_cetak,
  bisa_export
FROM sys_hak_akses
WHERE modul = 'PERSEDIAAN'
ON CONFLICT (user_id, modul) DO NOTHING;
