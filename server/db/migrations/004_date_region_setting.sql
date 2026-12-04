-- Migration 004: Pengaturan Region & Format Tanggal Default Aplikasi

ALTER TABLE sys_pengaturan
  ADD COLUMN IF NOT EXISTS date_region VARCHAR(32) NOT NULL DEFAULT 'auto';
