import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createHmac } from 'node:crypto';
import { criarApp } from '../server.mjs';

async function subir() {
  let t = Date.now(), codigo = 200; const recebidos = [];
  const destino = http.createServer(async (q, r) => { let b = ''; for await (const c of q) b += c; recebidos.push({ h: q.headers, b }); r.writeHead(codigo, codigo === 302 ? { location: 'http://127.0.0.1:1/' } : {}); r.end('ok'); });
  const app = criarApp({ banco: ':memory:', agora: () => t }); for (const s of [destino, app.servidor]) await new Promise((ok) => s.listen(0, '127.0.0.1', ok));
  const base = `http://127.0.0.1:${app.servidor.address().port}`; let cookie = '';
  const api = async (m, c, b) => { const r = await fetch(`${base}/api/${c}`, { method: m, headers: { 'content-type': 'application/json', cookie }, body: b ? JSON.stringify(b) : m === 'GET' ? undefined : '{}' }); if (r.headers.get('set-cookie')) cookie = r.headers.get('set-cookie').split(';')[0]; return { codigo: r.status, d: await r.json() }; };
  await api('POST', 'criar-dono', { nome: 'D', email: 'd@t.test', senha: 'senha-de-teste' });
  return { ...app, api, recebidos, url: `http://127.0.0.1:${destino.address().port}/venda`, responder: (c) => { codigo = c; }, passar: (ms) => { t += ms; }, fechar: () => { for (const s of [destino, app.servidor]) { s.closeAllConnections(); s.close(); } } };
}

test('webhook de saída: avisa cada mudança uma vez, assinado, só dos eventos escolhidos', async () => {
  const s = await subir();
  try {
    assert.equal((await s.api('POST', 'saidas', { nome: 'x', url: 'javascript:alert(1)', eventos: 'venda.aprovada' })).codigo, 400);
    assert.equal((await s.api('POST', 'saidas', { nome: 'x', url: s.url, eventos: '' })).codigo, 400);
    await s.api('POST', 'saidas', { nome: 'n8n', url: s.url, eventos: 'venda.aprovada,venda.estornada', ativo: true });
    const segredo = (await s.api('GET', 'saidas')).d[0].segredo;
    const p = (await s.api('POST', 'produtos', { nome: 'Guia', preco: 1500000, moeda: 'AOA' })).d.id, c = (await s.api('POST', 'contatos', { nome: 'Rui', telefone: '244911111111' })).d.id;
    const v = (await s.api('POST', 'vendas', { contato_id: c, produto_id: p, valor: 1500000, moeda: 'AOA', status: 'pendente' })).d.id;
    await s.saidas.girar(); assert.equal(s.recebidos.length, 0);
    await s.api('PUT', `vendas/${v}`, { status: 'paga' }); await s.api('PUT', `vendas/${v}`, { status: 'paga', valor: 1500000 });
    await s.saidas.girar(); await s.saidas.girar(); assert.equal(s.recebidos.length, 1);
    const { h, b } = s.recebidos[0], j = JSON.parse(b);
    assert.equal(h['x-skaladata-assinatura'], 'sha256=' + createHmac('sha256', segredo).update(b).digest('hex'));
    assert.deepEqual([j.evento, j.teste, j.venda.valor, j.venda.moeda, j.venda.produto, j.venda.cliente.telefone], ['venda.aprovada', false, 15000, 'AOA', 'Guia', '244911111111']);
    await s.api('PUT', `vendas/${v}`, { status: 'estornada' }); await s.saidas.girar(); assert.equal(JSON.parse(s.recebidos[1].b).evento, 'venda.estornada');
  } finally { s.fechar(); }
});

test('webhook de saída: tenta de novo com a mesma identificação e desiste no fim', async () => {
  const s = await subir();
  try {
    await s.api('POST', 'saidas', { nome: 'n8n', url: s.url, eventos: 'venda.aprovada', ativo: true }); s.responder(500);
    await s.api('POST', 'vendas', { valor: 100, moeda: 'BRL', status: 'paga' }); await s.saidas.girar(); await s.saidas.girar();
    assert.equal(s.recebidos.length, 1); let e = (await s.api('GET', 'entregas')).d[0]; assert.deepEqual([e.status, e.resposta], ['fila', 'O endereço respondeu 500']);
    s.responder(302); s.passar(61e3); await s.saidas.girar(); assert.equal(s.recebidos.length, 2); // não segue desvio
    s.responder(500); for (let i = 0; i < 6; i++) { s.passar(13 * 3600e3); await s.saidas.girar(); }
    e = s.db.prepare('SELECT * FROM entregas').get(); assert.deepEqual([e.status, s.recebidos.length], ['falhou', 6]);
    assert.equal(new Set(s.recebidos.map((x) => x.h['x-skaladata-id'])).size, 1);
    s.responder(200); assert.equal((await s.saidas.reenviar(e.id)).ok, true);
    const antes = s.recebidos.length; await Promise.all([s.saidas.testar(1), s.saidas.girar(), s.saidas.reenviar(e.id), s.saidas.reenviar(e.id)]);
    assert.equal(s.recebidos.length, antes + 2); // um teste e um reenvio, sem repetir
    assert.equal((await s.saidas.testar(1)).ok, true); assert.equal(JSON.parse(s.recebidos.at(-1).b).teste, true);
  } finally { s.fechar(); }
});

test('aviso no WhatsApp: exige conexão por QR e guarda para tentar quando está desconectado', async () => {
  const s = await subir();
  try {
    assert.equal((await s.api('POST', 'avisos', { numero: '5547999990000', conexao: 1, eventos: 'venda.aprovada' })).codigo, 400);
    const q = (await s.api('POST', 'conexoes', { nome: 'Chip', tipo: 'qr' })).d.id;
    assert.equal((await s.api('POST', 'avisos', { numero: '5547999990000', conexao: q, eventos: 'venda.aprovada' })).codigo, 200);
    await s.api('POST', 'vendas', { valor: 100, moeda: 'BRL', status: 'paga' }); await s.saidas.girar();
    const e = (await s.api('GET', 'entregas')).d[0]; assert.deepEqual([e.destino, e.status, e.resposta], ['WhatsApp', 'fila', 'WhatsApp desconectado']);
    assert.equal((await s.api('GET', 'metricas')).d.total.leads, 0);
  } finally { s.fechar(); }
});
