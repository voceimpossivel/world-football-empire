#!/usr/bin/env bash
# Abre o jogo nesta máquina, com banco próprio que continua de uma vez para a outra.
#   scripts/play.sh          entra com a conta de verdade (Supabase)
#   scripts/play.sh local    login de teste, sem internet: qualquer e-mail, sem conferência
#   scripts/play.sh dia [N]  com o jogo aberto em outra janela, passa N dias do mundo de uma vez, sem partida ao vivo
#   scripts/play.sh ritmo N  com o jogo aberto, o mundo anda sozinho, um dia a cada N minutos, e o jogo do seu clube passa ao vivo
#   scripts/play.sh ritmo parar
# As contas dos dois modos são diferentes: cada uma comanda o clube que assumiu.
# Os dados ficam em ~/.world-football-empire, ou em /var/lib/world-football-empire para root (WFE_PLAY_DIR muda). WFE_PLAY_PORT muda a porta da tela, que é 3000.
set -euo pipefail
cd "$(dirname "$0")/.."
mode=${1:-supabase}
case "$mode" in supabase|local|dia|ritmo) ;; *) echo "uso: scripts/play.sh [local | dia N | ritmo MINUTOS | ritmo parar]" >&2; exit 2 ;; esac
home=$HOME/.world-football-empire
# Como root, o banco roda com o usuário postgres, que não entra em /root.
[ "$(id -u)" != 0 ] || [ -d "$home/pg/data" ] || home=/var/lib/world-football-empire
dir=${WFE_PLAY_DIR:-$home}; web=${WFE_PLAY_PORT:-3000}
export WFE_MATCH_RUNNER="${WFE_MATCH_RUNNER:-$PWD/build-play/wfe_match_runner}"
# Fora da faixa que o sistema distribui sozinho (32768 em diante): outro programa não pega a porta entre a escolha e o uso.
free() { node -e 'const t=()=>{const p=20000+Math.floor(Math.random()*10000),s=require("net").createServer();s.once("error",t).listen(p,"127.0.0.1",()=>s.close(()=>console.log(p)))};t()'; }

if [ "$mode" = dia ] || [ "$mode" = ritmo ]; then
  n=${2:-}
  if [ "$mode" = dia ]; then
    n=${n:-1}; [[ "$n" =~ ^[1-9][0-9]{0,2}$ ]] || { echo "quantos dias? de 1 a 999" >&2; exit 2; }
  else
    # Uma partida leva 11 minutos e 15 segundos, a 8 vezes o relógio, e começa a um terço do dia.
    [ "$n" = parar ] || { [[ "$n" =~ ^[1-9][0-9]{0,3}$ ]] && [ "$n" -ge 17 ] && [ "$n" -le 1440 ]; } || { echo "quantos minutos dura um dia do mundo? de 17 a 1440, ou parar" >&2; exit 2; }
  fi
  [ -s "$dir/url" ] || { echo "abra o jogo primeiro, em outra janela: scripts/play.sh" >&2; exit 1; }
  export WFE_DATABASE_URL; WFE_DATABASE_URL=$(cat "$dir/url")
  universe=$(cat "$dir/universe"); cd backend
  if [ "$mode" = dia ]; then node src/app/world/run.ts --universe "$universe" --days "$n" || { echo "se o mundo está andando sozinho, pare antes: scripts/play.sh ritmo parar" >&2; exit 1; }; exit 0; fi
  if [ "$n" = parar ]; then exec node src/app/world/pace.ts --universe "$universe" --pause; fi
  node src/app/world/pace.ts --universe "$universe" --day-minutes "$n" >/dev/null
  exec node src/app/world/pace.ts --universe "$universe" --resume
fi

for c in node npm cmake curl; do command -v "$c" >/dev/null || { echo "falta instalar: $c" >&2; exit 1; }; done
node -e 'const [a,b]=process.versions.node.split(".").map(Number);process.exit(a>22||(a===22&&b>=18)?0:1)' || { echo "o Node precisa ser 22.18 ou mais novo" >&2; exit 1; }
bin=$(ls -d /usr/lib/postgresql/*/bin 2>/dev/null | sort -V | tail -1)
[ -n "$bin" ] || { echo "falta instalar: PostgreSQL 16 ou mais novo" >&2; exit 1; }
as=(); [ "$(id -u)" != 0 ] || as=(setpriv --reuid=postgres --regid=postgres --init-groups)
if "${as[@]}" "$bin/pg_ctl" -D "$dir/pg/data" status >/dev/null 2>&1; then
  echo "o jogo já está aberto em outra janela. Se não estiver, feche o banco: $bin/pg_ctl -D $dir/pg/data stop" >&2; exit 1
fi

echo "Preparando. Na primeira vez leva alguns minutos."
if [ "$WFE_MATCH_RUNNER" = "$PWD/build-play/wfe_match_runner" ]; then
  cmake -S sim-core -B build-play >/dev/null
  cmake --build build-play --target wfe_match_runner -j2 >/dev/null
fi
[ -d backend/node_modules ] || (cd backend && npm ci --silent)
[ -d web/node_modules ] || (cd web && npm ci --silent)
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
if [ ! -s "$dir/universe" ]; then
  # Sem medidas, nasce o mundo com os clubes e atletas reais.
  (cd backend && node src/app/universe/create.ts --name "Meu mundo" --seed "$RANDOM$RANDOM") > "$dir/founded"; head -1 "$dir/founded"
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
(cd backend && PORT=$api exec node src/app/main.ts) > "$dir/server.log" 2>&1 & pids+=($!)
(cd web && exec node_modules/.bin/vite preview --outDir "$dir/web" --host 127.0.0.1 --port "$web" --strictPort --logLevel error) & pids+=($!)
for _ in $(seq 100); do curl -s -o /dev/null "http://127.0.0.1:$api/" && curl -s -o /dev/null "http://localhost:$web/" && break; sleep 0.2; done
echo
echo "Abra http://localhost:$web no navegador. Ctrl+C fecha; o mundo fica guardado."
echo "Em outra janela: scripts/play.sh dia 7 passa uma semana; scripts/play.sh ritmo 20 faz o mundo andar sozinho, com o jogo do seu clube ao vivo."
wait -n || { echo "algo parou; veja $dir/server.log" >&2; exit 1; }
