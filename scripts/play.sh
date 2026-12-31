#!/usr/bin/env bash
# Abre o jogo nesta máquina, com banco próprio que continua de uma vez para a outra.
#   scripts/play.sh          entra com a conta de verdade (Supabase)
#   scripts/play.sh local    login de teste, sem internet: qualquer e-mail, sem conferência
#   scripts/play.sh site     publica na internet, com a conta de verdade; precisa do cloudflared, ou de WFE_SITE_URL com o endereço de um proxy HTTPS já pronto
#   scripts/play.sh dia [N]  com o jogo aberto em outra janela, passa N dias do mundo de uma vez, sem partida ao vivo
#   scripts/play.sh ritmo N  com o jogo aberto, o mundo anda sozinho, um dia a cada N minutos, e o jogo do seu clube passa ao vivo
#   scripts/play.sh ritmo parar
#   scripts/play.sh meu-mundo APELIDO   com o jogo aberto, põe o mundo criado aqui em "Mundos", com essa pessoa de anfitriã
#   scripts/play.sh restaurar PASTA   com o jogo fechado, volta o mundo a uma cópia de segurança; o banco de antes fica guardado ao lado
# Ao abrir, e a cada 24 horas aberto, é feita uma cópia do banco em copias/, na pasta dos dados (WFE_BACKUP_DIR muda); ficam as 7 mais novas.
# WFE_PLAY_LIGAS=todas (ou siglas, como JPN,BEL) põe mais ligas no mundo, só na primeira vez que ele é criado. Os dias com jogo ficam mais demorados.
# As contas dos dois modos são diferentes: cada uma comanda o clube que assumiu.
# Os dados ficam em ~/.world-football-empire, ou em /var/lib/world-football-empire para root (WFE_PLAY_DIR muda). WFE_PLAY_PORT muda a porta da tela, que é 3000.
set -euo pipefail
from=$PWD
cd "$(dirname "$0")/.."
mode=${1:-supabase}
case "$mode" in supabase|local|site|dia|ritmo|meu-mundo|restaurar) ;; *) echo "uso: scripts/play.sh [local | site | dia N | ritmo MINUTOS | ritmo parar | restaurar PASTA | meu-mundo APELIDO]" >&2; exit 2 ;; esac
home=$HOME/.world-football-empire
# Como root, o banco roda com o usuário postgres, que não entra em /root.
[ "$(id -u)" != 0 ] || [ -d "$home/pg/data" ] || home=/var/lib/world-football-empire
dir=${WFE_PLAY_DIR:-$home}; web=${WFE_PLAY_PORT:-3000}
copies=${WFE_BACKUP_DIR:-$dir/copias}; case "$copies" in /*) ;; *) copies=$from/$copies ;; esac
export WFE_MATCH_RUNNER="${WFE_MATCH_RUNNER:-$PWD/build-play/wfe_match_runner}"
# Fora da faixa que o sistema distribui sozinho (32768 em diante): outro programa não pega a porta entre a escolha e o uso.
free() { node -e 'const t=()=>{const p=20000+Math.floor(Math.random()*10000),s=require("net").createServer();s.once("error",t).listen(p,"127.0.0.1",()=>s.close(()=>console.log(p)))};t()'; }

if [ "$mode" = dia ] || [ "$mode" = ritmo ] || [ "$mode" = meu-mundo ]; then
  n=${2:-}
  if [ "$mode" = meu-mundo ]; then
    [ -n "$n" ] || { echo "de quem é o mundo? scripts/play.sh meu-mundo APELIDO" >&2; exit 2; }
  elif [ "$mode" = dia ]; then
    n=${n:-1}; [[ "$n" =~ ^[1-9][0-9]{0,2}$ ]] || { echo "quantos dias? de 1 a 999" >&2; exit 2; }
  else
    # Uma partida leva 11 minutos e 15 segundos, a 8 vezes o relógio, e começa a um terço do dia.
    [ "$n" = parar ] || { [[ "$n" =~ ^[1-9][0-9]{0,3}$ ]] && [ "$n" -ge 17 ] && [ "$n" -le 1440 ]; } || { echo "quantos minutos dura um dia do mundo? de 17 a 1440, ou parar" >&2; exit 2; }
  fi
  [ -s "$dir/url" ] || { echo "abra o jogo primeiro, em outra janela: scripts/play.sh" >&2; exit 1; }
  export WFE_DATABASE_URL; WFE_DATABASE_URL=$(cat "$dir/url")
  universe=$(cat "$dir/universe"); cd backend
  if [ "$mode" = meu-mundo ]; then exec node src/app/universe/adopt.ts --universe "$universe" --anfitriao "$n"; fi
  if [ "$mode" = dia ]; then node src/app/world/run.ts --universe "$universe" --days "$n" || { echo "se o mundo está andando sozinho, pare antes: scripts/play.sh ritmo parar" >&2; exit 1; }; exit 0; fi
  if [ "$n" = parar ]; then exec node src/app/world/pace.ts --universe "$universe" --pause; fi
  node src/app/world/pace.ts --universe "$universe" --day-minutes "$n" >/dev/null
  exec node src/app/world/pace.ts --universe "$universe" --resume
fi

if [ "$mode" = restaurar ]; then
  copy=${2:-}; case "$copy" in /*|"") ;; *) copy=$from/$copy ;; esac
  [ -n "$copy" ] && [ -f "$copy/manifest.json" ] || { echo "qual cópia? scripts/play.sh restaurar PASTA. As cópias ficam em $copies" >&2; exit 2; }
  [ -s "$dir/universe" ] && [ -d "$dir/pg/data" ] || { echo "não há jogo guardado em $dir" >&2; exit 1; }
  bin=$(ls -d /usr/lib/postgresql/*/bin | sort -V | tail -1)
  as=(); [ "$(id -u)" != 0 ] || as=(setpriv --reuid=postgres --regid=postgres --init-groups)
  ! "${as[@]}" "$bin/pg_ctl" -D "$dir/pg/data" status >/dev/null 2>&1 || { echo "feche o jogo antes de restaurar" >&2; exit 1; }
  old=$dir/pg/data.antes-$(date +%Y%m%d-%H%M%S); db=$(free); done_=0
  mv "$dir/pg/data" "$old"
  # Qualquer falha devolve o banco de antes.
  back() {
    "${as[@]}" "$bin/pg_ctl" -D "$dir/pg/data" -m fast stop >/dev/null 2>&1 || true
    [ "$done_" = 1 ] || { rm -rf "$dir/pg/data"; mv "$old" "$dir/pg/data"; echo "nada mudou: o banco de antes continua no lugar" >&2; }
  }
  trap back EXIT; trap 'exit 1' INT TERM HUP
  "${as[@]}" "$bin/initdb" -D "$dir/pg/data" -U wfe -A trust -E UTF8 --locale=C.UTF-8 >/dev/null
  "${as[@]}" "$bin/pg_ctl" -D "$dir/pg/data" -w -l "$dir/pg/log" -o "-p $db -k $dir/pg -c listen_addresses=127.0.0.1" start >/dev/null
  (cd backend && WFE_PG_BIN=$bin WFE_DATABASE_URL="postgresql://wfe@127.0.0.1:$db/postgres" node src/app/backup.ts restore "$copy")
  done_=1
  echo "Pronto. O banco de antes ficou em $old; apague quando não precisar mais."
  exit 0
fi

for c in node npm cmake curl; do command -v "$c" >/dev/null || { echo "falta instalar: $c" >&2; exit 1; }; done
[ "$mode" != site ] || [ -n "${WFE_SITE_URL:-}" ] || command -v cloudflared >/dev/null || { echo "falta instalar: cloudflared" >&2; exit 1; }
node -e 'const [a,b]=process.versions.node.split(".").map(Number);process.exit(a>22||(a===22&&b>=18)?0:1)' || { echo "o Node precisa ser 22.18 ou mais novo" >&2; exit 1; }
bin=$(ls -d /usr/lib/postgresql/*/bin 2>/dev/null | sort -V | tail -1)
[ -n "$bin" ] || { echo "falta instalar: PostgreSQL 16 ou mais novo" >&2; exit 1; }
as=(); [ "$(id -u)" != 0 ] || as=(setpriv --reuid=postgres --regid=postgres --init-groups)
if "${as[@]}" "$bin/pg_ctl" -D "$dir/pg/data" status >/dev/null 2>&1; then
  echo "o jogo já está aberto em outra janela. Se não estiver, feche o banco: $bin/pg_ctl -D $dir/pg/data stop" >&2; exit 1
fi

echo "Preparando. Na primeira vez leva alguns minutos."
if [ "$WFE_MATCH_RUNNER" = "$PWD/build-play/wfe_match_runner" ]; then
  # Guarda o motor de antes e o de agora: partida aberta antes de uma atualização termina no motor dela.
  export WFE_ENGINE_ARCHIVE="${WFE_ENGINE_ARCHIVE:-$dir/motores}"
  [ ! -x "$WFE_MATCH_RUNNER" ] || node backend/src/app/engine-archive.ts
  cmake -S sim-core -B build-play >/dev/null
  cmake --build build-play --target wfe_match_runner -j2 >/dev/null
  node backend/src/app/engine-archive.ts
fi
# O npm só grava esse arquivo no fim: instalação interrompida recomeça.
[ -f backend/node_modules/.package-lock.json ] || (cd backend && npm ci --loglevel=error --no-audit --no-fund)
[ -f web/node_modules/.package-lock.json ] || (cd web && npm ci --loglevel=error --no-audit --no-fund)
mkdir -p "$dir"
(cd web && npm run -s generate && node_modules/.bin/vite build --outDir "$dir/web" --emptyOutDir --logLevel error)

pids=()
mkdir -p "$dir/pg"
[ "$(id -u)" != 0 ] || chown postgres "$dir/pg"
[ -f "$dir/pg/data/PG_VERSION" ] || "${as[@]}" "$bin/initdb" -D "$dir/pg/data" -U wfe -A trust -E UTF8 --locale=C.UTF-8 >/dev/null
db=$(free)
stop() {
  trap - EXIT INT TERM HUP
  for p in "${pids[@]}"; do kill "$p" 2>/dev/null || true; done
  wait 2>/dev/null || true
  "${as[@]}" "$bin/pg_ctl" -D "$dir/pg/data" -m fast stop >/dev/null 2>&1 || true
  rm -f "$dir/url"
}
trap stop EXIT; trap 'exit 0' INT TERM HUP
"${as[@]}" "$bin/pg_ctl" -D "$dir/pg/data" -w -l "$dir/pg/log" -o "-p $db -k $dir/pg -c listen_addresses=127.0.0.1" start >/dev/null
export WFE_DATABASE_URL="postgresql://wfe@127.0.0.1:$db/postgres"
echo "$WFE_DATABASE_URL" > "$dir/url"
# Antes de o servidor subir e aplicar mudanças no banco, para a cópia ser a de antes da atualização.
if [ -s "$dir/universe" ]; then
  (cd backend && WFE_PG_BIN=$bin node src/app/backup.ts auto "$copies") || echo "aviso: a cópia de segurança falhou; o jogo abre assim mesmo" >&2
fi
if [ ! -s "$dir/universe" ]; then
  # Sem medidas, nasce o mundo com os clubes e atletas reais.
  (cd backend && node src/app/universe/create.ts --name "Meu mundo" --ligas "${WFE_PLAY_LIGAS:-padrao}" --seed "$RANDOM$RANDOM") > "$dir/founded"; head -1 "$dir/founded"
  id=$(sed -n 's/^universo \([0-9]*\) .*/\1/p' "$dir/founded"); [ -n "$id" ] || exit 1
  echo "$id" > "$dir/universe"
fi

api=$(free); export WFE_API_URL="http://127.0.0.1:$api"
if [ "$mode" = local ]; then
  login=$(free); export WFE_LOGIN_URL="http://127.0.0.1:$login" WFE_OIDC_ISSUER=test WFE_OIDC_AUDIENCE=authenticated WFE_OIDC_JWKS_URL="http://127.0.0.1:$login/login/auth/v1/.well-known/jwks.json"
  node web/test/e2e/login-service.ts "$login" & pids+=($!)
  echo "{\"login\":{\"kind\":\"supabase\",\"url\":\"http://localhost:$web/login\",\"publishableKey\":\"chave-publica\"}}" > "$dir/web/config.json"
else
  set -a; . <(grep '^WFE_OIDC_' backend/.env.example); set +a
fi
[ "$mode" != site ] || {
  export WFE_TRUST_PROXY=1 # só o site.ts fala com o backend, e ele diz de quem é o pedido
  # Nada de relógio por conta própria: o dia anda pelo botão das pessoas. Para um relógio, peça: scripts/play.sh ritmo N.
}
(cd backend && PORT=$api exec node src/app/main.ts) > "$dir/server.log" 2>&1 & pids+=($!)
(cd backend && WFE_PG_BIN=$bin exec node src/app/backup.ts watch "$copies") >> "$dir/copias.log" 2>&1 & pids+=($!)
if [ "$mode" = site ]; then node web/scripts/site.ts "$dir/web" "$web" "$WFE_API_URL" & pids+=($!)
else (cd web && exec node_modules/.bin/vite preview --outDir "$dir/web" --host 127.0.0.1 --port "$web" --strictPort --logLevel error) & pids+=($!); fi
for _ in $(seq 100); do curl -s -o /dev/null "http://127.0.0.1:$api/" && curl -s -o /dev/null "http://localhost:$web/" && break; sleep 0.2; done
if [ "$mode" = site ]; then
  # Com o arquivo tunnel-token, o endereço é fixo, configurado no Cloudflare. Sem ele, é sorteado a cada vez e a partida ao vivo não passa:
  # o túnel sorteado segura a transmissão. O arquivo é segredo: quem o tem responde no lugar deste servidor.
  if [ -n "${WFE_SITE_URL:-}" ]; then echo "Publicado em $WFE_SITE_URL."
  elif [ -s "$dir/tunnel-token" ]; then cloudflared tunnel --no-autoupdate run --token-file "$dir/tunnel-token" > "$dir/tunnel.log" 2>&1 & pids+=($!)
    echo "Publicado no endereço fixo configurado no Cloudflare. Ctrl+C tira do ar."
  else cloudflared tunnel --no-autoupdate --url "http://127.0.0.1:$web" > "$dir/tunnel.log" 2>&1 & pids+=($!)
    for _ in $(seq 150); do at=$(grep -om1 'https://[a-z0-9-]*\.trycloudflare\.com' "$dir/tunnel.log" || true); [ -z "$at" ] || break; sleep 0.2; done
    echo "Publicado em ${at:-(sem resposta do túnel; veja $dir/tunnel.log)}. O endereço muda na próxima vez. Ctrl+C tira do ar."
  fi
  wait -n || true; echo "algo parou; veja $dir/server.log" >&2; exit 1
fi
echo
echo "Abra http://localhost:$web no navegador. Ctrl+C fecha; o mundo fica guardado."
echo "Em outra janela: scripts/play.sh dia 7 passa uma semana; scripts/play.sh ritmo 20 faz o mundo andar sozinho, com o jogo do seu clube ao vivo."
wait -n || { echo "algo parou; veja $dir/server.log" >&2; exit 1; }
