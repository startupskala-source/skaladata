// Logo em azul e preto: caju azul, folha e castanha na cor do texto. Parte dos SVG em preto e branco. Rode por último: node marca/cores.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
const aqui = dirname(fileURLToPath(import.meta.url)), pub = (f) => join(aqui, '..', 'public', f);
const [corpo, folha, castanha] = [...readFileSync(join(aqui, 'uma-cor-branco.svg'), 'utf8').matchAll(/<path d="([^"]+)"/g)].map((m) => m[1]);
const caju = (azul, tinta) => `<path d="${corpo}" fill="${azul}"/><path d="${folha}" fill="${tinta}"/><path d="${castanha}" fill="${tinta}"/>`, no = (e, azul = '#1443d8', tinta = '#0b0e14') => `<g transform="translate(256 256) scale(${e}) translate(-274 -243)">${caju(azul, tinta)}</g>`;
// Letras em traço único arredondado, linha de base em y=100: “Scala” na cor do texto, “Bot” em azul
const a = (x) => `M${x + 47} 76.500a23.500 23.500 0 1 1-47 0a23.500 23.500 0 1 1 47 0M${x + 47} 53V100`;
const SCALA = `M41.500 41.500C38 33.500 31.500 29 22.500 29C11.500 29 4 36 4 46C4 57.500 13 61 23 64C35 67.500 43.500 71.500 43.500 82.500C43.500 93.500 34.500 100 23 100C12 100 4.500 95 1.500 86M109 60.800A23.500 23.500 0 1 0 109 92.200${a(131)}M209 29V100${a(237)}`;
const BOT = 'M316 64H341A17.500 17.500 0 0 0 341 29H316V100H343.500A18 18 0 0 0 343.500 64M437 76.500a23.500 23.500 0 1 1-47 0a23.500 23.500 0 1 1 47 0M473 34V86A14 14 0 0 0 487 100H491M459 53H490';
const letras = `<g transform="translate(198 15.500)"><g fill="none" stroke-width="14" stroke-linecap="round" stroke-linejoin="round"><path stroke="#ffffff" d="${SCALA}"/><path stroke="url(#letra)" d="${BOT}"/></g></g></svg>`, data = (claro, azul) => `<linearGradient id="letra" x1="316" y1="29" x2="490" y2="100" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="${claro}"/><stop offset="1" stop-color="${azul}"/></linearGradient>`;
const montar = (tinta, azul, claro) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 710 160" role="img"><title>ScalaBot</title><defs>${data(claro, azul)}</defs><g transform="scale(.3125)">${no(1.02, azul, tinta)}</g>${letras.replace(/stroke="#[0-9a-f]{6}"/g, `stroke="${tinta}"`)}`;
writeFileSync(pub('logo.svg'), montar('#ffffff', '#4f83ff', '#7aa2ff')); writeFileSync(pub('logo-claro.svg'), montar('#0b0e14', '#1443d8', '#2f6bff'));
const peca = (r, e) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" role="img"><title>ScalaBot</title><rect x="6" y="6" width="500" height="500" rx="${r}" fill="#fff" stroke="#e6e6eb" stroke-width="10"/>${no(e)}</svg>`;
writeFileSync(pub('icone.svg'), peca(120, .88)); writeFileSync(pub('favicon.svg'), peca(120, .96));
const docs = (f) => join(aqui, '..', 'docs', f); writeFileSync(docs('logo-branca.svg'), readFileSync(pub('logo.svg'))); writeFileSync(docs('logo.svg'), readFileSync(pub('logo-claro.svg'))); writeFileSync(docs('icone.svg'), readFileSync(pub('icone.svg')));
