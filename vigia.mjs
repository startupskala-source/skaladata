// Mantém o SkalaData ligado sem janela: se ele cair, liga de novo.
//   node vigia.mjs          liga (não faz nada se já estiver ligado)
//   node vigia.mjs parar    desliga
import { spawn } from 'node:child_process';
import { closeSync, mkdirSync, openSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { connect } from 'node:net';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
const AQUI = dirname(fileURLToPath(import.meta.url)), PASTA = process.env.SKALA_DB ? dirname(process.env.SKALA_DB) : join(AQUI, 'data'), PIDS = join(PASTA, 'ligado.json'), LOG = join(PASTA, 'skaladata.log'), porta = Number(process.env.PORT) || 4390;
const ocupada = () => new Promise((ok) => { const s = connect(porta, '127.0.0.1'); s.once('connect', () => { s.destroy(); ok(true); }); s.once('error', () => ok(false)); });
const espera = (ms) => new Promise((ok) => setTimeout(ok, ms));
mkdirSync(PASTA, { recursive: true });

if (process.argv[2] === 'parar') {
  let p; try { p = JSON.parse(readFileSync(PIDS, 'utf8')); } catch { p = null; }
  if (p && await ocupada()) for (const id of [p.vigia, p.sistema]) try { process.kill(id); } catch { /* já tinha saído */ } // só mata o que o arquivo diz se o sistema responde: o número pode ter ido para outro programa
  rmSync(PIDS, { force: true }); for (let i = 0; i < 20 && await ocupada(); i++) await espera(250);
  const ainda = await ocupada(); console.log(ainda ? 'O SkalaData continua aberto por outra janela. Feche essa janela.' : 'SkalaData desligado.'); process.exit(ainda ? 1 : 0);
}
if (await ocupada()) { console.log('O SkalaData já está ligado.'); process.exit(0); } // dois ao mesmo tempo derrubam o WhatsApp
try { if (statSync(LOG).size > 5e6) rmSync(LOG); } catch { /* ainda não existe */ }
const log = openSync(LOG, 'a'); let quedas = [];
process.on('exit', () => closeSync(log));
for (;;) {
  const f = spawn(process.execPath, ['--no-warnings', 'server.mjs'], { cwd: AQUI, stdio: ['ignore', log, log], windowsHide: true });
  writeFileSync(PIDS, JSON.stringify({ vigia: process.pid, sistema: f.pid }));
  await new Promise((ok) => { f.once('exit', ok); f.once('error', ok); });
  const agora = Date.now(); quedas = [...quedas.filter((t) => agora - t < 10 * 60e3), agora];
  writeFileSync(log, `${new Date().toISOString()} caiu, vou ligar de novo\n`);
  await espera(quedas.length > 5 ? 60e3 : 3e3); // caindo sem parar: tenta com calma
}
