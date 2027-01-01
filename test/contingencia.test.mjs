import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { mkdtempSync, existsSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import * as real from 'baileys';
import { criarApp } from '../server.mjs';
const pausa = (ms = 30) => new Promise((r) => setTimeout(r, ms));

async function subir() {
  let t = Date.now(), n = 0; const enviados = [], socks = {}, pasta = mkdtempSync(join(tmpdir(), 'ctg-')); let criando = 0;
  const lib = { ...real, fetchLatestWaWebVersion: async () => ({ version: [2, 3000, 1], isLatest: true }), generateMessageIDV2: () => `M${++n}`, useMultiFileAuthState: async (d) => { writeFileSync(join(d, 'creds.json'), '{"me":{}}'); return { state: {}, saveCreds() {} }; },
    makeWASocket: () => { const k = criando, s = { ev: new EventEmitter(), user: { id: `55479999900${k}0:3@s.whatsapp.net` }, end() {}, logout: async () => {}, onWhatsApp: async (x) => [{ jid: `${x}@s.whatsapp.net`, exists: true }], sendPresenceUpdate: async () => {}, sendMessage: async (jid, corpo) => { enviados.push({ por: k, jid, texto: corpo.text }); }, signalRepository: { lidMapping: { getPNForLID: async () => null } } }; socks[k] = s; return s; } };
  const app = criarApp({ banco: join(pasta, 'b.db'), agora: () => t, carregarLib: async () => lib }); await new Promise((ok) => app.servidor.listen(0, '127.0.0.1', ok)); const base = `http://127.0.0.1:${app.servidor.address().port}`; let ck = '';
  const api = async (m, c, b) => { const r = await fetch(`${base}/api/${c}`, { method: m, headers: { 'content-type': 'application/json', cookie: ck }, body: b ? JSON.stringify(b) : m === 'GET' ? undefined : '{}' }); if (r.headers.get('set-cookie')) ck = r.headers.get('set-cookie').split(';')[0]; return r.json(); };
  await api('POST', 'criar-dono', { nome: 'D', email: 'd@t.test', senha: 'senha-de-teste' });
  const conectar = async (id) => { criando = id; await api('POST', `conexoes/${id}/ligar`); await pausa(); socks[id].ev.emit('connection.update', { connection: 'open' }); };
  const cair = (id, codigo) => socks[id].ev.emit('connection.update', { connection: 'close', lastDisconnect: { error: { output: { statusCode: codigo } } } });
  const passar = (s) => { for (let i = 0; i < s; i += 10) { t += 1e4; app.contingencia.girar(); } };
  const chega = async (id, tel, texto) => { socks[id].ev.emit('messages.upsert', { type: 'notify', messages: [{ key: { remoteJid: `${tel}@s.whatsapp.net`, id: `E${++n}`, fromMe: false }, pushName: 'Rui', messageTimestamp: Math.floor(t / 1000), message: { conversation: texto } }] }); await pausa(); };
  return { ...app, api, base, pasta, enviados, conectar, cair, passar, chega, pular: (ms) => { t += ms; }, fechar: () => { app.servidor.closeAllConnections(); app.servidor.close(); } };
}
const dois = async (s) => { const a = (await s.api('POST', 'conexoes', { nome: 'Principal', tipo: 'qr' })).id, b = (await s.api('POST', 'conexoes', { nome: 'Reserva', tipo: 'qr' })).id; await s.conectar(a); await s.conectar(b); s.passar(10); return [a, b]; };

test('queda: reserva assume fluxo e link, avisa o dono, e tudo volta quando o principal volta', async () => {
  const s = await subir();
  try {
    const [a, b] = await dois(s); assert.match((await s.api('POST', 'contingencia/reserva', { conexao_id: a, reserva_id: a })).erro, /outro/); await s.api('POST', 'contingencia/reserva', { conexao_id: a, reserva_id: b });
    await s.api('POST', 'avisos', { numero: '5547988887777', conexao: a, eventos: 'venda.aprovada' });
    assert.ok((await s.api('POST', 'fluxos', { nome: 'F', gatilho: 'palavra', palavras: 'quero', ativo: true, uma_vez: true, conexao_id: a, passos: [{ id: 'x', tipo: 'pergunta', texto: 'Oi do fluxo', prox: '' }] })).id);
    await s.api('POST', 'links', { nome: 'L', slug: 'oferta', numero: `55479999900${a}0`, texto: 'oi' }); const destino = async () => (await (await fetch(`${s.base}/l/oferta`, { headers: { 'user-agent': 'Mozilla/5.0' } })).text()).match(/wa\.me\/(\d+)/)[1];
    assert.equal(await destino(), `55479999900${a}0`); await s.chega(a, '5511911112222', 'quero'); assert.equal(s.enviados.at(-1).texto, 'Oi do fluxo'); await s.chega(b, '5511933334444', 'quero'); assert.equal(s.enviados.length, 1, 'com o principal no ar, a reserva não roda o fluxo dele');
    s.cair(a, 428); s.passar(60); assert.equal((await s.api('GET', 'contingencia')).quedas.length, 0, 'queda curta não conta'); s.passar(90);
    let e = await s.api('GET', 'contingencia'); assert.equal(e.conexoes[0].atende, b); assert.equal(e.quedas.length, 1); await pausa(); const av = s.enviados.at(-1); assert.equal(av.por, b); assert.equal(av.jid, '5547988887777@s.whatsapp.net'); assert.match(av.texto, /Principal caiu[\s\S]*Reserva/);
    assert.equal(await destino(), `55479999900${b}0`); const p = e.parados.find((x) => x.telefone === '5511911112222'); assert.ok(p);
    await s.chega(b, '5511911112222', 'quero'); assert.deepEqual([s.enviados.at(-1).por, s.enviados.at(-1).texto], [b, 'Oi do fluxo'], 'quem parou no meio recomeça pela reserva');
    const antes = s.enviados.length, c = await s.api('POST', 'contingencia/continuar', { conversa_id: p.id }), v = await s.api('GET', `conversas/${c.id}`); assert.equal(v.conexao_id, b); assert.equal(v.status, 'humano'); assert.equal(s.enviados.length, antes, 'continuar não manda nada sozinho');
    await s.conectar(a); s.passar(10); await pausa(); e = await s.api('GET', 'contingencia'); assert.ok(e.quedas[0].fim); assert.equal(e.parados.length, 0); assert.equal(await destino(), `55479999900${a}0`); assert.match(s.enviados.at(-1).texto, /Principal voltou/);
  } finally { s.fechar(); }
});

test('bloqueio avisa na hora; desconectar de propósito não é queda; computador desligado fica registrado', async () => {
  const s = await subir();
  try {
    const [a, b] = await dois(s); s.cair(a, 403); s.passar(10); let e = await s.api('GET', 'contingencia'); assert.match(e.quedas[0].motivo, /bloqueou/); assert.equal(e.conexoes[0].atende, null); assert.equal(e.conexoes[0].numero, `55479999900${a}0`);
    assert.match((await s.api('POST', 'contingencia/continuar', { conversa_id: 99 })).erro, /não encontrada/);
    await s.api('POST', `conexoes/${b}/sair`); s.passar(300); e = await s.api('GET', 'contingencia'); assert.equal(e.quedas.length, 1);
    s.pular(3 * 3600e3); s.passar(10); e = await s.api('GET', 'contingencia'); const pc = e.quedas.find((q) => !q.nome); assert.match(pc.motivo, /computador/); assert.ok(pc.fim - pc.inicio >= 3 * 3600e3);
  } finally { s.fechar(); }
});

test('cópia de segurança: abre, leva os arquivos para a outra pasta e avisa quando a pasta some', async () => {
  const s = await subir();
  try {
    await s.api('POST', 'produtos', { nome: 'Guardado', preco: 100, moeda: 'BRL' }); writeFileSync(join(s.pasta, 'arquivos', 'f1'), 'midia'); const fora = mkdtempSync(join(tmpdir(), 'fora-'));
    assert.match((await s.api('POST', 'contingencia/pasta', { pasta: 'copias' })).erro, /completo/); assert.match((await s.api('POST', 'contingencia/pasta', { pasta: join(fora, 'nada') })).erro, /não existe/); assert.match((await s.api('POST', 'contingencia/pasta', { pasta: s.pasta })).erro, /fora do SkalaData/);
    assert.ok((await s.api('POST', 'contingencia/pasta', { pasta: fora })).ok); const r = await s.api('POST', 'contingencia/copiar'); assert.ok(r.ok && r.extra.ok, JSON.stringify(r)); const alvo = join(fora, 'SkalaData - copias'); assert.ok(existsSync(join(alvo, 'arquivos', 'f1')));
    const arq = readdirSync(alvo).find((f) => f.endsWith('.db')), c = new DatabaseSync(join(alvo, arq), { readOnly: true }); assert.equal(c.prepare('SELECT nome FROM produtos').get().nome, 'Guardado'); c.close(); assert.equal((await s.api('POST', 'contingencia/copiar')).extra.novos, 0);
    s.db.prepare("UPDATE config SET valor=? WHERE chave='contingencia_pasta'").run(join(fora, 'sumiu')); const x = await s.api('POST', 'contingencia/copiar'); assert.ok(x.ok); assert.match(x.extra.erro, /pen drive/);
    assert.match((await s.api('POST', 'reservas', { nome: 'X', tipo: 'nada' })).erro, /tipo/); assert.ok((await s.api('POST', 'reservas', { nome: 'Conta 2', tipo: 'anuncios', situacao: 'pronta', obs: '' })).id);
  } finally { s.fechar(); }
});
