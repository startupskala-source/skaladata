import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { criarApp } from '../server.mjs';
import { lerCodigo } from '../rastreio.mjs';
const sha = (t) => createHash('sha256').update(t).digest('hex'), UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) Instagram 300', FB = 'IwAR2F4-dbP0l7Mn1Iaw_QQGCINEz7PYXQ';

async function subir(resposta = () => [200, { events_received: 1 }]) {
  let t = Date.now(); const pedidos = [];
  const buscar = async (u, o) => { pedidos.push({ u, corpo: JSON.parse(o.body), auth: o.headers.authorization }); const r = resposta(pedidos.length); if (r instanceof Error) throw r; return { ok: r[0] < 400, status: r[0], json: async () => r[1] }; };
  const app = criarApp({ banco: ':memory:', agora: () => t, buscar }); await new Promise((ok) => app.servidor.listen(0, '127.0.0.1', ok));
  const base = `http://127.0.0.1:${app.servidor.address().port}`; let ck = '';
  const api = async (m, c, b) => { const r = await fetch(`${base}/api/${c}`, { method: m, headers: { 'content-type': 'application/json', cookie: ck }, body: b ? JSON.stringify(b) : m === 'GET' ? undefined : '{}' }); if (r.headers.get('set-cookie')) ck = r.headers.get('set-cookie').split(';')[0]; return { codigo: r.status, d: await r.json() }; };
  await api('POST', 'criar-dono', { nome: 'D', email: 'd@t.test', senha: 'senha-de-teste' });
  const entrar = () => api('POST', 'entrar', { email: 'd@t.test', senha: 'senha-de-teste' }); // o login vence em 7 dias
  const abrir = async (c, ua = UA) => { const r = await fetch(base + c, { headers: { 'user-agent': ua }, redirect: 'manual' }); return { status: r.status, ir: r.headers.get('location'), html: await r.text() }; };
  const girar = async (ms = 0) => { t += ms; await app.saidas.girar(); await app.rastreio.girar(); };
  return { ...app, api, entrar, abrir, girar, pedidos, passar: (ms) => { t += ms; }, diz: async (texto, telefone = '5511900000001', nome = 'Ana') => (await api('POST', 'simular', { telefone, texto, nome })).d.conversa, fechar: () => { app.servidor.closeAllConnections(); app.servidor.close(); } };
}
const novoLink = async (s, o = {}) => (await s.api('POST', 'links', { nome: 'Curso Reels', numero: '+55 11 90000-9999', texto: 'Oi! Vi o anúncio <b>', ...o })).d.id;
const codigoDe = (h) => lerCodigo(decodeURIComponent(h.match(/wa\.me\/\d+\?text=([^"&]+)/)[1]));

test('clique, conversa, venda: a Meta recebe a compra com o clique, uma vez só', async () => {
  const s = await subir();
  try {
    await novoLink(s); const l = (await s.api('GET', 'links')).d[0]; assert.match(l.slug, /^curso-reels-[0-9a-f]{4}$/); assert.equal(l.numero, '5511900009999');
    assert.equal((await s.api('POST', 'rastreio', { pixel: '123456789', token: 'segredo', ligado: true, quais: 'anuncio' })).codigo, 200);
    assert.ok(!JSON.stringify((await s.api('GET', 'rastreio')).d).includes('segredo'));
    const p = await s.abrir(`/l/${l.slug}?fbclid=${FB}&utm_source=facebook&utm_campaign=Vendas&utm_content=Video%201&ad_id=12020001`);
    assert.equal(p.status, 200); assert.ok(!p.html.includes('<b>')); const cod = codigoDe(p.html); assert.match(cod, /^[A-HJKMNP-Z2-9]{6}$/);
    const v = await s.diz(`Oi! Vi o anúncio\n\nAtendimento #${cod}`), c = (await s.api('GET', `conversas/${v}`)).d.contato;
    assert.equal((await s.api('GET', 'campanhas')).d[0].nome, 'Vendas › Video 1'); assert.equal((await s.api('GET', 'campanhas')).d[0].anuncio_id, '12020001');
    const x = (await s.api('POST', 'vendas', { contato_id: c.id, valor: 19700, moeda: 'BRL', status: 'pendente' })).d.id; await s.girar(); assert.equal(s.pedidos.length, 0);
    await s.api('PUT', `vendas/${x}`, { status: 'paga' }); await s.girar(); await s.girar(6e4);
    await s.api('PUT', `vendas/${x}`, { status: 'pendente' }); await s.api('PUT', `vendas/${x}`, { status: 'paga' }); await s.girar(); await s.girar();
    assert.equal(s.pedidos.length, 1); const [q] = s.pedidos, e = q.corpo.data[0];
    assert.match(q.u, /\/v26\.0\/123456789\/events$/); assert.equal(q.auth, 'Bearer segredo'); assert.ok(!('test_event_code' in q.corpo));
    assert.deepEqual([e.event_name, e.action_source, e.event_id], ['Purchase', 'chat', `venda-${x}`]); assert.deepEqual(e.custom_data, { currency: 'BRL', value: 197, order_id: String(x) });
    assert.deepEqual(e.user_data.ph, [sha('5511900000001')]); assert.deepEqual(e.user_data.country, [sha('br')]); assert.match(e.user_data.fbc, new RegExp(`^fb\\.1\\.\\d{13}\\.${FB}$`)); assert.equal(e.user_data.client_user_agent, UA);
    assert.ok(!JSON.stringify(q.corpo).includes('5511900000001')); assert.ok(String(e.event_time).length === 10);
    const f = (await s.api('GET', 'links')).d[0]; assert.deepEqual([f.cliques, f.conversas, f.vendas], [1, 1, 1]);
  } finally { s.fechar(); }
});

test('só avisa quem veio de anúncio; "todas" avisa os demais; desligado não avisa', async () => {
  const s = await subir();
  try {
    const venda = async (tel) => { const v = await s.diz('oi', tel), c = (await s.api('GET', `conversas/${v}`)).d.contato.id; await s.api('POST', 'vendas', { contato_id: c, valor: 100, moeda: 'BRL', status: 'paga' }); await s.girar(); };
    await venda('5511900000001'); await s.api('POST', 'rastreio', { pixel: '123456789', token: 'k', ligado: true, quais: 'anuncio' }); await venda('5511900000002'); assert.equal(s.pedidos.length, 0);
    await s.api('POST', 'rastreio', { pixel: '123456789', token: '', ligado: true, quais: 'todas' }); await venda('244900000003'); assert.equal(s.pedidos.length, 1); assert.equal(s.pedidos[0].auth, 'Bearer k'); assert.deepEqual(s.pedidos[0].corpo.data[0].user_data.country, [sha('ao')]); assert.ok(!('fbc' in s.pedidos[0].corpo.data[0].user_data));
    await s.api('POST', 'rastreio', { pixel: '123456789', token: '', ligado: false, quais: 'todas' }); await venda('5511900000004'); assert.equal(s.pedidos.length, 1);
  } finally { s.fechar(); }
});

test('código: vale para uma pessoa, robô não conta, quem não quer ser medido some', async () => {
  const s = await subir();
  try {
    const camp = (await s.api('POST', 'campanhas', { nome: 'Fixa' })).d.id; await novoLink(s, { slug: 'curso', campanha_id: camp });
    assert.equal((await s.abrir('/l/nao-existe')).status, 404);
    const robo = await s.abrir('/l/curso?fbclid=' + FB, 'facebookexternalhit/1.1'); assert.equal(robo.status, 200); assert.ok(!robo.html.includes('Atendimento')); assert.equal((await s.api('GET', 'links')).d[0].cliques, 0);
    const a = codigoDe((await s.abrir('/l/curso?utm_campaign={{campaign.name}}')).html); const v1 = await s.diz('oi #' + a.toLowerCase(), '5511900000001'); const v2 = await s.diz('oi #' + a, '5511900000002');
    assert.equal((await s.api('GET', `conversas/${v1}`)).d.contato.campanha_id, camp); assert.equal((await s.api('GET', `conversas/${v2}`)).d.contato.campanha_id, null); assert.equal((await s.api('GET', 'campanhas')).d.length, 1);
    const b = codigoDe((await s.abrir('/l/curso')).html); const r = await s.abrir('/l/curso?sem=' + b); assert.equal(r.status, 302); assert.ok(!decodeURIComponent(r.ir).includes('#')); assert.equal((await s.api('GET', 'links')).d[0].cliques, 1);
    await s.abrir('/l/curso?sem=' + a); assert.equal((await s.api('GET', 'links')).d[0].cliques, 1); // clique que já virou conversa não some por link de outra pessoa
    const velho = codigoDe((await s.abrir('/l/curso')).html); s.passar(31 * 864e5); await s.entrar(); await s.diz('oi #' + velho, '5511900000005'); assert.equal((await s.api('GET', 'links')).d[0].conversas, 1);
    s.passar(70 * 864e5); await s.entrar(); s.rastreio.limpar(); const c = s.db.prepare('SELECT * FROM cliques').all(); assert.equal(c.length, 1); assert.deepEqual([c[0].fbc, c[0].ip, c[0].ua], [null, null, null]);
    for (let i = 0; i < 40; i++) await s.abrir('/l/curso'); assert.equal((await s.api('GET', 'links')).d[0].cliques, 21); // freio de 20 por minuto
    assert.equal(lerCodigo('meu pedido #ABC1234567'), null); assert.equal(lerCodigo('sem código'), null);
  } finally { s.fechar(); }
});

test('falhas: tenta de novo, para com token ruim, retoma depois, kwanza vira real e passa de 7 dias não vai', async () => {
  let modo = 'rede'; const s = await subir(() => (modo === 'rede' ? new Error('fetch failed') : modo === 'token' ? [400, { error: { code: 190, message: 'x' } }] : modo === 'recusa' ? [400, { error: { code: 100, message: 'Invalid parameter' } }] : [200, { events_received: 1 }]));
  try {
    await s.api('POST', 'rastreio', { pixel: '123456789', token: 'k', ligado: true, quais: 'todas' }); await s.api('PUT', 'config', { cambio_auto: false, cambio_AOA: '0.006', cambio_USD: '5' });
    const c = (await s.api('GET', `conversas/${await s.diz('oi', '244900000003')}`)).d.contato.id, vender = async () => { await s.api('POST', 'vendas', { contato_id: c, valor: 1500000, moeda: 'AOA', status: 'paga' }); await s.girar(); }, ult = async () => (await s.api('GET', 'rastreio')).d.envios[0];
    await vender(); assert.deepEqual([(await ult()).status, (await ult()).resposta], ['fila', 'Sem internet']); await s.girar(30e3); assert.equal(s.pedidos.length, 1);
    modo = 'ok'; await s.girar(31e3); assert.equal((await ult()).status, 'ok'); assert.deepEqual(s.pedidos.at(-1).corpo.data[0].custom_data, { currency: 'BRL', value: 90, order_id: '1' });
    modo = 'recusa'; await vender(); assert.equal((await ult()).status, 'falhou');
    modo = 'token'; await vender(); await vender(); let r = (await s.api('GET', 'rastreio')).d; assert.equal(r.pixel.parado, true); assert.match(r.pixel.erro, /token/); assert.equal(r.fila, 2); const n = s.pedidos.length; await s.girar(3600e3); assert.equal(s.pedidos.length, n);
    modo = 'ok'; await s.api('POST', 'rastreio', { pixel: '123456789', token: 'novo', ligado: true, quais: 'todas' }); await s.girar(); r = (await s.api('GET', 'rastreio')).d; assert.equal(r.fila, 0); assert.equal(r.envios[0].status, 'ok');
    modo = 'rede'; await vender(); modo = 'ok'; await s.girar(8 * 864e5); await s.entrar(); assert.match((await ult()).resposta, /7 dias/);
  } finally { s.fechar(); }
});

test('teste do pixel não cria compra; conversa iniciada é opcional; atendente não mexe', async () => {
  const s = await subir();
  try {
    await s.api('POST', 'rastreio', { pixel: '123456789', token: 'k', ligado: true, quais: 'anuncio', contato: true });
    assert.equal((await s.api('POST', 'rastreio/testar', { codigo: 'abc' })).codigo, 400); assert.equal((await s.api('POST', 'rastreio/testar', { codigo: 'TEST12345' })).codigo, 200);
    assert.deepEqual([s.pedidos[0].corpo.test_event_code, s.pedidos[0].corpo.data[0].event_name], ['TEST12345', 'TesteSkalaData']);
    await novoLink(s, { slug: 'curso' }); const cod = codigoDe((await s.abrir('/l/curso?fbclid=' + FB)).html); await s.diz('oi #' + cod); await s.diz('de novo #' + cod); await s.girar(); assert.equal(s.pedidos.length, 2); assert.equal(s.pedidos[1].corpo.data[0].event_name, 'Contact'); assert.ok(!('custom_data' in s.pedidos[1].corpo.data[0]));
    assert.equal((await s.api('PUT', 'rastreio/endereco', { endereco: 'http://x.com' })).codigo, 400); assert.equal((await s.api('PUT', 'rastreio/endereco', { endereco: 'https://app.x.com/' })).codigo, 200); assert.equal((await s.api('GET', 'rastreio')).d.endereco, 'https://app.x.com');
    await s.api('POST', 'usuarios', { nome: 'At', email: 'at@t.test', senha: '12345678' }); await s.api('POST', 'entrar', { email: 'at@t.test', senha: '12345678' });
    assert.equal((await s.api('POST', 'rastreio', { pixel: '1234567', token: 'z' })).codigo, 403); assert.equal((await s.api('DELETE', 'rastreio')).codigo, 403); assert.equal((await s.api('POST', 'links', { nome: 'x', numero: '5511900009999', texto: 'oi' })).codigo, 403);
  } finally { s.fechar(); }
});
