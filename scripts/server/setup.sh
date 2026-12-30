#!/usr/bin/env bash
# Prepara um servidor Ubuntu 24.04 novo (ARM ou x86) para publicar o jogo. Roda uma vez, como root, ao criar a máquina.
#   WFE_SITE_HOST=jogo.exemplo.com scripts/server/setup.sh    com domínio próprio; sem ele, o endereço sai do IP público, por sslip.io
# Depois dele: o jogo sobe sozinho com a máquina, e toda madrugada update.sh traz o main, se os testes de lá passaram.
# Não guarda nem pede segredo nenhum.
set -euo pipefail
[ "$(id -u)" = 0 ] || { echo "rode como root" >&2; exit 1; }
repo=https://github.com/voceimpossivel/world-football-empire.git
app=/opt/world-football-empire data=/var/lib/wfe node=22.24.0
export DEBIAN_FRONTEND=noninteractive
step() { echo "== wfe: $*"; }

step "pacotes"
apt-get update -qq
apt-get install -y -qq git cmake g++ curl ca-certificates postgresql caddy iptables-persistent >/dev/null
systemctl disable --now postgresql >/dev/null 2>&1 || true # play.sh cuida do banco do jogo

step "node $node"
case "$(uname -m)" in aarch64) arch=arm64 ;; x86_64) arch=x64 ;; *) echo "processador sem suporte: $(uname -m)" >&2; exit 1 ;; esac
tar=node-v$node-linux-$arch.tar.xz tmp=$(mktemp -d)
(cd "$tmp" && curl -fsSLO "https://nodejs.org/dist/v$node/$tar" && curl -fsSLO "https://nodejs.org/dist/v$node/SHASUMS256.txt" && grep " $tar\$" SHASUMS256.txt | sha256sum -c -)
tar -xJf "$tmp/$tar" -C /usr/local --strip-components=1; rm -rf "$tmp"

step "código"
id wfe >/dev/null 2>&1 || useradd --system --create-home --home-dir "$data" --shell /usr/sbin/nologin wfe
[ -d "$app/.git" ] || { install -d -o wfe -g wfe "$app"; runuser -u wfe -- env HOME="$data" git clone -q "$repo" "$app"; }

step "portas 80 e 443"
# A imagem da Oracle recusa tudo menos SSH; a regra entra antes da recusa.
for p in 80 443; do iptables -C INPUT -p tcp --dport "$p" -j ACCEPT 2>/dev/null || iptables -I INPUT 1 -p tcp --dport "$p" -j ACCEPT; done
netfilter-persistent save >/dev/null 2>&1

host=${WFE_SITE_HOST:-}
if [ -z "$host" ]; then
  ip=$(curl -fsS --retry 5 https://checkip.amazonaws.com)
  [[ "$ip" =~ ^[0-9]+(\.[0-9]+){3}$ ]] || { echo "sem IP público: $ip" >&2; exit 1; }
  host=${ip//./-}.sslip.io
fi
step "endereço https://$host"
# CF-Connecting-IP é o que site.ts lê: aqui quem o escreve é o Caddy, e o que vier de fora é trocado.
cat > /etc/caddy/Caddyfile <<EOF
$host {
	encode gzip
	reverse_proxy 127.0.0.1:3000 {
		header_up CF-Connecting-IP {remote_host}
	}
}
EOF
systemctl enable caddy >/dev/null 2>&1; systemctl restart caddy

step "serviços"
cat > /etc/systemd/system/wfe.service <<EOF
[Unit]
Description=World Football Empire
After=network-online.target
Wants=network-online.target
[Service]
User=wfe
WorkingDirectory=$app
Environment=WFE_PLAY_DIR=$data/game WFE_SITE_URL=https://$host
ExecStart=$app/scripts/play.sh site
Restart=always
RestartSec=15
TimeoutStopSec=60
KillMode=mixed
NoNewPrivileges=true
ProtectSystem=strict
ReadWritePaths=$data $app
PrivateTmp=true
[Install]
WantedBy=multi-user.target
EOF
cat > /etc/systemd/system/wfe-update.service <<EOF
[Unit]
Description=Atualiza o World Football Empire
[Service]
Type=oneshot
ExecStart=$app/scripts/server/update.sh
EOF
cat > /etc/systemd/system/wfe-update.timer <<EOF
[Unit]
Description=Atualiza o World Football Empire de madrugada
[Timer]
OnCalendar=*-*-* 04:00:00 America/Sao_Paulo
[Install]
WantedBy=timers.target
EOF
systemctl daemon-reload
systemctl enable --now wfe.service wfe-update.timer
step "esperando o jogo abrir"
for _ in $(seq 120); do [ "$(curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:3000/v1/universes)" = 401 ] && { step "pronto: https://$host"; exit 0; }; sleep 5; done
step "o jogo não abriu"; journalctl -u wfe -n 30 --no-pager; exit 1
