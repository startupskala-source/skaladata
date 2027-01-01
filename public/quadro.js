// Quadro de fluxos: blocos soltos na tela, ligados por linhas.
// Cada bloco guarda para onde vai em "prox" ('' = termina ali) e onde está em x,y. O primeiro da lista é por onde o fluxo começa.
const LARG = 250, COL = 330, LIN = 250, TOPO = 22;
const DOIS = new Set(['condicao', 'tem_etiqueta', 'sorteio']), SEM = new Set(['humano', 'fim']);

export function tempo(s) {
  s = Math.max(1, Math.round(Number(s) || 1));
  for (const [n, u] of [[86400, ' d'], [3600, ' h'], [60, ' min']]) if (s >= n) return (s / n).toLocaleString('pt-BR', { maximumFractionDigits: 1 }) + u;
  return s + ' s';
}
const faixa = (a, b) => { const x = tempo(a).split(' '), y = tempo(b).split(' '); return `${x[1] === y[1] ? x[0] : x.join(' ')} a ${y.join(' ')}`; };
export const saidasDe = (p) => (SEM.has(p.tipo) ? [] : p.tipo === 'condicao' ? [['entao', 'Se tiver'], ['senao', 'Se não tiver']] : p.tipo === 'tem_etiqueta' ? [['entao', 'Tem a etiqueta'], ['senao', 'Não tem']]
  : p.tipo === 'sorteio' ? [['entao', `Caminho A, ${Number(p.chance ?? 50)}%`], ['senao', `Caminho B, ${100 - Number(p.chance ?? 50)}%`]]
    : p.tipo === 'pergunta' && Number(p.limite) > 0 ? [['prox', 'Respondeu'], ['semresposta', `Sem resposta em ${tempo(p.limite * 60)}`]] : [['prox', '']]);

// Fluxo antigo, em lista: "seguir para o próximo" vira uma ligação de verdade, sem mudar o caminho.
export function explicitar(passos) {
  const ids = new Set(passos.map((p) => p.id)), ha = (x) => (ids.has(x) ? x : '');
  return passos.map((p, i) => {
    const q = { ...p }, novo = typeof p.prox === 'string', seg = novo ? '' : passos[i + 1]?.id ?? '';
    if (DOIS.has(p.tipo)) { q.prox = ''; q.entao = ha(p.entao || seg); q.senao = ha(p.senao || seg); }
    else if (SEM.has(p.tipo)) q.prox = '';
    else { q.prox = novo ? ha(p.prox) : seg; if (p.tipo === 'pergunta') q.semresposta = ha(p.semresposta || (Number(p.limite) > 0 ? seg : '')); }
    return q;
  });
}

// Organiza da esquerda para a direita: o caminho principal segue na mesma linha e cada desvio desce.
export function arrumar(passos, inicio = passos[0]?.id) {
  const por = new Map(passos.map((p) => [p.id, p])), ordem = new Map(passos.map((p, i) => [p.id, i])), visto = new Set(), linhas = [];
  const vai = (p) => { const l = saidasDe(p).map(([k]) => p[k]).filter((x) => por.has(x)), s = l.findIndex((x) => ordem.get(x) === ordem.get(p.id) + 1); return s > 0 ? [l[s], ...l.filter((_, i) => i !== s)] : l; };
  const livre = (r, a, b) => (linhas[r] ?? []).every(([x, y]) => b < x || a > y);
  const fila = [];
  const por1 = (id, col, lin) => {
    const cadeia = []; for (let x = id; x && !visto.has(x); x = vai(por.get(x)).find((y) => !visto.has(y))) { visto.add(x); cadeia.push(por.get(x)); }
    if (!cadeia.length) return;
    let r = lin; while (!livre(r, col - 1, col + cadeia.length)) r++;
    (linhas[r] ??= []).push([col, col + cadeia.length - 1]);
    cadeia.forEach((p, i) => { p.x = (col + i) * COL; p.y = r * LIN; });
    for (let i = cadeia.length - 1; i >= 0; i--) for (const x of vai(cadeia[i])) if (!visto.has(x)) fila.push([x, col + i + 1, r + 1]);
    while (fila.length) por1(...fila.shift());
  };
  if (por.has(inicio)) por1(inicio, 1, 0);
  for (const p of passos) if (!visto.has(p.id)) por1(p.id, 1, linhas.length + 1);
  return passos;
}

export const alcancados = (passos, inicio) => {
  const por = new Map(passos.map((p) => [p.id, p])), v = new Set(), f = [inicio];
  while (f.length) { const p = por.get(f.pop()); if (!p || v.has(p.id)) continue; v.add(p.id); f.push(...saidasDe(p).map(([k]) => p[k]), ...(p.desvios ?? []).map((d) => d[1])); }
  return v;
};

const CURTO = { mensagem: 'Texto', item: 'Da Biblioteca', midia: 'Mídia', figurinha: 'Figurinha', chave: 'Chave Pix', pergunta: 'Pergunta', espera: 'Espera', condicao: 'Decidir pela resposta', tem_etiqueta: 'Decidir pela etiqueta', sorteio: 'Teste A/B', etiqueta: 'Etiqueta', etapa: 'Etapa do funil', venda: 'Venda iniciada', cobrar: 'Cobrar no Pix', humano: 'Atendente', fim: 'Fim' };
const ICONE = { mensagem: 'texto', item: 'acervo', midia: 'criativo', figurinha: 'estrela', chave: 'copia', pergunta: 'conversa', espera: 'relogio', condicao: 'fluxo', tem_etiqueta: 'filtro', sorteio: 'porcento', etiqueta: 'salvo', etapa: 'crm', venda: 'venda', cobrar: 'carteira', humano: 'contato', fim: 'sair' };
const corViva = (v) => getComputedStyle(document.documentElement).getPropertyValue(v.slice(4, -1)).trim(); // o mapa é um canvas e não entende var()
const COR = { mensagem: 'var(--b-fala)', item: 'var(--b-fala)', midia: 'var(--b-fala)', figurinha: 'var(--b-fala)', chave: 'var(--b-venda)', cobrar: 'var(--b-venda)', venda: 'var(--b-venda)', pergunta: 'var(--b-cliente)', espera: 'var(--b-regra)', condicao: 'var(--b-regra)', tem_etiqueta: 'var(--b-regra)', sorteio: 'var(--b-regra)', etiqueta: 'var(--b-regra)', etapa: 'var(--b-regra)', humano: 'var(--b-cliente)', fim: 'var(--b-regra)' }; // fala do robô, dinheiro, vez do cliente ou de uma pessoa, e regra
const GRUPOS = [['Enviar', ['mensagem', 'midia', 'figurinha', 'item']], ['Conversar', ['pergunta', 'espera', 'humano', 'fim']], ['Vender', ['cobrar', 'chave', 'venda']], ['Escolher o caminho', ['condicao', 'tem_etiqueta', 'sorteio']], ['Organizar o contato', ['etiqueta', 'etapa']]];
const INI = '@inicio';

export function criarQuadro({ $, e, ic, op, achar, acharRef, avisar, ler, trocar, campos, ajustes, comeca, salvar, novoId }) {
  let v = { x: 0, y: 0, z: 1 }, sel = null, fio = null, dono = null, salvo = '', antes = '', pilha = [], ultima = ['', 0], area = null, painel = '', puxando = null;
  const F = () => ler(), passo = (id) => F().passos.find((p) => p.id === id);
  const foto = () => JSON.stringify(F()), sujo = () => !!F() && dono === F().id && foto() !== salvo;

  function abrir() { // prepara o fluxo recém-aberto; nada disso conta como alteração
    const f = F(); if (dono === f.id && f.inicio !== undefined) return;
    f.passos = explicitar(f.passos); f.inicio = f.passos[0]?.id ?? ''; f.ini = f.passos[0]?.ini ?? null;
    if (f.passos.some((p) => !Number.isFinite(p.x) || !Number.isFinite(p.y))) { arrumar(f.passos, f.inicio); f.ini = null; }
    f.ini ??= f.passos[0] ? [f.passos[0].x - COL, f.passos[0].y] : [0, 0];
    dono = f.id; sel = fio = null; painel = ''; pilha = []; antes = salvo = foto(); v = null;
  }

  // ---- texto dos cartões ----
  const falta = (p) => (['mensagem', 'pergunta'].includes(p.tipo) && !String(p.texto ?? '').trim() ? 'Escreva o texto' : p.tipo === 'midia' && !p.arquivo_id ? 'Escolha o arquivo' : p.tipo === 'figurinha' && !p.arquivo_id ? 'Escolha a imagem' : p.tipo === 'item' && !p.ref ? 'Escolha o item da Biblioteca'
    : p.tipo === 'chave' && !(String(p.chave ?? '').trim() && String(p.texto ?? '').trim()) ? 'Preencha a mensagem e a chave' : ['venda', 'cobrar'].includes(p.tipo) && !Number(p.produto_id) ? 'Escolha o produto' : ['etiqueta', 'tem_etiqueta'].includes(p.tipo) && !Number(p.etiqueta_id) ? 'Escolha a etiqueta' : p.tipo === 'etapa' && !Number(p.etapa_id) ? 'Escolha a etapa' : '');
  const rico = (t) => e(String(t ?? '').slice(0, 260)).replace(/\{(\w+)\}/g, '<i class="qd-var">{$1}</i>').replace(/\*([^*\n]+)\*/g, '<b>$1</b>').replace(/\n/g, '<br>');
  const arq = (id, nome) => (/\.(jpe?g|png|webp)$/i.test(nome ?? '') ? `<img src="/api/arquivos/${e(id)}" alt="" loading="lazy" draggable="false">` : `<span class="qd-arq">${ic(/\.(ogg|mp3|m4a|webm|opus)$/i.test(nome ?? '') ? 'voz' : /\.mp4$/i.test(nome ?? '') ? 'video' : 'entrega')}${e(nome || 'Arquivo')}</span>`);
  const resumo = (p) => {
    const f = falta(p); if (f) return `<span class="ruim">${f}</span>`;
    const nome = (t, id) => e(achar(t, id)?.nome ?? 'Foi excluído');
    return ({ mensagem: () => rico(p.texto), pergunta: () => rico(p.texto), midia: () => arq(p.arquivo_id, p.arquivo_nome) + (p.texto ? `<div>${rico(p.texto)}</div>` : ''), figurinha: () => `<img class="qd-fig" src="/api/arquivos/${e(p.arquivo_id)}" alt="" loading="lazy" draggable="false">`, chave: () => `${rico(p.texto)}<br><b>${e(p.chave)}</b>`,
      item: () => { const x = acharRef(p.ref); return x ? `<span class="qd-arq">${ic({ audio: 'voz', midia: 'criativo', documento: 'entrega' }[x.aba] ?? 'texto')}${e(x.nome)}</span>` : 'Item excluído da Biblioteca'; },
      espera: () => `Aguardar ${Number(p.ate) > Number(p.segundos) ? faixa(p.segundos, p.ate) : tempo(p.segundos)}`, condicao: () => (String(p.palavras ?? '').trim() ? `Palavras: ${e(String(p.palavras).slice(0, 110))}` : 'Sem palavras: segue sempre por “Se não tiver”'), tem_etiqueta: () => nome('etiquetas', p.etiqueta_id), sorteio: () => 'Divide as pessoas entre dois caminhos',
      etiqueta: () => nome('etiquetas', p.etiqueta_id), etapa: () => nome('etapas', p.etapa_id), venda: () => nome('produtos', p.produto_id), cobrar: () => nome('produtos', p.produto_id) + (p.desvios?.length ? `<br>${p.desvios.length} respostas prontas para dúvidas` : ''), humano: () => 'O robô para e a equipe continua', fim: () => 'O fluxo termina aqui' })[p.tipo]();
  };
  const rotulo = (p) => `${CURTO[p.tipo]}: ${({ mensagem: p.texto, pergunta: p.texto, midia: p.arquivo_nome, condicao: p.palavras, chave: p.chave, espera: tempo(p.segundos), item: acharRef(p.ref)?.nome })[p.tipo] ?? ''}`.replace(/\s+/g, ' ').replace(/: $/, '').slice(0, 48);
  const destinos = (menos) => F().passos.filter((p) => p.id !== menos).map((p) => [p.id, rotulo(p)]);
  const corpo = (p) => { const s = saidasDe(p), duas = s.length > 1;
    return `<span class="qd-ent"></span><header><span class="qd-ic">${ic(ICONE[p.tipo])}</span><b>${CURTO[p.tipo]}</b>${p.tipo === 'espera' && Number(p.ate) > Number(p.segundos) ? '<em>Variável</em>' : ''}${Number(p.antes) > 0 && p.tipo !== 'espera' ? `<em title="Mostra digitando ou gravando antes de enviar">${tempo(p.antes)}</em>` : ''}${s.length === 1 ? '<span class="qd-sai" data-k="prox"></span>' : ''}</header><div class="qd-txt">${resumo(p)}</div>${duas ? s.map(([k, r]) => `<div class="qd-op">${e(r)}<span class="qd-sai" data-k="${k}"></span></div>`).join('') : ''}`; };
  const cartao = (p) => `<div class="qd-no" data-id="${e(p.id)}" tabindex="0" role="button" aria-label="${e(rotulo(p))}" style="--c:${COR[p.tipo]};left:${p.x}px;top:${p.y}px">${corpo(p)}</div>`;
  const corpoIni = () => `<header><span class="qd-ic">${ic('pulso')}</span><b>Início</b><span class="qd-sai" data-k="inicio"></span></header><div class="qd-txt">${comeca(F())}</div>`;

  // ---- tela ----
  const html = () => {
    abrir(); const f = F();
    return `<div class="qd"><div class="qd-topo"><a class="b q" href="#/fluxos" aria-label="Voltar para Automações" title="Voltar">${ic('volta')}</a><input class="qd-nome" data-x="nome" aria-label="Nome do fluxo" value="${e(f.nome)}"><span class="fraca pq" id="qd-conta"></span>
      <label class="qd-liga"><input type="checkbox" data-x="ativo" ${f.ativo ? 'checked' : ''}><span>Ligado</span></label><button class="b q" data-a="qdesfazer" title="Desfazer (Ctrl+Z)" aria-label="Desfazer"><svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5 4 9l4 4M4 9h10a5.500 5.500 0 0 1 0 11H8"/></svg><span class="qd-lg">Desfazer</span></button><button class="b qd-lg" data-a="qarrumar">Organizar</button><button class="b qd-lg" data-a="exportarfluxo">Exportar</button><button class="b p" data-a="salvarfluxo">Salvar</button></div>
      <div class="qd-meio"><div class="qd-area" id="quadro"><div class="qd-mundo"><svg class="qd-fios" width="1" height="1" aria-hidden="true"></svg><div class="qd-nos"></div><div class="qd-fio-bt" hidden><button data-a="qinserir" title="Colocar um bloco aqui" aria-label="Colocar um bloco nesta ligação">+</button><button data-a="qcortar" title="Desfazer esta ligação" aria-label="Desfazer esta ligação">×</button></div></div>
        <button class="b p qd-mais" data-a="qnovo">Adicionar bloco</button>
        <div class="qd-zoom"><button data-a="qmais" aria-label="Aproximar" title="Aproximar">+</button><button data-a="qmenos" aria-label="Afastar" title="Afastar">−</button><button data-a="qcaber" aria-label="Ver o fluxo inteiro" title="Ver o fluxo inteiro"><svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5"/></svg></button></div>
        <canvas class="qd-mapa" width="440" height="260" aria-hidden="true"></canvas></div><aside class="qd-lado" hidden></aside></div></div>`;
  };
  const no = (id) => area?.querySelector(`.qd-no[data-id="${CSS.escape(id)}"]`);
  function pintar() {
    const f = F(), ok = alcancados(f.passos, f.inicio); alturas.clear();
    $('.qd-nos', area).innerHTML = `<div class="qd-no qd-ini" data-id="${INI}" tabindex="0" role="button" aria-label="Início: quando o fluxo começa" style="--c:var(--b-cliente);left:${f.ini[0]}px;top:${f.ini[1]}px">${corpoIni()}</div>` + f.passos.map(cartao).join('');
    for (const p of f.passos) no(p.id).classList.toggle('fora', !ok.has(p.id));
    marcar(); ligar(); situacao();
  }
  function repintar(id) { const n = no(id); if (!n) return; alturas.clear(); n.innerHTML = id === INI ? corpoIni() : corpo(passo(id)); if (id !== INI) n.setAttribute('aria-label', rotulo(passo(id))); }
  const marcar = () => area.querySelectorAll('.qd-no').forEach((n) => n.classList.toggle('sel', n.dataset.id === sel));
  function situacao() {
    const n = F().passos.length, ok = alcancados(F().passos, F().inicio), fora = n - ok.size;
    $('#qd-conta').textContent = `${n} ${n === 1 ? 'bloco' : 'blocos'}${fora ? `, ${fora} fora do caminho` : ''}`; $('[data-a=salvarfluxo]').classList.toggle('qd-falta', sujo());
    for (const p of F().passos) no(p.id)?.classList.toggle('fora', !ok.has(p.id)); $('[data-a=qdesfazer]').disabled = !pilha.length;
  }

  // ---- linhas ----
  const ligacoes = () => [[INI, 'inicio', F().inicio], ...F().passos.flatMap((p) => saidasDe(p).map(([k]) => [p.id, k, p[k]]))].filter(([, , b]) => b && passo(b));
  const posDe = (id) => (id === INI ? { x: F().ini[0], y: F().ini[1] } : passo(id));
  const alturas = new Map(); // onde fica cada saída dentro do bloco: só mede de novo quando o bloco muda
  const ponta = (id, k) => { const c = id + ' ' + k, p = posDe(id); if (!alturas.has(c)) { const n = no(id), s = n && $(`.qd-sai[data-k=${k}]`, n)?.parentElement; if (!s) return null; alturas.set(c, s.offsetTop + s.offsetHeight / 2); } return [p.x + LARG, p.y + alturas.get(c)]; };
  const curva = ([a, b], [c, d]) => { const t = c > a + 40 ? Math.max(50, (c - a) / 2) : Math.min(260, 90 + Math.abs(c - a) / 5); return `M${a} ${b}C${a + t} ${b} ${c - t} ${d} ${c} ${d}`; };
  const meio = (a, k, b) => { const p = ponta(a, k), q = posDe(b); return p && [(p[0] + q.x) / 2, (p[1] + q.y + TOPO) / 2]; };
  let quadroPedido = 0; const ligarJa = () => { if (!quadroPedido) quadroPedido = requestAnimationFrame(() => { quadroPedido = 0; if (area?.isConnected && F()) ligar(); }); };
  function ligar() {
    let s = ''; for (const [a, k, b] of ligacoes()) { const p = ponta(a, k), q = posDe(b); if (!p) continue; const d = curva(p, [q.x, q.y + TOPO]), on = fio && fio[0] === a && fio[1] === k; s += `<path class="qd-toque" data-de="${e(a)}" data-k="${k}" d="${d}"/><path class="qd-fio ${k === 'senao' || k === 'semresposta' ? 'nao' : ''} ${on ? 'on' : ''}" d="${d}"/>`; }
    if (sel && sel !== INI) for (const [, b] of passo(sel)?.desvios ?? []) if (passo(b)) { const p = passo(sel); s += `<path class="qd-fio desvio" d="${curva([p.x + LARG, p.y + 70], [passo(b).x, passo(b).y + TOPO])}"/>`; }
    if (puxando) s += `<path class="qd-fio on" d="${curva(puxando.de, puxando.ate)}"/>`;
    $('.qd-fios', area).innerHTML = s;
    const bt = $('.qd-fio-bt', area), alvo = fio && ligacoes().find(([a, k]) => a === fio[0] && k === fio[1]), m = alvo && meio(...alvo); if (!alvo) fio = null;
    bt.hidden = !m; if (m) bt.style.cssText = `left:${m[0]}px;top:${m[1]}px`;
    area.querySelectorAll('.qd-sai').forEach((x) => { const id = x.closest('.qd-no').dataset.id, k = x.dataset.k; x.classList.toggle('qd-vazia', !(id === INI ? F().inicio : passo(id)?.[k])); });
    mapa();
  }

  // ---- visão ----
  const caixa = () => { const l = [{ x: F().ini[0], y: F().ini[1] }, ...F().passos], x = l.map((p) => p.x), y = l.map((p) => p.y); return [Math.min(...x), Math.min(...y), Math.max(...x) + LARG, Math.max(...y) + 190]; };
  function mover() { $('.qd-mundo', area).style.transform = `translate(${v.x}px,${v.y}px) scale(${v.z})`; area.style.backgroundPosition = `${v.x}px ${v.y}px`; const g = 24 * v.z * (v.z < .45 ? 3 : 1); area.style.backgroundSize = `${g}px ${g}px`; mapa(); }
  const zoom = (z, cx = area.clientWidth / 2, cy = area.clientHeight / 2) => { z = Math.min(1.8, Math.max(.025, z)); v.x = cx - (cx - v.x) * z / v.z; v.y = cy - (cy - v.y) * z / v.z; v.z = z; mover(); };
  const tam = () => Number(document.documentElement.style.getPropertyValue('--z')) || 1; // tamanho da tela: o quadro começa na mesma proporção
  function caber(min = .025) { min *= tam(); const [a, b, c, d] = caixa(), W = area.clientWidth, H = area.clientHeight; let z = Math.min(tam(), (W - 80) / (c - a), (H - 120) / (d - b)); const curto = z < min || !F().passos.length; z = Math.max(z, min); v = { z, x: curto ? 50 - F().ini[0] * z : (W - (c - a) * z) / 2 - a * z, y: curto ? Math.max(70, H * .22) - F().ini[1] * z : (H - (d - b) * z) / 2 - b * z }; mover(); }
  function centrar(id) { const p = posDe(id); v.z = Math.max(v.z, .75 * tam()); v.x = area.clientWidth / 2 - (p.x + LARG / 2) * v.z; v.y = area.clientHeight / 2 - (p.y + 70) * v.z; mover(); }
  const noMundo = (cx, cy) => { const r = area.getBoundingClientRect(); return [(cx - r.left - v.x) / v.z, (cy - r.top - v.y) / v.z]; };
  let pedido = 0, conta = null;
  function mapa() { if (!pedido) pedido = requestAnimationFrame(() => { pedido = 0; pintarMapa(); }); }
  function pintarMapa() {
    const c = area?.isConnected && $('.qd-mapa', area); if (!c || !c.offsetWidth || !F()) return; const g = c.getContext('2d'), [a, b, x, y] = caixa(), m = 24, z = Math.min(.22, (c.width - m * 2) / (x - a), (c.height - m * 2) / (y - b)), ox = (c.width - (x - a) * z) / 2 - a * z, oy = (c.height - (y - b) * z) / 2 - b * z; conta = { z, ox, oy }; const tinta = getComputedStyle(c).getPropertyValue('--cor').trim() || '#fff';
    g.clearRect(0, 0, c.width, c.height); for (const p of [{ x: F().ini[0], y: F().ini[1] }, ...F().passos]) { g.fillStyle = corViva(COR[p.tipo] ?? 'var(--b-cliente)'); g.globalAlpha = p.id === sel ? 1 : .8; g.fillRect(p.x * z + ox, p.y * z + oy, Math.max(4, LARG * z), Math.max(4, 110 * z)); }
    g.globalAlpha = 1; g.strokeStyle = tinta; g.lineWidth = 3; g.strokeRect(-v.x / v.z * z + ox, -v.y / v.z * z + oy, area.clientWidth / v.z * z, area.clientHeight / v.z * z);
  }

  // ---- painel do lado ----
  const lado = () => $('.qd-lado');
  function mostrar() {
    const l = lado(); l.hidden = !painel; if (!painel) { l.innerHTML = ''; return; }
    const cab = (t) => `<div class="qd-cab"><h2>${t}</h2><button class="b q m" data-a="qfechar" aria-label="Fechar">×</button></div>`;
    if (painel === 'novo') l.innerHTML = cab('Adicionar bloco') + paleta();
    else if (sel === INI) l.innerHTML = cab('Quando começa') + ajustes() + `<label class="c"><span>Primeiro bloco</span><select data-q="inicio">${op(destinos(), F().inicio, 'Nenhum')}</select></label>`;
    else { const p = passo(sel); l.innerHTML = cab(CURTO[p.tipo]) + `<div data-p="${e(p.id)}">${p.tipo === 'espera' ? camposEspera(p) : campos(p)}${saidasDe(p).map(([k, r]) => `<label class="c qd-dest"><span>${r ? `${e(r)}, ir para` : 'Depois, ir para'}</span><select data-f="${k}">${op(destinos(p.id), p[k], 'Terminar aqui')}</select></label>`).join('')}</div><div class="qd-pe"><button class="b m" data-a="qcopiar">Duplicar</button><button class="b m r" data-a="qtirar">Excluir</button></div>`; }
    l.scrollTop = 0;
  }
  const paleta = () => GRUPOS.map(([g, l]) => `<h3>${g}</h3><div class="qd-pal">${l.map((k) => `<button data-a="qpor" data-k="${k}" style="--c:${COR[k]}"><span class="qd-ic">${ic(ICONE[k])}</span>${CURTO[k]}</button>`).join('')}</div>`).join('');
  const UN = [[1, 'segundos'], [60, 'minutos'], [3600, 'horas'], [86400, 'dias']], unDe = (p) => p.un ?? [86400, 3600, 60, 1].find((n) => (Number(p.segundos) || 1) % n === 0 && (Number(p.ate) || 0) % n === 0);
  const camposEspera = (p) => { const u = unDe(p); return `<div class="qd-tres"><label class="c"><span>Aguardar</span><input type="number" min="1" step="any" data-q="segundos" value="${(Number(p.segundos) || 1) / u}"></label><label class="c"><span>Até (opcional)</span><input type="number" min="0" step="any" data-q="ate" value="${Number(p.ate) ? p.ate / u : ''}"></label><label class="c"><span>Unidade</span><select data-q="un">${op(UN, u)}</select></label></div><p class="fraca pq">Com o “até”, cada pessoa espera um tempo diferente, sorteado entre os dois. Assim fica mais natural.</p>`; };
  function escolher(id, abre = true) { sel = id; fio = null; painel = id && abre ? 'bloco' : ''; marcar(); ligar(); mostrar(); }

  // ---- mudanças ----
  function mudou(chave = '') { // guarda para desfazer; letras seguidas no mesmo campo contam como uma mudança só
    const j = foto(); if (j === antes) return; const t = Date.now();
    if (!chave || chave !== ultima[0] || t - ultima[1] > 1200) { pilha.push(antes); if (pilha.length > 60) pilha.shift(); }
    ultima = [chave, t]; antes = j; situacao();
  }
  function desfazer() { const j = pilha.pop(); if (!j) return; antes = j; ultima = ['', 0]; trocar(JSON.parse(j)); if (sel && sel !== INI && !passo(sel)) { sel = null; painel = ''; } fio = null; $('.qd-nome').value = F().nome; $('.qd-liga input').checked = !!F().ativo; pintar(); mostrar(); }
  const unir = (a, k, b) => { if (a === b) return; if (a === INI) F().inicio = b; else passo(a)[k] = b; };
  function criar(tipo, x, y) { const p = { id: novoId(), tipo, prox: '', x: Math.round(x), y: Math.round(y), ...(tipo === 'espera' ? { segundos: 3, ate: 5, un: 1 } : tipo === 'chave' ? { texto: 'Aqui está a chave Pix 👇', chave: '' } : tipo === 'item' ? { ref: '', antes: 3 } : {}) }; F().passos.push(p); return p; }
  let ondePor = null; // onde o próximo bloco entra: solto, puxado de uma saída ou no meio de uma ligação
  function por(tipo) {
    const o = ondePor ?? {}; ondePor = null; fecharMenu(); let p;
    if (o.meio) { const [a, k, b] = o.meio, m = meio(a, k, b); p = criar(tipo, m[0] - LARG / 2, m[1] + 90); unir(a, k, p.id); if (!SEM.has(tipo)) p[DOIS.has(tipo) ? 'entao' : 'prox'] = b; }
    else if (o.de) { p = criar(tipo, o.x, o.y - TOPO); unir(o.de[0], o.de[1], p.id); }
    else {
      const base = sel ?? (!F().inicio ? INI : null), k = base === INI ? 'inicio' : base && saidasDe(passo(base)).find(([x]) => !passo(base)[x])?.[0], livre = base && k && !(base === INI && F().inicio);
      if (livre) { const q = posDe(base); let y = q.y; while (F().passos.some((x) => Math.abs(x.x - q.x - COL) < LARG && Math.abs(x.y - y) < 150)) y += LIN; p = criar(tipo, q.x + COL, y); unir(base, k, p.id); }
      else { let [x, y] = noMundo(...(() => { const r = area.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; })()); while (F().passos.some((q) => Math.abs(q.x - x + LARG / 2) < 60 && Math.abs(q.y - y) < 60)) { x += 40; y += 40; } p = criar(tipo, x - LARG / 2, y); }
    }
    mudou(); pintar(); escolher(p.id); aVista(p.id); $('textarea,input:not([type=file]):not([type=hidden]),select', lado())?.focus({ preventScroll: true });
  }
  function aVista(id) { const p = posDe(id), x = p.x * v.z + v.x, y = p.y * v.z + v.y; if (x < 10 || y < 10 || x + LARG * v.z > area.clientWidth - 10 || y + 120 * v.z > area.clientHeight - 10) centrar(id); }
  function tirar(id) {
    const p = passo(id); if (!p) return; const s = saidasDe(p), segue = s.length === 1 ? p.prox : ''; // tirar um bloco do meio emenda a linha
    F().passos = F().passos.filter((x) => x.id !== id); if (F().inicio === id) F().inicio = segue;
    for (const x of F().passos) { for (const k of ['prox', 'entao', 'senao', 'semresposta']) if (x[k] === id) x[k] = segue === x.id ? '' : segue; if (x.desvios) x.desvios = x.desvios.filter((d) => d[1] !== id); }
    mudou(); sel = null; painel = ''; pintar(); mostrar();
  }
  function fecharMenu() { $('.qd-solto')?.remove(); if (puxando) { puxando = null; ligar(); } }
  function menuEm(cx, cy) { $('.qd-solto')?.remove(); const m = document.createElement('div'), r = area.getBoundingClientRect(); m.className = 'qd-solto'; m.innerHTML = paleta(); area.append(m); m.style.left = Math.max(8, Math.min(cx - r.left, r.width - m.offsetWidth - 8)) + 'px'; m.style.top = Math.max(8, Math.min(cy - r.top, r.height - m.offsetHeight - 8)) + 'px'; $('button', m).focus({ preventScroll: true }); }

  // Escrita no painel: o app já gravou o valor em F; aqui só atualiza o cartão e as linhas.
  function escreveu(i) {
    if (!area?.isConnected || dono !== F()?.id) return; const q = i.dataset.q, p = sel && sel !== INI ? passo(sel) : null;
    if (q === 'inicio') F().inicio = i.value; else if (q && p) { const de = (k) => Number(String($(`[data-q=${k}]`, lado()).value).replace(',', '.')) || 0, u = Number($('[data-q=un]', lado()).value); p.un = u; p.segundos = Math.max(1, Math.round(de('segundos') * u)); p.ate = Math.round(de('ate') * u) || ''; }
    if (i.dataset.x) repintar(INI); else if (p) repintar(p.id); ligar(); mudou((i.dataset.f || i.dataset.x || q || 'arquivo') + (sel ?? ''));
    if (i.dataset.f === 'limite') { const d = lado().querySelectorAll('.qd-dest').length; if (d !== saidasDe(p).length) i.addEventListener('change', () => sel === p.id && mostrar(), { once: true }); }
  }
  function conferir() { // antes de salvar: mostra o bloco que falta preencher
    const ruim = F().passos.find(falta); if (ruim) { escolher(ruim.id); centrar(ruim.id); throw new Error(`Falta preencher um bloco. ${falta(ruim)}.`); }
    const e2 = F().passos.find((p) => p.tipo === 'espera' && Number(p.ate) && Number(p.ate) < Number(p.segundos)); if (e2) { escolher(e2.id); centrar(e2.id); throw new Error('Na espera, o “até” precisa ser maior que o começo.'); }
    if (F().passos.length && !passo(F().inicio)) { escolher(INI); centrar(INI); throw new Error('Ligue o Início ao primeiro bloco.'); }
    const { inicio, ini, ...f } = structuredClone(F()), l = f.passos.map(({ ini: _, ...p }) => p), i = l.findIndex((p) => p.id === inicio); if (i > 0) l.unshift(...l.splice(i, 1)); if (l[0]) l[0].ini = ini;
    return { ...f, passos: l };
  }
  const salvou = () => { salvo = foto(); situacao(); };

  // ---- mouse, dedo e teclado ----
  function montar() {
    area = $('#quadro'); if (!area) return; pintar(); mostrar(); if (v) mover(); else { v = { x: 0, y: 0, z: 1 }; caber(.62); }
    const dedos = new Map(); let g = null;
    const alvoDe = (ev) => document.elementFromPoint(ev.clientX, ev.clientY)?.closest?.('.qd-no');
    area.addEventListener('pointerdown', (ev) => {
      if (ev.target.closest('button,.qd-solto') || ev.button > 1) return;
      fecharMenu(); dedos.set(ev.pointerId, [ev.clientX, ev.clientY]); area.setPointerCapture(ev.pointerId); area.focus?.();
      if (dedos.size === 2) { const [a, b] = [...dedos.values()]; if (g?.t === 'bloco') pintar(); puxando = null; g = { t: 'pinca', d: Math.hypot(a[0] - b[0], a[1] - b[1]), z: v.z }; return; }
      if (ev.target.closest('.qd-mapa')) { g = { t: 'mapa' }; irMapa(ev); return; }
      const n = ev.target.closest('.qd-no'), s = ev.target.closest('.qd-sai'), t = ev.target.closest('.qd-toque'), base = { cx: ev.clientX, cy: ev.clientY, andou: false };
      if (s) { const id = n.dataset.id, de = ponta(id, s.dataset.k); g = { ...base, t: 'fio', id, k: s.dataset.k }; puxando = { de, ate: noMundo(ev.clientX, ev.clientY) }; ligar(); } else if (n && ev.button === 0) { const p = posDe(n.dataset.id); g = { ...base, t: 'bloco', id: n.dataset.id, x: p.x, y: p.y }; } else g = { ...base, t: t ? 'linha' : 'tela', fio: t && [t.dataset.de, t.dataset.k], x: v.x, y: v.y };
    });
    area.addEventListener('pointermove', (ev) => {
      if (!g || !dedos.has(ev.pointerId)) return; dedos.set(ev.pointerId, [ev.clientX, ev.clientY]);
      if (g.t === 'pinca') { if (dedos.size < 2) return; const [a, b] = [...dedos.values()], r = area.getBoundingClientRect(); zoom(g.z * Math.hypot(a[0] - b[0], a[1] - b[1]) / g.d, (a[0] + b[0]) / 2 - r.left, (a[1] + b[1]) / 2 - r.top); return; }
      if (g.t === 'mapa') { irMapa(ev); return; }
      const dx = ev.clientX - g.cx, dy = ev.clientY - g.cy; if (!g.andou && Math.hypot(dx, dy) < 5) return; g.andou = true;
      if (g.t === 'bloco') { const x = Math.round(g.x + dx / v.z), y = Math.round(g.y + dy / v.z), n = no(g.id); if (g.id === INI) F().ini = [x, y]; else Object.assign(passo(g.id), { x, y }); n.style.left = x + 'px'; n.style.top = y + 'px'; n.classList.add('indo'); ligarJa(); }
      else if (g.t === 'fio') { puxando.ate = noMundo(ev.clientX, ev.clientY); const a = alvoDe(ev); area.querySelectorAll('.alvo').forEach((x) => x !== a && x.classList.remove('alvo')); if (a && a.dataset.id !== g.id && a.dataset.id !== INI) a.classList.add('alvo'); ligarJa(); } else { v.x = g.x + dx; v.y = g.y + dy; mover(); }
    });
    const soltar = (ev) => {
      if (!dedos.delete(ev.pointerId) || !g) return; const x = g; if (x.t === 'pinca') { if (!dedos.size) g = null; return; } g = null; area.querySelectorAll('.alvo,.indo').forEach((n) => n.classList.remove('alvo', 'indo'));
      if (ev.type === 'pointercancel') { puxando = null; ligar(); return; }
      if (x.t === 'fio') { const a = alvoDe(ev)?.dataset.id; if (x.andou && a && a !== x.id && a !== INI) { puxando = null; unir(x.id, x.k, a); mudou(); ligar(); if (painel === 'bloco') mostrar(); } else if (x.andou && !a) { ondePor = { de: [x.id, x.k], x: puxando.ate[0], y: puxando.ate[1] }; const fica = puxando; menuEm(ev.clientX, ev.clientY); puxando = fica; } else { puxando = null; ligar(); if (!x.andou) escolher(x.id); } }
      else if (x.t === 'bloco') { if (x.andou) mudou(); else escolher(x.id); } else if (x.t === 'linha' && !x.andou) { sel = null; painel = ''; fio = x.fio; marcar(); ligar(); mostrar(); } else if (x.t === 'tela' && !x.andou) escolher(null);
    };
    area.addEventListener('pointerup', soltar); area.addEventListener('pointercancel', soltar);
    area.addEventListener('wheel', (ev) => { if (ev.target.closest('.qd-solto')) return; ev.preventDefault(); const r = area.getBoundingClientRect(); if (ev.shiftKey || Math.abs(ev.deltaX) > Math.abs(ev.deltaY)) { v.x -= ev.deltaX || ev.deltaY; mover(); } else zoom(v.z * Math.exp(-Math.max(-120, Math.min(120, ev.deltaY)) * (ev.ctrlKey ? .01 : .0018)), ev.clientX - r.left, ev.clientY - r.top); }, { passive: false });
    const irMapa = (ev) => { const r = $('.qd-mapa', area).getBoundingClientRect(), x = (ev.clientX - r.left) * 440 / r.width, y = (ev.clientY - r.top) * 260 / r.height; v.x = area.clientWidth / 2 - (x - conta.ox) / conta.z * v.z; v.y = area.clientHeight / 2 - (y - conta.oy) / conta.z * v.z; mover(); };
    new ResizeObserver(() => mapa()).observe(area);
  }
  document.addEventListener('keydown', (ev) => {
    if (!area?.isConnected || $('#janela').open) return; const c = ev.ctrlKey || ev.metaKey, k = ev.key.toLowerCase(), escreve = ev.target.matches?.('input,textarea,select');
    if (c && k === 's') { ev.preventDefault(); salvar().catch((x) => avisar(x.message, true)); } else if (ev.key === 'Escape') { if ($('.qd-solto')) fecharMenu(); else escolher(null); } else if (escreve) return;
    else if (c && k === 'z') { ev.preventDefault(); desfazer(); } else if ((ev.key === 'Delete' || ev.key === 'Backspace') && (fio || (sel && sel !== INI))) { ev.preventDefault(); if (fio) A.qcortar(); else tirar(sel); }
    else if ((ev.key === 'Enter' || ev.key === ' ') && ev.target.classList?.contains('qd-no')) { ev.preventDefault(); escolher(ev.target.dataset.id); }
    else if (ev.key.startsWith('Arrow') && ev.target.classList?.contains('qd-no')) { ev.preventDefault(); const p = posDe(ev.target.dataset.id), d = { arrowleft: [-20, 0], arrowright: [20, 0], arrowup: [0, -20], arrowdown: [0, 20] }[k], id = ev.target.dataset.id; if (id === INI) F().ini = [p.x + d[0], p.y + d[1]]; else { p.x += d[0]; p.y += d[1]; } const q = posDe(id); ev.target.style.left = q.x + 'px'; ev.target.style.top = q.y + 'px'; ligar(); mudou('seta' + id); }
  });
  addEventListener('beforeunload', (ev) => { if (area?.isConnected && sujo()) ev.preventDefault(); });
  let onde = location.hash; addEventListener('hashchange', (ev) => { // sai do quadro com mudança sem salvar: pergunta antes
    if (area?.isConnected && sujo() && !confirm('Sair sem salvar as mudanças deste fluxo?')) { ev.stopImmediatePropagation(); history.replaceState(null, '', onde); return; }
    onde = location.hash; if (dono !== null) { dono = null; area = null; }
  });

  const A = {
    qnovo: () => { ondePor = null; painel = painel === 'novo' ? '' : 'novo'; mostrar(); }, qpor: (b) => por(b.dataset.k), qfechar: () => escolher(null), qtirar: () => tirar(sel), qdesfazer: desfazer,
    qcopiar: () => { const p = structuredClone(passo(sel)); Object.assign(p, { id: novoId(), prox: '', x: p.x + 40, y: p.y + 190 }); for (const k of ['entao', 'senao', 'semresposta', 'ini']) if (k in p) p[k] = ''; delete p.ini; F().passos.push(p); mudou(); pintar(); escolher(p.id); aVista(p.id); },
    qcortar: () => { if (!fio) return; const [a, k] = fio; unir(a, k, ''); fio = null; mudou(); ligar(); }, qinserir: (b) => { const l = ligacoes().find(([a, k]) => a === fio?.[0] && k === fio[1]); if (!l) return; const r = b.getBoundingClientRect(); menuEm(r.left, r.bottom + 8); ondePor = { meio: l }; },
    qarrumar: () => { arrumar(F().passos, F().inicio); const p = passo(F().inicio); F().ini = p ? [p.x - COL, p.y] : [0, 0]; mudou(); pintar(); caber(.62); }, qmais: () => zoom(v.z * 1.25), qmenos: () => zoom(v.z / 1.25), qcaber: () => caber(),
  };
  return { html, montar, escreveu, conferir, salvou, acoes: A, repintarInicio: () => { repintar(INI); ligar(); mostrar(); mudou('gatilho'); } };
}
