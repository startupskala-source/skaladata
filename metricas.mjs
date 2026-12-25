// Números do Dashboard. Dias contados no horário de Brasília.
const H = 3600e3, D = 24 * H, FUSO = -3 * H;
export const diaDe = (t) => new Date(t + FUSO).toISOString().slice(0, 10);
const horaDe = (t) => new Date(t + FUSO).getUTCHours();
const inicioDoDia = (t) => Math.floor((t + FUSO) / D) * D - FUSO;

const DDD = {};
for (const [uf, l] of Object.entries({ SP: '11 12 13 14 15 16 17 18 19', RJ: '21 22 24', ES: '27 28', MG: '31 32 33 34 35 37 38', PR: '41 42 43 44 45 46', SC: '47 48 49', RS: '51 53 54 55', DF: '61', GO: '62 64', TO: '63', MT: '65 66', MS: '67', AC: '68', RO: '69', BA: '71 73 74 75 77', SE: '79', PE: '81 87', AL: '82', PB: '83', RN: '84', CE: '85 88', PI: '86 89', PA: '91 93 94', AM: '92 97', RR: '95', AP: '96', MA: '98 99' }))
  for (const d of l.split(' ')) DDD[d] = uf;
const PAISES = [['244', 'Angola'], ['258', 'Moçambique'], ['238', 'Cabo Verde'], ['351', 'Portugal']];
export function regiao(tel) {
  if (!tel) return 'Sem telefone';
  if (/^55\d{10,11}$/.test(tel)) return DDD[tel.slice(2, 4)] ?? 'Brasil';
  return PAISES.find(([p]) => tel.startsWith(p))?.[1] ?? 'Outros países';
}

// País e região do mundo pelo código do telefone: [código, país, região].
const MUNDO = [['55', 'Brasil', 'latam'], ['54', 'Argentina', 'latam'], ['56', 'Chile', 'latam'], ['57', 'Colômbia', 'latam'], ['51', 'Peru', 'latam'], ['598', 'Uruguai', 'latam'], ['595', 'Paraguai', 'latam'], ['591', 'Bolívia', 'latam'], ['593', 'Equador', 'latam'], ['58', 'Venezuela', 'latam'], ['52', 'México', 'latam'], ['1', 'Estados Unidos e Canadá', 'na'],
  ['351', 'Portugal', 'eu'], ['34', 'Espanha', 'eu'], ['33', 'França', 'eu'], ['44', 'Reino Unido', 'eu'], ['49', 'Alemanha', 'eu'], ['39', 'Itália', 'eu'], ['41', 'Suíça', 'eu'], ['353', 'Irlanda', 'eu'], ['31', 'Holanda', 'eu'], ['32', 'Bélgica', 'eu'], ['352', 'Luxemburgo', 'eu'],
  ['244', 'Angola', 'af'], ['258', 'Moçambique', 'af'], ['238', 'Cabo Verde', 'af'], ['239', 'São Tomé e Príncipe', 'af'], ['245', 'Guiné-Bissau', 'af'], ['27', 'África do Sul', 'af'], ['234', 'Nigéria', 'af'], ['81', 'Japão', 'as'], ['86', 'China', 'as'], ['91', 'Índia', 'as'], ['971', 'Emirados Árabes', 'as'], ['670', 'Timor-Leste', 'as'], ['61', 'Austrália', 'oc'], ['64', 'Nova Zelândia', 'oc']].sort((a, b) => b[0].length - a[0].length);
export const pais = (tel) => (tel ? MUNDO.find(([d]) => tel.startsWith(d)) : null) ?? [null, tel ? 'Outros países' : 'Sem telefone', null];

export function painel(db, { agora, dias = 30, moeda = 'BRL', produto = null, conexao = null, campanha = null }) {
  const todos = (s, ...a) => db.prepare(s).all(...a);
  const ini = inicioDoDia(agora) - (dias - 1) * D, antes = ini - dias * D;
  const cfg = Object.fromEntries(todos('SELECT * FROM config').map((c) => [c.chave, Number(c.valor) || 0]));
  const cambio = { BRL: 1, AOA: cfg.cambio_AOA, USD: cfg.cambio_USD };
  const semCambio = new Set();
  if (!cambio[moeda]) { semCambio.add(moeda); moeda = 'BRL'; }
  const mostrar = (reais) => Math.round(reais / cambio[moeda]);

  const vendas = todos(`SELECT v.*,c.nome cliente,c.telefone,p.nome produto,x.nome conexao,k.nome campanha FROM vendas v
    LEFT JOIN contatos c ON c.id=v.contato_id LEFT JOIN produtos p ON p.id=v.produto_id LEFT JOIN conexoes x ON x.id=v.conexao_id LEFT JOIN campanhas k ON k.id=v.campanha_id
    WHERE v.status='paga' AND v.criado>=? ORDER BY v.criado DESC,v.id DESC`, antes)
    .filter((v) => (!produto || v.produto_id === produto) && (!conexao || v.conexao_id === conexao) && (!campanha || v.campanha_id === campanha));
  for (const v of vendas) { const c = v.moeda === 'BRL' ? 1 : v.cambio || cambio[v.moeda]; if (!c) { if (v.criado >= ini) semCambio.add(v.moeda); v.reais = null; } else v.reais = v.valor * c; }
  // Receita líquida: tira de cada venda as taxas em porcentagem e por venda. Gasto e despesa do mês ficam no lucro.
  const porVenda = todos('SELECT * FROM taxas').reduce((t, x) => ({ p: t.p + (x.base === 'faturamento' ? x.valor / 10000 : 0), f: t.f + (x.base === 'venda' ? x.valor : 0) }), { p: 0, f: 0 });
  for (const v of vendas) v.liquido = v.reais == null ? 0 : v.reais * (1 - porVenda.p) - porVenda.f;
  const gastos = todos('SELECT * FROM gastos WHERE dia>=?', diaDe(antes)).filter((g) => !campanha || g.campanha_id === campanha);
  const leads = todos(`SELECT id,campanha_id,criado FROM contatos c WHERE importado=0 AND criado>=? ${conexao ? 'AND EXISTS(SELECT 1 FROM conversas v WHERE v.contato_id=c.id AND v.conexao_id=?)' : ''}`, antes, ...(conexao ? [conexao] : []))
    .filter((l) => !campanha || l.campanha_id === campanha);
  const taxas = todos('SELECT * FROM taxas');
  // O gasto é por campanha: não dá para saber quanto dele foi de um produto ou de uma conexão.
  const temGasto = !produto && !conexao;

  function resumo(vs, gs, ls) {
    const receita = vs.reduce((t, v) => t + (v.reais ?? 0), 0), gasto = temGasto ? gs.reduce((t, g) => t + g.valor, 0) : null;
    let custo = 0;
    for (const t of taxas) custo += { faturamento: receita * t.valor / 10000, gasto: (gasto ?? 0) * t.valor / 10000, venda: t.valor * vs.length, mes: temGasto && !campanha ? t.valor * dias / 30 : 0 }[t.base] ?? 0;
    const comValor = vs.filter((v) => v.reais != null).length;
    return { receita: mostrar(receita), liquida: mostrar(vs.reduce((t, v) => t + v.liquido, 0)), vendas: vs.length, ticket: comValor ? mostrar(receita / comValor) : 0, gasto: gasto == null ? null : mostrar(gasto), taxas: mostrar(custo),
      lucro: gasto == null ? null : mostrar(receita - gasto - custo), roas: gasto ? receita / gasto : null, leads: ls.length, conversao: produto || !ls.length ? null : vs.length / ls.length * 100 };
  }
  const dia0 = diaDe(ini), no = (v) => v.criado >= ini;
  const atuais = vendas.filter(no), gAtuais = gastos.filter((g) => g.dia >= dia0), lAtuais = leads.filter(no);
  const total = resumo(atuais, gAtuais, lAtuais), anterior = resumo(vendas.filter((v) => !no(v)), gastos.filter((g) => g.dia < dia0), leads.filter((l) => !no(l)));

  const porDia = Array.from({ length: dias }, (_, i) => ({ dia: diaDe(ini + i * D + H), valor: 0, qtd: 0, liquido: 0 }));
  const hora24 = Array.from({ length: 24 }, (_, hora) => ({ hora, liquido: 0, qtd: 0 }));
  const porHora = Array.from({ length: 12 }, (_, i) => ({ hora: i * 2, valor: 0, qtd: 0 }));
  const grupos = { conexao: new Map(), regiao: new Map(), produto: new Map(), forma: new Map(), pais: new Map(), mundo: new Map() };
  const somar = (m, k, v) => { const x = m.get(k) ?? { nome: k, valor: 0, qtd: 0 }; x.valor += v.reais ?? 0; x.qtd++; m.set(k, x); };
  const acharDia = new Map(porDia.map((d) => [d.dia, d]));
  for (const v of atuais) {
    for (const x of [acharDia.get(diaDe(v.criado)), porHora[horaDe(v.criado) >> 1]]) if (x) { x.valor += v.reais ?? 0; x.qtd++; if ('liquido' in x) x.liquido += v.liquido; }
    const h = hora24[horaDe(v.criado)], [, nomePais, mundo] = pais(v.telefone); h.liquido += v.liquido; h.qtd++;
    somar(grupos.forma, { pix: 'Pix', cartao: 'Cartão' }[v.forma] ?? 'Outros', v); somar(grupos.pais, nomePais, v); if (mundo) somar(grupos.mundo, mundo, v);
    somar(grupos.conexao, v.conexao ?? 'Sem conexão', v); somar(grupos.regiao, regiao(v.telefone), v); somar(grupos.produto, v.produto ?? 'Sem produto', v);
  }
  const fechar = (l) => l.map((x) => ({ ...x, valor: mostrar(x.valor), ...('liquido' in x ? { liquido: mostrar(x.liquido) } : {}) }));
  const ordenar = (m) => fechar([...m.values()]).sort((a, b) => b.valor - a.valor || b.qtd - a.qtd);

  // Funil do Meta Ads: anúncio pela Meta, venda pelo SkalaData.
  const mt = db.prepare(`SELECT COALESCE(SUM(cliques),0) cliques,COALESCE(SUM(visitas),0) visitas,COALESCE(SUM(ics),0) ics,COALESCE(SUM(conversas),0) conversas FROM meta_dias WHERE dia>=? AND dia<=? ${campanha ? 'AND campanha_id=?' : ''}`).get(dia0, diaDe(agora), ...(campanha ? [campanha] : []));
  const doMeta = new Set(todos('SELECT id FROM campanhas WHERE meta_nome IS NOT NULL').map((c) => c.id));
  const iniciadas = todos('SELECT campanha_id,status,produto_id,conexao_id FROM vendas WHERE criado>=?', ini).filter((v) => (!produto || v.produto_id === produto) && (!conexao || v.conexao_id === conexao) && (!campanha || v.campanha_id === campanha));
  const chegada = { iniciadas: iniciadas.length, pagas: iniciadas.filter((v) => v.status === 'paga').length };
  const ligadas = iniciadas.filter((v) => doMeta.has(v.campanha_id));
  const funil = { ...mt, iniciadas: ligadas.length, aprovadas: ligadas.filter((v) => v.status === 'paga').length, semOrigem: campanha ? 0 : iniciadas.filter((v) => !v.campanha_id).length };
  const cliquesDe = new Map(todos('SELECT campanha_id,SUM(cliques) n FROM meta_dias WHERE dia>=? GROUP BY campanha_id', dia0).map((x) => [x.campanha_id, x.n]));
  const camp = new Map(), linha = (id) => { const k = id ?? 0; if (!camp.has(k)) camp.set(k, { id: k, vs: [], gs: [], ls: [] }); return camp.get(k); };
  atuais.forEach((v) => linha(v.campanha_id).vs.push(v)); gAtuais.forEach((g) => linha(g.campanha_id).gs.push(g)); lAtuais.forEach((l) => linha(l.campanha_id).ls.push(l));
  const nomes = new Map(todos('SELECT id,nome FROM campanhas').map((c) => [c.id, c.nome]));
  const campanhas = [...camp.values()].map((c) => ({ id: c.id, nome: nomes.get(c.id) ?? 'Sem campanha', receita: mostrar(c.vs.reduce((t, v) => t + (v.reais ?? 0), 0)), vendas: c.vs.length, gasto: mostrar(c.gs.reduce((t, g) => t + g.valor, 0)), leads: c.ls.length, cliques: cliquesDe.get(c.id) ?? 0, meta: doMeta.has(c.id) })).sort((a, b) => b.receita - a.receita || b.gasto - a.gasto);
  return { moeda, dias, de: dia0, ate: diaDe(agora), total, anterior, temGasto, temTaxas: taxas.length > 0, semCambio: [...semCambio], funil, porDia: fechar(porDia), porHora: fechar(porHora), hora24: hora24.map((x) => ({ ...x, liquido: mostrar(x.liquido) })), formas: ordenar(grupos.forma), paises: ordenar(grupos.pais), mundo: ordenar(grupos.mundo), chegada, temTaxaVenda: !!(porVenda.p || porVenda.f), porConexao: ordenar(grupos.conexao), porRegiao: ordenar(grupos.regiao), produtos: ordenar(grupos.produto), campanhas,
    historico: atuais.slice(0, 200).map(({ id, criado, cliente, produto: p, conexao: x, campanha: k, valor, moeda: mo }) => ({ id, criado, cliente, produto: p, conexao: x, campanha: k, valor, moeda: mo })), totalHistorico: atuais.length };
}

export function atendimento(db, { agora, dias = 30, conexao = null }) {
  const todos = (s, ...a) => db.prepare(s).all(...a);
  const ini = inicioDoDia(agora) - (dias - 1) * D, antes = ini - dias * D, filtro = conexao ? ' AND v.conexao_id=?' : '', arg = conexao ? [conexao] : [];
  const msgs = todos(`SELECT m.conversa_id,m.direcao,m.origem,m.status,m.criado FROM mensagens m JOIN conversas v ON v.id=m.conversa_id WHERE m.origem<>'historico' AND m.criado>=?${filtro} ORDER BY m.id`, antes, ...arg);
  const primeiras = new Map(todos(`SELECT m.conversa_id id,MIN(m.criado) t FROM mensagens m JOIN conversas v ON v.id=m.conversa_id WHERE 1=1${filtro} GROUP BY m.conversa_id`, ...arg).map((x) => [x.id, x.t]));
  const mediana = (l) => { if (!l.length) return null; l.sort((a, b) => a - b); const m = l.length >> 1; return l.length % 2 ? l[m] : (l[m - 1] + l[m]) / 2; };
  function resumo(de, ate) {
    const r = { novas: 0, recebidas: 0, enviadas: 0, falhas: 0, robo: 0, pessoa: 0, disparo: 0 }, robo = [], pessoa = [], abertas = new Map();
    for (const t of primeiras.values()) if (t >= de && t < ate) r.novas++;
    for (const m of msgs) {
      if (m.criado < de || m.criado >= ate) continue;
      if (m.direcao === 'entrada') { r.recebidas++; if (!abertas.has(m.conversa_id)) abertas.set(m.conversa_id, m.criado); continue; }
      if (m.status === 'falhou') { r.falhas++; continue; }
      r.enviadas++; if (m.origem === 'fluxo') r.robo++; else if (m.origem === 'atendente') r.pessoa++; else if (m.origem === 'disparo') r.disparo++;
      if (abertas.has(m.conversa_id) && ['fluxo', 'atendente'].includes(m.origem)) { (m.origem === 'fluxo' ? robo : pessoa).push(m.criado - abertas.get(m.conversa_id)); abertas.delete(m.conversa_id); }
    }
    return { ...r, tempoRobo: mediana(robo), tempoPessoa: mediana(pessoa) };
  }
  const porHora = Array.from({ length: 12 }, (_, i) => ({ hora: i * 2, qtd: 0 }));
  for (const m of msgs) if (m.criado >= ini && m.direcao === 'entrada') porHora[horaDe(m.criado) >> 1].qtd++;
  return { dias, de: diaDe(ini), ate: diaDe(agora), total: resumo(ini, Infinity), anterior: resumo(antes, ini), porHora,
    esperando: todos(`SELECT v.id,c.nome,v.ultima,v.ultima_em FROM conversas v JOIN contatos c ON c.id=v.contato_id WHERE v.status<>'fechada'${filtro} AND (SELECT direcao||origem FROM mensagens m WHERE m.conversa_id=v.id ORDER BY m.criado DESC,m.id DESC LIMIT 1)='entradacliente' ORDER BY v.ultima_em LIMIT 50`, ...arg),
    equipe: todos(`SELECT u.nome,COUNT(*) qtd FROM conversas v JOIN usuarios u ON u.id=v.atendente_id WHERE v.ultima_em>=?${filtro} GROUP BY u.id ORDER BY qtd DESC`, ini, ...arg),
    funil: todos('SELECT e.nome,e.cor,COUNT(c.id) qtd FROM etapas e LEFT JOIN contatos c ON c.etapa_id=e.id GROUP BY e.id ORDER BY e.ordem,e.id') };
}
