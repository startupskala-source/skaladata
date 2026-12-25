import test from 'node:test';
import assert from 'node:assert/strict';
import { criarApp } from '../server.mjs';

test('câmbio: busca sozinho, desconta a perda, venda antiga não muda e falha não apaga', async () => {
  let t = Date.now(), dolar = '5.00', cai = false, n = 0;
  const buscar = async (u) => { n++; if (cai) throw new Error('fora do ar'); return { ok: true, json: async () => (u.includes('awesome') ? { USDBRL: { bid: dolar } } : { rates: { AOA: 1000, BRL: 5.1 } }) }; };
  const app = criarApp({ banco: ':memory:', agora: () => t, buscar }); await new Promise((ok) => app.servidor.listen(0, '127.0.0.1', ok));
  const base = `http://127.0.0.1:${app.servidor.address().port}`; let ck = '';
  const api = async (m, c, b) => { const r = await fetch(`${base}/api/${c}`, { method: m, headers: { 'content-type': 'application/json', cookie: ck }, body: b ? JSON.stringify(b) : m === 'GET' ? undefined : '{}' }); if (r.headers.get('set-cookie')) ck = r.headers.get('set-cookie').split(';')[0]; return { codigo: r.status, d: await r.json() }; };
  try {
    await api('POST', 'criar-dono', { nome: 'D', email: 'd@t.test', senha: 'senha-de-teste' });
    await app.cambio.atualizar(); assert.deepEqual([app.cambio.estado().USD, app.cambio.estado().AOA], [5, 0.005]);
    const venda = () => api('POST', 'vendas', { valor: 1000000, moeda: 'AOA', status: 'paga' }), receita = async () => (await api('GET', 'metricas?dias=7')).d.total.receita;
    await venda(); assert.equal(await receita(), 5000);
    dolar = '6.00'; await app.cambio.atualizar(); assert.equal(await receita(), 5000); await venda(); assert.equal(await receita(), 11000);
    assert.equal((await api('PUT', 'config', { cambio_auto: true, cambio_desconto: '10' })).codigo, 200); assert.equal(app.cambio.estado().USD, 5.4);
    dolar = '0'; await app.cambio.atualizar(); assert.equal(app.cambio.estado().USD, 4.59); // número absurdo: usa a cotação do dia
    cai = true; await app.cambio.atualizar(); assert.equal(app.cambio.estado().USD, 4.59);
    cai = false; dolar = '7'; await api('PUT', 'config', { cambio_auto: false, cambio_USD: '5.5', cambio_AOA: '0.006' }); assert.equal(app.cambio.estado().USD, 5.5);
    const antes = n; t += 3600e3; app.cambio.conferir(true); assert.equal(n, antes); // desligado não busca
    await api('PUT', 'config', { cambio_auto: true, cambio_desconto: '0' }); const m = n; app.cambio.conferir(true); assert.equal(n, m);
    t += 61e3; app.cambio.conferir(false); assert.equal(n, m); app.cambio.conferir(true); assert.ok(n > m);
    const p = (await api('POST', 'vendas', { valor: 100, moeda: 'USD', status: 'pendente' })).d.id; await api('PUT', `vendas/${p}`, { status: 'paga' });
    assert.ok(app.db.prepare('SELECT cambio FROM vendas WHERE id=?').get(p).cambio > 5);
  } finally { app.servidor.closeAllConnections(); app.servidor.close(); }
});
