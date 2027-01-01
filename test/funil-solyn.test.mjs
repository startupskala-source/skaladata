import test from 'node:test';
import assert from 'node:assert/strict';
import { criarApp } from '../server.mjs';
import { entregas, fluxos, instalar } from '../base-x1.mjs';
import { objecoes, funilSolyn } from '../funil-solyn.mjs';
import { ligarAudios, roteiros } from '../audios-solyn.mjs';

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
  for (const [palavras, passo] of p.find((x) => x.id === 'pagar').desvios) assert.ok(palavras && ids.has(passo), passo);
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
  const m = await s.conversar('sim', '4', 'tem sertanejo?', 'Evidências'); assert.match(m.fim, /suporte\*, que confere essa música/); assert.equal(m.situacao, 'humano');
  assert.equal((await s.conversar('sim', '1', 'não quero', '2')).fim, texto.seguro); assert.equal((await s.conversar('sim', '1', 'não', 'o valor')).fim, texto.caro); assert.match((await s.conversar('sim', '1', 'não', 'não é pra mim')).fim, /Obrigado pela sinceridade/);
  assert.match((await s.conversar('sim', '1', 'só quando eu receber')).fim, /sem pressa/); const h = await s.conversar('sim', '1', 'meu cachorro comeu o carregador'); assert.match(h.fim, /suporte\* te responda/); assert.equal(h.situacao, 'humano');
  assert.equal((await s.api('GET', 'vendas')).length, 0);
});

com('áudio da Biblioteca entra no lugar do texto; o que falta continua escrito; funil editado à mão não é trocado', async (s) => {
  const item = (nome, tipo = 'audio') => { const arq = crypto.randomUUID(); s.db.prepare('INSERT INTO arquivos(id,nome,mime,tamanho,criado) VALUES(?,?,?,1,1)').run(arq, 'a.ogg', 'audio/ogg'); s.db.prepare('INSERT INTO itens(tipo,nome,arquivo_id,voz,segundos) VALUES(?,?,?,1,9)').run(tipo, nome, arq); return arq; };
  const passos = () => JSON.parse(s.db.prepare("SELECT passos FROM fluxos WHERE nome='Funil do Solyn'").get().passos), original = JSON.stringify(passos());
  for (const n of ['Solyn 1 - Abertura', 'Solyn 2 - Trabalho', 'Solyn 8 - Confiança']) item(n); item('Solyn depoimento da Ana', 'midia');
  const r = ligarAudios(s.db); assert.deepEqual(r.ligados, ['abre', 'm1', 'seguro', 'depoimento']); assert.equal(r.faltam.length, roteiros.length - 3); assert.deepEqual(ligarAudios(s.db), r);
  const p = passos(), ids = new Set(p.map((x) => x.id)); assert.equal(ids.size, p.length); assert.ok(p.length <= 150); for (const x of p) for (const k of ['entao', 'senao', 'semresposta']) if (x[k]) assert.ok(ids.has(x[k]), `${x.id}.${k}`);
  assert.equal(p.find((x) => x.id === 'm1').tipo, 'item'); assert.equal(p.find((x) => x.id === 'm2').tipo, 'mensagem'); assert.ok(p.findIndex((x) => x.id === 'som_depoimento') < p.findIndex((x) => x.id === 'oferta'));
  s.db.exec('DELETE FROM itens'); ligarAudios(s.db); assert.equal(JSON.stringify(passos()), original); // tirou os áudios: volta tudo para texto
  p[1].texto = 'x'; s.db.prepare("UPDATE fluxos SET passos=? WHERE nome='Funil do Solyn'").run(JSON.stringify(p)); assert.throws(() => ligarAudios(s.db), /editado à mão/);
});

test('toda passagem para uma pessoa avisa que é o suporte', () => {
  const ids = { solyn: 1, colmeia: 2, arqSolyn: 'a', arqColmeia: 'b', etapa: () => 1, tagDepoimento: 1 };
  for (const f of [...fluxos(ids), ...entregas(ids)]) f.passos.forEach((p, i) => { if (p.tipo !== 'humano' || f.passos[i - 1].id === 'valeu') return; assert.match(f.passos[i - 1].texto ?? '', /\*suporte\*/, `${f.nome} ${p.id}`); });
});

test('depois da compra: 3 dias, pede opinião e só marca quem autorizou', async () => {
  const s = await subir(); try {
    s.db.exec("INSERT INTO arquivos(id,nome,mime,tamanho,criado) VALUES('3ec279f9-2361-4140-b78a-fc5898a5acda','Solyn.apk','application/octet-stream',1,1);INSERT INTO entregaveis(titulo,slug,conteudo,publicado,arquivo_id) VALUES('S','s','x',1,'3ec279f9-2361-4140-b78a-fc5898a5acda');UPDATE produtos SET entregavel_id=1"); instalar(s.db);
    const f = s.db.prepare("SELECT * FROM fluxos WHERE nome='Entrega do Solyn'").get(), passos = JSON.parse(f.passos).filter((p) => p.tipo !== 'midia'), ids = new Set(passos.map((p) => p.id)); for (const x of passos) for (const k of ['entao', 'senao', 'semresposta']) if (x[k]) assert.ok(ids.has(x[k]), `${x.id}.${k}`);
    s.db.prepare("UPDATE fluxos SET ativo=1,gatilho='palavra',palavras='paguei agora',passos=? WHERE id=?").run(JSON.stringify(passos), f.id); let n = 0;
    const falar = async (...l) => { await s.api('POST', 'entrar', { email: 'd@t.test', senha: 'senha-de-teste' }); const telefone = `55218${10000000 + ++n}`; let v; const ouve = async (texto) => { v = (await s.api('POST', 'simular', { telefone, texto, nome: 'Bia Reis' })).conversa; await s.passar(1); }; await ouve('paguei agora'); await s.passar(31); await ouve(l[0]); await s.passar(3 * 24 * 60 + 1); for (const t of l.slice(1)) await ouve(t); const c = await s.api('GET', `conversas/${v}`), out = c.mensagens.filter((m) => m.direcao === 'saida').map((m) => m.texto); return { out, fim: out.at(-1), tags: s.db.prepare('SELECT COUNT(*) n FROM contato_etiquetas t JOIN conversas v ON v.contato_id=t.contato_id WHERE v.id=?').get(v).n, situacao: c.status }; };
    const a = await falar('consegui', 'to amando, uso todo dia', '1'); assert.match(a.fim, /Valeu demais/); assert.equal(a.tags, 1); assert.equal(a.situacao, 'humano');
    const b = await falar('sim', 'gostei', 'prefiro que não'); assert.match(b.fim, /só entre a gente/); assert.equal(b.tags, 0);
    const c = await falar('sim', 'parou de tocar'); assert.match(c.fim, /Quero resolver isso/); assert.equal(c.tags, 0); assert.ok(!c.out.some((x) => /mostrar a sua opinião/.test(x)));
    const d = await falar('não consegui'); assert.equal(d.situacao, 'humano'); assert.match(d.fim, /passar para o nosso \*suporte/); assert.match(c.fim, /\*suporte/);
  } finally { s.fechar(); }
});
