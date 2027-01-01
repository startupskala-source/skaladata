const $ = (s) => document.querySelector(s), todos = (s) => [...document.querySelectorAll(s)], V = window.VENDA ?? {}, raiz = document.documentElement;
// país: começa pelo fuso do aparelho, e a pessoa troca quando quiser
const CONVERSA = {
  br: [['dele', 'Quero sim, como pago?'], ['dela', 'Boa noite, *Ana*! São *R$ 29,90*. É só copiar o Pix 👇'], ['dela', 'pix:Copiar código Pix'], ['dele', 'Paguei!'], ['dela', '*Pagamento confirmado!* Aqui está a sua apostila 💙'], ['dela', 'arq:📄 apostila-de-croche.pdf']],
  ao: [['dele', 'Quero sim, como pago?'], ['dela', 'Boa noite, *Domingas*! São *Kz 5.000*. Os dados são estes 👇'], ['dela', 'pix:IBAN ou Multicaixa Express'], ['dela', 'Depois de pagar, envie o *comprovativo* aqui.'], ['dele', 'arq:🧾 comprovativo.pdf'], ['dela', '*Pagamento confirmado!* Aqui está a sua apostila 💙']],
};
const forte = (t) => t.replace(/\*([^*]+)\*/g, '<b>$1</b>');
function pais(p) {
  raiz.dataset.pais = p; todos('[data-p]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.p === p));
  $('#papo').innerHTML = CONVERSA[p].map(([de, t]) => `<p class="msg ${de}">${t.startsWith('pix:') ? `<span class="pix" style="margin:0">${t.slice(4)}</span>` : t.startsWith('arq:') ? `<span class="arq" style="margin:0">${t.slice(4)}</span>` : forte(t)}</p>`).join('');
  conta(); const preco = V.preco?.[p]; $('#preco').hidden = !preco; $('#preco').textContent = preco ?? '';
}
// ancoragem: a pessoa compara o preço com o que ela mesma deixa de receber
const DEGRAU = { br: [10, 15, 19.9, 24.9, 29.9, 37, 47, 57, 67, 77, 97, 127, 147, 197, 247, 297, 397, 497, 697, 997, 1997], ao: [1000, 1500, 2000, 3000, 4000, 5000, 7500, 10000, 12500, 15000, 20000, 25000, 30000, 40000, 50000, 65000, 80000, 100000, 150000, 200000, 400000] };
function conta() {
  const p = raiz.dataset.pais, din = (v, c = 0) => (p === 'ao' ? 'Kz ' : 'R$ ') + v.toLocaleString('pt-BR', { minimumFractionDigits: c, maximumFractionDigits: c }), g = +$('#r-gente').value, v = DEGRAU[p][+$('#r-preco').value], d = +$('#r-dez').value, mes = Math.round(g * 52 / 12 * d / 10 * v);
  $('#o-gente').textContent = g; $('#o-preco').textContent = din(v, v % 1 ? 2 : 0); $('#o-dez').textContent = d; $('#soma').textContent = din(mes); $('#soma-ano').textContent = din(Math.round(g * 52 * d / 10 * v)) + '.';
  todos('.ajustes input').forEach((r) => r.style.setProperty('--v', `${(r.value - r.min) / (r.max - r.min) * 100}%`)); $('#r-preco').setAttribute('aria-valuetext', $('#o-preco').textContent);
}
todos('.ajustes input').forEach((r) => { r.oninput = conta; });
todos('[data-p]').forEach((b) => { b.onclick = () => pais(b.dataset.p); });
pais(/Luanda/.test(Intl.DateTimeFormat().resolvedOptions().timeZone ?? '') ? 'ao' : 'br');
if (/^\d{10,15}$/.test(V.whatsapp ?? '')) { $('#breve').hidden = true; todos('[data-comprar]').forEach((a) => { a.hidden = false; a.href = `https://wa.me/${V.whatsapp}?text=${encodeURIComponent(V.mensagem ?? '')}`; }); }

// vsl: cenas em HTML com um relógio só. Com V.video preenchido, entra o vídeo gravado no lugar.
const vsl = $('#vsl'), cenas = todos('.cena'), TEMPO = [6.5, 5.5, 4, 9.5, 10, 7, 5.5], IC = { toca: 'M8 5.200v13.600a1 1 0 0 0 1.500.9l11-6.800a1 1 0 0 0 0-1.800l-11-6.800A1 1 0 0 0 8 5.200z', pausa: 'M7 5h3.500v14H7zM13.500 5H17v14h-3.500z', mudo: 'M4 9v6h4l5 4V5L8 9zM16 9.500l5 5-1.200 1.200-5-5zM21 9.500l-5 5 1.200 1.200 5-5z', som: 'M4 9v6h4l5 4V5L8 9zM15.500 8.500a5 5 0 0 1 0 7l-1.200-1.200a3.300 3.300 0 0 0 0-4.600zM18 6a8.500 8.500 0 0 1 0 12l-1.200-1.200a6.800 6.800 0 0 0 0-9.600z', volta: 'M12 5V1.500L7 6l5 4.500V7a5 5 0 1 1-5 5H5a7 7 0 1 0 7-7z', cheia: 'M4 4h6v2H6v4H4zM14 4h6v6h-2V6h-4zM4 14h2v4h4v2H4zM18 14h2v6h-6v-2h4z' };
const desenho = (k) => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${IC[k]}"/></svg>`;
if (matchMedia('(max-width:680px)').matches) { // no celular o fluxo desce em vez de andar para o lado
  const LUGAR = [[145, 4], [145, 104], [145, 204], [16, 318], [284, 318]], FIO = ['M220 72V104', 'M220 172V204', 'M220 272C220 300 86 286 86 318', 'M220 272C220 300 354 286 354 318'];
  $('.c4 svg').setAttribute('viewBox', '0 0 440 392'); todos('.c4 .bl').forEach((g, i) => { const r = g.querySelector('rect'), x = LUGAR[i][0] - r.getAttribute('x'), y = LUGAR[i][1] - r.getAttribute('y'); g.querySelectorAll('rect,text').forEach((n) => { n.setAttribute('x', +n.getAttribute('x') + x); n.setAttribute('y', +n.getAttribute('y') + y); }); }); todos('.c4 path').forEach((n, i) => n.setAttribute('d', FIO[i]));
}
// narração: um áudio por cena. A cena espera a fala terminar, então trocar a voz não desencontra nada.
const voz = new Audio(), falas = TEMPO.map((_, i) => `${V.voz}${i + 1}.mp3`);
if (V.voz) {
  $('#aviso-som').textContent = 'Ligue o som. As legendas também contam tudo.'; $('#som').hidden = false; $('#som').innerHTML = desenho('som');
  $('#som').onclick = () => { voz.muted = !voz.muted; $('#som').innerHTML = desenho(voz.muted ? 'mudo' : 'som'); $('#som').setAttribute('aria-label', voz.muted ? 'Ligar o som' : 'Tirar o som'); };
  falas.forEach((f, i) => { const a = new Audio(); a.preload = 'metadata'; a.onloadedmetadata = () => { TEMPO[i] = Math.max(TEMPO[i], a.duration + .5); segs[i].style.setProperty('--n', TEMPO[i]); if (!V.video) $('.capa-t').textContent = `Veja em ${Math.round(TEMPO.reduce((x, y) => x + y))} segundos`; }; a.src = f; });
}
let atual = -1, t = 0, andando = false, antes = 0;
function cena(i) { atual = i; t = 0; cenas.forEach((c) => c.classList.remove('on')); void vsl.offsetWidth; cenas[i].classList.add('on'); segs.forEach((s, k) => s.style.setProperty('--p', k < i ? '100%' : '0%')); if (V.voz) { voz.src = falas[i]; if (andando) voz.play().catch(() => {}); } }
function estado(liga) { andando = liga; vsl.classList.toggle('parado', !liga); const fim = !liga && atual === cenas.length - 1 && t >= TEMPO.at(-1); $('#pausar').innerHTML = desenho(liga ? 'pausa' : fim ? 'volta' : 'toca'); $('#pausar').setAttribute('aria-label', liga ? 'Pausar' : fim ? 'Ver de novo' : 'Continuar'); if (V.voz) { if (liga && !voz.ended) voz.play().catch(() => {}); else voz.pause(); } if (liga) { antes = performance.now(); requestAnimationFrame(passo); } }
function passo(agora) {
  if (!andando) return; t += Math.min(.25, (agora - antes) / 1000); antes = agora;
  segs[atual].style.setProperty('--p', `${Math.min(100, t / TEMPO[atual] * 100)}%`);
  if (atual === 5) { const k = Math.min(1, Math.max(0, (t - .3) / 2.400)), m = raiz.dataset.pais === 'ao' ? 845000 : 4870; $('#conta').textContent = Math.round(m * (1 - (1 - k) ** 3)).toLocaleString('pt-BR'); }
  if (t >= TEMPO[atual]) { if (atual + 1 < cenas.length) cena(atual + 1); else return estado(false); }
  requestAnimationFrame(passo);
}
const segs = TEMPO.map((n, i) => { const b = document.createElement('button'); b.type = 'button'; b.style.setProperty('--n', n); b.setAttribute('aria-label', `Ir para a parte ${i + 1} de ${TEMPO.length}`); b.onclick = () => { cena(i); if (!andando) estado(true); }; $('#segs').append(b); return b; });
$('#cheia').innerHTML = desenho('cheia'); if (!vsl.requestFullscreen) $('#cheia').hidden = true;
$('#cheia').onclick = () => (document.fullscreenElement ? document.exitFullscreen() : vsl.requestFullscreen());
// o foco só vai para a pausa quando a pessoa usa o teclado
$('#tocar').onclick = (ev) => { $('#tocar').hidden = true; if (V.video) { const v = document.createElement('video'); Object.assign(v, { src: V.video, controls: true, autoplay: true, playsInline: true }); vsl.append(v); return; } vsl.classList.add('ativo'); cena(0); estado(true); if (!ev.detail) $('#pausar').focus({ preventScroll: true }); };
$('#pausar').onclick = () => { if (!andando && atual === cenas.length - 1 && t >= TEMPO.at(-1)) cena(0); estado(!andando); };
document.addEventListener('visibilitychange', () => { if (document.hidden && andando) estado(false); });
if (V.video) { $('.capa-t').textContent = 'Assistir ao vídeo'; $('.chama p').hidden = true; }
