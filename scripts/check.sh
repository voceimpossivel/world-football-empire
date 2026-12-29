#!/usr/bin/env bash
# Verificação completa. Usa WFE_TEST_DATABASE_URL se existir; senão, sobe um PostgreSQL temporário.
set -euo pipefail
cd "$(dirname "$0")/.."
runner=
for cxx in g++ clang++; do
  command -v "$cxx" >/dev/null || { echo "AVISO: $cxx ausente, pulado"; continue; }
  cmake -S sim-core -B "build-$cxx" -DCMAKE_CXX_COMPILER="$cxx" >/dev/null
  cmake --build "build-$cxx" -j"$(nproc)" >/dev/null
  echo "== núcleo C++ ($cxx)"; "./build-$cxx/wfe_tests"
  runner="$PWD/build-$cxx/wfe_match_runner"
done
export WFE_MATCH_RUNNER="$runner"
if [ -z "${WFE_TEST_DATABASE_URL:-}" ]; then
  bin=$(ls -d /usr/lib/postgresql/*/bin | sort -V | tail -1)
  dir=$(mktemp -d); as=()
  if [ "$(id -u)" = 0 ]; then chown postgres "$dir"; as=(setpriv --reuid=postgres --regid=postgres --init-groups); fi
  "${as[@]}" "$bin/initdb" -D "$dir/data" -U wfe -A trust >/dev/null
  "${as[@]}" "$bin/pg_ctl" -D "$dir/data" -w -l "$dir/log" -o "-p 54329 -k $dir -c listen_addresses=127.0.0.1" start >/dev/null
  trap '"${as[@]}" "$bin/pg_ctl" -D "$dir/data" -m immediate stop >/dev/null; rm -rf "$dir"' EXIT
  export WFE_TEST_DATABASE_URL="postgresql://wfe@127.0.0.1:54329/postgres"
fi
cd backend
[ -d node_modules ] || npm ci
echo "== tipos"; npm run -s typecheck
echo "== backend"; npm test -s
