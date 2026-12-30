@echo off
chcp 65001 >nul
title CODE RAIN — Windows Ugunsmura (Firewall) Iestatijumi
echo.
echo ===============================================================
echo   CODE RAIN // Atver portus 4173 (HTTP) un 4443 (HTTPS) LAN tiklam
echo ===============================================================
echo.
net session >nul 2>&1
if %errorlevel% neq 0 (
  echo [!] Ludzu palaid so failu ka Administrators:
  echo     Labais klikskis uz Allow-Windows-Firewall.bat -^> Run as administrator
  echo.
  pause
  exit /b 1
)

netsh advfirewall firewall delete rule name="CODE RAIN HTTP 4173" >nul 2>&1
netsh advfirewall firewall delete rule name="CODE RAIN HTTPS 4443" >nul 2>&1
netsh advfirewall firewall add rule name="CODE RAIN HTTP 4173" dir=in action=allow protocol=TCP localport=4173 profile=any
netsh advfirewall firewall add rule name="CODE RAIN HTTPS 4443" dir=in action=allow protocol=TCP localport=4443 profile=any

echo.
echo [OK] Windows Firewall porti 4173 un 4443 atverti gan Public, gan Private tikliem!
echo      Tagad Xiaomi telefons bezsaistes ruteri (piem. 192.168.0.46) vares pieslegties bez blokiem.
echo.
pause
