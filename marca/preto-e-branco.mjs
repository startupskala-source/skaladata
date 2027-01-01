// Passa a marca para preto e branco: cada cor vira o cinza de mesma luminosidade, com mais contraste, para o caju ficar prateado.
// Rode depois de gerar.mjs: node marca/preto-e-branco.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
const aqui = dirname(fileURLToPath(import.meta.url)), lin = (c) => (c <= .04045 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4), gama = (c) => (c <= .0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - .055);
export function cinza(hex, contraste = 1) {
  const h = hex.length < 5 ? [...hex.slice(1)].map((x) => x + x).join('') : hex.slice(1), [r, g, b] = [0, 2, 4].map((i) => lin(parseInt(h.slice(i, i + 2), 16) / 255));
  let v = gama(.2126 * r + .7152 * g + .0722 * b); if (contraste !== 1) v = Math.min(1, Math.max(0, (v - .5) * contraste + .56)); const n = Math.round(v * 255).toString(16).padStart(2, '0'); return `#${n}${n}${n}${h.slice(6)}`;
}
// Caju liso, em branco: em tamanho pequeno o de vidro fica confuso sem a cor.
const LISO = readFileSync(join(aqui, 'uma-cor-branco.svg'), 'utf8').match(/<path[\s\S]*<\/svg>/)[0].replace('</svg>', '');
const liso = (s) => s.replace(/<g transform="translate\(256 256\) scale\(\.98\)[\s\S]*?fill-opacity="\.6"\/><\/g>/, `<g transform="translate(256 256) scale(.9) translate(-274 -243)">${LISO}</g>`).replace(/<circle [^>]*url\(#aurora\d\)"\/>/g, '');
if (process.argv[1] === fileURLToPath(import.meta.url)) for (const f of ['logo', 'icone', 'favicon', 'fundo']) { const a = join(aqui, '..', 'public', `${f}.svg`); writeFileSync(a, liso(readFileSync(a, 'utf8')).replace(/#[0-9a-f]{3,8}\b/gi, (h) => (h.length === 4 && /^#(fff|000)$/i.test(h) ? h : cinza(h, f === 'fundo' ? 1 : 1.35)))); }
