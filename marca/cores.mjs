// Logo em azul e preto: caju azul, folha e castanha na cor do texto. Parte dos SVG em preto e branco. Rode por último: node marca/cores.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
const aqui = dirname(fileURLToPath(import.meta.url)), pub = (f) => join(aqui, '..', 'public', f);
const [corpo, folha, castanha] = [...readFileSync(join(aqui, 'uma-cor-branco.svg'), 'utf8').matchAll(/<path d="([^"]+)"/g)].map((m) => m[1]);
const caju = (azul, tinta) => `<path d="${corpo}" fill="${azul}"/><path d="${folha}" fill="${tinta}"/><path d="${castanha}" fill="${tinta}"/>`, no = (e, azul = '#1443d8', tinta = '#0b0e14') => `<g transform="translate(256 256) scale(${e}) translate(-274 -243)">${caju(azul, tinta)}</g>`;
const logo = readFileSync(pub('logo.svg'), 'utf8'), letras = logo.slice(logo.lastIndexOf('<g transform="translate(198')), data = (claro, azul) => `<linearGradient id="letra" x1="311" y1="29" x2="564" y2="100" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="${claro}"/><stop offset="1" stop-color="${azul}"/></linearGradient>`;
const montar = (tinta, azul, claro) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 784 160" role="img"><title>SkalaData</title><defs>${data(claro, azul)}</defs><g transform="scale(.3125)">${no(1.02, azul, tinta)}</g>${letras.replace(/stroke="#[0-9a-f]{6}"/g, `stroke="${tinta}"`)}`;
writeFileSync(pub('logo.svg'), montar('#ffffff', '#4f83ff', '#7aa2ff')); writeFileSync(pub('logo-claro.svg'), montar('#0b0e14', '#1443d8', '#2f6bff'));
const peca = (r, e) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" role="img"><title>SkalaData</title><rect x="6" y="6" width="500" height="500" rx="${r}" fill="#fff" stroke="#e6e6eb" stroke-width="10"/>${no(e)}</svg>`;
writeFileSync(pub('icone.svg'), peca(120, .88)); writeFileSync(pub('favicon.svg'), peca(120, .96));
