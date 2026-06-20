@echo off
setlocal

cd /d "%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -Command "$root = (Resolve-Path '.').Path; Get-CimInstance Win32_Process | Where-Object { ($_.Name -match '^(electron|cmd|node)\.exe$') -and ($_.CommandLine -like ('*' + $root + '*')) } | ForEach-Object { Write-Host ('Stopping C Mind Map process. PID=' + $_.ProcessId); Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }; $connections = Get-NetTCPConnection -LocalPort 5173 -State Listen -ErrorAction SilentlyContinue; $connections | Select-Object -ExpandProperty OwningProcess -Unique | ForEach-Object { Write-Host ('Stopping C Mind Map dev server. PID=' + $_); Stop-Process -Id $_ -Force -ErrorAction SilentlyContinue }"

endlocal
