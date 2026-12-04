@echo off
setlocal EnableExtensions
cd /d "%~dp0"
title TOKO - Pasang Autostart Windows

set "APP_DIR=%~dp0"
set "VBS_LOCAL=%APP_DIR%start_server_silent.vbs"
set "STARTUP_VBS=%APPDATA%\Microsoft\Windows\Start Menu\Programs\Startup\TOKO_Server_Autostart.vbs"
set "DESKTOP_URL=%USERPROFILE%\Desktop\Buka TOKO Akuntansi.url"

echo ============================================================
echo   PASANG AUTOSTART SERVER SAAT KOMPUTER DINYALAKAN
echo ============================================================
echo.

if not exist "%APP_DIR%dist\index.html" (
  echo [INFO] Hasil build belum ada. Jalankan 1_BUILD_DAN_SETUP.bat terlebih dahulu...
  call "%APP_DIR%1_BUILD_DAN_SETUP.bat"
)

(
  echo Set WshShell = CreateObject^("WScript.Shell"^)
  echo WshShell.CurrentDirectory = "%APP_DIR%"
  echo WshShell.Run """%APP_DIR%2_JALANKAN_SERVER_BACKGROUND.bat""", 0, False
) > "%VBS_LOCAL%"

echo [OK] Launcher latar belakang dibuat: start_server_silent.vbs

net session >nul 2>&1
if %errorlevel%==0 (
  echo [INFO] Berjalan sebagai Administrator. Mendaftarkan Task Scheduler ^(jalan sebelum login^)...
  if exist "%STARTUP_VBS%" del /F /Q "%STARTUP_VBS%" >nul 2>&1
  schtasks /Create /TN "TOKO_Akuntansi_Server" /TR "wscript.exe //B \"%VBS_LOCAL%\"" /SC ONSTART /RU SYSTEM /RL HIGHEST /F >nul 2>&1
  if errorlevel 1 (
    echo [PERINGATAN] Gagal membuat Task Scheduler. Beralih ke folder Startup pengguna...
    copy /Y "%VBS_LOCAL%" "%STARTUP_VBS%" >nul
    echo [OK] Autostart terpasang di folder Startup Windows.
  ) else (
    echo [OK] Task Scheduler "TOKO_Akuntansi_Server" terpasang ^(otomatis saat PC menyala^).
  )

  netsh advfirewall firewall show rule name="TOKO Akuntansi Server 3000" >nul 2>&1
  if errorlevel 1 (
    netsh advfirewall firewall add rule name="TOKO Akuntansi Server 3000" dir=in action=allow protocol=TCP localport=3000 >nul 2>&1
    if not errorlevel 1 (
      echo [OK] Aturan Windows Firewall Port 3000 dibuka untuk perangkat lain di LAN/WiFi.
    )
  ) else (
    echo [OK] Aturan Windows Firewall Port 3000 sudah aktif.
  )
) else (
  copy /Y "%VBS_LOCAL%" "%STARTUP_VBS%" >nul
  echo [OK] Autostart terpasang di folder Startup Windows:
  echo      %STARTUP_VBS%
  echo [TIPS] Jika ingin server menyala sebelum login Windows ^& membuka Firewall Port 3000 otomatis,
  echo        klik kanan file ini lalu pilih "Run as administrator".
)

if exist "%USERPROFILE%\Desktop" (
  (
    echo [InternetShortcut]
    echo URL=http://localhost:3000
  ) > "%DESKTOP_URL%"
  echo [OK] Shortcut "Buka TOKO Akuntansi" ditambahkan ke Desktop.
)

echo.
echo [INFO] Menyalakan server di latar belakang sekarang...
start "" wscript.exe //B "%VBS_LOCAL%"
timeout /t 3 /nobreak >nul

echo.
echo ============================================================
echo   SELESAI! Server berjalan otomatis saat PC dinyalakan.
echo   Buka aplikasi di browser: http://localhost:3000
echo   Log server tersimpan di  : %APP_DIR%logs\server.log
echo   Untuk melepas autostart  : jalankan 4_HAPUS_AUTOSTART_WINDOWS.bat
echo ============================================================
echo.
pause
