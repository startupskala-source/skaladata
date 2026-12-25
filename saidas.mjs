// Notificações de venda: webhook para outros sistemas, WhatsApp e navegador.
import { createHmac, randomUUID } from 'node:crypto';
import { criarFrases } from './frases.mjs';
const EVENTO = { pendente: 'venda.iniciada', paga: 'venda.aprovada', estornada: 'venda.estornada' };
export const EVENTOS = Object.values(EVENTO);
const TITULO = { 'venda.iniciada': 'Venda iniciada', 'venda.aprovada': 'Venda aprovada', 'venda.estornada': 'Venda estornada' };
const ESPERAS = [60e3, 5 * 60e3, 30 * 60e3, 2 * 3600e3, 12 * 3600e3]; // depois da 5ª nova tentativa, desiste
const dinheiro = (v, m) => ({ BRL: 'R$ ', AOA: 'Kz ', USD: 'US$ ' })[m] + v.toLocaleString('pt-BR', { minimumFractionDigits: 2 });

export function criarSaidas(db, { buscar = fetch, agora = Date.now, avisar = () => {}, enviarZap, aoVender = async () => {}, naVenda = () => {} }) {
  const um = (s, ...a) => db.prepare(s).get(...a), todos = (s, ...a) => db.prepare(s).all(...a), rodar = (s, ...a) => db.prepare(s).run(...a);
  const cfg = (k) => um('SELECT valor FROM config WHERE chave=?', k)?.valor ?? '';
  const frases = criarFrases(db, { agora });
  const lista = (t) => String(t ?? '').split(',').filter(Boolean);

  function montar(v, evento, teste = false) {
    return { id: randomUUID(), evento, teste, enviado_em: new Date(agora()).toISOString(),
      venda: { id: v.id, status: Object.keys(EVENTO).find((k) => EVENTO[k] === evento), valor: v.valor / 100, moeda: v.moeda, criada_em: new Date(v.criado).toISOString(), produto: v.produto ?? null, cliente: { nome: v.cliente ?? null, telefone: v.telefone ?? null }, origem: { campanha: v.campanha ?? null, anuncio_id: v.anuncio_id ?? null }, conexao: v.conexao ?? null } };
  }
  const texto = (c) => c.mensagem ?? `${c.teste ? 'TESTE · ' : ''}${TITULO[c.evento]}: ${dinheiro(c.venda.valor, c.venda.moeda)}${c.venda.produto ? `\nProduto: ${c.venda.produto}` : ''}${c.venda.cliente.nome ? `\nCliente: ${c.venda.cliente.nome}` : ''}${c.venda.origem.campanha ? `\nOrigem: ${c.venda.origem.campanha}` : ''}`;
  const guardar = (saida, c) => Number(rodar("INSERT INTO entregas(saida_id,evento,corpo,proximo_em,criado) VALUES(?,?,?,?,?)", saida, c.evento, JSON.stringify(c), agora(), agora()).lastInsertRowid);

  // Meta, recorde e resumo: só para o dono, no app e no WhatsApp dele.
  function contar(m) { avisar('venda', { ...m, soDono: true }); if (!m.evento.startsWith('exemplo') && cfg('aviso_numero')) guardar(null, { evento: m.evento, mensagem: `*${m.titulo}: ${m.valor}*\n${m.dono}` }); }

  // Os eventos nascem de gatilhos do banco: vale para venda feita na tela, no fluxo ou por webhook.
  function colher() {
    for (const e of todos('SELECT * FROM vendas_eventos ORDER BY id LIMIT 100')) {
      db.exec('BEGIN');
      try {
        rodar('DELETE FROM vendas_eventos WHERE id=?', e.id);
        const v = um(`SELECT v.*,p.nome produto,c.nome cliente,c.telefone,k.nome campanha,k.anuncio_id,x.nome conexao FROM vendas v LEFT JOIN produtos p ON p.id=v.produto_id LEFT JOIN contatos c ON c.id=v.contato_id LEFT JOIN campanhas k ON k.id=v.campanha_id LEFT JOIN conexoes x ON x.id=v.conexao_id WHERE v.id=?`, e.venda_id), ev = EVENTO[e.status];
        if (v && e.status === 'pix') avisar('venda', { evento: 'venda.iniciada', valor: dinheiro(v.valor / 100, v.moeda), ...frases.venda('venda.iniciada', v) }); // a venda já estava aberta; agora o Pix foi gerado
        if (v && ev) {
          const c = montar(v, ev); if (ev === 'venda.aprovada') naVenda(v);
          for (const s of todos('SELECT * FROM saidas WHERE ativo=1')) if (lista(s.eventos).includes(ev)) guardar(s.id, { ...c, id: randomUUID() });
          const f = frases.venda(ev, v), valor = dinheiro(c.venda.valor, c.venda.moeda);
          if (cfg('aviso_numero') && lista(cfg('aviso_eventos')).includes(ev)) guardar(null, { ...c, mensagem: `*${f.titulo}: ${valor}*\n${f.dono}` });
          avisar('venda', { evento: ev, valor, ...f });
          if (ev === 'venda.aprovada') for (const m of frases.marcos()) contar(m);
        }
        db.exec('COMMIT');
        if (v && ev === 'venda.aprovada') setImmediate(() => aoVender(v).catch((x) => console.error('fluxo da venda:', x.message)));
      } catch (x) { db.exec('ROLLBACK'); console.error('notificação de venda:', x.message); return; }
    }
  }

  async function mandar(en) {
    const corpo = JSON.parse(en.corpo);
    if (!en.saida_id) { await enviarZap(Number(cfg('aviso_conexao')), cfg('aviso_numero'), texto(corpo)); return 'Enviado no WhatsApp'; }
    const s = um('SELECT * FROM saidas WHERE id=?', en.saida_id);
    const r = await buscar(s.url, { method: 'POST', redirect: 'manual', signal: AbortSignal.timeout(10000), body: en.corpo,
      headers: { 'content-type': 'application/json', 'user-agent': 'SkalaData', 'x-skaladata-evento': corpo.evento, 'x-skaladata-id': corpo.id, 'x-skaladata-assinatura': 'sha256=' + createHmac('sha256', s.segredo).update(en.corpo).digest('hex') } });
    r.body?.cancel?.().catch?.(() => {});
    if (r.status < 200 || r.status > 299) throw new Error(`O endereço respondeu ${r.status}`);
    return `Recebido (${r.status})`;
  }
  async function entregar(en) {
    // Reserva antes de mandar: o botão e o envio automático nunca pegam o mesmo aviso.
    if (!rodar("UPDATE entregas SET status='enviando' WHERE id=? AND status<>'enviando'", en.id).changes) return { ok: false, resposta: 'Já está sendo enviado' };
    let ok = true, resposta;
    try { resposta = await mandar(en); } catch (e) { ok = false; resposta = e.name === 'TimeoutError' ? 'O endereço não respondeu em 10 segundos' : e.message === 'fetch failed' ? 'Não consegui acessar o endereço' : e.message; }
    const teste = JSON.parse(en.corpo).teste, n = en.tentativas + 1, espera = ok || teste ? null : ESPERAS[n - 1];
    rodar('UPDATE entregas SET status=?, tentativas=?, resposta=?, proximo_em=? WHERE id=?', ok ? 'ok' : espera ? 'fila' : 'falhou', n, resposta, espera ? agora() + espera : 0, en.id);
    return { ok, resposta };
  }
  rodar("UPDATE entregas SET status='fila' WHERE status='enviando'"); // o programa fechou no meio de um envio
  let girando = false;
  async function girar() {
    if (girando) return; girando = true;
    try {
      colher(); const r = frases.resumo(); if (r) contar(r); const x = frases.proximoTeste(); if (x) contar(x);
      const l = todos("SELECT * FROM entregas WHERE status='fila' AND proximo_em<=? ORDER BY id LIMIT 10", agora());
      if (l.length) { await Promise.all(l.map(entregar)); avisar('saidas'); rodar("DELETE FROM entregas WHERE criado<? AND status<>'fila'", agora() - 30 * 864e5); }
    } finally { girando = false; }
  }
  const testar = (saida) => entregar(um('SELECT * FROM entregas WHERE id=?', guardar(saida, montar({ id: 0, valor: 1500000, moeda: 'AOA', criado: agora(), produto: 'Produto de teste', cliente: 'Cliente de teste', telefone: '244900000000' }, 'venda.aprovada', true))));
  const reenviar = async (id) => { const e = um('SELECT * FROM entregas WHERE id=?', id); if (!e) throw new Error('Envio não encontrado'); return entregar({ ...e, tentativas: 0 }); };
  const ultimas = () => todos("SELECT e.id,e.evento,e.status,e.tentativas,e.resposta,e.criado,e.proximo_em,COALESCE(s.nome,'WhatsApp') destino FROM entregas e LEFT JOIN saidas s ON s.id=e.saida_id ORDER BY e.id DESC LIMIT 30");
  return { girar, disparador: (l) => { frases.disparador(l); avisar('disparador', l); }, testando: frases.testando, exemplo: () => contar(frases.exemplo()), testar, reenviar, ultimas };
}
