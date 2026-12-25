import test from 'node:test';
import assert from 'node:assert/strict';
import { criarApp } from '../server.mjs';
const H = 3600e3;
async function subir(hora = 10) {
  let t = Date.parse('2026-12-20T00:00:00-03:00') + hora * H; const app = criarApp({ banco: ':memory:', agora: () => t }); await new Promise((ok) => app.servidor.listen(0, '127.0.0.1', ok));
  const base = `http://127.0.0.1:${app.servidor.address().port}`;
  const pessoa = () => { let ck = ''; const api = async (m, c, b) => { const r = await fetch(`${base}/api/${c}`, { method: m, headers: { 'content-type': 'application/json', cookie: ck }, body: b ? JSON.stringify(b) : m === 'GET' ? undefined : '{}' }); if (r.headers.get('set-cookie')) ck = r.headers.get('set-cookie').split(';')[0]; return { codigo: r.status, d: await r.json() }; };
    const ouvir = async (ua = 'Mozilla/5.0 (Windows)') => { const l = [], r = await fetch(`${base}/api/eventos`, { headers: { cookie: ck, 'user-agent': ua } }), d = new TextDecoder(); let s = ''; (async () => { try { for await (const x of r.body) { s += d.decode(x, { stream: true }); let i; while ((i = s.indexOf('\n\n')) >= 0) { const p = s.slice(0, i); s = s.slice(i + 2); if (p.startsWith('data:')) { const j = JSON.parse(p.slice(5)); if (j.tipo === 'venda') l.push(j.id); } } } } catch { /* fechou */ } })(); return l; };
    return { api, ouvir }; };
  const dono = pessoa(); await dono.api('POST', 'criar-dono', { nome: 'D', email: 'd@t.test', senha: 'senha-de-teste' });
  const girar = async (ms = 0) => { t += ms; await app.saidas.girar(); await new Promise((r) => setTimeout(r, 40)); };
  const vender = async (valor, o = {}) => { const id = (await dono.api('POST', 'vendas', { valor, moeda: 'BRL', status: 'paga', ...o })).d.id; await girar(); return id; };
  return { ...app, dono, pessoa, girar, vender, ir: (d) => { t = Date.parse(d); }, fechar: () => { app.servidor.closeAllConnections(); app.servidor.close(); } };
}

test('venda: frase, faturamento do dia só para o dono, meta uma vez, recorde e estorno', async () => {
  const s = await subir();
  try {
    await s.dono.api('POST', 'usuarios', { nome: 'At', email: 'at@t.test', senha: '12345678' }); const at = s.pessoa(); await at.api('POST', 'entrar', { email: 'at@t.test', senha: '12345678' }); const a = await s.dono.ouvir(), b = await at.ouvir();
    await s.vender(6000); assert.deepEqual([a[0].titulo, a[0].valor, a[0].texto], ['🤑 Venda aprovada', 'R$ 60,00', 'Primeira do dia, chefe! Hoje você já faturou R$ 60,00 em 1 venda']); assert.ok(!('dono' in a[0])); assert.equal(b.length, 1); assert.ok(!/faturou|60,00 em/.test(b[0].texto));
    const id = await s.vender(5000); assert.match(a[1].texto, /chefe! Hoje/); assert.match(a[1].texto, /R\$ 110,00 em 2 vendas/); assert.deepEqual([a[2].evento, a[2].valor], ['meta', 'R$ 100,00']); assert.equal(b.length, 2); // meta não vai para a equipe
    await s.vender(1000); assert.equal(a.length, 4); await s.dono.api('PUT', `vendas/${id}`, { status: 'estornada' }); await s.girar(); assert.equal(a[4].titulo, '😕 Venda estornada'); assert.ok(!/faturou/.test(a[4].texto));
    for (const d of ['21', '22']) { s.ir(`2026-12-${d}T10:00:00-03:00`); await s.vender(2000); } assert.ok(!a.some((x) => x.evento === 'recorde'));
    s.ir('2026-12-23T10:00:00-03:00'); await s.dono.api('POST', 'entrar', { email: 'd@t.test', senha: 'senha-de-teste' }); await s.vender(8000); await s.vender(500); const r = a.filter((x) => x.evento === 'recorde'); assert.equal(r.length, 1); assert.deepEqual([r[0].valor, r[0].texto], ['R$ 80,00', 'Melhor dia da história, chefe! O melhor até ontem era R$ 70,00']);
  } finally { s.fechar(); }
});

test('resumo do dia: na hora certa, uma vez, compara com ontem e dia sem venda', async () => {
  const s = await subir(21);
  try {
    const a = await s.dono.ouvir(); await s.vender(10000); a.length = 0; await s.girar(); assert.equal(a.length, 0); await s.girar(H + 5000); await s.girar(60e3); assert.equal(a.length, 1); assert.deepEqual([a[0].titulo, a[0].valor, a[0].texto], ['📊 Faturamento de hoje', 'R$ 100,00', 'Boa, chefe! 1 venda, média de R$ 100,00']);
    s.ir('2026-12-21T22:10:00-03:00'); await s.girar(); assert.match(a[1].texto, /não caiu venda, chefe/);
    assert.equal((await s.dono.api('POST', 'avisos/estilo', { nome: 'Sid {x}*', estilo: 'animado', horas: '12,22', metas: false })).codigo, 200); assert.equal((await s.dono.api('POST', 'avisos/estilo', { horas: '3' })).codigo, 400);
    s.ir('2026-12-22T12:00:10-03:00'); await s.vender(25000); assert.match(a.at(-2).texto, /^Primeira do dia, Sid x! /); assert.equal(a.at(-1).valor, 'R$ 250,00'); assert.match(a.at(-1).texto, /^Bom ritmo, Sid x! 1 venda/); assert.ok(!a.some((x) => x.evento === 'meta' && x.valor === 'R$ 200,00'));
    await s.dono.api('POST', 'avisos/estilo', { nome: '', estilo: 'animado', horas: '', metas: false }); await s.vender(100); assert.ok(!/\{|, !/.test(a.at(-1).texto)); const n = a.length; s.ir('2026-12-22T22:10:00-03:00'); await s.girar(); assert.equal(a.length, n);
    await s.dono.api('POST', 'avisos/estilo', { estilo: 'simples', horas: '', metas: false }); await s.vender(100); assert.equal(a.at(-1).titulo, 'Venda aprovada'); assert.match(a.at(-1).texto, /^Hoje você já faturou/);
  } finally { s.fechar(); }
});

test('disparador: um por minuto até desligar, sem mexer nas vendas', async () => {
  const s = await subir();
  try {
    const a = await s.dono.ouvir(); await s.dono.api('POST', 'avisos/disparador', { ligar: true }); assert.equal((await s.dono.api('GET', 'avisos')).d.testando, true);
    await s.girar(); await s.girar(1000); await s.girar(30e3); assert.equal(a.length, 1); for (let i = 0; i < 8; i++) await s.girar(60e3); assert.equal(a.length, 9);
    assert.ok(a.every((x) => !/teste/i.test(x.titulo + x.texto) && ['R$ 19,90', 'R$ 27,90'].includes(x.valor) && [...`${x.titulo}: ${x.valor}`].length <= 30)); assert.deepEqual([0, 1, 2].map((i) => /Pix gerado/.test(a[i].titulo) ? 'pix' : /Cartão aprovado/.test(a[i].titulo) ? 'cartao' : 'venda'), ['pix', 'venda', 'cartao']);
    assert.equal((await s.dono.api('GET', 'vendas')).d.length, 0); assert.equal(s.db.prepare('SELECT COUNT(*) n FROM entregas').get().n, 0);
    await s.dono.api('POST', 'avisos/disparador', { ligar: false }); await s.girar(120e3); assert.equal(a.length, 9); await s.dono.api('POST', 'avisos/exemplo'); await s.girar(); assert.match(a[9].texto, /^Boa, chefe! Hoje/);
    await s.dono.api('POST', 'usuarios', { nome: 'At', email: 'at@t.test', senha: '12345678' }); const at = s.pessoa(); await at.api('POST', 'entrar', { email: 'at@t.test', senha: '12345678' }); for (const c of ['disparador', 'exemplo', 'estilo']) assert.equal((await at.api('POST', 'avisos/' + c, { ligar: true })).codigo, 403);
  } finally { s.fechar(); }
});

test('mostra quais aparelhos estão recebendo', async () => {
  const s = await subir();
  try {
    await s.dono.ouvir(); await s.dono.ouvir('Dalvik/2.1.0 (Linux; U; Android 15; SM-A55)'); await s.dono.ouvir('Mozilla/5.0 (Linux; Android 15; SM-A55; wv) AppleWebKit/537.36 Chrome/140 Mobile Safari/537.36'); await s.dono.ouvir('Mozilla/5.0 (Linux; Android 10; K) Chrome/140 Mobile Safari/537.36');
    assert.deepEqual((await s.dono.api('GET', 'avisos')).d.aparelhos, { fundo: 1, app: 1, navegador: 1, computador: 1 });
  } finally { s.fechar(); }
});

test('aviso no WhatsApp leva a mesma mensagem do dono', async () => {
  const s = await subir();
  try {
    const q = Number(s.db.prepare("INSERT INTO conexoes(nome,tipo) VALUES('q','qr')").run().lastInsertRowid); assert.equal((await s.dono.api('POST', 'avisos', { numero: '5547999990000', conexao: q, eventos: 'venda.aprovada' })).codigo, 200);
    await s.vender(12000); const l = s.db.prepare('SELECT evento,corpo FROM entregas ORDER BY id').all().map((x) => [x.evento, JSON.parse(x.corpo).mensagem]); assert.equal(l[0][1], '*🤑 Venda aprovada: R$ 120,00*\nPrimeira do dia, chefe! Hoje você já faturou R$ 120,00 em 1 venda'); assert.equal(l[1][0], 'meta');
  } finally { s.fechar(); }
});
