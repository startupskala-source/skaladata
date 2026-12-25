// Envio de e-mail por SMTP com conexão segura. A senha fica no arquivo .env e nunca vai para o banco nem para a tela.
import net from 'node:net';
import tls from 'node:tls';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';

export const emailCerto = (t) => typeof t === 'string' && t.length <= 254 && /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]{1,64}@(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,24}$/i.test(t);
export function lerCorreio(caminho) {
  let t = ''; try { t = readFileSync(caminho, 'utf8').replace(/^\uFEFF/, ''); } catch { /* sem arquivo */ }
  const v = {}; for (const l of t.split(/\r?\n/)) { const m = l.match(/^\s*(EMAIL_[A-Z]+)\s*=\s*(.*?)\s*$/); if (m) v[m[1]] = m[2].replace(/^(["'])(.*)\1$/, '$2').trim(); }
  const servidor = v.EMAIL_SERVIDOR || 'smtp.gmail.com', usuario = v.EMAIL_USUARIO || '';
  // O Google mostra a senha de app em blocos separados por espaço, mas ela vale sem eles.
  return { servidor, porta: Number(v.EMAIL_PORTA) || 465, usuario, senha: servidor === 'smtp.gmail.com' ? (v.EMAIL_SENHA || '').replace(/\s/g, '') : v.EMAIL_SENHA || '', de: v.EMAIL_DE || usuario, nome: v.EMAIL_NOME || '' };
}

const linha = (t) => String(t ?? '').replace(/[\u0000-\u001f\u007f]+/g, ' ').trim(); // sem quebra: ninguém injeta cabeçalho pelo nome
const b64 = (t) => Buffer.from(t, 'utf8').toString('base64'), dobrar = (t) => b64(t).replace(/.{76}/g, '$&\r\n');
function palavra(t) { // assunto e nomes com acento, em pedaços que cabem na linha
  t = linha(t); if (/^[\x20-\x7e]*$/.test(t) && t.length < 60) return t;
  const l = []; let p = ''; for (const c of t) { if (Buffer.byteLength(p + c) > 42) { l.push(p); p = ''; } p += c; } if (p) l.push(p); return l.map((x) => `=?UTF-8?B?${b64(x)}?=`).join('\r\n ');
}
const pessoa = (nome, email) => { const n = palavra(nome); return n ? `${n.startsWith('=?') ? n : `"${n.replace(/["\\]/g, '')}"`} <${email}>` : `<${email}>`; };
export function montarCarta({ de, nome, para, paraNome, assunto, texto, html, imagens = [] }, agora = Date.now()) {
  // As imagens vão dentro da carta (cid:nome): aparecem sem o cliente precisar liberar.
  const f = `skala-${randomUUID()}`, junto = `junto-${randomUUID()}`, figura = (i) => `--${junto}\r\nContent-Type: ${i.mime}\r\nContent-Transfer-Encoding: base64\r\nContent-ID: <${i.cid}>\r\nContent-Disposition: inline; filename="${i.cid}"\r\n\r\n${i.dados.toString('base64').replace(/.{76}/g, '$&\r\n')}\r\n`, parte = (tipo, t) => `--${f}\r\nContent-Type: ${tipo}; charset=utf-8\r\nContent-Transfer-Encoding: base64\r\n\r\n${dobrar(t)}\r\n`;
  return [`From: ${pessoa(nome, de)}`, `To: ${pessoa(paraNome, para)}`, `Subject: ${palavra(assunto)}`, `Date: ${new Date(agora).toUTCString().replace('GMT', '+0000')}`, `Message-ID: <${randomUUID()}@${de.split('@')[1]}>`, 'MIME-Version: 1.0', `Content-Type: multipart/alternative; boundary="${f}"`, '', `${parte('text/plain', texto)}${imagens.length ? `--${f}\r\nContent-Type: multipart/related; boundary="${junto}"\r\n\r\n${parte('text/html', html).replace(f, junto)}${imagens.map(figura).join('')}--${junto}--\r\n` : parte('text/html', html)}--${f}--`, ''].join('\r\n');
}

const falha = (msg, o) => Object.assign(new Error(msg), o);
const ligar = (c) => (c.porta === 465 ? tls.connect({ host: c.servidor, port: c.porta, servername: c.servidor }) : net.connect({ host: c.servidor, port: c.porta }));
const proteger = (s, c) => tls.connect({ socket: s, servername: c.servidor });
export async function mandarEmail(conta, carta, { abrir = ligar, subirTls = proteger, prazo = 25000 } = {}) {
  if (!emailCerto(carta.para)) throw falha('O e-mail do cliente está errado', { fixo: true });
  if (!emailCerto(conta.de)) throw falha('O e-mail de envio no arquivo .env está errado', { conta: true });
  let s, buf = '', fila = null, morreu = null, seguro = conta.porta === 465;
  const acabar = (e) => { morreu ??= e; if (fila) { const f = fila; fila = null; f.erro(morreu); } };
  const resposta = () => { // uma resposta pode ter várias linhas: 250-… 250-… 250 …
    for (let i = 0; ;) { const f = buf.indexOf('\n', i); if (f < 0) return null; const l = buf.slice(i, f); i = f + 1; if (/^\d{3}-/.test(l)) continue; if (!/^\d{3}(\s|$)/.test(l)) throw new Error('O servidor de e-mail respondeu algo estranho'); const t = buf.slice(0, i).trim(); buf = buf.slice(i); return { n: Number(l.slice(0, 3)), t }; }
  };
  const tentar = () => { if (!fila) return; let r; try { r = resposta(); } catch (e) { acabar(e); return; } if (r) { const f = fila; fila = null; f.ok(r); } };
  const ouvir = (x) => { x.setEncoding('utf8'); x.on('data', (d) => { buf += d; if (buf.length > 1e5) acabar(new Error('O servidor de e-mail respondeu demais')); else tentar(); }); x.on('error', () => acabar(new Error('Não consegui falar com o servidor de e-mail'))); x.on('close', () => acabar(new Error('O servidor de e-mail desligou no meio'))); };
  const ler = () => new Promise((ok, erro) => { if (morreu) { erro(morreu); return; } fila = { ok, erro }; tentar(); });
  const dizer = (t) => { s.write(t + '\r\n'); return ler(); };
  const relogio = setTimeout(() => acabar(new Error('O servidor de e-mail não respondeu')), prazo);
  try {
    s = abrir(conta); ouvir(s);
    const passo = (r, certo, msg) => { if (!certo.includes(r.n)) throw falha(`${msg}: ${linha(r.t).slice(0, 160)}`, { fixo: r.n >= 500 }); return r; };
    passo(await ler(), [220], 'O servidor de e-mail recusou a conexão');
    const eu = 'EHLO skaladata'; let r = passo(await dizer(eu), [250], 'O servidor de e-mail não aceitou');
    if (!seguro) { // a senha só sai depois que a conexão está protegida
      if (!/STARTTLS/i.test(r.t)) throw falha('Este servidor de e-mail não tem conexão segura', { conta: true });
      passo(await dizer('STARTTLS'), [220], 'O servidor de e-mail não protegeu a conexão'); buf = '';
      s.removeAllListeners('data'); s.removeAllListeners('close'); s = subirTls(s, conta); ouvir(s); seguro = true; r = passo(await dizer(eu), [250], 'O servidor de e-mail não aceitou');
    }
    const a = await dizer(`AUTH PLAIN ${b64(`\0${conta.usuario}\0${conta.senha}`)}`); if (a.n !== 235) throw falha('O e-mail ou a senha de envio foram recusados. Confira o arquivo .env', { conta: true });
    passo(await dizer(`MAIL FROM:<${conta.de}>`), [250], 'O remetente foi recusado');
    passo(await dizer(`RCPT TO:<${carta.para}>`), [250, 251], 'O e-mail do cliente foi recusado');
    passo(await dizer('DATA'), [354], 'O servidor de e-mail não aceitou a mensagem');
    passo(await dizer(montarCarta({ de: conta.de, nome: conta.nome, ...carta }).replace(/^\./gm, '..') + '\r\n.'), [250], 'A mensagem foi recusada');
    s.write('QUIT\r\n'); return true;
  } finally { clearTimeout(relogio); morreu ??= new Error('fim'); s?.end?.(); setTimeout(() => s?.destroy?.(), 500).unref(); }
}
