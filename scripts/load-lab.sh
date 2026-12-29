#!/usr/bin/env bash
# Laboratório de carga. Rode com a máquina livre: qualquer outro trabalho muda os números.
# Ex.: ./scripts/load-lab.sh --levels=1,10,100 --extra --out=/tmp/carga.json
set -euo pipefail
cd "$(dirname "$0")/.."
cmake -S sim-core -B build-load -DCMAKE_BUILD_TYPE=Release >/dev/null
cmake --build build-load --target wfe_match_runner wfe_bench -j2 >/dev/null
./build-load/wfe_bench
cd backend
WFE_MATCH_RUNNER="$PWD/../build-load/wfe_match_runner" WFE_TEST_DATABASE_URL=unused exec node bench/load-lab.ts "$@"
