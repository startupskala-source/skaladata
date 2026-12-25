@echo off
cd /d "%~dp0"
if not exist node_modules call npm ci --ignore-scripts
wscript "%~dp0ligar.vbs" abrir
