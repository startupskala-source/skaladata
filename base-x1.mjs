// Base de venda no x1: um fluxo por produto e as respostas rápidas. Tudo entra desligado.
// Uso: node base-x1.mjs   (não repete o que já existe com o mesmo nome)
import { DatabaseSync } from 'node:sqlite';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { funilSolyn } from './funil-solyn.mjs';
import { SUPORTE } from './motor.mjs';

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
    pergunta('retoma', 'Oi, {nome}! Ficou alguma dúvida? Se quiser, eu gero o seu Pix agora.', 1440, 'fim'),
    se('c7', 'nao,caro,depois,pensar', 'objecao'), se('c8', SIM, 'pagar', 'duvida'),
    { id: 'pagar', tipo: 'cobrar', produto_id: p.produto_id, texto: p.link },
    ...et('e3', 'Aguardando pagamento'),
    pergunta('pagou', 'Qualquer dúvida na hora de pagar, é só me chamar aqui 💬', 60, 'lembra'),
    diz('confere', 'Recebi! 🔎 Vou te passar para o nosso *suporte* conferir o pagamento. É só aguardar aqui mesmo, que já te respondem.'), pessoa('p1'),
    pergunta('lembra', 'Oi, *{nome}*! 👋 Conseguiu pagar?\n\nSe travou em alguma parte, me fala que eu te ajudo.', 1440, 'ultima'),
    diz('confere2', 'Certo! 🙋 Vou te passar para o nosso *suporte* conferir. É só aguardar aqui mesmo, que já te respondem.'), pessoa('p2'),
    diz('ultima', 'Oi, *{nome}*! O seu Pix vale por *24 horas* ⏰ Se passar, é só me chamar que eu gero outro.\n\n🛡️ Você tem *7 dias* para testar e pode pedir o dinheiro de volta.\n\nNão vou mais te lembrar, mas pode me chamar quando quiser 🧡'), { id: 'f1', tipo: 'fim' },
    pergunta('objecao', 'Tranquilo, {nome}! Me conta só uma coisa: foi o valor, alguma dúvida ou é melhor ver isso depois?', 1440, 'fim'), diz('objecao2', SUPORTE), pessoa('p3'),
    diz('naoserve', p.avisoNao), { id: 'f2', tipo: 'fim' },
    diz('duvida', 'Boa! Essa eu prefiro que o nosso *suporte* te responda direitinho 🙋\n\nJá estou te passando para lá. É só aguardar aqui mesmo 🧡'), pessoa('p4'),
    { id: 'fim', tipo: 'fim' },
  ];
}

export const fluxos = (ids) => [
  ids.solyn && { nome: 'Funil do Solyn', gatilho: 'palavra', palavras: 'solyn,solym,solin,solim,soline,solyne,solynn,app de música,aplicativo de música', passos: funilSolyn({ produto_id: ids.solyn, etapa: ids.etapa, video: ids.videoSolyn }) },
  ids.colmeia && { nome: 'X1 do Colmeia', gatilho: 'palavra', palavras: 'colmeia,multilogin,multi login', passos: fluxo({ produto_id: ids.colmeia, etapa: ids.etapa, video: ids.videoColmeia,
    aberta: '{Oi|Olá}, {nome}! Tudo bem? 🐝\nVi que você quer conhecer o Colmeia. Você usa computador com Windows?', serve: 'windows,pc,notebook,computador', naoserve: 'mac,macbook,linux,celular,iphone',
    avisoNao: 'Que pena, {nome}. O Colmeia funciona só em computador com Windows, então não quero te vender algo que não vai abrir aí. Se um dia tiver um, me chama aqui!',
    mostra: 'Boa, *no Windows funciona*! 🙌\n\nO *Colmeia* abre *várias contas ao mesmo tempo*, cada uma no seu próprio perfil. Você não precisa sair de uma para entrar na outra.',
    oferta: '🐝 *Colmeia por R$ 29,90*\n✅ Você paga *uma vez só*, sem mensalidade\n🛡️ *7 dias* para testar e pedir o dinheiro de volta\n\nQuer que eu gere o seu Pix?',
    link: 'Prontinho, *{nome}*! 🧡\nO seu pedido já está separado.\n\n{link}' }) },
].filter(Boolean);

// Depois do Pix: manda o arquivo e o passo a passo ali mesmo, na conversa.
// Depois de instalar: espera 3 dias, pergunta o que a pessoa achou e só usa a opinião se ela autorizar.
const posVenda = (nome, tag) => [pergunta('d', `Oi, *{nome}*! 👋 Conseguiu instalar o *${nome}*?\n\nSe travou em alguma parte, me fala que eu te ajudo.`, 2880, 'esp'),
  se('k0', 'nao,erro,travou,travado,ajuda,problema,como,onde', 'p'), se('k1', 'sim,consegui,deu certo,instalei,instalado,instalou,funcionou,funcionando,ja,show,top,perfeito,foi,tudo certo,ok,beleza,blz', 'boa', 'p'), diz('boa', 'Boa! 🎉 Aproveita bastante. Qualquer coisa, é só me chamar aqui.'), espera('esp', 259200),
  pergunta('dep', `Oi, *{nome}*! Já faz uns dias que você está com o *${nome}* 🧡\n\nO que você está achando? Pode ser sincero, por *texto ou áudio*. Isso me ajuda a melhorar.`, 4320, 'f'), se('k2', 'nao funciona,nao funcionou,ruim,pessimo,horrivel,nao gostei,erro,travou,trava,problema,reembolso,devolver,dinheiro de volta,parou', 'ruim'),
  pergunta('aut', 'Obrigado por contar! 🙏\n\nPosso mostrar a sua opinião para outras pessoas, *com o seu primeiro nome*?\n\n1️⃣ Pode\n2️⃣ Prefiro que não', 2880, 'f'), se('k3', '2,nao,prefiro', 'naoaut'), se('k4', '1,sim,pode,claro,ok,autorizo,com certeza,beleza,blz', 'autoriza', 'p'),
  ...(tag ? [{ id: 'autoriza', tipo: 'etiqueta', etiqueta_id: tag }, diz('valeu', 'Valeu demais! 🧡')] : [diz('autoriza', 'Valeu demais! 🧡')]), pessoa('p5'), diz('naoaut', 'Sem problema, fica só entre a gente 😉 Obrigado!'), { id: 'f6', tipo: 'fim' }, diz('ruim', 'Obrigado por falar 🙏 Quero resolver isso com você. Vou te passar para o nosso *suporte* agora. É só aguardar aqui mesmo.'), pessoa('p6'), diz('p', SUPORTE), pessoa('p7'), { id: 'f', tipo: 'fim' }];
export const entregas = (ids) => [
  ids.solyn && ids.arqSolyn && { nome: 'Entrega do Solyn', gatilho: 'venda', palavras: String(ids.solyn), passos: [diz('a', '🎉 *Pagamento confirmado, {nome}!*\n\nObrigado pela confiança! 🧡\nJá estou te mandando o *Solyn* aqui embaixo 👇'), { id: 'b', tipo: 'midia', arquivo_id: ids.arqSolyn, texto: '' },
    diz('c', '📲 *Para instalar no Android:*\n\n1️⃣ Toque no arquivo *Solyn.apk* aqui em cima.\n2️⃣ O celular vai pedir permissão para instalar. Toque em *Configurações*, ligue a permissão e volte.\n3️⃣ Toque em *Instalar* e depois em *Abrir*.\n\nℹ️ O Solyn não fica na Play Store, então o Android pode mostrar um aviso antes. É normal.'), espera('t', 1800), ...posVenda('Solyn', ids.tagDepoimento)] },
  ids.colmeia && ids.arqColmeia && { nome: 'Entrega do Colmeia', gatilho: 'venda', palavras: String(ids.colmeia), passos: [diz('a', '🎉 *Pagamento confirmado, {nome}!*\n\nObrigado pela confiança! 🧡\nJá estou te mandando o *Colmeia* aqui embaixo 👇'), { id: 'b', tipo: 'midia', arquivo_id: ids.arqColmeia, texto: '' },
    diz('c', '💻 *Para instalar no computador com Windows:*\n\n1️⃣ Abra esta conversa *no computador* e baixe o arquivo aqui de cima.\n2️⃣ Abra o arquivo. O Windows pode avisar que protegeu o computador, porque o programa ainda não tem assinatura digital. Clique em *Mais informações* e depois em *Executar assim mesmo*.\n3️⃣ Siga a instalação e abra o Colmeia.\n\n⏳ Na primeira vez ele leva alguns minutos para preparar o navegador.'), espera('t', 1800), ...posVenda('Colmeia', ids.tagDepoimento)] },
].filter(Boolean);

export const respostas = [
  ['1. Pagamento recebido', 'Pagamento confirmado, {nome}! Obrigado pela confiança. Já vou te mandar o acesso e o passo a passo.'],
  ['2. Ainda não caiu', '{nome}, ainda não apareceu aqui. Consegue me mandar o comprovante, por favor? Assim eu confiro mais rápido.'],
  ['3. Pedir e-mail', 'Para eu te mandar o acesso, qual é o seu melhor e-mail?'],
  ['4. Achou caro', 'Entendo, {nome}. É um pagamento só, sem mensalidade, e você tem 7 dias para testar. Se não gostar, eu devolvo o seu dinheiro.'],
  ['5. Vou pensar', 'Claro, pensa com calma! Ficou alguma dúvida que eu possa te responder agora?'],
  ['6. É seguro?', 'O pagamento é por Pix, pelo Mercado Pago, e você tem 7 dias para desistir e receber o valor de volta.'],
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
  if (!id("SELECT id FROM etiquetas WHERE nome='Depoimento autorizado'")) db.prepare("INSERT INTO etiquetas(nome,cor) VALUES('Depoimento autorizado','#ff8a2b')").run();
  const ids = { tagDepoimento: id("SELECT id FROM etiquetas WHERE nome='Depoimento autorizado'"), solyn: id("SELECT id FROM produtos WHERE nome LIKE 'Solyn%'"), colmeia: id("SELECT id FROM produtos WHERE nome LIKE 'Colmeia%'"), etapa: (n) => id('SELECT id FROM etapas WHERE nome=?', n), arqSolyn: id("SELECT e.arquivo_id id FROM produtos p JOIN entregaveis e ON e.id=p.entregavel_id WHERE p.nome LIKE 'Solyn%'"), arqColmeia: id("SELECT e.arquivo_id id FROM produtos p JOIN entregaveis e ON e.id=p.entregavel_id WHERE p.nome LIKE 'Colmeia%'"), videoSolyn: video(process.env.VIDEO_SOLYN ?? ''), videoColmeia: video(process.env.VIDEO_COLMEIA ?? '') };
  let f = 0, r = 0;
  for (const x of [...fluxos(ids), ...entregas(ids)]) if (!id('SELECT id FROM fluxos WHERE nome=?', x.nome)) { db.prepare('INSERT INTO fluxos(nome,gatilho,palavras,ativo,uma_vez,passos) VALUES(?,?,?,0,1,?)').run(x.nome, x.gatilho, x.palavras, JSON.stringify(x.passos)); f++; }
  for (const [a, t] of respostas) if (!id('SELECT id FROM respostas WHERE atalho=?', a)) { db.prepare('INSERT INTO respostas(atalho,texto) VALUES(?,?)').run(a, t); r++; }
  return { fluxos: f, respostas: r };
}
if (process.argv[1] === fileURLToPath(import.meta.url)) { const db = new DatabaseSync(process.env.SKALA_DB || join(dirname(fileURLToPath(import.meta.url)), 'data', 'skaladata.db')); db.exec('PRAGMA busy_timeout=4000;PRAGMA foreign_keys=ON'); console.log(instalar(db)); db.close(); }
