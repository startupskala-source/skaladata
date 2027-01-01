import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { criarApp } from '../server.mjs';

test('no servidor, só cria o dono quem tem o código, e a senha errada trava por visitante', async () => {
  process.env.CODIGO_DONO = 'abc123'; process.env.CONFIAR_PROXY = '1';
  const app = criarApp({ banco: ':memory:' }); await new Promise((ok) => app.servidor.listen(0, '127.0.0.1', ok)); const base = `http://127.0.0.1:${app.servidor.address().port}/api/`;
  const post = async (c, b, ip) => { const r = await fetch(base + c, { method: 'POST', headers: { 'content-type': 'application/json', 'x-forwarded-for': ip, 'x-forwarded-proto': 'https' }, body: JSON.stringify(b) }); return [r.status, r.headers.get('set-cookie') ?? '']; };
  const dono = { nome: 'D', email: 'd@t.test', senha: 'senha-de-teste' };
  try {
    assert.equal((await (await fetch(base + 'inicio')).json()).codigo, true);
    assert.equal((await post('criar-dono', dono, '200.1.1.1'))[0], 403); for (let i = 0; i < 7; i++) assert.equal((await post('criar-dono', { ...dono, codigo: 'x' }, '200.1.1.1'))[0], 403);
    assert.equal((await post('criar-dono', { ...dono, codigo: 'abc123' }, '200.1.1.1'))[0], 429); const [s, c] = await post('criar-dono', { ...dono, codigo: ' abc123 ' }, '200.1.1.2'); assert.equal(s, 200); assert.match(c, /Secure/); assert.match(c, /HttpOnly/);
    assert.equal((await (await fetch(base + 'inicio')).json()).codigo, undefined);
    for (let i = 0; i < 8; i++) assert.equal((await post('entrar', { email: 'd@t.test', senha: 'errada' }, '200.1.1.3'))[0], 401);
    assert.equal((await post('entrar', { email: 'd@t.test', senha: 'senha-de-teste' }, '200.1.1.3'))[0], 429); assert.equal((await post('entrar', { email: 'd@t.test', senha: 'senha-de-teste' }, '200.1.1.4'))[0], 200);
  } finally { delete process.env.CODIGO_DONO; delete process.env.CONFIAR_PROXY; app.servidor.closeAllConnections(); app.servidor.close(); }
});

test('cópia diária abre inteira e guarda só as 7 mais novas', () => {
  const d = mkdtempSync(join(tmpdir(), 'copia-')), banco = join(d, 'skaladata.db'), db = new DatabaseSync(banco); db.exec('CREATE TABLE t(a); INSERT INTO t VALUES(1),(2)');
  const roda = () => execFileSync(process.execPath, ['--no-warnings', 'copiar-banco.mjs'], { env: { ...process.env, SKALA_DB: banco } }); roda(); const p = join(d, 'copias-diarias');
  for (let i = 1; i <= 9; i++) writeFileSync(join(p, `skaladata-2020-01-0${i}.db`), ''); writeFileSync(join(p, 'minha.db'), ''); roda();
  const l = readdirSync(p); assert.equal(l.filter((x) => x.startsWith('skaladata-')).length, 7); assert.ok(l.includes('minha.db')); const nova = l.filter((x) => x.startsWith('skaladata-')).sort().at(-1); const c = new DatabaseSync(join(p, nova)); assert.equal(c.prepare('SELECT count(*) n FROM t').get().n, 2); c.close(); db.close();
});

test('atrás do proxy, inventar o endereço não escapa do limite de senhas', async () => {
  process.env.CONFIAR_PROXY = '1'; const app = criarApp({ banco: ':memory:' }); await new Promise((ok) => app.servidor.listen(0, '127.0.0.1', ok)); const base = `http://127.0.0.1:${app.servidor.address().port}/api/`;
  const post = async (c, b, ip) => (await fetch(base + c, { method: 'POST', headers: { 'content-type': 'application/json', 'x-forwarded-for': ip }, body: JSON.stringify(b) })).status;
  try {
    await post('criar-dono', { nome: 'D', email: 'd@t.test', senha: 'senha-de-teste' }, '200.1.1.1');
    for (let i = 0; i < 8; i++) assert.equal(await post('entrar', { email: 'd@t.test', senha: 'x' }, `9.9.9.${i}, 200.1.1.2`), 401);
    assert.equal(await post('entrar', { email: 'd@t.test', senha: 'senha-de-teste' }, '9.9.9.99, 200.1.1.2'), 429); assert.equal(await post('entrar', { email: 'd@t.test', senha: 'senha-de-teste' }, '200.1.1.3'), 200);
  } finally { delete process.env.CONFIAR_PROXY; app.servidor.closeAllConnections(); app.servidor.close(); }
});
