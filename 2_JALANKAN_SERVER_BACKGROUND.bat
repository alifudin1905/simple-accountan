@echo off
setlocal EnableExtensions
cd /d "%~dp0"

if not exist "logs" mkdir "logs"

echo [%date% %time%] Menunggu layanan Windows/PostgreSQL siap... >> "logs\server.log"
timeout /t 5 /nobreak >nul

where node >nul 2>&1
if errorlevel 1 (
  echo [%date% %time%] ERROR: Node.js tidak ditemukan di PATH. >> "logs\server.log"
  exit /b 1
)

if not exist "dist\index.html" (
  echo [%date% %time%] Hasil build belum ada, menjalankan npm run build... >> "logs\server.log"
  call npm run build >> "logs\server.log" 2>&1
)

if exist ".env.location" (
  for /f "usebackq delims=" %%P in (".env.location") do (
    if not "%%~P"=="" (
      set "DOTENV_CONFIG_PATH=%%~P"
      goto :GOT_ENV_BG
    )
  )
)
:GOT_ENV_BG

set "NODE_ENV=production"
echo [%date% %time%] Memulai TOKO Server mode produksi... >> "logs\server.log"

node -e "const [maj,min]=process.versions.node.split('.').map(Number); process.exit((maj>22 || (maj===22 && min>=18)) ? 0 : 1)" >nul 2>&1
if errorlevel 1 (
  call npx tsx server.ts >> "logs\server.log" 2>&1
) else (
  node server.ts >> "logs\server.log" 2>&1
)
