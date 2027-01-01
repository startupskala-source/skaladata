import test from 'node:test';
import assert from 'node:assert/strict';
import { criarApp } from '../server.mjs';

test('admin@skala entra; trocar o acesso pede a senha atual, recusa senha fraca e derruba os outros aparelhos', async () => {
  const app = criarApp({ banco: ':memory:' }); await new Promise((ok) => app.servidor.listen(0, '127.0.0.1', ok)); const base = `http://127.0.0.1:${app.servidor.address().port}/api/`;
  const aparelho = () => { let ck = ''; return async (m, c, b) => { const r = await fetch(base + c, { method: m, headers: { 'content-type': 'application/json', cookie: ck }, body: m === 'GET' ? undefined : JSON.stringify(b ?? {}) }); if (r.headers.get('set-cookie')) ck = r.headers.get('set-cookie').split(';')[0]; return { codigo: r.status, ...(await r.json()) }; }; };
  try {
    const pc = aparelho(), cel = aparelho(); await pc('POST', 'criar-dono', { nome: 'D', email: 'dono@local.test', senha: 'senha-antiga-1' }); await cel('POST', 'entrar', { email: 'dono@local.test', senha: 'senha-antiga-1' });
    const troca = (d) => pc('PUT', 'acesso', { email: 'Admin@Skala', atual: 'senha-antiga-1', ...d });
    assert.match((await troca({ atual: 'errada' })).erro, /atual/); assert.match((await troca({ senha: 'curta', repete: 'curta' })).erro, /10/); assert.match((await troca({ senha: 'admin@skala', repete: 'admin@skala' })).erro, /igual ao usuário/); assert.match((await troca({ senha: 'uma-senha-longa', repete: 'outra-senha-longa' })).erro, /não são iguais/); assert.match((await troca({ email: 'admin' })).erro, /@/);
    assert.equal((await troca({})).codigo, 200); assert.equal((await cel('GET', 'inicio')).usuario.email, 'admin@skala', 'só o usuário mudou: ninguém cai');
    assert.equal((await troca({ senha: 'uma-senha-longa', repete: 'uma-senha-longa' })).codigo, 200); assert.ok(!(await cel('GET', 'inicio')).usuario, 'senha nova derruba o outro aparelho'); assert.equal((await pc('GET', 'inicio')).usuario.email, 'admin@skala');
    assert.equal((await cel('POST', 'entrar', { email: 'admin@skala', senha: 'senha-antiga-1' })).codigo, 401); assert.equal((await cel('POST', 'entrar', { email: 'ADMIN@skala', senha: 'uma-senha-longa' })).codigo, 200);
    assert.equal((await aparelho()('PUT', 'acesso', {})).codigo, 401);
  } finally { app.servidor.closeAllConnections(); app.servidor.close(); }
});

test('quem esqueceu a senha define outra no servidor, e ela vale na hora', async () => {
  const { trocar } = await import('../nova-senha.mjs'); const app = criarApp({ banco: ':memory:' }); await new Promise((ok) => app.servidor.listen(0, '127.0.0.1', ok)); const base = `http://127.0.0.1:${app.servidor.address().port}/api/`;
  const post = async (c, b) => (await fetch(base + c, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) })).status;
  try {
    assert.match(trocar(app.db, 'uma-senha-longa', 'uma-senha-longa'), /dono/); await post('criar-dono', { nome: 'D', email: 'admin@skala', senha: 'esquecida-1' });
    assert.match(trocar(app.db, 'curta', 'curta'), /10/); assert.match(trocar(app.db, 'Admin@Skala', 'Admin@Skala'), /igual/); assert.match(trocar(app.db, 'uma-senha-longa', 'outra-senha'), /não são iguais/);
    assert.equal(trocar(app.db, 'uma-senha-longa', 'uma-senha-longa'), ''); assert.equal(await post('entrar', { email: 'admin@skala', senha: 'esquecida-1' }), 401); assert.equal(await post('entrar', { email: 'admin@skala', senha: 'uma-senha-longa' }), 200);
  } finally { app.servidor.closeAllConnections(); app.servidor.close(); }
});
