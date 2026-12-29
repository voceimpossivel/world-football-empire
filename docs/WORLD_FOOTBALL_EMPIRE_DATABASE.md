# Banco de dados

PostgreSQL 16, quatro migrações, testadas em servidor real. Um schema por módulo.

## Tabelas essenciais

| Schema | Tabelas | Garante |
|---|---|---|
| platform | event, event_consumption, audit | eventos imutáveis; efeito único por consumidor |
| world | universe, confederation, country | universos oficial, personalizado e competitivo separados |
| identity | app_user, external_identity, session | sem senhas nem e-mail; só o hash do token |
| multiplayer | presence | descartável, não vai para o log do banco |
| clubs | club, team, team_category | 12 categorias; origem do conteúdo em cada clube |
| permissions | club_role, role_permission | vários administradores por clube |
| players | player, attribute_history | evolução inteira do atleta |
| contracts | contract | um atleta, um clube por dia |
| finance | account, transaction, entry | partidas dobradas, idempotentes e imutáveis |
| competitions, calendar | rule_set, competition, edition, fixture | regulamento versionado e imutável |
| matches | live, checkpoint (provisórias); rollback, command_void, control_change | continuidade da partida ao vivo |
| matches | match, lineup, command, match_event, state_track | tudo que é preciso para o replay; motor usado e trilha de hashes |
| academy | squad_member, potential_estimate, training_session | potencial é faixa com confiança |

## Escolhas

- **Dinheiro** em centavos (`bigint`). O banco recusa, no commit, lançamento que não soma zero.
- **`universe_id` nas chaves compostas:** contrato, equipe e jogo não conseguem misturar universos.
- **Contratos sobrepostos** são barrados por restrição de exclusão, inclusive em gravações simultâneas.
- **Potencial real não existe no banco.** Só há estimativas, por clube e data.
- **Escalação congelada na partida:** evolução posterior do atleta não altera o replay.
- **Histórico permanente** com gatilhos contra alteração. Um administrador do banco ainda pode desligá-los; o replay denuncia mudança nos dados de partida.

- **Trilha de hashes** em uma linha por partida, 4,3 kB para 90 minutos, em vez de guardar estados.

## Regras de elegibilidade e travas (migração 0004)

- Jogo de competição só aceita equipes da categoria da competição. Amistoso é livre.
- Escalação recusa atleta de outro universo, de outro gênero ou acima da idade da categoria.
- Configuração da partida não muda depois de criada. Partida encerrada não aceita alteração, comando, escalação nem súmula.
- Tabelas imutáveis também recusam `TRUNCATE`.

## Cópia e restauração

`node src/app/backup.ts create|restore <pasta>`, com `WFE_DATABASE_URL`. A cópia guarda um instante único do banco, mesmo com o jogo em uso, e um resumo de cada tabela. A restauração exige banco vazio, roda em uma transação e só termina se todas as tabelas conferirem. Presença não é copiada.

## Pendências conhecidas

- A idade usa o ano de nascimento. Regulamentos com outra data de corte ou com atletas acima da idade entram na etapa 08.
- Uma equipe ainda pode ter dois jogos no mesmo dia (etapa 08).
- `rule_set` é um catálogo comum a todos os universos, imutável; regulamento privado de universo personalizado fica para a etapa 58.
- Particionamento de `match_event`: decidir com volume medido.
