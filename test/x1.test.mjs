import test from 'node:test';
import assert from 'node:assert/strict';
import { criarApp } from '../server.mjs';
import { instalar, respostas } from '../base-x1.mjs';

async function subir() {
  let t = Date.now(); const app = criarApp({ banco: ':memory:', agora: () => t, chaves: () => ({ id: 'I', segredo: 'S' }), buscar: async () => ({ ok: true, status: 200, json: async () => ({}) }) });
  await new Promise((ok) => app.servidor.listen(0, '127.0.0.1', ok)); const base = `http://127.0.0.1:${app.servidor.address().port}`; let ck = '';
  const api = async (m, c, b) => { const r = await fetch(`${base}/api/${c}`, { method: m, headers: { 'content-type': 'application/json', cookie: ck }, body: b ? JSON.stringify(b) : m === 'GET' ? undefined : '{}' }); if (r.headers.get('set-cookie')) ck = r.headers.get('set-cookie').split(';')[0]; const d = await r.json(); assert.ok(r.ok, JSON.stringify(d)); return d; };
  await api('POST', 'criar-dono', { nome: 'D', email: 'd@t.test', senha: 'senha-de-teste' });
  app.db.exec("INSERT INTO produtos(nome,preco,moeda,pag_oferta) VALUES('Colmeia multilogin',2990,'BRL','ofcol01'),('Solyn',1990,'BRL','ofsol01')");
  const n = instalar(app.db), saiu = async (v) => (await api('GET', `conversas/${v}`)).mensagens.filter((m) => m.direcao === 'saida').map((m) => m.texto);
  const andar = async (min = 1) => { for (let i = 0; i < 6; i++) { t += min * 1e4; await app.motor.girar(); } };
  const diz = async (texto, tel = '5511900000001') => { const v = (await api('POST', 'simular', { telefone: tel, texto, nome: 'Ana Souza' })).conversa; await andar(); return v; };
  return { ...app, n, api, diz, saiu, andar, passar: async (min) => { t += min * 6e4; await andar(); }, situacao: async (v) => (await api('GET', `conversas/${v}`)).status, fechar: () => { app.servidor.closeAllConnections(); app.servidor.close(); } };
}
const ligar = async (s) => { for (const f of await s.api('GET', 'fluxos')) await s.api('PUT', `fluxos/${f.id}`, { nome: f.nome, gatilho: f.gatilho, palavras: f.palavras, uma_vez: f.uma_vez, conexao_id: f.conexao_id, passos: f.passos, ativo: true }); };

test('base do x1 entra desligada, uma vez só, e não responde ninguém enquanto está desligada', async () => {
  const s = await subir();
  try {
    assert.deepEqual(s.n, { fluxos: 2, respostas: respostas.length }); assert.deepEqual(instalar(s.db), { fluxos: 0, respostas: 0 });
    assert.ok((await s.api('GET', 'fluxos')).every((f) => !f.ativo)); assert.deepEqual(await s.saiu(await s.diz('Oi, vi o anúncio do Solyn')), []);
    for (const f of await s.api('GET', 'fluxos')) { const ids = new Set(f.passos.map((p) => p.id)); assert.equal(ids.size, f.passos.length); for (const p of f.passos) for (const k of ['entao', 'senao', 'semresposta']) if (p[k]) assert.ok(ids.has(p[k]), `${p.id}.${k}`); }
  } finally { s.fechar(); }
});

test('x1 do Solyn: pergunta, oferta, link, lembretes e para', async () => {
  const s = await subir();
  try {
    await ligar(s); const v = await s.diz('Oi, vi o anúncio do Solyn'); assert.match((await s.saiu(v)).at(-1), /^(Oi|Olá), \*Ana\*![\s\S]*\*Android\*\?$/);
    await s.diz('sim, é samsung'); assert.match((await s.saiu(v)).at(-1), /quando você mais ouve/); await s.diz('no trabalho'); assert.match((await s.saiu(v)).at(-1), /19,90/); await s.diz('quero sim');
    const l = await s.saiu(v); assert.match(l.at(-2), /ofsol01/); assert.match(l.at(-1), /na hora de pagar/);
    assert.deepEqual((await s.api('GET', 'vendas')).map((x) => [x.valor, x.status]), [[1990, 'pendente']]);
    await s.passar(61); assert.match((await s.saiu(v)).at(-1), /Conseguiu pagar/); await s.passar(1441); assert.match((await s.saiu(v)).at(-1), /Não vou mais te lembrar/);
    const total = (await s.saiu(v)).length; await s.passar(5000); assert.equal((await s.saiu(v)).length, total);
  } finally { s.fechar(); }
});

test('x1 não vende para quem não pode usar, e dúvida ou "não" vai para uma pessoa', async () => {
  const s = await subir();
  try {
    await ligar(s); const a = await s.diz('solyn', '5511900000002'); await s.diz('não, uso iphone', '5511900000002'); assert.match((await s.saiu(a)).at(-1), /só em Android/); assert.equal((await s.api('GET', 'vendas')).length, 0);
    const b = await s.diz('quero o Colmeia', '5511900000003'); await s.diz('sim, windows', '5511900000003'); assert.match((await s.saiu(b)).at(-1), /29,90/); await s.diz('achei caro', '5511900000003'); assert.match((await s.saiu(b)).at(-1), /foi o valor/); await s.diz('o valor', '5511900000003'); assert.equal(await s.situacao(b), 'humano');
    const c = await s.diz('colmeia', '5511900000004'); await s.diz('é seguro?', '5511900000004'); assert.match((await s.saiu(c)).at(-1), /\*suporte\* te responda/); assert.equal(await s.situacao(c), 'humano');
    const d = await s.diz('solyn', '5511900000005'); await s.diz('SAIR', '5511900000005'); const n = (await s.saiu(d)).length; await s.passar(3000); assert.equal((await s.saiu(d)).length, n);
  } finally { s.fechar(); }
});
