@echo off
setlocal

cd /d "%~dp0"
set "PORT=5173"
set "URL=http://127.0.0.1:%PORT%/"
set "LOG=vite-dev.log"
set "ERR=vite-dev.err.log"
set "ELECTRON_LOG=electron-dev.log"
set "ELECTRON_ERR=electron-dev.err.log"

where npm.cmd >nul 2>nul
if errorlevel 1 (
  echo npm.cmd was not found.
  echo Install Node.js and run this file again.
  exit /b 1
)

if not exist node_modules (
  echo Installing dependencies...
  call npm.cmd install
  if errorlevel 1 exit /b 1
)

powershell -NoProfile -ExecutionPolicy Bypass -Command "if (Get-NetTCPConnection -LocalPort %PORT% -State Listen -ErrorAction SilentlyContinue) { exit 0 } else { exit 1 }"
if errorlevel 1 (
  echo Starting C Mind Map dev server.
  start "C Mind Map Dev Server" /min cmd /c "cd /d ""%~dp0"" && npm.cmd run dev -- --port %PORT% > ""%LOG%"" 2> ""%ERR%"""
)

echo Waiting for C Mind Map.
powershell -NoProfile -ExecutionPolicy Bypass -Command "$url = '%URL%'; $ready = $false; for ($i = 0; $i -lt 30; $i++) { try { Invoke-WebRequest -UseBasicParsing $url -TimeoutSec 1 | Out-Null; $ready = $true; break } catch { Start-Sleep -Milliseconds 500 } }; if (-not $ready) { Write-Host 'C Mind Map did not become ready. Check vite-dev.err.log.'; exit 1 }"
if errorlevel 1 exit /b 1

powershell -NoProfile -ExecutionPolicy Bypass -Command "$root = (Resolve-Path '.').Path; $app = Get-CimInstance Win32_Process | Where-Object { $_.Name -eq 'electron.exe' -and $_.CommandLine -like ('*' + $root + '*') -and $_.CommandLine -notlike '*--type=*' }; if ($app) { exit 0 } else { exit 1 }"
if errorlevel 1 (
  echo Opening C Mind Map desktop app.
  start "C Mind Map Desktop" /min cmd /c "cd /d ""%~dp0"" && set VITE_DEV_SERVER_URL=%URL%&& npm.cmd run electron > ""%ELECTRON_LOG%"" 2> ""%ELECTRON_ERR%"""
) else (
  echo C Mind Map desktop app is already running.
)

endlocal
