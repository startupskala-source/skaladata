// Puxa cliques, visitas, ICs, conversas e gasto do Meta Ads, por anúncio e por dia. Só leitura.
const LIMITE = new Set([4, 17, 32, 613, 80000, 80003, 80004, 80014]), D = 864e5;
const somaAcao = (acoes, nomes) => { for (const n of nomes) { const a = (acoes ?? []).find((x) => x.action_type === n); if (a) return Math.round(Number(a.value) || 0); } return 0; };
// A Meta repete a mesma conversão com nomes diferentes: vale o primeiro que existir, nunca a soma.
const VISITA = ['landing_page_view', 'omni_landing_page_view'], IC = ['initiate_checkout', 'omni_initiated_checkout', 'offsite_conversion.fb_pixel_initiate_checkout'], CONVERSA = ['onsite_conversion.messaging_conversation_started_7d'];

export function criarMeta(db, { buscar = fetch, agora = Date.now, avisar = () => {}, versao = 'v26.0' } = {}) {
  const um = (s, ...a) => db.prepare(s).get(...a), todos = (s, ...a) => db.prepare(s).all(...a), rodar = (s, ...a) => db.prepare(s).run(...a);
  const conta = () => um('SELECT * FROM meta_conta WHERE id=1');
  let ocupado = null;

  async function pedir(caminho, params, token) {
    const r = await buscar(`https://graph.facebook.com/${versao}/${caminho}?${new URLSearchParams(params)}`, { headers: { authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(45000) });
    const j = await r.json().catch(() => ({}));
    if (r.ok && !j.error) return j;
    const c = j.error?.code;
    throw new Error(c === 190 ? 'O acesso da Meta venceu ou é inválido. Conecte de novo.' : [10, 200, 294].includes(c) ? 'Este acesso não tem permissão para ler essa conta de anúncios (ads_read).' : LIMITE.has(c) ? 'A Meta pediu para esperar. Tento de novo sozinho.' : c === 100 ? 'Conta de anúncios não encontrada. Confira o número.' : j.error?.message || `A Meta respondeu ${r.status}`);
  }
  const dia = (t, fuso) => new Intl.DateTimeFormat('en-CA', { timeZone: fuso || 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(t);

  async function conectar({ conta: numero, token }) {
    numero = String(numero ?? '').replace(/\D/g, ''); token = String(token ?? '').trim();
    if (!numero || !token) throw new Error('Informe o número da conta e o token');
    const c = await pedir(`act_${numero}`, { fields: 'name,currency,timezone_name' }, token);
    rodar('INSERT OR REPLACE INTO meta_conta(id,conta,token,nome,moeda,fuso) VALUES(1,?,?,?,?,?)', numero, token, c.name ?? numero, c.currency ?? 'BRL', c.timezone_name ?? null);
  }

  // O gasto do Dashboard sai daqui, já em reais.
  function converter() {
    const c = conta(); if (!c) return null;
    const taxa = c.moeda === 'BRL' ? 1 : Number((um("SELECT valor FROM config WHERE chave='cambio_auto'")?.valor !== '0' && um('SELECT valor FROM config WHERE chave=?', `mercado_${c.moeda}`)?.valor) || um('SELECT valor FROM config WHERE chave=?', `cambio_${c.moeda}`)?.valor) || 0;
    rodar('DELETE FROM gastos WHERE campanha_id IN(SELECT campanha_id FROM meta_dias)');
    if (!taxa) return `A conta de anúncios é em ${c.moeda}. Informe o câmbio em Configurações para o gasto aparecer.`;
    rodar('INSERT INTO gastos(campanha_id,dia,valor) SELECT campanha_id,dia,CAST(ROUND(gasto*?) AS INTEGER) FROM meta_dias WHERE gasto>0', taxa);
    return null;
  }

  async function puxar(dias) {
    const c = conta(); if (!c) return;
    const ate = agora(), linhas = [];
    for (let fim = ate; fim > ate - dias * D; fim -= 30 * D) { // em pedaços, para a Meta não recusar por tamanho
      const de = Math.max(fim - 29 * D, ate - (dias - 1) * D); let depois = '';
      for (let p = 0; p < 200; p++) {
        const r = await pedir(`act_${c.conta}/insights`, { level: 'ad', time_increment: '1', limit: '500', time_range: JSON.stringify({ since: dia(de, c.fuso), until: dia(fim, c.fuso) }), fields: 'ad_id,ad_name,campaign_name,spend,inline_link_clicks,actions,date_start', ...(depois ? { after: depois } : {}) }, c.token);
        linhas.push(...(r.data ?? [])); depois = r.paging?.next ? r.paging.cursors?.after : ''; if (!depois) break;
      }
    }
    if (conta()?.token !== c.token) return; // trocaram a conta no meio
    db.exec('BEGIN');
    try {
      rodar('DELETE FROM meta_dias WHERE dia>=?', dia(ate - (dias - 1) * D, c.fuso));
      for (const l of linhas) {
        const nome = [l.campaign_name, l.ad_name].filter(Boolean).join(' › ') || `Anúncio ${l.ad_id}`, k = um('SELECT * FROM campanhas WHERE anuncio_id=?', String(l.ad_id));
        if (!k) rodar('INSERT INTO campanhas(nome,anuncio_id,meta_nome) VALUES(?,?,?)', nome, String(l.ad_id), nome);
        else if (k.meta_nome !== nome) rodar('UPDATE campanhas SET nome=CASE WHEN meta_nome IS NULL OR nome=meta_nome THEN ? ELSE nome END, meta_nome=? WHERE id=?', nome, nome, k.id); // nome trocado à mão fica
        rodar('INSERT OR REPLACE INTO meta_dias VALUES(?,?,?,?,?,?,?)', um('SELECT id FROM campanhas WHERE anuncio_id=?', String(l.ad_id)).id, l.date_start, Math.round((Number(l.spend) || 0) * 100), Math.round(Number(l.inline_link_clicks) || 0), somaAcao(l.actions, VISITA), somaAcao(l.actions, IC), somaAcao(l.actions, CONVERSA));
      }
      const aviso = converter();
      rodar('UPDATE meta_conta SET sincronizado_em=?, completo_em=CASE WHEN ?>=30 THEN ? ELSE completo_em END, erro=? WHERE id=1', agora(), dias, agora(), aviso);
      db.exec('COMMIT');
    } catch (e) { db.exec('ROLLBACK'); throw e; }
  }
  function sincronizar(dias) {
    ocupado ??= (async () => {
      const c = conta(); if (!c) throw new Error('Conecte a conta de anúncios');
      rodar('UPDATE meta_conta SET tentado_em=? WHERE id=1', agora());
      // A Meta ajusta números de dias passados, por isso o mês inteiro é refeito uma vez por dia.
      try { await puxar(dias ?? (!c.completo_em ? 90 : agora() - c.completo_em > D ? 30 : 3)); }
      catch (e) { rodar('UPDATE meta_conta SET erro=? WHERE id=1', e.message); throw e; }
      finally { avisar('meta'); }
    })().finally(() => { ocupado = null; });
    return ocupado;
  }
  const conferir = () => { const c = conta(); if (c && !ocupado && agora() - (c.tentado_em ?? 0) > 15 * 60e3) sincronizar().catch((e) => console.error('meta ads:', e.message)); };
  const estado = () => { const c = conta(); return c ? { conectado: true, nome: c.nome, conta: c.conta, moeda: c.moeda, sincronizado_em: c.sincronizado_em, erro: c.erro, ocupado: !!ocupado } : { conectado: false }; };
  return { conectar, sincronizar, conferir, converter, estado, desconectar: () => { rodar('DELETE FROM meta_conta'); avisar('meta'); } };
}
