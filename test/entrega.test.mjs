import test from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import { createHmac } from 'node:crypto';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { criarApp } from '../server.mjs';
import { emailCerto, lerCorreio, mandarEmail, montarCarta } from '../correio.mjs';
const SEG = 'segredo-do-aviso', S1 = 'a'.repeat(20), P1 = 'b'.repeat(20);

async function subir({ conta = { usuario: 'loja@x.com', senha: 's', de: 'loja@x.com', nome: 'Loja' }, mandar } = {}) {
  let t = Date.now(); const cartas = [];
  const buscar = async (u) => { const c = String(u).replace('https://api.cakto.com.br/public_api', ''); const r = c === '/token/' ? { access_token: 'TK' } : c.startsWith('/offers/') ? { results: [{ id: 'of12345', name: 'O', price: 29.9, currency: 'BRL', product: 'prod-1' }] } : c.startsWith('/products/') ? { results: [{ id: 'prod-1', name: 'Colmeia' }] } : c.startsWith('/webhook/') ? { id: 7, fields: { secret: SEG } } : {}; return { ok: true, status: 200, json: async () => r }; };
  const app = criarApp({ banco: ':memory:', agora: () => t, buscar, chaves: () => ({ id: 'I', segredo: 'S' }), correio: () => conta, mandarEmail: async (c, k) => { if (mandar) await mandar(k); cartas.push(k); } }); await new Promise((ok) => app.servidor.listen(0, '127.0.0.1', ok));
  const base = `http://127.0.0.1:${app.servidor.address().port}`; let ck = '';
  const api = async (m, c, b) => { const r = await fetch(`${base}/api/${c}`, { method: m, headers: { 'content-type': 'application/json', cookie: ck }, body: b ? JSON.stringify(b) : m === 'GET' ? undefined : '{}' }); if (r.headers.get('set-cookie')) ck = r.headers.get('set-cookie').split(';')[0]; return { codigo: r.status, d: await r.json() }; };
  await api('POST', 'criar-dono', { nome: 'D', email: 'd@t.test', senha: 'senha-de-teste' });
  const enviarArquivo = async (nome, dados, h = {}) => { const r = await fetch(`${base}/api/arquivos`, { method: 'POST', headers: { 'content-type': 'application/octet-stream', 'x-skala': '1', 'x-entrega': '1', 'x-nome': encodeURIComponent(nome), cookie: ck, ...h }, body: dados }); return { codigo: r.status, d: await r.json() }; };
  const aviso = async (event, data) => { const h = Math.floor(t / 1000), cru = JSON.stringify({ event, data }); return (await fetch(`${base}/webhook/pagamento`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-cakto-timestamp': String(h), 'x-cakto-signature': 'v1=' + createHmac('sha256', SEG).update(`${h}.`).update(cru).digest('hex') }, body: cru })).status; };
  const preparar = async () => { // produto com entregável, arquivo e cobrança
    const arq = (await enviarArquivo('Colmeia setup.exe', Buffer.from('MZ-instalador'))).d.id, en = (await api('POST', 'entregaveis', { titulo: 'Colmeia', slug: 'colmeia', conteudo: '## Como instalar\n\nAbra <b>o arquivo</b>', publicado: false, arquivo_id: arq })).d.id;
    const p = (await api('POST', 'produtos', { nome: 'Colmeia', preco: 2990, moeda: 'BRL', entregavel_id: en, entrega_email: true })).d.id; await api('POST', 'pagamentos/produto', { produto_id: p, oferta: 'of12345' });
    await api('PUT', 'rastreio/endereco', { endereco: 'https://app.x.com' }); assert.equal((await api('POST', 'pagamentos/avisos')).codigo, 200); return { p, en, arq };
  };
  const v = async (cod, corpo, h = {}) => (await fetch(`${base}/v/${cod}`, { method: 'POST', headers: { 'content-type': 'text/plain', 'user-agent': 'Mozilla/5.0 (iPhone) Mobile', ...h }, body: JSON.stringify(corpo) })).status;
  return { ...app, base, api, aviso, preparar, cartas, enviarArquivo, v, passar: (ms) => { t += ms; }, envios: async () => (await api('GET', 'envios')).d, fechar: () => { app.servidor.closeAllConnections(); app.servidor.close(); } };
}
const compra = (o = {}) => ({ id: 'ped-1', status: 'paid', offer_type: 'main', amount: 29.9, currency: 'BRL', paymentMethod: 'pix', customer: { name: 'Ana Souza', email: 'Ana@Cliente.com', phone: '5511900000001' }, product: { id: 'prod-1', name: 'Colmeia' }, offer: { id: 'of12345' }, ...o });

test('pagou: recebe um e-mail só, abre o link, baixa o arquivo; reembolso fecha o acesso', async () => {
  const s = await subir();
  try {
    await s.preparar(); assert.equal(await s.aviso('purchase_approved', compra()), 200); assert.equal(await s.aviso('purchase_approved', compra()), 200);
    await s.entregador.girar(); await s.entregador.girar(); assert.equal(s.cartas.length, 1); const c = s.cartas[0]; assert.equal(c.para, 'ana@cliente.com'); assert.match(c.assunto, /Colmeia/); assert.match(c.texto, /Olá, Ana!/);
    const link = c.texto.match(/https:\/\/app\.x\.com(\/r\/[\w-]{32})/)[1], pag = await fetch(s.base + link), h = await pag.text(); assert.equal(pag.status, 200); assert.match(h, /Baixar agora/); assert.match(h, /<h2>Como instalar/); assert.ok(!h.includes('<b>o arquivo'));
    const a = await fetch(`${s.base}${link}/baixar`); assert.equal(a.status, 200); assert.match(a.headers.get('content-disposition'), /^attachment; filename\*=UTF-8''Colmeia%20setup\.exe/); assert.equal(await a.text(), 'MZ-instalador');
    assert.equal((await fetch(`${s.base}${link}/baixar`, { headers: { range: 'bytes=3-' } })).status, 206); // retomar não conta como outro download
    let e = (await s.envios()).ultimos[0]; assert.deepEqual([e.status, e.downloads, !!e.aberto_em], ['enviado', 1, true]);
    assert.equal((await fetch(`${s.base}/e/colmeia`)).status, 404); // a página do produto pago não fica aberta para todos
    assert.equal((await fetch(`${s.base}/r/${'x'.repeat(32)}`)).status, 404); assert.equal((await fetch(`${s.base}/r/../api/envios`)).status, 401);
    await s.aviso('refund', compra({ status: 'refunded' })); assert.equal((await fetch(s.base + link)).status, 404); assert.equal((await fetch(`${s.base}${link}/baixar`)).status, 404); e = (await s.envios()).ultimos[0]; assert.equal(e.status, 'cancelado'); assert.equal((await s.api('POST', `envios/${e.id}`, { para: 'a@b.com' })).codigo, 400);
  } finally { s.fechar(); }
});

test('falhas: sem conta espera na fila, erro passageiro tenta de novo, e-mail errado para e dá para corrigir', async () => {
  const conta = { usuario: '', senha: '', de: '', nome: '' }; let erro = null; const s = await subir({ conta, mandar: async () => { if (erro) throw erro; } });
  try {
    await s.preparar(); await s.aviso('purchase_approved', compra()); await s.entregador.girar(); let e = await s.envios(); assert.equal(e.ultimos[0].status, 'fila'); assert.match(e.falta, /e-mail de envio/); assert.equal(s.cartas.length, 0);
    Object.assign(conta, { usuario: 'loja@x.com', senha: 'segredo-email', de: 'loja@x.com' }); erro = new Error('caiu'); await s.entregador.girar(); await s.entregador.girar(); e = await s.envios(); assert.deepEqual([e.ultimos[0].status, e.ultimos[0].resposta], ['fila', 'caiu']); assert.ok(!JSON.stringify(e).includes('segredo-email')); assert.ok(!('token' in e.ultimos[0]));
    erro = null; s.passar(61e3); await s.entregador.girar(); assert.equal((await s.envios()).ultimos[0].status, 'enviado'); assert.equal(s.cartas.length, 1);
    await s.aviso('purchase_approved', compra({ id: 'ped-2', customer: { name: 'Bia', email: 'sem-arroba', phone: '5511900000002' } })); e = (await s.envios()).ultimos[0]; assert.equal(e.status, 'falhou'); assert.match(e.resposta, /sem um e-mail válido/);
    assert.equal((await s.api('POST', `envios/${e.id}`, { para: 'bia@cliente.com' })).codigo, 200); assert.equal(s.cartas.at(-1).para, 'bia@cliente.com');
    erro = Object.assign(new Error('caixa não existe'), { fixo: true }); await s.aviso('purchase_approved', compra({ id: 'ped-3' })); await s.entregador.girar(); assert.equal((await s.envios()).ultimos[0].status, 'falhou');
  } finally { s.fechar(); }
});

test('produto sem a opção marcada não manda e-mail; arquivo de entrega só pelo dono e sem tipo estranho', async () => {
  const s = await subir();
  try {
    const { p } = await s.preparar(); await s.api('PUT', `produtos/${p}`, { entrega_email: false }); await s.aviso('purchase_approved', compra()); assert.equal((await s.envios()).ultimos.length, 0);
    assert.equal((await s.enviarArquivo('pagina.html', Buffer.from('x'))).codigo, 400); assert.equal((await s.enviarArquivo('a.exe', Buffer.from('x'), { cookie: '' })).codigo, 401);
    await s.api('POST', 'usuarios', { nome: 'At', email: 'a@t.test', senha: 'senha-de-teste', papel: 'atendente' }); await s.api('POST', 'entrar', { email: 'a@t.test', senha: 'senha-de-teste' });
    assert.equal((await s.enviarArquivo('a.exe', Buffer.from('x'))).codigo, 403); assert.equal((await s.api('POST', 'envios/testar', { para: 'a@b.com' })).codigo, 403); assert.equal((await s.api('POST', 'vsl_videos', { nome: 'x', duracao: 40 })).codigo, 403);
  } finally { s.fechar(); }
});

test('VSL: junta os segundos da visita, calcula a retenção e liga a compra à visita', async () => {
  const s = await subir();
  try {
    await s.preparar(); const id = (await s.api('POST', 'vsl_videos', { nome: 'VSL', duracao: 10, site: 'https://site.com/pagina', codigo: 'escolhido' })).d.id, vd = (await s.api('GET', 'vsl_videos')).d[0], cod = vd.codigo; assert.match(cod, /^[\w-]{12}$/); assert.equal(vd.site, 'https://site.com');
    const o = { origin: 'https://site.com' }, base = { s: S1, p: P1, som: null, c: null, u: { campanha: 'Camp', anuncio: 'Vídeo 1' } };
    assert.equal(await s.v(cod, { ...base, v: '1110000000', o: '0000000000' }, o), 204); assert.equal(await s.v(cod, { ...base, v: '1111100000', o: '1111100000', som: 3 }, o), 204); assert.equal(await s.v(cod, { ...base, v: '1100000000', o: '0', c: 4 }, o), 204); // aviso atrasado não apaga
    assert.equal(await s.v(cod, { ...base, s: 'c'.repeat(20), p: 'd'.repeat(20), v: '1111111111', o: '1111111111', som: 0 }, o), 204);
    let r = (await s.api('GET', `vsl/${id}`)).d; assert.deepEqual([r.visitas, r.pessoas, r.som, r.fim, r.cliques, r.compras], [2, 2, 2, 1, 1, 0]); assert.deepEqual(r.curva.map((x) => x.p), [100, 100, 100, 100, 100, 50, 50, 50, 50, 50]); assert.equal(r.medio, 7.5);
    const ana = r.ultimas.find((x) => x.codigo === 'bbbb'); assert.deepEqual([ana.ate, ana.som, ana.clique, ana.quem, ana.origem, ana.aparelho], [5, 3, 4, null, 'Vídeo 1', 'Celular']);
    await s.aviso('purchase_approved', compra({ sck: `vs${S1}` })); r = (await s.api('GET', `vsl/${id}?som=1`)).d; assert.equal(r.compras, 1); assert.equal(r.ultimas.find((x) => x.codigo === 'bbbb').quem, 'Ana Souza'); assert.equal(r.origens[0].compras, 1);
    assert.ok(!JSON.stringify(s.db.prepare('SELECT * FROM vsl_vistas').all()).includes('127.0.0.1')); // sem IP
  } finally { s.fechar(); }
});

test('VSL recusa o que não presta: outro site, robô, tamanho errado, vídeo de fora e enxurrada', async () => {
  const s = await subir();
  try {
    const id = (await s.api('POST', 'vsl_videos', { nome: 'VSL', duracao: 10, site: 'https://site.com' })).d.id, cod = (await s.api('GET', 'vsl_videos')).d[0].codigo, b = { s: S1, p: P1, v: '1', o: '0', som: null, c: null };
    assert.equal(await s.v(cod, b, { origin: 'https://outro.com' }), 403); assert.equal(await s.v('naoexiste123', b), 404); assert.equal(await s.v(cod, { ...b, v: '1'.repeat(11) }), 400); assert.equal(await s.v(cod, { ...b, v: '12' }), 400); assert.equal(await s.v(cod, { ...b, s: '<script>' }), 400);
    assert.equal(await s.v(cod, b, { 'user-agent': 'facebookexternalhit/1.1' }), 204); assert.equal((await s.api('GET', `vsl/${id}`)).d.visitas, 0); assert.equal((await fetch(`${s.base}/v/${cod}`)).status, 405);
    let barrou = 0; for (let i = 0; i < 320; i++) if (await s.v(cod, { ...b, s: i.toString(16).padStart(20, '0') }) === 429) barrou++; assert.equal(barrou, 20);
    assert.equal((await s.api('PUT', `vsl_videos/${id}`, { nome: 'Novo', duracao: 20 })).codigo, 400); assert.equal((await s.api('PUT', `vsl_videos/${id}`, { nome: 'Novo', duracao: 10 })).codigo, 200);
  } finally { s.fechar(); }
});

test('SMTP: conversa inteira, senha só depois de proteger, acento, ponto no começo e nome sem injetar cabeçalho', async () => {
  const visto = []; let protegido = false, tls = true, senhaCerta = true;
  const srv = net.createServer((c) => { let dados = false, corpo = ''; c.write('220 oi\r\n'); c.on('error', () => {}); c.on('data', (b) => { for (const l of b.toString().split('\r\n').slice(0, -1)) {
    if (dados) { if (l === '.') { dados = false; visto.push(['CARTA', corpo]); c.write('250 ok\r\n'); } else corpo += l + '\r\n'; continue; }
    visto.push([l, protegido]); const k = l.split(' ')[0]; if (k === 'DATA') dados = true; c.write({ EHLO: `250-eu\r\n${tls ? '250-STARTTLS\r\n' : ''}250 AUTH PLAIN\r\n`, STARTTLS: '220 vai\r\n', AUTH: senhaCerta ? '235 ok\r\n' : '535 nao\r\n', DATA: '354 manda\r\n', RCPT: l.includes('nao@') ? '550 nao existe\r\n' : '250 ok\r\n' }[k] ?? '250 ok\r\n'); } }); });
  await new Promise((ok) => srv.listen(0, '127.0.0.1', ok));
  const conta = { servidor: '127.0.0.1', porta: srv.address().port, usuario: 'loja@x.com', senha: 'çenha', de: 'loja@x.com', nome: 'Colméia' }, o = { subirTls: (x) => { protegido = true; return x; } }, carta = { para: 'ana@c.com', paraNome: 'Ana"\r\nBcc: ladrao@x.com', assunto: 'Seu acesso chegou, ação', texto: '.oi\nção', html: '<p>oi</p>' };
  try {
    assert.equal(await mandarEmail(conta, carta, o), true); const auth = visto.find((x) => x[0].startsWith('AUTH')); assert.equal(auth[1], true); assert.equal(Buffer.from(auth[0].split(' ')[2], 'base64').toString(), '\0loja@x.com\0çenha');
    const c = visto.find((x) => x[0] === 'CARTA')[1]; assert.ok(!/^Bcc:/m.test(c)); assert.match(c, /^Subject: =\?UTF-8\?B\?/m); assert.ok(c.includes(Buffer.from('.oi\nção').toString('base64'))); assert.ok(c.split('\r\n').every((l) => l.length <= 200));
    await assert.rejects(mandarEmail(conta, { ...carta, para: 'nao@c.com' }, o), (e) => e.fixo && /recusado/.test(e.message)); senhaCerta = false; await assert.rejects(mandarEmail(conta, carta, o), (e) => e.conta && !e.message.includes('çenha'));
    protegido = false; tls = false; visto.length = 0; await assert.rejects(mandarEmail(conta, carta, o), /segura/); assert.ok(!visto.some((x) => x[0].startsWith('AUTH')));
    await assert.rejects(mandarEmail(conta, { ...carta, para: 'a@b.com>\r\nRCPT TO:<x@y.com' }, o), /errado/); await assert.rejects(mandarEmail({ ...conta, porta: 1 }, carta, o), /Não consegui falar/);
  } finally { srv.close(); }
  assert.ok(emailCerto('a.b+c@d-e.com.br')); for (const x of ['a@b', 'a b@c.com', 'a@b.com,c@d.com', '', null, '<a@b.com>']) assert.ok(!emailCerto(x)); assert.match(montarCarta({ de: 'a@b.com', nome: '', ...carta }), /^From: <a@b\.com>/);
  const d = mkdtempSync(join(tmpdir(), 'cor-')); writeFileSync(join(d, '.env'), 'CAKTO_CLIENT_ID=x\r\nEMAIL_USUARIO = eu@gmail.com\r\nEMAIL_SENHA="abcd efgh ijkl mnop"\r\n'); assert.deepEqual(lerCorreio(join(d, '.env')), { servidor: 'smtp.gmail.com', porta: 465, usuario: 'eu@gmail.com', senha: 'abcdefghijklmnop', de: 'eu@gmail.com', nome: '' });
});

test('APK de entrega baixa com o tipo que o Android reconhece como app', async () => {
  const s = await subir();
  try {
    const { en } = await s.preparar(), arq = (await s.enviarArquivo('Solyn.apk', Buffer.from('PK-app'))).d.id; assert.equal((await s.api('PUT', `entregaveis/${en}`, { titulo: 'Solyn', slug: 'solyn', conteudo: 'x', publicado: false, arquivo_id: arq })).codigo, 200);
    await s.aviso('purchase_approved', compra()); await s.entregador.girar(); const link = s.cartas[0].texto.match(/https:\/\/app\.x\.com(\/r\/[\w-]{32})/)[1], a = await fetch(`${s.base}${link}/baixar`);
    assert.equal(a.headers.get('content-type'), 'application/vnd.android.package-archive'); assert.match(a.headers.get('content-disposition'), /^attachment; filename\*=UTF-8''Solyn\.apk/); assert.equal(await a.text(), 'PK-app');
  } finally { s.fechar(); }
});

test('produto em cartão: descrição, imagem só de verdade, vendas pagas e link de pagamento', async () => {
  const s = await subir();
  try {
    const { p, arq } = await s.preparar(), png = await s.enviarArquivo('capa.png', Buffer.from('png'), { 'content-type': 'image/png', 'x-entrega': '0' }); assert.equal(png.codigo, 200);
    assert.equal((await s.api('PUT', `produtos/${p}`, { imagem_id: arq })).codigo, 400); assert.equal((await s.api('PUT', `produtos/${p}`, { descricao: '  Um   navegador ', imagem_id: png.d.id })).codigo, 200);
    await s.aviso('purchase_approved', compra()); let l = (await s.api('GET', 'produtos')).d[0]; assert.deepEqual([l.descricao, l.imagem_id, l.vendidos], ['Um navegador', png.d.id, 1]); assert.match(l.link_pagamento, /\/of12345$/);
    await s.aviso('refund', compra({ status: 'refunded' })); l = (await s.api('GET', 'produtos')).d[0]; assert.equal(l.vendidos, 0);
  } finally { s.fechar(); }
});

test('origem das visitas: junta visita, clique e venda paga; estorno sai da conta', async () => {
  const s = await subir();
  try {
    const { p } = await s.preparar(); assert.equal((await s.api('POST', 'vsl_videos', { nome: 'V', duracao: 10, site: '' })).codigo, 200); const cod = (await s.api('GET', 'vsl_videos')).d[0].codigo, u = { campanha: 'Natal', anuncio: 'Vídeo 1', origem: 'facebook' };
    assert.equal(await s.v(cod, { s: S1, p: P1, v: '1100000000', o: '0', som: null, c: 1, u }), 204); assert.equal(await s.v(cod, { s: 'c'.repeat(20), p: P1, v: '1', o: '0', som: null, c: null, u: {} }), 204);
    await s.aviso('purchase_approved', compra({ sck: 'vs' + S1 })); let l = (await s.api('GET', 'utm?dias=7')).d, n = l.find((x) => x.campanha === 'Natal'); assert.deepEqual([l.length, n.visitas, n.cliques, n.vendas, n.receita], [2, 1, 1, 1, 2990]); assert.equal((await s.api('GET', 'faturamento')).d.total, 2990);
    await s.aviso('refund', compra({ status: 'refunded' })); n = (await s.api('GET', 'utm?dias=7')).d.find((x) => x.campanha === 'Natal'); assert.deepEqual([n.vendas, n.receita], [0, 0]); assert.equal((await s.api('GET', 'faturamento')).d.total, 0); assert.ok(p);
  } finally { s.fechar(); }
});
