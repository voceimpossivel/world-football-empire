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

## Comparação com o futebol real

Médias de 240 partidas entre elencos fictícios do mesmo nível (`wfe_lab 240 5000`), somando as duas equipes:

| Medida | Motor | Futebol real | Fonte |
|---|---|---|---|
| Gols | 2,58 | 2,85 a 3,28 na Premier League | [1] |
| Vitória do mandante, empate, visitante | 40%, 29%, 31% | há vantagem do mandante, que o motor não tem | |
| Finalizações | 21,5 | cerca de 25 | sem fonte conferida |
| No alvo | 38% | cerca de um terço | sem fonte conferida |
| Passes | 1.258 | 849 a 941 | [2] |
| Acerto de passe | 74% | 78% a 85% | sem fonte conferida |
| Faltas | 13,4 | 25,9 na La Liga | [1] |
| Amarelos | 2,8 | 3,2 a 5,1 | [1] [3] |
| Vermelhos | 0,35 | menos | sem fonte conferida |
| Escanteios | 5,4 | cerca de 10 | sem fonte conferida |
| Impedimentos | 0,3 | 3 a 4 | sem fonte conferida |
| Bola em jogo | 63,5 min | cerca de 55 min | [1] |
| Distância por jogador de linha | 10,1 km | 9,6 a 10,3 km | [4] |

[1] [The Analyst, ligas em 2022-23](https://theanalyst.com/2023/06/top-five-league-stats-goals-cards-time-wasting/) · [2] [The Analyst, jogo direto](https://theanalyst.com/articles/premier-league-teams-still-more-direct-2025-26) · [3] [The Analyst, 2024-25](https://theanalyst.com/articles/premier-league-2024-25-data-trends-stats) · [4] [CIES, distâncias](https://football-observatory.com/Distances-covered-SkillCorner-data-analysis)

**Fora do real, a corrigir:** faltas, escanteios e impedimentos de menos; passes de mais; poucas bolas altas e cabeceios. A faixa do teste automático é larga: pega regressão, não prova realismo.

## Os atributos decidem?

Em conjunto, sim. Com 0,2 a mais em todos os atributos, o mandante passou de 38,5% para 51% de vitórias e o rival caiu de 34,4% para 14,6%, em 96 partidas com as mesmas sementes (`wfe_lab 96 9000 0.2`).

**Um de cada vez, ainda não.** Com 0,2 a mais em um só atributo, nenhum teve efeito que se separe do acaso em 96 partidas; passe e força até saíram piores. Cada número traz erro de cerca de 0,2 gol, então falta uma amostra maior e, provavelmente, dar mais peso a cada atributo. Vale antes de treino e mercado, que mexem em atributos isolados.

## Por que o jogador fez isso?

`Match::watch` anota cada decisão com a bola: o que o jogador viu, as jogadas avaliadas, a chance e o valor de cada uma, o erro de avaliação, a escolhida e o que aconteceu. O registro não é estado: não entra no hash, no checkpoint nem no sorteio, e um teste compara a partida observada com a não observada. Nada fica gravado no banco: a explicação sai da partida refeita e conferida, como o replay.

```
node src/app/decisions.ts <partida>               resumo e as cinco decisões mais estranhas
node src/app/decisions.ts <partida> 12:30         os 10 segundos em volta
node src/app/decisions.ts <partida> 12:30 13:10   o trecho
build/wfe_audit 40                                 esperado contra acontecido, em 40 partidas
```

- **Uso interno.** Mostra a leitura dos dois times, então não há rota pública.
- **"Funcionou"** quer dizer: passe tocado por um companheiro, condução que segue com o mesmo jogador, finalização que vira gol. Falta sofrida conta como não funcionou. Chutão não é julgado.
- **Os avisos** (chance baixa, escolha bem abaixo da melhor, chutão sem pressão, finalização dispensada) usam limites provisórios. Servem para achar o que olhar, não provam erro.
- **Fora do registro:** movimento sem a bola, goleiro e desarme. Decisões de clube na virada de temporada têm registro próprio, em `contracts.season_decision`. Treinador, agente e dirigente de IA ainda não existem.

## Parâmetros iniciais

Arrasto derivado de Cd 0,25, raio 0,11 m e massa 0,43 kg. Restituição, atrito e efeito são **estimativas de projeto**, não medições. Os números de técnica, alcance e decisão também: foram ajustados para o conjunto se aproximar da tabela acima.

## Categorias

`competitions.rule_set` define duração, trocas e dimensões do campo. Testado com sub-17 e com campo reduzido.
Diferenças de maturação virão dos atributos dos atletas, não de um multiplicador por categoria.
