#!/usr/bin/env bash
# Instala o SkalaData num servidor Ubuntu 22.04/24.04 ou Debian 12 (Google e2-micro, Oracle, VPS), com https.
# Uso: curl -fsSL https://raw.githubusercontent.com/startupskala-source/skaladata/main/instalar-servidor.sh | sudo bash
# Com domínio próprio (já apontando para o servidor): ... | sudo DOMINIO=app.seusite.com bash
# Rodar de novo atualiza o sistema e mantém os dados.
set -euo pipefail
REPO=${REPO:-https://github.com/startupskala-source/skaladata.git}
CASA=/opt/skaladata; DADOS=/var/lib/skaladata; CONF=/etc/skaladata.env
[ "$(id -u)" = 0 ] || { echo "Rode com sudo."; exit 1; }
command -v apt-get >/dev/null || { echo "Este instalador é para Ubuntu ou Debian."; exit 1; }
diz() { printf '\n\033[1;33m> %s\033[0m\n' "$1"; }

diz "Pacotes do sistema"
export DEBIAN_FRONTEND=noninteractive
apt-get update -q; apt-get install -yq ca-certificates curl git gnupg xz-utils openssl

if [ "$(awk '/MemTotal/{print int($2/1024)}' /proc/meminfo)" -lt 1900 ] && ! swapon --show | grep -q .; then
  diz "Memória extra em disco (servidor pequeno)"
  fallocate -l 1G /swapfile || dd if=/dev/zero of=/swapfile bs=1M count=1024; chmod 600 /swapfile; mkswap /swapfile >/dev/null; swapon /swapfile
  grep -q '^/swapfile' /etc/fstab || echo '/swapfile none swap sw 0 0' >> /etc/fstab
fi

diz "Node 24"
if ! /opt/node24/bin/node -v 2>/dev/null | grep -q '^v24'; then
  case "$(uname -m)" in x86_64) ARQ=x64;; aarch64) ARQ=arm64;; *) echo "Processador não suportado: $(uname -m)"; exit 1;; esac
  T=$(mktemp -d); BASE=https://nodejs.org/dist/latest-v24.x
  curl -fsSL "$BASE/SHASUMS256.txt" -o "$T/somas"; N=$(awk -v a="linux-$ARQ.tar.xz" '$2 ~ a"$" {print $2}' "$T/somas")
  curl -fsSL "$BASE/$N" -o "$T/$N"; (cd "$T" && grep " $N\$" somas | sha256sum -c -)
  rm -rf /opt/node24; mkdir -p /opt/node24; tar -xJf "$T/$N" -C /opt/node24 --strip-components=1; rm -rf "$T"
fi
export PATH=/opt/node24/bin:$PATH

diz "SkalaData"
id skala >/dev/null 2>&1 || useradd --system --home "$DADOS" --shell /usr/sbin/nologin skala
install -d -m 700 -o skala -g skala "$DADOS"
if [ -d "$CASA/.git" ]; then git -C "$CASA" fetch -q --depth 1 origin main; git -C "$CASA" reset -q --hard origin/main; else git clone -q --depth 1 "$REPO" "$CASA"; fi
(cd "$CASA" && npm ci --omit=dev --ignore-scripts --no-audit --no-fund)

IP=$(curl -4fsS --max-time 10 https://api.ipify.org || true)
ATUAL=$(sed -n 's/^DOMINIO=//p' "$CONF" 2>/dev/null || true)
[ -n "${DOMINIO:-}$ATUAL$IP" ] || { echo "Não descobri o endereço deste servidor. Rode de novo com DOMINIO=..."; exit 1; }
DOMINIO=${DOMINIO:-${ATUAL:-${IP//./-}.sslip.io}}
CODIGO=$(sed -n 's/^CODIGO_DONO=//p' "$CONF" 2>/dev/null || true); CODIGO=${CODIGO:-$(openssl rand -hex 8)}
umask 077
printf '%s\n' "DOMINIO=$DOMINIO" "CODIGO_DONO=$CODIGO" "CONFIAR_PROXY=1" "HOST=127.0.0.1" "PORT=4390" "SKALA_DB=$DADOS/skaladata.db" "SKALA_ENV=$DADOS/.env" "TZ=America/Sao_Paulo" "NODE_OPTIONS=--max-old-space-size=384" > "$CONF"
[ -f "$DADOS/.env" ] || install -m 600 -o skala -g skala "$CASA/.env.exemplo" "$DADOS/.env"
umask 022

cat > /etc/systemd/system/skaladata.service <<S
[Unit]
Description=SkalaData
After=network-online.target
Wants=network-online.target
[Service]
User=skala
WorkingDirectory=$CASA
EnvironmentFile=$CONF
ExecStart=/opt/node24/bin/node --no-warnings server.mjs
Restart=always
RestartSec=5
NoNewPrivileges=true
ProtectSystem=strict
ProtectHome=true
PrivateTmp=true
ReadWritePaths=$DADOS
[Install]
WantedBy=multi-user.target
S

diz "Cópia de segurança do banco, todo dia às 4h (guarda 7)"
cat > /etc/systemd/system/skaladata-copia.service <<S
[Unit]
Description=Copia do banco do SkalaData
[Service]
Type=oneshot
User=skala
WorkingDirectory=$CASA
EnvironmentFile=$CONF
ExecStart=/opt/node24/bin/node --no-warnings copiar-banco.mjs
S
printf '%s\n' '[Unit]' 'Description=Copia diaria do SkalaData' '[Timer]' 'OnCalendar=*-*-* 04:00' 'Persistent=true' '[Install]' 'WantedBy=timers.target' > /etc/systemd/system/skaladata-copia.timer

diz "Endereço https"
if ! command -v caddy >/dev/null; then
  curl -fsSL https://dl.cloudsmith.io/public/caddy/stable/gpg.key | gpg --dearmor --yes -o /usr/share/keyrings/caddy.gpg
  echo "deb [signed-by=/usr/share/keyrings/caddy.gpg] https://dl.cloudsmith.io/public/caddy/stable/deb/debian any-version main" > /etc/apt/sources.list.d/caddy.list
  apt-get update -q; apt-get install -yq caddy
fi
printf '%s\n' "$DOMINIO {" '  encode gzip' '  header Strict-Transport-Security "max-age=31536000"' '  reverse_proxy 127.0.0.1:4390' '}' > /etc/caddy/Caddyfile
# As imagens Ubuntu da Oracle vêm com o firewall fechado por dentro.
if iptables -S INPUT 2>/dev/null | grep -q 'REJECT'; then
  for P in 80 443; do iptables -C INPUT -p tcp --dport $P -j ACCEPT 2>/dev/null || iptables -I INPUT 1 -p tcp --dport $P -j ACCEPT; done
  command -v netfilter-persistent >/dev/null && netfilter-persistent save >/dev/null 2>&1 || true
fi
systemctl daemon-reload; systemctl enable -q skaladata skaladata-copia.timer caddy; systemctl restart skaladata caddy; systemctl start skaladata-copia.timer

diz "Conferindo"
for _ in $(seq 20); do curl -fsS -o /dev/null http://127.0.0.1:4390 2>/dev/null && OK=1 && break; sleep 1; done
[ "${OK:-}" = 1 ] || { echo "O SkalaData não ligou. Veja: journalctl -u skaladata -n 40"; exit 1; }
for _ in $(seq 30); do curl -fsS -o /dev/null --max-time 5 "https://$DOMINIO" 2>/dev/null && SEGURO=1 && break; sleep 2; done
echo; echo "SkalaData no ar: https://$DOMINIO"
[ "${SEGURO:-}" = 1 ] || echo "O https ainda não respondeu. Libere as portas 80 e 443 no painel do provedor e espere uns minutos."
curl -fsS http://127.0.0.1:4390/api/inicio | grep -q '"codigo":true' && echo "Código de instalação (pedido na primeira tela): $CODIGO"
exit 0
