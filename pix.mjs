// Pix pelo Mercado Pago (API Orders): cria a cobrança, devolve o copia e cola e pergunta de tempos em tempos se já foi pago.
// Perguntar, em vez de esperar aviso, é o que faz funcionar num computador comum, sem endereço na internet.
// A chave fica no .env e nunca vai para o banco nem para a tela.
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { emailCerto } from './correio.mjs';
const API = 'https://api.mercadopago.com', MIN = 60e3, DIA = 864e5;

export function lerChavePix(caminho) {
  try { return /^[ \t]*MP_ACCESS_TOKEN[ \t]*=[ \t]*(["']?)([^\s"']*)\1[ \t]*\r?$/m.exec(readFileSync(caminho, 'utf8').replace(/^\uFEFF/, ''))?.[2] ?? ''; } catch { return ''; }
}
const umEmail = (t) => { const m = t.match(/[^\s,;:<>()"]+@[^\s,;:<>()"]+/); const x = m?.[0].replace(/[.!?]+$/, '').toLowerCase(); return x && emailCerto(x) ? x : null; };
// aceita também "ana @gmail.com" e "ana arroba gmail ponto com"
export const acharEmail = (t) => { t = String(t ?? ''); return umEmail(t) ?? umEmail(t.replace(/\s*(@|\barroba\b)\s*/gi, '@').replace(/\s+ponto\s+/gi, '.')); };

// O que o cliente lê junto do botão: produto, valor, como pagar e o que acontece depois. *assim* vira negrito no WhatsApp.
const limpo = (t) => String(t ?? '').replace(/[*_~`]/g, '').replace(/\s+/g, ' ').trim();
export const emReais = (c) => `R$ ${(c / 100).toFixed(2).replace('.', ',').replace(/\B(?=(\d{3})+(?!\d))/g, '.')}`;
export const pedidoTxt = (nome, valor) => `📦 *${limpo(nome)}*\n💰 *${emReais(valor)}*, pagamento único`;
export const comoPagar = (nome, valor) => `${pedidoTxt(nome, valor)}

*Como pagar:*
1️⃣ Toque em *Copiar código Pix*
2️⃣ Abra o app do seu banco e escolha *Pix copia e cola*
3️⃣ Cole o código e confirme

⏰ O código vale por *24 horas*.
✅ Assim que o pagamento cair, eu te aviso por aqui.

_O botão não apareceu? Copie o código da próxima mensagem_ 👇`;

export function criarPix(db, { buscar = fetch, agora = Date.now, avisar = () => {}, chave = () => '', aoGerar = () => {}, aoPagar = () => {}, aoEstornar = () => {}, depoisDePagar = async () => {} } = {}) {
  const um = (s, ...a) => db.prepare(s).get(...a), todos = (s, ...a) => db.prepare(s).all(...a), rodar = (s, ...a) => db.prepare(s).run(...a);
  db.exec(`CREATE TABLE IF NOT EXISTS pix(id INTEGER PRIMARY KEY, referencia TEXT NOT NULL UNIQUE, pedido TEXT UNIQUE, codigo TEXT, valor INTEGER NOT NULL, status TEXT NOT NULL, contato_id INTEGER REFERENCES contatos(id) ON DELETE SET NULL, conversa_id INTEGER REFERENCES conversas(id) ON DELETE SET NULL, produto_id INTEGER REFERENCES produtos(id) ON DELETE SET NULL, venda_id INTEGER REFERENCES vendas(id) ON DELETE SET NULL, email TEXT, criado INTEGER NOT NULL, conferir_em INTEGER);
  CREATE INDEX IF NOT EXISTS ix_pix ON pix(conferir_em) WHERE conferir_em IS NOT NULL;`);
  const ligado = () => !!chave(), reais = (c) => (c / 100).toFixed(2);
  let pausa = 0, problema = null, girando = false;

  async function pedir(metodo, caminho, corpo, unica) {
    const k = chave(); if (!k) throw new Error('Falta a chave do Pix: cole em MP_ACCESS_TOKEN, no arquivo .env, e salve');
    let r; try { r = await buscar(API + caminho, { method: metodo, redirect: 'error', signal: AbortSignal.timeout(20000), headers: { authorization: `Bearer ${k}`, 'content-type': 'application/json', ...(unica ? { 'x-idempotency-key': unica } : {}) }, ...(corpo ? { body: JSON.stringify(corpo) } : {}) }); } catch { const e = new Error('Não consegui falar com o Mercado Pago. Confira a internet'); e.rede = true; throw e; }
    const j = await r.json().catch(() => ({})); if (r.ok) return j;
    if (r.status === 429) pausa = agora() + Math.min(600, Math.max(5, Number(r.headers?.get?.('retry-after')) || 30)) * 1000;
    const x = j.errors?.[0] ?? {}, texto = [x.message ?? j.message, ...(Array.isArray(x.details) ? x.details : [])].filter((t) => typeof t === 'string').join('. ').slice(0, 200);
    const e = new Error(r.status === 401 || r.status === 403 ? 'O Mercado Pago recusou a chave. Confira o MP_ACCESS_TOKEN no arquivo .env' : r.status === 429 ? 'O Mercado Pago pediu para esperar um pouco' : r.status >= 500 ? 'O Mercado Pago está fora do ar' : `O Mercado Pago não aceitou${texto ? `: ${texto}` : ` (${r.status})`}`);
    e.status = r.status; e.rede = r.status >= 500; throw e;
  }

  // Quem pede de novo recebe o mesmo Pix enquanto ele vale, para não pagar dois.
  const gerando = new Map(); // dois cliques seguidos esperam o mesmo Pix
  function gerar(d) {
    const k = `${d.contatoId}:${d.produtoId}`; if (!gerando.has(k)) gerando.set(k, criar(d).finally(() => gerando.delete(k))); return gerando.get(k);
  }
  async function criar({ conversaId, contatoId, produtoId, email }) {
    const p = um('SELECT * FROM produtos WHERE id=?', produtoId); if (!p) throw new Error('Produto não encontrado');
    if (p.moeda !== 'BRL' || p.preco < 100) throw new Error('O Pix é só para produto em reais, a partir de R$ 1,00'); if (!emailCerto(email)) { const e = new Error('Falta o e-mail do cliente para gerar o Pix'); e.semEmail = true; throw e; }
    const igual = um("SELECT * FROM pix WHERE contato_id=? AND produto_id=? AND valor=? AND status='esperando' AND criado>? ORDER BY id DESC", contatoId, p.id, p.preco, agora() - DIA + 30 * MIN); if (igual) return igual;
    const ref = `skala-${randomUUID()}`, id = Number(rodar("INSERT INTO pix(referencia,valor,status,contato_id,conversa_id,produto_id,email,criado) VALUES(?,?,'criando',?,?,?,?,?)", ref, p.preco, contatoId, conversaId, p.id, email, agora()).lastInsertRowid);
    const corpo = { type: 'online', total_amount: reais(p.preco), external_reference: ref, processing_mode: 'automatic', transactions: { payments: [{ amount: reais(p.preco), payment_method: { id: 'pix', type: 'bank_transfer' }, expiration_time: 'P1D' }] }, payer: { email } };
    let j; try { try { j = await pedir('POST', '/v1/orders', corpo, ref); } catch (e) { if (!e.rede) throw e; j = await pedir('POST', '/v1/orders', corpo, ref); } } // a mesma chave única: repetir não cobra duas vezes
    catch (e) { rodar("UPDATE pix SET status='falhou' WHERE id=?", id); throw e; }
    const codigo = j.transactions?.payments?.[0]?.payment_method?.qr_code;
    if (!/^[\w-]{6,80}$/.test(j.id ?? '') || typeof codigo !== 'string' || !codigo.startsWith('000201')) { rodar("UPDATE pix SET status='falhou' WHERE id=?", id); throw new Error('O Mercado Pago não devolveu o código do Pix. Confira se a sua conta tem uma chave Pix cadastrada'); }
    rodar("UPDATE pix SET pedido=?, codigo=?, status='esperando', conferir_em=? WHERE id=?", j.id, codigo, agora() + 5000, id); aoGerar(id); return um('SELECT * FROM pix WHERE id=?', id);
  }
  const ligarVenda = (id, vendaId) => rodar("UPDATE pix SET venda_id=? WHERE id=? AND status='esperando'", vendaId, id);

  const daqui = (x) => { const idade = agora() - x.criado; return agora() + (idade < 15 * MIN ? 5e3 : idade < 60 * MIN ? 15e3 : idade < 26 * 60 * MIN ? MIN : 60 * MIN); };
  async function conferir(x) {
    let j; try { j = await pedir('GET', `/v1/orders/${encodeURIComponent(x.pedido)}`); problema = null; } catch (e) { problema = e.message; rodar('UPDATE pix SET conferir_em=? WHERE id=?', agora() + (e.status === 401 || e.status === 403 ? 5 * MIN : MIN), x.id); return; }
    const s = j.status, d = j.status_detail;
    if (j.external_reference !== x.referencia || Math.round(Number(j.total_amount) * 100) !== x.valor) { problema = 'Um Pix voltou com valor ou código diferente. Confira no Mercado Pago'; rodar('UPDATE pix SET conferir_em=? WHERE id=?', agora() + 60 * MIN, x.id); return; }
    if (s === 'refunded' || (s === 'charged_back' && d !== 'reimbursed')) {
      db.exec('BEGIN'); try { rodar("UPDATE pix SET status='estornado', conferir_em=NULL WHERE id=?", x.id); if (x.venda_id && rodar("UPDATE vendas SET status='estornada' WHERE id=? AND status='paga'", x.venda_id).changes) aoEstornar(x.venda_id); db.exec('COMMIT'); } catch (e) { db.exec('ROLLBACK'); throw e; } avisar('vendas'); return;
    }
    if (s === 'processed') {
      if (x.status !== 'pago') await pagou(x);
      rodar('UPDATE pix SET conferir_em=? WHERE id=?', agora() - x.criado < 90 * DIA ? agora() + DIA : null, x.id); return; // depois de pago, olha uma vez por dia se houve estorno
    }
    if (['canceled', 'failed', 'expired'].includes(s) && x.status === 'esperando') { rodar("UPDATE pix SET status='vencido', conferir_em=NULL WHERE id=?", x.id); return; }
    rodar('UPDATE pix SET conferir_em=? WHERE id=?', agora() - x.criado > 40 * DIA ? null : x.status === 'pago' ? agora() + DIA : daqui(x), x.id);
  }
  async function pagou(x) {
    const p = um('SELECT * FROM produtos WHERE id=?', x.produto_id), c = um('SELECT * FROM contatos WHERE id=?', x.contato_id), v = um('SELECT * FROM conversas WHERE id=?', x.conversa_id); let venda;
    db.exec('BEGIN');
    try {
      const antes = x.venda_id ? um('SELECT * FROM vendas WHERE id=?', x.venda_id) : null;
      if (antes && antes.pag_pedido == null) rodar("UPDATE vendas SET status='paga', valor=?, moeda='BRL', forma='pix', pag_pedido=? WHERE id=?", x.valor, x.pedido, antes.id);
      else rodar("INSERT INTO vendas(contato_id,produto_id,campanha_id,conexao_id,valor,moeda,status,pag_pedido,criado,forma) VALUES(?,?,?,?,?,'BRL','paga',?,?,'pix')", x.contato_id, x.produto_id, c?.campanha_id ?? null, v?.conexao_id ?? null, x.valor, x.pedido, agora());
      venda = um('SELECT * FROM vendas WHERE pag_pedido=?', x.pedido); rodar("UPDATE pix SET status='pago', venda_id=? WHERE id=?", venda.id, x.id);
      const et = c && um("SELECT id FROM etapas WHERE nome='Pago'"); if (et) rodar('UPDATE contatos SET etapa_id=? WHERE id=?', et.id, c.id);
      aoPagar(venda.id, p, { email: x.email, name: c?.nome }, x.conversa_id); db.exec('COMMIT');
    } catch (e) { db.exec('ROLLBACK'); throw e; }
    avisar('vendas'); await depoisDePagar(venda, x.conversa_id).catch((e) => console.error('aviso de Pix pago:', e.message));
  }
  async function girar() {
    if (girando || !ligado() || agora() < pausa) return; girando = true;
    try { for (const x of todos('SELECT * FROM pix WHERE conferir_em<=? ORDER BY conferir_em LIMIT 5', agora())) { if (agora() < pausa) break; await conferir(x); } } finally { girando = false; }
  }
  async function testar() {
    const l = await pedir('GET', '/v1/payment_methods'), x = Array.isArray(l) ? l.find((m) => m.id === 'pix') : null; problema = null;
    if (!x || x.status !== 'active') throw new Error('A chave funciona, mas o Pix não está ativo nessa conta. Cadastre uma chave Pix no aplicativo do Mercado Pago'); return true;
  }
  return { ligado, gerar, ligarVenda, girar, testar, estado: () => ({ pix: ligado(), pixEsperando: um("SELECT COUNT(*) n FROM pix WHERE status='esperando'").n, pixProblema: problema }) };
}
