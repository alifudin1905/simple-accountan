# Panduan Build & Jalankan Otomatis di Windows (Produksi)

Panduan ini menyiapkan aplikasi **TOKO Akuntansi & Inventori** untuk dijalankan di komputer toko/server Windows menggunakan `npm run build` dan server produksi, lengkap dengan autostart saat komputer dinyalakan.

---

## 1. Software yang Diperlukan & Link Download Resmi

1. **Node.js (Wajib — pilih versi LTS v22+)**
   - Link download resmi: **https://nodejs.org/** (atau langsung halaman installer: **https://nodejs.org/en/download**)
   - Pilih **Windows Installer (.msi) 64-bit**, lalu install sampai selesai (biarkan opsi *Add to PATH* tetap dicentang).

2. **PostgreSQL 14+ (Disarankan untuk Multi-Pengguna & Data Permanen)**
   - Link download resmi Windows Installer (EDB): **https://www.enterprisedb.com/downloads/postgres-postgresql-downloads**
   - Halaman resmi PostgreSQL: **https://www.postgresql.org/download/windows/**
   - Saat instalasi PostgreSQL, catat **password user `postgres`** dan biarkan port default **`5432`** (service PostgreSQL otomatis berjalan setiap Windows menyala).

3. **Browser Modern (Chrome / Microsoft Edge)**
   - Untuk membuka aplikasi di `http://localhost:3000` dan mencetak struk / label stiker.

---

## 2. Daftar File Otomatis (`.bat`) yang Tersedia

Semua file berada langsung di folder utama proyek:

1. **`1_BUILD_DAN_SETUP.bat`** — Setup awal & build otomatis:
   - Mengecek instalasi Node.js & layanan PostgreSQL.
   - Membuat file `.env` dari `.env.example` serta mengisi `JWT_SECRET` dan `JWT_REFRESH_SECRET` acak secara otomatis.
   - Menjalankan `npm install --legacy-peer-deps` dan `npm run build` untuk menghasilkan build produksi di folder `dist/`.

2. **`2_JALANKAN_SERVER.bat`** — Menjalankan server produksi (`NODE_ENV=production`) di port `3000`:
   - Otomatis menjalankan `npm install --legacy-peer-deps` / `npm run build` jika belum tersedia.
   - Menampilkan alamat akses lokal (`http://localhost:3000`) dan alamat LAN untuk HP/PC kasir lain.

3. **`2_JALANKAN_SERVER_BACKGROUND.bat`** — Skrip latar belakang yang dipanggil oleh autostart (menunggu 5 detik saat booting agar PostgreSQL siap, lalu menulis log ke `logs\server.log`).

4. **`3_PASANG_AUTOSTART_WINDOWS.bat`** — Membuat server berjalan otomatis setiap kali komputer Windows dinyalakan:
   - **Klik ganda biasa**: memasang autostart di folder Startup Windows (`TOKO_Server_Autostart.vbs`) tanpa butuh hak Administrator, berjalan diam-diam di latar belakang, dan membuat shortcut **"Buka TOKO Akuntansi"** di Desktop.
   - **Klik kanan → Run as administrator** *(disarankan untuk komputer server)*: memasang Task Scheduler (`ONSTART`) sehingga server menyala bahkan sebelum login Windows, serta membuka aturan **Windows Firewall port 3000** agar perangkat lain di WiFi/LAN bisa langsung terhubung.

5. **`4_HAPUS_AUTOSTART_WINDOWS.bat`** — Menghapus autostart dari Windows jika suatu saat ingin dijalankan manual saja.

---

## 3. Urutan Pemakaian Pertama Kali

1. Install **Node.js (LTS v22+)** dan **PostgreSQL** dari link resmi di atas.
2. Buka folder proyek, klik ganda **`1_BUILD_DAN_SETUP.bat`**, tunggu hingga muncul tulisan **`BUILD SELESAI!`**.
3. Klik ganda **`2_JALANKAN_SERVER.bat`** untuk menyalakan server pertama kali.
4. Buka browser ke **`http://localhost:3000`**:
   - Login default: username **`admin`**, password **`admin`** (segera ganti password saat diminta).
   - Masuk ke menu **Pengaturan → Database PostgreSQL**, masukkan password PostgreSQL Anda, lalu klik **Tes Koneksi** dan **Buat Database & Jalankan Migrasi**.
5. Setelah database aktif, tutup jendela CMD `2_JALANKAN_SERVER.bat` (tekan `Ctrl+C`), lalu jalankan **`3_PASANG_AUTOSTART_WINDOWS.bat`** *(disarankan klik kanan → **Run as administrator**)* agar ke depannya setiap komputer dinyalakan, server langsung aktif otomatis di latar belakang.

---

## 4. Memindahkan / Memasang di Komputer Lain

Program ini **100% portabel** dan dapat dipasang di komputer Windows maupun Linux lain:
1. Salin folder proyek ini ke komputer tujuan (cukup salin tanpa folder `node_modules`, `dist`, `.env`, dan `data\`).
2. Install **Node.js (LTS v22+)** dan **PostgreSQL** di komputer tujuan.
3. Jalankan **`1_BUILD_DAN_SETUP.bat`** — skrip akan membuat file `.env` baru dengan kunci keamanan unik untuk komputer tersebut, menginstal modul, dan membuild aplikasi.
4. Untuk Linux/macOS server, jalankan `npm install --legacy-peer-deps && npm run build`, salin `.env.example` ke `.env`, isi `JWT_SECRET`, lalu jalankan `NODE_ENV=production npm start`.

---

## 5. Mengaktifkan Bot Telegram & Integrasi WhatsApp

Semua pengaturan bot dapat dilakukan langsung melalui menu web **Pengaturan → Bot Telegram & WhatsApp** (login sebagai Superadmin):

1. **Bot Telegram (Jalan dari Komputer Lokal Tanpa Domain / Port Forwarding):**
   - Buka Telegram dan cari **@BotFather**, ketik `/newbot`, ikuti langkahnya lalu salin **Token Bot**.
   - Tempel Token di menu **Pengaturan → Bot Telegram & WhatsApp**, aktifkan switch **Bot Telegram**, lalu klik **Simpan Pengaturan**.
   - Kirim `/id` ke bot Telegram Anda untuk melihat **Chat ID** Anda, masukkan Chat ID tersebut ke kolom **Daftar Chat ID Diizinkan**, lalu simpan.
   - Bot langsung melayani perintah `/menu`, `/omzet`, `/stok <nama>`, `/kritis`, `/piutang`, dan `/hutang` menggunakan mode Long Polling.

2. **Integrasi WhatsApp (Fonnte / Wablas / Meta Cloud API):**
   - Pilih provider WhatsApp yang digunakan, tempel **API Token**, masukkan nomor WhatsApp pemilik/admin yang diizinkan (`0812...` / `628...`), lalu klik **Simpan Pengaturan** dan **Tes Kirim WhatsApp**.
   - Jika komputer memiliki URL publik / tunnel (seperti Cloudflare Tunnel) dan ingin menerima perintah dua arah lewat WhatsApp, pasang **Alamat Webhook** dan **Webhook Secret** di pengaturan provider Anda.

