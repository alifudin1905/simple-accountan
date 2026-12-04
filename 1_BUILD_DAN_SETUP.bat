@echo off
setlocal EnableExtensions
cd /d "%~dp0"
title TOKO - Build & Setup Awal

echo ============================================================
echo   TOKO AKUNTANSI - BUILD & SETUP AWAL (WINDOWS)
echo ============================================================
echo.

where node >nul 2>&1
if errorlevel 1 (
  echo [ERROR] Node.js belum terpasang di komputer ini!
  echo Silakan unduh dan pasang Node.js LTS ^(v22+ direkomendasikan^):
  echo   https://nodejs.org/
  echo Setelah selesai instalasi, tutup jendela ini lalu jalankan ulang file ini.
  echo.
  pause
  exit /b 1
)

for /f "delims=" %%v in ('node -v') do set NODE_VER=%%v
echo [OK] Node.js terdeteksi: %NODE_VER%

where npm >nul 2>&1
if errorlevel 1 (
  echo [ERROR] npm tidak ditemukan di PATH.
  pause
  exit /b 1
)

sc query | findstr /I "postgresql" >nul 2>&1
if errorlevel 1 (
  echo [INFO] Layanan Windows PostgreSQL belum terdeteksi secara otomatis.
  echo        Jika belum menginstal PostgreSQL 14+, silakan unduh di:
  echo        https://www.enterprisedb.com/downloads/postgres-postgresql-downloads
  echo        ^(Aplikasi tetap bisa di-build dan diatur koneksinya lewat web nanti.^)
) else (
  echo [OK] Layanan PostgreSQL terdeteksi di Windows.
)
echo.

set "TARGET_ENV=.env"
if exist ".env.location" (
  for /f "usebackq delims=" %%P in (".env.location") do (
    if not "%%~P"=="" (
      set "TARGET_ENV=%%~P"
      goto :GOT_ENV_TARGET
    )
  )
)
:GOT_ENV_TARGET
echo [INFO] Lokasi file .env aktif: %TARGET_ENV%

if not exist "%TARGET_ENV%" (
  if exist ".env.example" (
    for %%D in ("%TARGET_ENV%") do if not exist "%%~dpD" mkdir "%%~dpD" >nul 2>&1
    copy /Y ".env.example" "%TARGET_ENV%" >nul
    echo [OK] File .env dibuat dari .env.example di %TARGET_ENV%
  )
)

if exist "%TARGET_ENV%" (
  node -e "const fs=require('fs'),c=require('crypto'),p=process.argv[1];let s=fs.readFileSync(p,'utf8');let changed=false;if(/^JWT_SECRET=\s*$/m.test(s)){s=s.replace(/^JWT_SECRET=\s*$/m,'JWT_SECRET='+c.randomBytes(32).toString('hex'));changed=true;}if(/^JWT_REFRESH_SECRET=\s*$/m.test(s)){s=s.replace(/^JWT_REFRESH_SECRET=\s*$/m,'JWT_REFRESH_SECRET='+c.randomBytes(32).toString('hex'));changed=true;}if(/^NODE_ENV=development\s*$/m.test(s)){s=s.replace(/^NODE_ENV=development\s*$/m,'NODE_ENV=production');changed=true;}if(changed)fs.writeFileSync(p,s,'utf8');" "%TARGET_ENV%"
  echo [OK] Konfigurasi dasar .env dan kunci keamanan JWT sudah siap.
)

echo.
echo [1/2] Menginstal dependensi npm ^(npm install --legacy-peer-deps^)...
call npm install --legacy-peer-deps
if errorlevel 1 (
  echo.
  echo [ERROR] Gagal menjalankan npm install --legacy-peer-deps. Pastikan koneksi internet aktif.
  pause
  exit /b 1
)

echo.
echo [2/2] Membuild aplikasi produksi ^(npm run build^)...
call npm run build
if errorlevel 1 (
  echo.
  echo [ERROR] Gagal menjalankan npm run build.
  pause
  exit /b 1
)

echo.
echo ============================================================
echo   BUILD SELESAI!
echo ============================================================
echo   Langkah berikutnya:
echo   1. Jalankan 2_JALANKAN_SERVER.bat untuk menyalakan server.
echo   2. Buka browser ke http://localhost:3000
echo   3. Login admin/admin, lalu atur PostgreSQL di menu
echo      Pengaturan -^> Database PostgreSQL ^(Tes Koneksi & Migrasi^).
echo   4. Jalankan 3_PASANG_AUTOSTART_WINDOWS.bat agar server
echo      menyala otomatis saat komputer dinyalakan.
echo ============================================================
echo.
pause
