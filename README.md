# World Football Empire

Simulador global de futebol 3D com gestão, formação, economia e mundo persistente.
**Estado real:** já dá para comandar um clube pelo navegador, em um mundo que anda dia a dia e com partidas simuladas pelo motor. Não há cliente 3D, e as partidas do mundo ainda não são jogadas ao vivo.
Veja [o progresso](docs/WORLD_FOOTBALL_EMPIRE_MASTER_PROGRESS.md) antes de qualquer outra coisa.

| Pasta | Conteúdo |
|---|---|
| `sim-core/` | Simulação em C++20, sem dependência de Unreal. Servidor e cliente usam este código |
| `backend/` | Monólito modular em TypeScript, migrações PostgreSQL e testes |
| `web/` | Interface de gestão em React; dados só da API |
| `client-ue/` | Contrato do cliente Unreal; o projeto nasce na etapa 11 |
| `docs/` | Os 12 documentos permanentes e a auditoria técnica |

`./scripts/check.sh` compila, verifica tipos e roda todos os testes. Requer CMake, g++ ou clang++, Node 22.18+, PostgreSQL 16+ e Chrome ou Chromium.

## Abrir na sua máquina

No Windows, use o Ubuntu dentro do WSL: no PowerShell como administrador, `wsl --install -d Ubuntu-24.04`. No Ubuntu:

```bash
sudo apt update && sudo apt install -y git gh cmake g++ curl postgresql
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash - && sudo apt install -y nodejs
gh auth login && gh repo clone voceimpossivel/world-football-empire && cd world-football-empire
./scripts/play.sh          # conta de verdade, pelo Supabase
./scripts/play.sh local    # login de teste, sem internet
```

Abra `http://localhost:3000`, crie a conta e assuma um clube. O mundo só anda quando você manda: em outra janela, `./scripts/play.sh dia 7`. `Ctrl+C` fecha e guarda tudo em `~/.world-football-empire`; apagar essa pasta recomeça do zero. O modo `local` não protege nada e serve só para a própria máquina.
