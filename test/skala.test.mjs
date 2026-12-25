import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { criarApp } from '../server.mjs';
import { montarTexto, contemPalavra } from '../motor.mjs';

async function subir(opcoes = {}) {
  let t = Date.now();
  const app = criarApp({ banco: ':memory:', agora: () => t, ...opcoes });
  await new Promise((ok) => app.servidor.listen(0, '127.0.0.1', ok));
  const base = `http://127.0.0.1:${app.servidor.address().port}`;
  let cookie = '';
  const api = async (metodo, caminho, corpo, semCookie) => {
    const r = await fetch(`${base}/api/${caminho}`, { method: metodo, headers: { 'content-type': 'application/json', cookie: semCookie ? '' : cookie }, body: corpo ? JSON.stringify(corpo) : undefined });
    if (r.headers.get('set-cookie') && !semCookie) cookie = r.headers.get('set-cookie').split(';')[0];
    return { codigo: r.status, d: await r.json() };
  };
  await api('POST', 'criar-dono', { nome: 'Dono', email: 'dono@teste.test', senha: 'senha-de-teste' });
  return { ...app, api, base, passar: (ms) => { t += ms; }, fechar: () => { app.servidor.closeAllConnections(); app.servidor.close(); } };
}

test('texto: variações, variáveis e palavra inteira', () => {
  assert.equal(montarTexto('{Oi|Olá} {nome}, {resposta}', { nome: 'Ana Lima', telefone: '1' }, '{a|b}', () => 0.9), 'Olá Ana, {a|b}');
  assert.equal(contemPalavra('Depois eu vejo', ['oi']), false);
  assert.equal(contemPalavra('SIM, quero!', ['sim']), true);
  assert.equal(contemPalavra('não', ['nao']), true);
});

test('acesso: sem login não entra, segundo dono é recusado, atendente não mexe em conexão', async () => {
  const s = await subir();
  try {
    assert.equal((await s.api('GET', 'contatos', null, true)).codigo, 401);
    assert.equal((await s.api('POST', 'criar-dono', { nome: 'X', email: 'x@x.test', senha: '12345678' }, true)).codigo, 403);
    await s.api('POST', 'usuarios', { nome: 'At', email: 'at@teste.test', senha: '12345678' });
    await s.api('POST', 'entrar', { email: 'at@teste.test', senha: '12345678' });
    assert.equal((await s.api('POST', 'conexoes', { nome: 'x', tipo: 'cloud' })).codigo, 403);
    assert.equal((await s.api('GET', 'usuarios')).codigo, 403);
  } finally { s.fechar(); }
});

test('fluxo: pergunta, condição, espera e entrega para pessoa', async () => {
  const s = await subir();
  try {
    const passos = [
      { id: 'a', tipo: 'pergunta', texto: 'Oi {nome}, quer ver?' },
      { id: 'b', tipo: 'condicao', palavras: 'sim,quero', entao: 'd', senao: 'c' },
      { id: 'c', tipo: 'fim' },
      { id: 'd', tipo: 'espera', segundos: 10 },
      { id: 'e', tipo: 'mensagem', texto: 'Aqui está' },
      { id: 'f', tipo: 'humano' }];
    await s.api('POST', 'fluxos', { nome: 'F', gatilho: 'primeira', ativo: true, passos });
    const { d } = await s.api('POST', 'simular', { nome: 'Rui Gomes', telefone: '244900000001', texto: 'olá' });
    const textos = async () => (await s.api('GET', `conversas/${d.conversa}`)).d.mensagens.map((m) => m.texto);
    assert.deepEqual(await textos(), ['olá', 'Oi Rui, quer ver?']);
    await s.api('POST', 'simular', { telefone: '244900000001', texto: 'Sim!' });
    await s.motor.girar(); assert.equal((await textos()).length, 3);
    s.passar(11000); await s.motor.girar();
    assert.equal((await textos()).at(-1), 'Aqui está');
    assert.equal((await s.api('GET', `conversas/${d.conversa}`)).d.status, 'humano');
  } finally { s.fechar(); }
});

test('fluxo em loop é parado', async () => {
  const s = await subir();
  try {
    const f = await s.api('POST', 'fluxos', { nome: 'L', passos: [{ id: 'a', tipo: 'condicao', palavras: 'x', entao: 'a', senao: 'a' }] });
    const c = await s.api('POST', 'simular', { telefone: '244900000009', texto: 'oi' });
    await s.api('POST', `conversas/${c.d.conversa}/fluxo`, { fluxo_id: f.d.id });
    assert.equal(s.db.prepare('SELECT estado FROM execucoes').get().estado, 'parado');
  } finally { s.fechar(); }
});

test('disparo: só autorizados, respeita intervalo e pedido de saída', async () => {
  const s = await subir();
  try {
    await s.api('POST', 'contatos/importar', { consentimento: true, linhas: [{ nome: 'A', telefone: '244911111111' }, { nome: 'B', telefone: '244922222222' }, { nome: 'ruim', telefone: '12' }] });
    await s.api('POST', 'contatos', { nome: 'Sem ok', telefone: '244933333333' });
    const { d } = await s.api('POST', 'disparos', { nome: 'D', conexao_id: 1, texto: 'Oi {nome}', intervalo: 20 });
    assert.equal(d.total, 2);
    await s.api('PUT', `disparos/${d.id}`, { status: 'rodando' });
    await s.motor.girar(); await s.motor.girar();
    assert.equal((await s.api('GET', 'disparos')).d[0].enviados, 1);
    await s.api('POST', 'simular', { telefone: '244922222222', texto: 'SAIR' });
    s.passar(21000); await s.motor.girar(); s.passar(21000); await s.motor.girar();
    const f = (await s.api('GET', 'disparos')).d[0];
    assert.deepEqual([f.enviados, f.falhas, f.status], [1, 1, 'concluido']);
  } finally { s.fechar(); }
});

test('métricas: converte kwanza e avisa quando falta câmbio', async () => {
  const s = await subir();
  try {
    const c = (await s.api('POST', 'campanhas', { nome: 'C1' })).d.id;
    await s.api('POST', 'gastos', { campanha_id: c, dia: new Date().toISOString().slice(0, 10), valor: 5000 });
    await s.api('POST', 'vendas', { campanha_id: c, valor: 1500000, moeda: 'AOA', status: 'paga' });
    assert.deepEqual((await s.api('GET', 'metricas')).d.semCambio, ['AOA']);
    await s.api('PUT', 'config', { cambio_AOA: 0.006 });
    const m = (await s.api('GET', 'metricas')).d;
    assert.deepEqual([m.total.receita, m.total.gasto, m.total.vendas], [9000, 5000, 1]);
  } finally { s.fechar(); }
});

test('cloud: assinatura, repetição, anúncio de origem e janela de 24 h', async () => {
  const chamadas = [];
  const s = await subir({ buscar: async (u, o) => { chamadas.push(JSON.parse(o.body)); return { ok: true, status: 200, json: async () => ({ messages: [{ id: 'wamid.saida' + chamadas.length }] }) }; } });
  try {
    const { d } = await s.api('POST', 'conexoes', { nome: 'Oficial', tipo: 'cloud', phone_id: '55', token: 'tok-teste', app_secret: 'segredo-teste' });
    const lida = (await s.api('GET', 'conexoes')).d.find((x) => x.id === d.id);
    assert.equal(lida.token, undefined); assert.equal(lida.tem_token, true);
    const corpo = JSON.stringify({ entry: [{ changes: [{ value: { metadata: { phone_number_id: '55' }, contacts: [{ wa_id: '244944444444', profile: { name: 'Zé' } }], messages: [{ id: 'w1', from: '244944444444', type: 'text', text: { body: 'vi o anúncio' }, referral: { source_id: '777', headline: 'Anúncio A', ctwa_clid: 'clid' } }] } }] }] });
    const mandar = (assinatura) => fetch(`${s.base}/webhook/whatsapp/${d.id}`, { method: 'POST', body: corpo, headers: { 'x-hub-signature-256': assinatura } });
    assert.equal((await mandar('sha256=errada')).status, 403);
    const boa = 'sha256=' + createHmac('sha256', 'segredo-teste').update(corpo).digest('hex');
    assert.equal((await mandar(boa)).status, 200); await mandar(boa);
    await new Promise((r) => setTimeout(r, 100));
    const [v] = (await s.api('GET', 'conversas')).d;
    assert.equal((await s.api('GET', `conversas/${v.id}`)).d.mensagens.length, 1);
    assert.equal((await s.api('GET', 'campanhas')).d[0].nome, 'Anúncio A');
    assert.equal((await s.api('POST', `conversas/${v.id}/enviar`, { texto: 'oi' })).d.status, 'enviada');
    s.passar(25 * 3600e3);
    assert.equal((await s.api('POST', `conversas/${v.id}/enviar`, { texto: 'oi' })).d.status, 'falhou');
    assert.equal(chamadas.length, 1);
  } finally { s.fechar(); }
});

test('entregável: só publicado aparece e o conteúdo é escapado', async () => {
  const s = await subir();
  try {
    const { d } = await s.api('POST', 'entregaveis', { titulo: 'Guia', slug: 'guia-1', conteudo: '<script>x</script>' });
    assert.equal((await fetch(`${s.base}/e/guia-1`)).status, 404);
    await s.api('PUT', `entregaveis/${d.id}`, { publicado: true });
    assert.ok(!(await (await fetch(`${s.base}/e/guia-1`)).text()).includes('<script>'));
  } finally { s.fechar(); }
});

test('fluxo não repete, decide por etiqueta e divide A/B', async () => {
  const s = await subir();
  try {
    const et = (await s.api('POST', 'etiquetas', { nome: 'VIP', cor: '#112233' })).d.id;
    await s.api('POST', 'fluxos', { nome: 'P', gatilho: 'palavra', palavras: 'promo', ativo: true, passos: [
      { id: 'a', tipo: 'etiqueta', etiqueta_id: et }, { id: 'b', tipo: 'tem_etiqueta', etiqueta_id: et, entao: 'd', senao: 'c' },
      { id: 'c', tipo: 'mensagem', texto: 'errado' }, { id: 'd', tipo: 'sorteio', chance: 100, entao: 'f', senao: 'c' }, { id: 'e', tipo: 'fim' }, { id: 'f', tipo: 'mensagem', texto: 'certo' }] });
    const c = (await s.api('POST', 'simular', { telefone: '244900000005', texto: 'promo' })).d.conversa;
    await s.api('POST', 'simular', { telefone: '244900000005', texto: 'promo' });
    assert.deepEqual((await s.api('GET', `conversas/${c}`)).d.mensagens.map((m) => m.texto), ['promo', 'certo', 'promo']);
  } finally { s.fechar(); }
});

test('webhook de venda: acha o comprador, completa o país e respeita o filtro', async () => {
  const s = await subir();
  try {
    const f = (await s.api('POST', 'fluxos', { nome: 'Entrega', passos: [{ id: 'a', tipo: 'mensagem', texto: 'Obrigado, {nome}' }] })).d.id;
    await s.api('POST', 'ganchos', { nome: 'G', fluxo_id: f, conexao_id: 1, ddi: '55', filtro: 'approved' });
    const [g] = (await s.api('GET', 'ganchos')).d;
    const mandar = (seg, d) => fetch(`${s.base}/webhook/entrada/${seg}`, { method: 'POST', body: JSON.stringify(d) });
    assert.equal((await mandar('chute', {})).status, 404);
    const venda = { product: { name: 'Curso' }, customer: { name: 'Bia Souza', phone_number: '(55) 99999-1234' } };
    await mandar(g.segredo, { event: 'refused', ...venda });
    assert.equal((await s.api('GET', 'conversas')).d.length, 0);
    await mandar(g.segredo, { event: 'approved', ...venda });
    const [v] = (await s.api('GET', 'conversas')).d;
    assert.deepEqual([v.nome, v.telefone, v.ultima], ['Bia Souza', '5555999991234', 'Obrigado, Bia']);
  } finally { s.fechar(); }
});

test('painel: período anterior, taxas, região, filtro e série por dia', async () => {
  const s = await subir();
  try {
    const v = (contato, valor) => s.api('POST', 'vendas', { contato_id: contato, valor, moeda: 'BRL', status: 'paga' });
    await s.api('POST', 'simular', { nome: 'Rui', telefone: '244900000001', texto: 'oi' });
    const sp = (await s.api('POST', 'contatos', { nome: 'Bia', telefone: '5511999990000' })).d.id;
    await v(1, 5000); s.passar(8 * 86400e3);
    await s.api('POST', 'entrar', { email: 'dono@teste.test', senha: 'senha-de-teste' }); // a sessão vale 7 dias
    await v(1, 10000); await v(sp, 2000);
    await s.api('POST', 'taxas', { nome: 'Plataforma', base: 'faturamento', valor: 1000 });
    await s.api('POST', 'taxas', { nome: 'Pix', base: 'venda', valor: 50 });
    assert.equal((await s.api('POST', 'taxas', { nome: 'x', base: 'gasto', valor: 10001 })).codigo, 400);
    const m = (await s.api('GET', 'metricas?dias=7')).d;
    assert.deepEqual([m.total.receita, m.anterior.receita, m.total.taxas, m.total.lucro, m.total.ticket], [12000, 5000, 1300, 10700, 6000]);
    assert.equal(m.porDia.length, 7); assert.equal(m.porDia.at(-1).valor, 12000); assert.equal(m.porDia.at(-1).dia, m.ate);
    assert.equal(m.porHora.reduce((t, h) => t + h.qtd, 0), 2);
    assert.deepEqual(m.porRegiao.map((x) => x.nome), ['Angola', 'SP']);
    assert.deepEqual(m.porConexao.map((x) => x.nome), ['Simulador', 'Sem conexão']);
    const f = (await s.api('GET', 'metricas?dias=7&conexao=1')).d;
    assert.deepEqual([f.total.receita, f.total.gasto, f.total.lucro], [10000, null, null]);
  } finally { s.fechar(); }
});

test('atendimento: tempo de resposta e quem está esperando', async () => {
  const s = await subir();
  try {
    const c = (await s.api('POST', 'simular', { telefone: '244900000001', texto: 'oi' })).d.conversa;
    await s.api('POST', 'simular', { telefone: '244900000002', texto: 'oi' });
    s.passar(60e3); await s.api('POST', `conversas/${c}/enviar`, { texto: 'olá' });
    const a = (await s.api('GET', 'atendimento?dias=7')).d;
    assert.deepEqual([a.total.novas, a.total.recebidas, a.total.pessoa, a.total.tempoPessoa, a.esperando.length, a.equipe[0].qtd], [2, 2, 1, 60000, 1, 1]);
  } finally { s.fechar(); }
});

test('etiqueta: aparece na conversa, inicia o fluxo dela uma vez e fluxo não chama fluxo', async () => {
  const s = await subir();
  try {
    const [a, b] = [(await s.api('POST', 'etiquetas', { nome: 'Quente', cor: '#cc3300' })).d.id, (await s.api('POST', 'etiquetas', { nome: 'Pago', cor: '#00aa55' })).d.id];
    assert.equal((await s.api('POST', 'fluxos', { nome: 'x', gatilho: 'etiqueta', palavras: '', passos: [] })).codigo, 400);
    await s.api('POST', 'fluxos', { nome: 'A', gatilho: 'etiqueta', palavras: String(a), ativo: true, passos: [{ id: '1', tipo: 'mensagem', texto: 'oferta' }, { id: '2', tipo: 'etiqueta', etiqueta_id: b }] });
    await s.api('POST', 'fluxos', { nome: 'B', gatilho: 'etiqueta', palavras: String(b), ativo: true, passos: [{ id: '1', tipo: 'mensagem', texto: 'pago' }] });
    const v = (await s.api('POST', 'simular', { telefone: '244900000001', texto: 'oi' })).d.conversa, c = (await s.api('GET', `conversas/${v}`)).d.contato.id;
    const marcar = (id, ligar) => s.api('POST', `contatos/${c}/etiqueta`, { etiqueta_id: id, ligar }), textos = async () => (await s.api('GET', `conversas/${v}`)).d.mensagens.map((m) => m.texto);
    assert.equal((await marcar(a, true)).d.fluxo, true);
    assert.deepEqual(await textos(), ['oi', 'oferta']);
    assert.deepEqual((await s.api('GET', 'conversas')).d[0].etiquetas.sort(), [a, b].sort());
    await marcar(a, false); assert.equal((await marcar(a, true)).d.fluxo, false);
    assert.deepEqual((await s.api('GET', 'conversas')).d[0].etiquetas.includes(a), true);
    assert.equal((await marcar(999, true)).codigo, 404);
    await marcar(b, false); await s.api('PUT', `contatos/${c}`, { etiquetas: [a, b] }); await new Promise((r) => setTimeout(r, 60));
    assert.deepEqual(await textos(), ['oi', 'oferta', 'pago']); // marcada pela ficha do contato também vale
  } finally { s.fechar(); }
});
