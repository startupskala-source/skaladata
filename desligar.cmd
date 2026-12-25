@echo off
cd /d "%~dp0"
node --no-warnings vigia.mjs parar
timeout /t 4 >nul
