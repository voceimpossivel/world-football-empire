# World Football Empire

Simulador global de futebol 3D com gestão, formação, economia e mundo persistente.
**Estado real:** etapa 01 em andamento. Ainda não há jogo jogável, futebol simulado nem cliente 3D.
Veja [o progresso](docs/WORLD_FOOTBALL_EMPIRE_MASTER_PROGRESS.md) antes de qualquer outra coisa.

| Pasta | Conteúdo |
|---|---|
| `sim-core/` | Simulação em C++20, sem dependência de Unreal. Servidor e cliente usam este código |
| `backend/` | Monólito modular em TypeScript, migrações PostgreSQL e testes |
| `web/` | Interface de gestão em React; dados só da API |
| `client-ue/` | Contrato do cliente Unreal; o projeto nasce na etapa 11 |
| `docs/` | Os 12 documentos permanentes e a auditoria técnica |

`./scripts/check.sh` compila, verifica tipos e roda todos os testes. Requer CMake, g++ ou clang++, Node 22.18+, PostgreSQL 16+ e Chrome ou Chromium.
