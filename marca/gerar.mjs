// Gera os arquivos do logo SkalaData (v3, caju). Uso: node marca/gerar.mjs
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
const AQUI = dirname(fileURLToPath(import.meta.url));
const grava = (n, t) => writeFileSync(join(AQUI, n), t.replace(/\n\s*/g, '\n').trim() + '\n');

// Quadro em superelipse: canto contínuo, sem a "quina" do retângulo arredondado comum.
const quadroPath = (m) => { const r = 256 - m, p = []; for (let i = 0; i < 180; i++) { const a = i / 90 * Math.PI, c = Math.cos(a), s = Math.sin(a); p.push(`${(256 + r * Math.sign(c) * Math.abs(c) ** .29).toFixed(1)} ${(256 + r * Math.sign(s) * Math.abs(s) ** .29).toFixed(1)}`); } return `M${p.join('L')}Z`; };

// O caju: a fruta em vidro na frente, a castanha atrás, aparecendo por baixo e embaçada através do vidro.
const FRUTA = 'M256 98C306 80 352 110 368 170C384 230 398 288 354 326C328 348 290 352 256 352C222 352 184 348 158 326C114 288 128 230 144 170C160 110 206 80 256 98Z';
const CASTANHA = 'M206 330C164 356 164 420 214 444C272 470 350 446 364 398C372 368 342 350 320 366C302 380 280 394 262 382C250 374 254 350 262 330Z', FOLHA = 'M262 84C274 34 330 10 392 26C378 84 318 110 262 84Z', CABO = 'M256 102C254 84 250 72 240 58';
const castanha = `<path d="${CASTANHA}" fill="url(#cast)"/>`;
const lg = (id, x1, y1, x2, y2, st, extra = '') => `<linearGradient id="${id}" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" ${extra}>${st.map(([o, c, a = 1]) => `<stop offset="${o}" stop-color="${c}" stop-opacity="${a}"/>`).join('')}</linearGradient>`;
const rg = (id, st, extra = '') => `<radialGradient id="${id}" ${extra}>${st.map(([o, c, a = 1]) => `<stop offset="${o}" stop-color="${c}" stop-opacity="${a}"/>`).join('')}</radialGradient>`;
const U = 'gradientUnits="userSpaceOnUse"';
const defs = `<defs>
  ${lg('fundo', 0, 0, 1, 1, [[0, '#3a1c0c'], [.5, '#170a05'], [1, '#080302']])}
  ${rg('aurora1', [[0, '#ff7a1f', .4], [.55, '#c2410c', .12], [1, '#c2410c', 0]])}
  ${rg('aurora2', [[0, '#ff9a3c', .5], [.5, '#e2560f', .16], [1, '#e2560f', 0]])}
  ${lg('corpo', 180, 90, 330, 360, [[0, '#ffd36b'], [.38, '#ff9a34'], [.72, '#f9640f'], [1, '#c93205']], U)}
  ${lg('cast', 190, 360, 330, 440, [[0, '#ffe6c4'], [.4, '#e0a468'], [1, '#8a4a1c']], U)}
  ${lg('fol', 262, 90, 392, 26, [[0, '#ff9d2e'], [.5, '#ffc861'], [1, '#fff1cf']], U)}
  ${lg('vidro', .1, 0, .9, 1, [[0, '#fff3dc', .62], [.3, '#ffc27a', .2], [.7, '#ff7a1f', .06], [1, '#ffd9a8', .38]])}
  ${lg('borda', 0, 0, 1, 1, [[0, '#ffffff', 1], [.35, '#ffe9d1', .4], [.7, '#ffbf85', .25], [1, '#fff4e4', .85]])}
  ${lg('aro', 0, 0, 1, 1, [[0, '#ffe7d1', .7], [.3, '#ffe7d1', .08], [.7, '#ff8a2b', .08], [1, '#ffb062', .55]])}
  ${lg('brilho', 0, 0, 0, 1, [[0, '#ffffff', .95], [1, '#ffffff', 0]])}
  <filter id="fosco" filterUnits="userSpaceOnUse" x="0" y="0" width="512" height="560"><feGaussianBlur stdDeviation="13"/></filter>
  <filter id="leve" x="-60%" y="-30%" width="220%" height="160%"><feGaussianBlur stdDeviation="2.200"/></filter>
  <clipPath id="dentro"><path d="${FRUTA}"/></clipPath><clipPath id="corte"><path d="${quadroPath(0)}"/></clipPath>
</defs>`;
const caju = `<path d="${CABO}" fill="none" stroke="#e0a468" stroke-width="15" stroke-linecap="round"/>
  <path d="${FOLHA}" fill="url(#fol)"/><path d="M280 78C312 72 342 58 368 40" fill="none" stroke="#b8530f" stroke-opacity=".45" stroke-width="5" stroke-linecap="round"/>
  ${castanha}<path d="M192 396C196 422 226 440 262 442" fill="none" stroke="#fff" stroke-opacity=".6" stroke-width="8" stroke-linecap="round" filter="url(#leve)"/>
  <path d="${FRUTA}" fill="url(#corpo)" fill-opacity=".93"/><g clip-path="url(#dentro)"><g filter="url(#fosco)" opacity=".85"><path d="${CASTANHA}" transform="translate(0 -46)" fill="#ffe2b8"/></g></g>
  <path d="${FRUTA}" fill="url(#vidro)"/><path d="${FRUTA}" fill="none" stroke="url(#borda)" stroke-width="4.500"/>
  <path d="M188 144C172 174 165 206 163 240" fill="none" stroke="url(#brilho)" stroke-width="17" stroke-linecap="round"/><circle cx="164" cy="270" r="8" fill="#fff" fill-opacity=".6"/>`;
const quadro = `<g clip-path="url(#corte)"><path d="${quadroPath(0)}" fill="url(#fundo)"/><circle cx="60" cy="40" r="240" fill="url(#aurora1)"/><circle cx="470" cy="480" r="240" fill="url(#aurora1)"/><circle cx="270" cy="270" r="215" fill="url(#aurora2)"/></g><path d="${quadroPath(3)}" fill="none" stroke="url(#aro)" stroke-width="6"/>`;
const maior = (c) => `<g transform="translate(256 256) scale(.98) translate(-262 -240)">${c}</g>`;
const svg = (w, h, corpo) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" role="img"><title>SkalaData</title>${corpo}</svg>`;

// Letras em traço único arredondado. Linha de base em y=100.
const a = (x) => `M${x + 47} 76.500a23.500 23.500 0 1 1-47 0a23.500 23.500 0 1 1 47 0M${x + 47} 53V100`;
const SKALA = ['M41.500 41.500C38 33.500 31.500 29 22.500 29C11.500 29 4 36 4 46C4 57.500 13 61 23 64C35 67.500 43.500 71.500 43.500 82.500C43.500 93.500 34.500 100 23 100C12 100 4.500 95 1.500 86', 'M71 29V100M100 53L71 82M82.500 70.500L102 100', a(127), 'M205 29V100', a(233)].join('');
const DATA = ['M311 29V100H330A35.500 35.500 0 0 0 330 29Z', a(392), 'M476 34V86A14 14 0 0 0 490 100H494M462 53H493', a(517)].join('');
const nome = (c1) => `<g fill="none" stroke-width="14" stroke-linecap="round" stroke-linejoin="round"><path stroke="${c1}" d="${SKALA}"/><path stroke="url(#letra)" d="${DATA}"/></g>`;
const horizontal = (c1, cores) => svg(784, 160, `${defs}<defs>${lg('letra', 311, 29, 564, 100, cores.map((c, i) => [i / (cores.length - 1), c]), U)}</defs><g transform="scale(.3125)">${quadro}${maior(caju)}</g><g transform="translate(198 15.500)">${nome(c1)}</g>`);

const simples = (cor) => `<path d="${FRUTA}" fill="${cor}"/><path d="${FOLHA}" fill="${cor}"/><path d="M184 378C172 414 190 440 222 452C278 472 350 448 366 402C374 376 350 362 326 376C300 392 262 400 232 378C216 366 192 362 184 378Z" fill="${cor}"/>`;
grava('icone.svg', svg(512, 512, `${defs}${quadro}${maior(caju)}`));
grava('simbolo.svg', svg(512, 512, `${defs}${caju}`));
grava('logo-fundo-escuro.svg', horizontal('#fff8f1', ['#ffd07a', '#ff9a3c', '#f2590c']));
grava('logo-fundo-claro.svg', horizontal('#170a05', ['#f08a1d', '#dc5a0c', '#a83406']));
grava('favicon.svg', svg(512, 512, `<defs>${lg('v', 200, 80, 330, 430, [[0, '#ffd36b'], [.45, '#ff8f2c'], [1, '#ea4a08']], U)}</defs><path d="${quadroPath(0)}" fill="#150904"/><g transform="translate(256 256) scale(1.060) translate(-262 -243)">${simples('url(#v)')}</g>`));
grava('uma-cor-preto.svg', svg(512, 512, simples('#170a05')));
grava('uma-cor-branco.svg', svg(512, 512, simples('#fff')));
