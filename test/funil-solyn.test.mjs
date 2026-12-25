import test from 'node:test';
import assert from 'node:assert/strict';
import { criarApp } from '../server.mjs';
import { instalar } from '../base-x1.mjs';
import { objecoes, funilSolyn } from '../funil-solyn.mjs';

async function subir() {
  let t = Date.now(), n = 0; const app = criarApp({ banco: ':memory:', agora: () => t, chaves: () => ({ id: 'I', segredo: 'S' }), buscar: async () => ({ ok: true, status: 200, json: async () => ({}) }) });
  await new Promise((ok) => app.servidor.listen(0, '127.0.0.1', ok)); const base = `http://127.0.0.1:${app.servidor.address().port}`; let ck = '';
  const api = async (m, c, b) => { const r = await fetch(`${base}/api/${c}`, { method: m, headers: { 'content-type': 'application/json', cookie: ck }, body: b ? JSON.stringify(b) : m === 'GET' ? undefined : '{}' }); if (r.headers.get('set-cookie')) ck = r.headers.get('set-cookie').split(';')[0]; const d = await r.json(); assert.ok(r.ok, JSON.stringify(d)); return d; };
  await api('POST', 'criar-dono', { nome: 'D', email: 'd@t.test', senha: 'senha-de-teste' }); app.db.exec("INSERT INTO produtos(nome,preco,moeda,pag_oferta) VALUES('Solyn',1990,'BRL','ofsol01')"); instalar(app.db);
  const f = (await api('GET', 'fluxos')).find((x) => x.nome === 'Funil do Solyn'); await api('PUT', `fluxos/${f.id}`, { nome: f.nome, gatilho: f.gatilho, palavras: f.palavras, uma_vez: f.uma_vez, conexao_id: null, passos: f.passos, ativo: true });
  const andar = async () => { for (let i = 0; i < 8; i++) { t += 1e4; await app.motor.girar(); } };
  // conversa inteira de um cliente novo: devolve a última mensagem do robô e a situação
  const conversar = async (...falas) => { const telefone = `55119${String(10000000 + ++n)}`; let v; for (const texto of ['oi, quero saber do solyn', ...falas]) { v = (await api('POST', 'simular', { telefone, texto, nome: 'Cauê Lima' })).conversa; await andar(); } const c = await api('GET', `conversas/${v}`), l = c.mensagens.filter((m) => m.direcao === 'saida').map((m) => m.texto); return { l, fim: l.at(-1), situacao: c.status }; };
  return { ...app, api, conversar, passar: async (min) => { t += min * 6e4; await andar(); }, fechar: () => { app.servidor.closeAllConnections(); app.servidor.close(); } };
}
const com = (nome, f) => test(nome, async () => { const s = await subir(); try { await f(s); } finally { s.fechar(); } });
const texto = Object.fromEntries(objecoes.map(([id, , , r]) => [id, r]));

test('toda ligação do funil existe e nenhuma resposta promete demais', () => {
  const p = funilSolyn({ produto_id: 1, etapa: () => 1, video: 'x' }), ids = new Set(p.map((x) => x.id)); assert.equal(ids.size, p.length); assert.ok(p.length <= 150);
  for (const x of p) for (const k of ['entao', 'senao', 'semresposta']) if (x[k]) assert.ok(ids.has(x[k]), `${x.id}.${k}`);
  for (const x of p) assert.doesNotMatch(x.texto ?? '', /todas as músicas|qualquer música|100%|garantido|melhor que|nunca (vai )?par/i);
});

com('Cauê faz as perguntas difíceis e cada uma recebe a resposta certa', async (s) => {
  const casos = [['isso aí não é golpe não?', 'seguro'], ['por que não tá na Play Store?', 'seguro'], ['mas eu já tenho spotify', 'gratis'], ['no youtube é de graça né', 'gratis'], ['isso não é o opentune?', 'aberto'], ['tem propaganda?', 'anuncio'], ['toca com a tela apagada?', 'fundo'], ['funciona sem internet?', 'internet'], ['gasta dados?', 'internet'],
    ['e se parar de funcionar?', 'vitalicio'], ['tem mensalidade?', 'vitalicio'], ['vai pegar meus dados?', 'conta'], ['é difícil de instalar?', 'instalar'], ['e se eu não gostar?', 'garantia'], ['aceita cartão?', 'cartao'], ['achei caro', 'caro'], ['tem desconto?', 'caro'], ['quanto é mesmo?', 'preco'], ['como funciona?', 'faz']];
  for (const [fala, id] of casos) { const r = await s.conversar('sim', '1', fala); assert.equal(r.fim, texto[id], `${fala} -> ${r.fim}`); }
});

com('objeção, outra objeção e compra: volta para a venda e gera a cobrança', async (s) => {
  const r = await s.conversar('é samsung', 'na academia', 'tem cara de golpe', 'e já tenho spotify', 'achei caro', 'tá bom, pode mandar'); assert.ok(r.l.some((x) => x.includes('ofsol01'))); assert.match(r.l.find((x) => x.includes('ofsol01')), /só para \*Android\*/); assert.match(r.fim, /na hora de pagar/); assert.equal((await s.api('GET', 'vendas')).length, 1);
  const ok = await s.conversar('sim', '3', 'cara, gostei, quero', 'beleza'); assert.match(ok.fim, /eu te aviso aqui/); await s.passar(61);
});

com('não vende para iPhone, confere música com uma pessoa, respeita o "não" e o "depois"', async (s) => {
  assert.match((await s.conversar('to com um chaomi')).fim, /quando você mais ouve/); assert.match((await s.conversar('é iphone 13')).fim, /só em Android/); assert.match((await s.conversar('não', 'um iphone')).fim, /só em Android/);
  const m = await s.conversar('sim', '4', 'tem sertanejo?', 'Evidências'); assert.match(m.fim, /conferir no app/); assert.equal(m.situacao, 'humano');
  assert.equal((await s.conversar('sim', '1', 'não quero', '2')).fim, texto.seguro); assert.equal((await s.conversar('sim', '1', 'não', 'o valor')).fim, texto.caro); assert.match((await s.conversar('sim', '1', 'não', 'não é pra mim')).fim, /Obrigado pela sinceridade/);
  assert.match((await s.conversar('sim', '1', 'só quando eu receber')).fim, /sem pressa/); const h = await s.conversar('sim', '1', 'meu cachorro comeu o carregador'); assert.match(h.fim, /uma pessoa te responda/); assert.equal(h.situacao, 'humano');
  assert.equal((await s.api('GET', 'vendas')).length, 0);
});
