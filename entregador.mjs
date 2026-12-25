// Pagou, recebe: manda por e-mail um link só do comprador, que abre a página de entrega e baixa o arquivo.
import { randomBytes } from 'node:crypto';
import { emailCerto, mandarEmail } from './correio.mjs';
const MIN = 60e3, ESPERAS = [MIN, 5 * MIN, 30 * MIN, 2 * 60 * MIN, 6 * 60 * MIN, 24 * 60 * MIN];
const esc = (t) => String(t ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

export function criarEntregador(db, { agora = Date.now, avisar = () => {}, correio = () => ({}), endereco = () => '', mandar = mandarEmail } = {}) {
  const um = (s, ...a) => db.prepare(s).get(...a), todos = (s, ...a) => db.prepare(s).all(...a), rodar = (s, ...a) => db.prepare(s).run(...a);
  rodar("UPDATE envios SET status='fila' WHERE status='enviando'"); // o programa fechou no meio de um envio
  const pronto = () => { const c = correio(); return !!(c.usuario && c.senha); };
  const falta = () => (!pronto() ? 'Falta o e-mail de envio no arquivo .env' : !endereco() ? 'Falta o SkalaData estar num servidor (Endereço do sistema)' : null);

  // Roda dentro do mesmo registro da compra: a venda e o envio entram juntos ou não entram.
  function pagou(vendaId, produto, cliente) {
    if (!produto?.entrega_email) return null;
    const ja = um('SELECT * FROM envios WHERE venda_id=?', vendaId);
    if (ja) { if (ja.status === 'cancelado') rodar("UPDATE envios SET status=CASE WHEN enviado_em IS NULL THEN 'fila' ELSE 'enviado' END, resposta=NULL, proximo_em=? WHERE id=?", agora(), ja.id); return ja.id; }
    const para = String(cliente?.email ?? '').trim().toLowerCase(), erro = !emailCerto(para) ? 'A compra veio sem um e-mail válido' : !produto.entregavel_id ? 'O produto está sem entregável' : null;
    return Number(rodar('INSERT INTO envios(venda_id,produto_id,para,nome,token,status,resposta,proximo_em,criado) VALUES(?,?,?,?,?,?,?,?,?)', vendaId, produto.id, para.slice(0, 254), String(cliente?.name ?? '').replace(/\s+/g, ' ').trim().slice(0, 120), randomBytes(24).toString('base64url'), erro ? 'falhou' : 'fila', erro, agora(), agora()).lastInsertRowid);
  }
  const estornou = (vendaId) => rodar("UPDATE envios SET status='cancelado', resposta='Venda estornada: o link parou de abrir' WHERE venda_id=?", vendaId).changes;

  function carta(en, produto) {
    const link = `${endereco()}/r/${en.token}`, primeiro = en.nome.split(' ')[0], oi = primeiro ? `Olá, ${primeiro}!` : 'Olá!';
    return { para: en.para, paraNome: en.nome, assunto: `${produto}: seu acesso chegou`,
      texto: `${oi}\n\nSeu pagamento foi confirmado. Este é o seu acesso ao ${produto}:\n${link}\n\nO link é só seu. Guarde este e-mail para baixar de novo quando precisar.\n\nFicou com dúvida? Responda este e-mail.`,
      html: `<!doctype html><html lang="pt-BR"><body style="margin:0;background:#f4f4f6;font-family:Arial,sans-serif;color:#111116"><table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:32px 16px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#ffffff;border-radius:16px"><tr><td style="padding:36px 32px;font-size:17px;line-height:1.55"><p style="margin:0 0 8px;font-size:26px;line-height:1.2;font-weight:bold">${esc(produto)}</p><p style="margin:0 0 20px">${esc(oi)} Seu pagamento foi confirmado.</p><p style="margin:0 0 24px"><a href="${esc(link)}" style="display:inline-block;background:#b45300;color:#ffffff;text-decoration:none;font-weight:bold;padding:16px 28px;border-radius:12px">Abrir o meu acesso</a></p><p style="margin:0 0 20px;font-size:14px;color:#575763">Se o botão não abrir, copie este endereço:<br><a href="${esc(link)}" style="color:#575763;word-break:break-all">${esc(link)}</a></p><p style="margin:0;font-size:14px;color:#575763">O link é só seu. Guarde este e-mail para baixar de novo quando precisar. Ficou com dúvida? Responda este e-mail.</p></td></tr></table></td></tr></table></body></html>` };
  }
  async function enviar(en) {
    if (!rodar("UPDATE envios SET status='enviando' WHERE id=? AND status IN('fila','falhou','enviado')", en.id).changes) return { ok: false, resposta: 'Este envio está parado' };
    let ok = true, resposta = 'Enviado', fixo = false, espera = null; const n = en.tentativas + 1;
    try { await mandar(correio(), carta(en, um('SELECT nome FROM produtos WHERE id=?', en.produto_id)?.nome ?? 'Seu produto')); } catch (e) { ok = false; resposta = e.message.slice(0, 220); fixo = !!e.fixo; espera = e.conta ? 10 * MIN : fixo ? null : ESPERAS[n - 1] ?? null; if (e.conta) en.tentativas--; }
    // se a venda foi estornada enquanto o e-mail saía, o cancelamento vale mais
    rodar("UPDATE envios SET status=?, tentativas=?, resposta=?, proximo_em=?, enviado_em=CASE WHEN ? THEN ? ELSE enviado_em END WHERE id=? AND status='enviando'", ok ? 'enviado' : espera ? 'fila' : 'falhou', en.tentativas + 1, resposta, espera ? agora() + espera : 0, ok ? 1 : 0, agora(), en.id);
    return { ok, resposta };
  }
  let girando = false;
  async function girar() {
    if (girando || falta()) return; girando = true;
    try { const l = todos("SELECT * FROM envios WHERE status='fila' AND proximo_em<=? ORDER BY id LIMIT 3", agora()); for (const en of l) await enviar(en); if (l.length) avisar('envios'); } finally { girando = false; }
  }
  async function reenviar(id, para) {
    const en = um('SELECT * FROM envios WHERE id=?', id); if (!en) throw new Error('Envio não encontrado'); if (en.status === 'cancelado') throw new Error('A venda foi estornada'); if (en.status === 'enviando') throw new Error('Já está sendo enviado');
    para = String(para ?? en.para).trim().toLowerCase(); if (!emailCerto(para)) throw new Error('Confira o e-mail do cliente');
    if (!um('SELECT entregavel_id e FROM produtos WHERE id=?', en.produto_id)?.e) throw new Error('Escolha o entregável no produto antes de enviar');
    rodar("UPDATE envios SET para=?, status='fila', tentativas=0, resposta=NULL, proximo_em=? WHERE id=?", para, agora(), id); const f = falta(); if (f) throw new Error(`Ficou na fila. ${f}`);
    const r = await enviar(um('SELECT * FROM envios WHERE id=?', id)); avisar('envios'); if (!r.ok) throw new Error(r.resposta);
  }
  async function testar(para) {
    if (!pronto()) throw new Error('Falta o e-mail de envio no arquivo .env'); para = String(para ?? '').trim().toLowerCase(); if (!emailCerto(para)) throw new Error('Confira o e-mail');
    await mandar(correio(), { para, paraNome: '', assunto: 'Teste do SkalaData', texto: 'Funcionou. É deste endereço que os seus clientes vão receber o produto.', html: '<p style="font:17px/1.5 Arial,sans-serif">Funcionou. É deste endereço que os seus clientes vão receber o produto.</p>' });
  }
  function abrir(token, marca) {
    if (!/^[\w-]{32}$/.test(token)) return null; const en = um('SELECT * FROM envios WHERE token=?', token); if (!en || en.status === 'cancelado') return null;
    const p = um('SELECT e.* FROM produtos p JOIN entregaveis e ON e.id=p.entregavel_id WHERE p.id=?', en.produto_id); if (!p) return null;
    if (marca === 'abriu') rodar('UPDATE envios SET aberto_em=COALESCE(aberto_em,?) WHERE id=?', agora(), en.id); if (marca === 'baixou') rodar('UPDATE envios SET downloads=downloads+1 WHERE id=?', en.id);
    return { ...p, nome: en.nome };
  }
  const estado = () => { const c = correio(); return { pronto: pronto(), de: pronto() ? c.de : '', falta: falta(), fila: um("SELECT COUNT(*) n FROM envios WHERE status IN('fila','enviando')").n, ultimos: todos('SELECT n.id,n.para,n.nome,n.status,n.resposta,n.criado,n.enviado_em,n.aberto_em,n.downloads,p.nome produto FROM envios n LEFT JOIN produtos p ON p.id=n.produto_id ORDER BY n.id DESC LIMIT 50') }; };
  return { pagou, estornou, girar, reenviar, testar, abrir, estado, falta };
}
