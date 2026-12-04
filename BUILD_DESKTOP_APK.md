# Panduan Build Desktop Windows (.exe) & Android (.apk)

Proyek ini sudah dilengkapi konfigurasi siap pakai untuk **VS Code (Electron → `.exe`)** dan **Android Studio (Capacitor → `.apk`)**:

- `electron/main.cjs` & `electron/preload.cjs` — Entry point desktop Electron.
- `electron-builder.yml` — Konfigurasi build installer (`.exe` NSIS) & portable `.exe` Windows.
- `capacitor.config.json` — Konfigurasi Capacitor Android (`com.toko.akuntansi`).
- `scripts/build-targets.mjs` — Skrip otomatis setup & build Electron / Android.
- `.vscode/tasks.json` & `.vscode/launch.json` — Shortcut langsung dari VS Code (`F5` / `Terminal → Run Task`).

---

## 1. Build & Debug Windows `.exe` di VS Code (Electron)

### Persyaratan
- Node.js 20+ terpasang di PC.
- Buka folder proyek ini di **VS Code**.

### Menjalankan Mode Dev (Live di Electron)
1. Buka terminal VS Code lalu jalankan:
   ```bash
   npm install
   npm run electron:dev
   ```
   *(Atau tekan **F5** dan pilih **TOKO: Desktop Electron (Dev)**).*
2. Pertama kali dijalankan, skrip otomatis menginstal `electron` & `electron-builder`, menyalakan server lokal port `3000`, dan membuka jendela desktop.

### Compile Menjadi File `.exe`
Jalankan di terminal VS Code (atau `Terminal → Run Task → TOKO: Build Windows (.exe)`):
```bash
npm run build:exe
```
Hasil build tersedia di folder **`release/windows/`**:
- `TOKO Akuntansi-Setup-1.0.0-x64.exe` (Installer Windows + shortcut Desktop & Start Menu)
- `TOKO Akuntansi-Portable-1.0.0-x64.exe` (Langsung jalan tanpa instalasi)

---

## 2. Build Android `.apk` di Android Studio (Capacitor)

### Persyaratan
- **Android Studio** + Android SDK (API 34/35) & JDK 17+ terpasang.
- Node.js 20+ terpasang.

### Langkah Setup & Buka di Android Studio
1. Di terminal VS Code, jalankan:
   ```bash
   npm install
   npm run setup:android
   ```
   Perintah ini otomatis menginstal paket Capacitor, membuild `dist/`, membuat folder `android/`, menambahkan izin HTTP lokal (`usesCleartextTraffic="true"` untuk server LAN), dan menyinkronkan aset ke Android.
2. Buka folder `android/` di Android Studio lewat perintah:
   ```bash
   npm run cap:open
   ```
   *(Atau di Android Studio pilih **Open** → pilih folder `android/` di dalam proyek ini).*
3. Di Android Studio:
   - Tunggu proses **Gradle Sync** selesai.
   - Pilih **Build → Build Bundle(s) / APK(s) → Build APK(s)** untuk Debug APK, atau **Build → Generate Signed Bundle / APK...** untuk Release APK.

### Build Debug `.apk` Langsung dari Terminal VS Code
Jika Android SDK (`ANDROID_HOME`) sudah aktif di PATH:
```bash
npm run build:apk
```
File APK akan muncul di:
`android/app/build/outputs/apk/debug/app-debug.apk`

---

## 3. Menghubungkan `.exe` dan `.apk` ke Server PostgreSQL

Karena aplikasi desktop `.exe` dan mobile `.apk` berjalan sebagai klien yang terhubung ke satu server API + database PostgreSQL bersama:
1. Jalankan server API di PC server/hosting (`npm start` atau `docker compose up -d`).
2. Di aplikasi `.exe` (menu **Aplikasi → Setup Koneksi Server** atau `Ctrl+Shift+K`) atau di `.apk` (tautan **Setup Koneksi** pada halaman Login):
   - Masukkan URL server API, misalnya `http://192.168.1.10:3000` (IP LAN PC server) atau domain HTTPS server Anda.
   - Klik **Tes Koneksi**, lalu **Simpan & Lanjutkan**.
   - Atau scan QR Code / buka link koneksi dari menu **Pengaturan → Database PostgreSQL** di server.
