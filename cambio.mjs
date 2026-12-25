// Câmbio automático. Dólar: AwesomeAPI (minuto a minuto). Kwanza: ExchangeRate-API (uma vez por dia) sobre o dólar do momento.
export function criarCambio(db, { buscar = fetch, agora = Date.now, avisar = () => {}, aoMudar = () => {} } = {}) {
  const ler = (k) => db.prepare('SELECT valor FROM config WHERE chave=?').get(k)?.valor ?? null;
  const gravar = (k, v) => db.prepare('INSERT INTO config VALUES(?,?) ON CONFLICT(chave) DO UPDATE SET valor=excluded.valor').run(k, String(v));
  const automatico = () => ler('cambio_auto') !== '0', desconto = () => Math.min(90, Math.max(0, Number(ler('cambio_desconto')) || 0));
  let kwanzas = null, ultimo = 0, ocupado = null;
  const pegar = async (u) => { const r = await buscar(u, { signal: AbortSignal.timeout(10000) }); if (!r.ok) throw new Error(`cotação: resposta ${r.status}`); return r.json(); };
  const entre = (v, a, b) => { v = Number(v); if (!(v > a && v < b)) throw new Error('cotação fora do normal'); return v; };

  async function buscarTudo() {
    ultimo = agora();
    if (!kwanzas || agora() - kwanzas.em > 6 * 3600e3) {
      try { const j = await pegar('https://open.er-api.com/v6/latest/USD'); kwanzas = { em: agora(), porDolar: entre(j.rates?.AOA, 50, 20000), dolar: entre(j.rates?.BRL, .5, 100) }; } catch (e) { if (!kwanzas) console.error('kwanza:', e.message); }
    }
    let dolar;
    try { dolar = entre((await pegar('https://economia.awesomeapi.com.br/json/last/USD-BRL')).USDBRL?.bid, .5, 100); } catch (e) { if (!kwanzas) throw e; dolar = kwanzas.dolar; } // reserva: cotação do dia
    if (!automatico()) return; // desligaram enquanto buscava
    gravar('mercado_USD', dolar); if (kwanzas) gravar('mercado_AOA', Number((dolar / kwanzas.porDolar).toPrecision(8)));
    gravar('cambio_em', agora()); aplicar();
  }
  function aplicar() { // no lucro vale o que você recebe de fato: mercado menos a perda do saque
    const f = 1 - desconto() / 100; let mudou = false;
    for (const m of ['USD', 'AOA']) { const v = Number(ler(`mercado_${m}`)); if (!v) continue; const n = String(Number((v * f).toPrecision(8))); if (ler(`cambio_${m}`) !== n) { gravar(`cambio_${m}`, n); mudou = true; } }
    if (mudou) { aoMudar(); avisar('cambio'); }
  }
  const atualizar = () => (ocupado ??= buscarTudo().finally(() => { ocupado = null; }));
  // Com alguém olhando, a cada minuto. Sem ninguém, a cada 10.
  const conferir = (olhando) => { if (automatico() && !ocupado && agora() - ultimo >= (olhando ? 60e3 : 600e3)) atualizar().catch((e) => console.error('câmbio:', e.message)); };
  const estado = () => ({ auto: automatico(), USD: Number(ler('cambio_USD')) || null, AOA: Number(ler('cambio_AOA')) || null, em: automatico() ? Number(ler('cambio_em')) || null : null, desconto: desconto() });
  return { atualizar, aplicar, conferir, estado, automatico };
}
