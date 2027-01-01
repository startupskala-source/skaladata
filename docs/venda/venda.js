const $ = (s) => document.querySelector(s), todos = (s) => [...document.querySelectorAll(s)], V = window.VENDA ?? {}, raiz = document.documentElement;
const CONVERSA = {
  br: [['dele', 'Quero sim, como pago?'], ['dela', 'Boa noite, *Ana*! São *R$ 29,90*. É só copiar o Pix 👇'], ['dela', 'pix:Copiar código Pix'], ['dele', 'Paguei!'], ['dela', '*Pagamento confirmado!* Aqui está a sua apostila 💙'], ['dela', 'arq:📄 apostila-de-croche.pdf']],
  ao: [['dele', 'Quero sim, como pago?'], ['dela', 'Boa noite, *Domingas*! São *Kz 5.000*. Os dados são estes 👇'], ['dela', 'pix:IBAN ou Multicaixa Express'], ['dela', 'Depois de pagar, envie o *comprovativo* aqui.'], ['dele', 'arq:🧾 comprovativo.pdf'], ['dela', '*Pagamento confirmado!* Aqui está a sua apostila 💙']],
};
const forte = (t) => t.replace(/\*([^*]+)\*/g, '<b>$1</b>');
function pais(p) {
  raiz.dataset.pais = p; todos('[data-p]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.p === p));
  $('#papo').innerHTML = CONVERSA[p].map(([de, t]) => `<p class="msg ${de}">${t.startsWith('pix:') ? `<span class="pix" style="margin:0">${t.slice(4)}</span>` : t.startsWith('arq:') ? `<span class="arq" style="margin:0">${t.slice(4)}</span>` : forte(t)}</p>`).join('');
  conta(); planos();
}
// ancoragem: a pessoa compara o preço com o que ela mesma deixa de receber
const DEGRAU = { br: [10, 15, 19.9, 24.9, 29.9, 37, 47, 57, 67, 77, 97, 127, 147, 197, 247, 297, 397, 497, 697, 997, 1997], ao: [1000, 1500, 2000, 3000, 4000, 5000, 7500, 10000, 12500, 15000, 20000, 25000, 30000, 40000, 50000, 65000, 80000, 100000, 150000, 200000, 400000] };
function conta() {
  const p = raiz.dataset.pais, din = (v, c = 0) => (p === 'ao' ? 'Kz ' : 'R$ ') + v.toLocaleString('pt-BR', { minimumFractionDigits: c, maximumFractionDigits: c }), g = +$('#r-gente').value, v = DEGRAU[p][+$('#r-preco').value], d = +$('#r-dez').value, mes = Math.round(g * 52 / 12 * d / 10 * v);
  $('#o-gente').textContent = g; $('#o-preco').textContent = din(v, v % 1 ? 2 : 0); $('#o-dez').textContent = d; $('#soma').textContent = din(mes); $('#soma-ano').textContent = din(Math.round(g * 52 * d / 10 * v)) + '.';
  todos('.ajustes input').forEach((r) => r.style.setProperty('--v', `${(r.value - r.min) / (r.max - r.min) * 100}%`)); $('#r-preco').setAttribute('aria-valuetext', $('#o-preco').textContent);
}
todos('.ajustes input').forEach((r) => { r.oninput = conta; });
// planos: a pessoa diz quantos chips tem e a página acende o plano certo. Até 10 é direto; acima, fala com o comercial.
const TOPO = Math.max(...V.planos.map((x) => x.chips)), numero = (n) => (/^\d{10,15}$/.test(n ?? '') ? n : ''), zap = (n, t) => `https://wa.me/${n}?text=${encodeURIComponent(t)}`;
function planos() {
  const p = raiz.dataset.pais, r = $('#r-chips'), n = +r.value, serve = V.planos.find((x) => x.chips >= n), vende = numero(V.whatsapp), chefe = numero(V.comercial) || vende;
  const din = (v) => (p === 'ao' ? `Kz ${Math.round(v).toLocaleString('pt-BR')}` : `R$ ${v.toLocaleString('pt-BR', { minimumFractionDigits: v % 1 ? 2 : 0, maximumFractionDigits: 2 })}`), botao = (alvo, t) => (alvo ? `<a class="b" href="${alvo}">${t}</a>` : `<span class="b parado">${t}</span>`);
  const cartao = (nome, sel, chips, preco, por, b) => `<article class="ct plano${sel ? ' sel' : ''}"><h3>${nome}</h3><p class="qt">${chips}</p><p class="vl">${preco}</p><p class="por">${por}</p>${b}</article>`;
  $('#lista').innerHTML = V.planos.map((x) => cartao(x.nome, x === serve, `<b>${x.chips}</b> conexões`, `<strong>${din(x[p])}</strong> por mês`, `${din(x[p] / x.chips)} por conexão`, botao(vende && zap(vende, `Oi! Quero o ScalaBot ${x.nome}, com ${x.chips} conexões`), `Quero o ${x.nome}`))).join('')
    + cartao('Black', !serve, `<b>+${TOPO}</b> conexões`, '<strong>Sob medida</strong>', 'Preço para a sua operação', botao(chefe && zap(chefe, `Oi! Preciso de mais de ${TOPO} conexões no ScalaBot. Quero falar com o comercial`), 'Falar com o comercial'));
  $('#o-chips').textContent = n > TOPO ? `Mais de ${TOPO} chips` : n === 1 ? '1 chip' : `${n} chips`; r.style.setProperty('--v', `${(n - r.min) / (r.max - r.min) * 100}%`); r.setAttribute('aria-valuetext', $('#o-chips').textContent);
  $('#indica').innerHTML = serve ? `O seu plano é o <b>${serve.nome}</b>: ${din(serve[p])} por mês${serve.chips > n ? `, e ainda sobra${serve.chips - n > 1 ? 'm' : ''} ${serve.chips - n} para crescer` : ''}.` : 'O seu plano é o <b>Black</b>: converse com o comercial.';
  $('#menos').disabled = n <= +r.min; $('#mais').disabled = n >= +r.max; $('#breve').hidden = !!vende;
}
$('#r-chips').max = TOPO + 1; $('#r-chips').oninput = planos; for (const [b, d] of [['#menos', -1], ['#mais', 1]]) $(b).onclick = () => { $('#r-chips').value = +$('#r-chips').value + d; planos(); };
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

// motions da página: entram uma vez, rápidos, quando aparecem. Sem JavaScript ou com “reduzir movimento”, tudo já está à vista.
if (!matchMedia('(prefers-reduced-motion:reduce)').matches && 'IntersectionObserver' in window) {
  const olho = new IntersectionObserver((l) => l.filter((e) => e.isIntersecting).forEach((e, n) => { olho.unobserve(e.target); e.target.style.setProperty('--w', `${Math.min(n, 5) * 55}ms`); e.target.classList.add('visto'); }), { rootMargin: '0px 0px -7% 0px', threshold: .06 });
  todos('.sec>h2,.abre,.bento>*,.versus>*,.versus li,.dois,.passos>li,.conta,.chips,.planos,.oferta,.leva li,.perguntas details').forEach((e) => { e.classList.add('surge'); olho.observe(e); });
  if (matchMedia('(hover:hover)').matches) todos('.ct').forEach((c) => { c.onpointermove = (ev) => { const r = c.getBoundingClientRect(); c.style.setProperty('--x', `${ev.clientX - r.left}px`); c.style.setProperty('--y', `${ev.clientY - r.top}px`); }; });
}
