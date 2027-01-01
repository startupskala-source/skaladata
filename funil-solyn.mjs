// Funil do Solyn, montado a partir das críticas de um comprador desconfiado (o "Cauê").
// Regra: onde a crítica é um limite real do app, a resposta admite. Nada aqui promete o que o Solyn não faz.
const diz = (id, texto) => ({ id, tipo: 'mensagem', texto, antes: 3 }), pergunta = (id, texto, limite, semresposta) => ({ id, tipo: 'pergunta', texto, limite, semresposta, antes: 4 });
const se = (id, palavras, entao, senao) => ({ id, tipo: 'condicao', palavras, entao, senao }), pessoa = (id) => ({ id, tipo: 'humano' }), vai = (id, para) => se(id, '', para, para);

const IPHONE = 'iphone,ifone,aifone,iphon,ios,apple,ipad', ANDROID = 'sim,android,samsung,galaxy,samsumg,sansung,motorola,moto,xiaomi,xiaome,xaomi,chaomi,xiumi,redmi,poco,realme,infinix,tecno,oppo,honor,huawei,nokia,positivo,multilaser,lg,asus,isso,uso,tenho,claro,e sim,s';
const PIX = 'Quer que eu gere o seu Pix?', PESSOA = 'atendente,humano,falar com alguem,pessoa de verdade,robo', DEPOIS = 'depois,pensar,vou ver,mais tarde,amanha,agora nao,sem dinheiro,sem grana,quando eu receber,quando receber,dia 5,dia 10,semana que vem,mes que vem,outro dia';

// [id, palavras, o que o Cauê pensa, resposta]. A ordem importa: a primeira que bater responde.
export const objecoes = [
  ['aberto', 'opentune,open tune,codigo aberto,codigo fonte,open source', 'Isso é um app grátis com outro nome', 'Boa, você pesquisou! 👏 É isso mesmo: o Solyn foi feito a partir do *OpenTune*, que é software livre e gratuito.\n\nOs *R$ 19,90* são pelo Solyn pronto: a sugestão para cada hora do dia, o instalador, o passo a passo e a minha ajuda por aqui. E você pode pedir o código-fonte quando quiser.\n\n' + PIX],
  ['seguro', 'golpe,virus,seguro,segura,confiavel,confiar,confianca,medo,play store,playstore,play protect,fraude,fake,enganar,enganacao,desconfiado,hackear,perigoso', 'Um APK pelo WhatsApp? Tem cara de golpe', 'Você está certo em desconfiar, eu também perguntaria 👍 Vou ser direto:\n\n📲 O Solyn *não fica na Play Store*. Por isso o Android mostra um aviso antes de instalar.\n🛡️ Se o *Play Protect* oferecer uma verificação do arquivo, pode aceitar.\n💰 O pagamento é por Pix, pelo *Mercado Pago*.\n↩️ Não gostou? Você tem *7 dias* para pedir o dinheiro de volta.\n\nSe isso te deixou mais tranquilo, quer que eu gere o seu Pix?'],
  ['gratis', 'spotify,deezer,youtube,you tube,yt,premium,de graca,gratis,gratuito,ja tenho app,ja uso outro', 'Já tenho Spotify e YouTube', 'Justo! Se o que você usa hoje já te atende, pode ficar com ele, sem problema 😄\n\nO *Solyn* é para quem não quer ficar escolhendo: você abre, ele *sugere o som daquela hora* e toca com um toque. E você paga *uma vez só*, sem assinatura.\n\nVocê testa por *7 dias* e, se não gostar, eu devolvo o valor. ' + PIX],
  ['anuncio', 'anuncio,anuncios,propaganda,propagandas,comercial', 'Vai ter propaganda no meio', 'O Solyn *não coloca anúncios* no app 🙌\n\n' + PIX],
  ['fundo', 'tela apagada,tela desligada,tela bloqueada,segundo plano,bloqueado,minimizado,apagar a tela,desligar a tela,fechar o app,usando outro app,bluetooth', 'Aposto que para quando apaga a tela', 'Continua tocando 👍 Você pode apagar a tela ou abrir outro app, e a música segue.\n\n🌙 E tem *temporizador*: você escolhe a hora e a música para sozinha, bom para dormir.\n\n' + PIX],
  ['internet', 'internet,offline,off line,wifi,wi fi,gasta dados,dados moveis,pacote de dados,4g,5g,baixar musica,baixar as musicas,sem sinal', 'E sem internet?', 'Para buscar e ouvir as músicas online, *precisa de internet* 📶\n\nAs músicas que *já estão guardadas no seu celular* tocam sem internet.\n\nSe isso resolve para você, quer que eu gere o seu Pix?'],
  ['vitalicio', 'mensalidade,mensal,assinatura,por mes,todo mes,vitalicio,para sempre,pra sempre,renovar,renovacao,parar de funcionar,sair do ar,deixar de funcionar', 'Vitalício até quando?', 'Não tem mensalidade: você paga *uma vez só* e continua usando ✅\n\nAgora, a parte sincera: as músicas online vêm do *YouTube*, que é de outra empresa. Se ele mudar alguma coisa, o Solyn pode precisar de uma *atualização* para voltar a tocar.\n\n' + PIX],
  ['conta', 'login,cadastro,criar conta,senha,meus dados,gmail,minha conta', 'Vai querer os meus dados', 'Você pode usar *sem conta* 👍\n\nÀs vezes o YouTube pede um login para liberar a música. Quando isso acontece, o app abre a tela para você entrar.\n\n' + PIX],
  ['instalar', 'instalar,instala,instalo,instalacao,dificil,complicado,complicada,nao sei mexer,versao,recebo,vou receber o,entrega,como baixa,como baixo', 'Vou me enrolar para instalar', 'É simples, e eu te acompanho 📲\n\n1️⃣ O pagamento cai e você recebe o *arquivo* e o *passo a passo* aqui mesmo.\n2️⃣ O Android pede a sua permissão para instalar.\n3️⃣ Abriu, é só tocar no estilo.\n\nFunciona do *Android 8* em diante. Se travar, me chama aqui que eu te ajudo.\n\n' + PIX],
  ['garantia', 'garantia,devolve,devolver,devolucao,reembolso,nao gostar,arrepender,dinheiro de volta,estorno', 'E se eu não gostar?', 'Você tem *7 dias*, contados do dia em que receber, para testar 🛡️\n\nNão gostou? Me avisa aqui e eu devolvo o seu dinheiro.\n\n' + PIX],
  ['cartao', 'cartao,credito,debito,boleto,parcela,parcelar,parcelado,dividir,paypal', 'Só Pix?', 'Por enquanto é *só no Pix*, à vista: *R$ 19,90*, uma vez só.\n\nO código vale por *24 horas*, então dá para pagar com calma. ' + PIX],
  ['caro', 'caro,ta cara,muito cara,salgado,desconto,abaixa,baixar o preco,mais barato,promocao,cupom,nao vale', 'Pagar por app de música?', 'Entendo! Vamos fazer a conta juntos 💰\n\nSão *R$ 19,90 uma vez só*. Dividindo por um ano, dá menos de *R$ 1,70 por mês*. Depois disso, você não paga mais nada.\n\nE se não gostar em *7 dias*, eu devolvo o valor. ' + PIX],
  ['preco', 'quanto,valor,preco,custa,custo,qnt,qto', 'Quanto é?', '🎧 *Solyn por R$ 19,90*\n✅ *Uma vez só*, sem mensalidade\n🛡️ *7 dias* para pedir o dinheiro de volta\n📱 Só para *Android*, da versão 8 em diante\n\n' + PIX],
  ['faz', 'como funciona,o que faz,o que e,oque e,como e,como assim,explica,me fala mais,saber mais,diferenca,diferente,vantagem,pra que serve,para que serve,funciona', 'O que ele tem de especial?', 'Ele olha a *hora do dia* e já sugere o som 🕐\n\n🙏 *Gospel*, para louvor\n💻 *Trabalho*, para focar\n🏃 *Corrida*, para treinar\n🎷 *Jazz*, para desacelerar\n\nTocou no estilo, a música começa. Quer outra coisa? É só *buscar pelo nome*.\n\n' + PIX],
];
const MUSICA = 'musica,musicas,artista,cantor,cantora,banda,playlist,catalogo,sertanejo,funk,pagode,samba,forro,piseiro,rock,rap,trap,mpb,reggae,eletronica,pop,infantil,louvores,hinos,letra,letras';
const COMPRA = 'sim,quero,pode,claro,ok,manda,mande,bora,aceito,certo,isso,pix,comprar,gostei,fechado,fechou,faz sentido,resolve,tranquilo,vamos,gera,gere,beleza,blz,top,show,s,ss,dale,partiu,vou querer';

export function funilSolyn({ produto_id, etapa, video, audios = {} }) {
  const et = (id, n) => { const e = etapa(n); return e ? [{ id, tipo: 'etapa', etapa_id: e }] : []; };
  // Com áudio na Biblioteca: ele entra no lugar do texto (ou antes de uma pergunta curta). Sem áudio: vai o texto.
  const som = (id, k = id) => (audios[k] ? [{ id, tipo: 'item', ref: audios[k].ref, antes: 5 }, { id: `ouvir_${id}`, tipo: 'espera', segundos: audios[k].segundos }] : null);
  const conta = (id, texto) => som(id) ?? [diz(id, texto)];
  const passos = [
    ...et('e1', 'Em conversa'),
    ...(som('som_abre', 'abre') ?? []), pergunta('abre', audios.abre ? 'O seu celular é *Android*? 📱' : '{Oi|Olá}, *{nome}*! Tudo bem? 🎧\n\nQue bom que você quer conhecer o *Solyn*. Antes de tudo: o seu celular é *Android*?', 720, 'fim'),
    se('a1', IPHONE, 'naoserve'), se('a2', 'golpe,virus,seguro,quanto,valor,preco,custa,como funciona,o que e,gratis,spotify', 'rota'), se('a3', 'nao', 'qualcel'), se('a4', ANDROID, 'quando', 'rota'),
    pergunta('qualcel', 'Qual é o seu celular? Me fala a marca que eu te digo se funciona 📱', 1440, 'fim'), se('a5', IPHONE, 'naoserve'), se('a6', ANDROID, 'quando', 'chama'),

    pergunta('quando', 'Boa, *no Android funciona*! 🙌\n\nMe conta uma coisa: quando você mais ouve música?\n\n1️⃣ Trabalhando ou estudando\n2️⃣ Treinando ou correndo\n3️⃣ Em momentos de louvor\n4️⃣ Para relaxar', 1440, 'retoma'),
    se('q0', 'golpe,virus,seguro,quanto,preco,custa,spotify,gratis', 'rota'),
    se('q1', '1,trabalho,trabalhando,trabalhar,estudo,estudando,estudar,servico', 'm1'), se('q2', '2,treino,treinando,treinar,academia,correr,correndo,corrida,caminhada', 'm2'), se('q3', '3,louvor,louvores,gospel,igreja,oracao,adoracao,hinos', 'm3'), se('q4', '4,relaxar,relaxando,dormir,descansar,jazz,casa', 'm4', 'm5'),
    ...conta('m1', 'Então esse é para você 💻\n\nToque em *Trabalho* e a música começa, sem perder tempo montando playlist. É só dar o play e focar.'), vai('v1', 'mostra'),
    ...conta('m2', 'Então esse é para você 🏃\n\nToque em *Corrida* e a música começa. Guarda o celular no bolso e vai: ela continua com a tela apagada.'), vai('v2', 'mostra'),
    ...conta('m3', 'Então esse é para você 🙏\n\nToque em *Gospel* e o louvor começa. De manhã, o Solyn já pode te receber com uma sugestão assim.'), vai('v3', 'mostra'),
    ...conta('m4', 'Então esse é para você 🌙\n\nToque em *Jazz* para desacelerar e ligue o *temporizador*: a música para sozinha na hora que você escolher.'), vai('v4', 'mostra'),
    ...conta('m5', 'Legal! O Solyn acompanha o seu dia 🕐\n\nEle olha a *hora* e já sugere o som. Tocou, a música começa. Quer outra coisa? É só *buscar pelo nome*.'),
    ...(video ? [{ id: 'mostra', tipo: 'midia', arquivo_id: video, texto: '', antes: 4 }, { id: 't1', tipo: 'espera', segundos: 25 }] : [{ id: 'mostra', tipo: 'espera', segundos: 4 }]),
    ...(som('som_depoimento', 'depoimento') ?? []),
    ...et('e2', 'Oferta enviada'), ...(som('som_oferta', 'oferta') ?? []),
    pergunta('oferta', '🎧 *Solyn por R$ 19,90*\n\n✅ Você paga *uma vez só*, sem mensalidade\n📲 Recebe o app e o passo a passo *aqui na conversa*\n🛡️ Tem *7 dias* para testar e pedir o dinheiro de volta\n\nQuer que eu gere o seu Pix?', 1440, 'retoma'),

    // Toda resposta passa por aqui: objeção primeiro, depois "não", depois a compra. O que ninguém entendeu vai para uma pessoa.
    se('rota', PESSOA, 'chama'), se('r1', IPHONE, 'naoserve'),
    ...objecoes.map(([id, palavras]) => se(`r_${id}`, palavras, id)),
    se('r2', MUSICA, 'musica'), se('r3', DEPOIS, 'depois'),
    se('r4', 'pode mandar,pode gerar,manda o pix,gera o pix,manda ai', 'pagar'), se('r5', 'nao,n,nem,deixa', 'motivo'), se('r6', COMPRA, 'pagar', 'chama'),

    ...objecoes.flatMap(([id, , , texto]) => [...(som(id) ? [...som(id), pergunta(`${id}_p`, 'Se isso te deixou mais tranquilo, quer que eu gere o seu Pix?', 1440, 'retoma')] : [pergunta(id, texto, 1440, 'retoma')]), vai(`v_${id}`, 'rota')]),
    pergunta('musica', 'Você *busca pelo nome* e toca 🎵\n\nSó não vou te prometer *todas*: elas vêm do YouTube, e algumas podem não estar disponíveis no Brasil.\n\nMe fala *uma música que não pode faltar* que eu confiro para você antes de pagar?', 1440, 'retoma'), diz('musica2', 'Boa escolha! 🎵 Vou te passar para o nosso *suporte*, que confere essa música no app e te responde aqui mesmo 🔎'), pessoa('p1'),
    pergunta('motivo', 'Sem problema, *{nome}*! Me ajuda só com uma coisa: o que te segurou?\n\n1️⃣ O valor\n2️⃣ Medo de ser golpe\n3️⃣ Já uso outro app\n4️⃣ Não é para mim', 1440, 'fim'),
    se('n1', '1,valor,o valor,preco,dinheiro', 'caro'), se('n2', '2', 'seguro'), se('n3', '3', 'gratis'), se('n4', '4,nao,nenhum,nada,nao e para mim,nao quero', 'tchau', 'rota'),
    diz('depois', 'Claro, sem pressa! 🧡 Quando quiser, é só me chamar aqui que a gente continua.'), { id: 'f1', tipo: 'fim' },
    diz('tchau', 'Tudo certo, *{nome}*! Obrigado pela sinceridade 🙏 Se um dia mudar de ideia, é só me chamar.'), { id: 'f2', tipo: 'fim' },
    pergunta('retoma', 'Oi, *{nome}*! 👋 Ficou alguma dúvida sobre o *Solyn*?\n\nPode perguntar sem medo, até as perguntas difíceis 😄', 1440, 'fim'), vai('v5', 'rota'),

    // Se na hora do e-mail a pessoa fizer uma pergunta, ela é respondida e volta para o Pix.
    { id: 'pagar', tipo: 'cobrar', produto_id, desvios: [[DEPOIS + ',nao tenho dinheiro,nao tenho grana', 'depois'], [PESSOA + ',nao tenho,sem email,sem e mail,nao uso email', 'chama'], ...objecoes.map(([id, palavras]) => [palavras, id]), ['nao,n,nem,deixa', 'motivo']], texto: 'Prontinho, *{nome}*! 🧡\nO seu Solyn já está separado. Lembrando: ele é só para *Android*, da versão 8 em diante.\n\n{link}' },
    ...et('e3', 'Aguardando pagamento'),
    pergunta('pagou', 'Qualquer dúvida na hora de pagar, é só me chamar aqui 💬', 60, 'lembra'), se('g1', 'ok,ta,ta bom,beleza,blz,certo,obrigado,obrigada,valeu,vou pagar,ja vou,sim,show', 'combinado', 'confere'),
    pergunta('combinado', 'Combinado! 🧡 Assim que o pagamento cair, eu te aviso aqui.', 60, 'lembra'), diz('confere', 'Recebi! 🔎 Vou te passar para o nosso *suporte* conferir. É só aguardar aqui mesmo, que já te respondem.'), pessoa('p2'),
    pergunta('lembra', 'Oi, *{nome}*! 👋 Conseguiu pagar?\n\nSe travou em alguma parte, me fala que eu te ajudo.', 1200, 'ultima'), diz('confere2', 'Certo! 🙋 Vou te passar para o nosso *suporte* conferir. É só aguardar aqui mesmo, que já te respondem.'), pessoa('p3'),
    diz('ultima', 'Oi, *{nome}*! O seu Pix vale por *24 horas* ⏰ Se passar, é só me chamar que eu gero outro.\n\n🛡️ Você tem *7 dias* para testar e pode pedir o dinheiro de volta.\n\nNão vou mais te lembrar, mas pode me chamar quando quiser 🧡'), { id: 'f3', tipo: 'fim' },
    diz('naoserve', 'Que pena, *{nome}*! O Solyn funciona *só em Android*, e eu não quero te vender algo que não vai abrir no seu celular.\n\nSe um dia trocar de aparelho, me chama aqui 🧡'), { id: 'f4', tipo: 'fim' },
    diz('chama', 'Boa! Essa eu prefiro que o nosso *suporte* te responda direitinho 🙋\n\nJá estou te passando para lá. É só aguardar aqui mesmo 🧡'), pessoa('p4'),
    { id: 'fim', tipo: 'fim' },
  ];
  return passos;
}
