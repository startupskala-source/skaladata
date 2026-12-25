// Retenção da VSL: o site avisa quais segundos cada visita viu. Não guarda IP nem dados da pessoa; o nome só aparece se ela comprar.
const ID = /^[0-9a-f]{20}$/, ROBO = /bot|crawl|spider|preview|facebookexternalhit|whatsapp\/|headlesschrome|lighthouse/i, HORA = 36e5;
const junta = (a, b, n) => { let r = ''; for (let i = 0; i < n; i++) r += a[i] === '1' || b[i] === '1' ? '1' : '0'; return r; };
const curto = (t) => String(t ?? '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, 120);
export const relogio = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

export function criarVsl(db, { agora = Date.now, avisar = () => {} } = {}) {
  const um = (s, ...a) => db.prepare(s).get(...a), todos = (s, ...a) => db.prepare(s).all(...a), rodar = (s, ...a) => db.prepare(s).run(...a);
  const vindas = new Map(); let limpo = 0, avisou = 0;
  function cabe(ip, nova) { // freio por aparelho de internet; o endereço fica só na memória
    const t = agora(); if (t - limpo > HORA) { vindas.clear(); limpo = t; }
    const v = vindas.get(ip) ?? { n: 0, novas: 0 }; v.n++; if (nova) v.novas++; vindas.set(ip, v); return v.n <= 6000 && v.novas <= 300;
  }
  function receber(codigo, d, { ip = '', ua = '', site = '' } = {}) {
    const v = um('SELECT * FROM vsl_videos WHERE codigo=?', String(codigo)); if (!v) return 'video';
    if (v.site && site && site !== v.site) return 'site'; if (ROBO.test(ua)) return 'robo';
    if (!d || typeof d !== 'object' || !ID.test(d.s) || !ID.test(d.p)) return 'invalido';
    const n = v.duracao, bits = (t) => (typeof t === 'string' && t.length <= n && /^[01]*$/.test(t) ? t.padEnd(n, '0') : null), viu = bits(d.v), ouviu = bits(d.o); if (!viu || !ouviu) return 'invalido';
    const seg = (x) => (Number.isInteger(x) && x >= 0 && x <= n ? x : null), ja = um('SELECT * FROM vsl_vistas WHERE sessao=?', d.s); if (ja && ja.video_id !== v.id) return 'invalido';
    if (!cabe(ip, !ja)) return 'limite';
    if (!ja) {
      const u = d.u && typeof d.u === 'object' ? d.u : {}, aparelho = /iPad|Tablet/i.test(ua) ? 'Tablet' : /Mobile|Android|iPhone/i.test(ua) ? 'Celular' : 'Computador';
      rodar('INSERT INTO vsl_vistas(video_id,sessao,pessoa,viu,ouviu,som_em,clique_em,fim,campanha,anuncio,origem,aparelho,criado,visto_em) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)', v.id, d.s, d.p, viu, ouviu, seg(d.som), seg(d.c), ouviu[n - 1] === '1' ? 1 : 0, curto(u.campanha), curto(u.anuncio), curto(u.origem), aparelho, agora(), agora());
    } else {
      const o = junta(ja.ouviu, ouviu, n);
      rodar('UPDATE vsl_vistas SET viu=?, ouviu=?, som_em=COALESCE(som_em,?), clique_em=COALESCE(clique_em,?), fim=?, visto_em=? WHERE id=?', junta(ja.viu, viu, n), o, seg(d.som), seg(d.c), o[n - 1] === '1' ? 1 : 0, agora(), ja.id);
    }
    if (agora() - avisou > 4000) { avisou = agora(); avisar('vsl'); } return 'ok';
  }
  // A página põe o código da visita no link de pagamento, e ele volta no aviso de compra.
  const sessaoDe = (sck) => /^vs([0-9a-f]{20})$/.exec(String(sck ?? ''))?.[1] ?? null;
  function vendeu(sck, vendaId) { const s = sessaoDe(sck); return s ? rodar('UPDATE vsl_vistas SET venda_id=COALESCE(venda_id,?), clique_em=COALESCE(clique_em,0) WHERE sessao=?', vendaId, s).changes > 0 : false; }

  const ultimo = (t) => t.lastIndexOf('1') + 1;
  function painel({ video, dias = 30, som = false }) {
    const v = um('SELECT * FROM vsl_videos WHERE id=?', video); if (!v) return null;
    const desde = agora() - dias * 864e5, l = todos("SELECT x.*,s.status venda,s.valor,s.moeda,c.nome cliente FROM vsl_vistas x LEFT JOIN vendas s ON s.id=x.venda_id LEFT JOIN contatos c ON c.id=s.contato_id LEFT JOIN envios n ON n.venda_id=s.id WHERE x.video_id=? AND x.criado>=? ORDER BY x.criado DESC LIMIT 50000", v.id, desde);
    const base = som ? l.filter((x) => x.som_em != null) : l, k = som ? 'ouviu' : 'viu', n = base.length, soma = new Array(v.duracao).fill(0); let segundos = 0;
    for (const x of base) for (let i = 0; i < v.duracao; i++) if (x[k][i] === '1') { soma[i]++; segundos++; }
    const conta = (f) => l.filter(f).length, grupo = (f) => { const m = new Map(); for (const x of l) { const c = f(x), g = m.get(c) ?? { nome: c, visitas: 0, som: 0, fim: 0, cliques: 0, compras: 0 }; g.visitas++; if (x.som_em != null) g.som++; if (x.fim) g.fim++; if (x.clique_em != null) g.cliques++; if (x.venda === 'paga') g.compras++; m.set(c, g); } return [...m.values()].sort((a, b) => b.visitas - a.visitas).slice(0, 12); };
    return { video: v, base: n, visitas: l.length, pessoas: new Set(l.map((x) => x.pessoa)).size, som: conta((x) => x.som_em != null), fim: conta((x) => x.fim), cliques: conta((x) => x.clique_em != null), compras: conta((x) => x.venda === 'paga'), medio: n ? segundos / n : 0,
      curva: soma.map((q, i) => ({ s: i, q, p: n ? q / n * 100 : 0 })), origens: grupo((x) => x.anuncio || x.campanha || x.origem || 'Sem identificação'), aparelhos: grupo((x) => x.aparelho),
      ultimas: base.slice(0, 200).map((x) => ({ id: x.id, quando: x.criado, quem: x.cliente || null, codigo: x.pessoa.slice(0, 4), voltas: l.reduce((a, y) => a + (y.pessoa === x.pessoa), 0), aparelho: x.aparelho, origem: x.anuncio || x.campanha || x.origem, viu: x[k], ate: ultimo(x[k]), som: x.som_em, clique: x.clique_em, fim: x.fim, venda: x.venda })) };
  }
  const limpar = () => rodar('DELETE FROM vsl_vistas WHERE criado<? AND venda_id IS NULL', agora() - 400 * 864e5);
  // De onde vieram as visitas da página e o que cada origem trouxe. Valores em reais, com o câmbio do dia da venda.
  const origens = ({ dias = 30, video = null } = {}) => todos(`SELECT s.origem,s.campanha,s.anuncio,COUNT(*) visitas,SUM(s.clique_em IS NOT NULL) cliques,SUM(COALESCE(v.status='paga',0)) vendas,
    ROUND(SUM(CASE WHEN v.status='paga' THEN v.valor*(CASE v.moeda WHEN 'BRL' THEN 1 ELSE COALESCE(v.cambio,0) END) ELSE 0 END)) receita FROM vsl_vistas s LEFT JOIN vendas v ON v.id=s.venda_id WHERE s.criado>=? ${video ? 'AND s.video_id=?' : ''} GROUP BY 1,2,3 ORDER BY visitas DESC LIMIT 1000`, agora() - dias * 864e5, ...(video ? [video] : []));
  return { origens, receber, vendeu, painel, sessaoDe, limpar };
}
