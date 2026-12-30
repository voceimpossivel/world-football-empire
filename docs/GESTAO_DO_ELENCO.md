# Gestão do elenco profissional

Notas desta frente ficam aqui, para não disputar os documentos comuns.

## Regras

`GET /v1/teams/{teamId}/squad-life` reúne o que quem treina precisa ver, e cinco ações mudam o grupo. Regras em `src/modules/squad/rules.ts`; os números são **suposições de projeto**.

- **Moral explicada.** Cada atleta mostra as partes da própria moral: fase da equipe, minutos, papel, conversas, braçadeira e o quanto o capitão segura.
- **Fase da equipe.** Vale a surpresa: o placar contra o que a diferença de reputação costuma dar. O que se espera saiu de 3.269 jogos do mundo real com o motor (`bench/mood-lab.ts`): quem tem 20 pontos ou mais de vantagem faz 69% dos pontos possíveis, com empate valendo meio, e não os 91% que a conta antiga esperava; por isso os clubes grandes viviam em baixa mesmo ganhando. Vencer ou perder por um gol pesa menos do que por três.
- **Papel combinado** (peça-chave, titular, rodízio, reserva ou promessa). Prometer mais do que ele se acha anima na hora e cobra minutos depois. Rebaixar abate, e ele só aceita metade da redução. Um papel novo só depois de 30 dias.
- **Conversas** (elogiar, cobrar, encorajar, explicar): três por semana em cada equipe e uma a cada 14 dias com o mesmo atleta. O efeito depende do momento, passa em 28 dias e perde força quando o assunto se repete. Cada atleta responde melhor a um assunto, que só aparece depois da primeira conversa.
- **Capitão.** Calma, experiência e tempo de clube fazem um líder, que segura até um quarto da moral ruim da equipe. Quem perde a braçadeira se abate.
- **Teto.** Papel, conversas e braçadeira, juntos, mexem no máximo 0,25 na moral, de -1 a 1. Conversar não substitui jogar bem.
- **Consequências.** A moral vai a campo, muda a evolução da semana em até 10% e pesa no salário pedido na renovação.
- **Adaptação.** Quem sobe da base com até 21 anos passa e se posiciona pior no começo, até 6%. O efeito some em 180 dias ou 1.350 minutos.
- **Mentor** (`PUT /v1/teams/{teamId}/players/{playerId}/mentor`). Um atleta de 26 anos ou mais, com liderança de pelo menos 0,55, cuida de um garoto que faz até 21 anos na temporada. Cada dia com ele vale um dia e meio na adaptação ao profissional, e a evolução da semana fica 3% maior depois de sete dias. Cada mentor cuida de um só, com no máximo três por equipe; trocar pede 30 dias desde a última escolha, mesmo depois de encerrar; encerrar pode a qualquer hora. Acaba sozinho quando um dos dois deixa a equipe.
- **Comissão técnica** (`GET /v1/clubs/{clubId}/crew`). Quem gere cargos contrata, por mês, um preparador físico (1 a 3 pontos a mais de recuperação por noite, de meio em meio conforme o nível, em todas as equipes), um fisioterapeuta (4% a 20% menos tempo fora e menos recaída) e um auxiliar (evolução do profissional 1% a 5% melhor). São pessoas inventadas, de nível 1 a 5, com três candidatos por função a cada mês; clube de mais nome atrai gente melhor.
- **Estatísticas do atleta** (`GET /v1/players/{playerId}/stats` e `GET /v1/teams/{teamId}/stats`). O motor conta por atleta e o servidor guarda por partida: minutos, gols, assistências, chutes, passes, desarmes, interceptações, faltas, defesas, gols sofridos com ele em campo, distância e cartões. A nota vai de 0 a 10, parte de 6,55 e só existe a partir de 10 minutos; compara o volume com o normal da função. Em 120 partidas do motor com elencos reais, a média ficou perto de 6,7, quem marca perto de 8 e o melhor em campo perto de 8,4. Partidas anteriores à migração 0092 têm só o que a súmula diz: o resto vem nulo, nunca zero. Tudo é público para quem enxerga o universo.
- **Clubes de IA** não contratam comissão, não conversam, não combinam papéis nem escolhem mentor; o capitão é o atleta mais indicado.

**Medido** com o motor real, só com clubes de IA (`backend/bench/squad-lab.ts`): três mundos, as mesmas sementes, a segunda temporada, 597 jogos adultos.

| | Antes | Depois |
|---|---|---|
| Titulares que entram com menos de 75% de condição | 1,3% | 0,3% |
| Desvio da moral dos titulares; pior caso | 0,27; -1 | 0,23; -0,8 |
| Lesões em jogo por mil horas | 33,0 | 32,5 |
| Pontos ganhos por atleta de até 23 anos no ano | 1,40 | 1,41 |
| Gols por jogo; vitórias do mandante | 2,30; 42,9% | 2,21; 40,2% |

As diferenças de lesões, gols e mando cabem no acaso desta amostra.

**Uma pessoa cuidando do elenco** contra a mesma pessoa parada (`backend/bench/manage-lab.ts`): em 1.194 jogos, nenhum ganho claro de pontos (-0,09 por jogo, erro de 0,06), e com comissão também não (-0,05, erro de 0,06). A comissão reduziu os dias de lesão de 632 para 535 e melhorou a evolução. Prometer papel de peça-chave a muitos piora a moral. É o ponto mais fraco desta parte do jogo.

## Banco

Migrações 0090 a 0099 são desta frente.

| Migração | O que traz |
|---|---|
| 0090 | plano individual de treino, papel combinado, capitão e conversas |
| 0091 | comissão técnica contratada por mês |
| 0092 | o que cada atleta fez em cada partida, com nota; refaz pela súmula o que já foi jogado |
| 0093 | mentor de um garoto |

## Testes

- `test/squad-life.test.ts`: regras puras, permissões, prazos, limite semanal sob concorrência, soma das partes igual à moral, a conta do banco igual à do modelo, mentor, exportação e importação.
- `test/crew.test.ts`: contratação e saída, candidatos estáveis no mês, e dois mundos iguais, um com comissão.
- `test/player-stats.test.ts`: conta da nota, soma dos gols igual ao placar, a migração refazendo o mesmo pela súmula.
- Medidores em `backend/bench`: `squad-lab` (condição, lesões, moral e evolução por idade), `manage-lab` (uma pessoa cuidando), `mood-lab` (moral da equipe) e `career-lab` (muitos anos, com motor de mentira).
