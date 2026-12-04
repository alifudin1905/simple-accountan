# TOKO — Aplikasi Akuntansi & Inventori Multi-Pengguna

Aplikasi manajemen toko, akuntansi double-entry, dan inventori multi-gudang berbasis web yang dirancang untuk terhubung ke satu server API dan database PostgreSQL 14+ bersama (Web / PWA, Android, dan Windows).

## Status Pengerjaan: Tahap 1 — Fondasi

Fitur yang telah tersedia pada Tahap 1:
- **Struktur Proyek & Docker**: `docker-compose.yml` (PostgreSQL 16 + API Server) dan `Dockerfile`.
- **Skema & Migrasi PostgreSQL**: Skema lengkap 25+ tabel di `server/db/migrations/001_initial_schema.sql` beserta seeder (`server/db/seed.ts`) yang mengisi superadmin (`admin`/`admin`), Gudang Utama, kategori, satuan, termin, COA standar toko, pelanggan `UMUM`, supplier, dan 10 contoh barang.
- **Autentikasi JWT**: Login dengan hash `bcryptjs`, rate limiting, token akses + refresh (disimpan di memori JS), dan pemaksaan ganti password pada login pertama.
- **Layout Material Design 3 Biru**: Tema Terang & Gelap yang disinkronkan per pengguna, responsif desktop sidebar + mobile bottom navigation.
- **Branding Dinamis**: Nama aplikasi/toko, profil, ukuran kertas nota, dan unggah logo (PNG/JPG/WEBP/SVG) dengan pratinjau langsung.
- **Setup Koneksi & Pengaturan Database**: Uji koneksi PostgreSQL, buat database & jalankan migrasi dari antarmuka, dan kartu **Link Koneksi Multi-Pengguna** lengkap dengan tombol Salin, Bagikan, QR Code, dan Regenerasi Token.

## Cara Menjalankan

### 1. Mode Pengembangan Lokal
```bash
npm install
cp .env.example .env
# (Opsional) Atur PGHOST, PGPORT, PGDATABASE, PGUSER, PGPASSWORD di .env
npm run dev
```
Aplikasi berjalan di `http://localhost:3000`. Jika PostgreSQL belum dikonfigurasi, sistem otomatis berjalan pada **Mode Preview Lokal** dan dapat dihubungkan ke PostgreSQL kapan saja melalui menu **Pengaturan → Database PostgreSQL**.

### 2. Menjalankan dengan Docker Compose (PostgreSQL 16 + Server)
```bash
docker compose up -d --build
```
Setelah berjalan, buka `http://localhost:3000`, login dengan `admin` / `admin`, ganti password, lalu buka **Pengaturan → Database PostgreSQL** dan klik **Buat Database & Jalankan Migrasi** (atau jalankan `npm run migrate`).
