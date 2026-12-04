@echo off
setlocal EnableExtensions
cd /d "%~dp0"
title TOKO - Server Produksi (Port 3000)

where node >nul 2>&1
if errorlevel 1 (
  echo [ERROR] Node.js belum terpasang! Unduh di: https://nodejs.org/
  pause
  exit /b 1
)

if not exist "node_modules" (
  echo [INFO] Folder node_modules belum ada. Menjalankan npm install --legacy-peer-deps...
  call npm install --legacy-peer-deps
  if errorlevel 1 (
    echo [ERROR] Gagal menginstal dependensi.
    pause
    exit /b 1
  )
)

if not exist "dist\index.html" (
  echo [INFO] Hasil build belum ditemukan. Menjalankan npm run build...
  call npm run build
  if errorlevel 1 (
    echo [ERROR] Gagal build aplikasi.
    pause
    exit /b 1
  )
)

if exist ".env.location" (
  for /f "usebackq delims=" %%P in (".env.location") do (
    if not "%%~P"=="" (
      set "DOTENV_CONFIG_PATH=%%~P"
      goto :GOT_ENV_RUN
    )
  )
)
:GOT_ENV_RUN

set "NODE_ENV=production"

echo ============================================================
echo   MENJALANKAN TOKO SERVER ^(MODE PRODUKSI^)
echo   Buka di komputer ini : http://localhost:3000
echo   Jangan tutup jendela ini selama toko beroperasi.
echo   Tekan Ctrl+C jika ingin menghentikan server.
echo ============================================================
echo.

node -e "const [maj,min]=process.versions.node.split('.').map(Number); process.exit((maj>22 || (maj===22 && min>=18)) ? 0 : 1)" >nul 2>&1
if errorlevel 1 (
  call npx tsx server.ts
) else (
  node server.ts
)

if errorlevel 1 (
  echo.
  echo [ERROR] Server berhenti karena terjadi error. Periksa pesan di atas.
  pause
)
