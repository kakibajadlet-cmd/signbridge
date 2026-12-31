@echo off
rem Double-click to run SignBridge on Windows.
cd /d "%~dp0"
set "PATH=%ProgramFiles%\nodejs;%PATH%"

where node >nul 2>nul
if errorlevel 1 (
  echo Node.js is not installed. Get version 22.18 or newer from https://nodejs.org and run this file again.
  pause
  exit /b 1
)

if not exist .env (echo SIGNSPEAK_API_KEY=)>.env
if not exist node_modules call npm ci
if errorlevel 1 goto failed
call npm run build
if errorlevel 1 goto failed

echo.
echo SignBridge runs at the address below. Keep this window open. Press Ctrl+C to stop.
call npm start
if errorlevel 1 goto failed
exit /b 0

:failed
echo.
echo SignBridge did not start. The message above says why.
pause
exit /b 1
