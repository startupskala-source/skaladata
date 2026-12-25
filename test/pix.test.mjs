import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { criarApp } from '../server.mjs';
import { instalar } from '../base-x1.mjs';
import { acharEmail, lerChavePix } from '../pix.mjs';

const COPIA = '00020126580014br.gov.bcb.pix0136b76aa9c2-2ec4-4110-954e-ebfe34f05b61520400005303986';
async function subir({ chave = 'APP_USR-teste' } = {}) {
  let t = Date.now(); const mp = { pedidos: new Map(), criados: 0, chamadas: [], falhar: null };
  const resp = (status, j, h = {}) => ({ ok: status < 300, status, headers: new Headers(h), json: async () => j });
  const buscar = async (url, o = {}) => {
    if (!String(url).startsWith('https://api.mercadopago.com')) return resp(200, {});
    const c = new URL(url).pathname; mp.chamadas.push({ m: o.method, c, corpo: o.body && JSON.parse(o.body), h: o.headers }); const f = mp.falhar?.(o.method, c); if (f) { if (f === 'rede') throw new Error('sem rede'); return resp(...f); }
    if (c === '/v1/payment_methods') return resp(200, [{ id: 'pix', status: 'active' }]);
    if (o.method === 'POST') {
      const k = o.headers['x-idempotency-key'], b = JSON.parse(o.body); let p = [...mp.pedidos.values()].find((x) => x.k === k);
      if (!p) { p = { k, id: `ORD${String(++mp.criados).padStart(8, '0')}`, external_reference: b.external_reference, total_amount: b.total_amount, status: 'action_required', status_detail: 'waiting_transfer' }; mp.pedidos.set(p.id, p); }
      return resp(201, { ...p, transactions: { payments: [{ payment_method: { id: 'pix', qr_code: COPIA + p.id } }] } });
    }
    const p = mp.pedidos.get(c.split('/').pop()); return p ? resp(200, p) : resp(404, { message: 'not found' });
  };
  const app = criarApp({ banco: ':memory:', agora: () => t, chavePix: () => chave, buscar });
  await new Promise((ok) => app.servidor.listen(0, '127.0.0.1', ok)); const base = `http://127.0.0.1:${app.servidor.address().port}`; let ck = '';
  const cru = async (m, c, b) => { const r = await fetch(`${base}/api/${c}`, { method: m, headers: { 'content-type': 'application/json', cookie: ck }, body: b ? JSON.stringify(b) : m === 'GET' ? undefined : '{}' }); if (r.headers.get('set-cookie')) ck = r.headers.get('set-cookie').split(';')[0]; return { s: r.status, d: await r.json() }; };
  const api = async (...a) => { const r = await cru(...a); assert.ok(r.s < 300, JSON.stringify(r.d)); return r.d; };
  await api('POST', 'criar-dono', { nome: 'D', email: 'd@t.test', senha: 'senha-de-teste' });
  app.db.exec("INSERT INTO produtos(nome,preco,moeda) VALUES('Colmeia multilogin',2990,'BRL'),('Solyn',1990,'BRL')");
  const andar = async (seg = 60) => { for (let i = 0; i < 6; i++) { t += seg * 1000 / 6; await app.motor.girar(); await app.pix.girar(); await app.saidas.girar(); await new Promise((r) => setTimeout(r, 5)); } };
  const diz = async (texto, tel = '5511900000001') => { const v = (await api('POST', 'simular', { telefone: tel, texto, nome: 'Ana Souza' })).conversa; await andar(); return v; };
  const saiu = async (v) => (await api('GET', `conversas/${v}`)).mensagens.filter((m) => m.direcao === 'saida').map((m) => m.texto);
  const subirArquivo = async (nome) => (await (await fetch(`${base}/api/arquivos`, { method: 'POST', headers: { cookie: ck, 'x-skala': '1', 'x-entrega': '1', 'x-nome': nome, 'content-type': 'application/octet-stream' }, body: 'conteudo' })).json()).id;
  return { ...app, subirArquivo, mp, cru, api, andar, diz, saiu, vendas: () => api('GET', 'vendas'), pagar: (id, s = 'processed', d = 'accredited') => Object.assign(mp.pedidos.get(id), { status: s, status_detail: d }), fechar: () => { app.servidor.closeAllConnections(); app.servidor.close(); } };
}
const com = (nome, f, o) => test(nome, async () => { const s = await subir(o); try { await f(s); } finally { s.fechar(); } });

com('Pix pela conversa: código sozinho na mensagem, venda aguarda, paga e avisa o cliente uma vez', async (s) => {
  const v = await s.diz('oi'); assert.equal((await s.cru('POST', `conversas/${v}/cobrar`, { produto_id: 2, texto: 'Aqui' })).s, 400); // falta e-mail
  assert.equal((await s.cru('POST', `conversas/${v}/cobrar`, { produto_id: 2, texto: 'Aqui', email: 'errado' })).s, 400); assert.equal(s.mp.criados, 0);
  await s.api('POST', `conversas/${v}/cobrar`, { produto_id: 2, texto: 'Aqui, {link}', email: 'Ana@Teste.com' });
  const l = await s.saiu(v); assert.equal(l.at(-1), `${COPIA}ORD00000001`); assert.match(l.at(-2), /^Aqui, 📦 \*Solyn\*\n💰 \*R\$ 19,90\*[\s\S]*Copiar código Pix[\s\S]*próxima mensagem/);
  const p = s.mp.chamadas.find((c) => c.m === 'POST'); assert.equal(p.corpo.total_amount, '19.90'); assert.equal(p.corpo.payer.email, 'ana@teste.com'); assert.equal(p.corpo.transactions.payments[0].payment_method.id, 'pix'); assert.equal(p.h['x-idempotency-key'], p.corpo.external_reference);
  await s.andar(); assert.deepEqual((await s.vendas()).map((x) => [x.valor, x.status]), [[1990, 'pendente']]); assert.equal((await s.api('GET', 'pagamentos')).pixEsperando, 1);
  s.pagar('ORD00000001'); await s.andar(); await s.andar(200000);
  assert.deepEqual((await s.vendas()).map((x) => [x.valor, x.status, x.forma]), [[1990, 'paga', 'pix']]); assert.equal((await s.saiu(v)).filter((x) => /Pagamento confirmado/.test(x)).length, 1);
});

com('dois cliques ou pedir de novo não gera segundo Pix; preço novo gera', async (s) => {
  const v = await s.diz('oi'), b = { produto_id: 2, texto: '', email: 'a@b.com' };
  await Promise.all([s.api('POST', `conversas/${v}/cobrar`, b), s.api('POST', `conversas/${v}/cobrar`, b)]); await s.api('POST', `conversas/${v}/cobrar`, b);
  assert.equal(s.mp.criados, 1); assert.equal((await s.vendas()).length, 1);
  s.db.exec('UPDATE produtos SET preco=2500 WHERE id=2'); await s.api('POST', `conversas/${v}/cobrar`, b); assert.equal(s.mp.criados, 2);
});

com('valor ou código trocado não confirma; estorno e contestação desfazem a venda', async (s) => {
  const v = await s.diz('oi'); await s.api('POST', `conversas/${v}/cobrar`, { produto_id: 2, texto: '', email: 'a@b.com' });
  const p = s.mp.pedidos.get('ORD00000001'); s.pagar(p.id); p.total_amount = '1.00'; await s.andar(); assert.equal((await s.vendas())[0].status, 'pendente'); assert.match((await s.api('GET', 'pagamentos')).pixProblema, /diferente/);
  p.total_amount = '19.90'; await s.andar(4000); assert.equal((await s.vendas())[0].status, 'paga');
  s.pagar(p.id, 'charged_back', 'in_process'); await s.andar(200000); assert.equal((await s.vendas())[0].status, 'estornada');
});

com('sem internet repete com a mesma chave; erros aparecem em português; Pix vencido para', async (s) => {
  const v = await s.diz('oi'), b = { produto_id: 2, texto: '', email: 'a@b.com' }; let n = 0;
  s.mp.falhar = (m) => (m === 'POST' && ++n === 1 ? 'rede' : null); await s.api('POST', `conversas/${v}/cobrar`, b);
  const k = s.mp.chamadas.filter((c) => c.m === 'POST').map((c) => c.h['x-idempotency-key']); assert.equal(k.length, 2); assert.equal(k[0], k[1]); assert.equal(s.mp.criados, 1);
  s.mp.falhar = () => [401, {}]; await s.andar(); assert.match((await s.api('GET', 'pagamentos')).pixProblema, /recusou a chave/); assert.match((await s.cru('POST', 'pagamentos/pix')).d.erro, /recusou a chave/);
  s.mp.falhar = () => [429, {}, { 'retry-after': '120' }]; await s.andar(600); const antes = s.mp.chamadas.length; await s.pix.girar(); assert.equal(s.mp.chamadas.length, antes); // respeita a espera
  s.mp.falhar = null; s.pagar('ORD00000001', 'canceled', 'expired'); await s.andar(3000); const e = await s.api('GET', 'pagamentos'); assert.equal(e.pixEsperando, 0); assert.equal(e.pixProblema, null); assert.ok(!JSON.stringify(e).includes('APP_USR'));
  await s.api('POST', 'pagamentos/pix');
});

com('x1 inteiro: pede o e-mail, manda o Pix, confirma e entrega o arquivo na conversa', async (s) => {
  const arq = await s.subirArquivo('Solyn.apk'); s.db.prepare("INSERT INTO entregaveis(titulo,slug,conteudo,publicado,arquivo_id) VALUES('Solyn','solyn','x',1,?)").run(arq); s.db.exec('UPDATE produtos SET entregavel_id=1 WHERE id=2');
  instalar(s.db); const fl = await s.api('GET', 'fluxos'); assert.ok(fl.some((f) => f.nome === 'Entrega do Solyn' && !f.ativo));
  for (const f of fl) await s.api('PUT', `fluxos/${f.id}`, { nome: f.nome, gatilho: f.gatilho, palavras: f.palavras, uma_vez: f.uma_vez, conexao_id: f.conexao_id, passos: f.passos, ativo: true });
  const v = await s.diz('Oi, vi o anúncio do Solyn'); await s.diz('sim, é samsung'); await s.diz('treino'); await s.diz('quero sim'); assert.match((await s.saiu(v)).at(-1), /melhor e-mail/); assert.equal(s.mp.criados, 0);
  await s.diz('é ana.souza@example.com.'); assert.ok((await s.saiu(v)).includes(`${COPIA}ORD00000001`)); assert.equal((await s.api('GET', 'contatos'))[0].email, 'ana.souza@example.com');
  s.pagar('ORD00000001'); await s.andar(); await s.andar(); const l = await s.saiu(v);
  assert.equal(l.filter((x) => /Pagamento confirmado/.test(x)).length, 1); assert.match(l.at(-1), /Para instalar no Android/);
  assert.equal((await s.api('GET', `conversas/${v}`)).mensagens.filter((m) => m.arquivo_id === arq).length, 1);
  await s.andar(4000); assert.ok(!(await s.saiu(v)).some((x) => /Conseguiu pagar/.test(x))); // pagou: sem lembrete de cobrança
});

com('x1 sem e-mail na resposta chama uma pessoa', async (s) => {
  instalar(s.db); const f = (await s.api('GET', 'fluxos')).find((x) => x.nome === 'Funil do Solyn'); await s.api('PUT', `fluxos/${f.id}`, { nome: f.nome, gatilho: f.gatilho, palavras: f.palavras, uma_vez: f.uma_vez, conexao_id: f.conexao_id, passos: f.passos, ativo: true });
  const v = await s.diz('solyn'); await s.diz('sim'); await s.diz('4'); await s.diz('quero'); await s.diz('não tenho'); assert.equal((await s.api('GET', `conversas/${v}`)).status, 'humano'); assert.equal(s.mp.criados, 0);
});

test('lê a chave do .env e acha o e-mail no meio da frase', () => {
  const p = mkdtempSync(join(tmpdir(), 'pix-')); writeFileSync(join(p, '.env'), 'X=1\r\nMP_ACCESS_TOKEN="APP_USR-1-2"\r\nY=2\r\n'); assert.equal(lerChavePix(join(p, '.env')), 'APP_USR-1-2');
  writeFileSync(join(p, '.env'), 'MP_ACCESS_TOKEN=\r\nY=2\r\n'); assert.equal(lerChavePix(join(p, '.env')), ''); assert.equal(lerChavePix(join(p, 'nada')), ''); rmSync(p, { recursive: true });
  assert.equal(acharEmail('meu email é Ana@X.com, tá?'), 'ana@x.com'); assert.equal(acharEmail('não tenho'), null);
});
