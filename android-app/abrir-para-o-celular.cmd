@echo off
chcp 65001 >nul
title SkalaData para o celular
cd /d "%~dp0.."

rem Dois SkalaData com os mesmos dados derrubam a sessao do WhatsApp. Se ja houver um aberto, para aqui.
rem So continua se a conferencia responder "LIVRE"; qualquer duvida, nao abre.
rem Se estiver ligado sem janela, desliga antes de abrir para o celular.
node --no-warnings vigia.mjs parar >nul 2>&1
set "PORTA="
for /f %%r in ('powershell -NoProfile -Command "if (Get-NetTCPConnection -State Listen -ErrorAction Stop | Where-Object LocalPort -eq 4390) { 'OCUPADA' } else { 'LIVRE' }"') do set "PORTA=%%r"
if not "%PORTA%"=="LIVRE" (
  echo.
  echo  O SkalaData ja esta aberto neste computador.
  echo  Feche a janela dele primeiro e depois abra este arquivo de novo.
  echo  Nunca deixe os dois abertos ao mesmo tempo: isso pode desconectar o seu WhatsApp.
  echo.
  pause
  exit /b 1
)

echo.
echo  ATENCAO: use so no Wi-Fi da sua casa, com senha.
echo  Nesse modo a sua senha passa pela rede sem protecao.
echo  Em Wi-Fi de loja, hotel ou aeroporto, nao use.
echo.
echo  No celular, digite um destes enderecos no app SkalaData:
echo.
powershell -NoProfile -Command "Get-NetIPConfiguration | Where-Object { $_.IPv4DefaultGateway -and $_.NetAdapter.Status -eq 'Up' } | ForEach-Object { $_.IPv4Address.IPAddress } | ForEach-Object { '      ' + $_ + ':4390' }"
echo.
echo  Se o Windows perguntar sobre o firewall, marque so "Redes privadas" e permita.
echo  Para desligar, feche esta janela.
echo.
if not exist node_modules call npm ci --ignore-scripts
set "HOST=0.0.0.0"
set "PORT=4390"
node server.mjs
pause
