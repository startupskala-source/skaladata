// Conversa de exemplo: nada é enviado a lugar nenhum.
const $ = (s) => document.querySelector(s), papo = $('#papo'), resp = $('#resp'), agora = $('#agora');
const calmo = matchMedia('(prefers-reduced-motion: reduce)').matches;
const NOS = {
  inicio: [14, 176, '#3f86f5', 'Início', 'Escreveu “crochê”'], texto: [200, 106, '#1443d8', 'Texto', 'Boas-vindas'], pergunta: [386, 176, '#3f86f5', 'Pergunta', 'Quer ver por dentro?'],
  pix: [572, 40, '#0b0e14', 'Cobrar no Pix', 'Apostila de crochê'], entrega: [572, 178, '#1443d8', 'Entregar', 'Manda o arquivo'], tchau: [572, 330, '#1443d8', 'Texto', 'Deixa a porta aberta'],
};
const FIOS = [['inicio', 'texto'], ['texto', 'pergunta'], ['pergunta', 'pix', 'sim'], ['pix', 'entrega'], ['pergunta', 'tchau', 'não']];
const L = 154, A = 66;
const curva = (a, b) => { const [x, y] = NOS[a], [u, v] = NOS[b]; if (x === u) return `M${x + L / 2} ${y + A}V${v}`; const m = (x + L + u) / 2; return `M${x + L} ${y + A / 2}C${m} ${y + A / 2} ${m} ${v + A / 2} ${u} ${v + A / 2}`; };
$('#mapa').innerHTML = FIOS.map(([a, b]) => `<path class="fio" id="f-${a}-${b}" d="${curva(a, b)}"/>`).join('')
  + Object.entries(NOS).map(([k, [x, y, c, t, d]]) => `<g class="no" id="n-${k}" style="--c:${c}"><rect class="cx" x="${x}" y="${y}" width="${L}" height="${A}" rx="13"/><rect x="${x + 12}" y="${y + 13}" width="15" height="15" rx="5" fill="${c}"/><text x="${x + 35}" y="${y + 26}">${t}</text><text class="d" x="${x + 12}" y="${y + 50}">${d}</text></g>`).join('');

let vez = 0; // recomeçar cancela a conversa anterior
const espera = (ms) => new Promise((ok) => setTimeout(ok, calmo ? 60 : ms));
const passo = (no, fio) => { document.querySelectorAll('.no.on,.fio.on').forEach((x) => x.classList.remove('on')); if (no) { $(`#n-${no}`).classList.add('on'); agora.textContent = `Bloco: ${NOS[no][3]}`; } if (fio) $(`#f-${fio}`).classList.add('on'); };
const apagar = (...ids) => ids.forEach((i) => $(i).classList.add('apagado'));
const falar = (de, html) => { const p = document.createElement('p'); p.className = `msg ${de}`; p.innerHTML = html; papo.append(p); papo.scrollTop = papo.scrollHeight; return p; };
async function robo(html, eu) { const d = falar('dela digita', '<i></i><i></i><i></i>'); d.setAttribute('aria-hidden', 'true'); await espera(950); d.remove(); if (eu === vez) falar('dela', html); }
const botoes = (lista) => { resp.replaceChildren(...lista.map(([cor, txt, fn]) => { const b = document.createElement('button'); b.type = 'button'; b.className = `b ${cor}`; b.textContent = txt; b.onclick = () => { resp.replaceChildren(); fn(); }; return b; })); };
const fim = (txt) => { const p = document.createElement('p'); p.textContent = txt; resp.replaceChildren(p); agora.textContent = 'Conversa terminada'; };
const saudacao = () => { const h = new Date().getHours(); return h < 5 || h >= 18 ? 'Boa noite' : h < 12 ? 'Bom dia' : 'Boa tarde'; };

async function comecar() {
  const eu = ++vez; papo.replaceChildren(); resp.replaceChildren(); document.querySelectorAll('.apagado').forEach((x) => x.classList.remove('apagado'));
  passo('inicio'); falar('dele', 'Oi! Vi o anúncio da apostila de crochê'); await espera(900); if (eu !== vez) return;
  passo('texto', 'inicio-texto'); await robo(`${saudacao()}! Que bom te ver por aqui 🧶`, eu); await espera(500); if (eu !== vez) return;
  passo('pergunta', 'texto-pergunta'); await robo('Quer ver por dentro a apostila com <b>30 receitas</b>?', eu); if (eu !== vez) return;
  botoes([['verde', 'Quero sim!', () => sim(eu)], ['branco', 'Agora não', () => nao(eu)]]);
}
async function sim(eu) {
  falar('dele', 'Quero sim!'); apagar('#n-tchau', '#f-pergunta-tchau'); await espera(500); if (eu !== vez) return;
  passo('pix', 'pergunta-pix'); await robo('Prontinho! É só pagar com este Pix:<span class="pix">R$ 29,90 · código de exemplo</span>', eu); if (eu !== vez) return;
  botoes([['verde', 'Fingir que paguei', () => pago(eu)]]);
}
async function pago(eu) {
  falar('dele', 'Paguei!'); await espera(600); if (eu !== vez) return;
  passo('entrega', 'pix-entrega'); await robo('<b>Pagamento confirmado!</b> Aqui está a sua apostila 🧡<span class="arq">📄 apostila-de-croche.pdf</span>', eu); if (eu !== vez) return;
  await espera(700); if (eu !== vez) return; passo(); fim('Venda feita e produto entregue, sem ninguém digitar. Recomece e responda “Agora não” para ver o outro caminho.');
}
async function nao(eu) {
  falar('dele', 'Agora não'); apagar('#n-pix', '#n-entrega', '#f-pergunta-pix', '#f-pix-entrega'); await espera(500); if (eu !== vez) return;
  passo('tchau', 'pergunta-tchau'); await robo('Sem problema! Se mudar de ideia, é só chamar 🧡', eu); if (eu !== vez) return;
  await espera(700); if (eu !== vez) return; passo(); fim('O robô não insistiu. Recomece e responda “Quero sim!” para ver a venda.');
}
$('#denovo').onclick = comecar;
new IntersectionObserver((v, o) => { if (v.some((x) => x.isIntersecting)) { o.disconnect(); comecar(); } }, { threshold: .15 }).observe($('#demo'));
