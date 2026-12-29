#!/usr/bin/env bash
# Roda só alguns arquivos de teste do backend, com PostgreSQL próprio e o núcleo já compilado: scripts/dev-test.sh test/x.test.ts [padrão]
set -euo pipefail
cd "$(dirname "$0")/.."
export WFE_MATCH_RUNNER="$PWD/build-clang++/wfe_match_runner" WFE_DRIFT_RUNNER="$PWD/build-clang++/wfe_match_runner_drift"
export WFE_PG_BIN="${WFE_PG_BIN:-$(ls -d /usr/lib/postgresql/*/bin | sort -V | tail -1)}"
dir=$(mktemp -d); as=()
port=$(node -e 'const s=require("net").createServer().listen(0,"127.0.0.1",()=>{console.log(s.address().port);s.close()})')
if [ "$(id -u)" = 0 ]; then chown postgres "$dir"; as=(setpriv --reuid=postgres --regid=postgres --init-groups); fi
"${as[@]}" "$WFE_PG_BIN/initdb" -D "$dir/data" -U wfe -A trust >/dev/null
"${as[@]}" "$WFE_PG_BIN/pg_ctl" -D "$dir/data" -w -l "$dir/log" -o "-p $port -k $dir -c listen_addresses=127.0.0.1" start >/dev/null
trap '"${as[@]}" "$WFE_PG_BIN/pg_ctl" -D "$dir/data" -m immediate stop >/dev/null; rm -rf "$dir"' EXIT
export WFE_TEST_DATABASE_URL="postgresql://wfe@127.0.0.1:$port/postgres"
cd backend
node --test --test-name-pattern="${2:-.}" "$1"
