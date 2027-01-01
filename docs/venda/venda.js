// página de venda do ScalaBot
const $ = (s) => document.querySelector(s), todos = (s) => [...document.querySelectorAll(s)], V = window.VENDA ?? {}, raiz = document.documentElement;
const moeda = (p, v, c = 0) => (p === 'ao' ? 'Kz ' : 'R$ ') + v.toLocaleString('pt-BR', { minimumFractionDigits: c, maximumFractionDigits: c }).replace(/ /g, '\u00a0');
function pais(p) {
  const mudou = raiz.dataset.pais !== p; raiz.dataset.pais = p; todos('[data-p]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.p === p));
  if (mudou || !$('#r-preco').dataset.p) { $('#r-preco').value = p === 'ao' ? 7500 : 47; $('#r-preco').dataset.p = p; }
  conta(); planos();
}
// ancoragem: a pessoa compara o preço com o que ela mesma deixa de receber
function conta() {
  const n = (id, max) => Math.min(max, Math.max(0, parseFloat($(id).value.replace(',', '.')) || 0)), p = raiz.dataset.pais;
  $('#soma').textContent = moeda(p, Math.round(n('#r-gente', 9999) * 52 / 12 * n('#r-dez', 10) / 10 * n('#r-preco', 99999999)));
  todos('.frase input').forEach((i) => { i.style.width = `${Math.max(1, i.value.length) + .6}ch`; });
}
todos('.frase input').forEach((i) => { i.oninput = conta; i.onfocus = () => i.select(); });
// planos: a pessoa diz quantos chips tem e a linha certa acende. Até 10 é direto; acima, fala com o comercial.
const TOPO = Math.max(...V.planos.map((x) => x.chips)), numero = (n) => (/^\d{10,15}$/.test(n ?? '') ? n : ''), zap = (n, t) => `https://wa.me/${n}?text=${encodeURIComponent(t)}`; let chips = 3;
function planos() {
  const p = raiz.dataset.pais, serve = V.planos.find((x) => x.chips >= chips), vende = numero(V.whatsapp), chefe = numero(V.comercial) || vende, din = (v) => moeda(p, p === 'ao' ? Math.round(v) : v, p !== 'ao' && v % 1 ? 2 : 0);
  const botao = (alvo, t) => (alvo ? `<a href="${alvo}">${t}</a>` : `<span class="parado">${t}</span>`), linha = (nome, sel, n, preco, por, b) => `<article class="plano${sel ? ' sel' : ''}"><h3>${nome}</h3><p>${n}</p><p class="vl">${preco}</p><p class="por">${por}</p>${b}</article>`;
  $('#lista').innerHTML = V.planos.map((x) => linha(x.nome, x === serve, `até ${x.chips} chips`, `<strong>${din(x[p])}</strong> por mês`, `${din(x[p] / x.chips)} cada chip`, botao(vende && zap(vende, `Oi! Quero o ScalaBot ${x.nome}, com ${x.chips} conexões`), `Quero o ${x.nome}`))).join('')
    + linha('Black', !serve, `mais de ${TOPO} chips`, '<strong>A combinar</strong>', 'conforme a quantidade', botao(chefe && zap(chefe, `Oi! Preciso de mais de ${TOPO} conexões no ScalaBot. Quero falar com o comercial`), 'Falar com o comercial'));
  $('#o-chips').textContent = chips > TOPO ? `mais de ${TOPO} chips` : chips === 1 ? '1 chip' : `${chips} chips`;
  $('#indica').innerHTML = serve ? `Para você, o <b>${serve.nome}</b> resolve${serve.chips > chips ? `, e ainda cabe${serve.chips - chips > 1 ? 'm' : ''} mais ${serve.chips - chips}` : ''}.` : 'Aí é o <b>Black</b>. Fale com o comercial.';
  $('#menos').disabled = chips <= 1; $('#mais').disabled = chips > TOPO; $('#breve').hidden = !!vende;
}
for (const [b, d] of [['#menos', -1], ['#mais', 1]]) $(b).onclick = () => { chips += d; planos(); };
// moeda e exemplos pelo lugar da pessoa: o fuso do aparelho acerta na hora, e a conexão confirma em seguida.
// Quem troca na mão manda mais que os dois, também na próxima visita. Fora de Angola, fica o real.
const guardado = { ler() { try { return localStorage.getItem('pais'); } catch { return null; } }, por(p) { try { localStorage.setItem('pais', p); } catch { /* navegação privada */ } } };
let escolheu = ['br', 'ao'].includes(guardado.ler());
todos('[data-p]').forEach((b) => { b.onclick = () => { escolheu = true; guardado.por(b.dataset.p); pais(b.dataset.p); }; });
const fuso = Intl.DateTimeFormat().resolvedOptions().timeZone ?? '', lingua = navigator.language ?? '';
pais(escolheu ? guardado.ler() : /Luanda/.test(fuso) || /-AO$/i.test(lingua) || (fuso === 'Africa/Lagos' && /^pt/i.test(lingua)) ? 'ao' : 'br'); // no Windows, Luanda aparece como Lagos
if (!escolheu) fetch('https://www.cloudflare.com/cdn-cgi/trace', { credentials: 'omit', cache: 'no-store', referrerPolicy: 'no-referrer', signal: AbortSignal.timeout?.(4000) }).then((r) => (r.ok ? r.text() : '')).then((t) => { const onde = /^loc=([A-Z]{2})$/m.exec(t)?.[1]; if (!onde || ['XX', 'T1'].includes(onde) || escolheu) return; const p = onde === 'AO' ? 'ao' : 'br'; if (p !== raiz.dataset.pais) pais(p); }).catch(() => {}); // sem resposta, vale o fuso

// vsl: cenas em HTML com um relógio só. Com V.video preenchido, entra o vídeo gravado no lugar.
const vsl = $('#vsl'), cenas = todos('.cena'), BASE = [6.5, 5.5, 4, 9.5, 10, 7, 5.5], TEMPO = [4.2, 3.6, 2.8, 5.6, 6.2, 4.4, 4], IC = { toca: 'M8 5.200v13.600a1 1 0 0 0 1.500.9l11-6.800a1 1 0 0 0 0-1.800l-11-6.800A1 1 0 0 0 8 5.200z', pausa: 'M7 5h3.500v14H7zM13.500 5H17v14h-3.500z', mudo: 'M4 9v6h4l5 4V5L8 9zM16 9.500l5 5-1.200 1.200-5-5zM21 9.500l-5 5 1.200 1.200 5-5z', som: 'M4 9v6h4l5 4V5L8 9zM15.500 8.500a5 5 0 0 1 0 7l-1.200-1.200a3.300 3.300 0 0 0 0-4.600zM18 6a8.500 8.500 0 0 1 0 12l-1.200-1.200a6.800 6.800 0 0 0 0-9.600z', volta: 'M12 5V1.500L7 6l5 4.500V7a5 5 0 1 1-5 5H5a7 7 0 1 0 7-7z', cheia: 'M4 4h6v2H6v4H4zM14 4h6v6h-2V6h-4zM4 14h2v4h4v2H4zM18 14h2v6h-6v-2h4z' };
const desenho = (k) => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${IC[k]}"/></svg>`;
// narração: um áudio por cena. A cena espera a fala terminar, então trocar a voz não desencontra nada.
const dura = [], fala = () => { if (t < (dura[atual] ?? Infinity)) voz.play().catch(() => {}); }; // passou do fim da fala: fica em silêncio até a próxima cena
const voz = new Audio(), falas = TEMPO.map((_, i) => `${V.voz}${i + 1}.mp3`);
if (V.voz) {
  voz.onloadedmetadata = () => { if (Math.abs(voz.currentTime - t) > .3 && t < voz.duration) voz.currentTime = t; }; // ao pular na barra, a fala começa no mesmo ponto
  $('#aviso-som').textContent = 'Ligue o som. As legendas também contam tudo.'; $('#som').hidden = false; $('#som').innerHTML = desenho('som');
  $('#som').onclick = () => { voz.muted = !voz.muted; $('#som').innerHTML = desenho(voz.muted ? 'mudo' : 'som'); $('#som').setAttribute('aria-label', voz.muted ? 'Ligar o som' : 'Tirar o som'); };
  falas.forEach((f, i) => { const a = new Audio(); a.preload = 'metadata'; a.onloadedmetadata = () => { dura[i] = a.duration; TEMPO[i] = Math.max(TEMPO[i], a.duration + .35); ritmo(); }; a.src = f; });
}
// cada cena solta os elementos no compasso dela; a legenda entra palavra por palavra
function ritmo() { cenas.forEach((c, i) => c.style.setProperty('--k', Math.min(1, TEMPO[i] / BASE[i]))); if (!V.video) $('.capa-t').textContent = `Veja em ${Math.round(TEMPO.reduce((x, y) => x + y))} segundos`; }
const palavras = (e, cls) => { e.innerHTML = e.textContent.trim().split(/ +/).map((w, n) => `<span class="${cls}" style="--n:${n}">${w}</span>`).join(' '); };
todos('.leg').forEach((e) => { e.classList.remove('a'); palavras(e, 'pal'); }); ritmo();
let atual = -1, t = 0, andando = false, antes = 0;
function cena(i, de = 0) { atual = i; t = de; cenas.forEach((c) => c.classList.remove('on')); void vsl.offsetWidth; cenas[i].classList.add('on'); if (de) cenas[i].getAnimations({ subtree: true }).forEach((a) => { a.currentTime = de * 1000; }); progresso(); if (V.voz) { voz.src = falas[i]; voz.currentTime = de; if (andando) fala(); } }
function estado(liga) { andando = liga; vsl.classList.toggle('parado', !liga); const fim = !liga && atual === cenas.length - 1 && t >= TEMPO.at(-1); $('#pausar').innerHTML = desenho(liga ? 'pausa' : fim ? 'volta' : 'toca'); $('#pausar').setAttribute('aria-label', liga ? 'Pausar' : fim ? 'Ver de novo' : 'Continuar'); if (V.voz) { if (liga) fala(); else voz.pause(); } if (liga) { antes = performance.now(); requestAnimationFrame(passo); } }
function passo(agora) {
  if (!andando) return; t += Math.min(.25, (agora - antes) / 1000); antes = agora;
  progresso();
  if (atual === 5) { const k = Math.min(1, Math.max(0, (t - .2) / 1.300)), m = raiz.dataset.pais === 'ao' ? 845000 : 4870; $('#conta').textContent = Math.round(m * (1 - (1 - k) ** 3)).toLocaleString('pt-BR'); }
  if (t >= TEMPO[atual]) { if (atual + 1 < cenas.length) cena(atual + 1); else return estado(false); }
  requestAnimationFrame(passo);
}
// uma barra só, do começo ao fim do vídeo. Tocar nela leva àquele ponto exato.
const barra = $('#barra'), vai = (i, de) => { cena(Math.max(0, Math.min(cenas.length - 1, i)), de); if (!andando) estado(true); };
function progresso() { const total = TEMPO.reduce((x, y) => x + y), p = Math.min(1, (TEMPO.slice(0, atual).reduce((x, y) => x + y, 0) + Math.min(t, TEMPO[atual])) / total); barra.firstElementChild.style.transform = `scaleX(${p})`; barra.setAttribute('aria-valuenow', Math.round(p * 100)); }
barra.onclick = (ev) => { const c = barra.getBoundingClientRect(); let s = (ev.clientX - c.left) / c.width * TEMPO.reduce((x, y) => x + y), i = 0; while (i < TEMPO.length - 1 && s >= TEMPO[i]) s -= TEMPO[i++]; vai(i, Math.max(0, s)); };
barra.onkeydown = (ev) => { const d = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[ev.key]; if (d) { ev.preventDefault(); vai(atual + d); } };
$('#cheia').innerHTML = desenho('cheia'); if (!vsl.requestFullscreen) $('#cheia').hidden = true;
$('#cheia').onclick = () => (document.fullscreenElement ? document.exitFullscreen() : vsl.requestFullscreen());
// o foco só vai para a pausa quando a pessoa usa o teclado
$('#tocar').onclick = (ev) => { $('#tocar').hidden = true; if (V.video) { const v = document.createElement('video'); Object.assign(v, { src: V.video, controls: true, autoplay: true, playsInline: true }); vsl.append(v); return; } vsl.classList.add('ativo'); cena(0); estado(true); if (!ev.detail) $('#pausar').focus({ preventScroll: true }); };
$('#pausar').onclick = () => { if (!andando && atual === cenas.length - 1 && t >= TEMPO.at(-1)) cena(0); estado(!andando); };
document.addEventListener('visibilitychange', () => { if (document.hidden && andando) estado(false); });
if (V.video) { $('.capa-t').textContent = 'Assistir ao vídeo'; $('.chama p').hidden = true; }

// a conversa vai chegando conforme a pessoa desce. Sem JavaScript ou com “reduzir movimento”, já está toda à vista.
if (!matchMedia('(prefers-reduced-motion:reduce)').matches && 'IntersectionObserver' in window) {
  const olho = new IntersectionObserver((l) => l.filter((e) => e.isIntersecting).forEach((e) => { olho.unobserve(e.target); e.target.classList.add('visto'); }), { rootMargin: '0px 0px -12% 0px' });
  todos('.fala li').forEach((e) => { e.classList.add('surge'); olho.observe(e); });
}
