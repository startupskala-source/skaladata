// Link rastreado do anúncio e aviso de compra para a Meta (API de Conversões).
// Caminho: anúncio > /l/nome (guarda o clique) > WhatsApp com um código na mensagem > conversa > venda > Meta.
import { createHash, randomInt } from 'node:crypto';
const D = 864e5, LETRAS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // sem I, L, O, 0 e 1, que confundem
const ROBOS = /bot|crawl|spider|slurp|facebookexternalhit|facebookcatalog|meta-external|whatsapp\/|preview|headless|curl|python|wget/i;
const ESPERAS = [60e3, 5 * 60e3, 30 * 60e3, 2 * 3600e3, 12 * 3600e3];
const PAIS = [['55', 'br'], ['244', 'ao'], ['351', 'pt'], ['258', 'mz'], ['238', 'cv'], ['239', 'st'], ['245', 'gw'], ['1', 'us']];
export const codificar = (t) => createHash('sha256').update(String(t)).digest('hex');
export const lerCodigo = (texto) => String(texto ?? '').toUpperCase().match(/#([A-HJKMNP-Z2-9]{6})(?![A-Z0-9])/)?.[1] ?? null;
const curto = (v, n) => { const t = String(v ?? '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, n); return t && !/\{\{.*\}\}/.test(t) ? t : null; }; // {{...}} é o campo da Meta que não foi preenchido

export function criarRastreio(db, { buscar = fetch, agora = Date.now, avisar = () => {}, versao = 'v26.0', numeroPara = (n) => n } = {}) {
  const um = (s, ...a) => db.prepare(s).get(...a), todos = (s, ...a) => db.prepare(s).all(...a), rodar = (s, ...a) => db.prepare(s).run(...a);
  const pixel = () => um('SELECT * FROM meta_pixel WHERE id=1');

  // ---- clique ----
  const visitas = new Map(); // freio: ninguém enche o banco recarregando a página
  function podeContar(ip) {
    const t = agora(), v = visitas.get(ip) ?? { n: 0, em: t }; if (t - v.em > 60e3) { v.n = 0; v.em = t; }
    v.n++; visitas.set(ip, v); if (visitas.size > 5000) for (const [k, x] of visitas) if (t - x.em > 60e3) visitas.delete(k);
    return v.n <= 20;
  }
  function abrir(slug, q, { ip = null, ua = '' } = {}) {
    const l = um('SELECT * FROM links WHERE slug=? AND ativo=1', slug); if (!l) return null;
    const destino = (codigo) => `https://wa.me/${numeroPara(l.numero)}?text=${encodeURIComponent(l.texto + (codigo ? `\n\nAtendimento #${codigo}` : ''))}`;
    const sem = String(q.get('sem') ?? ''); // a pessoa escolheu não ser medida: apaga o clique dela
    if (q.has('sem')) { rodar('DELETE FROM cliques WHERE codigo=? AND link_id=? AND contato_id IS NULL', sem, l.id); return { ir: destino(null) }; }
    if (!ua || ROBOS.test(ua) || !podeContar(ip ?? '')) return { destino: destino(null) };
    const fbclid = String(q.get('fbclid') ?? ''), valido = /^[\w.\-]{10,500}$/.test(fbclid);
    let codigo; do { codigo = Array.from({ length: 6 }, () => LETRAS[randomInt(LETRAS.length)]).join(''); } while (um('SELECT 1 FROM cliques WHERE codigo=?', codigo));
    const ad = String(q.get('ad_id') ?? '');
    rodar('INSERT INTO cliques(link_id,codigo,fbc,anuncio_id,utm_source,utm_campaign,utm_content,ip,ua,criado) VALUES(?,?,?,?,?,?,?,?,?,?)', l.id, codigo, valido ? `fb.1.${agora()}.${fbclid}` : null, /^\d{5,25}$/.test(ad) ? ad : null, curto(q.get('utm_source'), 80), curto(q.get('utm_campaign'), 150), curto(q.get('utm_content'), 150), ip, curto(ua, 400), agora());
    return { destino: destino(codigo), codigo };
  }

  // Chegou mensagem com o código: descobre a campanha. Cada código vale para uma pessoa só, por 30 dias.
  function achar(texto, contatoId) {
    const cod = lerCodigo(texto); if (!cod) return null;
    const c = um('SELECT * FROM cliques WHERE codigo=? AND criado>?', cod, agora() - 30 * D); if (!c || (c.contato_id && c.contato_id !== contatoId)) return null;
    let campanha = um('SELECT campanha_id FROM links WHERE id=?', c.link_id)?.campanha_id ?? null;
    const nome = [c.utm_campaign, c.utm_content].filter(Boolean).join(' › ');
    if (c.anuncio_id) { rodar('INSERT OR IGNORE INTO campanhas(nome,anuncio_id) VALUES(?,?)', nome || `Anúncio ${c.anuncio_id}`, c.anuncio_id); campanha = um('SELECT id FROM campanhas WHERE anuncio_id=?', c.anuncio_id).id; }
    else if (!campanha && c.utm_campaign) campanha = um('SELECT id FROM campanhas WHERE nome=?', nome)?.id ?? Number(rodar('INSERT INTO campanhas(nome) VALUES(?)', nome).lastInsertRowid);
    return { id: c.id, campanha, novo: !c.contato_id };
  }
  function usar(clique, contatoId) {
    if (!clique.novo) return;
    rodar('UPDATE cliques SET contato_id=?, usado_em=? WHERE id=?', contatoId, agora(), clique.id);
    if (pixel()?.contato) guardar('Contact', { contato_id: contatoId, chave: `contato-${clique.id}` });
    avisar('links');
  }

  // ---- aviso para a Meta ----
  const veioDeAnuncio = (contatoId, ate) => um('SELECT * FROM cliques WHERE contato_id=? AND criado<=? AND criado>? ORDER BY criado DESC LIMIT 1', contatoId, ate, ate - 90 * D);
  function guardar(evento, { contato_id, venda_id = null, chave }) {
    const p = pixel(); if (!p?.ligado || !contato_id) return;
    if (p.quais !== 'todas' && !veioDeAnuncio(contato_id, agora()) && !um('SELECT ctwa_clid FROM contatos WHERE id=?', contato_id)?.ctwa_clid) return; // só quem veio de link ou anúncio
    rodar('INSERT OR IGNORE INTO conversoes(chave,evento,venda_id,contato_id,quando,proximo_em) VALUES(?,?,?,?,?,?)', chave, evento, venda_id, contato_id, agora(), agora());
  }
  // Chamado dentro da mesma gravação da venda. A mesma venda nunca é avisada duas vezes.
  const vendeu = (v) => guardar('Purchase', { contato_id: v.contato_id, venda_id: v.id, chave: `venda-${v.id}` });

  function montar(x) {
    if (agora() - x.quando > 7 * D - 36e5) throw new Error('Passou de 7 dias: a Meta não aceita mais');
    const c = um('SELECT * FROM contatos WHERE id=?', x.contato_id), k = veioDeAnuncio(x.contato_id, x.quando); if (!c) throw new Error('O contato não existe mais');
    const pais = PAIS.find(([d]) => c.telefone.startsWith(d))?.[1];
    const user_data = { ph: [codificar(c.telefone.replace(/^0+/, ''))], external_id: [codificar(`skala-${c.id}`)], ...(pais ? { country: [codificar(pais)] } : {}) };
    if (k) { if (k.fbc) user_data.fbc = k.fbc; if (k.ip) user_data.client_ip_address = k.ip; if (k.ua) user_data.client_user_agent = k.ua; }
    const e = { event_name: x.evento, event_time: Math.floor(x.quando / 1000), event_id: x.chave, action_source: 'chat', user_data }; // a compra foi combinada por conversa
    if (x.evento === 'Purchase') {
      const v = um('SELECT * FROM vendas WHERE id=?', x.venda_id); if (!v) throw new Error('A venda não existe mais'); if (v.status !== 'paga') throw new Error('A venda deixou de estar paga');
      let valor = v.valor, moeda = v.moeda;
      if (moeda === 'AOA') { const t = v.cambio || Number(um("SELECT valor FROM config WHERE chave='cambio_AOA'")?.valor); if (!t) throw new Error('Informe o câmbio do kwanza em Configurações'); valor = Math.round(valor * t); moeda = 'BRL'; }
      e.custom_data = { currency: moeda, value: valor / 100, order_id: String(v.id) };
    }
    return e;
  }
  async function mandar(eventos, p, teste) {
    const r = await buscar(`https://graph.facebook.com/${versao}/${p.pixel}/events`, { method: 'POST', signal: AbortSignal.timeout(20000), headers: { authorization: `Bearer ${p.token}`, 'content-type': 'application/json' }, body: JSON.stringify({ data: eventos, ...(teste ? { test_event_code: teste } : {}) }) });
    const j = await r.json().catch(() => ({})); if (r.ok && !j.error) return j;
    const c = j.error?.code, e = new Error(c === 190 ? 'O token do pixel venceu ou é inválido. Conecte de novo.' : [10, 200].includes(c) ? 'Este token não tem permissão para enviar eventos nesse pixel.' : j.error?.error_user_msg || j.error?.message || `A Meta respondeu ${r.status}`);
    e.definitivo = r.status >= 400 && r.status < 500 && ![4, 17, 32, 613, 80004].includes(c) && r.status !== 429; e.acesso = [10, 190, 200].includes(c); throw e;
  }
  rodar("UPDATE conversoes SET status='fila' WHERE status='enviando'"); // fechou no meio: pode repetir, a Meta junta pelo mesmo código
  let ocupado = false;
  async function girar() {
    if (ocupado) return; const p = pixel(); if (!p?.ligado || p.parado) return; ocupado = true;
    try {
      for (const x of todos("SELECT * FROM conversoes WHERE status='fila' AND proximo_em<=? ORDER BY id LIMIT 10", agora())) {
        rodar("UPDATE conversoes SET status='enviando' WHERE id=?", x.id); const n = x.tentativas + 1;
        const fim = (st, resp, espera) => rodar('UPDATE conversoes SET status=?, tentativas=?, resposta=?, proximo_em=? WHERE id=?', st, n, resp, espera ? agora() + espera : 0, x.id);
        let ev; try { ev = montar(x); } catch (e) { fim('falhou', e.message); avisar('links'); continue; }
        try { await mandar([ev], p, null); fim('ok', `Recebido${ev.user_data.fbc ? ' com o clique do anúncio' : ' só com o telefone'}`); }
        catch (e) {
          if (e.acesso) { fim('fila', e.message, 1); rodar('UPDATE meta_pixel SET parado=1, erro=? WHERE id=1', e.message); avisar('links'); return; } // token ruim: guarda tudo e espera
          const espera = e.definitivo ? 0 : ESPERAS[n - 1]; fim(espera ? 'fila' : 'falhou', e.name === 'TimeoutError' ? 'A Meta não respondeu' : e.message === 'fetch failed' ? 'Sem internet' : e.message, espera);
        }
        avisar('links');
      }
    } finally { ocupado = false; }
  }
  async function conectar(d) {
    const velho = pixel(), id = String(d.pixel ?? '').replace(/\D/g, ''), token = String(d.token ?? '').trim() || (velho?.pixel === id ? velho.token : '');
    if (id.length < 6) throw new Error('Informe o número do pixel'); if (!token) throw new Error('Cole o token do pixel');
    rodar('INSERT INTO meta_pixel(id,pixel,token,ligado,quais,contato) VALUES(1,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET pixel=excluded.pixel,token=excluded.token,ligado=excluded.ligado,quais=excluded.quais,contato=excluded.contato,parado=0,erro=NULL', id, token, d.ligado ? 1 : 0, d.quais === 'todas' ? 'todas' : 'anuncio', d.contato ? 1 : 0);
    rodar("UPDATE conversoes SET proximo_em=0 WHERE status='fila'"); avisar('links');
  }
  // Teste com nome próprio: a Meta conta eventos de teste de verdade, então nunca mandamos uma compra falsa.
  async function testar(codigo) {
    const p = pixel(); if (!p) throw new Error('Conecte o pixel primeiro'); codigo = String(codigo ?? '').trim(); if (!/^TEST\w{2,20}$/i.test(codigo)) throw new Error('Cole o código que aparece em Testar eventos (começa com TEST)');
    await mandar([{ event_name: 'TesteSkalaData', event_time: Math.floor(agora() / 1000), event_id: `teste-${agora()}`, action_source: 'chat', user_data: { external_id: [codificar('teste-skaladata')], country: [codificar('br')], client_user_agent: 'SkalaData' } }], p, codigo);
    rodar('UPDATE meta_pixel SET parado=0, erro=NULL WHERE id=1'); avisar('links');
  }
  const estado = () => { const p = pixel(); return { pixel: p ? { pixel: p.pixel, ligado: !!p.ligado, quais: p.quais, contato: !!p.contato, parado: !!p.parado, erro: p.erro } : null, fila: um("SELECT COUNT(*) n FROM conversoes WHERE status IN('fila','enviando')").n,
    saude: um("SELECT COALESCE(SUM(status='ok'),0) ok,COALESCE(SUM(status='falhou'),0) falhou,COALESCE(SUM(status IN('fila','enviando')),0) fila,COALESCE(SUM(status='ok' AND resposta LIKE '%clique%'),0) clique,MAX(CASE WHEN status='ok' THEN quando END) ultimo FROM conversoes WHERE quando>=?", agora() - 7 * D),
    envios: todos('SELECT x.id,x.evento,x.status,x.tentativas,x.resposta,x.quando,c.nome,v.valor,v.moeda FROM conversoes x LEFT JOIN contatos c ON c.id=x.contato_id LEFT JOIN vendas v ON v.id=x.venda_id ORDER BY x.id DESC LIMIT 15') }; };
  const listar = () => todos(`SELECT l.*,(SELECT COUNT(*) FROM cliques c WHERE c.link_id=l.id) cliques,(SELECT COUNT(DISTINCT contato_id) FROM cliques c WHERE c.link_id=l.id) conversas,
    (SELECT COUNT(*) FROM vendas v WHERE v.status='paga' AND (SELECT c.link_id FROM cliques c WHERE c.contato_id=v.contato_id AND c.criado<=v.criado ORDER BY c.criado DESC LIMIT 1)=l.id) vendas FROM links l ORDER BY l.id DESC`);
  // Privacidade: clique sem conversa some em 30 dias; o resto perde endereço, navegador e código do clique em 90.
  function limpar() { rodar('DELETE FROM cliques WHERE contato_id IS NULL AND criado<?', agora() - 30 * D); rodar('UPDATE cliques SET fbc=NULL, ip=NULL, ua=NULL WHERE criado<? AND (fbc IS NOT NULL OR ip IS NOT NULL OR ua IS NOT NULL)', agora() - 90 * D); }
  return { abrir, achar, usar, vendeu, girar, conectar, testar, estado, listar, limpar, desconectar: () => { rodar('DELETE FROM meta_pixel'); rodar("DELETE FROM conversoes WHERE status='fila'"); avisar('links'); } };
}
