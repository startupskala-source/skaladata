// O que muda na página de venda. Vazio: o botão leva à oferta, que avisa que as vendas ainda não abriram.
window.VENDA = {
  whatsapp: '',                                  // só números, com país: 5511999999999
  mensagem: 'Oi! Quero o ScalaBot',
  comercial: '',                                 // número de quem atende o plano Black; vazio usa o de cima
  planos: [                                      // conexões incluídas e preço por mês
    { nome: 'Basic', chips: 2, br: 29.9, ao: 4599 },
    { nome: 'Pro', chips: 5, br: 49.9, ao: 8000 },
    { nome: 'Enterprise', chips: 10, br: 90, ao: 15000 },
  ],                                             // acima de 10 conexões é o Black, direto com o comercial
  voz: '',                                       // 'voz/' quando a pasta tiver a narração: 1.mp3 a 7.mp3, uma por cena
  video: '',                                     // endereço do MP4, se um dia houver um vídeo gravado
};
