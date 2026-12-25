import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const espera = (ms) => new Promise((ok) => setTimeout(ok, ms));
test('liga sem janela, religa se cair, não liga dois e desliga', async () => {
  const d = mkdtempSync(join(tmpdir(), 'vigia-')), porta = await new Promise((ok) => { const s = createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => ok(port)); }); });
  const env = { ...process.env, SKALA_DB: join(d, 'skaladata.db'), SKALA_ENV: join(d, 'nada'), PORT: String(porta) }, vivo = async () => { for (let i = 0; i < 60; i++) { try { if ((await fetch(`http://127.0.0.1:${porta}/api/inicio`)).ok) return true; } catch { /* ainda não */ } await espera(200); } return false; }, pids = () => JSON.parse(readFileSync(join(d, 'ligado.json'), 'utf8'));
  const v = spawn(process.execPath, ['--no-warnings', 'vigia.mjs'], { env, stdio: 'ignore' });
  try {
    assert.ok(await vivo()); const um = pids().sistema; assert.match(execFileSync(process.execPath, ['--no-warnings', 'vigia.mjs'], { env }).toString(), /já está ligado/); assert.equal(pids().sistema, um);
    process.kill(um); await espera(3500); assert.ok(await vivo()); assert.notEqual(pids().sistema, um);
    assert.match(execFileSync(process.execPath, ['--no-warnings', 'vigia.mjs', 'parar'], { env }).toString(), /desligado/); await espera(300); await assert.rejects(fetch(`http://127.0.0.1:${porta}/`));
    writeFileSync(join(d, 'ligado.json'), JSON.stringify({ vigia: process.pid, sistema: process.pid })); execFileSync(process.execPath, ['--no-warnings', 'vigia.mjs', 'parar'], { env }); // número reaproveitado: não mata ninguém
  } finally { v.kill(); try { process.kill(pids().sistema); } catch { /* já saiu */ } }
});
