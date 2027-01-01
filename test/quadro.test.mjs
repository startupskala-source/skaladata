import test from 'node:test';
import assert from 'node:assert/strict';
import { criarApp } from '../server.mjs';
import { voltaSemPausa, montarTexto } from '../motor.mjs';
import { alcancados, arrumar, explicitar, saidasDe, tempo } from '../public/quadro.js';

async function subir(extra = {}) {
  let t = Date.now(); const app = criarApp({ banco: ':memory:', agora: () => t, ...extra }); await new Promise((ok) => app.servidor.listen(0, '127.0.0.1', ok)); const base = `http://127.0.0.1:${app.servidor.address().port}`; let ck = '';
  const api = async (m, c, b) => { const r = await fetch(`${base}/api/${c}`, { method: m, headers: { 'content-type': 'application/json', cookie: ck }, body: b ? JSON.stringify(b) : m === 'GET' ? undefined : '{}' }); if (r.headers.get('set-cookie')) ck = r.headers.get('set-cookie').split(';')[0]; const j = await r.json(); return r.ok ? j : { ...j, codigo: r.status }; };
  const arquivo = async (mime, nome) => (await (await fetch(`${base}/api/arquivos`, { method: 'POST', headers: { 'content-type': mime, 'x-nome': nome, 'x-skala': '1', cookie: ck }, body: Buffer.from('RIFF0000WEBPVP8 ') })).json());
  await api('POST', 'criar-dono', { nome: 'D', email: 'd@t.test', senha: 'senha-de-teste' });
  const passar = async (s) => { for (let i = 0; i < s; i++) { t += 1000; await app.motor.girar(); } };
  const diz = async (texto, tel = '5511900000001') => (await api('POST', 'simular', { telefone: tel, texto, nome: 'Ana Souza' })).conversa;
  const saiu = async (v) => (await api('GET', `conversas/${v}`)).mensagens.filter((m) => m.direcao === 'saida').map((m) => m.texto);
  return { ...app, api, arquivo, passar, diz, saiu, pular: (ms) => { t += ms; }, fechar: () => { app.servidor.closeAllConnections(); app.servidor.close(); } };
}
const m = (id, texto, prox = '') => ({ id, tipo: 'mensagem', texto, prox });

test('quadro: segue as linhas e não a ordem da lista, e para onde a linha acaba', async () => {
  const s = await subir();
  try {
    const passos = [{ id: 'p', tipo: 'pergunta', texto: 'Quer?', prox: 'c', limite: 1, semresposta: 'z' }, m('solto', 'NUNCA'), m('nao', 'Ok, sem problema'), { id: 'c', tipo: 'condicao', palavras: 'sim', entao: 'sim', senao: '', prox: '' }, m('z', 'Ainda aí?'), m('sim', 'Boa', 'fig2'), m('fig2', 'Acabou')];
    const f = await s.api('POST', 'fluxos', { nome: 'Q', gatilho: 'palavra', palavras: 'oi', ativo: true, uma_vez: false, passos }); assert.ok(f.id, JSON.stringify(f));
    const a = await s.diz('oi'); assert.deepEqual(await s.saiu(a), ['Quer?']); await s.diz('sim'); assert.deepEqual(await s.saiu(a), ['Quer?', 'Boa', 'Acabou']);
    const b = await s.diz('oi', '5511900000002'); await s.diz('talvez', '5511900000002'); await s.passar(3); assert.deepEqual(await s.saiu(b), ['Quer?'], 'sem linha, termina');
    const c = await s.diz('oi', '5511900000003'); s.pular(61e3); await s.passar(1); assert.deepEqual(await s.saiu(c), ['Quer?', 'Ainda aí?']);
    const d = await s.diz('oi', '5511900000004'); await s.diz('kkkk', '5511900000004'); s.pular(26e3); await s.passar(1); assert.match((await s.saiu(d)).at(-1), /por escrito/, 'acha a pergunta certa mesmo fora de ordem');
  } finally { s.fechar(); }
});

test('quadro: espera variável, saudação, figurinha e chave Pix', async () => {
  const mandou = [], canal = { estado: () => ({ estado: 'conectado' }), novoId: async () => 'E' + Math.random(), presenca: async () => {}, enviar: async (id, x) => { mandou.push(x); return { jid: 'j@s' }; } };
  const s = await subir();
  try {
    const { id: arq } = await s.arquivo('image/webp', 'oi.webp'); assert.ok(arq);
    const passos = [m('a', '{saudacao}, {nome}', 'e'), { id: 'e', tipo: 'espera', segundos: 3, ate: 5, prox: 'f' }, { id: 'f', tipo: 'figurinha', arquivo_id: arq, prox: 'k' }, { id: 'k', tipo: 'chave', texto: 'Segue a chave', chave: ' pix@loja.test ', prox: '' }];
    assert.ok((await s.api('POST', 'fluxos', { nome: 'M', gatilho: 'palavra', palavras: 'oi', ativo: true, passos })).id);
    const v = await s.diz('oi'); assert.match((await s.saiu(v))[0], /^(Bom dia|Boa tarde|Boa noite), Ana$/); await s.passar(2); assert.equal((await s.saiu(v)).length, 1, 'espera no mínimo 3 s'); await s.passar(4);
    assert.deepEqual((await s.saiu(v)).slice(1), ['[figurinha]', 'Segue a chave', 'pix@loja.test']); assert.ok(canal);
    for (const [p, r] of [[{ id: 'e', tipo: 'espera', segundos: 9, ate: 3 }, /até/], [{ id: 'k', tipo: 'chave', texto: 'x', chave: '' }, /chave Pix/], [{ id: 'f', tipo: 'figurinha' }, /figurinha/], [{ ...m('a', 'x'), prox: 5 }, /Ligação/]]) assert.match((await s.api('POST', 'fluxos', { nome: 'E', passos: [p] })).erro, r);
  } finally { s.fechar(); }
  assert.deepEqual([4, 11, 12, 17, 18, 23].map((h) => montarTexto('{saudacao}', { nome: '' }, '', Math.random, h)), ['Boa noite', 'Bom dia', 'Boa tarde', 'Boa tarde', 'Boa noite', 'Boa noite']);
});

test('quadro: volta sem pausa é recusada; com pergunta ou espera, passa', async () => {
  const s = await subir();
  try {
    assert.match((await s.api('POST', 'fluxos', { nome: 'L', passos: [m('a', '1', 'b'), m('b', '2', 'a')] })).erro, /volta sem nenhuma/);
    assert.ok((await s.api('POST', 'fluxos', { nome: 'L', passos: [m('a', '1', 'b'), { id: 'b', tipo: 'espera', segundos: 60, prox: 'a' }] })).id);
  } finally { s.fechar(); }
  assert.equal(voltaSemPausa([{ id: 'a', tipo: 'mensagem' }, { id: 'b', tipo: 'condicao', entao: 'a' }]), null, 'fluxo antigo, em lista, não é barrado');
});

test('quadro: converter e organizar um fluxo em lista', () => {
  const l = [{ id: 'p', tipo: 'pergunta', texto: 'a', limite: 5 }, { id: 'c', tipo: 'condicao', palavras: 'x', entao: 'f' }, m('a', '1'), { id: 'h', tipo: 'humano' }, { id: 'f', tipo: 'fim' }]; delete l[2].prox;
  const q = explicitar(l); assert.deepEqual(q.map((p) => [p.prox, p.entao, p.senao, p.semresposta]), [['c', undefined, undefined, 'c'], ['', 'f', 'a', undefined], ['h', undefined, undefined, undefined], ['', undefined, undefined, undefined], ['', undefined, undefined, undefined]]);
  assert.deepEqual(explicitar(q), q); assert.equal(alcancados(q, 'p').size, 5); arrumar(q);
  assert.equal(new Set(q.map((p) => `${p.x},${p.y}`)).size, 5, 'nenhum bloco em cima do outro'); assert.ok(q[1].x > q[0].x); assert.equal(saidasDe({ tipo: 'fim' }).length, 0); assert.deepEqual([3, 90, 3600, 86400].map(tempo), ['3 s', '1,5 min', '1 h', '1 d']);
});

test('com você na conversa, só a palavra-chave exata chama o robô, e responder pelo celular para ele de novo', async () => {
  const s = await subir();
  try {
    const fluxo = (nome, palavras, regra, texto) => s.api('POST', 'fluxos', { nome, gatilho: 'palavra', palavras, regra, ativo: true, uma_vez: false, passos: [{ id: 'p', tipo: 'pergunta', texto, prox: 'x' }, m('x', `Fim ${nome}`)] });
    assert.ok((await fluxo('exato', 'teste caju', 'igual', 'Começou')).id); assert.ok((await fluxo('solto', 'solyn', 'contem', 'Do Solyn')).id);
    const v = await s.diz('bom dia'), cx = s.db.prepare('SELECT conexao_id c FROM conversas WHERE id=?').get(v).c, estado = () => s.db.prepare('SELECT status s FROM conversas WHERE id=?').get(v).s;
    const celular = (texto, externoId) => s.motor.receber({ conexaoId: cx, telefone: '5511900000001', texto, deMim: true, externoId }), robo = async () => (await s.saiu(v)).filter((x) => /Começou|Solyn|Fim/.test(x));
    await celular('manda a palavra', 'c1'); assert.equal(estado(), 'humano');
    await s.diz('quero o solyn'); await s.diz('manda teste caju pra mim?'); assert.deepEqual(await robo(), [], 'conversa normal não chama o robô');
    await s.diz('Teste Caju'); assert.deepEqual(await robo(), ['Começou']); assert.equal(estado(), 'aberta');
    await celular('deixa comigo', 'c2'); await s.diz('sim'); assert.deepEqual(await robo(), ['Começou'], 'você respondeu: ele para');
  } finally { s.fechar(); }
});

test('saudação: cliente de Angola recebe a hora de Luanda', (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: new Date('2027-01-02T07:30:00Z') }); // 8h30 em Luanda, madrugada no Brasil
  assert.equal(montarTexto('{saudacao}', { nome: '', telefone: '244923000001' }), 'Bom dia');
  t.mock.timers.setTime(new Date('2027-01-02T18:00:00Z').getTime()); assert.equal(montarTexto('{saudacao}', { nome: '', telefone: '244923000001' }), 'Boa noite');
  const h = new Date().getHours(); assert.equal(montarTexto('{saudacao}', { nome: '', telefone: '5511900000001' }), montarTexto('{saudacao}', { nome: '' }, '', Math.random, h));
});
