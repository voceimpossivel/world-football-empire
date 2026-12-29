#!/usr/bin/env bash
# Compila o núcleo de várias formas. As seguras devem reproduzir a referência; as inseguras devem ser recusadas.
set -uo pipefail
cd "$(dirname "$0")/../sim-core"
dir=$(mktemp -d); trap 'rm -rf "$dir"' EXIT
checked=--quick
strict="-ffp-contract=off -fno-fast-math"
case "$(uname -m)" in
  x86_64) native="-march=x86-64-v3" ;;  # AVX2 e FMA
  # Em ARM os sanitizers passaram de 13 minutos no conjunto que leva um em x86: lá, só o conjunto breve.
  *) native="-mcpu=native"; checked=--brief ;;
esac
build() { "$1" -std=c++20 -Iinclude -DWFE_REFERENCE_FILE='"tests/reference.txt"' $2 src/*.cpp tests/*.cpp -pthread -o "$3" 2>"$3.log"; }
same() { # nome, compilador, opções, conjunto de testes
  if build "$2" "$strict $3" "$dir/$1" && "$dir/$1" "${4:---quick}" >"$dir/$1.out" 2>&1; then echo "ok    $1: reproduz a referência"
  else echo "FALHA $1"; tail -5 "$dir/$1.log" "$dir/$1.out" 2>/dev/null; touch "$dir/failed"; fi
}
refused() { # nome, compilador, opções, motivo esperado
  if ! build "$2" "$3" "$dir/$1"; then grep -q "sim-core exige" "$dir/$1.log" && { echo "ok    $1: não compila"; return; }
  elif ! ("$dir/$1"; exit $?) >"$dir/$1.out" 2>&1 && grep -q "$4" "$dir/$1.out"; then echo "ok    $1: recusado ao executar"; return; fi
  echo "FALHA $1: deveria ser recusado"; tail -5 "$dir/$1.log" "$dir/$1.out" 2>/dev/null; touch "$dir/failed"
}
for cxx in g++ clang++; do
  command -v "$cxx" >/dev/null || { echo "AVISO: $cxx ausente, pulado"; continue; }
  same "$cxx-O0" "$cxx" "-O0" &
  same "$cxx-O3-native" "$cxx" "-O3 $native" &
  # Só g++: o pacote do clang nem sempre traz as bibliotecas dos sanitizers.
  [ "$cxx" = g++ ] && same "$cxx-sanitizers" "$cxx" "-O1 -g -fsanitize=address,undefined -fno-sanitize-recover=all" "$checked" &
  wait
  refused "$cxx-fast-math" "$cxx" "-O2 -ffast-math" "" &
  refused "$cxx-fma" "$cxx" "-O2 $native -ffp-contract=fast" "multiply-add is fused" &
  wait
done
[ ! -e "$dir/failed" ]
