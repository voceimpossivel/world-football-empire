#!/usr/bin/env bash
# Diz ao GitHub quais partes dos testes a mudança pede. Lê os arquivos do último commit contra o primeiro pai
# (no PR, o commit de junção: é o PR inteiro). Sem lista, roda tudo.
set -euo pipefail
changed=${1-$(git diff --name-only --no-renames HEAD^1 HEAD)}
has() { grep -Eq "$1" <<< "$code"; }
server=false interface=false engine=false
code=$(grep -v '\.md$' <<< "$changed" || true)
if [ -z "$changed" ] || has '^(\.github|scripts)/'; then
  server=true interface=true engine=true
elif [ -n "$code" ]; then
  if has '^sim-core/'; then engine=true interface=true; fi
  if grep -Ev '^(web|docs)/' <<< "$code" | grep -q . || has '^docs/api/'; then server=true; fi
  if has '^(web|backend/src|backend/migrations|docs/api)/'; then interface=true; fi
fi
printf 'server=%s\ninterface=%s\nengine=%s\n' "$server" "$interface" "$engine"
