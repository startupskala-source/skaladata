import test from 'node:test';
import assert from 'node:assert/strict';
import { criarApp } from '../server.mjs';

const pausa = (ms = 60) => new Promise((r) => setTimeout(r, ms));
async function subir({ moeda = 'BRL', linhas, falha } = {}) {
  let t = Date.now(); const pedidos = [], estado = { linhas, falha };
  const buscar = async (u, o) => {
    const url = new URL(u); pedidos.push({ url, o }); const resp = (d, ok = true) => ({ ok, status: ok ? 200 : 400, json: async () => d });
    if (estado.falha) return resp({ error: { code: estado.falha, message: 'x' } }, false);
    if (!url.pathname.endsWith('/insights')) return resp({ name: 'Conta X', currency: moeda, timezone_name: 'America/Sao_Paulo' });
    const { since, until } = JSON.parse(url.searchParams.get('time_range')), l = estado.linhas.filter((x) => x.date_start >= since && x.date_start <= until), dep = url.searchParams.get('after');
    return resp(dep ? { data: l.slice(1) } : { data: l.slice(0, 1), ...(l.length > 1 ? { paging: { next: 'https://x/?access_token=segredo', cursors: { after: 'c1' } } } : {}) });
  };
  const app = criarApp({ banco: ':memory:', agora: () => t, buscar }); await new Promise((ok) => app.servidor.listen(0, '127.0.0.1', ok));
  const base = `http://127.0.0.1:${app.servidor.address().port}`; let cookie = '';
  const api = async (m, c, b) => { const r = await fetch(`${base}/api/${c}`, { method: m, headers: { 'content-type': 'application/json', cookie }, body: b ? JSON.stringify(b) : m === 'GET' ? undefined : '{}' }); if (r.headers.get('set-cookie')) cookie = r.headers.get('set-cookie').split(';')[0]; return { codigo: r.status, d: await r.json() }; };
  await api('POST', 'criar-dono', { nome: 'D', email: 'd@t.test', senha: 'senha-de-teste' });
  return { ...app, api, base, pedidos, estado, passar: (ms) => { t += ms; }, fechar: () => { app.servidor.closeAllConnections(); app.servidor.close(); } };
}
const hoje = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(Date.now());
const anuncio = (id, o) => ({ ad_id: id, ad_name: `Vídeo ${id}`, campaign_name: 'Angola', date_start: hoje(), spend: '10.50', inline_link_clicks: '9', actions: [], ...o });
const acao = (action_type, value) => ({ action_type, value: String(value) });
const duas = () => [anuncio('1', { actions: [acao('landing_page_view', 7), acao('omni_landing_page_view', 7), acao('initiate_checkout', 5), acao('offsite_conversion.fb_pixel_initiate_checkout', 5)] }), anuncio('2', { actions: [acao('landing_page_view', 5), acao('omni_initiated_checkout', 3), acao('onsite_conversion.messaging_conversation_started_7d', 4)] })];

test('funil igual ao da Meta: soma páginas, não duplica conversão e cruza com as vendas', async () => {
  const s = await subir({ linhas: duas() });
  try {
    assert.equal((await s.api('POST', 'meta', { conta: 'act_123', token: 'token-de-teste' })).codigo, 200); await pausa();
    const e = (await s.api('GET', 'meta')).d; assert.equal(e.nome, 'Conta X'); assert.ok(!JSON.stringify(e).includes('token-de-teste'));
    assert.ok(s.pedidos.every((p) => !p.url.href.includes('token-de-teste') && p.o.headers.authorization === 'Bearer token-de-teste'));
    const c = (await s.api('GET', 'campanhas')).d; assert.deepEqual(c.map((x) => x.nome), ['Angola › Vídeo 1', 'Angola › Vídeo 2']);
    for (let i = 0; i < 7; i++) await s.api('POST', 'vendas', { campanha_id: c[i % 2].id, valor: 1000, moeda: 'BRL', status: i < 6 ? 'paga' : 'pendente' });
    await s.api('POST', 'vendas', { valor: 1000, moeda: 'BRL', status: 'paga' });
    const m = (await s.api('GET', 'metricas?dias=7')).d;
    assert.deepEqual(m.funil, { cliques: 18, visitas: 12, ics: 8, conversas: 4, iniciadas: 7, aprovadas: 6, semOrigem: 1 });
    assert.equal(m.total.gasto, 2100);
    await s.api('PUT', `campanhas/${c[0].id}`, { nome: 'Meu nome' }); await s.api('POST', 'meta/atualizar');
    assert.equal((await s.api('GET', 'campanhas')).d.find((x) => x.id === c[0].id).nome, 'Meu nome');
    assert.equal((await s.api('GET', 'metricas?dias=7')).d.funil.cliques, 18); // atualizar de novo não soma
    assert.equal((await s.api('POST', 'gastos', { campanha_id: c[0].id, dia: hoje(), valor: 1 })).codigo, 400);
    assert.equal((await s.api('GET', `metricas?dias=7&campanha=${c[1].id}`)).d.funil.cliques, 9);
  } finally { s.fechar(); }
});

test('conta em dólar pede câmbio, erro da Meta aparece e não apaga o que já veio', async () => {
  const s = await subir({ moeda: 'USD', linhas: duas() });
  try {
    await s.api('POST', 'meta', { conta: '1', token: 't' }); await pausa();
    assert.match((await s.api('GET', 'meta')).d.erro, /câmbio/); assert.equal((await s.api('GET', 'metricas')).d.total.gasto, 0);
    await s.api('PUT', 'config', { cambio_USD: 5 }); await pausa();
    assert.equal((await s.api('GET', 'metricas')).d.total.gasto, 10500); assert.equal((await s.api('GET', 'meta')).d.erro, null);
    s.estado.falha = 190; const r = await s.api('POST', 'meta/atualizar'); assert.equal(r.codigo, 400); assert.match(r.d.erro, /venceu/);
    assert.equal((await s.api('GET', 'metricas')).d.funil.cliques, 18);
    const n = s.pedidos.length; s.meta.conferir(); await pausa(20); assert.equal(s.pedidos.length, n); // espera 15 min
    s.estado.falha = null; s.passar(16 * 60e3); s.meta.conferir(); await pausa(); assert.ok(s.pedidos.length > n);
    assert.equal((await s.api('POST', 'meta', { conta: '', token: '' })).codigo, 400);
  } finally { s.fechar(); }
});

test('venda entra sozinha: fluxo inicia, webhook aprova a mesma venda e ignora repetido', async () => {
  const s = await subir({ linhas: [] });
  try {
    const p = (await s.api('POST', 'produtos', { nome: 'Guia', preco: 1500000, moeda: 'AOA' })).d.id;
    const f = (await s.api('POST', 'fluxos', { nome: 'F', gatilho: 'primeira', ativo: true, passos: [{ id: 'a', tipo: 'venda', produto_id: String(p) }, { id: 'b', tipo: 'venda', produto_id: p }, { id: 'c', tipo: 'mensagem', texto: 'pague' }] })).d.id;
    const e = (await s.api('POST', 'fluxos', { nome: 'Entrega', passos: [{ id: 'a', tipo: 'mensagem', texto: 'acesso' }] })).d.id;
    await s.api('POST', 'simular', { nome: 'Rui', telefone: '244911111111', texto: 'oi' });
    const v = async () => (await s.api('GET', 'vendas')).d.map((x) => [x.status, x.valor]);
    assert.deepEqual(await v(), [['pendente', 1500000]]);
    assert.equal((await s.api('POST', 'ganchos', { nome: 'x', fluxo_id: e, conexao_id: 1, registrar: 'paga' })).codigo, 400);
    await s.api('POST', 'ganchos', { nome: 'G', fluxo_id: e, conexao_id: 1, ddi: '244', registrar: 'paga', produto_id: p });
    const g = (await s.api('GET', 'ganchos')).d[0]; assert.ok(f);
    for (let i = 0; i < 2; i++) await fetch(`${s.base}/webhook/entrada/${g.segredo}`, { method: 'POST', body: JSON.stringify({ customer: { name: 'Rui', phone: '911111111' } }) });
    assert.deepEqual(await v(), [['paga', 1500000]]);
  } finally { s.fechar(); }
});
