import http from 'node:http';
import { readFile, writeFile } from 'node:fs/promises';
import { createReadStream, mkdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import QRCode from 'qrcode';
import { randomBytes, randomUUID, scryptSync, timingSafeEqual, createHash, createHmac } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join, resolve } from 'node:path';
import { abrirBanco } from './db.mjs';
import { criarMotor, soDigitos, voltaSemPausa } from './motor.mjs';
import { painel, atendimento } from './metricas.mjs';
import { criarSaidas, EVENTOS } from './saidas.mjs';
import { criarCambio } from './cambio.mjs';
import { criarRastreio } from './rastreio.mjs';
import { acharEmail, criarPix, lerChavePix } from './pix.mjs';
import { criarRecados } from './recados.mjs';
import { criarPagamentos, lerEnv, lerCertificado } from './pagamentos.mjs';
import { criarMeta } from './metaads.mjs';
import { criarWhatsapp } from './whatsapp.mjs';
import { webmParaOgg } from './audio.mjs';
import { lerCorreio } from './correio.mjs';
import { criarEntregador } from './entregador.mjs';
import { criarVsl } from './vsl.mjs';
import { criarContingencia, SITUACOES, TIPOS_RESERVA } from './contingencia.mjs';

const AQUI = dirname(fileURLToPath(import.meta.url));
const SETE_DIAS = 7 * 86400e3;
const ARQUIVOS = { '/': ['index.html', 'text/html'], '/app.js': ['app.js', 'text/javascript'], '/quadro.js': ['quadro.js', 'text/javascript'], '/quadro.css': ['quadro.css', 'text/css'], '/titulo.woff2': ['titulo.woff2', 'font/woff2'], '/texto.woff2': ['texto.woff2', 'font/woff2'], '/texto-forte.woff2': ['texto-forte.woff2', 'font/woff2'], '/visual.css': ['visual.css', 'text/css'], '/style.css': ['style.css', 'text/css'], '/logo.svg': ['logo.svg', 'image/svg+xml'], '/logo-claro.svg': ['logo-claro.svg', 'image/svg+xml'], '/icone.svg': ['icone.svg', 'image/svg+xml'], '/favicon.svg': ['favicon.svg', 'image/svg+xml'], '/fundo.svg': ['fundo.svg', 'image/svg+xml'], '/modelos.js': ['modelos.js', 'text/javascript; charset=utf-8'] };
const NA_TELA = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'video/mp4', 'video/3gpp', 'audio/ogg', 'audio/mpeg', 'audio/mp4', 'audio/aac', 'audio/amr']);
const ACEITOS = new Set(['image/jpeg', 'image/png', 'image/webp', 'video/mp4', 'audio/ogg', 'audio/mpeg', 'audio/mp4', 'audio/aac', 'audio/webm', 'application/pdf', 'application/zip', 'text/plain', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet']);
const TIPOS_PASSO = ['item', 'midia', 'figurinha', 'chave', 'mensagem', 'pergunta', 'espera', 'condicao', 'tem_etiqueta', 'sorteio', 'venda', 'cobrar', 'etiqueta', 'etapa', 'humano', 'fim'];

class Falha extends Error { constructor(codigo, msg) { super(msg); this.codigo = codigo; } }
const exigir = (ok, msg, codigo = 400) => { if (!ok) throw new Falha(codigo, msg); };
const hash = (t) => createHash('sha256').update(t).digest('hex');
export const cifrar = (senha, sal = randomBytes(16).toString('hex')) => `${sal}:${scryptSync(senha, sal, 64).toString('hex')}`;
const confere = (senha, salvo) => timingSafeEqual(Buffer.from(cifrar(senha, salvo.split(':')[0])), Buffer.from(salvo));
const esc = (t) => String(t ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const paragrafos = (t) => esc(t).split(/\n{2,}/).map((b) => (b.startsWith('## ') ? `<h2>${b.slice(3)}</h2>` : `<p>${b.replace(/\n/g, '<br>').replace(/https?:\/\/[^\s<&]+(?:&#38;[^\s<&]+)*/g, (l) => `<a href="${l}" rel="noopener">${l}</a>`)}</p>`)).join('');

// Tabelas simples: só estas colunas podem ser gravadas pela API.
const TABELAS = {
  etapas: { cols: ['nome', 'cor', 'ordem'], ordem: 'ordem,id' },
  etiquetas: { cols: ['nome', 'cor'], ordem: 'nome' },
  respostas: { cols: ['atalho', 'texto'], ordem: 'atalho' },
  fluxos: { cols: ['nome', 'gatilho', 'palavras', 'ativo', 'uma_vez', 'passos', 'conexao_id', 'funil', 'regra', 'atraso'], ordem: 'id' },
  itens: { cols: ['tipo', 'nome', 'arquivo_id', 'texto', 'voz', 'unica', 'favorito', 'segundos'], ordem: 'favorito DESC,nome' },
  saidas: { cols: ['nome', 'url', 'eventos', 'ativo'], ordem: 'id', admin: true },
  ganchos: { cols: ['nome', 'fluxo_id', 'conexao_id', 'ddi', 'filtro', 'produto_id', 'registrar'], ordem: 'id', admin: true },
  produtos: { cols: ['nome', 'preco', 'moeda', 'entregavel_id', 'entrega_email', 'descricao', 'imagem_id', 'nome_interno'], ordem: 'nome' },
  vendas: { cols: ['contato_id', 'produto_id', 'campanha_id', 'conexao_id', 'valor', 'moeda', 'status'], ordem: 'id DESC' },
  taxas: { cols: ['nome', 'base', 'valor'], ordem: 'id', admin: true },
  links: { cols: ['nome', 'slug', 'numero', 'texto', 'campanha_id', 'ativo'], ordem: 'id DESC', admin: true },
  campanhas: { cols: ['nome', 'anuncio_id'], ordem: 'nome', admin: true },
  criativos: { cols: ['nome', 'formato', 'status', 'gancho', 'texto', 'link', 'campanha_id'], ordem: 'id DESC' },
  entregaveis: { cols: ['titulo', 'slug', 'conteudo', 'publicado', 'arquivo_id'], ordem: 'titulo' },
  vsl_videos: { cols: ['nome', 'codigo', 'duracao', 'site'], ordem: 'id DESC', admin: true },
  reservas: { cols: ['tipo', 'nome', 'situacao', 'obs'], ordem: 'tipo,nome', admin: true },
  conexoes: { cols: ['nome', 'tipo', 'phone_id', 'token', 'app_secret', 'verify_token', 'ativo', 'limite_dia'], ordem: 'id', admin: true },
};

function validar(tabela, d) {
  for (const k of ['nome', 'titulo', 'atalho']) if (k in d) { d[k] = String(d[k] ?? '').trim(); exigir(d[k], 'Preencha o nome'); }
  for (const k of ['valor', 'preco']) if (k in d) exigir(Number.isSafeInteger(d[k]) && d[k] >= 0, 'Valor inválido');
  if ('cor' in d) exigir(/^#[0-9a-f]{6}$/i.test(d.cor), 'Cor inválida');
  if ('moeda' in d) exigir(['BRL', 'AOA', 'USD'].includes(d.moeda), 'Moeda inválida');
  if ('link' in d && d.link) exigir(/^https?:\/\//i.test(d.link) || /^\/api\/arquivos\/[0-9a-f-]{36}$/.test(d.link), 'O link precisa começar com http:// ou https://');
  if ('duracao' in d) exigir(Number.isSafeInteger(d.duracao) && d.duracao >= 5 && d.duracao <= 7200, 'A duração vai de 5 segundos a 2 horas');
  if ('site' in d) { d.site = String(d.site ?? '').trim(); if (d.site) { let u; try { u = new URL(d.site); } catch { /* inválido */ } exigir(u && ['http:', 'https:'].includes(u.protocol), 'O site precisa começar com https://'); d.site = u.origin; } }
  if (d.arquivo_id && tabela === 'entregaveis') exigir(/^[0-9a-f-]{36}$/.test(d.arquivo_id), 'Escolha o arquivo de novo');
  if ('descricao' in d) d.descricao = String(d.descricao ?? '').replace(/\s+/g, ' ').trim().slice(0, 100);
  if ('nome_interno' in d) d.nome_interno = String(d.nome_interno ?? '').trim().slice(0, 80);
  if ('slug' in d) exigir(/^[a-z0-9-]{3,60}$/.test(d.slug), 'Endereço: use letras minúsculas, números e hífen (mínimo 3)');
  if ('base' in d) exigir(['faturamento', 'gasto', 'venda', 'mes'].includes(d.base), 'Tipo de taxa inválido');
  if (tabela === 'taxas' && ['faturamento', 'gasto'].includes(d.base)) exigir(d.valor <= 10000, 'A porcentagem vai até 100');
  if (tabela === 'fluxos' && 'gatilho' in d) { exigir(['manual', 'primeira', 'palavra', 'etiqueta', 'venda'].includes(d.gatilho), 'Início de fluxo inválido'); exigir(d.gatilho !== 'etiqueta' || /^\d+$/.test(d.palavras ?? ''), 'Escolha a etiqueta que inicia o fluxo'); exigir(d.gatilho !== 'venda' || /^\d*$/.test(d.palavras ?? ''), 'Produto inválido'); }
  if ('regra' in d) exigir(['contem', 'igual', 'comeca'].includes(d.regra), 'Regra de palavra inválida');
  if ('atraso' in d) { d.atraso = Number(d.atraso) || 0; exigir(Number.isInteger(d.atraso) && d.atraso >= 0 && d.atraso <= 86400, 'A espera para começar vai até 24 horas'); }
  if (tabela === 'itens') {
    if ('tipo' in d) exigir(['audio', 'midia', 'documento'].includes(d.tipo), 'Tipo de item inválido');
    if ('arquivo_id' in d) exigir(/^[0-9a-f-]{36}$/.test(d.arquivo_id ?? ''), 'Escolha o arquivo');
    if ('texto' in d) { d.texto = String(d.texto ?? '').trim(); exigir(d.texto.length <= 1024, 'A legenda vai até 1024 letras'); }
    if ('segundos' in d) d.segundos = Math.min(86400, Math.max(0, Math.round(Number(d.segundos) || 0)));
  }
  if (tabela === 'fluxos' && 'conexao_id' in d) d.conexao_id = Number(d.conexao_id) || null;
  if (tabela === 'links') {
    if ('numero' in d) { d.numero = soDigitos(d.numero); exigir(d.numero.length >= 10 && d.numero.length <= 15, 'Informe o número do WhatsApp com o código do país'); }
    if ('texto' in d) { d.texto = String(d.texto ?? '').trim(); exigir(d.texto && d.texto.length <= 300, 'Escreva a mensagem que o cliente vai mandar (até 300 letras)'); }
  }
  if (tabela === 'reservas') { exigir(!('tipo' in d) || TIPOS_RESERVA.includes(d.tipo), 'Escolha o tipo'); exigir(!('situacao' in d) || SITUACOES.includes(d.situacao), 'Escolha a situação'); if ('obs' in d) { d.obs = String(d.obs ?? '').trim(); exigir(d.obs.length <= 500, 'A observação vai até 500 letras'); } }
  if (tabela === 'vendas' && 'status' in d) exigir(['pendente', 'paga', 'estornada'].includes(d.status), 'Status inválido');
  if (tabela === 'conexoes' && 'tipo' in d) exigir(['simulador', 'cloud', 'qr'].includes(d.tipo), 'Tipo inválido');
  if ('url' in d) { let u; try { u = new URL(d.url); } catch { /* inválido */ } exigir(u && ['http:', 'https:'].includes(u.protocol) && !u.username, 'O endereço precisa começar com http:// ou https://'); }
  if ('eventos' in d) exigir(String(d.eventos).split(',').every((x) => EVENTOS.includes(x)), 'Escolha pelo menos um aviso');
  if ('registrar' in d) { exigir(['', 'pendente', 'paga'].includes(d.registrar), 'Opção de venda inválida'); exigir(!d.registrar || d.produto_id, 'Escolha o produto para registrar a venda'); }
  if ('ddi' in d) exigir(/^[1-9]\d{0,3}$/.test(d.ddi), 'Código do país inválido');
  if ('limite_dia' in d) exigir(Number.isSafeInteger(d.limite_dia) && d.limite_dia >= 1 && d.limite_dia <= 1000, 'O limite por dia vai de 1 a 1000');
  if ('passos' in d) {
    exigir(Array.isArray(d.passos) && d.passos.length <= 150, 'Passos inválidos');
    for (const p of d.passos) {
      exigir(p && TIPOS_PASSO.includes(p.tipo) && typeof p.id === 'string', 'Passo inválido');
      if (['mensagem', 'pergunta'].includes(p.tipo)) exigir(String(p.texto ?? '').trim(), 'Tem mensagem vazia no fluxo');
      if (p.tipo === 'pergunta' && p.limite) exigir(Number(p.limite) >= 0 && Number(p.limite) <= 10080, 'O prazo da pergunta vai até 7 dias (10080 minutos)');
      if (p.tipo === 'cobrar') exigir(Number(p.produto_id) && String(p.texto ?? '').length <= 3500, 'Escolha o produto do link de pagamento');
      if (p.desvios) exigir(p.tipo === 'cobrar' && Array.isArray(p.desvios) && p.desvios.length <= 40 && p.desvios.every((x) => Array.isArray(x) && x.length === 2 && x.every((y) => typeof y === 'string')), 'Desvios inválidos');
      if (p.tipo === 'item') exigir(/^[ri]\d+$/.test(p.ref ?? ''), 'Escolha o item da Biblioteca');
      if (p.antes) exigir(Number(p.antes) >= 0 && Number(p.antes) <= 3600, 'A espera antes de enviar vai até 1 hora (3600 segundos)');
      for (const k of ['prox', 'entao', 'senao', 'semresposta']) exigir(p[k] == null || typeof p[k] === 'string', 'Ligação inválida entre os blocos');
      if (p.tipo === 'espera' && p.ate) exigir(Number(p.ate) >= (Number(p.segundos) || 1) && Number(p.ate) <= 30 * 86400, 'Na espera, o “até” precisa ser maior que o começo e ir no máximo a 30 dias');
      if (p.tipo === 'venda') exigir(Number(p.produto_id), 'Escolha o produto do passo de venda');
      if (['midia', 'figurinha'].includes(p.tipo)) exigir(/^[0-9a-f-]{36}$/.test(p.arquivo_id ?? ''), p.tipo === 'midia' ? 'Escolha o arquivo do passo de mídia' : 'Escolha a imagem da figurinha');
      if (p.tipo === 'chave') exigir(String(p.chave ?? '').trim() && String(p.chave).length <= 140 && String(p.texto ?? '').trim(), 'Preencha a mensagem e a chave Pix');
    }
    exigir(!voltaSemPausa(d.passos), 'O fluxo dá uma volta sem nenhuma pergunta ou espera no caminho. Assim ele mandaria mensagens sem parar'); d.passos = JSON.stringify(d.passos);
  }
  return d;
}

export function criarApp({ banco, agora = Date.now, buscar = fetch, pasta = banco === ':memory:' ? join(tmpdir(), `skala-${randomUUID()}`) : dirname(banco), carregarLib, cambioSozinho = false, maxConexoes = 0, chaves = () => ({ id: '', segredo: '' }), chavePix = () => '', certificado = () => null, comCertificado, correio = () => ({}), mandarEmail } = {}) {
  const db = abrirBanco(banco);
  const ouvintes = new Set();
  const avisar = (tipo, id) => {
    const linha = (d) => `data: ${JSON.stringify({ tipo, id: d })}\n\n`; if (tipo !== 'venda' || !id?.dono) { for (const r of ouvintes) r.write(linha(id)); return; }
    const { dono, soDono, ...resto } = id, doDono = linha({ ...resto, texto: dono }), daEquipe = soDono ? null : linha(resto); // o faturamento do dia só vai para o administrador
    for (const r of ouvintes) { const l = r.dono ? doDono : daEquipe; if (l) r.write(l); }
  };
  const pastaArq = join(pasta, 'arquivos'); mkdirSync(pastaArq, { recursive: true });
  async function salvarArquivo(dados, mime, nome) {
    const id = randomUUID(); await writeFile(join(pastaArq, id), dados);
    db.prepare('INSERT INTO arquivos VALUES(?,?,?,?,?)').run(id, String(nome || 'arquivo').slice(0, 120), mime || 'application/octet-stream', dados.length, agora()); return id;
  }
  const lerArquivo = (id) => { const a = db.prepare('SELECT * FROM arquivos WHERE id=?').get(String(id)); if (!a) return null; try { return { ...a, dados: readFileSync(join(pastaArq, a.id)) }; } catch { return null; } };
  const wa = criarWhatsapp({ pasta: join(pasta, 'whatsapp'), carregarLib, avisar, agora, salvarMidia: salvarArquivo,
    aoReceber: (m) => motor.receber(m), aoHistorico: (id, l) => motor.importar(id, l), aoNomes: (id, l) => motor.nomear(id, l),
    aoFoto: (id, chaves) => { for (const k of chaves) db.prepare('UPDATE contatos SET foto_em=NULL WHERE telefone=? OR id IN(SELECT contato_id FROM conversas WHERE jid=? AND conexao_id=?)').run(k, k, id); },
    faltaAgenda: (id) => !db.prepare('SELECT agenda_em FROM conexoes WHERE id=?').get(id)?.agenda_em, textoDe: (id) => db.prepare('SELECT texto FROM mensagens WHERE externo_id=? AND arquivo_id IS NULL').get(id)?.texto,
    aoStatus: (id, st) => { if (mudarStatus(id, st)) avisar('conversas'); } });
  // Os avisos chegam fora de ordem: "lida" nunca volta para "entregue".
  const ORDEM = { enviando: 0, falhou: 1, enviada: 1, entregue: 2, lida: 3 };
  const mudarStatus = (externo, st, erro = null) => {
    const m = db.prepare('SELECT id,status FROM mensagens WHERE externo_id=?').get(externo);
    if (!m || (ORDEM[st] ?? 0) <= (ORDEM[m.status] ?? 0) && !(st === 'falhou' && m.status === 'enviada')) return false;
    db.prepare('UPDATE mensagens SET status=?, erro=? WHERE id=?').run(st, erro ?? (st === 'falhou' ? 'O WhatsApp recusou a mensagem' : null), m.id); return true;
  };
  // Fotos: uma por vez e só de quem está aparecendo na tela, para não encher o WhatsApp de pedidos.
  const filaFotos = new Map(); let buscandoFotos = false;
  const SEMANA = 7 * 86400e3;
  async function buscarFotos() {
    if (buscandoFotos) return; buscandoFotos = true; let n = 0;
    try {
      while (filaFotos.size) {
        const [cid, v] = filaFotos.entries().next().value; filaFotos.delete(cid);
        try {
          const url = await wa.foto(v.conexao_id, v.jid); let novo = null;
          if (url) {
            if (!/(^|\.)whatsapp\.net$/.test(new URL(url).hostname)) throw new Error('endereço de foto inesperado');
            const r = await buscar(url, { signal: AbortSignal.timeout(10000) }); if (!r.ok) throw new Error(`foto: resposta ${r.status}`);
            const b = Buffer.from(await r.arrayBuffer()); if (b.length > 1e6 || b[0] !== 0xff || b[1] !== 0xd8) throw new Error('foto em formato inesperado');
            novo = await salvarArquivo(b, 'image/jpeg', 'foto.jpg');
          }
          const velha = db.prepare('SELECT foto FROM contatos WHERE id=?').get(cid)?.foto;
          db.prepare('UPDATE contatos SET foto=?, foto_em=? WHERE id=?').run(novo, agora(), cid);
          if (velha) { db.prepare('DELETE FROM arquivos WHERE id=?').run(velha); rmSync(join(pastaArq, velha), { force: true }); }
          if (novo && ++n % 4 === 0) avisar('conversas');
        } catch (e) { console.error('foto de contato:', e.message); if (/desconectado/.test(e.message)) filaFotos.clear(); }
        if (filaFotos.size) await new Promise((r) => setTimeout(r, 600));
      }
    } finally { buscandoFotos = false; if (n) avisar('conversas'); }
  }
  const contingencia = criarContingencia(db, { wa, pasta, agora, avisar, enviarZap: (...a) => enviarZap(...a) });
  const rastreio = criarRastreio(db, { buscar, agora, avisar, numeroPara: contingencia.numeroPara, versao: process.env.GRAPH_VERSAO || 'v26.0' });
  const pagamentos = criarPagamentos(db, { buscar, agora, avisar, credenciais: chaves, endereco: () => um("SELECT valor FROM config WHERE chave='endereco_publico'")?.valor ?? '', certificado, comCertificado,
    aoPagar: (vendaId, produto, cliente, sck) => { vsl.vendeu(sck, vendaId); entregador.pagou(vendaId, produto, cliente); }, aoEstornar: (vendaId) => entregador.estornou(vendaId) });
  const pix = criarPix(db, { buscar, agora, avisar, chave: chavePix, aoGerar: (id) => recados.gerou(id), aoPagar: (vendaId, produto, cliente, conversaId) => { if (conversaId) motor.pararFluxos(conversaId); if (!entregador.falta() && entregador.pagou(vendaId, produto, cliente)) return; recados.pagou(vendaId); }, aoEstornar: (vendaId) => { entregador.estornou(vendaId); for (const v of db.prepare('SELECT v.id FROM conversas v JOIN vendas x ON x.contato_id=v.contato_id WHERE x.id=?').all(vendaId)) motor.pararFluxos(v.id); }, depoisDePagar: (venda, conversaId) => motor.pixPago(venda, conversaId) });
  const recados = criarRecados(db, { agora, avisar, correio, numero: (cid) => { const c = db.prepare('SELECT conexao_id FROM conversas WHERE id=?').get(cid ?? 0)?.conexao_id, n = c ? wa.estado(c).numero : null; return /^\d{8,15}$/.test(n ?? '') ? n : null; }, ...(mandarEmail ? { mandar: mandarEmail } : {}) });
  const motor = criarMotor(db, { rastreio, pix, cobrindo: contingencia.cobrindo, linkPagamento: pagamentos.link, canal: wa, lerArquivo, avisar, agora, buscar, versaoGraph: process.env.GRAPH_VERSAO || 'v26.0' });
  const meta = criarMeta(db, { buscar, agora, avisar, versao: process.env.GRAPH_VERSAO || 'v26.0' });
  const um = (s, ...a) => db.prepare(s).get(...a);
  const todos = (s, ...a) => db.prepare(s).all(...a);
  const rodar = (s, ...a) => db.prepare(s).run(...a);
  const tentativas = new Map();

  const lerCorpo = async (req, maximo = 3e6) => {
    const partes = []; let n = 0;
    for await (const c of req) { n += c.length; exigir(n <= maximo, `Conteúdo grande demais (máximo ${maximo / 1e6} MB)`, 413); partes.push(c); }
    return Buffer.concat(partes);
  };
  const quem = (req) => {
    const t = /(?:^|;\s*)skala=([\w-]+)/.exec(req.headers.cookie ?? '')?.[1];
    return t ? um('SELECT u.id,u.nome,u.email,u.papel FROM sessoes s JOIN usuarios u ON u.id=s.usuario_id WHERE s.token=? AND s.expira>?', hash(t), agora()) : null;
  };
  const abrirSessao = (res, req, id) => {
    const t = randomBytes(32).toString('base64url');
    rodar('DELETE FROM sessoes WHERE expira<?', agora());
    rodar('INSERT INTO sessoes VALUES(?,?,?)', hash(t), id, agora() + SETE_DIAS);
    const seguro = req.headers['x-forwarded-proto'] === 'https' ? '; Secure' : '';
    res.setHeader('set-cookie', `skala=${t}; HttpOnly; SameSite=Strict; Path=/; Max-Age=604800${seguro}`);
  };
  const novoUsuario = (d, papel) => {
    const email = String(d.email ?? '').trim().toLowerCase(), nome = String(d.nome ?? '').trim();
    exigir(nome && /^[^\s@]+@[^\s@]{2,}$/.test(email), 'Informe o nome e um usuário com @, como nome@empresa');
    exigir(String(d.senha ?? '').length >= 8, 'A senha precisa de pelo menos 8 caracteres');
    exigir(!um('SELECT 1 FROM usuarios WHERE email=?', email), 'Esse e-mail já está cadastrado');
    return Number(rodar('INSERT INTO usuarios(nome,email,senha,papel,criado) VALUES(?,?,?,?,?)', nome, email, cifrar(d.senha), papel, agora()).lastInsertRowid);
  };

  async function api(req, res, url) {
    const [, , recurso, idTxt, acao] = url.pathname.split('/');
    const id = Number(idTxt) || null, m = req.method;
    let corpo = {};
    if (recurso === 'arquivos') {
      exigir(quem(req), 'Entre na sua conta', 401);
      if (m === 'GET') return baixarArquivo(req, res, idTxt);
      exigir(m === 'POST' && req.headers['x-skala'] === '1', 'Envio inválido'); // cabeçalho próprio: outro site não consegue mandar
      let mime = String(req.headers['content-type'] ?? '').split(';')[0].trim().toLowerCase(), nome = 'arquivo';
      try { nome = decodeURIComponent(req.headers['x-nome'] ?? 'arquivo'); } catch { /* nome ilegível */ }
      if (mime === 'audio/x-m4a') mime = 'audio/mp4'; if (mime === 'audio/mp3') mime = 'audio/mpeg';
      if (req.headers['x-entrega'] === '1') { // o produto que o cliente baixa: só o dono envia, e ele nunca abre dentro da tela
        exigir(quem(req).papel === 'admin', 'Só o administrador pode fazer isso', 403); exigir(/\.(exe|msi|zip|rar|7z|dmg|apk|pdf|epub|docx|xlsx|mp4|mp3)$/i.test(nome), 'Tipo não aceito. Use EXE, ZIP, PDF, EPUB, DOCX, XLSX, MP4 ou MP3');
        const dados = await lerCorpo(req, 300e6); exigir(dados.length, 'Arquivo vazio'); return { id: await salvarArquivo(dados, 'application/octet-stream', nome), nome };
      }
      exigir(ACEITOS.has(mime), 'Tipo não aceito. Use JPG, PNG, MP4, MP3, M4A, OGG, PDF, ZIP, DOCX ou XLSX');
      let dados = await lerCorpo(req, 16e6); exigir(dados.length, 'Arquivo vazio');
      if (mime === 'audio/webm') { try { dados = webmParaOgg(dados); } catch (e) { throw new Falha(400, e.message); } mime = 'audio/ogg'; nome = 'voz.ogg'; }
      return { id: await salvarArquivo(dados, mime, nome), nome, mime };
    }
    if (m !== 'GET') {
      // Exigir JSON impede formulário de outro site de agir com a sessão da pessoa.
      exigir((req.headers['content-type'] ?? '').startsWith('application/json'), 'Envie JSON', 415);
      try { corpo = JSON.parse((await lerCorpo(req)).toString() || '{}'); } catch (e) { if (e instanceof Falha) throw e; throw new Falha(400, 'JSON inválido'); }
      exigir(corpo && typeof corpo === 'object' && !Array.isArray(corpo), 'JSON inválido');
    }
    const vazio = !um('SELECT 1 FROM usuarios');
    const codigoDono = process.env.CODIGO_DONO || ''; // no servidor: sem ele, quem abrisse a página primeiro viraria o dono
    if (recurso === 'inicio') return { vazio, usuario: quem(req), ...(vazio && codigoDono ? { codigo: true } : {}) };
    if (recurso === 'criar-dono' && m === 'POST') {
      exigir(vazio, 'O sistema já tem dono', 403);
      if (codigoDono) { const k = `dono-${ipDe(req) ?? req.socket.remoteAddress}`, t = tentativas.get(k); exigir(!t || t.n < 8 || agora() - t.em > 15 * 60e3, 'Muitas tentativas. Espere 15 minutos', 429); if (hash(String(corpo.codigo ?? '').trim()) !== hash(codigoDono)) { tentativas.set(k, { n: (t?.n ?? 0) + 1, em: agora() }); throw new Falha(403, 'Código de instalação incorreto'); } }
      abrirSessao(res, req, novoUsuario(corpo, 'admin')); return { ok: true };
    }
    if (recurso === 'entrar' && m === 'POST') {
      const chave = ipDe(req) ?? req.socket.remoteAddress, t = tentativas.get(chave); // atrás do https, conta por visitante, não pelo endereço da máquina
      exigir(!t || t.n < 8 || agora() - t.em > 15 * 60e3, 'Muitas tentativas. Espere 15 minutos', 429);
      const u = um('SELECT * FROM usuarios WHERE email=?', String(corpo.email ?? '').trim().toLowerCase());
      if (!u || !confere(String(corpo.senha ?? ''), u.senha)) {
        if (tentativas.size > 5000) tentativas.clear();
        tentativas.set(chave, { n: t && agora() - t.em < 15 * 60e3 ? t.n + 1 : 1, em: agora() });
        throw new Falha(401, 'Usuário ou senha incorretos');
      }
      tentativas.delete(chave); abrirSessao(res, req, u.id); return { ok: true };
    }
    const eu = quem(req);
    exigir(eu, 'Entre na sua conta', 401);
    const soAdmin = () => exigir(eu.papel === 'admin', 'Só o administrador pode fazer isso', 403);

    if (recurso === 'sair' && m === 'POST') {
      rodar('DELETE FROM sessoes WHERE token=?', hash(/skala=([\w-]+)/.exec(req.headers.cookie)[1]));
      res.setHeader('set-cookie', 'skala=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0'); return { ok: true };
    }
    if (recurso === 'eventos') {
      // Aba aberta antes da atualização: 204 faz o navegador soltar a conexão que ela prendia.
      if (/event-stream/.test(req.headers.accept ?? '') && !url.searchParams.has('aba') && !/Mobile|Android|iPhone/.test(req.headers['user-agent'] ?? '')) { res.writeHead(204).end(); return undefined; }
      res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' });
      res.write(': ok\n\n'); res.dono = eu.papel === 'admin'; const ua = req.headers['user-agent'] ?? ''; res.aparelho = /^Dalvik/.test(ua) ? 'fundo' : /; wv\)/.test(ua) ? 'app' : /Mobile|Android|iPhone/.test(ua) ? 'navegador' : 'computador'; ouvintes.add(res); req.on('close', () => ouvintes.delete(res)); return undefined;
    }
    if (recurso === 'faturamento' && m === 'GET') { // tudo o que já entrou, em reais, com o câmbio do dia de cada venda
      let total = 0; for (const v of todos("SELECT valor,moeda,cambio FROM vendas WHERE status='paga'")) total += v.valor * (v.moeda === 'BRL' ? 1 : v.cambio || Number(um('SELECT valor FROM config WHERE chave=?', `cambio_${v.moeda}`)?.valor) || 0);
      return { total: Math.round(total) };
    }
    if (recurso === 'metricas' || recurso === 'atendimento') {
      const q = (k) => Number(url.searchParams.get(k)) || null, moeda = url.searchParams.get('moeda') || 'BRL';
      exigir(['BRL', 'AOA', 'USD'].includes(moeda), 'Moeda inválida');
      const o = { agora: agora(), dias: Math.min(365, Math.max(1, Math.trunc(q('dias') ?? 30))), moeda, produto: q('produto'), conexao: q('conexao'), campanha: q('campanha') };
      return recurso === 'metricas' ? { ...painel(db, o), meta: meta.estado(), cambio: cambio.estado() } : atendimento(db, o);
    }
    if (recurso === 'entregas') { soAdmin(); if (m === 'GET') return saidas.ultimas(); try { return await saidas.reenviar(id); } catch (e) { throw new Falha(400, e.message); } }
    if (recurso === 'saidas' && acao === 'testar') { soAdmin(); exigir(um('SELECT 1 FROM saidas WHERE id=?', id), 'Webhook não encontrado', 404); return saidas.testar(id); }
    if (recurso === 'avisos' && m === 'GET') return { testando: eu.papel === 'admin' && saidas.testando(), aparelhos: Object.fromEntries(['fundo', 'app', 'navegador', 'computador'].map((a) => [a, [...ouvintes].filter((r) => r.dono && r.aparelho === a).length])) };
    if (recurso === 'avisos' && m === 'POST') { // WhatsApp de quem recebe os avisos
      soAdmin();
      if (idTxt === 'testar') { exigir(um("SELECT 1 FROM config WHERE chave='aviso_numero' AND valor<>''"), 'Configure o número primeiro'); return saidas.testar(null); }
      if (idTxt === 'disparador') { saidas.disparador(corpo.ligar === true); return { ok: true }; }
      if (idTxt === 'exemplo') { saidas.exemplo(); return { ok: true }; }
      if (idTxt === 'estilo') {
        const nome = String(corpo.nome ?? '').replace(/[\u0000-\u001f{}*]/g, '').trim().slice(0, 24), horas = String(corpo.horas ?? '').split(',').filter(Boolean); exigir(horas.every((h) => ['12', '18', '22'].includes(h)), 'Horário inválido');
        for (const [k, v] of [['aviso_nome', nome], ['aviso_estilo', corpo.estilo === 'simples' ? 'simples' : 'animado'], ['aviso_horas', horas.join()], ['aviso_metas', corpo.metas ? '1' : '0']]) rodar('INSERT INTO config VALUES(?,?) ON CONFLICT(chave) DO UPDATE SET valor=excluded.valor', k, v);
        return { ok: true };
      }
      const n = soDigitos(corpo.numero), ev = String(corpo.eventos ?? '');
      if (n) { exigir(n.length >= 10 && n.length <= 15, 'Informe o número com código do país'); exigir(um("SELECT 1 FROM conexoes WHERE id=? AND tipo='qr'", Number(corpo.conexao)), 'Escolha um WhatsApp conectado por QR'); exigir(ev && ev.split(',').every((x) => EVENTOS.includes(x)), 'Escolha pelo menos um aviso'); }
      for (const [k, v] of [['aviso_numero', n], ['aviso_conexao', String(Number(corpo.conexao) || '')], ['aviso_eventos', ev]]) rodar('INSERT INTO config VALUES(?,?) ON CONFLICT(chave) DO UPDATE SET valor=excluded.valor', k, v);
      return { ok: true };
    }
    if (recurso === 'rastreio') {
      if (m === 'GET') return { ...rastreio.estado(), endereco: um("SELECT valor FROM config WHERE chave='endereco_publico'")?.valor ?? '' }; // o token nunca volta para a tela
      soAdmin();
      if (m === 'DELETE') { rastreio.desconectar(); return { ok: true }; }
      if (idTxt === 'endereco') {
        const t = String(corpo.endereco ?? '').trim().replace(/\/+$/, ''); let u; try { u = new URL(t); } catch { /* inválido */ }
        exigir(!t || (u && u.protocol === 'https:' && !u.username && u.pathname === '/' && !u.search), 'O endereço precisa ser assim: https://seudominio.com');
        rodar("INSERT INTO config VALUES('endereco_publico',?) ON CONFLICT(chave) DO UPDATE SET valor=excluded.valor", t); return { ok: true };
      }
      try { if (idTxt === 'testar') await rastreio.testar(corpo.codigo); else await rastreio.conectar(corpo); } catch (e) { throw new Falha(400, e.name === 'TimeoutError' ? 'A Meta não respondeu' : e.message === 'fetch failed' ? 'Sem internet' : e.message); }
      return { ok: true };
    }
    if (recurso === 'links' && m === 'GET') return rastreio.listar();
    if (recurso === 'contingencia') {
      if (m === 'GET') return contingencia.estado(eu.papel === 'admin');
      if (idTxt === 'continuar') { // abre a mesma pessoa no número reserva; quem escreve é o atendente
        const v = um('SELECT * FROM conversas WHERE id=?', Number(corpo.conversa_id) || 0); exigir(v, 'Conversa não encontrada', 404); const s = contingencia.substituto(v.conexao_id); exigir(s, 'Não há número reserva no ar para continuar esta conversa');
        const nova = motor.acharConversa(v.contato_id, s); rodar("UPDATE conversas SET status='humano' WHERE id=?", nova.id); motor.pararFluxos(v.id); avisar('conversas'); return { id: nova.id };
      }
      soAdmin();
      if (idTxt === 'copiar') { const r = await contingencia.copiar(); exigir(r.ok, `Não consegui copiar: ${r.erro}`); return r; }
      if (idTxt === 'pasta') { try { await contingencia.pastaExtra(corpo.pasta); } catch (e) { throw new Falha(400, e.message); } if (String(corpo.pasta ?? '').trim()) contingencia.copiar().catch((e) => console.error('cópia de segurança:', e.message)); return { ok: true }; }
      if (idTxt === 'reserva') {
        const c = Number(corpo.conexao_id) || 0, r = Number(corpo.reserva_id) || null, qr = (x) => um("SELECT 1 FROM conexoes WHERE id=? AND tipo='qr'", x); exigir(qr(c) && (!r || (qr(r) && r !== c)), 'Escolha outro WhatsApp conectado por QR');
        rodar('UPDATE conexoes SET reserva_id=? WHERE id=?', r, c); avisar('conexoes'); return { ok: true };
      }
      throw new Falha(404, 'Não encontrado');
    }
    if (recurso === 'envios') {
      if (m === 'GET') return { ...entregador.estado(), ...recados.estado() }; soAdmin(); exigir(m === 'POST', 'Não encontrado', 404);
      try { if (idTxt === 'testar') await recados.testar(corpo.para); else await entregador.reenviar(id, corpo.para); } catch (e) { throw new Falha(400, e.message); } return { ok: true };
    }
    if (recurso === 'utm' && m === 'GET') return vsl.origens({ dias: Math.min(365, Math.max(1, Math.trunc(Number(url.searchParams.get('dias')) || 30))), video: Number(url.searchParams.get('video')) || null });
    if (recurso === 'vsl') { const r = vsl.painel({ video: id ?? um('SELECT id FROM vsl_videos ORDER BY id DESC')?.id ?? 0, dias: Math.min(365, Math.max(1, Math.trunc(Number(url.searchParams.get('dias')) || 30))), som: url.searchParams.get('som') === '1' }); return r ?? { video: null }; }
    if (recurso === 'pagamentos') {
      const endereco = um("SELECT valor FROM config WHERE chave='endereco_publico'")?.valor ?? '';
      if (m === 'GET' && !idTxt) return { ...pagamentos.estado(endereco), ...pix.estado(), endereco }; // chave e segredo nunca vão para a tela
      soAdmin();
      try {
        if (m === 'POST' && idTxt === 'pix') { await pix.testar(); return { ok: true }; }
        if (m === 'GET' && idTxt === 'taxa') return { taxa: pix.ligado() ? 0 : await pagamentos.taxaCliente() };
        if (m === 'GET' && idTxt === 'saldo') return { ...await pagamentos.saldo(), saques: await pagamentos.saques(), podeSacar: pagamentos.podeSacar(), painel: 'https://app.cakto.com.br/dashboard' };
        if (m === 'POST' && idTxt === 'sacar') {
          const chave = `saque-${eu.id}`, t = tentativas.get(chave); exigir(!t || t.n < 5 || agora() - t.em > 15 * 60e3, 'Muitas tentativas. Espere 15 minutos', 429);
          if (!confere(String(corpo.senha ?? ''), um('SELECT senha FROM usuarios WHERE id=?', eu.id).senha)) { tentativas.set(chave, { n: t && agora() - t.em < 15 * 60e3 ? t.n + 1 : 1, em: agora() }); throw new Falha(400, 'Senha incorreta'); }
          tentativas.delete(chave); await pagamentos.sacar(corpo.valor, eu.id); return { ok: true };
        }
        if (m === 'POST' && idTxt === 'conferirsaque') { await pagamentos.conferirSaque(Number(corpo.id) || 0); return { ok: true }; }
        if (m === 'GET' && idTxt === 'ofertas') return await pagamentos.ofertas();
        if (m === 'POST' && ['produto', 'criar'].includes(idTxt)) {
          const pid = Number(corpo.produto_id) || 0, aviso = idTxt === 'criar' ? await pagamentos.criarProduto(pid) : (await pagamentos.ligarProduto(pid, String(corpo.oferta ?? '')), null); avisar('vendas');
          const e = pagamentos.estado(endereco); if (e.avisos && e.desatualizado) await pagamentos.ligarAvisos(endereco).catch(() => {}); // se falhar, a tela pede para atualizar
          return { ok: true, aviso };
        }
        else if (m === 'POST' && idTxt === 'avisos') await pagamentos.ligarAvisos(endereco);
        else if (m === 'POST' && idTxt === 'testar') await pagamentos.testarAviso();
        else throw new Falha(404, 'Não encontrado');
      } catch (e) { if (e instanceof Falha) throw e; throw new Falha(400, e.message); }
      return { ok: true };
    }
    if (recurso === 'meta') {
      if (m === 'GET') return meta.estado(); // o token nunca volta para a tela
      soAdmin();
      if (m === 'DELETE') { meta.desconectar(); return { ok: true }; }
      try { if (idTxt === 'atualizar') await meta.sincronizar(); else { await meta.conectar(corpo); meta.sincronizar().catch(() => {}); } } catch (e) { throw new Falha(400, e.message); }
      return meta.estado();
    }

    if (recurso === 'conversas') {
      if (m === 'GET' && !id) return todos(`SELECT v.*,c.nome,c.telefone,c.etapa_id,c.foto,c.foto_em,(SELECT group_concat(etiqueta_id) FROM contato_etiquetas z WHERE z.contato_id=c.id) etiquetas,(SELECT direcao FROM mensagens q WHERE q.conversa_id=v.id ORDER BY q.criado DESC,q.id DESC LIMIT 1) ultima_dir,x.nome conexao,x.tipo conexao_tipo FROM conversas v JOIN contatos c ON c.id=v.contato_id JOIN conexoes x ON x.id=v.conexao_id ORDER BY v.ultima_em DESC LIMIT 500`).map((l) => ({ ...l, etiquetas: String(l.etiquetas ?? '').split(',').filter(Boolean).map(Number) }));
      if (m === 'POST' && !id) { // conversa nova: só abre, quem escreve é a pessoa
        const tel = soDigitos(corpo.telefone), x = um('SELECT id FROM conexoes WHERE id=? AND ativo=1', Number(corpo.conexao_id) || 0);
        exigir(tel.length >= 8 && tel.length <= 15, 'Informe o número com o código do país'); exigir(x, 'Escolha a conexão');
        rodar('INSERT OR IGNORE INTO contatos(nome,telefone,etapa_id,criado) VALUES(?,?,?,?)', String(corpo.nome ?? '').trim() || tel, tel, um('SELECT id FROM etapas ORDER BY ordem,id LIMIT 1')?.id ?? null, agora());
        const c = um('SELECT id FROM contatos WHERE telefone=?', tel), ja = um('SELECT id FROM conversas WHERE contato_id=? AND conexao_id=?', c.id, x.id);
        const nova = ja ?? motor.acharConversa(c.id, x.id); if (!ja) rodar("UPDATE conversas SET status='humano' WHERE id=?", nova.id);
        avisar('conversas'); return { id: nova.id };
      }
      const v = um('SELECT * FROM conversas WHERE id=?', id); exigir(v, 'Conversa não encontrada', 404);
      if (m === 'GET') {
        rodar('UPDATE conversas SET nao_lidas=0 WHERE id=?', id);
        return { ...v, nao_lidas: 0, contato: contato(v.contato_id), mensagens: todos('SELECT m.*,a.mime,a.nome arquivo_nome FROM (SELECT * FROM mensagens WHERE conversa_id=? ORDER BY criado DESC,id DESC LIMIT 300) m LEFT JOIN arquivos a ON a.id=m.arquivo_id ORDER BY m.criado,m.id', id), fluxo: um("SELECT f.nome,e.estado FROM execucoes e JOIN fluxos f ON f.id=e.fluxo_id WHERE e.conversa_id=? AND e.estado IN('rodando','aguardando')", id) ?? null };
      }
      if (acao === 'enviar') { const t = String(corpo.texto ?? '').trim(); exigir((t || corpo.arquivo_id) && t.length <= 4096, 'Escreva a mensagem (até 4096 letras)'); return motor.atenderPessoa(id, t, eu.id, corpo.arquivo_id || null); }
      if (acao === 'cobrar') {
        const t = String(corpo.texto ?? '').trim(); exigir(t.length <= 3500, 'Mensagem muito grande'); let l = null;
        if (pix.ligado()) { const mail = corpo.email ? acharEmail(corpo.email) : null; exigir(mail || !corpo.email, 'Confira o e-mail do cliente'); if (mail) rodar('UPDATE contatos SET email=? WHERE id=?', mail, v.contato_id); exigir(contato(v.contato_id).email, 'Preencha o e-mail do cliente: o Pix precisa dele'); }
        else try { l = pagamentos.link(Number(corpo.produto_id) || 0, id); } catch (e) { throw new Falha(400, e.message); }
        motor.pararFluxos(id); rodar("UPDATE conversas SET status='humano', atendente_id=?, nao_lidas=0 WHERE id=?", eu.id, id);
        try { return { ...await motor.cobrar(id, Number(corpo.produto_id), t), link: l }; } catch (e) { throw new Falha(400, e.message); }
      }
      if (acao === 'fluxo') { exigir(um('SELECT 1 FROM fluxos WHERE id=?', Number(corpo.fluxo_id)), 'Escolha um fluxo'); await motor.iniciarFluxo(Number(corpo.fluxo_id), id); return { ok: true }; }
      if (acao === 'item') { try { return await motor.mandarItem(id, corpo.ref, eu.id); } catch (e) { throw new Falha(400, e.message); } }
      if (acao === 'parar') { motor.pararFluxos(id); avisar('conversa', id); return { ok: true }; }
      if (acao === 'status') {
        exigir(['aberta', 'humano', 'fechada'].includes(corpo.status), 'Status inválido');
        if (corpo.status !== 'aberta') motor.pararFluxos(id);
        rodar('UPDATE conversas SET status=? WHERE id=?', corpo.status, id); avisar('conversa', id); return { ok: true };
      }
    }
    if (recurso === 'agendadas') {
      if (m === 'GET') return todos("SELECT a.id,a.conversa_id,a.texto,a.quando,a.status,a.erro,c.nome FROM agendadas a JOIN conversas v ON v.id=a.conversa_id JOIN contatos c ON c.id=v.contato_id WHERE a.status IN('fila','enviando') OR (a.status='falhou' AND a.quando>?) ORDER BY a.quando", agora() - SEMANA);
      if (m === 'DELETE') { rodar("DELETE FROM agendadas WHERE id=? AND status<>'enviando'", id); avisar('agendadas'); return { ok: true }; }
      const q = Number(corpo.quando), fl = corpo.fluxo_id ? um('SELECT id,nome,passos FROM fluxos WHERE id=?', Number(corpo.fluxo_id)) : null, it = corpo.ref ? motor.acharItem(corpo.ref) : null;
      exigir(!corpo.fluxo_id || (fl && fl.passos !== '[]'), 'Escolha um funil com itens'); exigir(!corpo.ref || it, 'Esse item não está mais na Biblioteca');
      const t = fl ? `Funil: ${fl.nome}` : it ? `Biblioteca: ${it.nome}` : String(corpo.texto ?? '').trim();
      exigir(um('SELECT 1 FROM conversas WHERE id=?', Number(corpo.conversa_id) || 0), 'Conversa não encontrada', 404); exigir(t && t.length <= 4096, 'Escreva a mensagem (até 4096 letras)');
      exigir(Number.isSafeInteger(q) && q > agora() && q < agora() + 366 * 864e5, 'Escolha um horário que ainda vai chegar');
      rodar('INSERT INTO agendadas(conversa_id,texto,quando,usuario_id,ref,fluxo_id) VALUES(?,?,?,?,?,?)', Number(corpo.conversa_id), t, q, eu.id, it ? corpo.ref : null, fl?.id ?? null); avisar('agendadas'); return { ok: true };
    }
    if (recurso === 'fotos' && m === 'POST') {
      exigir(Array.isArray(corpo.ids) && corpo.ids.length <= 60, 'Pedido inválido');
      for (const i of corpo.ids) {
        const v = um("SELECT v.contato_id,v.conexao_id,v.jid FROM conversas v JOIN contatos c ON c.id=v.contato_id JOIN conexoes x ON x.id=v.conexao_id WHERE v.id=? AND x.tipo='qr' AND v.jid IS NOT NULL AND (c.foto_em IS NULL OR c.foto_em<?)", Number(i) || 0, agora() - SEMANA);
        if (v && wa.estado(v.conexao_id).estado === 'conectado') filaFotos.set(v.contato_id, v);
      }
      buscarFotos(); return { ok: true };
    }
    if (recurso === 'simular' && m === 'POST') {
      const x = um("SELECT id FROM conexoes WHERE tipo='simulador' ORDER BY id"); exigir(x, 'Crie uma conexão de simulador');
      const texto = String(corpo.texto ?? '').trim(); exigir(texto && soDigitos(corpo.telefone).length >= 8, 'Informe telefone e mensagem');
      return { conversa: await motor.receber({ conexaoId: x.id, telefone: corpo.telefone, nome: String(corpo.nome ?? '').trim(), texto }) };
    }
    if (recurso === 'contatos') {
      if (m === 'GET') return todos('SELECT * FROM contatos ORDER BY id DESC LIMIT 5000').map(comEtiquetas);
      if (idTxt === 'importar') {
        exigir(Array.isArray(corpo.linhas) && corpo.linhas.length <= 5000, 'Envie até 5000 linhas');
        let novos = 0, invalidos = 0; const etapa = um('SELECT id FROM etapas ORDER BY ordem,id').id;
        for (const l of corpo.linhas) {
          const tel = soDigitos(l.telefone); if (tel.length < 8 || tel.length > 15) { invalidos++; continue; }
          novos += Number(rodar('INSERT OR IGNORE INTO contatos(nome,telefone,etapa_id,consentimento,criado) VALUES(?,?,?,?,?)', String(l.nome || tel).trim(), tel, etapa, corpo.consentimento ? 1 : 0, agora()).changes);
        }
        avisar('contatos'); return { novos, invalidos, repetidos: corpo.linhas.length - novos - invalidos };
      }
      if (acao === 'etiqueta' && m === 'POST') {
        const e = Number(corpo.etiqueta_id) || 0; exigir(um('SELECT 1 FROM contatos WHERE id=?', id) && um('SELECT 1 FROM etiquetas WHERE id=?', e), 'Etiqueta não encontrada', 404);
        const mudou = rodar(corpo.ligar ? 'INSERT OR IGNORE INTO contato_etiquetas(contato_id,etiqueta_id) VALUES(?,?)' : 'DELETE FROM contato_etiquetas WHERE contato_id=? AND etiqueta_id=?', id, e).changes > 0;
        avisar('contatos'); return { ok: true, fluxo: !!(corpo.ligar && mudou) && await motor.recebeuEtiqueta(id, e) };
      }
      if (m === 'DELETE') { soAdmin(); rodar('DELETE FROM contatos WHERE id=?', id); avisar('contatos'); return { ok: true }; }
      const atual = id ? um('SELECT * FROM contatos WHERE id=?', id) : { nome: '', telefone: '', etapa_id: um('SELECT id FROM etapas ORDER BY ordem,id').id, consentimento: 0, notas: '', campanha_id: null };
      exigir(atual, 'Contato não encontrado', 404);
      const n = { ...atual, ...corpo }, tel = soDigitos(n.telefone);
      exigir(String(n.nome).trim() && tel.length >= 8 && tel.length <= 15, 'Informe nome e telefone com código do país');
      const args = [String(n.nome).trim(), tel, n.etapa_id || null, n.consentimento ? 1 : 0, String(n.notas ?? ''), n.campanha_id || null];
      let cid = id;
      if (id) rodar("UPDATE contatos SET nome_de=CASE WHEN nome<>? THEN 'manual' ELSE nome_de END,nome=?,telefone=?,etapa_id=?,consentimento=?,notas=?,campanha_id=? WHERE id=?", args[0], ...args, id);
      else cid = Number(rodar('INSERT INTO contatos(nome,telefone,etapa_id,consentimento,notas,campanha_id,criado) VALUES(?,?,?,?,?,?,?)', ...args, agora()).lastInsertRowid);
      if ('email' in corpo) { const m = String(corpo.email ?? '').trim(), x = m ? acharEmail(m) : null; exigir(!m || x === m.toLowerCase(), 'O e-mail está errado'); rodar('UPDATE contatos SET email=? WHERE id=?', x, cid); }
      if (Array.isArray(corpo.etiquetas)) {
        const antes = new Set(todos('SELECT etiqueta_id FROM contato_etiquetas WHERE contato_id=?', cid).map((x) => x.etiqueta_id)), novas = corpo.etiquetas.map(Number).filter((x) => !antes.has(x));
        setImmediate(async () => { for (const x of novas) await motor.recebeuEtiqueta(cid, x).catch((er) => console.error('etiqueta:', er.message)); });
        rodar('DELETE FROM contato_etiquetas WHERE contato_id=?', cid);
        for (const e of corpo.etiquetas) rodar('INSERT OR IGNORE INTO contato_etiquetas VALUES(?,?)', cid, Number(e));
      }
      avisar('contatos'); return contato(cid);
    }
    if (recurso === 'disparos') {
      if (m === 'GET') return todos(`SELECT d.*,x.nome conexao,(SELECT COUNT(*) FROM disparo_itens i WHERE i.disparo_id=d.id) total,(SELECT COUNT(*) FROM disparo_itens i WHERE i.disparo_id=d.id AND i.status='enviada') enviados,(SELECT COUNT(*) FROM disparo_itens i WHERE i.disparo_id=d.id AND i.status IN('falhou','pulado')) falhas,(SELECT erro FROM disparo_itens i WHERE i.disparo_id=d.id AND i.erro IS NOT NULL ORDER BY id DESC LIMIT 1) erro FROM disparos d JOIN conexoes x ON x.id=d.conexao_id ORDER BY d.id DESC`);
      soAdmin();
      if (m === 'POST' && !id) {
        corpo.texto = String(corpo.texto ?? '').trim(); exigir(String(corpo.nome ?? '').trim() && (corpo.texto || corpo.arquivo_id), 'Preencha o nome e a mensagem ou o arquivo');
        exigir(um('SELECT 1 FROM conexoes WHERE id=?', Number(corpo.conexao_id)), 'Escolha a conexão');
        try { return motor.criarDisparo({ ...corpo, conexao_id: Number(corpo.conexao_id), etiqueta_id: Number(corpo.etiqueta_id) || null, etapa_id: Number(corpo.etapa_id) || null, intervalo: Number(corpo.intervalo) }); } catch (e) { throw new Falha(400, e.message); }
      }
      if (m === 'PUT') { exigir(['rodando', 'pausado'].includes(corpo.status), 'Status inválido'); rodar("UPDATE disparos SET status=?, aviso=NULL WHERE id=? AND status<>'concluido'", corpo.status, id); return { ok: true }; }
      if (m === 'DELETE') { rodar('DELETE FROM disparos WHERE id=?', id); return { ok: true }; }
    }
    if (recurso === 'gastos') {
      if (m === 'GET') return todos('SELECT g.*,c.nome campanha FROM gastos g JOIN campanhas c ON c.id=g.campanha_id ORDER BY g.dia DESC,g.id DESC LIMIT 200');
      soAdmin();
      if (m === 'DELETE') { rodar('DELETE FROM gastos WHERE id=?', id); return { ok: true }; }
      exigir(/^\d{4}-\d\d-\d\d$/.test(corpo.dia ?? '') && Number.isSafeInteger(corpo.valor) && corpo.valor >= 0, 'Informe dia e valor');
      exigir(um('SELECT 1 FROM campanhas WHERE id=?', Number(corpo.campanha_id)), 'Escolha a campanha');
      exigir(!um('SELECT 1 FROM meta_dias WHERE campanha_id=?', Number(corpo.campanha_id)), 'O gasto deste anúncio já vem da Meta');
      rodar('INSERT INTO gastos(campanha_id,dia,valor) VALUES(?,?,?) ON CONFLICT(campanha_id,dia) DO UPDATE SET valor=excluded.valor', Number(corpo.campanha_id), corpo.dia, corpo.valor); return { ok: true };
    }
    if (recurso === 'config') {
      if (m === 'PUT') setImmediate(refazerGasto); // câmbio novo refaz o gasto
      if (m === 'GET') return { ...Object.fromEntries(todos('SELECT * FROM config').filter((c) => eu.papel === 'admin' || !c.chave.startsWith('aviso_')).map((c) => [c.chave, c.valor])), max_conexoes: maxConexoes };
      soAdmin();
      if ('cambio_auto' in corpo) rodar("INSERT INTO config VALUES('cambio_auto',?) ON CONFLICT(chave) DO UPDATE SET valor=excluded.valor", corpo.cambio_auto ? '1' : '0');
      if ('cambio_desconto' in corpo) { const n = Number(corpo.cambio_desconto || 0); exigir(Number.isFinite(n) && n >= 0 && n <= 90, 'A perda no saque vai de 0 a 90%'); rodar("INSERT INTO config VALUES('cambio_desconto',?) ON CONFLICT(chave) DO UPDATE SET valor=excluded.valor", String(n)); }
      if (corpo.cambio_auto) { try { await cambio.atualizar(); } catch { cambio.aplicar(); throw new Falha(400, 'Não consegui buscar a cotação agora. Tento de novo sozinho.'); } return { ok: true }; }
      for (const k of ['cambio_AOA', 'cambio_USD']) if (k in corpo) {
        const n = Number(corpo[k] || 0); exigir(Number.isFinite(n) && n >= 0, 'Câmbio inválido');
        rodar('INSERT INTO config VALUES(?,?) ON CONFLICT(chave) DO UPDATE SET valor=excluded.valor', k, String(n));
      }
      return { ok: true };
    }
    if (recurso === 'acesso' && m === 'PUT') { // a própria pessoa troca o usuário e a senha dela; sempre pede a senha atual
      const chave = `acesso-${eu.id}`, t = tentativas.get(chave); exigir(!t || t.n < 5 || agora() - t.em > 15 * 60e3, 'Muitas tentativas. Espere 15 minutos', 429);
      if (!confere(String(corpo.atual ?? ''), um('SELECT senha FROM usuarios WHERE id=?', eu.id).senha)) { tentativas.set(chave, { n: t && agora() - t.em < 15 * 60e3 ? t.n + 1 : 1, em: agora() }); throw new Falha(400, 'A senha atual não confere'); }
      const email = String(corpo.email ?? '').trim().toLowerCase(), nova = String(corpo.senha ?? ''); exigir(/^[^\s@]+@[^\s@]{2,}$/.test(email), 'O usuário precisa ter @, como admin@skala');
      exigir(!um('SELECT 1 FROM usuarios WHERE email=? AND id<>?', email, eu.id), 'Esse usuário já existe'); exigir(!nova || nova.length >= 10, 'A senha nova precisa de pelo menos 10 caracteres');
      const simples = (x) => x.toLowerCase().replace(/[^a-z0-9]/g, ''); exigir(!nova || simples(nova) !== simples(email), 'A senha não pode ser igual ao usuário'); exigir(nova === String(corpo.repete ?? ''), 'As duas senhas novas não são iguais');
      tentativas.delete(chave); rodar('UPDATE usuarios SET email=? WHERE id=?', email, eu.id);
      if (nova) { rodar('UPDATE usuarios SET senha=? WHERE id=?', cifrar(nova), eu.id); rodar('DELETE FROM sessoes WHERE usuario_id=?', eu.id); abrirSessao(res, req, eu.id); } // senha nova derruba os outros aparelhos
      return { ok: true };
    }
    if (recurso === 'usuarios') {
      soAdmin();
      if (m === 'GET') return todos('SELECT id,nome,email,papel FROM usuarios ORDER BY id');
      if (m === 'POST') return { id: novoUsuario(corpo, corpo.papel === 'admin' ? 'admin' : 'atendente') };
      if (m === 'DELETE') { exigir(id !== eu.id, 'Você não pode remover a própria conta'); rodar('DELETE FROM usuarios WHERE id=?', id); return { ok: true }; }
    }
    if (recurso === 'conexoes' && id) {
      const x = um('SELECT * FROM conexoes WHERE id=?', id); exigir(x, 'Conexão não encontrada', 404);
      if (acao === 'qr' && m === 'GET') { soAdmin(); const e = wa.estado(id); return { ...e, qr: e.qr ? await QRCode.toDataURL(e.qr, { width: 300, margin: 2 }) : null }; }
      if (acao === 'ligar') { soAdmin(); exigir(x.tipo === 'qr', 'Esta conexão não usa QR'); exigir(x.ativo, 'Ligue a conexão em Editar'); await wa.ligar(id); return { ok: true }; }
      if (acao === 'agenda') { soAdmin(); try { await wa.agenda(id); } catch (e) { throw new Falha(400, e.message); } return { ok: true }; }
      if (acao === 'sair') { soAdmin(); await wa.sair(id); contingencia.saiu(id); return { ok: true }; }
      if (m === 'DELETE' && x.tipo === 'qr') { soAdmin(); await wa.sair(id); }
      if (m === 'PUT' && x.tipo === 'qr' && 'ativo' in corpo && !corpo.ativo) { soAdmin(); wa.desligar(id); }
      if (m === 'PUT' && 'tipo' in corpo) exigir(corpo.tipo === x.tipo, 'Para mudar o tipo, crie outra conexão');
    }
    const t = Object.hasOwn(TABELAS, recurso ?? '') ? TABELAS[recurso] : null;
    if (t) {
      if (m === 'GET') return todos(`SELECT *${recurso === 'fluxos' ? ",(SELECT COUNT(DISTINCT conversa_id) FROM execucoes e WHERE e.fluxo_id=fluxos.id) pessoas,(SELECT COUNT(*) FROM execucoes e WHERE e.fluxo_id=fluxos.id AND estado IN('rodando','aguardando')) andando" : recurso === 'itens' ? ',(SELECT mime FROM arquivos a WHERE a.id=arquivo_id) mime,(SELECT tamanho FROM arquivos a WHERE a.id=arquivo_id) tamanho,(SELECT nome FROM arquivos a WHERE a.id=arquivo_id) arquivo_nome' : recurso === 'produtos' ? ",(SELECT COUNT(*) FROM vendas v WHERE v.produto_id=produtos.id AND v.status='paga') vendidos" : ''} FROM ${recurso} ORDER BY ${t.ordem}`).map((l) => {
        if (recurso === 'fluxos') l.passos = JSON.parse(l.passos);
        if (recurso === 'produtos') { l.link_pagamento = pix.ligado() ? null : pagamentos.linkGeral(l); l.cobravel = pix.ligado() ? l.moeda === 'BRL' && l.preco >= 100 : !!l.pag_oferta; }
        if (['ganchos', 'saidas'].includes(recurso) && eu.papel !== 'admin') { delete l.segredo; delete l.url; }
        if (recurso === 'conexoes') { if (l.tipo === 'qr') { const { qr, ...e } = wa.estado(l.id); l.wa = e; } l.tem_token = !!l.token; l.tem_segredo = !!l.app_secret; delete l.token; delete l.app_secret; if (eu.papel !== 'admin') delete l.verify_token; }
        return l;
      });
      if (t.admin) soAdmin();
      if (recurso === 'vsl_videos') { if (id) delete corpo.codigo; else corpo.codigo = randomBytes(9).toString('base64url'); if (id && 'duracao' in corpo) exigir(corpo.duracao === um('SELECT duracao FROM vsl_videos WHERE id=?', id)?.duracao || !um('SELECT 1 FROM vsl_vistas WHERE video_id=?', id), 'Este vídeo já tem visitas. Para outra duração, crie outro vídeo'); }
      if (recurso === 'ganchos' && m === 'POST') corpo.segredo = randomBytes(24).toString('base64url');
      if (recurso === 'saidas' && !id) corpo.segredo = randomBytes(24).toString('base64url');
      if (m === 'DELETE' && ['itens', 'respostas'].includes(recurso)) { const usa = um('SELECT nome FROM fluxos WHERE instr(passos,?)>0', `"ref":"${recurso === 'itens' ? 'i' : 'r'}${id}"`); exigir(!usa, `Este item está em “${usa?.nome}”. Tire de lá antes de excluir.`); }
      if (m === 'DELETE') { if (recurso === 'conexoes') rodar('UPDATE fluxos SET ativo=0 WHERE conexao_id=?', id); rodar(`DELETE FROM ${recurso} WHERE id=?`, id); avisar(recurso); return { ok: true }; }
      if (recurso === 'links' && !id && !corpo.slug) corpo.slug = (String(corpo.nome ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'link') + '-' + randomBytes(2).toString('hex');
      let d = {};
      for (const c of t.cols) if (c in corpo) d[c] = corpo[c] === '' && (c.endsWith('_id')) ? null : typeof corpo[c] === 'boolean' ? Number(corpo[c]) : corpo[c];
      if (recurso === 'conexoes') {
        for (const c of ['token', 'app_secret']) if (!d[c]) delete d[c]; // em branco mantém o que já está salvo
        if (!id) d.verify_token = randomBytes(18).toString('base64url');
        if (!id && corpo.tipo !== 'simulador' && maxConexoes) exigir(um("SELECT COUNT(*) n FROM conexoes WHERE tipo<>'simulador'").n < maxConexoes, `O seu plano vai até ${maxConexoes} conexões. Para ligar mais um número, fale com o comercial`);
      }
      if (corpo.segredo && ['ganchos', 'saidas'].includes(recurso) && !id) d.segredo = corpo.segredo;
      d = validar(recurso, d);
      if (recurso === 'vendas' && !id) {
        d.campanha_id ??= um('SELECT campanha_id FROM contatos WHERE id=?', Number(d.contato_id) || 0)?.campanha_id ?? null;
        d.conexao_id ??= um('SELECT conexao_id FROM conversas WHERE contato_id=? ORDER BY ultima_em DESC', Number(d.contato_id) || 0)?.conexao_id ?? null;
        d.criado = agora();
      }
      if (recurso === 'fluxos') {
        if (d.ativo) exigir(JSON.parse(d.passos ?? um('SELECT passos FROM fluxos WHERE id=?', id)?.passos ?? '[]').length, 'Adicione pelo menos um passo antes de ligar');
        d.mudado = agora();
      }
      if (recurso === 'fluxos' && (d.funil ?? um('SELECT funil FROM fluxos WHERE id=?', id)?.funil) && d.passos) exigir(JSON.parse(d.passos).every((p) => p.tipo === 'item'), 'O funil só leva itens da Biblioteca');
      if (recurso === 'itens') {
        const antes = id ? um('SELECT * FROM itens WHERE id=?', id) : {}; exigir(antes, 'Item não encontrado', 404); const x = { ...antes, ...d }, mime = um('SELECT mime FROM arquivos WHERE id=?', String(x.arquivo_id))?.mime ?? ''; exigir(mime, 'Escolha o arquivo');
        exigir({ audio: /^audio\//, midia: /^(image|video)\//, documento: /./ }[x.tipo]?.test(mime), x.tipo === 'audio' ? 'Escolha um áudio' : 'Escolha uma foto ou um vídeo');
        if (x.tipo !== 'audio' || mime !== 'audio/ogg') d.voz = 0; if (x.tipo === 'documento') d.unica = 0;
      }
      if (recurso === 'produtos' && d.imagem_id) exigir(/^image\//.test(um('SELECT mime FROM arquivos WHERE id=?', String(d.imagem_id))?.mime ?? ''), 'Escolha uma imagem JPG ou PNG');
      if (recurso === 'produtos' && id) {
        const p = um('SELECT * FROM produtos WHERE id=?', id); if (!pix.ligado() && p?.pag_nosso && ['nome', 'preco', 'moeda', 'descricao'].some((k) => k in d && d[k] !== p[k])) { soAdmin(); try { await pagamentos.mudarProduto(id, d); } catch (e) { throw new Falha(400, `Não mudei. ${e.message}`); } }
      }
      const ks = Object.keys(d); exigir(ks.length, 'Nada para salvar');
      let rid = id;
      if (id) rodar(`UPDATE ${recurso} SET ${ks.map((k) => `${k}=?`).join(',')} WHERE id=?`, ...Object.values(d), id);
      else rid = Number(rodar(`INSERT INTO ${recurso}(${ks.join(',')}) VALUES(${ks.map(() => '?').join(',')})`, ...Object.values(d)).lastInsertRowid);
      avisar(recurso); return { id: rid };
    }
    throw new Falha(404, 'Não encontrado');
  }
  const comEtiquetas = (c) => ({ ...c, etiquetas: todos('SELECT etiqueta_id FROM contato_etiquetas WHERE contato_id=?', c.id).map((e) => e.etiqueta_id) });
  const contato = (id) => comEtiquetas(um('SELECT * FROM contatos WHERE id=?', id));

  function baixarArquivo(req, res, id, entrega) {
    const a = um('SELECT * FROM arquivos WHERE id=?', String(id)); exigir(a, 'Arquivo não encontrado', 404);
    const ver = !entrega && NA_TELA.has(a.mime), h = { 'content-type': ver ? a.mime : /\.apk$/i.test(a.nome) ? 'application/vnd.android.package-archive' : 'application/octet-stream', 'content-disposition': `${ver ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(a.nome).replace(/'/g, '%27')}`, 'cache-control': entrega ? 'private, no-store' : 'private, max-age=86400', 'accept-ranges': 'bytes' };
    const f = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range ?? ''), de = f ? Number(f[1]) : 0, ate = f && f[2] ? Math.min(Number(f[2]), a.tamanho - 1) : a.tamanho - 1;
    exigir(de <= ate, 'Trecho inválido', 416);
    res.writeHead(f ? 206 : 200, { ...h, 'content-length': ate - de + 1, ...(f ? { 'content-range': `bytes ${de}-${ate}/${a.tamanho}` } : {}) });
    createReadStream(join(pastaArq, a.id), { start: de, end: ate }).on('error', () => res.destroy()).pipe(res); return undefined;
  }
  // Atrás de um servidor de entrada (Traefik, Nginx, Cloudflare), o endereço real vem no cabeçalho. Só vale se você avisar que ele existe.
  function ipDe(req) {
    const ip = String(process.env.CONFIAR_PROXY === '1' ? String(req.headers['x-forwarded-for'] ?? '').split(',').at(-1).trim() || req.socket.remoteAddress : req.socket.remoteAddress ?? '').replace(/^::ffff:/, '');
    return !ip || /^(127\.|10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.|::1$|f[cd]|fe80)/i.test(ip) || !/^[0-9a-f:.]{3,45}$/i.test(ip) ? null : ip;
  }
  async function webhook(req, res, url) {
    const x = um("SELECT * FROM conexoes WHERE id=? AND tipo='cloud'", Number(url.pathname.split('/')[3]) || 0);
    exigir(x, 'Conexão não encontrada', 404);
    if (req.method === 'GET') {
      exigir(x.verify_token && url.searchParams.get('hub.verify_token') === x.verify_token, 'Token de verificação incorreto', 403);
      res.writeHead(200, { 'content-type': 'text/plain' }); res.end(url.searchParams.get('hub.challenge') ?? ''); return;
    }
    const cru = await lerCorpo(req);
    exigir(x.app_secret, 'Configure a chave secreta do app', 403);
    const certo = Buffer.from('sha256=' + createHmac('sha256', x.app_secret).update(cru).digest('hex')), veio = Buffer.from(req.headers['x-hub-signature-256'] ?? '');
    exigir(certo.length === veio.length && timingSafeEqual(certo, veio), 'Assinatura inválida', 403);
    let j; try { j = JSON.parse(cru); } catch { throw new Falha(400, 'JSON inválido'); }
    res.writeHead(200); res.end('ok'); // a Meta espera resposta rápida
    for (const e of j.entry ?? []) for (const { value: v } of e.changes ?? []) {
      if (v?.metadata?.phone_number_id !== x.phone_id) continue;
      for (const s of v.statuses ?? []) {
        const st = { sent: 'enviada', delivered: 'entregue', read: 'lida', failed: 'falhou' }[s.status];
        if (st) mudarStatus(s.id, st, s.errors?.[0]?.title ?? null);
      }
      if (v.statuses) avisar('conversas');
      for (const msg of v.messages ?? []) {
        const texto = msg.text?.body ?? msg.button?.text ?? msg.interactive?.button_reply?.title ?? msg.interactive?.list_reply?.title ?? msg[msg.type]?.caption ?? `[${({ image: 'imagem', audio: 'áudio', video: 'vídeo', document: 'documento', sticker: 'figurinha' })[msg.type] ?? msg.type}]`;
        await motor.receber({ conexaoId: x.id, telefone: msg.from, nome: v.contacts?.find((c) => c.wa_id === msg.from)?.profile?.name, texto, externoId: msg.id,
          anuncio: msg.referral ? { id: msg.referral.source_id, titulo: msg.referral.headline, clid: msg.referral.ctwa_clid } : null }).catch((er) => console.error('webhook', er.message));
      }
    }
  }

  const servidor = http.createServer(async (req, res) => {
    res.setHeader('x-content-type-options', 'nosniff'); res.setHeader('x-frame-options', 'DENY'); res.setHeader('referrer-policy', 'same-origin');
    res.setHeader('content-security-policy', "default-src 'self'; media-src 'self' blob:; style-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'");
    const json = (c, d) => { res.writeHead(c, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }); res.end(JSON.stringify(d)); };
    try {
      const url = new URL(req.url, 'http://local');
      if (url.pathname.startsWith('/api/')) { const r = await api(req, res, url); if (r !== undefined) json(200, r); return; }
      if (url.pathname.startsWith('/webhook/entrada/')) {
        exigir(req.method === 'POST', 'Use POST', 405);
        const g = um('SELECT * FROM ganchos WHERE segredo=?', url.pathname.slice(17)); exigir(g, 'Não encontrado', 404);
        let j; try { j = JSON.parse(await lerCorpo(req)); } catch (e) { if (e instanceof Falha) throw e; throw new Falha(400, 'Envie JSON'); }
        exigir(j && typeof j === 'object', 'Envie JSON');
        const r = await motor.gancho(g, j).catch((e) => ({ ignorado: e.message }));
        rodar('UPDATE ganchos SET recebidos=recebidos+1, ultimo=? WHERE id=?', r.ignorado ? `Ignorado: ${r.ignorado}` : (r.venda ? 'Venda registrada. ' : '') + (r.erroFluxo ? `Fluxo não iniciou: ${r.erroFluxo}` : 'Fluxo iniciado'), g.id);
        return json(200, { ok: true });
      }
      if (url.pathname === '/webhook/pagamento') {
        exigir(req.method === 'POST', 'Use POST', 405); const cru = await lerCorpo(req);
        exigir(pagamentos.conferir(cru, req.headers['x-cakto-timestamp'], req.headers['x-cakto-signature']), 'Assinatura inválida', 403);
        let j; try { j = JSON.parse(cru); } catch { throw new Falha(400, 'JSON inválido'); } exigir(j && typeof j === 'object', 'JSON inválido');
        pagamentos.receber(j); return json(200, { ok: true });
      }
      if (url.pathname.startsWith('/v/')) { // aviso da VSL: vem de outro site, sem sessão
        res.setHeader('access-control-allow-origin', '*'); res.setHeader('cache-control', 'no-store');
        if (req.method === 'OPTIONS') { res.setHeader('access-control-allow-headers', 'content-type'); res.writeHead(204); res.end(); return; }
        exigir(req.method === 'POST', 'Use POST', 405); let j; try { j = JSON.parse(await lerCorpo(req, 2e4)); } catch (e) { if (e instanceof Falha) throw e; throw new Falha(400, 'JSON inválido'); }
        const r = vsl.receber(url.pathname.slice(3), j, { ip: ipDe(req) ?? req.socket.remoteAddress ?? '', ua: req.headers['user-agent'] ?? '', site: req.headers.origin ?? '' });
        exigir(r === 'ok' || r === 'robo', { video: 'Vídeo não encontrado', site: 'Este site não é o do vídeo', limite: 'Muitos avisos' }[r] ?? 'Aviso inválido', { video: 404, site: 403, limite: 429 }[r] ?? 400);
        res.writeHead(204); res.end(); return;
      }
      if (url.pathname.startsWith('/r/')) { // o acesso de quem comprou
        exigir(['GET', 'HEAD'].includes(req.method), 'Use GET', 405); const [, , token, baixar] = url.pathname.split('/');
        res.setHeader('cache-control', 'no-store'); res.setHeader('referrer-policy', 'no-referrer');
        const p = entregador.abrir(token, req.method === 'HEAD' ? null : baixar ? (/^bytes=(?!0-)/.test(req.headers.range ?? '') ? null : 'baixou') : 'abriu');
        if (p && baixar === 'baixar' && p.arquivo_id) return baixarArquivo(req, res, p.arquivo_id, true);
        const a = p?.arquivo_id ? um('SELECT nome,tamanho FROM arquivos WHERE id=?', p.arquivo_id) : null, ok = p && !baixar;
        res.writeHead(ok ? 200 : 404, { 'content-type': 'text/html; charset=utf-8' }); if (req.method === 'HEAD') return res.end();
        const miolo = ok ? `<h1>${esc(p.titulo)}</h1>${a ? `<a class="baixar" href="/r/${esc(token)}/baixar" download>Baixar agora</a><p class="menor">${esc(a.nome)}, ${Math.max(1, Math.round(a.tamanho / 1e6))} MB</p>` : ''}${paragrafos(p.conteudo)}` : '<h1>Este acesso não está mais aberto</h1><p>Confira se o endereço veio inteiro do e-mail. Se a compra foi reembolsada, o acesso é encerrado.</p>';
        res.end(`<!doctype html><html lang="pt-BR"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><meta name="robots" content="noindex"><title>${esc(ok ? p.titulo : 'Acesso encerrado')}</title><style>body{margin:0;background:#f4f4f6;color:#111116;font:17px/1.6 "Segoe UI",system-ui,sans-serif}main{max-width:620px;margin:0 auto;min-height:100vh;box-sizing:border-box;padding:clamp(32px,7vw,64px) clamp(20px,5vw,48px);background:#fff}h1{font-size:clamp(28px,6vw,38px);line-height:1.12;letter-spacing:-.03em;margin:0 0 24px;text-wrap:balance}h2{font-size:21px;line-height:1.25;margin:32px 0 6px}p{margin:0 0 14px;color:#454550}a{color:#b45300;overflow-wrap:anywhere}.baixar{display:flex;align-items:center;justify-content:center;min-height:60px;border-radius:14px;background:#b45300;color:#fff;font-weight:700;font-size:19px;text-decoration:none;box-shadow:0 5px 0 #7c2f01}.baixar:hover{background:#c55c04}.baixar:active{transform:translateY(4px);box-shadow:0 1px 0 #7c2f01}.baixar:focus-visible{outline:3px solid #111116;outline-offset:3px}.menor{margin:14px 0 28px;text-align:center;font-size:15px}</style><main>${miolo}</main></html>`); return;
      }
      if (url.pathname.startsWith('/webhook/whatsapp/')) return await webhook(req, res, url);
      if (url.pathname.startsWith('/p/')) { // link de pagamento com o seu endereço
        exigir(['GET', 'HEAD'].includes(req.method), 'Use GET', 405); const p = pagamentos.abrir(url.pathname.slice(3)); exigir(p, 'Este link de pagamento não está mais disponível', 404);
        res.setHeader('cache-control', 'no-store'); res.setHeader('referrer-policy', 'no-referrer');
        if (/bot|whatsapp\/|facebookexternalhit|preview/i.test(req.headers['user-agent'] ?? '')) { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); res.end(`<!doctype html><html lang="pt-BR"><meta charset="utf-8"><meta name="robots" content="noindex"><title>${esc(p.nome)}</title><meta property="og:title" content="${esc(p.nome)}"><meta property="og:description" content="Pagamento seguro"></html>`); return; }
        res.writeHead(302, { location: p.destino }); res.end(); return;
      }
      if (url.pathname.startsWith('/l/')) {
        exigir(['GET', 'HEAD'].includes(req.method), 'Use GET', 405);
        const r = rastreio.abrir(url.pathname.slice(3), url.searchParams, { ip: ipDe(req), ua: req.method === 'HEAD' ? '' : req.headers['user-agent'] }); exigir(r, 'Este link não existe mais', 404);
        res.setHeader('cache-control', 'no-store'); res.setHeader('referrer-policy', 'no-referrer');
        if (r.ir) { res.writeHead(302, { location: r.ir }); res.end(); return; }
        res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
        res.end(`<!doctype html><html lang="pt-BR"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><meta name="robots" content="noindex"><meta http-equiv="refresh" content="2;url=${esc(r.destino)}"><title>Abrindo o WhatsApp</title><style>body{margin:0;min-height:100vh;display:grid;place-items:center;padding:24px;box-sizing:border-box;font:17px/1.5 "Segoe UI",system-ui,sans-serif;background:#f8f4f1;color:#1c120a;text-align:center}main{max-width:23rem}h1{font-size:25px;margin:0 0 8px}p{margin:0 0 22px;color:#60534a}a.b{display:block;background:#a04901;color:#fff;text-decoration:none;font-weight:600;border-radius:99px;padding:15px 24px}small{display:block;margin-top:26px;color:#70645c;font-size:13px}small a{color:#a04901}</style><main><h1>Abrindo o WhatsApp…</h1><p>Se não abrir sozinho, toque no botão. É só enviar a mensagem que já vem pronta.</p><a class="b" href="${esc(r.destino)}">Abrir o WhatsApp</a>${r.codigo ? `<small>Guardamos este clique para medir nossos anúncios. Se você comprar, avisamos a Meta (Facebook e Instagram), com seu telefone protegido por código. <a href="?sem=${r.codigo}">Prefiro não ser medido</a></small>` : ''}</main></html>`); return;
      }
      if (url.pathname.startsWith('/e/')) {
        const p = um('SELECT * FROM entregaveis WHERE slug=? AND publicado=1', url.pathname.slice(3)); exigir(p, 'Página não encontrada', 404);
        const corpo = paragrafos(p.conteudo);
        res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
        res.end(`<!doctype html><html lang="pt-BR"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><meta name="robots" content="noindex"><title>${esc(p.titulo)}</title><style>body{font:18px/1.65 Georgia,serif;max-width:40rem;margin:3rem auto;padding:0 1.2rem;color:#352a22;background:#fbfaf6}h1,h2{line-height:1.2}a{color:#17606d;overflow-wrap:anywhere}</style><h1>${esc(p.titulo)}</h1>${corpo}</html>`); return;
      }
      if (url.pathname === '/SkalaData.apk') { // instalador do app, para baixar pelo próprio celular
        const f = join(AQUI, 'android-app', 'SkalaData.apk'); let tam; try { tam = statSync(f).size; } catch { throw new Falha(404, 'O app não está nesta instalação'); }
        res.writeHead(200, { 'content-type': 'application/vnd.android.package-archive', 'content-length': tam, 'content-disposition': 'attachment; filename="ScalaBot.apk"', 'cache-control': 'no-cache' });
        if (req.method === 'HEAD') return res.end(); createReadStream(f).on('error', () => res.destroy()).pipe(res); return;
      }
      const a = ARQUIVOS[url.pathname]; exigir(a, 'Não encontrado', 404);
      const dados = await readFile(join(AQUI, 'public', a[0]));
      res.writeHead(200, { 'content-type': `${a[1]}; charset=utf-8`, 'cache-control': 'no-cache' }); res.end(dados);
    } catch (e) {
      if (res.headersSent) return res.end();
      if (e instanceof Falha) return json(e.codigo, { erro: e.message });
      if (/UNIQUE constraint/.test(e.message)) return json(409, { erro: 'Já existe um cadastro com esse dado' });
      if (/FOREIGN KEY|NOT NULL|cannot be bound/.test(e.message)) return json(400, { erro: 'Dados incompletos ou inválidos' });
      console.error(e); json(500, { erro: 'Erro interno' });
    }
  });
  const publico = () => um("SELECT valor FROM config WHERE chave='endereco_publico'")?.valor ?? '';
  const entregador = criarEntregador(db, { agora, avisar, correio, endereco: publico, ...(mandarEmail ? { mandar: mandarEmail } : {}) }), vsl = criarVsl(db, { agora, avisar });
  const refazerGasto = () => { const c = meta.estado(); if (c.conectado && c.moeda !== 'BRL') { const a = meta.converter(); rodar('UPDATE meta_conta SET erro=? WHERE id=1', a); } };
  const cambio = criarCambio(db, { buscar, agora, avisar, aoMudar: refazerGasto });
  const saidas = criarSaidas(db, { buscar, agora, avisar, aoVender: (v) => motor.vendeu(v), naVenda: (v) => rastreio.vendeu(v), enviarZap: (x, ...a) => enviarZap(contingencia.usar(x), ...a) });
  async function enviarZap(conexaoId, numero, texto) {
    if (!um('SELECT 1 FROM conexoes WHERE id=?', conexaoId)) throw new Error('A conexão de WhatsApp dos avisos não existe mais');
    rodar('INSERT OR IGNORE INTO contatos(nome,telefone,importado,nome_de,criado) VALUES(?,?,1,?,?)', 'Avisos de venda', numero, 'manual', agora());
    const r = await motor.enviar(motor.acharConversa(um('SELECT id FROM contatos WHERE telefone=?', numero).id, conexaoId).id, texto, 'sistema');
    if (r.erro) throw new Error(r.erro);
  }
  const relogioCopia = cambioSozinho ? setInterval(contingencia.copiaDoDia, 60e3) : null;
  const relogio = setInterval(() => { try { contingencia.girar(); } catch (e) { console.error('contingência:', e.message); } motor.girar(); pix.girar().catch((e) => console.error('pix:', e.message)); recados.girar().catch((e) => console.error('e-mails da compra:', e.message)); rastreio.girar().catch((e) => console.error('conversões:', e.message)); saidas.girar().catch((e) => console.error('saídas:', e.message)); entregador.girar().catch((e) => console.error('entrega:', e.message)); }, 1000), relogioMeta = setInterval(() => meta.conferir(), 60e3);
  meta.conferir(); rastreio.limpar(); vsl.limpar(); const relogioLimpeza = setInterval(() => { rastreio.limpar(); vsl.limpar(); }, 6 * 3600e3);
  const relogioCambio = cambioSozinho ? setInterval(() => cambio.conferir(ouvintes.size > 0), 5e3) : null; if (cambioSozinho) cambio.conferir(true);
  servidor.on('close', () => { clearInterval(relogio); clearInterval(relogioMeta); clearInterval(relogioCambio); clearInterval(relogioLimpeza); clearInterval(relogioCopia); wa.fechar(); });
  for (const x of todos("SELECT id FROM conexoes WHERE tipo='qr' AND ativo=1")) if (wa.temSessao(x.id)) wa.ligar(x.id);
  servidor.keepAliveTimeout = 65e3; // com o computador carregado, 5 s derrubava conexões paradas
  return { servidor, motor, pix, recados, db, wa, meta, saidas, cambio, rastreio, pagamentos, entregador, vsl, contingencia };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { servidor } = criarApp({ banco: process.env.SKALA_DB || join(AQUI, 'data', 'skaladata.db'), cambioSozinho: true, maxConexoes: Math.max(0, parseInt(process.env.SKALA_CONEXOES, 10) || 0), /* plano: 2 Basic, 5 Pro, 10 Enterprise; vazio = sem limite */ chaves: () => lerEnv(process.env.SKALA_ENV || join(AQUI, '.env')), chavePix: () => lerChavePix(process.env.SKALA_ENV || join(AQUI, '.env')), certificado: () => lerCertificado(join(AQUI, 'data')), correio: () => lerCorreio(process.env.SKALA_ENV || join(AQUI, '.env')) });
  const porta = Number(process.env.PORT) || 4390;
  servidor.listen(porta, process.env.HOST || '127.0.0.1', () => console.log(`ScalaBot em http://localhost:${porta}`));
}
