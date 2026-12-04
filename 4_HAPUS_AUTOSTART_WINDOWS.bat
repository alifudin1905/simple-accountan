@echo off
setlocal EnableExtensions
cd /d "%~dp0"
title TOKO - Hapus Autostart Windows

set "STARTUP_VBS=%APPDATA%\Microsoft\Windows\Start Menu\Programs\Startup\TOKO_Server_Autostart.vbs"

echo ============================================================
echo   HAPUS AUTOSTART TOKO SERVER DARI WINDOWS
echo ============================================================
echo.

if exist "%STARTUP_VBS%" (
  del /F /Q "%STARTUP_VBS%"
  echo [OK] Autostart di folder Startup Windows dihapus.
) else (
  echo [INFO] Tidak ada autostart di folder Startup pengguna.
)

schtasks /Query /TN "TOKO_Akuntansi_Server" >nul 2>&1
if not errorlevel 1 (
  schtasks /Delete /TN "TOKO_Akuntansi_Server" /F >nul 2>&1
  if errorlevel 1 (
    echo [PERINGATAN] Gagal menghapus Task Scheduler "TOKO_Akuntansi_Server".
    echo              Klik kanan file ini lalu pilih "Run as administrator".
  ) else (
    echo [OK] Task Scheduler "TOKO_Akuntansi_Server" dihapus.
  )
)

echo.
echo Selesai. Server tidak lagi menyala otomatis saat Windows dihidupkan.
echo Untuk menyalakan server secara manual, jalankan 2_JALANKAN_SERVER.bat
echo.
pause
