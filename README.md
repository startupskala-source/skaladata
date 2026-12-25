# SkalaData

Atendimento, funil, fluxos, disparos e métricas para vender no WhatsApp.

- Abrir: dois cliques em `iniciar.cmd`. O sistema liga sem janela (`vigia.mjs` religa se cair) e abre http://localhost:4390. Desligar: `desligar.cmd`. Precisa do Node 24 ou mais novo. Na primeira vez ele instala as dependências (Baileys e qrcode).
- Testes: `npm test`
- Dados: `data/skaladata.db` , `data/whatsapp` (sessão do QR) e `data/arquivos` (mídias). Quem tiver essa pasta entra no seu WhatsApp: não compartilhe.
- Variáveis: `PORT`, `HOST`, `SKALA_DB`, `GRAPH_VERSAO`.

WhatsApp oficial: em Ajustes, crie a conexão com o ID do número, o token e a chave secreta do app da Meta. Depois cadastre na Meta o webhook e o token de verificação que aparecem na tela. O sistema precisa estar publicado em um endereço https para a Meta alcançar.

Entrega por e-mail: em Entregáveis, crie a página e envie o arquivo. No produto, escolha o entregável e marque "Mandar o entregável por e-mail". No `.env`, preencha `EMAIL_USUARIO` e `EMAIL_SENHA` (no Gmail, uma senha de app); para outro provedor, use também `EMAIL_SERVIDOR` e `EMAIL_PORTA`. Cada comprador recebe um link só dele, que para de abrir se a venda for estornada.

VSL: na tela VSL, cadastre o vídeo e copie o endereço do medidor para o `config.js` da página. O sistema precisa estar em um endereço https.
