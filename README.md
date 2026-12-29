# World Football Empire

Simulador global de futebol 3D com gestão, formação, economia e mundo persistente.

<<<<<<< HEAD
**Estado real:** o servidor simula partidas inteiras e um mundo que anda dia a dia, com ligas, base, lesões, mercado e finanças. Já dá para comandar um clube pelo navegador. Ainda não há jogo completo: falta o cliente 3D, as partidas do mundo não são jogadas ao vivo, nada está publicado e o login real nunca foi testado. Nenhuma das 60 etapas está concluída.
=======
**Estado real:** o servidor simula partidas inteiras e um mundo que anda sozinho, com ligas, copas, base, lesões, mercado, finanças e notícias; as partidas do clube de uma pessoa acontecem ao vivo, com hora marcada. Ainda não há jogo jogável: falta o cliente 3D, nada está publicado e o login real nunca foi testado. Nenhuma das 60 etapas está concluída.
>>>>>>> origin/claude/mundo-integrado
Veja [o progresso](docs/WORLD_FOOTBALL_EMPIRE_MASTER_PROGRESS.md) antes de qualquer outra coisa.

| Pasta | Conteúdo |
|---|---|
| `sim-core/` | Simulação em C++20, sem dependência de Unreal. Servidor e cliente usam este código |
| `backend/` | Monólito modular em TypeScript, migrações PostgreSQL e testes |
| `web/` | Interface de gestão em React; dados só da API |
| `client-ue/` | Contrato do cliente Unreal; o projeto nasce na etapa 11 |
| `docs/` | Os documentos permanentes, a auditoria técnica, o contrato da API e as medições |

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

Abra `http://localhost:3000`, crie a conta e assuma um clube. O mundo só anda quando você manda, em outra janela: `./scripts/play.sh dia 7` passa uma semana de uma vez; `./scripts/play.sh ritmo 20` faz cada dia durar 20 minutos, com o jogo do seu clube ao vivo, até `./scripts/play.sh ritmo parar`. `Ctrl+C` fecha e guarda tudo em `~/.world-football-empire`; apagar essa pasta recomeça do zero. O modo `local` não protege nada e serve só para a própria máquina.

## Ver o mundo andar sem a interface

Em `backend/`, com o núcleo compilado e um banco vazio:

```
export WFE_DATABASE_URL=postgresql://... WFE_MATCH_RUNNER=<caminho de wfe_match_runner>
node src/app/universe/create.ts --name Teste --seed 7 --countries 1 --confederations 1 --clubs 10 --divisions 1
node src/app/world/run.ts --universe <id> --days 30
```

Para o servidor (`npm start`) andar sozinho com o universo, defina o ritmo: `node src/app/world/pace.ts --universe <id> --day-minutes 60`. Ver [implantação](docs/WORLD_FOOTBALL_EMPIRE_DEPLOYMENT.md).
