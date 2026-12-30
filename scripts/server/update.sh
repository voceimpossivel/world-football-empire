#!/usr/bin/env bash
# Traz o main para o servidor publicado, com cópia do banco antes e volta sozinha se o jogo não abrir. Roda como root, por wfe-update.timer.
set -euo pipefail
app=${WFE_APP:-/opt/world-football-empire} data=${WFE_DATA:-/var/lib/wfe}
api=https://api.github.com/repos/voceimpossivel/world-football-empire
as() { runuser -u wfe -- env HOME="$data" "$@"; } # runuser mantém o HOME do root, que ele não pode ler
main() {
  cd "$app"
  local old new
  old=$(as git rev-parse HEAD); as git fetch -q origin main
  # A versão mais nova do main que passou em todos os testes do GitHub e que não falhou aqui. A última pode ainda estar em teste.
  for c in $(as git rev-list --first-parent -n 20 "$old..FETCH_HEAD"); do
    if [ "$(cat "$data/refused" 2>/dev/null || true)" != "$c" ] && passed "$c"; then new=$c; break; fi
  done
  [ -n "${new:-}" ] || { echo "nada novo aprovado depois de $old"; return 0; }
  systemctl stop wfe
  # Com o banco parado, copiar a pasta é uma cópia fiel. Guarda só a última.
  rm -rf "$data/before"; cp -a "$data/game/pg" "$data/before"
  if install_version "$new" && systemctl start wfe && healthy; then echo "atualizado: $old -> $new"; return 0; fi
  echo "$new não abriu; voltando para $old" >&2
  systemctl stop wfe || true
  rm -rf "$data/game/pg"; cp -a "$data/before" "$data/game/pg"; echo "$new" > "$data/refused"
  install_version "$old"; systemctl start wfe; healthy
  return 1
}
passed() {
  curl -fsS "$api/commits/$1/check-runs?per_page=100" | node -e '
    const r = JSON.parse(require("fs").readFileSync(0, "utf8")).check_runs;
    process.exit(r.length && r.every((c) => c.status === "completed" && ["success", "skipped", "neutral"].includes(c.conclusion)) ? 0 : 1)'
}
install_version() { as git checkout -q --detach "$1" && (cd backend && as npm ci --loglevel=error --no-audit --no-fund) && (cd web && as npm ci --loglevel=error --no-audit --no-fund); }
healthy() { for _ in $(seq 90); do [ "$(curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:3000/v1/universes)" != 401 ] || return 0; sleep 5; done; return 1; }
{ main; exit; } # numa linha só: este arquivo muda durante a troca de versão
