@echo off
chcp 65001 >nul
title CODE RAIN — 3D Koda Projekcijas Konsole (Offline LAN)
cd /d "%~dp0"
echo.
echo ===============================================================
echo   CODE RAIN // 3D Koda Projekcijas Konsole (100%% Bez Interneta)
echo ===============================================================
echo.

where node >nul 2>nul
if %errorlevel% neq 0 (
  echo [!] Node.js nav atrasts. Atveru paspietiekamo bezsaistes index.html...
  echo     (Telefona Wi-Fi QR kamerai vajadzigs Node.js no nodejs.org - 1x instalacija)
  start "" "%~dp0index.html"
  timeout /t 4 >nul
  exit /b 0
)

REM Ja 4173 ports jau klausas, vienkarsi atver parluku
netstat -ano | findstr ":4173 " | findstr "LISTENING" >nul 2>nul
if %errorlevel% equ 0 (
  echo   Konsole jau darbojas uz porta 4173! Atveru parlukprogramma...
  start "" "http://localhost:4173/"
  exit /b 0
)

echo   Palaizu lokalo bezsaistes HTTP (:4173) + HTTPS (:4443) serveri...
echo   (Ja telefons nevar pieslegties pa Wi-Fi, 1x palaid Allow-Windows-Firewall.bat ka Administrators!)
echo.
start "" cmd /c "timeout /t 2 /nobreak >nul && start http://localhost:4173/"
node server.mjs
pause
