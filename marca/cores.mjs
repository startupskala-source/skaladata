// Logo colorida: caju laranja, folha verde e castanha marrom. Parte dos SVG em preto e branco. Rode por último: node marca/cores.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
const aqui = dirname(fileURLToPath(import.meta.url)), pub = (f) => join(aqui, '..', 'public', f);
const [corpo, folha, castanha] = [...readFileSync(join(aqui, 'uma-cor-branco.svg'), 'utf8').matchAll(/<path d="([^"]+)"/g)].map((m) => m[1]);
const caju = `<path d="${corpo}" fill="#ff7a1a"/><path d="${folha}" fill="#16a34a"/><path d="${castanha}" fill="#8a4415"/>`, no = (e) => `<g transform="translate(256 256) scale(${e}) translate(-274 -243)">${caju}</g>`;
const logo = readFileSync(pub('logo.svg'), 'utf8'), letras = logo.slice(logo.lastIndexOf('<g transform="translate(198')), data = '<linearGradient id="letra" x1="311" y1="29" x2="564" y2="100" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="#ff8a2b"/><stop offset="1" stop-color="#f0600a"/></linearGradient>';
const montar = (tinta) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 784 160" role="img"><title>SkalaData</title><defs>${data}</defs><g transform="scale(.3125)">${no(1.02)}</g>${letras.replace(/stroke="#[0-9a-f]{6}"/g, `stroke="${tinta}"`)}`;
writeFileSync(pub('logo.svg'), montar('#ffffff')); writeFileSync(pub('logo-claro.svg'), montar('#111116'));
const peca = (r, e) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" role="img"><title>SkalaData</title><rect x="6" y="6" width="500" height="500" rx="${r}" fill="#fff" stroke="#e6e6eb" stroke-width="10"/>${no(e)}</svg>`;
writeFileSync(pub('icone.svg'), peca(120, .88)); writeFileSync(pub('favicon.svg'), peca(120, .96));
