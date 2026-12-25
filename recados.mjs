// E-mails da compra com a marca da loja: um com o Pix, outro quando o pagamento cai.
// Só entram na fila se o e-mail da loja estiver no .env na hora, para ninguém receber recado velho quando você ligar.
import { emailCerto, mandarEmail } from './correio.mjs';
import { emReais } from './pix.mjs';
const MIN = 60e3, ESPERAS = [MIN, 5 * MIN, 30 * MIN, 2 * 60 * MIN], VALE = 20 * 60 * MIN;
const esc = (t) => String(t ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

export function criarRecados(db, { agora = Date.now, avisar = () => {}, correio = () => ({}), mandar = mandarEmail } = {}) {
  const um = (s, ...a) => db.prepare(s).get(...a), todos = (s, ...a) => db.prepare(s).all(...a), rodar = (s, ...a) => db.prepare(s).run(...a);
  db.exec(`CREATE TABLE IF NOT EXISTS recados(id INTEGER PRIMARY KEY, pix_id INTEGER NOT NULL REFERENCES pix(id) ON DELETE CASCADE, tipo TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'fila', tentativas INTEGER NOT NULL DEFAULT 0, resposta TEXT, proximo_em INTEGER NOT NULL, criado INTEGER NOT NULL, enviado_em INTEGER, UNIQUE(pix_id,tipo));
  UPDATE recados SET status='fila' WHERE status='enviando';`);
  const pronto = () => { const c = correio(); return !!(c.usuario && c.senha); };
  const guardar = (tipo, pixId) => { if (pixId && pronto() && emailCerto(um('SELECT email FROM pix WHERE id=?', pixId)?.email ?? '')) rodar('INSERT OR IGNORE INTO recados(pix_id,tipo,proximo_em,criado) VALUES(?,?,?,?)', pixId, tipo, agora(), agora()); };
  const gerou = (pixId) => guardar('pix', pixId);
  const pagou = (vendaId) => { const x = um('SELECT id FROM pix WHERE venda_id=? ORDER BY id DESC', vendaId); if (!x) return; rodar("UPDATE recados SET status='cancelado', resposta='O cliente já pagou' WHERE pix_id=? AND tipo='pix' AND status='fila'", x.id); guardar('pago', x.id); };

  function carta(tipo, x) {
    const primeiro = String(x.nome ?? '').split(' ')[0], oi = primeiro && !/^\d+$/.test(primeiro) ? `Olá, ${primeiro}!` : 'Olá!', valor = emReais(x.valor);
    const pix = tipo === 'pix', titulo = pix ? 'O seu Pix está pronto' : 'Pagamento confirmado', assunto = pix ? `🧡 ${x.produto}: o seu Pix está pronto` : `✅ ${x.produto}: pagamento confirmado`;
    const passos = pix ? ['Copie o código abaixo', 'Abra o app do seu banco e escolha Pix copia e cola', 'Cole o código e confirme'] : null;
    const fim = pix ? 'O código vale por 24 horas. Assim que o pagamento cair, avisamos por e-mail e na nossa conversa do WhatsApp.' : 'Obrigado pela confiança! O seu acesso chega na nossa conversa do WhatsApp.';
    const rodape = `Você recebeu este e-mail porque fez um pedido do ${x.produto}. O pagamento é processado pelo Mercado Pago. Ficou com dúvida? Responda este e-mail.`;
    return { para: x.email, nome: x.produto, paraNome: primeiro && !/^\d+$/.test(primeiro) ? x.nome : '', assunto,
      texto: [oi, `${titulo}.`, `Produto: ${x.produto}\nValor: ${valor}, pagamento único`, ...(pix ? [passos.map((p, i) => `${i + 1}. ${p}`).join('\n'), x.codigo] : []), fim, rodape].join('\n\n'),
      html: `<!doctype html><html lang="pt-BR"><body style="margin:0;background:#f6f2ee;font-family:Arial,sans-serif;color:#1c1310"><table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:32px 16px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#ffffff;border-radius:18px;overflow:hidden">
<tr><td style="background:#160b06;padding:26px 32px;color:#ffffff;font-size:20px;font-weight:bold">${esc(x.produto)}</td></tr><tr><td style="height:4px;background:#ff7a1a;font-size:0;line-height:0">&nbsp;</td></tr>
<tr><td style="padding:32px;font-size:16px;line-height:1.55"><p style="margin:0 0 10px;font-size:26px;line-height:1.2;font-weight:bold">${titulo} ${pix ? '🧡' : '✅'}</p><p style="margin:0 0 22px">${esc(oi)} ${pix ? 'O seu pedido já está separado.' : 'Recebemos o seu pagamento.'}</p>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#fbf4ee;border-radius:12px"><tr><td style="padding:16px 18px">📦 <b>${esc(x.produto)}</b></td><td align="right" style="padding:16px 18px;white-space:nowrap"><b>${esc(valor)}</b><br><span style="font-size:13px;color:#6d5a50">pagamento único</span></td></tr></table>
${pix ? `<p style="margin:26px 0 8px;font-weight:bold">Como pagar</p><ol style="margin:0 0 18px;padding-left:22px">${passos.map((p) => `<li style="margin:0 0 6px">${p}</li>`).join('')}</ol><div style="border:1px dashed #d9793a;border-radius:12px;padding:16px;font:13px/1.5 'Courier New',monospace;word-break:break-all">${esc(x.codigo)}</div>` : ''}
<p style="margin:24px 0 0">${fim}</p></td></tr><tr><td style="padding:18px 32px 26px;border-top:1px solid #efe6df;font-size:13px;line-height:1.5;color:#6d5a50">${esc(rodape)}</td></tr></table></td></tr></table></body></html>` };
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
        try { await mandar(correio(), carta(x.tipo, x)); } catch (e) { ok = false; resposta = e.message.slice(0, 220); espera = e.conta ? 10 * MIN : e.fixo ? null : ESPERAS[x.tentativas] ?? null; if (e.conta) x.tentativas--; }
        rodar('UPDATE recados SET status=?, tentativas=?, resposta=?, proximo_em=?, enviado_em=? WHERE id=?', ok ? 'enviado' : espera ? 'fila' : 'falhou', x.tentativas + 1, resposta, espera ? agora() + espera : 0, ok ? agora() : null, x.rid);
      }
      if (l.length) avisar('envios');
    } finally { girando = false; }
  }
  const estado = () => ({ recados: todos('SELECT r.id,r.tipo,r.status,r.resposta,r.criado,x.email para,p.nome produto FROM recados r JOIN pix x ON x.id=r.pix_id LEFT JOIN produtos p ON p.id=x.produto_id ORDER BY r.id DESC LIMIT 20') });
  return { gerou, pagou, girar, estado, carta };
}
