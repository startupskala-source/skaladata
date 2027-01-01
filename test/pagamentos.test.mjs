import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { criarApp } from '../server.mjs';
import { lerEnv } from '../pagamentos.mjs';
const SEG = 'segredo-do-aviso';

async function subir({ chave = { id: 'ID1', segredo: 'SEG1' }, responde, certificado, comCertificado } = {}) {
  let t = Date.now(); const pedidos = [];
  const buscar = async (u, o = {}) => {
    const p = { u: String(u), m: o.method ?? 'GET', auth: o.headers?.authorization, corpo: o.body }; pedidos.push(p); const c = p.u.replace('https://api.cakto.com.br/public_api', '');
    const r = responde?.(p, c) ?? (c === '/token/' ? [200, { access_token: 'TK', expires_in: 36000 }] : c.startsWith('/offers/') ? [200, { next: null, results: [{ id: 'of12345', name: 'Oferta', price: 197, currency: 'BRL', product: 'prod-1' }, { id: 'of99999', name: 'Outra', price: 50, currency: 'BRL', product: 'prod-2' }] }] : c.startsWith('/products/') ? [200, { next: null, results: [{ id: 'prod-1', name: 'Curso' }] }] : c.startsWith('/webhook/') ? [200, { id: 77, fields: { secret: SEG } }] : [404, {}]);
    return { ok: r[0] < 400, status: r[0], json: async () => r[1] };
  };
  const app = criarApp({ banco: ':memory:', agora: () => t, buscar, chaves: () => chave, certificado, comCertificado }); await new Promise((ok) => app.servidor.listen(0, '127.0.0.1', ok));
  const base = `http://127.0.0.1:${app.servidor.address().port}`; let ck = '';
  const api = async (m, c, b) => { const r = await fetch(`${base}/api/${c}`, { method: m, headers: { 'content-type': 'application/json', cookie: ck }, body: b ? JSON.stringify(b) : m === 'GET' ? undefined : '{}' }); if (r.headers.get('set-cookie')) ck = r.headers.get('set-cookie').split(';')[0]; return { codigo: r.status, d: await r.json() }; };
  await api('POST', 'criar-dono', { nome: 'D', email: 'd@t.test', senha: 'senha-de-teste' });
  const aviso = async (event, data, { seg = SEG, hora = Math.floor(t / 1000), mexer = (x) => x } = {}) => { const cru = JSON.stringify({ secret: seg, event, data }), r = await fetch(`${base}/webhook/pagamento`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-cakto-timestamp': String(hora), 'x-cakto-signature': 'v1=' + createHmac('sha256', seg).update(`${hora}.${cru}`).digest('hex') }, body: mexer(cru) }); return r.status; };
  const pronto = async () => { const p = (await api('POST', 'produtos', { nome: 'Curso', preco: 10000, moeda: 'BRL' })).d.id; assert.equal((await api('POST', 'pagamentos/produto', { produto_id: p, oferta: 'of12345' })).codigo, 200); await api('PUT', 'rastreio/endereco', { endereco: 'https://app.x.com' }); assert.equal((await api('POST', 'pagamentos/avisos')).codigo, 200); return p; };
  const seguir = async (l, ua = 'Mozilla/5.0') => { const r = await fetch(base + new URL(l).pathname, { redirect: 'manual', headers: { 'user-agent': ua } }); return r.headers.get('location') ?? (r.status === 200 ? r.text() : r.status); };
  return { ...app, api, aviso, seguir, pronto, pedidos, passar: (ms) => { t += ms; }, diz: async (texto, telefone = '5511900000001', nome = 'Ana') => (await api('POST', 'simular', { telefone, texto, nome })).d.conversa, ultimo: async () => (await api('GET', 'pagamentos')).d.ultimo, vendas: async () => (await api('GET', 'vendas')).d, fechar: () => { app.servidor.closeAllConnections(); app.servidor.close(); } };
}
const compra = (o = {}) => ({ id: 'ped-1', status: 'paid', offer_type: 'main', amount: 197, currency: 'BRL', sck: null, checkoutUrl: 'https://pay.cakto.com.br/of12345', customer: { name: 'Ana Souza', phone: '5511900000001' }, product: { id: 'prod-1', name: 'Curso' }, offer: { id: 'of12345' }, ...o });

test('caminho inteiro: link na conversa, pagou, venda entra, robô entrega e não repete', async () => {
  const s = await subir();
  try {
    const p = await s.pronto(), v = await s.diz('quero');
    await s.api('POST', 'fluxos', { nome: 'Entrega', gatilho: 'venda', palavras: '', ativo: true, passos: [{ id: 'a', tipo: 'mensagem', texto: 'Aqui está, {nome}' }] });
    const c = await s.api('POST', `conversas/${v}/cobrar`, { produto_id: p, texto: 'Paga aqui: {link}' }); assert.equal(c.codigo, 200); assert.match(c.d.link, /^https:\/\/app\.x\.com\/p\/\d+-\d+-[0-9a-f]{12}$/);
    assert.equal((await s.api('GET', `conversas/${v}`)).d.mensagens.at(-1).texto, 'Paga aqui: ' + c.d.link); assert.deepEqual((await s.vendas()).map((x) => x.status), ['pendente']);
    const sck = new URL(await s.seguir(c.d.link)).searchParams.get('sck'); assert.match(sck, /^sk\d+x[0-9a-f]{12}$/);
    assert.equal(await s.aviso('purchase_approved', compra({ sck, customer: { name: 'Outro nome', phone: '5521988887777' } })), 200); // pagou com outro telefone: o código manda
    let l = await s.vendas(); assert.equal(l.length, 1); assert.deepEqual([l[0].status, l[0].valor, l[0].moeda], ['paga', 19700, 'BRL']); assert.match(await s.ultimo(), /ligada à conversa/);
    await s.saidas.girar(); await new Promise((r) => setTimeout(r, 60)); assert.equal((await s.api('GET', `conversas/${v}`)).d.mensagens.at(-1).texto, 'Aqui está, Ana');
    assert.equal(await s.aviso('purchase_approved', compra({ sck })), 200); assert.equal((await s.vendas()).length, 1); assert.match(await s.ultimo(), /Repetido/);
    await s.aviso('refund', compra({ status: 'refunded' })); l = await s.vendas(); assert.equal(l[0].status, 'estornada');
  } finally { s.fechar(); }
});

test('ninguém finge pagamento: assinatura, hora, corpo mexido e código trocado', async () => {
  const s = await subir();
  try {
    assert.equal(await s.aviso('purchase_approved', compra()), 403); // avisos ainda desligados
    await s.pronto(); const v = await s.diz('oi'), v2 = await s.diz('oi', '5511900000002', 'Bia');
    assert.equal(await s.aviso('purchase_approved', compra(), { seg: 'errado' }), 403);
    assert.equal(await s.aviso('purchase_approved', compra(), { hora: Math.floor(Date.now() / 1000) - 3600 }), 403);
    assert.equal(await s.aviso('purchase_approved', compra(), { mexer: (x) => x.replace('197', '997') }), 403);
    assert.equal(await s.aviso('purchase_approved', compra({ status: 'waiting_payment' })), 200); assert.equal((await s.vendas()).length, 0);
    const link = s.pagamentos.destino(1, v), falso = new URL(link).searchParams.get('sck').replace(`sk${v}x`, `sk${v2}x`);
    await s.aviso('purchase_approved', compra({ sck: falso, customer: { name: 'X', phone: null } })); const l = await s.vendas(); assert.equal(l.length, 1); assert.equal(l[0].contato_id, null);
  } finally { s.fechar(); }
});

test('acha pelo telefone com ou sem o nono dígito; Pix gerado, abandono, lista e produto de fora', async () => {
  const s = await subir();
  try {
    await s.pronto(); const v = await s.diz('oi', '551190000001', 'Sem Nove'), c = (await s.api('GET', `conversas/${v}`)).d.contato.id;
    await s.aviso('checkout_abandonment', { offer: { id: 'of12345' }, product: { id: 'prod-1' }, customerName: 'Sem Nove', customerCellphone: '(11) 99000-0001', checkoutUrl: null }); assert.deepEqual((await s.vendas()).map((x) => [x.contato_id, x.status]), [[c, 'pendente']]); const ev = () => s.db.prepare("SELECT COUNT(*) n FROM vendas_eventos WHERE status='pix'").get().n; assert.equal(ev(), 0);
    await s.aviso('pix_gerado', compra({ status: 'waiting_payment', customer: { name: 'a', phone: '5511990000001' } })); assert.equal((await s.vendas()).length, 1); assert.equal(ev(), 1); assert.equal((await s.vendas())[0].forma, 'pix');
    await s.aviso('purchase_approved', [compra({ customer: { name: 'a', phone: '5511990000001' } }), compra({ id: 'ped-2', offer_type: 'orderbump', offer: { id: 'bump' }, amount: 20 })]); const l = await s.vendas(); assert.equal(l.length, 1); assert.deepEqual([l[0].status, l[0].valor], ['paga', 19700]); assert.match(await s.ultimo(), /Produto não ligado/);
    await s.aviso('pix_gerado', compra({ id: 'ped-1', status: 'waiting_payment', customer: { name: 'a', phone: '5511990000001' } })); assert.equal((await s.vendas()).length, 1); // aviso atrasado
    await s.aviso('purchase_approved', compra({ id: 'ped-9', customer: { name: 'Nova Pessoa', phone: '5521977776666' } })); assert.ok((await s.api('GET', 'contatos')).d.some((x) => x.nome === 'Nova Pessoa'));
    await s.aviso('purchase_approved', null); await s.aviso('chargeback', compra({ id: 'ped-9', status: 'MED' })); assert.equal((await s.vendas()).find((x) => x.valor === 19700 && x.contato_id !== c).status, 'estornada');
  } finally { s.fechar(); }
});

test('robô manda o link; sem oferta ligada, passa para uma pessoa', async () => {
  const s = await subir();
  try {
    const p = await s.pronto(), solto = (await s.api('POST', 'produtos', { nome: 'Solto', preco: 100, moeda: 'BRL' })).d.id;
    const fluxo = async (prod, pal) => s.api('POST', 'fluxos', { nome: pal, gatilho: 'palavra', palavras: pal, ativo: true, passos: [{ id: 'a', tipo: 'cobrar', produto_id: prod, texto: 'Oi {nome}, pague:' }] });
    assert.equal((await fluxo(p, 'comprar')).codigo, 200); await fluxo(solto, 'solto'); assert.equal((await fluxo('', 'x')).codigo, 400);
    const v = await s.diz('comprar'), m = (await s.api('GET', `conversas/${v}`)).d.mensagens.at(-1).texto; assert.match(m, /^Oi Ana, pague:\n\nhttps:\/\/app\.x\.com\/p\//); assert.equal((await s.vendas())[0].status, 'pendente');
    const v2 = await s.diz('solto', '5511900000002'), c2 = (await s.api('GET', `conversas/${v2}`)).d; assert.equal(c2.status, 'humano'); assert.equal(c2.mensagens.length, 2); assert.match(c2.mensagens.at(-1).texto, /\*suporte\*/); // o cliente fica sabendo que uma pessoa vai responder
  } finally { s.fechar(); }
});

test('chave: lê o .env, não vaza, explica o erro e só o dono mexe', async () => {
  const f = join(mkdtempSync(join(tmpdir(), 'skala-env-')), '.env'); writeFileSync(f, '\uFEFF# nota\r\nCAKTO_CLIENT_ID = "abc" \r\nCAKTO_CLIENT_SECRET=x=y1\r\n'); assert.deepEqual(lerEnv(f), { id: 'abc', segredo: 'x=y1' }); assert.deepEqual(lerEnv(f + 'nada'), { id: '', segredo: '' });
  const vazio = await subir({ chave: { id: '', segredo: '' } }); try { assert.equal((await vazio.api('GET', 'pagamentos')).d.chave, false); const r = await vazio.api('GET', 'pagamentos/ofertas'); assert.equal(r.codigo, 400); assert.match(r.d.erro, /\.env/); assert.equal(vazio.pedidos.length, 0); } finally { vazio.fechar(); }
  const ruim = await subir({ responde: (p, c) => (c === '/token/' ? [401, {}] : null) }); try { assert.match((await ruim.api('GET', 'pagamentos/ofertas')).d.erro, /chave de pagamento foi recusada/); } finally { ruim.fechar(); }
  let caiu = false; const s = await subir({ responde: (p, c) => (c.startsWith('/offers/') && !caiu ? ((caiu = true), [401, {}]) : null) });
  try {
    const p = (await s.api('POST', 'produtos', { nome: 'Curso', preco: 1, moeda: 'BRL' })).d.id; assert.equal((await s.api('GET', 'pagamentos/ofertas')).d[0].nome, 'Curso › Oferta'); assert.equal(s.pedidos.filter((x) => x.u.endsWith('/token/')).length, 2); // acesso vencido: pede outro
    assert.match((await s.api('POST', 'pagamentos/avisos')).d.erro, /servidor/); await s.api('PUT', 'rastreio/endereco', { endereco: 'https://app.x.com' }); assert.match((await s.api('POST', 'pagamentos/avisos')).d.erro, /pelo menos um produto/);
    await s.api('POST', 'pagamentos/produto', { produto_id: p, oferta: 'of12345' }); await s.api('POST', 'pagamentos/avisos'); const w = s.pedidos.at(-1); assert.equal(w.m, 'POST'); assert.deepEqual([JSON.parse(w.corpo).url, JSON.parse(w.corpo).products], ['https://app.x.com/webhook/pagamento', ['prod-1']]);
    await s.api('POST', 'pagamentos/avisos'); assert.equal(s.pedidos.at(-1).m, 'PUT'); assert.match(s.pedidos.at(-1).u, /webhook\/77\/$/);
    const tudo = JSON.stringify([(await s.api('GET', 'pagamentos')).d, (await s.api('GET', 'config')).d, (await s.api('GET', 'produtos')).d]); assert.ok(!tudo.includes('SEG1') && !tudo.includes(SEG)); assert.equal((await s.api('GET', 'pagamentos')).d.desatualizado, false);
    await s.api('POST', 'usuarios', { nome: 'At', email: 'at@t.test', senha: '12345678' }); await s.api('POST', 'entrar', { email: 'at@t.test', senha: '12345678' }); assert.equal((await s.api('POST', 'pagamentos/avisos')).codigo, 403); assert.equal((await s.api('GET', 'pagamentos/ofertas')).codigo, 403);
  } finally { s.fechar(); }
});

test('produto só aqui: cria lá uma vez, preço acompanha, e erro não deixa preço diferente', async () => {
  let ofertaPronta = false, patch = 200; const s = await subir({ responde: (p, c) => (c === '/products/' && p.m === 'POST' ? [201, { id: 'novo-1' }] : c.startsWith('/offers/?product=novo-1') ? [200, { results: ofertaPronta ? [{ id: 'xx', default: false }, { id: 'ofNOVA', default: true, status: 'active' }] : [] }] : c === '/products/novo-1/' ? [patch, patch === 200 ? {} : { price: ['Preço fora da faixa'] }] : null) });
  try {
    const p = (await s.api('POST', 'produtos', { nome: 'Meu curso', preco: 9790, moeda: 'BRL' })).d.id, prod = async () => (await s.api('GET', 'produtos')).d.find((x) => x.id === p), posts = () => s.pedidos.filter((x) => x.m === 'POST' && x.u.endsWith('/products/'));
    assert.match((await s.api('POST', 'pagamentos/criar', { produto_id: p })).d.erro, /ainda não ficou pronto/); ofertaPronta = true;
    assert.deepEqual((await s.api('POST', 'pagamentos/criar', { produto_id: p })).d, { ok: true, aviso: null }); assert.equal(posts().length, 1); // continuou, não duplicou
    assert.deepEqual(JSON.parse(posts()[0].corpo), { name: 'Meu curso', description: 'Meu curso', type: 'unique', prices: [{ currency: 'BRL', amount: '97.90' }], paymentMethods: ['pix'] }); assert.equal((await prod()).pag_oferta, 'ofNOVA');
    assert.equal((await s.api('POST', 'pagamentos/criar', { produto_id: p })).codigo, 400); assert.equal(posts().length, 1);
    const n = s.pedidos.length; await s.api('PUT', `produtos/${p}`, { nome: 'Meu curso', preco: 9790, moeda: 'BRL' }); assert.equal(s.pedidos.length, n); // nada mudou
    await s.api('PUT', `produtos/${p}`, { nome: 'Meu curso', preco: 12000, moeda: 'BRL' }); assert.deepEqual([s.pedidos.at(-1).m, JSON.parse(s.pedidos.at(-1).corpo)], ['PATCH', { price: '120.00' }]); assert.equal((await prod()).preco, 12000);
    patch = 400; const r = await s.api('PUT', `produtos/${p}`, { preco: 13000 }); assert.equal(r.codigo, 400); assert.match(r.d.erro, /Preço fora da faixa/); assert.equal((await prod()).preco, 12000); assert.equal((await s.api('PUT', `produtos/${p}`, { moeda: 'AOA' })).codigo, 400);
    const v = await s.diz('oi'); assert.match((await s.api('POST', `conversas/${v}/cobrar`, { produto_id: p, texto: '{link}' })).d.link, /\/ofNOVA\?sck=/);
    const barato = (await s.api('POST', 'produtos', { nome: 'x', preco: 499, moeda: 'BRL' })).d.id, kz = (await s.api('POST', 'produtos', { nome: 'y', preco: 900000, moeda: 'AOA' })).d.id; for (const x of [barato, kz]) assert.equal((await s.api('POST', 'pagamentos/criar', { produto_id: x })).codigo, 400); assert.equal(posts().length, 1);
    await s.api('POST', 'usuarios', { nome: 'At', email: 'at@t.test', senha: '12345678' }); await s.api('POST', 'entrar', { email: 'at@t.test', senha: '12345678' }); assert.equal((await s.api('POST', 'pagamentos/criar', { produto_id: barato })).codigo, 403); assert.equal((await s.api('PUT', `produtos/${p}`, { preco: 100 })).codigo, 403);
  } finally { s.fechar(); }
});

test('link com o seu endereço: abre o pagamento certo, não aceita troca e a prévia só mostra o produto', async () => {
  const s = await subir();
  try {
    const p = await s.pronto(), v = await s.diz('oi'), l = s.pagamentos.link(p, v); assert.ok(!/cakto/i.test(l)); assert.match(await s.seguir(l), /of12345\?sck=/);
    assert.equal(await s.seguir(l.replace(`/p/${p}-${v}-`, `/p/${p}-${v + 1}-`)), 404); const previa = await s.seguir(l, 'WhatsApp/2.23'); assert.ok(previa.includes('Curso') && !/cakto/i.test(previa));
    await s.api('POST', 'pagamentos/produto', { produto_id: p, oferta: '' }); assert.equal(await s.seguir(l), 404);
    for (const a of ['/app.js', '/modelos.js', '/style.css', '/']) assert.ok(!/cakto/i.test(await s.seguir('https://x' + a)), a);
  } finally { s.fechar(); }
});

const SALDO = (c) => (c === '/balance/' ? [200, { available: '500.00', pending: '100.50', reserved: '20.00', anticipatable: '9.50', refundBlocked: null }] : c.startsWith('/withdrawals/55/') ? [200, { id: 55, status: 'approved', amountReceived: '146.01' }] : null);
test('saldo só para o dono; saque pede senha, certificado e saldo', async () => {
  let cert = null; const mandados = []; const s = await subir({ responde: (p, c) => SALDO(c), certificado: () => cert, comCertificado: async (x) => { mandados.push(x); return { status: 201, j: { id: 55, status: 'pending', amountReceived: '146.01' } }; } });
  try {
    const b = (await s.api('GET', 'pagamentos/saldo')).d; assert.deepEqual([b.disponivel, b.liberar, b.reserva, b.bloqueado, b.podeSacar], [50000, 11000, 2000, null, false]);
    const sacar = async (valor, senha = 'senha-de-teste') => { const r = await s.api('POST', 'pagamentos/sacar', { valor, senha }); return r.d.erro ?? 'ok'; };
    assert.match(await sacar(15000), /não está liberado/); cert = { cert: 'c', key: 'k' };
    assert.match(await sacar(15000, 'errada'), /Senha incorreta/); assert.match(await sacar(999), /mínimo/); assert.match(await sacar(50001), /maior que o saldo/); assert.match(await sacar('15000'), /mínimo/); assert.equal(mandados.length, 0);
    assert.equal(await sacar(15000), 'ok'); assert.equal(mandados.length, 1); assert.deepEqual([mandados[0].corpo, mandados[0].cabecalhos.authorization, mandados[0].cert], ['{"amount":"150.00"}', 'Bearer TK', 'c']);
    const l = (await s.api('GET', 'pagamentos/saldo')).d.saques; assert.deepEqual([l[0].status, l[0].recebido, l[0].repetir], ['enviado', 14601, false]); assert.ok(!('chave' in l[0]));
    for (let i = 0; i < 5; i++) await sacar(15000, 'errada'); assert.match(await sacar(15000), /15 minutos/); assert.equal(mandados.length, 1);
    await s.api('POST', 'usuarios', { nome: 'At', email: 'at@t.test', senha: '12345678' }); await s.api('POST', 'entrar', { email: 'at@t.test', senha: '12345678' }); assert.equal((await s.api('GET', 'pagamentos/saldo')).codigo, 403); assert.equal((await s.api('POST', 'pagamentos/sacar', { valor: 15000, senha: '12345678' })).codigo, 403); assert.ok(!/cakto/i.test(JSON.stringify((await s.api('GET', 'pagamentos')).d)));
  } finally { s.fechar(); }
});

test('internet caiu no meio do saque: repete com a mesma chave e nunca pede dois', async () => {
  let modo = 'cai'; const chaves = []; const s = await subir({ responde: (p, c) => SALDO(c), certificado: () => ({ cert: 'c', key: 'k' }), comCertificado: async (x) => { chaves.push(x.cabecalhos['x-idempotency-key']); if (modo === 'cai') throw new Error('socket'); return modo === '503' ? { status: 503, j: {} } : modo === '429' ? { status: 429, j: {} } : modo === '403' ? { status: 403, j: { detail: 'IP fora da lista da Cakto' } } : { status: 201, j: { id: 55, status: 'pending' } }; } });
  try {
    const sacar = async () => (await s.api('POST', 'pagamentos/sacar', { valor: 15000, senha: 'senha-de-teste' })).d.erro ?? 'ok', lista = async () => (await s.api('GET', 'pagamentos/saldo')).d.saques, conferir = async (id) => (await s.api('POST', 'pagamentos/conferirsaque', { id })).d.erro ?? 'ok';
    assert.match(await sacar(), /Não chegou resposta/); modo = 'ok'; assert.match(await sacar(), /sem resposta/); assert.equal(chaves.length, 1);
    const [x] = await lista(); assert.deepEqual([x.status, x.repetir], ['incerto', true]); for (modo of ['503', '429']) assert.match(await conferir(x.id), /não confirmou/); assert.equal((await lista())[0].status, 'incerto');
    modo = 'ok'; assert.equal(await conferir(x.id), 'ok'); assert.equal(new Set(chaves).size, 1); await conferir(x.id); assert.equal(chaves.length, 4); assert.equal((await lista()).length, 1);
    modo = '403'; assert.match(await sacar(), /Espere 2 minutos/); s.passar(121e3); const e = await sacar(); assert.match(e, /IP fora da lista/); assert.ok(!/cakto/i.test(e)); assert.equal((await lista())[0].status, 'recusado');
    modo = 'cai'; await sacar(); s.passar(24 * 36e5); const [y] = await lista(); assert.equal(y.repetir, false); const n = chaves.length; assert.match(await conferir(y.id), /um dia/); assert.equal(chaves.length, n);
    modo = 'ok'; const dois = await Promise.all([sacar(), sacar()]); assert.equal(dois.filter((r) => r === 'ok').length, 1);
  } finally { s.fechar(); }
});
