// Mensagens dos avisos de venda: frase animada, faturamento do dia, metas, recorde e resumo.
import { diaDe } from './metricas.mjs';
export const METAS = [100, 500, 1000, 2000, 5000, 10000, 20000, 50000, 100000];
const TIT = { iniciada: '👀 Venda iniciada', pixgerado: '⏳ Pix gerado', aprovada: '🤑 Venda aprovada', pix: '🤑 Pix aprovado', cartao: '💳 Cartão aprovado', estornada: '😕 Venda estornada', meta: '🏆 Meta batida', recorde: '👑 Novo recorde', resumo: '📊 Faturamento de hoje' };
const FRASES = ['Boa, {n}!', 'Pingou na conta, {n}!', 'Mais uma, {n}!', 'Não para, {n}!', 'Olha o dinheiro chegando, {n}!'];
const HORA = 3600e3, brl = (c) => 'R$ ' + (c / 100).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }), qtd = (n) => `${n} ${n === 1 ? 'venda' : 'vendas'}`;

export function criarFrases(db, { agora = Date.now } = {}) {
  const um = (s, ...a) => db.prepare(s).get(...a), todos = (s, ...a) => db.prepare(s).all(...a);
  const cfg = (k, vazio) => um('SELECT valor FROM config WHERE chave=?', k)?.valor ?? vazio;
  const marcar = (k, v) => db.prepare('INSERT INTO config VALUES(?,?) ON CONFLICT(chave) DO UPDATE SET valor=excluded.valor').run(k, v);
  const gosto = () => ({ nome: cfg('aviso_nome', 'chefe'), animado: cfg('aviso_estilo', 'animado') !== 'simples', horas: cfg('aviso_horas', '22').split(',').filter(Boolean).map(Number), metas: cfg('aviso_metas', '1') === '1' });
  const frase = (x, n) => (n ? x.replaceAll('{n}', n) : x.replaceAll(/,? \{n\}/g, '')), tit = (k, g) => (g.animado ? TIT[k] : TIT[k].replace(/^\S+ /, ''));
  // Tudo em reais, com o câmbio do dia da venda: a mesma conta do Dashboard.
  function dia(d) {
    const ini = Date.parse(d + 'T00:00:00-03:00'); let total = 0, n = 0;
    for (const v of todos("SELECT valor,moeda,cambio FROM vendas WHERE status='paga' AND criado>=? AND criado<?", ini, ini + 24 * HORA)) { const c = v.moeda === 'BRL' ? 1 : v.cambio || Number(cfg(`cambio_${v.moeda}`, 0)); n++; total += c ? v.valor * c : 0; }
    return { total: Math.round(total), n };
  }
  function recorde(hoje) { // melhor dia antes de hoje
    const dias = new Set(todos("SELECT criado FROM vendas WHERE status='paga'").map((v) => diaDe(v.criado))); dias.delete(hoje); return { dias: dias.size, valor: Math.max(0, ...[...dias].map((d) => dia(d).total)) };
  }
  // dono: só o administrador vê o faturamento do dia. A equipe recebe a venda sem ele.
  function venda(evento, { criado, produto, cliente, campanha, forma }) {
    const g = gosto(), hoje = diaDe(agora()), d = dia(hoje), conta = evento === 'venda.aprovada' && diaDe(criado) === hoje;
    const k = evento === 'venda.iniciada' ? (forma === 'pix' ? 'pixgerado' : 'iniciada') : evento === 'venda.estornada' ? 'estornada' : forma === 'cartao' ? 'cartao' : forma === 'pix' ? 'pix' : 'aprovada';
    const linha = [produto, cliente, campanha && `veio de ${campanha}`].filter(Boolean).join(' · '), falta = k === 'pixgerado' ? 'Falta o cliente pagar' : k === 'iniciada' ? 'Tem gente pagando' : '';
    const alegria = conta && g.animado ? frase(d.n === 1 ? 'Primeira do dia, {n}!' : FRASES[d.n % FRASES.length], g.nome) + ' ' : '';
    return { titulo: tit(k, g), texto: linha || falta || 'Venda registrada', dono: [conta ? `${alegria}Hoje você já faturou ${brl(d.total)} em ${qtd(d.n)}` : falta, linha].filter(Boolean).join('\n') || 'Venda registrada' };
  }
  // Depois de cada venda: passou de uma meta redonda ou bateu o melhor dia? Um aviso por dia de cada.
  function marcos() {
    const g = gosto(); if (!g.metas) return []; const hoje = diaDe(agora()), d = dia(hoje), l = []; if (!d.n) return l;
    const [quandoM, ate] = cfg('aviso_meta_dia', ':0').split(':'), ja = quandoM === hoje ? Number(ate) : 0, meta = METAS.findLast((m) => d.total >= m * 100) ?? 0;
    if (meta > ja) { marcar('aviso_meta_dia', `${hoje}:${meta}`); l.push({ evento: 'meta', titulo: tit('meta', g), valor: brl(meta * 100), dono: `${g.animado ? frase('Boa, {n}! ', g.nome) : ''}Hoje você já faturou ${brl(d.total)} em ${qtd(d.n)}` }); }
    const r = recorde(hoje);
    if (r.dias >= 3 && d.total > r.valor && cfg('aviso_recorde_dia', '') !== hoje) { marcar('aviso_recorde_dia', hoje); l.push({ evento: 'recorde', titulo: tit('recorde', g), valor: brl(d.total), dono: `${g.animado ? frase('Melhor dia da história, {n}! ', g.nome) : ''}O melhor até ontem era ${brl(r.valor)}` }); }
    return l;
  }
  function montarResumo(h) {
    const g = gosto(), hoje = diaDe(agora()), d = dia(hoje), o = dia(diaDe(agora() - 24 * HORA)), fim = h >= 20;
    const contra = !o.total || !d.total ? '' : d.total >= o.total ? `Ontem o dia todo deu ${brl(o.total)}. Você passou!` : fim ? `Ontem deu ${brl(o.total)}` : `Ontem o dia todo deu ${brl(o.total)}`;
    const oi = !g.animado ? '' : !d.n ? (fim ? 'Hoje não caiu venda, {n}. Descansa, que amanhã tem mais.' : 'Ainda sem venda, {n}. O dia não acabou, bora!') : fim ? 'Boa, {n}! ' : h < 14 ? 'Bom ritmo, {n}! ' : 'Segue o jogo, {n}! ';
    return { evento: 'resumo', titulo: tit('resumo', g), valor: brl(d.total), dono: !d.n ? frase(oi, g.nome) || 'Nenhuma venda aprovada' : [`${frase(oi, g.nome)}${qtd(d.n)}, média de ${brl(Math.round(d.total / d.n))}`, contra].filter(Boolean).join('\n') };
  }
  function resumo() { // uma vez por horário; se o sistema estava fechado naquela hora, não manda atrasado
    const t = agora(), h = new Date(t - 3 * HORA).getUTCHours(), marca = `${diaDe(t)}:${h}`; if (!gosto().horas.includes(h) || cfg('aviso_resumo_em', '') === marca) return null;
    marcar('aviso_resumo_em', marca); return montarResumo(h);
  }
  const exemplo = () => { const g = gosto(); return { evento: 'exemplo', titulo: tit('aprovada', g), valor: brl(2790), dono: `${g.animado ? frase('Boa, {n}! ', g.nome) : ''}Hoje você já faturou R$ 493,50 em 18 vendas` }; };
  // Disparador de teste: um aviso por minuto até desligar. Não cria venda; a faixa amarela mostra ao dono que o teste está ligado.
  let teste = null;
  const disparador = (ligar) => { teste = ligar ? { n: 0, total: 0, vendas: 0, em: 0 } : null; };
  function proximoTeste() {
    if (!teste || agora() - teste.em < 60e3) return null; const g = gosto(), i = teste.n++, valor = [1990, 2790][Math.floor(Math.random() * 2)], tipo = i % 3; teste.em = agora();
    if (tipo) { teste.vendas++; teste.total += valor; }
    return { evento: tipo ? 'exemplo' : 'exemplo.pix', titulo: tit(['pixgerado', 'aprovada', 'cartao'][tipo], g), valor: brl(valor), dono: (tipo ? `${g.animado ? frase(FRASES[i % FRASES.length], g.nome) + ' ' : ''}Hoje você já faturou ${brl(teste.total)} em ${qtd(teste.vendas)}` : 'Falta o cliente pagar') };
  }
  return { venda, marcos, resumo, exemplo, montarResumo, disparador, proximoTeste, testando: () => !!teste };
}
