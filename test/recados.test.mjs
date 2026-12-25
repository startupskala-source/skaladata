import test from 'node:test';
import assert from 'node:assert/strict';
import { criarApp } from '../server.mjs';
import { montarCarta } from '../correio.mjs';

async function subir() {
  let t = Date.now(), n = 0; const s = { cartas: [], conta: { usuario: 'loja@example.com', senha: 'x', de: 'loja@example.com', nome: 'Outra' }, falhar: null, pedidos: new Map() };
  const buscar = async (u, o = {}) => { let p; if (o.method === 'POST') { const b = JSON.parse(o.body); p = { id: `ORD${String(++n).padStart(8, '0')}`, external_reference: b.external_reference, total_amount: b.total_amount, status: 'action_required' }; s.pedidos.set(p.id, p); } else p = s.pedidos.get(String(u).split('/').pop()); return { ok: true, status: 200, headers: new Headers(), json: async () => ({ ...p, transactions: { payments: [{ payment_method: { qr_code: `000201CODIGO${p?.id}` } }] } }) }; };
  const app = criarApp({ banco: ':memory:', agora: () => t, chavePix: () => 'APP_USR-x', buscar, correio: () => s.conta, mandarEmail: async (c, carta) => { if (s.falhar) throw s.falhar; s.cartas.push(carta); } });
  await new Promise((ok) => app.servidor.listen(0, '127.0.0.1', ok)); const base = `http://127.0.0.1:${app.servidor.address().port}`; let ck = '';
  const api = async (m, c, b) => { const r = await fetch(`${base}/api/${c}`, { method: m, headers: { 'content-type': 'application/json', cookie: ck }, body: b ? JSON.stringify(b) : m === 'GET' ? undefined : '{}' }); if (r.headers.get('set-cookie')) ck = r.headers.get('set-cookie').split(';')[0]; const d = await r.json(); assert.ok(r.ok, JSON.stringify(d)); return d; };
  await api('POST', 'criar-dono', { nome: 'D', email: 'd@t.test', senha: 'senha-de-teste' }); app.db.exec("INSERT INTO produtos(nome,preco,moeda,entrega_email) VALUES('Solyn <1>',1990,'BRL',1)");
  const v = (await api('POST', 'simular', { telefone: '5511900000001', texto: 'oi', nome: 'Ana Souza' })).conversa;
  return Object.assign(s, { ...app, api, cobrar: () => api('POST', `conversas/${v}/cobrar`, { produto_id: 1, texto: '', email: 'ana@example.com' }), andar: async (min = 1) => { t += min * 6e4; await app.pix.girar(); await app.recados.girar(); }, pagar: () => { for (const p of s.pedidos.values()) p.status = 'processed'; }, fechar: () => { app.servidor.closeAllConnections(); app.servidor.close(); } });
}
const com = (nome, f) => test(nome, async () => { const s = await subir(); try { await f(s); } finally { s.fechar(); } });

com('manda o Pix e depois a confirmação, uma vez cada, com o nome do produto', async (s) => {
  await s.cobrar(); await s.cobrar(); await s.andar(); await s.andar(); assert.equal(s.cartas.length, 1);
  const a = s.cartas[0]; assert.equal(a.para, 'ana@example.com'); assert.equal(a.nome, 'Solyn <1>'); assert.match(a.assunto, /o seu Pix está pronto/); assert.match(a.texto, /R\$ 19,90[\s\S]*000201CODIGOORD00000001/); assert.ok(a.html.includes('000201CODIGOORD00000001')); assert.ok(!a.html.includes('<1>')); assert.deepEqual(a.imagens.map((i) => i.cid), ['faixa.jpg', 'pix.png']); for (const i of a.imagens) assert.ok(a.html.includes(`cid:${i.cid}`));
  const cru = montarCarta({ de: 'loja@example.com', ...a }); assert.match(cru, /multipart\/related/); assert.equal((cru.match(/Content-ID:/g) ?? []).length, 2); for (const b of cru.matchAll(/boundary="([^"]+)"/g)) assert.ok(cru.includes(`--${b[1]}--`)); assert.ok(cru.split('\r\n').every((l) => l.length < 300));
  s.pagar(); await s.andar(); await s.andar(); assert.equal(s.cartas.length, 2); assert.match(s.cartas[1].assunto, /pagamento confirmado/); assert.ok(!s.cartas[1].html.includes('000201')); assert.deepEqual(s.cartas[1].imagens.map((i) => i.cid), ['faixa.jpg']); assert.deepEqual((await s.api('GET', 'envios')).recados.map((x) => [x.tipo, x.status]), [['pago', 'enviado'], ['pix', 'enviado']]);
});
com('sem e-mail da loja não guarda recado velho; pagou antes de sair, só vai a confirmação', async (s) => {
  const conta = s.conta; s.conta = {}; await s.cobrar(); s.conta = conta; await s.andar(); assert.equal(s.cartas.length, 0);
  s.pagar(); await s.andar(); await s.andar(); assert.deepEqual(s.cartas.map((c) => /confirmado/.test(c.assunto)), [true]);
});
com('senha recusada espera e tenta de novo; o Pix que venceu não vai atrasado', async (s) => {
  s.falhar = Object.assign(new Error('O e-mail ou a senha de envio foram recusados'), { conta: true }); await s.cobrar(); await s.andar(); assert.match((await s.api('GET', 'envios')).recados[0].resposta, /recusados/); s.falhar = null; await s.andar(11); assert.equal(s.cartas.length, 1);
  s.db.exec('UPDATE produtos SET preco=2500'); s.falhar = new Error('fora do ar'); await s.cobrar(); await s.andar(); s.falhar = null; await s.andar(21 * 60); assert.equal(s.cartas.length, 1);
});
