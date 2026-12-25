// E-mails da compra com a marca da loja: um com o Pix, outro quando o pagamento cai.
// Só entram na fila se o e-mail da loja estiver no .env na hora, para ninguém receber recado velho quando você ligar.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import QRCode from 'qrcode';
import { emailCerto, mandarEmail } from './correio.mjs';
import { emReais } from './pix.mjs';
const MIN = 60e3, ESPERAS = [MIN, 5 * MIN, 30 * MIN, 2 * 60 * MIN], VALE = 20 * 60 * MIN;
const esc = (t) => String(t ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

// Cores e faixa com a logo de cada produto. As faixas saem de marca/email.
const MARCAS = [
  { nome: 'solyn', fundo: '#0f0a06', cartao: '#1b120b', linha: '#3a2414', cor: '#ff8a2b', sobre: '#1d0c02', apoio: '#d3b9a5' },
  { nome: 'colmeia', fundo: '#0a0a0c', cartao: '#141519', linha: '#2a2d33', cor: '#35c977', sobre: '#04150b', apoio: '#b9bdc6' },
], PADRAO = { ...MARCAS[0], nome: null };
const marcaDe = (produto) => MARCAS.find((m) => String(produto).toLowerCase().startsWith(m.nome)) ?? PADRAO;
const faixa = (m) => { try { return m.nome ? readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'marca', 'email', `${m.nome}.jpg`)) : null; } catch { return null; } };

export function criarRecados(db, { agora = Date.now, avisar = () => {}, correio = () => ({}), numero = () => null, mandar = mandarEmail } = {}) {
  const um = (s, ...a) => db.prepare(s).get(...a), todos = (s, ...a) => db.prepare(s).all(...a), rodar = (s, ...a) => db.prepare(s).run(...a);
  db.exec(`CREATE TABLE IF NOT EXISTS recados(id INTEGER PRIMARY KEY, pix_id INTEGER NOT NULL REFERENCES pix(id) ON DELETE CASCADE, tipo TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'fila', tentativas INTEGER NOT NULL DEFAULT 0, resposta TEXT, proximo_em INTEGER NOT NULL, criado INTEGER NOT NULL, enviado_em INTEGER, UNIQUE(pix_id,tipo));
  UPDATE recados SET status='fila' WHERE status='enviando';`);
  const pronto = () => { const c = correio(); return !!(c.usuario && c.senha); };
  const guardar = (tipo, pixId) => { if (pixId && pronto() && emailCerto(um('SELECT email FROM pix WHERE id=?', pixId)?.email ?? '')) rodar('INSERT OR IGNORE INTO recados(pix_id,tipo,proximo_em,criado) VALUES(?,?,?,?)', pixId, tipo, agora(), agora()); };
  const gerou = (pixId) => guardar('pix', pixId);
  const pagou = (vendaId) => { const x = um('SELECT id FROM pix WHERE venda_id=? ORDER BY id DESC', vendaId); if (!x) return; rodar("UPDATE recados SET status='cancelado', resposta='O cliente já pagou' WHERE pix_id=? AND tipo='pix' AND status='fila'", x.id); guardar('pago', x.id); };

  async function carta(tipo, x) {
    const m = marcaDe(x.produto), pix = tipo === 'pix', temNome = x.nome && !/^\d+$/.test(String(x.nome).split(' ')[0]), oi = temNome ? `Olá, ${String(x.nome).split(' ')[0]}!` : 'Olá!', valor = emReais(x.valor);
    const titulo = pix ? 'O seu Pix está pronto' : 'Pagamento confirmado', abre = pix ? 'O seu pedido já está separado. Falta só o pagamento.' : 'Deu tudo certo. Obrigado pela confiança!';
    const passos = pix ? [['Abra o app do seu banco', 'Entre na área Pix.'], ['Aponte a câmera ou cole o código', 'No celular, use Pix copia e cola.'], ['Confirme o pagamento', 'O código vale por 24 horas.']] : [['O seu acesso chega no WhatsApp', 'O arquivo e o passo a passo vão na nossa conversa.'], ['Instale com calma', 'Se travar em alguma parte, é só chamar.'], ['Teste por 7 dias', 'Se não gostar, a gente devolve o seu dinheiro.']];
    const tel = numero(x.conversa_id), volta = tel ? `https://wa.me/${tel}` : null, rodape = `Você recebeu este e-mail porque fez um pedido do ${x.produto}. O pagamento é processado pelo Mercado Pago. Ficou com dúvida? Responda este e-mail.`;
    const topo = faixa(m), imagens = topo ? [{ cid: 'faixa.jpg', mime: 'image/jpeg', dados: topo }] : [];
    if (pix) imagens.push({ cid: 'pix.png', mime: 'image/png', dados: await QRCode.toBuffer(x.codigo, { width: 440, margin: 2, errorCorrectionLevel: 'L' }) });
    const tabela = 'role="presentation" cellpadding="0" cellspacing="0" border="0"', fonte = "font-family:Inter,'Segoe UI',Helvetica,Arial,sans-serif";
    const linhaPasso = ([t, d], i) => `<tr><td width="46" valign="top" style="padding:0 0 18px"><table ${tabela}><tr><td width="32" height="32" align="center" bgcolor="${m.cor}" style="border-radius:16px;${fonte};font-size:15px;font-weight:700;color:${m.sobre}">${i + 1}</td></tr></table></td><td valign="top" style="padding:3px 0 18px;${fonte};font-size:16px;line-height:1.45;color:${m.apoio}"><b style="color:#ffffff">${t}</b><br>${d}</td></tr>`;
    return { para: x.email, nome: x.produto, paraNome: temNome ? x.nome : '', assunto: pix ? `🧡 ${x.produto}: o seu Pix está pronto` : `✅ ${x.produto}: pagamento confirmado`, imagens,
      texto: [oi, `${titulo}. ${abre}`, `Produto: ${x.produto}\nValor: ${valor}, pagamento único`, ...(pix ? [`Pix copia e cola:\n${x.codigo}`] : []), passos.map(([t, d], i) => `${i + 1}. ${t}. ${d}`).join('\n'), ...(volta ? [`Voltar para a conversa: ${volta}`] : []), rodape].join('\n\n'),
      html: `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><meta name="color-scheme" content="dark"><meta name="supported-color-schemes" content="dark"><title>${titulo}</title></head><body bgcolor="${m.fundo}" style="margin:0;padding:0;background:${m.fundo}"><div style="display:none;max-height:0;overflow:hidden">${esc(oi)} ${abre} ${esc(valor)}</div>
<table ${tabela} width="100%" bgcolor="${m.fundo}"><tr><td align="center" style="padding:24px 12px"><table ${tabela} width="100%" bgcolor="${m.cartao}" style="max-width:560px;border:1px solid ${m.linha};border-radius:24px;overflow:hidden">
<tr><td bgcolor="${m.fundo}" align="center" style="${fonte};font-size:34px;font-weight:700;color:#ffffff;line-height:0">${topo ? `<img src="cid:faixa.jpg" width="560" alt="${esc(x.produto)}" style="display:block;width:100%;height:auto;border:0;border-radius:23px 23px 0 0">` : `<span style="display:block;padding:44px 24px;line-height:1.2">${esc(x.produto)}</span>`}</td></tr>
<tr><td align="center" style="padding:34px 28px 0;${fonte}"><h1 style="margin:0 0 10px;font-size:31px;line-height:1.15;letter-spacing:-.02em;color:#ffffff">${titulo}</h1><p style="margin:0;font-size:17px;line-height:1.5;color:${m.apoio}">${esc(oi)} ${abre}</p></td></tr>
<tr><td style="padding:26px 28px 0"><table ${tabela} width="100%" bgcolor="${m.cor}" style="border-radius:18px"><tr><td style="padding:20px 22px;${fonte};font-size:17px;font-weight:700;color:${m.sobre}">${esc(x.produto)}<br><span style="font-size:14px;font-weight:400">pagamento único</span></td><td align="right" style="padding:20px 22px;${fonte};font-size:29px;font-weight:700;letter-spacing:-.02em;white-space:nowrap;color:${m.sobre}">${esc(valor)}</td></tr></table></td></tr>
${pix ? `<tr><td align="center" style="padding:26px 28px 0"><table ${tabela} bgcolor="#ffffff" style="border-radius:20px"><tr><td style="padding:10px"><img src="cid:pix.png" width="220" height="220" alt="QR Code do seu Pix" style="display:block;border:0"></td></tr></table></td></tr>
<tr><td style="padding:24px 28px 0;${fonte}"><p style="margin:0 0 10px;font-size:15px;font-weight:700;color:#ffffff">Pix copia e cola</p><div style="padding:16px;border:1px solid ${m.cor};border-radius:14px;background:${m.fundo};font:13px/1.6 Consolas,'Courier New',monospace;color:#ffffff;word-break:break-all">${esc(x.codigo)}</div></td></tr>` : ''}
<tr><td style="padding:30px 28px 0"><table ${tabela} width="100%">${passos.map(linhaPasso).join('')}</table></td></tr>
${volta ? `<tr><td align="center" style="padding:8px 28px 0"><table ${tabela} width="100%"><tr><td align="center" bgcolor="${m.cor}" style="border-radius:16px"><a href="${volta}" style="display:block;padding:17px 20px;${fonte};font-size:17px;font-weight:700;color:${m.sobre};text-decoration:none">Voltar para o WhatsApp</a></td></tr></table></td></tr>` : ''}
<tr><td align="center" style="padding:28px 28px 32px;${fonte};font-size:13px;line-height:1.55;color:${m.apoio}">${esc(rodape)}</td></tr></table></td></tr></table></body></html>` };
  }
  let girando = false;
  async function girar() {
    if (girando || !pronto()) return; girando = true;
    try {
      const l = todos("SELECT r.id rid,r.tipo,r.tentativas,r.criado rcriado,x.*,p.nome produto,c.nome FROM recados r JOIN pix x ON x.id=r.pix_id LEFT JOIN produtos p ON p.id=x.produto_id LEFT JOIN contatos c ON c.id=x.contato_id WHERE r.status='fila' AND r.proximo_em<=? ORDER BY r.id LIMIT 3", agora());
      for (const x of l) {
        const velho = x.tipo === 'pix' ? x.status !== 'esperando' || agora() - x.criado > VALE : x.status !== 'pago';
        if (velho || !x.produto) { rodar("UPDATE recados SET status='cancelado', resposta='Não fazia mais sentido enviar' WHERE id=?", x.rid); continue; }
        rodar("UPDATE recados SET status='enviando' WHERE id=?", x.rid); let ok = true, resposta = 'Enviado', espera = null;
        try { await mandar(correio(), await carta(x.tipo, x)); } catch (e) { ok = false; resposta = e.message.slice(0, 220); espera = e.conta ? 10 * MIN : e.fixo ? null : ESPERAS[x.tentativas] ?? null; if (e.conta) x.tentativas--; }
        rodar('UPDATE recados SET status=?, tentativas=?, resposta=?, proximo_em=?, enviado_em=? WHERE id=?', ok ? 'enviado' : espera ? 'fila' : 'falhou', x.tentativas + 1, resposta, espera ? agora() + espera : 0, ok ? agora() : null, x.rid);
      }
      if (l.length) avisar('envios');
    } finally { girando = false; }
  }
  const estado = () => ({ recados: todos('SELECT r.id,r.tipo,r.status,r.resposta,r.criado,x.email para,p.nome produto FROM recados r JOIN pix x ON x.id=r.pix_id LEFT JOIN produtos p ON p.id=x.produto_id ORDER BY r.id DESC LIMIT 20') });
  async function testar(para) { // manda a confirmação de verdade, marcada como teste, para ver o visual na caixa de entrada
    if (!pronto()) throw new Error('Falta o e-mail de envio no arquivo .env'); para = String(para ?? '').trim().toLowerCase(); if (!emailCerto(para)) throw new Error('Confira o e-mail');
    const p = um("SELECT nome,preco FROM produtos WHERE moeda='BRL' ORDER BY nome LIKE 'Solyn%' DESC, id LIMIT 1") ?? { nome: 'Seu produto', preco: 1990 }, k = await carta('pago', { email: para, nome: '', produto: p.nome, valor: p.preco });
    await mandar(correio(), { ...k, assunto: `Teste do SkalaData: ${k.assunto}` });
  }
  return { gerou, pagou, girar, estado, carta, testar };
}
