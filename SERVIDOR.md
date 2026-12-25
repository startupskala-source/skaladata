# SkalaData ligado 24 horas

O GitHub guarda o código, mas não roda o sistema. Ele precisa de um servidor Linux com https.

## Google Cloud, plano que não vence

O que é grátis, segundo a [página do Google](https://docs.cloud.google.com/free/docs/free-cloud-features): uma máquina `e2-micro` em `us-east1`, `us-central1` ou `us-west1`, 30 GB de disco padrão e 1 GB de envio por mês. Passou disso, o Google cobra no cartão.

1. Entre em https://console.cloud.google.com, crie a conta e cadastre o cartão.
2. Em **Faturamento > Orçamentos e alertas**, crie um alerta de valor baixo.
3. Em **Compute Engine > Instâncias de VM > Criar instância**:
   - Região `us-east1`, série `E2`, tipo **e2-micro**;
   - Disco: **Ubuntu 24.04 LTS**, tipo **Disco permanente padrão**, 30 GB (o "balanceado", que já vem marcado, é pago);
   - Firewall: marque **tráfego HTTP** e **tráfego HTTPS**.
4. Clique em **SSH** na linha da máquina e cole:

```
curl -fsSL https://raw.githubusercontent.com/startupskala-source/skaladata/main/instalar-servidor.sh | sudo bash
```

No fim aparecem o endereço e o código de instalação, pedido uma única vez ao criar a conta do dono. Rodar o mesmo comando de novo atualiza o sistema e mantém os dados.

## Oracle Cloud

Tem mais folga (10 TB de envio por mês e opção de região no Brasil), mas no Brasil o cadastro grátis só aceita empresa, com CNPJ. O comando é o mesmo. Libere as portas 80 e 443 na lista de segurança da rede.

## Cuidados

- Nunca deixe o mesmo WhatsApp ligado no computador e no servidor ao mesmo tempo: a conexão pode cair.
- Dados do servidor: `/var/lib/skaladata`. Chaves: `/var/lib/skaladata/.env`.
- Ver o que aconteceu: `sudo journalctl -u skaladata -n 50`.
