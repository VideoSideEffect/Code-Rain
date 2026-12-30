@echo off
title CODE RAIN - 3D Koda Projekcijas Konsole
cd /d "%~dp0"
echo.
echo =========================================================
echo   CODE RAIN // 3D Koda Projekcijas Konsole (Offline LAN)
echo =========================================================
echo.

where node >nul 2>nul
if %errorlevel% neq 0 (
  echo Node.js nav instalets - atveru paspietiekamo bezsaistes index.html failu...
  start "" "%~dp0index.html"
  exit /b 0
)

start "" cmd /c "timeout /t 1 /nobreak >nul && start http://localhost:4173/"
node server.mjs
pause
