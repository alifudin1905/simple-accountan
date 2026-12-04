@echo off
setlocal EnableExtensions DisableDelayedExpansion
cd /d "%~dp0"
title TOKO - Pengaturan Lokasi Aman File .env

set "APP_DIR=%~dp0"
set "POINTER_FILE=%APP_DIR%.env.location"
set "DEFAULT_ENV=%APP_DIR%.env"
set "ENV_EXAMPLE=%APP_DIR%.env.example"

:MENU
cls
set "ACTIVE_ENV=%DEFAULT_ENV%"
set "MODE_LABEL=Default folder aplikasi (.env)"
if exist "%POINTER_FILE%" (
  for /f "usebackq delims=" %%P in ("%POINTER_FILE%") do (
    if not "%%~P"=="" (
      set "ACTIVE_ENV=%%~P"
      set "MODE_LABEL=Lokasi Kustom (.env.location)"
      goto :SHOW_HEADER
    )
  )
)

:SHOW_HEADER
echo ============================================================
echo   PENGATURAN LOKASI AMAN FILE .env (TOKO AKUNTANSI)
echo ============================================================
echo   Mode aktif   : %MODE_LABEL%
echo   Path .env    : %ACTIVE_ENV%
if exist "%ACTIVE_ENV%" (
  echo   Status file  : ADA (siap digunakan server)
) else (
  echo   Status file  : BELUM ADA
)
echo ============================================================
echo.
echo   Pilih lokasi penyimpanan file .env:
echo   [1] C:\ProgramData\TokoApp\.env  (Direkomendasikan - terpisah & aman)
echo   [2] %USERPROFILE%\.toko-config\.env  (Folder pribadi user Windows)
echo   [3] Masukkan path folder/file .env kustom (mis. D:\RahasiaToko\.env)
echo   [4] Kembalikan ke default folder aplikasi (.\.env)
echo   [5] Periksa izin keamanan NTFS file .env saat ini (icacls)
echo   [0] Keluar
echo.
set "PILIH="
set /p "PILIH=Pilih menu [0-5]: "

if "%PILIH%"=="0" exit /b 0
if "%PILIH%"=="1" (
  set "TARGET_ENV=C:\ProgramData\TokoApp\.env"
  goto :APPLY_CUSTOM
)
if "%PILIH%"=="2" (
  set "TARGET_ENV=%USERPROFILE%\.toko-config\.env"
  goto :APPLY_CUSTOM
)
if "%PILIH%"=="3" (
  echo.
  set "CUSTOM_IN="
  set /p "CUSTOM_IN=Masukkan folder tujuan atau path lengkap file .env: "
  if "%CUSTOM_IN%"=="" (
    echo [PERINGATAN] Input kosong dibatalkan.
    pause
    goto :MENU
  )
  set "TARGET_ENV=%CUSTOM_IN:"=%"
  goto :NORMALIZE_CUSTOM
)
if "%PILIH%"=="4" goto :RESET_DEFAULT
if "%PILIH%"=="5" goto :CHECK_ACL
goto :MENU

:NORMALIZE_CUSTOM
for %%F in ("%TARGET_ENV%") do (
  set "LAST_PART=%%~nxF"
)
if /I not "%LAST_PART%"==".env" (
  if "%TARGET_ENV:~-1%"=="\" (
    set "TARGET_ENV=%TARGET_ENV%.env"
  ) else (
    set "TARGET_ENV=%TARGET_ENV%\.env"
  )
)

:APPLY_CUSTOM
for %%D in ("%TARGET_ENV%") do set "TARGET_DIR=%%~dpD"
if not exist "%TARGET_DIR%" (
  mkdir "%TARGET_DIR%" 2>nul
  if errorlevel 1 (
    echo [ERROR] Gagal membuat folder: "%TARGET_DIR%"
    echo         Coba jalankan file ini sebagai Administrator jika perlu.
    pause
    goto :MENU
  )
)

if /I "%ACTIVE_ENV%"=="%TARGET_ENV%" (
  echo [INFO] Lokasi .env sudah mengarah ke "%TARGET_ENV%".
  goto :SECURE_AND_SAVE
)

if exist "%ACTIVE_ENV%" (
  if not exist "%TARGET_ENV%" (
    echo.
    echo Memindahkan file .env yang sudah ada dari:
    echo   %ACTIVE_ENV%
    echo ke lokasi baru:
    echo   %TARGET_ENV%
    move /Y "%ACTIVE_ENV%" "%TARGET_ENV%" >nul 2>&1
    if errorlevel 1 (
      copy /Y "%ACTIVE_ENV%" "%TARGET_ENV%" >nul 2>&1
      if errorlevel 1 (
        echo [ERROR] Gagal menyalin .env ke "%TARGET_ENV%".
        pause
        goto :MENU
      )
      del /F /Q "%ACTIVE_ENV%" >nul 2>&1
    )
    echo [OK] File .env berhasil dipindahkan ke lokasi baru.
  ) else (
    echo [INFO] File target "%TARGET_ENV%" sudah ada. Menggunakan file yang sudah ada di lokasi tujuan.
  )
) else (
  if not exist "%TARGET_ENV%" (
    if exist "%ENV_EXAMPLE%" (
      copy /Y "%ENV_EXAMPLE%" "%TARGET_ENV%" >nul
      echo [OK] File .env baru dibuat dari .env.example di "%TARGET_ENV%".
    ) else (
      type nul > "%TARGET_ENV%"
      echo [OK] File .env kosong dibuat di "%TARGET_ENV%".
    )
  )
)

:SECURE_AND_SAVE
where node >nul 2>&1
if not errorlevel 1 (
  node -e "const fs=require('fs'),c=require('crypto'),p=process.argv[1];if(fs.existsSync(p)){let s=fs.readFileSync(p,'utf8');let ch=false;if(/^JWT_SECRET=\s*$/m.test(s)){s=s.replace(/^JWT_SECRET=\s*$/m,'JWT_SECRET='+c.randomBytes(32).toString('hex'));ch=true;}if(/^JWT_REFRESH_SECRET=\s*$/m.test(s)){s=s.replace(/^JWT_REFRESH_SECRET=\s*$/m,'JWT_REFRESH_SECRET='+c.randomBytes(32).toString('hex'));ch=true;}if(/^NODE_ENV=development\s*$/m.test(s)){s=s.replace(/^NODE_ENV=development\s*$/m,'NODE_ENV=production');ch=true;}if(ch)fs.writeFileSync(p,s,'utf8');}" "%TARGET_ENV%" >nul 2>&1
)

echo.
echo Mengunci hak akses folder dan file .env hanya untuk akun Anda, SYSTEM, dan Administrator...
icacls "%TARGET_DIR:~0,-1%" /inheritance:r /grant:r "%USERNAME%:(OI)(CI)(F)" "*S-1-5-18:(OI)(CI)(F)" "*S-1-5-32-544:(OI)(CI)(F)" >nul 2>&1
icacls "%TARGET_ENV%" /inheritance:r /grant:r "%USERNAME%:(F)" "*S-1-5-18:(F)" "*S-1-5-32-544:(F)" >nul 2>&1
if errorlevel 1 (
  icacls "%TARGET_ENV%" /inheritance:r /grant:r "%USERNAME%:(F)" "*S-1-5-18:(F)" >nul 2>&1
)

> "%POINTER_FILE%" echo %TARGET_ENV%
echo [OK] Lokasi .env disimpan ke .env.location -> %TARGET_ENV%
echo [OK] Mulai sekarang server akan otomatis membaca .env dari lokasi di atas.
echo      Catatan: Jika folder program di-copy ke PC lain, file .env di "%TARGET_ENV%" tetap aman di PC ini.
echo.
pause
goto :MENU

:RESET_DEFAULT
if exist "%ACTIVE_ENV%" (
  if /I not "%ACTIVE_ENV%"=="%DEFAULT_ENV%" (
    if not exist "%DEFAULT_ENV%" (
      move /Y "%ACTIVE_ENV%" "%DEFAULT_ENV%" >nul 2>&1
      if errorlevel 1 copy /Y "%ACTIVE_ENV%" "%DEFAULT_ENV%" >nul 2>&1
    )
  )
)
if exist "%POINTER_FILE%" del /F /Q "%POINTER_FILE%" >nul 2>&1
echo [OK] Lokasi .env dikembalikan ke default folder aplikasi (.\.env).
echo.
pause
goto :MENU

:CHECK_ACL
echo.
if exist "%ACTIVE_ENV%" (
  echo Izin akses NTFS untuk "%ACTIVE_ENV%":
  icacls "%ACTIVE_ENV%"
) else (
  echo [INFO] File "%ACTIVE_ENV%" belum dibuat.
)
echo.
pause
goto :MENU
