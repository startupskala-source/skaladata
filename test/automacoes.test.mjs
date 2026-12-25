import test from 'node:test';
import assert from 'node:assert/strict';
import { criarApp } from '../server.mjs';
import { MODELOS } from '../public/modelos.js';

async function subir() {
  let t = Date.now(); const app = criarApp({ banco: ':memory:', agora: () => t });
  await new Promise((ok) => app.servidor.listen(0, '127.0.0.1', ok));
  const base = `http://127.0.0.1:${app.servidor.address().port}`; let ck = '';
  const api = async (m, c, b) => { const r = await fetch(`${base}/api/${c}`, { method: m, headers: { 'content-type': 'application/json', cookie: ck }, body: b ? JSON.stringify(b) : m === 'GET' ? undefined : '{}' }); if (r.headers.get('set-cookie')) ck = r.headers.get('set-cookie').split(';')[0]; return { codigo: r.status, d: await r.json() }; };
  await api('POST', 'criar-dono', { nome: 'D', email: 'd@t.test', senha: 'senha-de-teste' });
  const textos = async (v) => (await api('GET', `conversas/${v}`)).d.mensagens.map((m) => m.texto), diz = async (texto, telefone = '244900000001') => (await api('POST', 'simular', { telefone, texto })).d.conversa;
  return { ...app, api, base, textos, diz, girar: async (ms = 0) => { t += ms; await app.motor.girar(); await app.saidas.girar(); await new Promise((r) => setTimeout(r, 40)); }, agora: () => t, fechar: () => { app.servidor.closeAllConnections(); app.servidor.close(); } };
}
const msg = (texto) => [{ id: '1', tipo: 'mensagem', texto }];

test('fluxo: só roda na conexão escolhida, e excluir a conexão desliga', async () => {
  const s = await subir();
  try {
    const sim = (await s.api('GET', 'conexoes')).d.find((x) => x.tipo === 'simulador').id, outra = (await s.api('POST', 'conexoes', { nome: 'Outra', tipo: 'simulador' })).d.id;
    assert.equal((await s.api('POST', 'fluxos', { nome: 'vazio', gatilho: 'primeira', ativo: true, passos: [] })).codigo, 400);
    const f = (await s.api('POST', 'fluxos', { nome: 'A', gatilho: 'primeira', ativo: true, conexao_id: String(outra), passos: msg('da outra') })).d.id;
    assert.deepEqual(await s.textos(await s.diz('oi')), ['oi']);
    await s.motor.receber({ conexaoId: outra, telefone: '244900000009', texto: 'oi' });
    const l = (await s.api('GET', 'fluxos')).d[0]; assert.equal(l.pessoas, 1); assert.ok(l.mudado);
    await s.api('DELETE', `conexoes/${outra}`); assert.equal((await s.api('GET', 'fluxos')).d[0].ativo, 0);
    await s.api('PUT', `fluxos/${f}`, { ativo: true, conexao_id: sim }); assert.ok((await s.textos(await s.diz('oi', '244900000002'))).includes('da outra'));
  } finally { s.fechar(); }
});

test('pergunta com prazo: sem resposta vai para o lembrete; quem respondeu não recebe', async () => {
  const s = await subir();
  try {
    await s.api('POST', 'fluxos', { nome: 'P', gatilho: 'primeira', ativo: true, passos: [{ id: '1', tipo: 'pergunta', texto: 'pagou?', limite: '120', semresposta: '4' }, { id: '2', tipo: 'mensagem', texto: 'recebi' }, { id: '3', tipo: 'fim' }, { id: '4', tipo: 'mensagem', texto: 'lembrete' }] });
    const a = await s.diz('oi'), b = await s.diz('oi', '244900000002'); await s.diz('sim', '244900000002');
    await s.girar(119 * 6e4); assert.deepEqual(await s.textos(a), ['oi', 'pagou?']);
    await s.girar(2 * 6e4); assert.deepEqual(await s.textos(a), ['oi', 'pagou?', 'lembrete']); assert.deepEqual(await s.textos(b), ['oi', 'pagou?', 'sim', 'recebi']);
    const c = await s.diz('oi', '244900000003'); await s.api('POST', `conversas/${c}/status`, { status: 'humano' }); await s.girar(200 * 6e4); assert.deepEqual(await s.textos(c), ['oi', 'pagou?']); // a equipe assumiu
  } finally { s.fechar(); }
});

test('venda aprovada: inicia o fluxo do produto certo, uma vez por venda, e não briga com o webhook', async () => {
  const s = await subir();
  try {
    const p = (await s.api('POST', 'produtos', { nome: 'Guia', preco: 100, moeda: 'AOA' })).d.id, q = (await s.api('POST', 'produtos', { nome: 'Outro', preco: 100, moeda: 'AOA' })).d.id;
    const novo = (nome, palavras, texto) => s.api('POST', 'fluxos', { nome, gatilho: 'venda', palavras, uma_vez: false, ativo: true, passos: msg(texto) });
    await novo('geral', '', 'qualquer'); await novo('guia', String(p), 'seu guia');
    const v = await s.diz('oi'), c = (await s.api('GET', `conversas/${v}`)).d.contato.id;
    const x = (await s.api('POST', 'vendas', { contato_id: c, produto_id: p, valor: 100, moeda: 'AOA', status: 'pendente' })).d.id; await s.girar(); assert.deepEqual(await s.textos(v), ['oi']);
    await s.api('PUT', `vendas/${x}`, { status: 'paga' }); await s.girar(); await s.girar(); assert.deepEqual(await s.textos(v), ['oi', 'seu guia']);
    await s.api('POST', 'vendas', { contato_id: c, produto_id: q, valor: 100, moeda: 'AOA', status: 'paga' }); await s.girar(); assert.deepEqual(await s.textos(v), ['oi', 'seu guia', 'qualquer']);
    const f = (await s.api('POST', 'fluxos', { nome: 'do webhook', passos: msg('pelo webhook') })).d.id, sim = (await s.api('GET', 'conexoes')).d[0].id;
    await s.api('POST', 'ganchos', { nome: 'g', fluxo_id: f, conexao_id: sim, ddi: '244', registrar: 'paga', produto_id: p }); const seg = (await s.api('GET', 'ganchos')).d[0].segredo;
    await fetch(`${s.base}/webhook/entrada/${seg}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ customer: { name: 'Rui', phone: '244900000007' } }) }); await s.girar();
    const r = (await s.api('GET', 'conversas')).d.find((k) => k.telefone === '244900000007'); assert.deepEqual(await s.textos(r.id), ['pelo webhook']);
  } finally { s.fechar(); }
});

test('modelos: todos montam, são aceitos e rodam; "não quero" não conta como sim', async () => {
  const s = await subir();
  try {
    for (const m of MODELOS) {
      const f = m.montar(Object.fromEntries(m.campos.map(([k]) => [k, k === 'produto_id' ? '' : 'texto'])), { etapa: () => 1, produto: () => 0 });
      assert.equal((await s.api('POST', 'fluxos', { gatilho: m.gatilho, palavras: m.palavras ?? '', ativo: false, ...f })).codigo, 200, m.nome);
      assert.throws(() => m.montar({}, { etapa: () => 1, produto: () => 0 }), /Preencha/);
    }
    const m = MODELOS.find((x) => x.id === 'fisico'), f = m.montar({ produto: 'Mala', beneficio: 'b', preco: 'Kz 1', regiao: 'Luanda', prazo: '1 dia' }, { etapa: () => 0, produto: () => 0 });
    await s.api('POST', 'fluxos', { gatilho: 'primeira', ativo: true, ...f });
    const a = await s.diz('oi'); await s.diz('não quero'); assert.match((await s.textos(a)).at(-1), /tirar sua dúvida/);
    const b = await s.diz('oi', '244900000002'); for (const t of ['quero', '2, Rui', 'Rua 1', 'não está certo', 'Rua 2', 'sim']) await s.diz(t, '244900000002');
    const l = await s.textos(b); assert.ok(l.some((x) => x.includes('Rua 2\n\nEstá certo?'))); assert.match(l.at(-1), /Pedido anotado/);
  } finally { s.fechar(); }
});

test('conversas: nova conversa não envia nada, sem resposta aparece e mensagem agendada sai uma vez', async () => {
  const s = await subir();
  try {
    const sim = (await s.api('GET', 'conexoes')).d[0].id;
    assert.equal((await s.api('POST', 'conversas', { telefone: '12', conexao_id: sim })).codigo, 400);
    const n = (await s.api('POST', 'conversas', { telefone: '+244 900 000 005', nome: 'Bia Lima', conexao_id: String(sim) })).d.id;
    assert.equal((await s.api('POST', 'conversas', { telefone: '244900000005', conexao_id: sim })).d.id, n); assert.deepEqual(await s.textos(n), []);
    const v = await s.diz('oi'); assert.equal((await s.api('GET', 'conversas')).d.find((x) => x.id === v).ultima_dir, 'entrada');
    assert.equal((await s.api('POST', 'agendadas', { conversa_id: n, texto: 'x', quando: s.agora() - 1 })).codigo, 400);
    await s.api('POST', 'agendadas', { conversa_id: n, texto: 'Oi, {nome}', quando: s.agora() + 6e4 }); await s.api('POST', 'agendadas', { conversa_id: n, texto: 'cancelada', quando: s.agora() + 6e4 });
    await s.api('DELETE', `agendadas/${(await s.api('GET', 'agendadas')).d.find((a) => a.texto === 'cancelada').id}`);
    await s.girar(); assert.deepEqual(await s.textos(n), []); await s.girar(61e3); await s.girar(); assert.deepEqual(await s.textos(n), ['Oi, Bia']);
    await s.api('POST', 'agendadas', { conversa_id: n, texto: 'tarde', quando: s.agora() + 6e4 }); await s.girar(7 * 36e5); assert.deepEqual(await s.textos(n), ['Oi, Bia']); assert.match((await s.api('GET', 'agendadas')).d[0].erro, /desligado/);
    await s.api('POST', 'agendadas', { conversa_id: v, texto: 'promo', quando: s.agora() + 6e4 }); await s.diz('sair'); assert.equal((await s.api('GET', 'agendadas')).d.filter((a) => a.status === 'fila').length, 0);
  } finally { s.fechar(); }
});
