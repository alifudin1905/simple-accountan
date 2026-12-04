-- ============================================================================
-- MIGRATION 008: Pembulatan default Kode Modal (Rp 1.000 terdekat)
-- ============================================================================

UPDATE sys_pengaturan
SET kode_modal_config = jsonb_set(
  COALESCE(kode_modal_config, '{"aktif":true,"huruf_angka":"abcdefghij","huruf_nol":"abcdefghijklmnopqrstuvwxyz"}'::jsonb),
  '{pembulatan}',
  '1000'::jsonb,
  true
)
WHERE id = 1
  AND (kode_modal_config IS NULL OR NOT (kode_modal_config ? 'pembulatan'));
