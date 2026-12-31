# Banco de dados

PostgreSQL 16, migrações numeradas em `backend/migrations`, testadas em servidor real. Um schema por módulo.

## Tabelas essenciais

| Schema | Tabelas | Garante |
|---|---|---|
| platform | event, event_consumption, event_cursor, audit | eventos imutáveis; efeito único por consumidor; event_cursor é só um atalho até onde cada um já recebeu tudo, e apagar entregas o zera |
| world | universe, confederation, country, season_turn | universos oficial, personalizado e competitivo separados; relógio que só anda um dia; semente imutável; resumo de cada virada |
| world | pace | ritmo de cada universo em tempo real: duração do dia, prazo da escalação, horários, velocidade e falhas |
| world | universe_version, universe_version_change | versão de cada universo e histórico imutável das mudanças |
| identity | app_user, external_identity, session, used_login_token | sem senhas nem e-mail; só o hash do token; login de uso único |
| multiplayer | presence | descartável, não vai para o log do banco |
| infrastructure | stadium, home, show, venue_request, venue | estádio e dono, casa de cada clube, shows, pedidos do mandante e onde cada partida foi jogada (migração 0080) |
| clubs | club, team, team_category | 12 categorias; origem do conteúdo, reputação, perfil e estádio de cada clube |
| clubs | reputation_change | uma linha imutável por clube e temporada, com a origem de cada parte; a reputação do clube só muda por ela |
| permissions | club_role, role_permission, role_invite, operator | cargos por convite; um clube por pessoa em cada universo; operador do jogo é papel à parte |
| players | player, attribute_history | evolução inteira do atleta |
| contracts | contract, season_decision | um atleta, um clube por dia; motivo de cada decisão da virada |
| contracts | offer, release | resposta do atleta a cada proposta, no máximo três por mês; dispensa só com o contrato encerrado e a multa paga |
| finance | account, transaction, entry | partidas dobradas, idempotentes e imutáveis; saldo mantido pelo banco; caixa nunca negativo |
| finance | closing, market, distress | um fechamento por mês; tamanho fixo do mercado do país; períodos de aperto |
| finance | recovery | acordo de dívida, no máximo um aberto por clube, sempre igual ao razão; clube em acordo não compra |
| competitions | rule_set, table_rule, regulation, competition, edition, entry, tie, result, final_standing, award, feed, season_hold | regulamento versionado e imutável; inscrição, chave, resultado contado uma vez e classificação final |
| calendar | fixture, team_day, edition_window | no máximo um jogo por equipe por dia |
| matches | live, checkpoint, live_event (provisórias); rollback, command_void, control_change, failure | continuidade da partida ao vivo |
| matches | kickoff | hora, velocidade e prazo da partida ao vivo do calendário; imutável |
| matches | replay_cache, replay_keyframe (descartáveis) | navegação no replay |
| matches | match, lineup, command, match_event, player_stats, state_track, attendance | tudo que é preciso para o replay; motor usado, trilha de hashes e público |
| matches | preferred_lineup, preferred_player | escalação que a pessoa deixou pronta, com versão |
| academy | squad_member, potential_estimate, training_plan, training_session | potencial é faixa com confiança; plano semanal de cada equipe |
| academy | investment, tryout, tryout_candidate | investimento só muda no futuro, em meses inteiros, e viaja na exportação do universo; candidato de peneira assina uma vez, e seus atributos são ocultos |
| transfers | loan | acordo de empréstimo; só muda uma vez, na volta antecipada; o atleta não tem dois empréstimos ao mesmo tempo |
| academy | clock, growth_profile, progress, condition, match_minutes | dia e semana não se repetem nem se pulam; perfil de crescimento oculto |
| staff | coach, match_plan, idol, post_term | ídolos reais do clube e os cargos que ocupam no jogo: um por cargo e um cargo por pessoa em cada universo, falecido nunca, sempre até o fim de um mês; um treinador por clube; plano de jogo com os motivos, só acréscimo. Ordem sem usuário em `matches.command` é do treinador da IA e o banco a recusa em clube de pessoa |
| medical | injury | uma lesão aberta por atleta; ninguém lesionado na escalação; data real de volta oculta |
| press | news | modelo e parâmetros, nunca o texto; o banco confere o fato de origem; o mesmo fato não vira notícia duas vezes |
| transfers | season_window, country_window, negotiation, move, transfer | janelas, propostas e lances imutáveis; proteção de menores; transferência nunca pela metade |

## Escolhas

- **Dinheiro** em centavos (`bigint`). O banco recusa, no commit, lançamento que não soma zero.
- **`universe_id` nas chaves compostas:** contrato, equipe e jogo não conseguem misturar universos.
- **Contratos sobrepostos** são barrados por restrição de exclusão, inclusive em gravações simultâneas.
- **Potencial real não existe no banco.** Só há estimativas, por clube e data, e fatores de crescimento ocultos em `academy.growth_profile`.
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

## Migrações conferidas

`public.schema_migration` guarda o SHA-256 de cada migração aplicada, sem distinguir quebras de linha do Windows. O backend não inicia, e nada é alterado, se um arquivo aplicado mudou ou sumiu, ou se o banco tem migração que o código não conhece. Banco anterior às somas adota as atuais na primeira execução: o que mudou antes disso não é detectável. Migração com número menor que as já aplicadas ainda é aceita, porque frentes paralelas reservam números:

| Faixa | Assunto |
|---|---|
| 0001 a 0005 | base: modelo, contas, determinismo, integridade, continuidade da partida |
| 0006 a 0019 | mundo |
| 0020 a 0039 | consolidação: versões, operação, replay, transmissão, operador |
| 0040 em diante | mundo: imprensa (0040), índices (0041), ritmo (0042), contratos pela pessoa (0043), notícia de zebra na copa (0044), carência, tetos e limites do mercado (0045), treinadores (0046), cartões e suspensões (0050), divisão nacional em fases (0051), estaduais (0052), torneios em fases (0048; a 0047 é dos clubes reais); janela de transferência por país (0053); campeonato que entra no mundo já em andamento e mata-mata que só decide vaga (0054); três e quatro turnos na mesma fase (0055); seleções (0056): `clubs.team` passa a ser de um clube ou de um país, nunca dos dois, e `academy.call_up` guarda cada convocação, sem duas ao mesmo tempo para o mesmo atleta e só do próprio país; nomes das repescagens da Europa em mundos salvos (0057) |
| 0070 | o que pesa na partida: moral e fôlego na escalação, torcida e VAR na partida |
| 0071 | mata-mata: prorrogação, pênaltis e gols da ida; placar dos 90 minutos e da disputa |
| 0072 | condição da ordem: só vale perdendo, empatando, vencendo ou com jogador a menos |
| 0090 a 0099 | gestão do elenco profissional; lista em [GESTAO_DO_ELENCO.md](GESTAO_DO_ELENCO.md) |
| 0110 a 0119 | ambição do atleta, pré-contrato e insatisfação; regras em [AMBICAO_E_CONTRATOS.md](AMBICAO_E_CONTRATOS.md) |
| 0120 | investimento na base viaja na importação do universo; roda depois da 0100, que cria a tabela |

Torneio em fases (formato `staged`): `regulation` guarda o regulamento como documento imutável; `entry.pool` diz por que caminho o clube entrou; `award` guarda as vagas decididas e `feed` as leva a outro torneio; `calendar.stage_days` tem o dia ideal de cada data. Grupos e chave não são gravados à parte: são refeitos dos resultados.

Cartões (`discipline`): `booking` resume os cartões de cada atleta por partida de campeonato, com o trecho da contagem de amarelos; `suspension` tem uma linha por jogo fora, cumprida no jogo seguinte do clube do atleta na mesma edição. Um gatilho em `matches.lineup` recusa suspenso. Só contam jogos encerrados depois da migração 0050.

A inscrição não tem tabela: `src/app/world/registration.ts` decide pelos contratos, pelo calendário e pelos minutos jogados. O banco não recusa atleta não inscrito na escalação, ao contrário do suspenso.

A copa não tem tabela própria: usa as de `competitions`. Universo anterior a ela ganha a sua na virada seguinte.

## Versão por universo

- Cada universo tem uma versão, que sobe de um em um. Os passos ficam em código (`UNIVERSE_STEPS`, em `src/app/universe-version.ts`); **a lista está vazia**: nenhum universo publicado precisou de passo.
- Passo **automático** é aplicado sozinho. Passo **assistido** exige aprovação com autor e justificativa, válida só para ele. Sem aprovação, o universo fica como está, na versão antiga.
- Cada passo roda em uma transação com o registro da nova versão: ou acontece inteiro, uma única vez, ou não acontece. O erro de um universo não impede os outros.
- Universo novo deve ser criado por `createUniverse`, que o põe na versão atual. Inserido direto na tabela, conta como versão 1.
- Código que altera regra do mundo precisa consultar a versão do universo e manter o comportamento antigo enquanto houver universo nele.

## Exportação de um universo

`node src/app/universe-transfer.ts export <universo> <pasta>` ou `import <pasta>`, com `WFE_DATABASE_URL`. A pasta tem um arquivo `.jsonl` por tabela e o `manifest.json` (formato 1, migrações, linhas e SHA-256 de cada arquivo).

- **O que entra:** toda tabela que alcança `world.universe` por chaves estrangeiras, lidas do catálogo do PostgreSQL. Tabela, coluna com cara de referência ou chave única global que ninguém classificou em `src/app/universe-catalog.ts` interrompe a exportação e um teste.
- **Ids:** no arquivo são números de ordem; no destino, novos. A importação cria sempre um universo novo e convive com outros.
- **Conferência:** a importação roda em uma transação, com os gatilhos ligados, e no fim exporta o que gravou. Se um byte diferir do manifesto, tudo é desfeito. Isso detecta corrupção, não fraude: o manifesto não é assinado.
- **Pessoas não viajam:** contas, sessões, identidades, presença, cargos e auditoria ficam fora. Quem deu uma ordem, desfez um trecho ou aprovou uma versão vira um número no arquivo e, no destino, uma conta `apagado-…` já encerrada. Os cargos precisam ser dados de novo. Textos livres, como a nota de um rollback, vão como estão.
- **Clube de pessoa chega como clube de IA**, sem as escalações preferidas nem os convites.
- **O mundo continua igual.** Um teste exporta um universo que viveu um ano, importa com outros ids e confere que os dois contam a mesma história até o ano seguinte. A importação refaz o caminho do relógio pelas viradas; a migração 0015 permite que só a transação que cria o clube traga o passado financeiro dele.
- **Partida em andamento impede a exportação.** Inclui partida criada e ainda não iniciada, e resultado ainda não entregue à competição. Excluí-los em silêncio perderia jogo do calendário.
- **Ritmo e horários não viajam:** são da instalação de origem. No destino, o universo fica parado até alguém definir o ritmo.
- **Fora também:** fila de eventos, checkpoints e falhas de servidor. O efeito dos eventos já está nos dados, mas um evento ainda não consumido por outro motivo não é entregue no destino.
- **Chaves de idempotência** ganham o prefixo `imported:<exportação>:`. Elas podem citar ids da origem, e uma coincidência faria o destino ignorar um lançamento legítimo.
- **Regulamentos** iguais são reaproveitados; mesmo nome e versão com conteúdo diferente é recusado.
- **Só importa com as mesmas migrações da exportação.** Para uma pasta antiga: importar com o código daquela época em banco vazio, atualizar o banco e exportar de novo.

### Volume de muitas temporadas

`node bench/volume-lab.ts`, em `backend/`, cria um universo com linhas inventadas, só para dar tamanho, e mede cada operação em processo próprio, com `fsync` ligado. Resultado em `docs/load/volume-universo.json`. 100 clubes, 1.900 partidas por temporada, 100 lances por partida:

| Temporadas | Partidas | Banco | Exportar | Importar e conferir | Copiar | Restaurar e conferir |
|---|---|---|---|---|---|---|
| 10 | 19.000 | 393 MB | 35 s | 1 min 48 s | 5 s | 7 s |
| 50 | 95.000 | 1,9 GB | 3 min 21 s | 9 min 2 s | 18 s | 30 s |
| 100 | 190.000 | 3,7 GB | 5 min 48 s | 18 min 44 s | 33 s | 55 s |

- O tempo cresce em proporção às linhas. A memória do Node fica entre 310 e 360 MB nos três tamanhos.
- A importação é uma única transação longa. Num servidor em uso ela atrasa a limpeza do banco: prefira fazê-la fora do horário de jogo.
- A pasta exportada ocupa mais que o banco (5,2 GB para 100 temporadas); não é comprimida.
- **Universo padrão recém-fundado** (168 clubes, 10.752 atletas, antes do sub-15): 15,6 MB, ou 1,2 MB com gzip; exporta em 1,0 s e importa em 3,1 s, na máquina de nuvem.
- **Não medido:** o universo padrão depois de anos jogados, e o efeito em partidas ao vivo no mesmo banco.

## Pendências conhecidas

- A idade usa o ano de nascimento. Regulamentos com outra data de corte ou com atletas acima da idade ainda não existem.
- `src/app/integrity.ts` não confere saldo contra lançamentos, transferências, lesões, acordos nem notícias; essas regras dependem só dos gatilhos.
- Universo sem linhas em `transfers.season_window` não tem mercado; `openWindows` as cria, mas não há comando para universos antigos.
- `rule_set` é um catálogo comum a todos os universos, imutável; regulamento privado de universo personalizado fica para a etapa 58.
- Nenhuma chave impede `academy.potential_estimate` de juntar atleta e clube de universos diferentes; a exportação recusa esse caso.
- Particionamento de `match_event`: decidir medindo as consultas do histórico; exportar e copiar 19 milhões de linhas funcionou sem ele.

## Mundos de pessoas (0130)
`permissions.private_world` guarda modo, anfitrião, limite, convite e fechamento de cada mundo criado por uma pessoa; `permissions.world_member`, quem está nele e até que dia deixou o mundo andar (`ready_until`). `world.pace` ganha `by_hand` e `go_until`. As duas tabelas novas não entram na exportação de universo: quem importa o mundo não importa as pessoas. A 0131 acrescenta o prazo de espera (`wait_hours`, `moves_at`) e a última resposta de cada membro (`answered_at`).
