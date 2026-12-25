@echo off
cd /d "%~dp0"
if not exist node_modules call npm ci --ignore-scripts
start "" http://localhost:4390
node server.mjs
pause
