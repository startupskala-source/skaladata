# SkalaData para Android

O instalador é o **`SkalaData.apk`**. Funciona do Android 10 em diante.

O app é uma janela para o SkalaData que roda no seu computador. Se o computador estiver desligado, ou o SkalaData fechado, o app não abre as conversas.

## 1. Abrir o SkalaData para o celular

1. Feche a janela do SkalaData que estiver aberta. **Nunca deixe dois abertos ao mesmo tempo:** os dois usam a mesma sessão e o seu WhatsApp pode desconectar.
2. Dê dois cliques em `abrir-para-o-celular.cmd`. Ele abre o mesmo SkalaData, com os mesmos dados, só que o celular também enxerga.
3. Se o Windows perguntar sobre o firewall, marque só **Redes privadas** e permita.
4. A janela mostra o endereço para digitar no celular, por exemplo `192.168.0.10:4390`.

No computador, continue usando http://localhost:4390. Enquanto essa janela estiver aberta, não use o `iniciar.cmd`.

**Cuidado:** nesse modo (`http`) a senha passa pela rede sem proteção. Use só no Wi-Fi da sua casa, com senha. Nunca em Wi-Fi de loja, hotel ou aeroporto.

## 2. Instalar no celular

1. Passe o `SkalaData.apk` para o celular (cabo USB, Google Drive ou WhatsApp para você mesmo).
2. Toque no arquivo. O Android vai pedir para liberar a instalação por aquele app: libere, instale e depois pode desligar de novo.
3. O Play Protect pode avisar que não conhece o desenvolvedor. É normal para um app feito por você, fora da loja.
4. Abra, digite o endereço, toque em **Conectar** e entre com o mesmo e-mail e senha.

## 3. Opções do app

Toque no ☰ do canto esquerdo e depois em **Opções do app**, no fim do menu. Também dá para segurar o dedo no ícone do SkalaData, na tela inicial.

- **Trocar endereço:** quando o endereço do computador mudar.
- **Testar notificação no topo da tela:** chega em 5 segundos, sem depender do computador.
- **Ajustes de notificação do celular:** abre a tela do Android para liberar som e pop-up.
- **Avisar com o app fechado:** é ligado quando você toca em Ativar, na primeira abertura depois do login. Mantém uma ligação com o SkalaData e mostra um aviso fixo na barra.

Para o aviso só com o app aberto, use no próprio SkalaData: Configurações, Notificações de venda, **Neste aparelho**, Ligar. Ao liberar as notificações, o app pergunta se quer receber com ele fechado.

O som é de caixa registradora (`res/raw/caixa.wav`, desde a versão 1.0.2).

## Ainda não foi testado num celular

O app foi montado e assinado, mas ainda não rodou em nenhum aparelho. Na primeira vez, confira nesta ordem:

1. Conectar e entrar com a senha.
2. Abrir uma conversa e tocar no campo de mensagem: o teclado não pode cobrir.
3. Botão voltar: da conversa para a lista.
4. Clipe: anexar uma foto e um PDF. Depois baixar um arquivo.
5. Microfone: gravar, parar e ouvir antes de enviar.
6. Fechar o SkalaData no computador: deve aparecer “Não consegui conectar”.
7. Trocar o endereço.
8. Avisos de venda, com o app aberto e com o app fechado.

## O que ainda não funciona

- **Fora de casa:** só quando o SkalaData estiver num endereço `https://` na internet. O app recusa `http://` fora da rede local.
- **Aviso de venda sem conexão:** se o celular estiver sem alcançar o SkalaData na hora da venda, esse aviso não chega depois.
- **Tirar foto na hora:** o clipe escolhe arquivos que já estão no celular. JPG, PNG, MP4, MP3, M4A, OGG, PDF, ZIP, DOCX e XLSX, até 16 MB.
- **Login:** o SkalaData pede a senha de novo a cada 7 dias.

## A pasta `chave`: guarde uma cópia

`chave/` tem a chave e a senha que assinam o app. **Se perder, não dá mais para atualizar o app instalado:** será preciso desinstalar e instalar outro. Guarde uma cópia em lugar seguro, como um pendrive, e não mande para ninguém. Ela já fica fora do git.

## Gerar um APK novo

Aumente `versionCode` e `versionName` no `build.gradle` e abra `gerar-apk.cmd`. Precisa do Android Studio, que já está neste computador.
