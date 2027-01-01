import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import * as real from 'baileys';
import { criarApp } from '../server.mjs';
import { webmParaOgg, duracao } from '../audio.mjs';

const pausa = (ms = 40) => new Promise((r) => setTimeout(r, ms));
async function subir(opcoes = {}) {
  let t = Date.now(), n = 0; const enviados = [], socks = [];
  const lib = { ...real, fetchLatestWaWebVersion: async () => ({ version: [2, 3000, 1], isLatest: true }), downloadMediaMessage: async () => Buffer.from('conteudo'), generateMessageIDV2: () => `M${++n}`,
    makeWASocket: () => { const s = { ev: new EventEmitter(), user: { id: '5547999990000:3@s.whatsapp.net' }, end() {}, logout: async () => {}, onWhatsApp: async (tel) => (tel.endsWith('0000') ? [] : [{ jid: `${tel}@s.whatsapp.net`, exists: true }]),
      sendMessage: async (jid, corpo, o) => { if (s.quebrado) throw new Error('falha'); enviados.push({ jid, corpo, id: o.messageId }); }, signalRepository: { lidMapping: { getPNForLID: async () => null } } }; socks.push(s); return s; } };
  const app = criarApp({ banco: ':memory:', agora: () => t, carregarLib: async () => lib, ...opcoes });
  await new Promise((ok) => app.servidor.listen(0, '127.0.0.1', ok));
  const base = `http://127.0.0.1:${app.servidor.address().port}`; let cookie = '';
  const api = async (m, c, b) => { const r = await fetch(`${base}/api/${c}`, { method: m, headers: { 'content-type': 'application/json', cookie }, body: b ? JSON.stringify(b) : m === 'GET' ? undefined : '{}' }); if (r.headers.get('set-cookie')) cookie = r.headers.get('set-cookie').split(';')[0]; return { codigo: r.status, d: await r.json() }; };
  await api('POST', 'criar-dono', { nome: 'Dono', email: 'd@teste.test', senha: 'senha-de-teste' });
  const id = (await api('POST', 'conexoes', { nome: 'Chip', tipo: 'qr', limite_dia: 2 })).d.id;
  await api('POST', `conexoes/${id}/ligar`);
  const msg = (o) => ({ key: { remoteJid: '244911111111@s.whatsapp.net', id: `E${++n}`, fromMe: false, ...o.key }, pushName: 'Rui', messageTimestamp: Math.floor((o.em ?? t) / 1000), message: o.message ?? { conversation: o.texto } });
  const chega = async (o, type = 'notify') => { socks.at(-1).ev.emit('messages.upsert', { messages: [msg(o)], type }); await pausa(); };
  return { ...app, api, base, id, enviados, socks, chega, passar: (ms) => { t += ms; }, cookie: () => cookie, abrir: () => socks.at(-1).ev.emit('connection.update', { connection: 'open' }), fechar: () => { app.servidor.closeAllConnections(); app.servidor.close(); } };
}

test('QR aparece, conecta e o QR vencido não fica tentando para sempre', async () => {
  const s = await subir();
  try {
    s.socks[0].ev.emit('connection.update', { qr: 'texto-do-qr' });
    const q = (await s.api('GET', `conexoes/${s.id}/qr`)).d;
    assert.equal(q.estado, 'qr'); assert.match(q.qr, /^data:image\/png/);
    assert.ok(!JSON.stringify((await s.api('GET', 'conexoes')).d).includes('texto-do-qr'));
    s.socks[0].ev.emit('connection.update', { connection: 'close', lastDisconnect: { error: { output: { statusCode: 408 } } } });
    assert.match((await s.api('GET', `conexoes/${s.id}/qr`)).d.erro, /venceu/);
    await s.api('POST', `conexoes/${s.id}/ligar`); s.abrir();
    const c = (await s.api('GET', `conexoes/${s.id}/qr`)).d;
    assert.deepEqual([c.estado, c.numero, s.socks.length], ['conectado', '5547999990000', 2]);
  } finally { s.fechar(); }
});

test('recebe texto, mídia e anúncio, ignora grupo, e responde pelo fluxo', async () => {
  const s = await subir();
  try {
    s.abrir();
    await s.api('POST', 'fluxos', { nome: 'F', gatilho: 'primeira', ativo: true, passos: [{ id: 'a', tipo: 'mensagem', texto: 'Oi {nome}' }] });
    await s.chega({ key: { remoteJid: '123-456@g.us' }, texto: 'grupo' });
    assert.equal((await s.api('GET', 'conversas')).d.length, 0);
    await s.chega({ message: { extendedTextMessage: { text: 'vi', contextInfo: { externalAdReply: { sourceType: 'ad', sourceId: '99', title: 'Anúncio B', ctwaClid: 'x' } } } } });
    assert.deepEqual([s.enviados[0].jid, s.enviados[0].corpo.text], ['244911111111@s.whatsapp.net', 'Oi Rui']);
    assert.equal((await s.api('GET', 'campanhas')).d[0].nome, 'Anúncio B');
    await s.chega({ message: { imageMessage: { mimetype: 'image/jpeg', caption: '', fileLength: 8 } } });
    for (let i = 0; i < 40 && (await s.api('GET', 'conversas/1')).d.mensagens.length < 3; i++) await pausa(); // a mídia é baixada e gravada antes
    const v = (await s.api('GET', 'conversas/1')).d.mensagens, img = v.at(-1);
    assert.deepEqual([img.texto, img.mime], ['[imagem]', 'image/jpeg']);
    assert.equal((await fetch(`${s.base}/api/arquivos/${img.arquivo_id}`)).status, 401);
    const r = await fetch(`${s.base}/api/arquivos/${img.arquivo_id}`, { headers: { cookie: s.cookie(), range: 'bytes=0-3' } });
    assert.deepEqual([r.status, await r.text()], [206, 'cont']);
    s.socks[0].ev.emit('messages.update', [{ key: { fromMe: true, id: s.enviados[0].id }, update: { status: 4 } }, { key: { fromMe: true, id: s.enviados[0].id }, update: { status: 3 } }]);
    assert.equal((await s.api('GET', 'conversas/1')).d.mensagens.find((m) => m.direcao === 'saida').status, 'lida');
  } finally { s.fechar(); }
});

test('número oculto vira contato único, celular tira o robô, atrasada não aciona fluxo', async () => {
  const s = await subir();
  try {
    s.abrir();
    await s.chega({ key: { remoteJid: '777888999000111@lid' }, texto: 'oi' });
    await s.chega({ key: { remoteJid: '777888999000111@lid', remoteJidAlt: '244922222222@s.whatsapp.net' }, texto: 'de novo' });
    const c = (await s.api('GET', 'contatos')).d;
    assert.deepEqual([c.length, c[0].telefone], [1, '244922222222']);
    await s.api('POST', 'conversas/1/enviar', { texto: 'x' });
    assert.equal(s.enviados[0].jid, '777888999000111@lid');
    await s.chega({ key: { remoteJid: '777888999000111@lid', remoteJidAlt: '244922222222@s.whatsapp.net', fromMe: true, id: s.enviados[0].id }, texto: 'x' }, 'append');
    assert.equal((await s.api('GET', 'conversas/1')).d.mensagens.length, 3); // o eco do próprio envio não duplica
    await s.api('POST', 'conversas/1/status', { status: 'aberta' });
    await s.chega({ key: { remoteJid: '777888999000111@lid', remoteJidAlt: '244922222222@s.whatsapp.net', fromMe: true }, texto: 'do celular' }, 'append');
    const v = (await s.api('GET', 'conversas/1')).d;
    assert.deepEqual([v.status, v.mensagens.at(-1).origem], ['humano', 'celular']);
    await s.api('POST', 'fluxos', { nome: 'F', gatilho: 'primeira', ativo: true, passos: [{ id: 'a', tipo: 'mensagem', texto: 'Oi' }] });
    const antes = s.enviados.length; await s.chega({ key: { remoteJid: '244933333333@s.whatsapp.net' }, texto: 'velha', em: Date.now() - 3600e3 });
    assert.equal(s.enviados.length, antes);
  } finally { s.fechar(); }
});

test('disparo pelo QR: mídia, limite por dia, sem WhatsApp, restrição e desconexão', async () => {
  const s = await subir();
  try {
    s.abrir();
    const up = await (await fetch(`${s.base}/api/arquivos`, { method: 'POST', headers: { cookie: s.cookie(), 'content-type': 'image/png', 'x-skala': '1', 'x-nome': 'a.png' }, body: 'png' })).json();
    assert.equal((await fetch(`${s.base}/api/arquivos`, { method: 'POST', headers: { cookie: s.cookie(), 'content-type': 'image/svg+xml', 'x-skala': '1' }, body: '<svg/>' })).status, 400);
    await s.api('POST', 'contatos/importar', { consentimento: true, linhas: ['244911110000', '244911110001', '244911110002', '244911110003'].map((telefone) => ({ nome: 'C', telefone })) });
    const d = (await s.api('POST', 'disparos', { nome: 'D', conexao_id: s.id, texto: 'Oi', arquivo_id: up.id, intervalo: 1 })).d.id;
    const ver = async () => (await s.api('GET', 'disparos')).d[0], giro = async () => { s.passar(16e3); await s.motor.girar(); };
    assert.equal((await ver()).intervalo, 15);
    await s.api('PUT', `disparos/${d}`, { status: 'rodando' });
    await giro(); assert.match((await ver()).erro, /não tem WhatsApp/);
    await giro(); assert.deepEqual([s.enviados[0].corpo.caption, s.enviados[0].corpo.image.toString()], ['Oi', 'png']);
    await giro(); assert.equal(s.enviados.length, 1); assert.match((await ver()).aviso, /Limite de 2/);
    s.passar(48 * 3600e3);
    s.socks[0].ev.emit('connection.update', { reachoutTimeLock: { isActive: true } });
    await s.motor.girar(); assert.deepEqual([(await ver()).status, s.enviados.length], ['pausado', 1]); assert.match((await ver()).aviso, /restringiu/);
    s.socks[0].ev.emit('connection.update', { reachoutTimeLock: { isActive: false } });
    await s.api('PUT', `disparos/${d}`, { status: 'rodando' }); await giro(); assert.equal(s.enviados.length, 2);
    await s.api('POST', `conexoes/${s.id}/sair`);
    await giro(); assert.match((await ver()).aviso, /desconectado/); assert.equal(s.enviados.length, 2);
  } finally { s.fechar(); }
});

test('voz: WebM vira OGG com duração certa', () => {
  const el = (id, d) => Buffer.concat([Buffer.from(id, 'hex'), Buffer.from([0x10 | (d.length >> 24), d.length >> 16, d.length >> 8, d.length]), d]);
  const cab = Buffer.alloc(19); cab.write('OpusHead'); cab[8] = 1; cab[9] = 1; cab.writeUInt16LE(312, 10); cab.writeUInt32LE(48000, 12);
  const som = Buffer.concat([Buffer.from([0x78]), Buffer.alloc(300, 7)]); // 20 ms
  const blocos = Array.from({ length: 250 }, () => el('a3', Buffer.concat([Buffer.from([0x81, 0, 0, 0x80]), som])));
  const ogg = webmParaOgg(Buffer.concat([el('1a45dfa3', Buffer.alloc(4)), Buffer.from('18538067' + '01ffffffffffffff', 'hex'), el('1654ae6b', el('ae', el('63a2', cab))), Buffer.from('1f43b675' + '01ffffffffffffff', 'hex'), ...blocos]));
  assert.equal(duracao(som), 960); assert.equal(ogg.subarray(0, 4).toString(), 'OggS');
  assert.equal(ogg.readBigUInt64LE(ogg.lastIndexOf('OggS') + 6), BigInt(312 + 250 * 960));
  assert.throws(() => webmParaOgg(Buffer.from('lixo qualquer aqui')));
});

test('histórico: traz conversas antigas sem acionar robô, CRM nem métricas', async () => {
  const s = await subir();
  try {
    s.abrir();
    await s.api('POST', 'fluxos', { nome: 'F', gatilho: 'primeira', ativo: true, passos: [{ id: 'a', tipo: 'mensagem', texto: 'robô' }] });
    const h = Math.floor(Date.now() / 1000) - 3600, k = (jid, id, fromMe = false) => ({ remoteJid: jid, id, fromMe });
    const lote = { progress: 100, lidPnMappings: [{ lid: '55501@lid', pn: '5547988887777@s.whatsapp.net' }], contacts: [{ id: '55501@lid', name: 'Mãe' }], chats: [{ id: '55501@lid', unreadCount: 2 }],
      messages: [{ key: k('55501@lid', 'H2', true), messageTimestamp: h + 60, message: { conversation: 'oi mãe' } }, { key: k('55501@lid', 'H1'), messageTimestamp: h, message: { conversation: 'filho?' } }, { key: k('1-2@g.us', 'H3'), messageTimestamp: h, message: { conversation: 'grupo' } }, { key: k('244955555555@s.whatsapp.net', 'H4'), pushName: 'Zeca', messageTimestamp: h, message: { audioMessage: { mimetype: 'audio/ogg' } } }] };
    for (let i = 0; i < 2; i++) { s.socks[0].ev.emit('messaging-history.set', lote); await pausa(); } // repetido não duplica
    const l = (await s.api('GET', 'conversas')).d;
    assert.deepEqual(l.map((x) => [x.nome, x.telefone, x.ultima, x.nao_lidas, x.status]), [['Mãe', '5547988887777', 'oi mãe', 2, 'humano'], ['Zeca', '244955555555', '[áudio] veja no celular', 0, 'humano']]);
    assert.deepEqual((await s.api('GET', `conversas/${l[0].id}`)).d.mensagens.map((m) => m.texto), ['filho?', 'oi mãe']);
    await s.chega({ key: { remoteJid: '55501@lid' }, texto: 'cadê você' });
    assert.equal(s.enviados.length, 0);
    assert.equal((await s.api('GET', 'metricas')).d.total.leads, 0);
    const a = (await s.api('GET', 'atendimento')).d; assert.deepEqual([a.total.recebidas, a.esperando.length], [1, 1]);
    await s.chega({ key: { remoteJid: '244955555555@s.whatsapp.net' }, message: { extendedTextMessage: { text: 'vi', contextInfo: { externalAdReply: { sourceType: 'ad', sourceId: '9', title: 'A' } } } } });
    assert.equal(s.enviados.length, 1); assert.equal((await s.api('GET', 'metricas')).d.total.leads, 1);
  } finally { s.fechar(); }
});

test('nomes: agenda vence o perfil, edição manual fica, e vale para contato que chega depois', async () => {
  const s = await subir();
  try {
    s.abrir(); const ev = s.socks[0].ev, nomes = async () => Object.fromEntries((await s.api('GET', 'contatos')).d.map((c) => [c.telefone, c.nome]));
    await s.chega({ key: { remoteJid: '901@lid', remoteJidAlt: '5547911110001@s.whatsapp.net' }, texto: 'oi' });
    assert.equal((await nomes())['5547911110001'], 'Rui');
    ev.emit('contacts.upsert', [{ id: '5547911110001@s.whatsapp.net', lid: '901@lid', name: 'Rui Oficina' }, { id: '5547911110002@s.whatsapp.net', lid: '902@lid', name: 'Tia Lu' }]);
    ev.emit('contacts.update', [{ id: '901@lid', notify: 'apelido' }]);
    assert.equal((await nomes())['5547911110001'], 'Rui Oficina');
    await s.chega({ key: { remoteJid: '902@lid', remoteJidAlt: '5547911110002@s.whatsapp.net' }, texto: 'oi' });
    assert.equal((await nomes())['5547911110002'], 'Tia Lu');
    await s.api('PUT', 'contatos/1', { nome: 'Rui VIP' }); ev.emit('contacts.upsert', [{ id: '5547911110001@s.whatsapp.net', name: 'Outro' }]);
    assert.equal((await nomes())['5547911110001'], 'Rui VIP');
  } finally { s.fechar(); }
});

test('foto: busca uma vez, guarda, aceita quem não tem e recusa endereço estranho', async () => {
  const baixados = [];
  const s = await subir({ buscar: async (u) => { baixados.push(u); return { ok: true, arrayBuffer: async () => Buffer.from([0xff, 0xd8, 1, 2]) }; } });
  try {
    s.abrir(); const urls = { 1: 'https://pps.whatsapp.net/a.jpg', 2: null, 3: 'https://exemplo.test/x.jpg' };
    s.socks[0].profilePictureUrl = async (jid) => { const n = jid[12]; if (n === '2') throw Object.assign(new Error('item-not-found'), { data: 404 }); return urls[n]; };
    for (const n of [1, 2, 3]) await s.chega({ key: { remoteJid: `554791111000${n}@s.whatsapp.net` }, texto: 'oi' });
    await s.api('POST', 'fotos', { ids: [1, 2, 3] }); await pausa(1500);
    const c = (await s.api('GET', 'contatos')).d.sort((a, b) => a.id - b.id);
    assert.deepEqual(c.map((x) => [!!x.foto, !!x.foto_em]), [[true, true], [false, true], [false, false]]);
    const r = await fetch(`${s.base}/api/arquivos/${c[0].foto}`, { headers: { cookie: s.cookie() } });
    assert.equal(r.headers.get('content-type'), 'image/jpeg');
    await s.api('POST', 'fotos', { ids: [1, 2] }); await pausa(100); assert.deepEqual(baixados, ['https://pps.whatsapp.net/a.jpg']);
  } finally { s.fechar(); }
});

test('fluxo do quadro pelo QR: figurinha vai como figurinha e a chave Pix leva o botão de copiar', async () => {
  const s = await subir();
  try {
    s.abrir(); const f = await fetch(`${s.base}/api/arquivos`, { method: 'POST', headers: { 'content-type': 'image/webp', 'x-nome': 'oi.webp', 'x-skala': '1', cookie: s.cookie() }, body: Buffer.from('RIFF0000WEBP') }), { id } = await f.json();
    const passos = [{ id: 'f', tipo: 'figurinha', arquivo_id: id, prox: 'k' }, { id: 'x', tipo: 'fim', prox: '' }, { id: 'k', tipo: 'chave', texto: 'Segue', chave: 'pix@loja.test', prox: 'x' }];
    assert.equal((await s.api('POST', 'fluxos', { nome: 'Q', gatilho: 'palavra', palavras: 'quero', ativo: true, passos })).codigo, 200);
    await s.chega({ texto: 'quero' }); const c = s.enviados.map((x) => x.corpo); assert.equal(c.length, 3); assert.ok(Buffer.isBuffer(c[0].sticker)); assert.equal(c[0].mimetype, 'image/webp'); assert.equal(c[0].caption, undefined);
    assert.deepEqual(c[1].interactive, { body: 'Segue', nativeFlow: { buttons: [{ type: 'cta_copy', text: 'Copiar chave Pix', code: 'pix@loja.test' }] } }); assert.deepEqual(c[2], { text: 'pix@loja.test' });
  } finally { s.fechar(); }
});

test('Pix com botão de copiar: cartão no celular, botão no computador, código em texto depois e plano B', async () => {
  const codigo = '00020126580014br.gov.bcb.pix0136b76aa9c2-2ec4-4110-954e-ebfe34f05b61520400005303986540519.905802BR5912TESTE6009Sao Paulo62240520mpqrinter6304C3C0'; let n = 0, pedido = null;
  const s = await subir({ chavePix: () => 'APP_USR-x', buscar: async (u, o = {}) => { const b = o.body && JSON.parse(o.body); if (b?.external_reference) pedido = b; return { ok: true, status: 200, headers: new Headers(), json: async () => ({ id: `ORD0000000${++n}`, status: 'action_required', external_reference: pedido?.external_reference, total_amount: pedido?.total_amount, transactions: { payments: [{ payment_method: { qr_code: codigo } }] } }) }; } });
  try {
    s.abrir(); await s.chega({ texto: 'oi' }); s.db.exec("INSERT INTO produtos(nome,preco,moeda) VALUES('Solyn',1990,'BRL')"); const v = (await s.api('GET', 'conversas')).d[0].id;
    const r = await s.api('POST', `conversas/${v}/cobrar`, { produto_id: 1, texto: 'Prontinho, Rui! Para pagar: {link}', email: 'rui@example.com' }); assert.equal(r.codigo, 200, JSON.stringify(r.d));
    const [a, b] = s.enviados.slice(-2).map((x) => x.corpo); assert.deepEqual(a.interactive.nativeFlow.buttons, [{ type: 'cta_copy', text: 'Copiar código Pix', code: codigo }]); assert.match(a.interactive.body, /^Prontinho, Rui! Para pagar: 📦 \*Solyn\*/); assert.deepEqual(b, { text: codigo });
    // confere com a biblioteca de verdade o que cada aparelho recebe
    const m = await real.generateWAMessageContent(a, { upload: async () => ({}) });
    const cel = JSON.stringify(real.patchInteractiveMessageForDevice(m, '5511999990000@s.whatsapp.net')), web = JSON.stringify(real.patchInteractiveMessageForDevice(m, '5511999990000:7@s.whatsapp.net'));
    assert.match(cel, /limited_time_offer/); assert.ok(cel.includes(codigo) && cel.includes('Copiar código Pix')); assert.match(web, /cta_copy/); assert.doesNotMatch(web, /limited_time_offer/); assert.ok(web.includes(codigo)); assert.ok(real.getBizNodeForMessage(m));
    // se o cartão falhar, vai o texto
    const sock = s.socks.at(-1), manda = sock.sendMessage; sock.sendMessage = async (j, c, o) => { if (c.interactive) throw new Error('não montou'); return manda(j, c, o); };
    await s.api('POST', `conversas/${v}/cobrar`, { produto_id: 1, texto: 'De novo: {link}' }); const [c, d] = s.enviados.slice(-2).map((x) => x.corpo); assert.match(c.text, /^De novo: 📦/); assert.deepEqual(d, { text: codigo });
  } finally { s.fechar(); }
});

test('plano: para no limite de conexões, e o simulador não conta', async () => {
  const s = await subir({ maxConexoes: 2 }); // subir já cria a primeira
  try {
    const nova = (tipo, nome = 'Outro') => s.api('POST', 'conexoes', { nome, tipo });
    assert.ok((await nova('cloud')).d.id); const r = await nova('qr'); assert.equal(r.d.id, undefined); assert.match(JSON.stringify(r), /até 2 conexões.*comercial/);
    assert.ok((await nova('simulador')).d.id); assert.equal((await s.api('GET', 'config')).d.max_conexoes, 2);
    assert.ok((await s.api('PUT', `conexoes/${s.id}`, { nome: 'Chip novo' })).d.id, 'editar continua valendo no limite');
    await s.api('DELETE', `conexoes/${s.id}`); assert.ok((await nova('qr')).d.id, 'apagou uma, abriu vaga');
  } finally { s.fechar(); }
  const livre = await subir(); try { for (let i = 0; i < 12; i++) assert.ok((await livre.api('POST', 'conexoes', { nome: `C${i}`, tipo: 'qr' })).d.id); } finally { livre.fechar(); }
});
