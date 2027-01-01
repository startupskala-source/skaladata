// Conexão por QR (Baileys). Não é a API oficial: o WhatsApp pode derrubar o número.
import { existsSync, readFileSync, rmSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';

const MUDO = { level: 'silent', child() { return this; }, trace() {}, debug() {}, info() {}, warn() {}, error() {}, fatal() {} };
const MIDIAS = { imageMessage: 'imagem', videoMessage: 'vídeo', audioMessage: 'áudio', documentMessage: 'documento', stickerMessage: 'figurinha' };
const MAX_MIDIA = 25e6, ANTIGA = 10 * 60e3;
export const chaveDe = (jid) => (String(jid ?? '').endsWith('@lid') ? jid : numeroDe(jid));
const numeroDe = (jid) => String(jid ?? '').split('@')[0].split(':')[0].replace(/\D/g, '');

export function lerConteudo(lib, m) {
  const c = lib.normalizeMessageContent(m.message); if (!c) return null;
  const tipo = lib.getContentType(c), x = c[tipo] ?? {};
  const lugar = c.locationMessage;
  const texto = c.conversation || c.extendedTextMessage?.text || x.caption || c.buttonsResponseMessage?.selectedDisplayText || c.listResponseMessage?.title || c.templateButtonReplyMessage?.selectedDisplayText
    || (c.contactMessage ? `[contato] ${c.contactMessage.displayName ?? ''}` : '') || (lugar ? `[localização] https://maps.google.com/?q=${lugar.degreesLatitude},${lugar.degreesLongitude}` : '');
  const midia = MIDIAS[tipo] ? { rotulo: MIDIAS[tipo], mime: String(x.mimetype ?? '').split(';')[0], nome: x.fileName || MIDIAS[tipo], tamanho: Number(x.fileLength ?? 0) } : null;
  if (!texto && !midia) return null; // reação, aviso interno etc.
  const ad = x.contextInfo?.externalAdReply;
  return { texto, midia, anuncio: ad && (ad.ctwaClid || ad.sourceType === 'ad') && ad.sourceId ? { id: ad.sourceId, titulo: ad.title, clid: ad.ctwaClid } : null };
}

export function criarWhatsapp({ pasta, carregarLib = () => import('baileys'), aoReceber, aoStatus, aoHistorico = () => {}, aoNomes = () => {}, aoFoto = () => {}, faltaAgenda = () => false, salvarMidia, textoDe = () => null, avisar = () => {}, agora = Date.now }) {
  const ligadas = new Map();
  let versao = null, versaoEm = 0;
  const dir = (id) => join(pasta, String(Number(id)));
  const temSessao = (id) => { try { return !!JSON.parse(readFileSync(join(dir(id), 'creds.json'), 'utf8')).me; } catch { return false; } };
  const estado = (id) => { const c = ligadas.get(id); return { estado: c?.estado ?? 'desligado', qr: c?.qr ?? null, numero: c?.numero ?? null, erro: c?.erro ?? null, historico: c?.historico ?? null, trava: c?.trava ?? null }; };
  const mudar = (id, c, novo) => { if (ligadas.get(id) !== c) return; if (novo.estado && novo.estado !== c.estado) console.log(`whatsapp ${id}: ${novo.estado}${novo.erro ? ' - ' + novo.erro : ''}`); Object.assign(c, novo); avisar('conexoes', id); };

  async function versaoAtual(lib) {
    // Com versão velha o WhatsApp recusa a conexão (erro 405).
    if (!versao || Date.now() - versaoEm > 6 * 3600e3) {
      const r = await lib.fetchLatestWaWebVersion({}).catch(() => null);
      if (r?.isLatest) { versao = r.version; versaoEm = Date.now(); }
    }
    return versao;
  }

  async function ligar(id, tentativas = 0) {
    const velha = ligadas.get(id);
    if (velha && ['conectando', 'qr', 'conectado'].includes(velha.estado)) return;
    clearTimeout(velha?.timer);
    const c = { estado: 'conectando', tentativas, fila: Promise.resolve() };
    ligadas.set(id, c); avisar('conexoes', id);
    try {
      const lib = await carregarLib();
      mkdirSync(dir(id), { recursive: true });
      const { state, saveCreds } = await lib.useMultiFileAuthState(dir(id));
      const v = await versaoAtual(lib);
      if (ligadas.get(id) !== c) return; // desligaram enquanto carregava
      const sock = c.sock = (lib.makeWASocket ?? lib.default)({
        auth: state, ...(v ? { version: v } : {}), logger: MUDO, browser: ['SkalaData', 'Chrome', '1.0.0'],
        markOnlineOnConnect: false, syncFullHistory: false, // traz só as conversas recentes
        shouldIgnoreJid: (j) => /@(g\.us|broadcast|newsletter)$/.test(j ?? ''),
        getMessage: async (k) => { const t = textoDe(k.id); return t ? { conversation: t } : undefined; },
      });
      c.lib = lib;
      sock.ev.on('creds.update', saveCreds);
      sock.ev.on('connection.update', (u) => { if (ligadas.get(id) === c) conexao(id, c, u); });
      sock.ev.on('messages.upsert', ({ messages, type }) => {
        for (const m of messages) c.fila = c.fila.then(() => mensagem(id, c, m, type)).catch((e) => console.error('whatsapp: mensagem recebida', e.message));
      });
      const contatos = (l) => {
        const nomes = [];
        for (const x of l) {
          const chaves = [...new Set([x.id, x.lid, x.phoneNumber].filter(Boolean).map((j) => chaveDe(c.lib.jidNormalizedUser(j))))].filter(Boolean), nome = x.name || x.verifiedName || x.notify;
          if (nome && chaves.length) nomes.push({ chaves, nome, agenda: !!x.name });
          if (x.imgUrl === 'changed' || x.imgUrl === 'removed') aoFoto(id, chaves);
        }
        if (nomes.length) aoNomes(id, nomes);
      };
      sock.ev.on('contacts.upsert', contatos); sock.ev.on('contacts.update', contatos);
      // O WhatsApp só manda as conversas antigas uma vez, logo depois de ler o QR.
      sock.ev.on('messaging-history.set', (h) => { c.fila = c.fila.then(() => historico(id, c, h)).catch((e) => console.error('whatsapp: conversas antigas', e.message)); });
      sock.ev.on('messages.update', (l) => {
        for (const { key, update } of l) {
          if (!key.fromMe || update.status == null) continue;
          const s = { 0: 'falhou', 2: 'enviada', 3: 'entregue', 4: 'lida', 5: 'lida' }[update.status];
          if (s) aoStatus(key.id, s);
        }
      });
    } catch (e) { mudar(id, c, { estado: 'caiu', erro: e.message }); reconectar(id, c); }
  }

  function reconectar(id, c, espera) {
    const t = c.tentativas + 1;
    c.timer = setTimeout(() => { if (ligadas.get(id) === c) ligar(id, t); }, espera ?? Math.min(300e3, 3000 * 2 ** Math.min(t, 7)));
    c.timer.unref?.();
  }

  function conexao(id, c, u) {
    if ('reachoutTimeLock' in u) {
      const l = u.reachoutTimeLock;
      mudar(id, c, { trava: l?.isActive ? { ate: l.timeEnforcementEnds ? new Date(l.timeEnforcementEnds).getTime() : null } : null });
    }
    if (u.qr) mudar(id, c, { estado: 'qr', qr: u.qr, erro: null });
    if (u.connection === 'open') mudar(id, c, { estado: 'conectado', qr: null, erro: null, tentativas: 0, numero: numeroDe(c.sock.user?.id) });
    if (u.connection === 'open') { c.agenda = setTimeout(() => { if (ligadas.get(id) === c && c.estado === 'conectado' && faltaAgenda(id)) agenda(id).catch((e) => console.error('whatsapp: agenda', e.message)); }, 8000); c.agenda.unref?.(); }
    if (u.connection !== 'close') return;
    const codigo = u.lastDisconnect?.error?.output?.statusCode;
    c.sock = null; c.qr = null;
    if (codigo === 515) { mudar(id, c, { estado: 'caiu' }); return reconectar(id, c, 100); } // normal logo depois de ler o QR
    if (codigo === 401) { rmSync(dir(id), { recursive: true, force: true }); return mudar(id, c, { estado: 'desligado', numero: null, erro: 'O aparelho foi desconectado pelo WhatsApp. Leia o QR de novo.' }); }
    if (codigo === 403) return mudar(id, c, { estado: 'desligado', erro: 'O WhatsApp bloqueou este número.' });
    if (codigo === 440) return mudar(id, c, { estado: 'desligado', erro: 'Esta sessão foi aberta em outro lugar.' });
    if (codigo === 405) versao = null;
    if (!temSessao(id) && codigo !== 405) return mudar(id, c, { estado: 'desligado', erro: 'O QR venceu. Gere outro.' });
    mudar(id, c, { estado: 'caiu', erro: 'Conexão caiu. Tentando de novo.' });
    reconectar(id, c);
  }

  async function mensagem(id, c, m, tipo) {
    const jid = c.lib.jidNormalizedUser(m.key.remoteJid ?? '');
    if (!/@(s\.whatsapp\.net|lid)$/.test(jid)) return;
    const lido = lerConteudo(c.lib, m); if (!lido) return;
    // O WhatsApp pode esconder o telefone atrás de um código (@lid).
    let pn = jid;
    if (jid.endsWith('@lid')) pn = m.key.remoteJidAlt || await c.sock?.signalRepository?.lidMapping?.getPNForLID(jid).catch(() => null);
    const quando = Number(m.messageTimestamp?.toNumber?.() ?? m.messageTimestamp ?? 0) * 1000;
    const base = { conexaoId: id, telefone: pn ? numeroDe(pn) : null, jid, quando, nome: m.key.fromMe ? null : m.pushName, texto: lido.texto, externoId: m.key.id, anuncio: lido.anuncio, deMim: !!m.key.fromMe,
      antiga: (tipo !== 'notify' && !m.key.fromMe) || (quando && agora() - quando > ANTIGA) };
    if (lido.midia) {
      base.rotulo = lido.midia.rotulo;
      base.baixar = async () => {
        if (lido.midia.tamanho > MAX_MIDIA) return null;
        const b = await c.lib.downloadMediaMessage(m, 'buffer', {}, { logger: MUDO, reuploadRequest: c.sock?.updateMediaMessage });
        return salvarMidia(b, lido.midia.mime, lido.midia.nome);
      };
    }
    await aoReceber(base);
  }

  async function historico(id, c, h) {
    const nomes = new Map(), pns = new Map((h.lidPnMappings ?? []).map((x) => [x.lid, x.pn])), chats = new Map((h.chats ?? []).map((x) => [x.id, x])), grupos = new Map();
    for (const x of h.contacts ?? []) { const n = x.name || x.verifiedName || x.notify; if (n) for (const k of [x.id, x.lid, x.phoneNumber]) if (k) nomes.set(k, n); }
    for (const m of h.messages ?? []) {
      const jid = c.lib.jidNormalizedUser(m.key?.remoteJid ?? ''); if (!/@(s\.whatsapp\.net|lid)$/.test(jid)) continue;
      const lido = lerConteudo(c.lib, m), quando = Number(m.messageTimestamp?.toNumber?.() ?? m.messageTimestamp ?? 0) * 1000; if (!lido || !quando) continue;
      if (m.key.remoteJidAlt) pns.set(jid, m.key.remoteJidAlt);
      if (!m.key.fromMe && m.pushName && !nomes.has(jid)) nomes.set(jid, m.pushName);
      const texto = lido.midia ? `[${lido.midia.rotulo}] ${lido.texto || 'veja no celular'}` : lido.texto;
      if (!grupos.has(jid)) grupos.set(jid, []);
      grupos.get(jid).push({ id: m.key.id, texto, deMim: !!m.key.fromMe, quando });
    }
    aoNomes(id, [...nomes].map(([j, nome]) => ({ chaves: [chaveDe(j)], nome, agenda: false })).filter((x) => x.chaves[0]));
    const conversas = [];
    for (const [jid, msgs] of grupos) {
      const pn = jid.endsWith('@lid') ? pns.get(jid) || await c.sock?.signalRepository?.lidMapping?.getPNForLID(jid).catch(() => null) : jid;
      msgs.sort((a, b) => a.quando - b.quando);
      const chat = chats.get(jid) ?? {};
      conversas.push({ jid, telefone: numeroDe(pn || jid), nome: nomes.get(jid) || nomes.get(pn) || chat.name || null, naoLidas: Math.max(0, chat.unreadCount ?? 0), msgs: msgs.slice(-60) });
    }
    if (conversas.length) aoHistorico(id, conversas);
    mudar(id, c, { historico: h.progress ?? c.historico ?? null });
  }

  async function novoId(id) { const c = ligadas.get(id); return (c?.lib ?? await carregarLib()).generateMessageIDV2(c?.sock?.user?.id); }

  async function enviar(id, { telefone, jid, externoId, texto, midia, copiar }) {
    const c = ligadas.get(id);
    if (c?.estado !== 'conectado') throw new Error('WhatsApp desconectado');
    if (!jid) {
      const [r] = await c.sock.onWhatsApp(telefone) ?? [];
      if (!r?.exists) throw new Error('Este número não tem WhatsApp');
      jid = r.jid;
    }
    let corpo = { text: texto };
    if (midia) {
      const g = midia.mime.split('/')[0], legenda = texto || undefined;
      if (midia.figurinha) corpo = { sticker: midia.dados, mimetype: 'image/webp' };
      else if (g === 'image') corpo = { image: midia.dados, mimetype: midia.mime, caption: legenda };
      else if (g === 'video') corpo = { video: midia.dados, mimetype: midia.mime, caption: legenda };
      else if (g === 'audio') { const voz = midia.mime === 'audio/ogg' && midia.voz !== false; corpo = { audio: midia.dados, mimetype: voz ? 'audio/ogg; codecs=opus' : midia.mime, ptt: voz }; }
      else corpo = { document: midia.dados, mimetype: /\.apk$/i.test(midia.nome ?? '') ? 'application/vnd.android.package-archive' : midia.mime, fileName: midia.nome, caption: legenda };
    }
    if (midia?.unica && /^(image|video|audio)\//.test(midia.mime)) corpo.viewOnce = true; // o cliente abre uma vez só
    // Cartão que copia o código ao tocar. Se o WhatsApp não aceitar montar, vai só o texto.
    if (copiar && !midia) corpo = { interactive: { body: texto, nativeFlow: { buttons: [{ type: 'cta_copy', text: copiar.botao, code: copiar.codigo }] } } };
    try { await c.sock.sendMessage(jid, corpo, { messageId: externoId }); }
    catch (e) { if (!corpo.interactive) throw e; console.error('botão de copiar:', e.message); await c.sock.sendMessage(jid, { text: texto }, { messageId: externoId }); }
    return { jid };
  }

  // "digitando…" ou "gravando áudio…" no celular do cliente
  async function presenca(id, jid, tipo) { const c = ligadas.get(id); if (c?.estado === 'conectado' && jid) await c.sock.sendPresenceUpdate(tipo, jid); }

  // Pede de novo a lista de contatos salvos no celular (o Baileys só entrega o que mudou desde a última vez).
  async function agenda(id) {
    const c = ligadas.get(id); if (c?.estado !== 'conectado') throw new Error('WhatsApp desconectado');
    await c.sock.authState.keys.set({ 'app-state-sync-version': { critical_unblock_low: null } });
    await c.sock.resyncAppState(['critical_unblock_low'], true);
  }
  async function foto(id, jid) { // endereço da foto, ou null se a pessoa não tem ou escondeu
    const c = ligadas.get(id); if (c?.estado !== 'conectado') throw new Error('WhatsApp desconectado');
    try { return await c.sock.profilePictureUrl(jid, 'preview', 10000) ?? null; }
    catch (e) { if ([401, 403, 404].includes(e.output?.statusCode ?? e.data)) return null; throw e; }
  }

  function desligar(id) {
    const c = ligadas.get(id); if (!c) return;
    ligadas.delete(id); clearTimeout(c.timer); clearTimeout(c.agenda);
    try { c.sock?.end?.(undefined); } catch { /* já fechado */ }
    avisar('conexoes', id);
  }
  async function sair(id) { // desconecta também no celular e apaga a sessão salva
    const c = ligadas.get(id);
    if (c?.estado === 'conectado') await Promise.race([c.sock.logout().catch(() => {}), new Promise((r) => setTimeout(r, 8000))]);
    desligar(id);
    if (existsSync(dir(id))) rmSync(dir(id), { recursive: true, force: true });
  }
  return { agenda, foto, ligar, desligar, sair, estado, enviar, presenca, novoId, temSessao, fechar: () => { for (const id of [...ligadas.keys()]) desligar(id); } };
}
