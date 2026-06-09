@echo off
title QuantCalendar - Sector Returns Dashboard
set NODE_TLS_REJECT_UNAUTHORIZED=0
set ELECTRON_RUN_AS_NODE=1

echo Cleaning up previous server instances on port 3000...
for /f "tokens=5" %%a in ('netstat -aon ^| findstr :3000 ^| findstr LISTENING') do taskkill /f /pid %%a >nul 2>&1
powershell -Command "Get-Process -Id (Get-NetTCPConnection -LocalPort 3000 -ErrorAction SilentlyContinue).OwningProcess -ErrorAction SilentlyContinue | Stop-Process -Force" >nul 2>&1

echo ===================================================
echo  Starting QuantCalendar server...
echo  The dashboard will open automatically in your browser.
echo ===================================================
echo.

"%LOCALAPPDATA%\Programs\antigravity\Antigravity.exe" server.js

pause
