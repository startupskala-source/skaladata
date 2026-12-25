// Modelos de automação. Cada um pergunta o básico e monta um fluxo desligado, para a pessoa revisar.
const SIM = 'sim,quero,pode,claro,ok,manda,bora,aceito,certo,isso', NAO_SEI = 'Obrigado por responder! Vou conferir e já falo com você.';
const preencher = (d, ks) => { if (ks.some((k) => !String(d[k] ?? '').trim())) throw new Error('Preencha todos os campos'); };
// Troca os nomes "@passo" pelos códigos internos e descarta o que não se aplica.
function ligar(passos) {
  const ids = {}, l = passos.flat(3).filter(Boolean).map((p) => { const id = Math.random().toString(36).slice(2, 9); if (p.k) ids['@' + p.k] = id; return { ...p, id }; });
  return l.map(({ k, ...p }) => { for (const c of ['entao', 'senao', 'semresposta']) if (p[c]) { if (!ids[p[c]]) throw new Error(`Modelo com destino inexistente: ${p[c]}`); p[c] = ids[p[c]]; } return p; });
}
const diz = (texto, k) => ({ k, tipo: 'mensagem', texto }), pergunta = (texto, o = {}) => ({ tipo: 'pergunta', texto, ...o }), se = (palavras, entao, senao) => ({ tipo: 'condicao', palavras, entao, senao }), pessoa = { tipo: 'humano' };
// Olha o "não" primeiro: "não quero" também tem a palavra "quero".
const simOuNao = (sim, nao, mais = '') => [se('não,errado,nunca', nao), se(SIM + mais, sim, nao)];
const etapa = (c, n) => { const id = c.etapa(n); return id && { tipo: 'etapa', etapa_id: id }; }, venda = (c, n) => { const id = c.produto(n); return id && { tipo: 'venda', produto_id: id }; };
const cobrar = (oque) => [
  pergunta('Quando pagar, me manda o comprovante aqui, por favor.', { limite: 120, semresposta: '@lembrar' }), diz('Recebi! Vou conferir se o valor entrou e já te respondo.'), pessoa,
  pergunta(`Oi, {nome}! Conseguiu fazer o pagamento de ${oque}? Se travou em alguma parte, me fala que eu te ajudo.`, { k: 'lembrar', limite: 1440, semresposta: '@parou' }), diz(NAO_SEI), pessoa];
const abertura = (d) => [
  pergunta(`{Oi|Olá}, {nome}! Tudo bem?\nVi que você se interessou por ${d.produto}. Me conta: o que você quer resolver hoje?`), { tipo: 'espera', segundos: 4 },
  pergunta(`Entendi. ${d.produto} serve para isso: ${d.beneficio}\n\nPosso te mostrar como funciona e o valor?`, { limite: 240, semresposta: '@parou' }), simOuNao('@oferta', '@duvida', ',valor,preço,quanto')];
const saida = [diz('Sem problema. Vou chamar uma pessoa para tirar sua dúvida.', 'duvida'), pessoa, { k: 'parou', tipo: 'fim' }];
const PROD = [['produto', 'Produto'], ['beneficio', 'O que ele resolve, em uma frase'], ['preco', 'Preço, como aparece para o cliente (ex.: Kz 15.000)']], PAGAR = ['pagamento', 'Como pagar (número do Express, IBAN, Pix ou link)', 'area', 3];

export const MODELOS = [
  { id: 'menu', icone: 'conversa', nome: 'Boas-vindas com menu', sobre: 'Recebe quem chega, mostra três opções e leva para a pessoa certa.', gatilho: 'primeira',
    campos: [['empresa', 'Nome da sua empresa'], ['sobre', 'O que você vende e os preços', 'area', 4], ['horario', 'Horário de atendimento (ex.: segunda a sexta, das 8h às 18h)']],
    montar(d, c) { preencher(d, ['empresa', 'sobre', 'horario']); return { nome: `Boas-vindas: ${d.empresa}`, passos: ligar([
      pergunta(`{Oi|Olá}, {nome}! Aqui é da ${d.empresa}.\nMe manda o número do que você precisa:\n\n1 - Conhecer e ver preços\n2 - Já comprei e preciso de ajuda\n3 - Falar com uma pessoa`, { limite: 60, semresposta: '@parou' }),
      se('1,um,preço,preços,valor,comprar,conhecer,quanto', '@precos'), se('2,dois,ajuda,problema,comprei', '@ajuda'),
      diz(`Certo! Vou chamar uma pessoa.\nNosso atendimento: ${d.horario}.`), pessoa,
      diz(d.sobre, 'precos'), etapa(c, 'Em conversa'), pergunta('Qual deles combina mais com você?', { limite: 240, semresposta: '@parou' }), diz('Boa escolha! Vou chamar alguém para fechar com você.'), pessoa,
      pergunta('Me conta o que aconteceu, com o máximo de detalhe que puder.', { k: 'ajuda', limite: 240, semresposta: '@parou' }), diz(`Anotado. Uma pessoa vai ver isso.\nNosso atendimento: ${d.horario}.`), pessoa, { k: 'parou', tipo: 'fim' }]) }; } },
  { id: 'antes', icone: 'carteira', nome: 'Paga e depois recebe', sobre: 'Conversa, mostra a oferta, cobra e lembra quem não pagou.', gatilho: 'primeira', campos: [...PROD, PAGAR],
    montar(d, c) { preencher(d, ['produto', 'beneficio', 'preco', 'pagamento']); return { nome: `Paga e recebe: ${d.produto}`, passos: ligar([etapa(c, 'Em conversa'), abertura(d),
      diz(`O valor é ${d.preco}, pagamento único.\n\nPara pagar:\n${d.pagamento}\n\nAssim que o valor cair, eu libero o seu acesso.`, 'oferta'), venda(c, d.produto), etapa(c, 'Aguardando pagamento'), cobrar(d.produto), saida]) }; } },
  { id: 'depois', icone: 'entrega', nome: 'Recebe e depois paga', sobre: 'Entrega o produto digital primeiro e cobra depois, com lembrete.', gatilho: 'primeira', campos: [...PROD, ['entrega', 'Link do produto'], PAGAR],
    montar(d, c) { preencher(d, ['produto', 'beneficio', 'preco', 'entrega', 'pagamento']); return { nome: `Recebe e paga: ${d.produto}`, passos: ligar([etapa(c, 'Em conversa'), abertura(d),
      diz(`Combinado! Aqui está o seu acesso:\n${d.entrega}\n\nDá uma olhada com calma. O valor é ${d.preco}, pagamento único.`, 'oferta'), venda(c, d.produto), etapa(c, 'Aguardando pagamento'), { tipo: 'espera', segundos: 600 },
      diz(`Conseguiu abrir? Se gostou, é assim que você paga:\n${d.pagamento}`), cobrar(d.produto), saida]) }; } },
  { id: 'fisico', icone: 'venda', nome: 'Produto físico, paga na entrega', sobre: 'Tira o pedido completo, confirma o endereço e passa para a entrega.', gatilho: 'primeira', campos: [...PROD, ['regiao', 'Onde você entrega (ex.: toda Luanda)'], ['prazo', 'Prazo de entrega (ex.: até 2 dias)']],
    montar(d, c) { preencher(d, ['produto', 'beneficio', 'preco', 'regiao', 'prazo']); return { nome: `Paga na entrega: ${d.produto}`, passos: ligar([etapa(c, 'Em conversa'),
      pergunta(`{Oi|Olá}, {nome}! Você viu ${d.produto}, certo?\n${d.beneficio}\n\nCusta ${d.preco} e você só paga quando receber. Entregamos em ${d.regiao}, em ${d.prazo}.\n\nQuer pedir o seu?`, { limite: 240, semresposta: '@parou' }), simOuNao('@pedido', '@duvida'),
      pergunta('Ótimo! Quantas unidades você quer, e em nome de quem?', { k: 'pedido', limite: 240, semresposta: '@parou' }),
      pergunta('Agora me manda o endereço completo, com um ponto de referência.', { k: 'endereco', limite: 240, semresposta: '@parou' }),
      pergunta('Vou entregar em:\n{resposta}\n\nEstá certo?', { limite: 240, semresposta: '@parou' }), simOuNao('@fechado', '@endereco'),
      diz(`Pedido anotado! Chega em ${d.prazo}. Uma pessoa vai confirmar o horário com você. O pagamento de ${d.preco} por unidade é na entrega.`, 'fechado'), venda(c, d.produto), etapa(c, 'Aguardando pagamento'), pessoa, saida]) }; } },
  { id: 'aprovado', icone: 'recibo', nome: 'Pagamento aprovado: entrega e nova oferta', sobre: 'Entrega na hora em que a venda é aprovada e oferece mais um produto, com segunda chance.', gatilho: 'venda', uma_vez: false,
    campos: [['produto_id', 'Quando vender', 'produto'], ['entrega', 'Link do que a pessoa comprou'], ['extra', 'Outro produto para oferecer (opcional)'], ['preco', 'Preço desse outro produto'], ['menor', 'Preço menor, para quem disser não (opcional)'], ['pagamento', 'Como pagar o outro produto', 'area', 3]],
    montar(d, c) { preencher(d, ['entrega', ...(String(d.extra ?? '').trim() ? ['preco', 'pagamento'] : [])]); const x = String(d.extra ?? '').trim(), m = String(d.menor ?? '').trim();
      return { nome: 'Pagamento aprovado: entrega' + (x ? ' e oferta' : ''), palavras: String(d.produto_id ?? ''), passos: ligar([
        diz(`Pagamento confirmado, {nome}! Obrigado.\n\nAqui está o seu acesso:\n${d.entrega}\n\nGuarde esta mensagem.`), ...(x ? [{ tipo: 'espera', segundos: 300 },
          pergunta(`Conseguiu abrir tudo certo?\n\nAproveitando: tenho também ${x}, por ${d.preco}. Quer incluir?`, { limite: 720, semresposta: '@parou' }), simOuNao('@leva', m ? '@segunda' : '@obrigado'),
          m && pergunta(`Entendi. E por ${m}, fica bom para você?`, { k: 'segunda', limite: 720, semresposta: '@parou' }), m && simOuNao('@leva', '@obrigado'),
          diz(`Boa! Para pagar ${x}:\n${d.pagamento}`, 'leva'), cobrar(x), diz('Tranquilo! Qualquer coisa, é só chamar aqui.', 'obrigado')] : []), { k: 'parou', tipo: 'fim' }]) }; } },
  { id: 'foto', icone: 'criativo', nome: 'Foto por encomenda', sobre: 'Pede a foto e o estilo, cobra e passa para você produzir a imagem.', gatilho: 'palavra', palavras: 'foto,ensaio,retrato', campos: [['preco', 'Preço, como aparece para o cliente'], ['estilos', 'Estilos que você faz (ex.: formatura, casal, aniversário)'], ['prazo', 'Prazo para entregar (ex.: até 24 horas)'], PAGAR],
    montar(d, c) { preencher(d, ['preco', 'estilos', 'prazo', 'pagamento']); return { nome: 'Foto por encomenda', passos: ligar([etapa(c, 'Em conversa'),
      pergunta('{Oi|Olá}, {nome}! Para começar, me manda uma foto de rosto, com boa luz. Use só foto sua ou de quem autorizou.', { limite: 720, semresposta: '@parou' }), se('imagem,foto', '@estilo'),
      pergunta('Ainda não chegou nenhuma foto. Toque no clipe aqui embaixo e escolha uma da galeria, por favor.', { limite: 720, semresposta: '@parou' }), se('imagem,foto', '@estilo', '@duvida'),
      pergunta(`Recebi! Qual estilo você quer?\n${d.estilos}`, { k: 'estilo', limite: 720, semresposta: '@parou' }),
      diz(`Perfeito, anotei: {resposta}.\n\nFica ${d.preco} e entrego em ${d.prazo} depois do pagamento.\n\nPara pagar:\n${d.pagamento}`), etapa(c, 'Aguardando pagamento'), cobrar('sua foto'), saida]) }; } },
];
