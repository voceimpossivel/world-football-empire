# World Football Empire

Simulador global de futebol 3D com gestão, formação, economia e mundo persistente.

**Estado real:** o servidor simula partidas inteiras e um mundo que anda sozinho, com ligas, copas, base, lesões, mercado, finanças e notícias; as partidas do clube de uma pessoa acontecem ao vivo, com hora marcada. Já dá para comandar um clube pelo navegador. Ainda não há jogo completo: a partida em 3D no navegador é a primeira versão, nada está publicado e o login real nunca foi testado. Nenhuma das 60 etapas está concluída.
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
./scripts/play.sh site     # publica na internet (ver docs/..._DEPLOYMENT.md)
```

Abra `http://localhost:3000`, crie a conta e assuma um clube. O mundo só anda quando você manda, em outra janela: `./scripts/play.sh dia 7` passa uma semana de uma vez; `./scripts/play.sh ritmo 20` faz cada dia durar 20 minutos, com o jogo do seu clube ao vivo, até `./scripts/play.sh ritmo parar`. `Ctrl+C` fecha e guarda tudo em `~/.world-football-empire` (como root, em `/var/lib/world-football-empire`); apagar essa pasta recomeça do zero. Um mundo guardado antes dos clubes reais continua com os inventados até você recomeçar. A cada abertura é feita uma cópia do mundo em `copias/`, na mesma pasta, e `./scripts/play.sh restaurar PASTA` volta a ela. Para ver as fotos dos atletas, rode antes `(cd web && npm ci && npm run photos)`: elas vêm do Wikimedia Commons, que limita os pedidos, e o programa continua de onde parou. O modo `local` não protege nada e serve só para a própria máquina.

## Ver o mundo andar sem a interface

Em `backend/`, com o núcleo compilado e um banco vazio:

```
export WFE_DATABASE_URL=postgresql://... WFE_MATCH_RUNNER=<caminho de wfe_match_runner>
node src/app/universe/create.ts --name Teste --seed 7
node src/app/world/run.ts --universe <id> --days 30
```

O universo nasce com 1.801 clubes de 2027 (235 do Brasil, 286 dos outros nove países da Conmebol, 934 da Europa, 206 da Ásia e da Austrália, 84 da África e 56 da América do Norte) e os atletas das Séries A e B, parte dos atletas de 61 clubes da C e da D e os da primeira divisão de sete países da Europa ([fontes e limites](docs/DADOS_REAIS.md)); `--fictional` cria um mundo inventado.

Para o servidor (`npm start`) andar sozinho com o universo, defina o ritmo: `node src/app/world/pace.ts --universe <id> --day-minutes 60`. Ver [implantação](docs/WORLD_FOOTBALL_EMPIRE_DEPLOYMENT.md).
