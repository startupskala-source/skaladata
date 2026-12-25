// Provedor de pagamento (Cakto): manda o link de pagamento com o código da conversa e recebe o aviso de compra.
// A chave fica no arquivo .env e nunca vai para o banco nem para a tela.
import { createHmac, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { request } from 'node:https';
import { readFileSync } from 'node:fs';
const API = 'https://api.cakto.com.br/public_api', EVENTOS = ['purchase_approved', 'refund', 'chargeback', 'pix_gerado', 'checkout_abandonment'];
const motivo = (j) => { const t = typeof j?.detail === 'string' ? j.detail : Object.values(j ?? {}).flat().find((x) => typeof x === 'string'); return t ? ': ' + t.replace(/cakto/gi, 'provedor').slice(0, 160) : ''; };
const objeto = (x) => (x && typeof x === 'object' && !Array.isArray(x) ? x : {}), digitos = (x) => String(x ?? '').replace(/\D/g, '');

// O saque só sai com o certificado cadastrado no painel do provedor.
export function pedirComCertificado({ corpo, cabecalhos, cert, key, host = 'api-mtls.cakto.com.br', porta = 443, ca }) {
  return new Promise((ok, erro) => {
    const r = request({ host, port: porta, ca, path: '/public_api/withdrawals/', method: 'POST', cert, key, agent: false, timeout: 30000, headers: { ...cabecalhos, 'content-length': Buffer.byteLength(corpo) } }, (x) => { let t = ''; x.setEncoding('utf8'); x.on('data', (c) => { t += c; }); x.on('error', erro); x.on('end', () => { let j = {}; try { j = JSON.parse(t); } catch { /* sem corpo */ } ok({ status: x.statusCode, j }); }); });
    r.on('timeout', () => r.destroy(new Error('tempo'))); r.on('error', erro); r.end(corpo);
  });
}
export function lerCertificado(pasta) { try { return { cert: readFileSync(`${pasta}/saque.crt`), key: readFileSync(`${pasta}/saque.key`) }; } catch { return null; } }

export function lerEnv(caminho) {
  let t = ''; try { t = readFileSync(caminho, 'utf8').replace(/^\uFEFF/, ''); } catch { /* sem arquivo */ }
  const v = {}; for (const l of t.split(/\r?\n/)) { const m = l.match(/^\s*(CAKTO_[A-Z_]+)\s*=\s*(.*?)\s*$/); if (m) v[m[1]] = m[2].replace(/^(["'])(.*)\1$/, '$2').trim(); }
  return { id: v.CAKTO_CLIENT_ID || '', segredo: v.CAKTO_CLIENT_SECRET || '' };
}

export function criarPagamentos(db, { buscar = fetch, agora = Date.now, avisar = () => {}, credenciais = () => ({ id: '', segredo: '' }), endereco = () => '', certificado = () => null, comCertificado = pedirComCertificado, aoPagar = () => {}, aoEstornar = () => {} } = {}) {
  const um = (s, ...a) => db.prepare(s).get(...a), todos = (s, ...a) => db.prepare(s).all(...a), rodar = (s, ...a) => db.prepare(s).run(...a);
  rodar('INSERT OR IGNORE INTO pagamentos_conta(id,chave_link) VALUES(1,?)', randomBytes(24).toString('hex'));
  const conta = () => um('SELECT * FROM pagamentos_conta WHERE id=1');
  let acesso = null; // só na memória

  async function chamar(caminho, o = {}) {
    let r; try { r = await buscar(API + caminho, { redirect: 'error', signal: AbortSignal.timeout(20000), ...o }); } catch (e) { throw new Error(e.name === 'TimeoutError' ? 'O provedor de pagamento não respondeu' : 'Não consegui falar com o provedor de pagamento'); }
    return { r, j: await r.json().catch(() => ({})) };
  }
  async function entrar() {
    const c = credenciais(); if (!c.id || !c.segredo) throw new Error('Falta a chave: abra o arquivo .env, cole o ID e o segredo e salve');
    if (acesso && acesso.de === c.id + c.segredo && acesso.ate > agora()) return acesso.token;
    const { r, j } = await chamar('/token/', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ client_id: c.id, client_secret: c.segredo }).toString() });
    if (!r.ok || !j.access_token) throw new Error(r.status === 429 ? 'O provedor de pagamento pediu para esperar um pouco' : r.status >= 500 ? 'O provedor de pagamento está fora do ar' : 'A chave de pagamento foi recusada. Confira o ID e o segredo no arquivo .env');
    acesso = { token: j.access_token, ate: agora() + Math.max(60, (Number(j.expires_in) || 3600) - 300) * 1000, de: c.id + c.segredo };
    return acesso.token;
  }
  async function pedir(metodo, caminho, corpo) {
    for (let vez = 0; ; vez++) {
      const { r, j } = await chamar(caminho, { method: metodo, headers: { authorization: `Bearer ${await entrar()}`, 'content-type': 'application/json' }, ...(corpo ? { body: JSON.stringify(corpo) } : {}) });
      if (r.ok) return j;
      if (r.status === 401 && !vez) { acesso = null; continue; }
      const e = new Error(r.status === 403 ? 'A chave não tem permissão. No painel de pagamentos, marque: produtos (ler e escrever), ofertas (ler) e webhooks (escrever)' : r.status === 429 ? 'O provedor de pagamento pediu para esperar um pouco' : `O provedor de pagamento recusou (${r.status})${motivo(j)}`);
      e.status = r.status; throw e;
    }
  }
  async function paginas(caminho) { const l = []; for (let p = 1; p <= 20; p++) { const j = await pedir('GET', `${caminho}${caminho.includes('?') ? '&' : '?'}limit=100&page=${p}`); l.push(...(j.results ?? [])); if (!j.next) break; } return l; }
  async function ofertas() {
    const [o, p] = [await paginas('/offers/?status=active'), await paginas('/products/')], nome = new Map(p.map((x) => [String(x.id), x.name]));
    return o.filter((x) => /^[\w-]{3,64}$/.test(x.id)).map((x) => ({ id: x.id, produto: String(x.product ?? ''), nome: [nome.get(String(x.product)), x.name].filter((n, i, a) => n && a.indexOf(n) === i).join(' › ') || x.id, valor: Math.round(Number(x.price) * 100) || 0, moeda: x.currency ?? 'BRL' }));
  }
  async function ligarProduto(produtoId, oferta) {
    if (!um('SELECT 1 FROM produtos WHERE id=?', produtoId)) throw new Error('Produto não encontrado');
    if (!oferta) { rodar('UPDATE produtos SET pag_oferta=NULL, pag_produto=NULL, pag_nosso=0 WHERE id=?', produtoId); return; }
    const o = (await ofertas()).find((x) => x.id === oferta); if (!o) throw new Error('Essa oferta não está mais ativa no provedor');
    if (um('SELECT 1 FROM produtos WHERE pag_oferta=? AND id<>?', o.id, produtoId)) throw new Error('Essa oferta já está ligada a outro produto');
    rodar('UPDATE produtos SET pag_oferta=?, pag_produto=?, pag_nosso=0 WHERE id=?', o.id, o.produto, produtoId);
  }
  // O produto é cadastrado só aqui. A Cakto precisa de um para cobrar, então criamos lá com o mesmo nome e preço.
  const reais = (c) => (c / 100).toFixed(2), caber = (d) => { if (d.moeda !== 'BRL') throw new Error('A cobrança automática é só para produto em reais'); if (d.preco < 500 || d.preco > 25000000) throw new Error('O provedor aceita preço de R$ 5,00 a R$ 250.000,00'); };
  const criando = new Set();
  async function criarProduto(id) {
    const p = um('SELECT * FROM produtos WHERE id=?', id); if (!p) throw new Error('Produto não encontrado'); if (p.pag_oferta) throw new Error('Este produto já tem cobrança ligada');
    caber(p); if (criando.has(id)) throw new Error('Já estou criando. Espere um instante'); criando.add(id);
    try {
      let la = p.pag_nosso ? p.pag_produto : null; // criou da outra vez e parou no meio: continua, sem criar outro
      if (!la) {
        const j = await pedir('POST', '/products/', { name: p.nome.slice(0, 255), description: p.descricao || p.nome, type: 'unique', prices: [{ currency: 'BRL', amount: reais(p.preco) }], paymentMethods: ['pix'] }); // só na criação dá para escolher os métodos por aqui
        if (!j.id) throw new Error('O provedor não confirmou o produto. Confira no painel de pagamentos antes de tentar de novo'); la = String(j.id);
        rodar('UPDATE produtos SET pag_produto=?, pag_nosso=1 WHERE id=?', la, id);
      }
      const l = (await pedir('GET', `/offers/?product=${encodeURIComponent(la)}`)).results ?? [], o = l.find((x) => x.default) ?? l[0];
      if (!o || !/^[\w-]{3,64}$/.test(o.id)) throw new Error('O produto foi criado, mas o link ainda não ficou pronto. Tente de novo em um minuto');
      rodar('UPDATE produtos SET pag_oferta=? WHERE id=?', o.id, id);
      await pedir('PATCH', `/products/${encodeURIComponent(la)}/`, { paymentsOrder: ['pix'], defaultPaymentMethod: 'pix' }).catch(() => {}); // Pix primeiro, se a conta tiver
      return o.status && o.status !== 'active' ? 'Criado, mas o provedor ainda não ativou. Confira no painel de pagamentos.' : null;
    } finally { criando.delete(id); }
  }
  // Muda lá antes de mudar aqui: o cliente nunca paga um preço diferente do que você vê.
  async function mudarProduto(id, d) {
    const p = um('SELECT * FROM produtos WHERE id=?', id); if (!p?.pag_nosso || !p.pag_produto) return;
    const n = { nome: d.nome ?? p.nome, preco: d.preco ?? p.preco, moeda: d.moeda ?? p.moeda, descricao: d.descricao ?? p.descricao }; if (['nome', 'preco', 'moeda', 'descricao'].every((k) => n[k] === p[k])) return;
    caber(n); await pedir('PATCH', `/products/${encodeURIComponent(p.pag_produto)}/`, { ...(n.nome !== p.nome ? { name: n.nome.slice(0, 255) } : {}), ...(n.preco !== p.preco ? { price: reais(n.preco) } : {}), ...(n.descricao !== p.descricao ? { description: n.descricao || n.nome } : {}) });
  }

  // Taxa que o provedor soma ao total do comprador, em centavos. Muda por conta, então sempre pergunta.
  async function taxaCliente() { return ((await pedir('GET', '/fees/')).customerFees ?? []).reduce((t, x) => t + Math.round(Number(x.amount) * 100 || 0), 0); }

  // ---- link ----
  // O código diz de qual conversa é a compra. A assinatura impede alguém de trocar o número e receber no nome de outro.
  const selo = (v) => createHmac('sha256', conta().chave_link).update(`conversa-${v}`).digest('hex').slice(0, 12);
  function link(produtoId, conversaId) {
    const direto = destino(produtoId, conversaId), e = endereco(); // com servidor, o cliente recebe um link do seu endereço
    return e ? `${e}/p/${produtoId}-${conversaId}-${selo(`p${produtoId}-${conversaId}`)}` : direto;
  }
  function abrir(codigo) {
    const m = String(codigo).match(/^(\d{1,12})-(\d{1,12})-([0-9a-f]{12})$/); if (!m || selo(`p${m[1]}-${m[2]}`) !== m[3]) return null;
    try { return { destino: destino(Number(m[1]), Number(m[2])), nome: um('SELECT nome FROM produtos WHERE id=?', Number(m[1])).nome }; } catch { return null; }
  }
  function destino(produtoId, conversaId) {
    const p = um('SELECT * FROM produtos WHERE id=?', produtoId); if (!p?.pag_oferta) throw new Error('Este produto ainda não está com cobrança ligada');
    return `https://pay.cakto.com.br/${p.pag_oferta}?sck=sk${conversaId}x${selo(conversaId)}`;
  }
  const linkGeral = (p) => (p.pag_oferta ? `https://pay.cakto.com.br/${p.pag_oferta}` : null); // o mesmo para todos, sem código de conversa
  function conversaDo(sck) {
    const m = String(sck ?? '').match(/^sk(\d{1,12})x([0-9a-f]{12})$/); if (!m || selo(m[1]) !== m[2]) return null;
    return um('SELECT * FROM conversas WHERE id=?', Number(m[1])) ?? null;
  }

  // ---- avisos ----
  async function ligarAvisos(endereco) {
    if (!/^https:\/\//.test(endereco ?? '')) throw new Error('Primeiro o SkalaData precisa estar num servidor. Informe o endereço em Anúncios, Endereço do sistema');
    const produtos = todos("SELECT DISTINCT pag_produto p FROM produtos WHERE pag_produto<>''").map((x) => x.p); if (!produtos.length) throw new Error('Ligue a cobrança em pelo menos um produto');
    const corpo = { name: 'SkalaData', url: `${endereco}/webhook/pagamento`, products: produtos, events: EVENTOS, status: 'active' }, c = conta(); let j = null;
    if (c.webhook_id) { try { j = await pedir('PUT', `/webhook/${c.webhook_id}/`, corpo); } catch (e) { if (e.status !== 404) throw e; } } // apagaram lá: cria de novo
    j ??= await pedir('POST', '/webhook/', corpo);
    const segredo = j.fields?.secret || (String(j.id) === c.webhook_id ? c.webhook_segredo : null); if (!j.id || !segredo) throw new Error('O provedor não devolveu o segredo do aviso');
    rodar('UPDATE pagamentos_conta SET webhook_id=?, webhook_segredo=?, webhook_url=?, webhook_produtos=? WHERE id=1', String(j.id), segredo, corpo.url, produtos.sort().join());
  }
  async function testarAviso() { const c = conta(); if (!c.webhook_id) throw new Error('Ligue os avisos primeiro'); await pedir('POST', `/webhook/event_test/${c.webhook_id}/`); }

  function conferir(cru, hora, assinatura) {
    const s = conta().webhook_segredo; if (!s || !/^\d{9,11}$/.test(hora ?? '') || Math.abs(agora() / 1000 - Number(hora)) > 300) return false;
    const certo = Buffer.from('v1=' + createHmac('sha256', s).update(`${hora}.`).update(cru).digest('hex')), veio = Buffer.from(String(assinatura ?? ''));
    return certo.length === veio.length && timingSafeEqual(certo, veio);
  }
  // O WhatsApp de alguns DDDs guarda o celular sem o nono dígito.
  function acharTelefone(t) {
    t = digitos(t); if (t.length < 8) return null; if (t.length <= 11 && !t.startsWith('55')) t = '55' + t;
    const outro = /^55\d{2}9\d{8}$/.test(t) ? t.slice(0, 4) + t.slice(5) : /^55\d{10}$/.test(t) ? t.slice(0, 4) + '9' + t.slice(4) : t;
    return { t, contato: um('SELECT * FROM contatos WHERE telefone IN(?,?) ORDER BY telefone=? DESC', t, outro, t) ?? null };
  }
  function tratar(evento, d) {
    d = objeto(d);
    if (evento === 'refund' || evento === 'chargeback') { // inclui a contestação de Pix (MED)
      const v = um('SELECT * FROM vendas WHERE pag_pedido=?', String(d.id ?? '')); if (!v) return 'Estorno de uma venda que não está aqui';
      rodar("UPDATE vendas SET status='estornada' WHERE id=?", v.id); aoEstornar(v.id); return evento === 'refund' ? 'Reembolso: venda estornada' : 'Contestação: venda estornada';
    }
    if (!EVENTOS.includes(evento)) return 'Aviso sem uso aqui';
    const oferta = objeto(d.offer).id, prod = objeto(d.product).id;
    const p = um('SELECT * FROM produtos WHERE pag_oferta=?', String(oferta ?? '')) ?? (d.offer_type && d.offer_type !== 'main' ? null : um("SELECT * FROM produtos WHERE pag_produto=? AND pag_produto<>'' ORDER BY id LIMIT 1", String(prod ?? '')));
    if (!p) return `Produto não ligado: ${String(objeto(d.product).name ?? 'sem nome').slice(0, 60)}`;
    let sck = d.sck; if (!sck) { try { sck = new URL(d.checkoutUrl).searchParams.get('sck'); } catch { /* sem endereço */ } }
    const conversa = conversaDo(sck), cliente = objeto(d.customer); let contato = conversa ? um('SELECT * FROM contatos WHERE id=?', conversa.contato_id) : null;
    if (!contato) {
      const a = acharTelefone(cliente.phone ?? d.customerCellphone); contato = a?.contato ?? null;
      if (!contato && a && evento === 'purchase_approved') { rodar('INSERT INTO contatos(nome,telefone,etapa_id,criado) VALUES(?,?,?,?)', String(cliente.name ?? '').trim().slice(0, 120) || a.t, a.t, um('SELECT id FROM etapas ORDER BY ordem,id LIMIT 1')?.id ?? null, agora()); contato = um('SELECT * FROM contatos WHERE telefone=?', a.t); avisar('contatos'); }
    }
    const conexao = conversa?.conexao_id ?? (contato ? um('SELECT conexao_id FROM conversas WHERE contato_id=? ORDER BY ultima_em DESC', contato.id)?.conexao_id : null) ?? null;
    const pend = contato ? um("SELECT * FROM vendas WHERE contato_id=? AND produto_id=? AND status='pendente' AND pag_pedido IS NULL ORDER BY id DESC", contato.id, p.id) : null;
    const forma = evento === 'pix_gerado' || d.paymentMethod === 'pix' ? 'pix' : d.paymentMethod === 'credit_card' ? 'cartao' : null;
    const nova = (status, valor, moeda, pedido) => rodar('INSERT INTO vendas(contato_id,produto_id,campanha_id,conexao_id,valor,moeda,status,pag_pedido,criado,forma) VALUES(?,?,?,?,?,?,?,?,?,?)', contato?.id ?? null, p.id, contato?.campanha_id ?? null, conexao, valor, moeda, status, pedido, agora(), forma);
    if (evento !== 'purchase_approved') { if (!contato) return 'Pagamento iniciado por alguém que não está nos contatos'; if (pend && forma && !pend.forma) { rodar('UPDATE vendas SET forma=? WHERE id=?', forma, pend.id); rodar("INSERT INTO vendas_eventos(venda_id,status) VALUES(?,'pix')", pend.id); } if (!pend && !(d.id && um('SELECT 1 FROM vendas WHERE pag_pedido=?', String(d.id))) && !um("SELECT 1 FROM vendas WHERE contato_id=? AND produto_id=? AND status='paga' AND criado>?", contato.id, p.id, agora() - 864e5)) nova('pendente', p.preco, p.moeda, null); return evento === 'pix_gerado' ? 'Pix gerado: aguardando pagamento' : 'Abandonou o pagamento'; }
    const pedido = String(d.id ?? ''), valor = Math.round(Number(d.amount) * 100), moeda = d.currency || 'BRL';
    if (!pedido || d.status !== 'paid') return 'Aviso de compra sem pagamento confirmado';
    if (!Number.isSafeInteger(valor) || valor < 0) return 'Aviso de compra com valor inválido'; if (!['BRL', 'USD'].includes(moeda)) return `Moeda ${String(moeda).slice(0, 5)} ainda não é aceita aqui`;
    const ja = um('SELECT * FROM vendas WHERE pag_pedido=?', pedido);
    if (ja) { if (ja.status !== 'paga') { rodar("UPDATE vendas SET status='paga' WHERE id=?", ja.id); aoPagar(ja.id, p, cliente, sck); } return ja.status === 'paga' ? 'Repetido: já estava registrada' : 'Venda confirmada de novo'; }
    if (pend) rodar("UPDATE vendas SET valor=?, moeda=?, pag_pedido=?, conexao_id=COALESCE(conexao_id,?), forma=?, status='paga' WHERE id=?", valor, moeda, pedido, conexao, forma, pend.id); else nova('paga', valor, moeda, pedido);
    aoPagar(um('SELECT id FROM vendas WHERE pag_pedido=?', pedido).id, p, cliente, sck);
    const pago = contato && um("SELECT id FROM etapas WHERE nome='Pago'"); if (pago) rodar('UPDATE contatos SET etapa_id=? WHERE id=?', pago.id, contato.id);
    return conversa ? 'Venda paga, ligada à conversa' : contato ? 'Venda paga, achada pelo telefone' : 'Venda paga, sem telefone do cliente';
  }
  function receber(corpo) {
    const lista = Array.isArray(corpo.data) ? corpo.data : [corpo.data], saida = [];
    db.exec('BEGIN'); try { for (const d of lista.slice(0, 50)) saida.push(tratar(String(corpo.event), d)); rodar('UPDATE pagamentos_conta SET ultimo=?, ultimo_em=?, recebidos=recebidos+1 WHERE id=1', saida.join(' · ').slice(0, 300), agora()); db.exec('COMMIT'); } catch (e) { db.exec('ROLLBACK'); throw e; }
    avisar('vendas'); return saida;
  }
  // ---- saldo e saque ----
  const cent = (v) => (v == null || !Number.isFinite(Number(v)) ? null : Math.round(Number(v) * 100));
  async function saldo() {
    const j = await pedir('GET', '/balance/'), reter = cent(j.refundBlocked), livre = cent(j.available); if (livre == null) throw new Error('O saldo veio em um formato que eu não conheço');
    return { disponivel: livre, liberar: (cent(j.pending) ?? 0) + (cent(j.anticipatable) ?? 0), reserva: cent(j.reserved) ?? 0, bloqueado: reter };
  }
  const SIT = { pending: 'analise', approved: 'enviado', rejected: 'recusado', blocked: 'retido' }, H23 = 23 * 36e5;
  const anotar = (id, j) => rodar('UPDATE saques SET status=?, externo_id=COALESCE(?,externo_id), recebido=COALESCE(?,recebido), motivo=? WHERE id=?', SIT[j.status] ?? 'analise', j.id != null ? String(j.id) : null, cent(j.amountReceived), j.reason ? String(j.reason).slice(0, 200) : null, id);
  async function saques() {
    for (const s of todos("SELECT * FROM saques WHERE status='analise' AND externo_id IS NOT NULL ORDER BY id DESC LIMIT 5")) { try { anotar(s.id, await pedir('GET', `/withdrawals/${encodeURIComponent(s.externo_id)}/`)); } catch { break; } }
    return todos('SELECT id,valor,status,recebido,motivo,criado FROM saques ORDER BY id DESC LIMIT 10').map((s) => ({ ...s, repetir: s.status === 'incerto' && agora() - s.criado < H23 }));
  }
  let sacando = false;
  // A chave de cada saque é gravada antes do envio. Se a resposta se perder, repetimos com a mesma chave e o dinheiro sai uma vez só.
  async function mandarSaque(id, primeira) {
    const s = um('SELECT * FROM saques WHERE id=?', id), c = certificado(); if (!c) throw new Error('O certificado de saque não está instalado');
    const token = await entrar(); let r;
    try { r = await comCertificado({ corpo: JSON.stringify({ amount: reais(s.valor) }), cabecalhos: { authorization: `Bearer ${token}`, 'content-type': 'application/json', 'x-idempotency-key': s.chave }, ...c }); } catch { throw new Error('Não chegou resposta do saque. Use “Conferir” antes de pedir outro'); }
    if (r.status >= 200 && r.status < 300) { anotar(id, r.j); return; }
    if (primeira && [400, 401, 403, 422, 429].includes(r.status)) { // recusa clara: nada saiu
      const m = r.status === 429 ? 'O limite é de 2 pedidos por hora' : r.status === 403 ? `Saque não liberado no painel de pagamentos${motivo(r.j)}` : `Saque recusado${motivo(r.j)}`; rodar("UPDATE saques SET status='recusado', motivo=? WHERE id=?", m.slice(0, 200), id); throw new Error(m);
    }
    throw new Error('O provedor não confirmou o saque. Use “Conferir” antes de pedir outro');
  }
  async function sacar(valor, usuarioId) {
    if (!certificado()) throw new Error('O saque ainda não está liberado: falta o servidor e o certificado');
    if (!Number.isSafeInteger(valor) || valor < 1000) throw new Error('O saque mínimo é de R$ 10,00'); if (sacando) throw new Error('Já tem um saque sendo pedido'); sacando = true;
    try {
      if (um("SELECT 1 FROM saques WHERE status='incerto' AND criado>?", agora() - H23)) throw new Error('O último saque ficou sem resposta. Confira ele antes de pedir outro');
      if (um("SELECT 1 FROM saques WHERE status<>'recusado' AND criado>?", agora() - 12e4)) throw new Error('Você acabou de pedir um saque. Espere 2 minutos para pedir outro'); // clique duplo
      const s = await saldo(); if (valor > s.disponivel) throw new Error('O valor é maior que o saldo disponível');
      await mandarSaque(Number(rodar("INSERT INTO saques(chave,valor,status,usuario_id,criado) VALUES(?,?,'incerto',?,?)", randomUUID(), valor, usuarioId, agora()).lastInsertRowid), true);
    } finally { sacando = false; }
  }
  async function conferirSaque(id) {
    const s = um("SELECT * FROM saques WHERE id=? AND status='incerto'", id); if (!s) return; if (agora() - s.criado >= H23) throw new Error('Passou de um dia. Confira no painel de pagamentos'); if (sacando) throw new Error('Já tem um saque sendo pedido'); sacando = true;
    try { await mandarSaque(id, false); } finally { sacando = false; }
  }
  const estado = (endereco) => { const c = conta(), k = credenciais(), l = todos("SELECT DISTINCT pag_produto p FROM produtos WHERE pag_produto<>''").map((x) => x.p).sort().join(); return { chave: !!(k.id && k.segredo), avisos: !!c.webhook_id, desatualizado: !!c.webhook_id && (c.webhook_url !== `${endereco}/webhook/pagamento` || c.webhook_produtos !== l), ultimo: c.ultimo, ultimo_em: c.ultimo_em, recebidos: c.recebidos }; };
  return { linkGeral, taxaCliente, abrir, destino, saldo, saques, sacar, conferirSaque, podeSacar: () => !!certificado(), ofertas, ligarProduto, criarProduto, mudarProduto, link, ligarAvisos, testarAviso, conferir, receber, estado };
}
