#!/usr/bin/env bash
# Verificação completa; com "servidor" ou "interface", só essa parte; "servidor N/TOTAL" e "interface N/TOTAL" dividem os arquivos de teste entre várias máquinas. Usa WFE_TEST_DATABASE_URL se existir; senão, sobe um PostgreSQL temporário.
set -euo pipefail
cd "$(dirname "$0")/.."
part=${1:-tudo}; shard=${2:-}
case "$part" in tudo|servidor|interface) ;; *) echo "parte desconhecida: $part" >&2; exit 2 ;; esac
runner=
if [ "$part" != interface ]; then
pids=(); compilers="g++ clang++"
case "$shard" in ""|1/*) ;; *) compilers=clang++ ;; esac # a primeira parte já confere o núcleo com os dois
for cxx in $compilers; do
  command -v "$cxx" >/dev/null || { echo "AVISO: $cxx ausente, pulado"; continue; }
  (
    cmake -S sim-core -B "build-$cxx" -DCMAKE_CXX_COMPILER="$cxx" >/dev/null
    cmake --build "build-$cxx" --target all wfe_match_runner_drift -j2 >/dev/null
    out=$("./build-$cxx/wfe_tests" 2>&1) && rc=0 || rc=$?
    echo "== núcleo C++ ($cxx)"; echo "$out"; exit "$rc"
  ) & pids+=($!)
  runner="$PWD/build-$cxx/wfe_match_runner"
done
for p in "${pids[@]}"; do wait "$p"; done
export WFE_MATCH_RUNNER="$runner" WFE_DRIFT_RUNNER="${runner}_drift"
fi
if [ -z "${WFE_TEST_DATABASE_URL:-}" ]; then
  bin=$(ls -d /usr/lib/postgresql/*/bin | sort -V | tail -1)
  dir=$(mktemp -d); as=()
  port=$(node -e 'const s=require("net").createServer().listen(0,"127.0.0.1",()=>{console.log(s.address().port);s.close()})')
  if [ "$(id -u)" = 0 ]; then chown postgres "$dir"; as=(setpriv --reuid=postgres --regid=postgres --init-groups); fi
  "${as[@]}" "$bin/initdb" -D "$dir/data" -U wfe -A trust >/dev/null
  "${as[@]}" "$bin/pg_ctl" -D "$dir/data" -w -l "$dir/log" -o "-p $port -k $dir -c listen_addresses=127.0.0.1" start >/dev/null
  trap '"${as[@]}" "$bin/pg_ctl" -D "$dir/data" -m immediate stop >/dev/null; rm -rf "$dir"' EXIT
  export WFE_TEST_DATABASE_URL="postgresql://wfe@127.0.0.1:$port/postgres"
fi
if [ "$part" != interface ]; then
cd backend
# Ferramentas do PostgreSQL da mesma versão do servidor ou mais novas.
export WFE_PG_BIN="${WFE_PG_BIN:-$(ls -d /usr/lib/postgresql/*/bin | sort -V | tail -1)}"
[ -d node_modules ] || npm ci
npm run -s typecheck & types=$!
# Os arquivos mais demorados primeiro, em ordem de peso medido no GitHub: por ordem de nome, vários caíam na mesma máquina e ela passava do limite.
heavy=(europe-lower clock academy-program nations loans-clubs europe loans divisions cup determinism posts press championships pace crew injuries)
files=(); for f in "${heavy[@]}"; do files+=("test/$f.test.ts"); done
for f in test/*.test.ts; do case " ${files[*]} " in *" $f "*) ;; *) files+=("$f") ;; esac; done
if [ -n "$shard" ]; then
  mine=(); for i in "${!files[@]}"; do [ $((i % ${shard#*/} + 1)) != "${shard%/*}" ] || mine+=("${files[$i]}"); done
  files=("${mine[@]}")
fi
# Um teste travado falha com o nome dele em 7 minutos, antes de o GitHub cancelar a parte inteira.
echo "== backend: ${#files[@]} arquivos"; node --test --test-concurrency=4 --test-timeout=420000 "${files[@]}" && rc=0 || rc=$?
echo "== tipos"; wait "$types"
[ "$rc" = 0 ] || exit "$rc"
cd ..
fi
[ "$part" != servidor ] || exit 0
# A partida ao vivo é testada com o motor de verdade.
if [ -z "${WFE_MATCH_RUNNER:-}" ]; then
  cmake -S sim-core -B build-interface >/dev/null
  cmake --build build-interface --target wfe_match_runner -j2 >/dev/null
  export WFE_MATCH_RUNNER="$PWD/build-interface/wfe_match_runner"
fi
[ -d backend/node_modules ] || (cd backend && npm ci)
cd web
[ -d node_modules ] || npm ci
if [ -z "$shard" ] || [ "${shard%/*}" = 1 ]; then
echo "== interface: tipos"; npm run -s typecheck
echo "== interface: unidade"; npm test -s
fi
# Navegador real, API real e o mesmo PostgreSQL. WFE_BROWSER aponta para um Chrome ou Chromium se não estiver no lugar padrão.
# Os mais demorados primeiro, para a divisão entre máquinas ficar equilibrada.
slow=(play season pitch accessibility contracts pre-contracts loans resilience live paced)
e2e=(); for f in "${slow[@]}"; do e2e+=("test/e2e/$f.test.ts"); done
for f in test/e2e/*.test.ts; do case " ${e2e[*]} " in *" $f "*) ;; *) e2e+=("$f") ;; esac; done
if [ -n "$shard" ]; then
  mine=(); for i in "${!e2e[@]}"; do [ $((i % ${shard#*/} + 1)) != "${shard%/*}" ] || mine+=("${e2e[$i]}"); done
  e2e=("${mine[@]}")
fi
echo "== interface: navegador, ${#e2e[@]} arquivos"; npm run -s build && node --test --test-concurrency=3 "${e2e[@]}"
