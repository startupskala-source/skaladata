import test from 'node:test';
import assert from 'node:assert/strict';
import { criarApp } from '../server.mjs';
import { criarMotor, casa } from '../motor.mjs';

async function subir() {
  let t = Date.now(); const app = criarApp({ banco: ':memory:', agora: () => t }); await new Promise((ok) => app.servidor.listen(0, '127.0.0.1', ok));
  const base = `http://127.0.0.1:${app.servidor.address().port}`; let ck = '';
  const api = async (m, c, b) => { const r = await fetch(`${base}/api/${c}`, { method: m, headers: { 'content-type': 'application/json', cookie: ck }, body: b ? JSON.stringify(b) : m === 'GET' ? undefined : '{}' }); if (r.headers.get('set-cookie')) ck = r.headers.get('set-cookie').split(';')[0]; return { codigo: r.status, d: await r.json() }; };
  await api('POST', 'criar-dono', { nome: 'D', email: 'd@t.test', senha: 'senha-de-teste' });
  const arq = async (mime, nome) => (await (await fetch(`${base}/api/arquivos`, { method: 'POST', headers: { 'content-type': mime, 'x-skala': '1', 'x-nome': nome, cookie: ck }, body: Buffer.from('conteudo') })).json()).id;
  const v = (await api('POST', 'simular', { telefone: '5511900000001', texto: 'oi', nome: 'Ana Souza' })).d.conversa;
  return { ...app, api, arq, v, relogio: () => t, passar: async (s) => { t += s * 1000; await app.motor.girar(); }, saiu: async (c = v) => (await api('GET', `conversas/${c}`)).d.mensagens.filter((m) => m.direcao === 'saida').map((m) => [m.texto, m.mime]), fechar: () => { app.servidor.closeAllConnections(); app.servidor.close(); } };
}

test('item vai num clique, com nome no texto, e o tipo do arquivo é conferido', async () => {
  const s = await subir();
  try {
    const voz = await s.arq('audio/ogg', 'voz.ogg'), foto = await s.arq('image/png', 'f.png'), mp3 = await s.arq('audio/mpeg', 'm.mp3');
    const a = await s.api('POST', 'itens', { tipo: 'audio', nome: 'Abertura', arquivo_id: voz, voz: true, segundos: 7.4 }), f = await s.api('POST', 'itens', { tipo: 'midia', nome: 'Capa', arquivo_id: foto, texto: 'Olha, {nome}', unica: true });
    assert.equal((await s.api('POST', 'itens', { tipo: 'audio', nome: 'x', arquivo_id: foto })).codigo, 400); assert.equal((await s.api('POST', 'itens', { tipo: 'midia', nome: 'x', arquivo_id: voz })).codigo, 400); assert.equal((await s.api('POST', 'itens', { tipo: 'audio', nome: 'x' })).codigo, 400);
    await s.api('POST', 'itens', { tipo: 'audio', nome: 'MP3', arquivo_id: mp3, voz: true }); const l = (await s.api('GET', 'itens')).d; assert.deepEqual(l.map((x) => [x.nome, x.voz, x.unica, x.segundos, x.mime]), [['Abertura', 1, 0, 7, 'audio/ogg'], ['Capa', 0, 1, 0, 'image/png'], ['MP3', 0, 0, 0, 'audio/mpeg']]);
    assert.equal((await s.api('POST', `conversas/${s.v}/item`, { ref: `i${a.d.id}` })).codigo, 200); await s.api('POST', `conversas/${s.v}/item`, { ref: `i${f.d.id}` });
    assert.deepEqual(await s.saiu(), [['[áudio]', 'audio/ogg'], ['Olha, Ana', 'image/png']]); for (const ref of ['i999', 'x1', '', null]) assert.equal((await s.api('POST', `conversas/${s.v}/item`, { ref })).codigo, 400);
  } finally { s.fechar(); }
});

test('funil manda em ordem, respeita a espera, para na hora e não deixa apagar item em uso', async () => {
  const s = await subir();
  try {
    const voz = await s.arq('audio/ogg', 'voz.ogg'), a = (await s.api('POST', 'itens', { tipo: 'audio', nome: 'A', arquivo_id: voz, voz: true })).d.id, m = (await s.api('POST', 'respostas', { atalho: 'Oferta', texto: 'Custa 19,90, {nome}' })).d.id;
    const passos = [{ id: 'a', tipo: 'item', ref: `i${a}`, antes: 8 }, { id: 'b', tipo: 'item', ref: `r${m}`, antes: 40 }], f = (await s.api('POST', 'fluxos', { nome: 'Funil', funil: true, gatilho: 'manual', passos })).d.id;
    assert.equal((await s.api('POST', 'fluxos', { nome: 'x', funil: true, passos: [{ id: 'a', tipo: 'humano' }] })).codigo, 400); assert.equal((await s.api('PUT', `fluxos/${f}`, { passos: [{ id: 'a', tipo: 'fim' }] })).codigo, 400);
    await s.api('POST', `conversas/${s.v}/fluxo`, { fluxo_id: f }); assert.deepEqual(await s.saiu(), []); await s.passar(7); assert.deepEqual(await s.saiu(), []); await s.passar(1); assert.equal((await s.saiu()).length, 1);
    await s.passar(24); await s.passar(1); assert.equal((await s.saiu()).length, 1); await s.passar(15); assert.deepEqual((await s.saiu()).at(-1), ['Custa 19,90, Ana', null]);
    await s.api('POST', `conversas/${s.v}/fluxo`, { fluxo_id: f }); await s.passar(9); await s.api('POST', `conversas/${s.v}/parar`); await s.passar(500); assert.equal((await s.saiu()).length, 3);
    const x = await s.api('DELETE', `itens/${a}`); assert.equal(x.codigo, 400); assert.match(x.d.erro, /Funil/); assert.equal((await s.api('DELETE', `respostas/${m}`)).codigo, 400);
    await s.api('DELETE', `fluxos/${f}`); assert.equal((await s.api('DELETE', `itens/${a}`)).codigo, 200);
  } finally { s.fechar(); }
});

test('funil e item agendados saem na hora marcada', async () => {
  const s = await subir();
  try {
    const m = (await s.api('POST', 'respostas', { atalho: 'Oi', texto: 'Oi, {nome}' })).d.id, f = (await s.api('POST', 'fluxos', { nome: 'F', funil: true, passos: [{ id: 'a', tipo: 'item', ref: `r${m}` }] })).d.id;
    assert.equal((await s.api('POST', 'agendadas', { conversa_id: s.v, ref: `r${m}`, quando: s.relogio() + 60e3 })).codigo, 200); assert.equal((await s.api('POST', 'agendadas', { conversa_id: s.v, fluxo_id: f, quando: s.relogio() + 120e3 })).codigo, 200); assert.equal((await s.api('POST', 'agendadas', { conversa_id: s.v, ref: 'i77', quando: s.relogio() + 60e3 })).codigo, 400);
    assert.deepEqual((await s.api('GET', 'agendadas')).d.map((a) => a.texto), ['Biblioteca: Oi', 'Funil: F']); await s.passar(61); assert.equal((await s.saiu()).length, 1); await s.passar(61); await s.passar(1); assert.deepEqual(await s.saiu(), [['Oi, Ana', null], ['Oi, Ana', null]]); assert.equal((await s.api('GET', 'agendadas')).d.length, 0);
  } finally { s.fechar(); }
});

test('gatilho: contém, igual e começa com, e a espera para começar', async () => {
  assert.ok(casa('contem', 'Eu QUERO, sim', ['quero'])); assert.ok(!casa('igual', 'eu quero', ['quero'])); assert.ok(casa('igual', 'Quero!', ['quero'])); assert.ok(casa('comeca', 'quero o app', ['quero'])); assert.ok(!casa('comeca', 'queroo', ['quero'])); assert.ok(!casa('igual', '!!!', ['?']));
  const s = await subir();
  try {
    const m = (await s.api('POST', 'respostas', { atalho: 'P', texto: 'Preço' })).d.id; assert.equal((await s.api('POST', 'fluxos', { nome: 'x', regra: 'qualquer' })).codigo, 400);
    await s.api('POST', 'fluxos', { nome: 'F', funil: true, gatilho: 'palavra', palavras: 'preço', regra: 'igual', atraso: 30, ativo: true, uma_vez: false, passos: [{ id: 'a', tipo: 'item', ref: `r${m}` }] });
    const diz = (texto) => s.api('POST', 'simular', { telefone: '5511900000001', texto, nome: 'Ana' }); await diz('qual o preço?'); await s.passar(60); assert.equal((await s.saiu()).length, 0); await diz('Preço?'); await s.passar(10); assert.equal((await s.saiu()).length, 0); await s.passar(21); assert.equal((await s.saiu()).length, 1);
  } finally { s.fechar(); }
});

test('mostra "gravando" para voz e "digitando" para texto só no fim da espera, e passa o jeito de enviar', async () => {
  const s = await subir(); let t = s.relogio(); const sinais = [], envios = [];
  const canal = { estado: () => ({ estado: 'conectado' }), novoId: async () => 'E' + Math.random(), presenca: async (...a) => { sinais.push([a[2], Math.round((t - s.relogio()) / 1000)]); if (sinais.length === 2) throw new Error('caiu'); }, enviar: async (_, x) => { envios.push([x.texto, x.midia?.mime, x.midia?.voz, x.midia?.unica]); return { jid: '5511@s' }; } };
  try {
    s.db.exec("UPDATE conexoes SET tipo='qr'; INSERT INTO arquivos VALUES('11111111-1111-1111-1111-111111111111','v.ogg','audio/ogg',1,1); INSERT INTO itens(id,tipo,nome,arquivo_id,voz,unica) VALUES(1,'audio','A','11111111-1111-1111-1111-111111111111',1,1); INSERT INTO respostas(id,atalho,texto) VALUES(1,'B','Oi')");
    s.db.prepare("INSERT INTO fluxos(id,nome,funil,passos) VALUES(1,'F',1,?)").run(JSON.stringify([{ id: 'a', tipo: 'item', ref: 'i1', antes: 30 }, { id: 'b', tipo: 'item', ref: 'r1', antes: 5 }, { id: 'x', tipo: 'item', ref: 'i99' }, { id: 'c', tipo: 'item', ref: 'r1', antes: 5, quieto: true }]));
    const m = criarMotor(s.db, { agora: () => t, canal, lerArquivo: () => ({ mime: 'audio/ogg', dados: Buffer.from('x') }) }); await m.iniciarFluxo(1, s.v); for (let i = 0; i < 60; i++) { t += 1000; await m.girar(); }
    assert.deepEqual(sinais, [['recording', 15], ['composing', 30]]); assert.deepEqual(envios, [['', 'audio/ogg', true, true], ['Oi', undefined, undefined, undefined], ['Oi', undefined, undefined, undefined]]);
  } finally { s.fechar(); }
});
