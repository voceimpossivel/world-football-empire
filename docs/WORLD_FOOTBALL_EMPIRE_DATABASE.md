# Banco de dados

PostgreSQL 16, três migrações, testadas em servidor real. Um schema por módulo.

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

## Pendências conhecidas

- A linha de `matches.match` ainda aceita alteração depois de concluída.
- `confederation_id` e `rule_set` ainda não verificam o universo.
- `edition` e `fixture` não conferem se a categoria da equipe bate com a da competição (etapa 08).
- Idade do atleta contra o limite da categoria não é validada (etapas 08 e 32).
- Cópia de segurança, restauração e testes de interrupção: etapa 04.
- Particionamento de `match_event`: decidir com volume medido.
