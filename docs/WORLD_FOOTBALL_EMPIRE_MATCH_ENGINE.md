# Motor de partidas

## O que existe

Uma partida inteira de 11 contra 11, a 50 Hz, sem gráficos. O placar só muda quando a bola cruza a linha do gol. Nenhum resultado é sorteado: o acaso entra apenas como **erro** (de execução, de percepção e de avaliação), e o tamanho do erro vem dos atributos, da pressão e do cansaço.

| Área | Como funciona | Arquivo |
|---|---|---|
| Bola e jogador | alcance por altura e velocidade da bola, domínio com erro, desvio no corpo, traves, desarme em que o pé encontra a bola, o rival ou nada | `contact.cpp` |
| Quem tem a bola | lista passes (no pé, no espaço, pelo alto), finalizações, conduções em oito direções e chutão; estima cada um e executa o melhor, com erro | `decide.cpp` |
| Quem está sem ela | antecipa a bola, apoia, marca, pressiona e cobre; o goleiro fecha o ângulo, lê o chute com erro e se lança | `move.cpp` |
| Árbitro | saída de bola, lateral, tiro de meta, escanteio, impedimento, falta, pênalti, amarelo, vermelho, recuo ao goleiro e toque duplo de quem reinicia | `rules.cpp` |
| Partida | comandos, trocas só com a bola parada, intervalo, súmula, estatísticas, checkpoint | `match.cpp` |

Os 11 atributos têm os mesmos nomes de `players.attribute_history`, mais a altura.

## O que não existe

Acréscimos, vantagem, barreira escolhida pelo treinador, prorrogação, pênaltis de desempate, lesão, pé preferido, campo de visão, personalidade, clima além do gramado, treinador de IA que troca ou muda a tática, e árbitro com perfil próprio. O pênalti marcado no último instante não estende o tempo. Só três formações (4-4-2, 4-3-3, 3-5-2), e o titular ocupa a posição da ordem na lista.

## Determinismo

- Só `+ - * /` e `sqrt`; funções trigonométricas da biblioteca padrão são proibidas no núcleo.
- Sem fusão de multiplicação e soma (`-ffp-contract=off`, `/fp:strict`).
- Sorteio inteiro (SplitMix64) com semente da partida.
- Um sorteio por comando: a ordem entre operandos de uma conta muda de um compilador para outro. Este erro aconteceu, e a referência o pegou entre g++ e clang.
- Entrada com NaN ou infinito é recusada.
- **Hash encadeado** a cada 100 ms: configuração, elencos, eventos (inclusive ordens recusadas) e todo o estado esportivo. Comando recebido e ainda não aplicado fica fora, porque o momento em que chegou não muda a partida.
- **Trilha:** o hash encadeado a cada 10 s, para localizar divergências sem guardar estados.
- **Estado canônico:** uma única função lista os campos, na mesma ordem, com 8 bytes little-endian cada. Campo novo de estado precisa entrar em `visitState`.

### Travas

`-ffast-math` e `/fp:fast` não compilam. Ao criar a partida e a cada 100 ms, o núcleo confere arredondamento, números subnormais e ausência de multiplicação-soma fundida; se algo estiver errado, a partida para com erro em vez de divergir. O módulo Unreal precisará de `FPSemantics` preciso.

### Versões

| Constante | Muda quando | Valor |
|---|---|---|
| `kEngineVersion` | há nova entrega do núcleo | 0.4.0 |
| `kRulesVersion` | a mesma entrada passa a dar outra partida | 2 |
| `kStateFormat` | o hash passa a cobrir outra coisa | 3 |

### Investigar uma divergência

```
cd backend && node src/app/find-divergence.ts <motorA> <motorB> <entrada> [entradaB]
```

Compara as trilhas, reexecuta só a janela em que se separam e mostra tick, campo e os dois valores exatos. Limite: um desvio que surge e desaparece entre dois pontos seguros não é visto, e também não altera o que vem depois.

Plataformas verificadas: ver TESTING.

## Súmula e saída

`wfe_match_runner` devolve `score` (mandante, visitante), `possession` (ticks de bola em jogo) e `players` (13 números por atleta, na ordem do elenco). Eventos do jogo têm `seq` 0 e o detalhe em texto, por exemplo `player=9 x=5251 y=120 assist=7`, em índice do elenco e centímetros. Em gol contra, a equipe é a que pontuou e `own=1` diz que o atleta é do outro elenco.

Tipos: `goal`, `shot`, `save`, `shot_blocked`, `woodwork`, `corner`, `goal_kick`, `throw_in`, `offside`, `foul`, `yellow_card`, `red_card`, `penalty`, `substitution`, `outfield_goalkeeper`, `half_time`, `full_time`.

## Quanto vale ter a bola

A decisão compara opções em uma só moeda, gols. O valor de cada ponto do campo foi **medido no próprio motor**: a diferença entre chances criadas e cedidas nos 20 s seguintes. Antes disso a escala era arbitrária, os times trocavam passes demais perto do próprio gol e um elenco melhor quase não vencia mais. Se a decisão ou a marcação mudar muito, esse valor precisa ser medido de novo.

**Ajuste por disputa.** As constantes da decisão são ajustadas pondo a variante só no mandante, contra a versão atual, em 160 a 500 partidas (`wfe_lab` mostra gols e perigo criado, uma medida pelo lugar das finalizações, que oscila menos). Assim apareceu que os jogadores conduziam demais: tirar o prêmio de conduzir deu 1,51 de perigo contra 1,01. Também apareceu que as versões mais espertas de todas soltam a bola tão rápido que quase não há desarme nem falta; ficou a que mais se aproxima do futebol real, não a que mais vence.

**Pênalti.** Tem dispersão própria, de bola parada: 73% viram gol em 1.200 cobranças. Falta em cima da linha da área, ou além dela, é cobrada sobre a linha e vale como pênalti.

**Leitura do passe.** O defensor só reage ao passe do rival depois de lê-lo: 0,08 s mais até 1 s, conforme o posicionamento. Antes todos reagiam na mesma hora, o posicionamento não valia nada e se interceptava demais.

**Estimativa contra realidade.** Em 60 partidas (`wfe_audit 60`), o passe rasteiro que o jogador julga dar certo em 71% das vezes dá em 71%. A condução, 84% e 88%; a finalização, 12% e 12%. O passe alto ainda é subestimado: 52% e 65%. O valor do campo usado na decisão bate com o medido no eixo do ataque e exagera nos lados. O gol tocado pelo goleiro no caminho conta como finalização certa.

**Jogo direto, a fraqueza que resta.** Até a quarta calibração, um time que levasse a bola para a frente de qualquer jeito venceria cerca de 87% dos jogos, com ou sem passe alto. O chutão valia demais e a área era mal defendida. Agora o chutão só sai no próprio campo e em apuro, a perda da bola pesa mais, finalizar pressionado erra mais e um segundo homem cobre perto da área. Quem ainda decide pelo valor antigo do campo vence 3% e perde 89% (120 partidas). Mesmo assim, um time mais direto que o atual venceria 68%, e 72% se também der chutão à vontade. Não existe ordem de treinador que peça isso, mas precisa ser resolvido antes de um treinador de IA que aprenda.

## Comparação com o futebol real

Médias de 240 partidas entre elencos fictícios do mesmo nível (`wfe_lab 240 5000`), somando as duas equipes:

| Medida | Motor | Futebol real | Fonte |
|---|---|---|---|
| Gols | 3,29 | 2,85 a 3,28 na Premier League | [1] |
| Vitória do mandante, empate, visitante | 38%, 24%, 39% | há vantagem do mandante, que o motor não tem | |
| Finalizações | 19,8 | cerca de 25 | sem fonte conferida |
| No alvo | 32% | cerca de um terço | sem fonte conferida |
| Passes | 898 | 849 a 941 | [2] |
| Acerto de passe | 70% | 78% a 85% | sem fonte conferida |
| Faltas | 22,7 | 25,9 na La Liga | [1] |
| Amarelos | 3,4 | 3,2 a 5,1 | [1] [3] |
| Vermelhos | 0,33 | menos | sem fonte conferida |
| Escanteios | 6,2 | cerca de 10 | sem fonte conferida |
| Impedimentos | 0,8 | 3 a 4 | sem fonte conferida |
| Bola em jogo | 51,8 min | cerca de 55 min | [1] |
| Distância por jogador de linha | 9,4 km | 9,6 a 10,3 km | [4] |

[1] [The Analyst, ligas em 2022-23](https://theanalyst.com/2023/06/top-five-league-stats-goals-cards-time-wasting/) · [2] [The Analyst, jogo direto](https://theanalyst.com/articles/premier-league-teams-still-more-direct-2025-26) · [3] [The Analyst, 2024-25](https://theanalyst.com/articles/premier-league-2024-25-data-trends-stats) · [4] [CIES, distâncias](https://football-observatory.com/Distances-covered-SkillCorner-data-analysis)

**Fora do real, a corrigir:** impedimentos, escanteios e finalizações de menos, pênaltis de mais (0,6 por jogo), passes errados demais, poucos cabeceios. Quase todo vermelho é segundo amarelo. A faixa do teste automático é larga: pega regressão, não prova realismo.

## Os atributos decidem?

Sim, em conjunto e um a um. Com 0,2 a mais em todos, o mandante faz 4,54 gols contra 0,78, vence 91% e perde 2%. Médias de 600 partidas por linha, mesmas sementes (`wfe_lab 600 9000 0.2 <atributo>`); o erro do saldo de gols é de cerca de 0,07, e o da diferença para a referência, 0,1:

| Só este atributo, +0,2 | Saldo de gols | Saldo de perigo criado | Vitórias e derrotas |
|---|---|---|---|
| Finalização | +0,67 | +0,16 | 52% e 27% |
| Passe | +0,63 | +0,69 | 51% e 29% |
| Calma | +0,61 | +0,48 | 53% e 28% |
| Posicionamento | +0,45 | +0,46 | 47% e 30% |
| Fôlego | +0,34 | +0,25 | 47% e 31% |
| Goleiro | +0,29 | +0,07 | 45% e 33% |
| Força | +0,26 | +0,20 | 45% e 35% |
| Desarme | +0,25 | +0,12 | 45% e 33% |
| Drible | +0,23 | +0,21 | 46% e 35% |
| Nenhum (referência) | +0,05 | +0,02 | 41% e 40% |

Drible e desarme são os que menos se afastam do acaso. A vantagem somada é grande: 0,2 em tudo é a distância entre um time de ponta e um fraco, e quase não há zebra.

## Por que o jogador fez isso?

`Match::watch` anota cada decisão com a bola: o que o jogador viu, as jogadas avaliadas, a chance e o valor de cada uma, o erro de avaliação, a escolhida e o que aconteceu. O registro não é estado: não entra no hash, no checkpoint nem no sorteio, e um teste compara a partida observada com a não observada. Nada fica gravado no banco: a explicação sai da partida refeita e conferida, como o replay.

```
node src/app/decisions.ts <partida>               resumo e as cinco decisões mais estranhas
node src/app/decisions.ts <partida> 12:30         os 10 segundos em volta
node src/app/decisions.ts <partida> 12:30 13:10   o trecho
build/wfe_audit 40                                 esperado contra acontecido, em 40 partidas
```

Para **ver** a partida de cima: `build/wfe_view sim-core/tools/view.html partida.html <semente>` grava uma página com campo, jogadores, bola, lances e números. É depurador da equipe com elencos fictícios, não o cliente 3D.

- **Uso interno.** `decisions.ts` mostra a leitura dos dois times, então não há rota pública.
- **"Funcionou"** quer dizer: passe tocado por um companheiro, condução que segue com o mesmo jogador, finalização que vira gol. Falta sofrida conta como não funcionou. Chutão não é julgado.
- **Os avisos** (chance baixa, escolha bem abaixo da melhor, chutão sem pressão, finalização dispensada) usam limites provisórios. Servem para achar o que olhar, não provam erro.
- **Fora do registro:** movimento sem a bola, goleiro e desarme. Decisões de clube na virada de temporada têm registro próprio, em `contracts.season_decision`. Treinador, agente e dirigente de IA ainda não existem.

## Parâmetros iniciais

Arrasto derivado de Cd 0,25, raio 0,11 m e massa 0,43 kg. Restituição, atrito e efeito são **estimativas de projeto**, não medições. Os números de técnica, alcance e decisão também: foram ajustados para o conjunto se aproximar da tabela acima.

## Categorias

`competitions.rule_set` define duração, trocas e dimensões do campo. Testado com sub-17 e com campo reduzido.
Diferenças de maturação virão dos atributos dos atletas, não de um multiplicador por categoria.
