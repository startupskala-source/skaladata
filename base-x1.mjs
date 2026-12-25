// Base de venda no x1: um fluxo por produto e as respostas rápidas. Tudo entra desligado.
// Uso: node base-x1.mjs   (não repete o que já existe com o mesmo nome)
import { DatabaseSync } from 'node:sqlite';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const SIM = 'sim,quero,pode,claro,ok,manda,bora,aceito,certo,isso,uso,tenho,link,pix,comprar,gostei', DUVIDA = 'duvida,como funciona,funciona,seguro,garantia,golpe,porque,por que';
const diz = (id, texto) => ({ id, tipo: 'mensagem', texto, antes: 3 }), pergunta = (id, texto, limite, semresposta) => ({ id, tipo: 'pergunta', texto, limite, semresposta, antes: 3 }), se = (id, palavras, entao, senao) => ({ id, tipo: 'condicao', palavras, entao, senao }), pessoa = (id) => ({ id, tipo: 'humano' }), espera = (id, segundos) => ({ id, tipo: 'espera', segundos });

function fluxo(p) { // p: produto_id, etapa(nome), aberta, serve, naoserve, avisoNao, mostra, video, oferta, link
  const et = (id, n) => { const e = p.etapa(n); return e ? [{ id, tipo: 'etapa', etapa_id: e }] : []; };
  return [
    ...et('e1', 'Em conversa'),
    pergunta('abre', p.aberta, 720, 'fim'),
    se('c1', p.naoserve, 'naoserve'), se('c2', `nao,${DUVIDA}`, 'duvida'), se('c3', `${SIM},${p.serve}`, 'mostra', 'duvida'),
    diz('mostra', p.mostra), espera('t1', 4), ...(p.video ? [{ id: 'video', tipo: 'midia', arquivo_id: p.video, texto: '' }, espera('t2', 20)] : []),
    ...et('e2', 'Oferta enviada'),
    pergunta('oferta', p.oferta, 1440, 'retoma'),
    se('c4', 'nao,caro,depois,pensar,agora nao', 'objecao'), se('c5', DUVIDA, 'duvida'), se('c6', SIM, 'pagar', 'duvida'),
    pergunta('retoma', 'Oi, {nome}! Ficou alguma dúvida? Se quiser, eu te mando o link do Pix agora.', 1440, 'fim'),
    se('c7', 'nao,caro,depois,pensar', 'objecao'), se('c8', SIM, 'pagar', 'duvida'),
    { id: 'pagar', tipo: 'cobrar', produto_id: p.produto_id, texto: p.link },
    ...et('e3', 'Aguardando pagamento'),
    pergunta('pagou', 'Quando pagar, me avisa aqui que eu confiro e libero para você.', 60, 'lembra'),
    diz('confere', 'Recebi! Vou conferir se o pagamento entrou e já te respondo.'), pessoa('p1'),
    pergunta('lembra', 'Oi, {nome}! Conseguiu pagar? Se travou em alguma parte, me fala que eu te ajudo.', 1440, 'ultima'),
    diz('confere2', 'Certo! Vou conferir e já te respondo.'), pessoa('p2'),
    diz('ultima', 'Oi, {nome}! Passando só para avisar que o seu link ainda está aqui, se quiser. Você tem 7 dias para testar e pode pedir o dinheiro de volta. Não vou mais te lembrar, mas pode me chamar quando quiser.'), { id: 'f1', tipo: 'fim' },
    pergunta('objecao', 'Tranquilo, {nome}! Me conta só uma coisa: foi o valor, alguma dúvida ou é melhor ver isso depois?', 1440, 'fim'), pessoa('p3'),
    diz('naoserve', p.avisoNao), { id: 'f2', tipo: 'fim' },
    diz('duvida', 'Boa! Vou chamar uma pessoa para te responder direitinho.'), pessoa('p4'),
    { id: 'fim', tipo: 'fim' },
  ];
}

export const fluxos = (ids) => [
  ids.solyn && { nome: 'X1 do Solyn', gatilho: 'palavra', palavras: 'solyn,app de música,aplicativo de música', passos: fluxo({ produto_id: ids.solyn, etapa: ids.etapa, video: ids.videoSolyn,
    aberta: '{Oi|Olá}, {nome}! Tudo bem? 🎧\nVi que você quer conhecer o Solyn. O seu celular é Android?', serve: 'android,samsung,galaxy,motorola,moto,xiaomi,redmi,realme', naoserve: 'iphone,ios,apple',
    avisoNao: 'Que pena, {nome}. O Solyn funciona só em Android, então não quero te vender algo que não vai abrir no seu celular. Se um dia trocar de aparelho, me chama aqui!',
    mostra: 'Boa, no Android funciona.\n\nO Solyn olha a hora do dia e já sugere o som: você toca no estilo e a música começa. Se quiser outra coisa, é só buscar pelo nome.',
    oferta: 'O Solyn custa R$ 19,90, uma vez só. Sem mensalidade.\n\nQuer que eu te mande o link do Pix?',
    link: 'Prontinho, {nome}! É só pagar por aqui:\n{link}\n\nO total fica R$ 20,89, porque o sistema de pagamento soma R$ 0,99 de taxa. Coloque o seu e-mail certo, tá?' }) },
  ids.colmeia && { nome: 'X1 do Colmeia', gatilho: 'palavra', palavras: 'colmeia,multilogin,multi login', passos: fluxo({ produto_id: ids.colmeia, etapa: ids.etapa, video: ids.videoColmeia,
    aberta: '{Oi|Olá}, {nome}! Tudo bem? 🐝\nVi que você quer conhecer o Colmeia. Você usa computador com Windows?', serve: 'windows,pc,notebook,computador', naoserve: 'mac,macbook,linux,celular,iphone',
    avisoNao: 'Que pena, {nome}. O Colmeia funciona só em computador com Windows, então não quero te vender algo que não vai abrir aí. Se um dia tiver um, me chama aqui!',
    mostra: 'Boa, no Windows funciona.\n\nO Colmeia abre várias contas ao mesmo tempo, cada uma no seu próprio perfil. Você não precisa sair de uma para entrar na outra.',
    oferta: 'O Colmeia custa R$ 29,90, uma vez só. Sem mensalidade.\n\nQuer que eu te mande o link do Pix?',
    link: 'Prontinho, {nome}! É só pagar por aqui:\n{link}\n\nO total fica R$ 30,89, porque o sistema de pagamento soma R$ 0,99 de taxa. Coloque o seu e-mail certo, tá?' }) },
].filter(Boolean);

export const respostas = [
  ['1. Pagamento recebido', 'Pagamento confirmado, {nome}! Obrigado pela confiança. Já vou te mandar o acesso e o passo a passo.'],
  ['2. Ainda não caiu', '{nome}, ainda não apareceu aqui. Consegue me mandar o comprovante, por favor? Assim eu confiro mais rápido.'],
  ['3. Pedir e-mail', 'Para eu te mandar o acesso, qual é o seu melhor e-mail?'],
  ['4. Achou caro', 'Entendo, {nome}. É um pagamento só, sem mensalidade, e você tem 7 dias para testar. Se não gostar, eu devolvo o seu dinheiro.'],
  ['5. Vou pensar', 'Claro, pensa com calma! Ficou alguma dúvida que eu possa te responder agora?'],
  ['6. É seguro?', 'O pagamento é por Pix, numa página de pagamento própria, e você tem 7 dias para desistir e receber o valor de volta.'],
  ['7. Garantia', 'Você tem 7 dias, contados do dia em que receber, para testar. Se não gostar, é só me avisar aqui que eu devolvo o seu dinheiro.'],
  ['8. Como foi?', 'Oi, {nome}! Conseguiu instalar tudo certinho? Se travou em alguma parte, me fala que eu te ajudo.'],
  ['Solyn: instalar', 'O Solyn não fica na Play Store, então o Android vai pedir a sua permissão para instalar. Abra o arquivo, toque em permitir e depois em instalar. Funciona do Android 8 em diante.'],
  ['Solyn: internet', 'Para buscar e ouvir as músicas online, precisa de internet. As que já estão guardadas no seu celular tocam sem internet.'],
  ['Solyn: músicas', 'Não dá para prometer todas, {nome}. As músicas pela internet vêm do YouTube, e algumas podem não estar disponíveis no Brasil. Qual você queria ouvir?'],
  ['Colmeia: bloqueio', 'Vou ser sincero com você: o Colmeia não garante que uma conta não seja bloqueada, porque cada site tem as suas regras. O que ele faz é organizar e separar as suas contas.'],
  ['Colmeia: proxy', 'O proxy não vem junto. Você usa o que já tem e pode escolher um diferente para cada perfil. Sem proxy ele também funciona, com a sua internet.'],
  ['Colmeia: celular e Mac', 'Hoje o Colmeia funciona só em computador com Windows. No Mac e no celular ainda não.'],
];

export function instalar(db) {
  const id = (s, ...a) => db.prepare(s).get(...a)?.id ?? null, video = (n) => { const l = db.prepare('SELECT link FROM criativos WHERE nome=?').get(n)?.link?.split('/').pop() ?? n; const a = l && db.prepare("SELECT id FROM arquivos WHERE id=? AND mime='video/mp4' AND tamanho<=15000000").get(l); return a?.id ?? null; };
  const ids = { solyn: id("SELECT id FROM produtos WHERE nome LIKE 'Solyn%' AND pag_oferta IS NOT NULL"), colmeia: id("SELECT id FROM produtos WHERE nome LIKE 'Colmeia%' AND pag_oferta IS NOT NULL"), etapa: (n) => id('SELECT id FROM etapas WHERE nome=?', n), videoSolyn: video(process.env.VIDEO_SOLYN ?? ''), videoColmeia: video(process.env.VIDEO_COLMEIA ?? '') };
  let f = 0, r = 0;
  for (const x of fluxos(ids)) if (!id('SELECT id FROM fluxos WHERE nome=?', x.nome)) { db.prepare('INSERT INTO fluxos(nome,gatilho,palavras,ativo,uma_vez,passos) VALUES(?,?,?,0,1,?)').run(x.nome, x.gatilho, x.palavras, JSON.stringify(x.passos)); f++; }
  for (const [a, t] of respostas) if (!id('SELECT id FROM respostas WHERE atalho=?', a)) { db.prepare('INSERT INTO respostas(atalho,texto) VALUES(?,?)').run(a, t); r++; }
  return { fluxos: f, respostas: r };
}
if (process.argv[1] === fileURLToPath(import.meta.url)) { const db = new DatabaseSync(process.env.SKALA_DB || join(dirname(fileURLToPath(import.meta.url)), 'data', 'skaladata.db')); db.exec('PRAGMA busy_timeout=4000;PRAGMA foreign_keys=ON'); console.log(instalar(db)); db.close(); }
