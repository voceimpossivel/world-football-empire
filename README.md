# World Football Empire

Simulador global de futebol 3D com gestão, formação, economia e mundo persistente.

**Estado real:** o servidor simula partidas inteiras e um mundo que anda sozinho, com ligas, copas, base, lesões, mercado, finanças e notícias; as partidas do clube de uma pessoa acontecem ao vivo, com hora marcada. Ainda não há jogo jogável: falta o cliente 3D, nada está publicado e o login real nunca foi testado. Nenhuma das 60 etapas está concluída.
Veja [o progresso](docs/WORLD_FOOTBALL_EMPIRE_MASTER_PROGRESS.md) antes de qualquer outra coisa.

| Pasta | Conteúdo |
|---|---|
| `sim-core/` | Simulação em C++20, sem dependência de Unreal. Servidor e cliente usam este código |
| `backend/` | Monólito modular em TypeScript, migrações PostgreSQL e testes |
| `client-ue/` | Contrato do cliente Unreal; o projeto nasce na etapa 11 |
| `docs/` | Os documentos permanentes, a auditoria técnica, o contrato da API e as medições |

`./scripts/check.sh` compila, verifica tipos e roda todos os testes. Requer CMake, g++ ou clang++, Node 22.18+ e PostgreSQL 16+.

## Ver o mundo andar

Em `backend/`, com o núcleo compilado e um banco vazio:

```
export WFE_DATABASE_URL=postgresql://... WFE_MATCH_RUNNER=<caminho de wfe_match_runner>
node src/app/universe/create.ts --name Teste --seed 7
node src/app/world/run.ts --universe <id> --days 30
```

O universo nasce com os clubes e atletas das Séries A e B do Brasil de 2027 ([fontes e limites](docs/DADOS_REAIS.md)); `--fictional` cria um mundo inventado.

Para o servidor (`npm start`) andar sozinho com o universo, defina o ritmo: `node src/app/world/pace.ts --universe <id> --day-minutes 60`. Ver [implantação](docs/WORLD_FOOTBALL_EMPIRE_DEPLOYMENT.md).
