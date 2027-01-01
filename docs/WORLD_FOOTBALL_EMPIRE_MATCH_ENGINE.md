# Motor de partidas

## O que existe

Uma partida inteira de 11 contra 11, a 50 Hz, sem gráficos. O placar só muda quando a bola cruza a linha do gol. Nenhum resultado é sorteado: o acaso entra apenas como **erro** (de execução, de percepção e de avaliação), e o tamanho do erro vem dos atributos, da pressão e do cansaço.

| Área | Como funciona | Arquivo |
|---|---|---|
| Bola e jogador | alcance por altura e velocidade da bola, domínio com erro, desvio no corpo, traves, desarme em que o pé encontra a bola, o rival ou nada | `contact.cpp` |
| Quem tem a bola | lista passes (no pé, no espaço, pelo alto), finalizações, conduções em oito direções e chutão; estima cada um e executa o melhor, com erro | `decide.cpp` |
| Quem está sem ela | antecipa a bola, apoia, marca, pressiona e cobre; o goleiro fecha o ângulo, lê o chute com erro e se lança | `move.cpp` |
| Árbitro | saída de bola, lateral, tiro de meta, escanteio, impedimento, falta, pênalti, amarelo, vermelho, recuo ao goleiro, toque duplo de quem reinicia, erros de percepção e VAR | `rules.cpp` |
| Partida | comandos, trocas só com a bola parada, intervalo, súmula, estatísticas, checkpoint | `match.cpp` |

Os 11 atributos têm os mesmos nomes de `players.attribute_history`, mais a altura.

## O que não existe

Barreira escolhida pelo treinador, pé preferido, campo de visão, personalidade, clima além do gramado, treinador de IA que lê o jogo além do placar e das expulsões, e árbitro com perfil próprio. Só três formações (4-4-2, 4-3-3, 3-5-2), e o titular ocupa a posição da ordem na lista.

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
| `kEngineVersion` | há nova entrega do núcleo | 0.18.0 |
| `kRulesVersion` | a mesma entrada passa a dar outra partida | 9 |
| `kStateFormat` | o hash passa a cobrir outra coisa | 5 |

### Investigar uma divergência

```
cd backend && node src/app/find-divergence.ts <motorA> <motorB> <entrada> [entradaB]
```

Compara as trilhas, reexecuta só a janela em que se separam e mostra tick, campo e os dois valores exatos. Limite: um desvio que surge e desaparece entre dois pontos seguros não é visto, e também não altera o que vem depois.

Plataformas verificadas: ver TESTING.

## Súmula e saída

`wfe_match_runner` devolve `score` (mandante, visitante), `possession` (ticks de bola em jogo) e `players` (13 números por atleta, na ordem do elenco). Eventos do jogo têm `seq` 0 e o detalhe em texto, por exemplo `player=9 x=5251 y=120 assist=7`, em índice do elenco e centímetros. Em gol contra, a equipe é a que pontuou e `own=1` diz que o atleta é do outro elenco.

Tipos: `goal`, `shot`, `save`, `shot_blocked`, `woodwork`, `corner`, `goal_kick`, `throw_in`, `offside`, `foul`, `yellow_card`, `red_card`, `penalty`, `substitution`, `outfield_goalkeeper`, `injury`, `withdrawn`, `command_skipped`, `half_time`, `full_time`.

## Quanto vale ter a bola

A decisão compara opções em uma só moeda, gols. O valor de cada ponto do campo foi **medido no próprio motor**: a diferença entre chances criadas e cedidas nos 20 s seguintes. Antes disso a escala era arbitrária, os times trocavam passes demais perto do próprio gol e um elenco melhor quase não vencia mais. Se a decisão ou a marcação mudar muito, esse valor precisa ser medido de novo.

**Ajuste por disputa.** As constantes da decisão são ajustadas pondo a variante só no mandante, contra a versão atual, em 160 a 500 partidas (`wfe_lab` mostra gols e perigo criado, uma medida pelo lugar das finalizações, que oscila menos). Assim apareceu que os jogadores conduziam demais: tirar o prêmio de conduzir deu 1,51 de perigo contra 1,01. Também apareceu que as versões mais espertas de todas soltam a bola tão rápido que quase não há desarme nem falta; ficou a que mais se aproxima do futebol real, não a que mais vence.

**Pênalti.** Tem dispersão própria, de bola parada, e o goleiro só sai da linha depois do toque: na disputa, com todos os cobradores do time, de 70% a 85% viram gol, conforme o nível, em mais de 1.000 cobranças por nível (regras 7). Com o goleiro mais forte das regras 6, entre times fracos entravam só 56%. Falta em cima da linha da área, ou além dela, é cobrada sobre a linha e vale como pênalti.

**Leitura do passe.** O defensor só reage ao passe do rival depois de lê-lo: 0,08 s mais até 1 s, conforme o posicionamento. Antes todos reagiam na mesma hora, o posicionamento não valia nada e se interceptava demais.

**Estimativa contra realidade.** Em 60 partidas (`wfe_audit 60`), a finalização dá certo em 11% das vezes, contra 10% estimados, e a condução em 89%, contra 84%. Desde a sexta calibração o jogador subestima o passe: rasteiro, estima 71% e acerta 79%; alto, 41% e 53%. Falta reajustar essa estimativa. O gol tocado pelo goleiro no caminho conta como finalização certa.

**Bola que sai de campo (regras 6).** Contando o último toque antes de cada saída, mais da metade dos laterais vinha de lançamentos e chutões, e quase nenhum escanteio nascia de um zagueiro apertado. Quatro mudanças:

- Zagueiro que afasta a menos de 12 m da própria linha de fundo joga para fora, para o lado mais perto.
- Quem lança mira com folga da linha, maior quanto mais longe.
- Quem conduz ou domina perto da linha dá o toque mais curto; o erro do toque ainda pode levá-la para fora.
- O defensor se estica mais para bloquear uma finalização.

Quem passa também demora mais a perceber o companheiro adiantado. Escanteios foram de 6 para cerca de 10,5 por jogo; impedimentos, de 1,5 para 2,7; laterais ainda vão de 50 a 56; tiros de meta, de 25 para cerca de 20. Lateral e tiro de meta são cobrados 3 e 4 s mais cedo.

**Posse de bola (regras 6).** Quem assistiu à partida apontou três defeitos: não cortar a bola que passa na frente, adiantá-la demais e driblar sem necessidade. Medida por partida, em 12 partidas entre elencos iguais:

| Por partida | Regras 5 | Regras 6 |
|---|---|---|
| Bola atravessa o corpo de quem a tem | 495 | 115 (4 partidas) |
| Bola passa a menos de 1 m de um rival livre, sem corte | 125 | 46 |
| Bola a mais de 2 m de quem conduz | 115 | 33 |
| Rival mais perto da bola que o dono | 55 s | 7 s |
| Condução arriscada com passe seguro à mão | 171 * | 56 |

\* No começo desta etapa, antes de a condução ter custo. O que mudou:

- **Corte.** O rival estica a perna até 1,05 m. Quem está a até 5 m da linha do passe e chega antes do destinatário vai nela em 0,24 s, sem esperar a leitura do lance e sem frear. Se o dono adianta demais, quem chega antes fica com a bola.
- **Condução.** Um toque a cada 0,38 s, no pé, e a bola leva parte do embalo de quem muda de rumo.
- **Escolha.** Conduzir custa um pouco, e virar custa mais; passar deixou de perder para um drible que não leva a nada.
- **Passe.** Como o rival corta mais, quem passa erra menos e exige um pouco mais de folga. Sem isso o acerto caía a 64%.

O quadro diz quem é o dono, quem tocou por último e quando: a tela não precisa adivinhar. Ainda sobram cerca de 50 passes por jogo entre 1 e 2 m de um rival; os 25 casos vistos um a um eram quase todos do marcador disputando com quem recebe.

**Movimento e escolha (regras 7).** Por partida, com as mesmas contas da tabela acima; a segunda parte é da Série A real, em 380 partidas por temporada:

| Medida | Regras 6 | Regras 7 |
|---|---|---|
| Bola passa a menos de 1 m de um rival livre, sem corte | 46 | 34 |
| Bola a mais de 2 m de quem conduz | 33 | 29 |
| Condução arriscada com passe seguro à mão | 56 | 59 |
| Finalizações dos dois atacantes do 4-4-2 | 90% | 81% |
| Finalizações de fora da área | 13% * | 22% |
| Vermelhos na Série A | 0,44 | 0,19 |

\* Medido no começo desta etapa, já com as corridas à área.

- **Corridas à área.** Com a bola perto da área rival, o homem do lado oposto fecha no segundo pau, um meia chega de trás e o outro fica na entrada da área. Os laterais guardam a posição.
- **Escanteio.** A bola alçada na área vale pela sobra, e não só pelo cabeceio. O cabeceio é estimado como mais difícil que o chute.
- **Corte.** Quem chega antes à linha do passe espera a bola em vez de passar correndo por ela, e sai de até 9 m para cortá-la.
- **Carrinho.** Quem erra o bote desliza com 80% da velocidade da corrida; antes parava no lugar.
- **Chute de longe.** Livre e com o caminho aberto entre 17 e 28 m, arrisca mais: a bola perdida ali custa menos que perto do próprio gol.
- **Finalizador.** O melhor do mundo não acerta mais quase tudo. O maior artilheiro da Série A foi de 37 para 30 a 32 gols; a segunda e a terceira melhores marcas ficam entre 25 e 30.
- **Último homem.** Segura o bote perto da própria área, porque ali a falta é vermelho.
- **Quadro.** Mais 3 bytes dizem quem está no chão.

**Gols mais espalhados e zagueiro mais seguro (regras 8).** A causa da concentração foi achada olhando onde cada um está e recebe a bola: os laterais ficavam a 30 m da jogada, o centroavante chutava de costas para o gol sem perder nada, e o zagueiro que conduzia na própria área perdia a bola para ele. Mesma medida nas duas versões; as três primeiras linhas são de 40 partidas no 4-3-3, as outras de 80 partidas entre elencos iguais:

| Medida, por partida | Regras 7 | Regras 8 |
|---|---|---|
| Finalizações do centroavante, elencos iguais | 7,2 (55% do time) | 6,1 (40%) |
| Finalizações do centroavante, elenco muito melhor | 13,5 (54%) | 7,8 (32%) |
| Gols do centroavante, elenco muito melhor | 2,3 | 1,07 |
| Gols com assistência, elencos iguais | 46% | 61% (160 partidas) |
| Assistências do goleiro | 3% a 5% do total; 13% no teste geral | nenhuma em 160 partidas |
| Idas ao chão | 93 | 26 |
| Interceptações, os dois times | 137 | 14 |

**A bola no pé (regras 8).** Os defeitos que a pessoa viu na partida, contados pelo medidor da tela 3D em três partidas, por 90 minutos:

| Defeito | Regras 7 | Regras 8 | Limite no teste do motor |
|---|---|---|---|
| Condução de 4 toques ou mais que não sai do lugar | 58 | 39 | 60 |
| ... sem rival a menos de 3 m | 9 | 21 | |
| Bola a mais de 1,8 m de quem conduz | 40 | 16 | 41 |
| Bola rasteira a até 1,2 m de um rival, sem corte | 56 | 37 | 57 |

A mesma conta existe em `sim-core/tests/possession.hpp`, e o teste `possessionLimits` barra a regra que passar dos limites em 8 partidas. Em 32 partidas ela dá 49, 18 e 44 (62, 41 e 63 nas regras 7, em 16). Em outras contas, por jogo, em 16 partidas: condução arriscada com passe seguro à mão, 60 e 52; bola que atravessa o corpo de quem a tem, 118 e 119.

- **Virar custa.** Uma versão anterior das regras 8 tinha 147 conduções paradas por jogo: mudar de rumo não custava nada, e quem conduzia ia e voltava no mesmo lugar.
- **Risco.** Driblar com risco custa conforme o risco. Com rival perto, o toque encurta.
- **Passe através do corpo.** Tocar para trás com a bola à frente do pé pede um toque antes, e por isso vale um pouco menos.
- **Domínio.** O domínio errado escapa no máximo a 2 m/s.

**Falta:** as conduções paradas sem rival perto ainda são o dobro das regras 7.

- **Corpo.** Quem corre está virado para onde corre; quem espera a bola, para ela. De costas para o gol, a finalização vale menos para quem escolhe e sai pior para quem executa.
- **Laterais.** O do lado da bola sobe para dar apoio, 9 m atrás dela; o do outro lado fecha a sobra.
- **Marcação.** O passe para quem está marcado vale menos, e perto do próprio gol o marcador corre mais para encostar.
- **Condução.** Quem conduz olha onde o rival estará no próximo toque, não se demora na própria área, e a bola que ele adiantou é dele: o goleiro não a disputa.
- **Desarme.** Bote de pé sem falta não derruba mais ninguém; carrinho, só em velocidade ou esticado. Interceptação só conta em passe forte cortado, e o desvio de raspão do rival não apaga a assistência.
- **Barreira.** De 2 a 5 homens, ombro a ombro, conforme a distância e o ângulo. Quem está no chão ocupa 1 m.
- **Chutão do goleiro.** A defesa recua quando o goleiro rival tem a bola na mão. Antes esperava no meio-campo e o chutão a pegava de costas.
- **Escanteio.** O defensor apertado perto da própria linha de fundo manda a bola para fora.

**Faltas de quem ficou para trás (regras 9).** Com a bola mais colada ao pé, o rival tinha menos botes a dar, e as faltas caíram para 10 por jogo. Faltava um tipo de falta: o marcador batido na corrida, a menos de 1,5 m e atrás de quem conduz para o gol, agora pode segurá-lo. Ele pesa a velocidade do rival, a intensidade pedida pelo treinador e a própria calma. Contém-se na própria área, com amarelo e, mais ainda, como último homem. O árbitro julga como qualquer falta.

| Medida, por partida | Regras 8 | Regras 9 |
|---|---|---|
| Faltas | 10,4 | 23,6 |
| Amarelos | 2,6 | 3,6 |
| Vermelhos | 0,23 | 0,30 |
| Condução que não sai do lugar, por 90 min | 49 | 46 |
| Bola a mais de 1,8 m de quem conduz, por 90 min | 18 | 13 |
| Passe rasteiro a até 1,2 m do rival, sem corte, por 90 min | 44 | 36 |

São elencos iguais, em 80 a 120 partidas; a posse, em 16 (32 nas regras 8), pela conta do teste do motor.

**Passes pelo alto, cartões e impedimento (regras 10).** Quatro em cada dez passes iam pelo alto. O lançamento curto agora custa mais que o passe rasteiro, menos nas bolas paradas e nas bolas para a área, e quem recebe marcado vale menos na escolha. Quem já tem amarelo segura e dá o bote menos vezes. Quem passa deixa mais folga na linha do impedimento, e o atacante erra menos a saída.

| Medida, por partida, elencos iguais | Regras 9 | Regras 10 |
|---|---|---|
| Passes rasteiros | 704 | 920 |
| Passes pelo alto | 458 | 301 |
| Acerto de passe | 72% | 72% |
| Dribles sem necessidade | 42 | 41 |

São 16 partidas nos passes e nos dribles e 80 no acerto. O drible à toa não mudou. Com mais passe rasteiro, o passe sem corte perto do rival subiu de 35 para 50 por 90 minutos na medida da tela 3D; o rival passou a esticar a perna até 1,05 m, e voltou a 35.

**Expulsões (regras 11).** Nas regras 10 quase ninguém levava o segundo amarelo. Quem já tem amarelo agora se contém menos, e o último homem, mais. Série A guardada, 380 partidas, vermelhos por jogo:

| Motivo | Regras 9 | Regras 10 | Regras 11 |
|---|---|---|---|
| Gol evitado | 0,16 | 0,14 | 0,09 |
| Segundo amarelo | 0,12 | 0,01 | 0,10 |
| Total | 0,29 | 0,15 | 0,20 |

**Drible à toa (regras 12).** Conduzir com risco tendo um passe seguro acontecia cerca de 43 vezes por partida. O risco agora custa mais, e custa menos a quem dribla bem. Como quem dribla menos leva menos botes, o marcador batido segura mais e o bote sai mais cedo, para as faltas não caírem.

| Medida | Regras 11 | Regras 12 |
|---|---|---|
| Condução arriscada com passe seguro, por partida | 43 | 30 |
| Faltas, Série A guardada | 23 | 24 |
| Vermelhos, Série A guardada | 0,20 | 0,24 |
| Gols, Série A guardada, duas temporadas | 2,39 e 2,50 | 2,25 e 2,44 |

Os gols ficaram um pouco abaixo da meta de 2,5.

**Passe mais certo (regras 13).** O erro de direção e de força do passe caiu cerca de um sexto. Ajustes mais fortes davam 3,4 gols por jogo na Série A e foram descartados.

| Medida | Regras 12 | Regras 13 |
|---|---|---|
| Acerto de passe, elencos iguais, 80 partidas | 72% | 73% |
| Gols, Série A guardada, duas temporadas | 2,25 e 2,44 | 2,58 e 2,55 |
| Finalizações | 26,5 | 28,2 |
| Saldo por ponto de força | 0,080 e 0,090 | 0,099 e 0,108 |

O acerto real fica perto de 80% (sem fonte conferida): ainda falta. As finalizações subiram acima das 25.

**Menos goleadas (regras 14).** As regras 13 dobraram as goleadas. A diferença de atributos entre os times passou a contar um pouco menos (kGap de 0,66 para 0,60). Em quatro temporadas da Série A: goleadas de 2,7% para 1,8%, gols de 2,56 para 2,50. A Premier League fica em 2,1%, no limite de 2%.

| Medida | Regras 12 | Regras 13 | Regras 14 |
|---|---|---|---|
| Acerto de passe (times iguais) | 72% | 73% | 73% (mesmo erro de passe) |
| Gols, Série A guardada | 2,25 e 2,44 | 2,58 e 2,55 | 2,38 e 2,62 |
| Goleadas (5 ou mais), Série A | 1,1% e 1,6% | 3,2% e 3,2% | 1,8% e 2,1% |
| Gols, Série B | 2,35 e 2,63 | 2,35 e 2,24 | 2,34 e 2,44 |
| Gols, Série D | 2,44 e 2,27 | 2,31 e 2,38 | 2,52 e 2,50 |
| Favorito vence (três séries) | 44,5% e 44,2% | 48,7% e 45,5% | 48,2% e 46,2% |
| Gols, Premier League (380 jogos) | 2,35 | 2,45 | 2,46 |
| Goleadas, Premier League | 1,3% | 3,2% | 2,1% |
| Zebra com 6 ou mais de força a menos, Premier League | 14% | 16% | 19% |

**Pé preferido e passe (regras 16, estado 6).** O atleta leva à partida o pé da ficha (`foot`: -1, 1 ou 0). Com a bola rolando, baixa, e do lado do pé ruim, o erro de passe, chute e chutão cresce até 35% conforme a pressa; com tempo ele ajeita. Bola parada e cabeçada não mudam. O servidor grava o pé na súmula (`matches.lineup.foot`, migração 0189), para o replay e a retomada jogarem a mesma partida. Toda extensão dos acréscimos agora é anunciada. As regras 15 não entraram no jogo.

**Troca por cartão (regras 17, motor 0.19.0).** Uma troca pode levar a condição 8: só acontece se quem sai já tiver amarelo quando chegar a hora; senão a ordem é pulada (`command_skipped`). As outras condições e o jogo em si não mudam, e o estado continua o 6. Migração 0197.

O passe parava em 73% porque 36% dos passes eram arriscados (acertavam 48%): sem opção boa, o jogador se livrava da bola, e ainda avaliava o passe pior do que ele era. O que mudou:

- A estimativa do passe foi corrigida para perto do que acontece, e ele pede mais folga do rival antes de arriscar.
- Com espaço ele conduz mais e vira menos; drible com risco custa mais.
- A ordem de linha alta ou baixa passou a mover a defesa mais por ponto: com o passe mais cuidadoso, o efeito dela tinha caído à metade.
- Passar ou chutar de primeira, sem ajeitar, só quando compensa; ele domina antes.
- Erro de passe e de chute menores, goleiro um pouco menos acima dos jogadores de linha e a diferença de nível entre os times contando um pouco mais.
- Em divisões fracas, o ganho de técnica que os dois times recebem caiu e o goleiro ganhou parte dele: sem isso o passe mais certo levava a Série D a 2,75 gols e 2,4% de goleadas.

Proteger a bola parado e mandar companheiros se aproximarem também foram testados e não mudaram o acerto; não entraram.

| Medida (± é a margem de 2 erros padrão) | No jogo (regras 14) | Regras 16 |
|---|---|---|
| Acerto de passe, times iguais, 24 jogos | 73% | 81% |
| Passes por time, times iguais | cerca de 620 | 599 |
| Série A, 8 temporadas: gols | 2,56 ± 0,08 | 2,54 ± 0,05 |
| Série A: goleadas (5 ou mais) | 1,7% ± 0,4 | 2,0% ± 0,4 |
| Série A: favorito vence | 48,3% ± 1,7 | 46,5% ± 2,1 |
| Série A: campeão / lanterna | 80 ± 5 / 29 ± 3 | 76 ± 4 / 26 ± 4 |
| Série B, 4 temporadas: gols / goleadas / favorito | 2,34 / 1,9% / 40,4% | 2,42 / 1,5% / 42,1% |
| Série D, 4 temporadas: gols / goleadas / favorito | 2,44 / 0,6% / 45,0% | 2,58 / 1,6% ± 0,9 / 46,9% |
| Premier League, 380 jogos: gols / goleadas / zebra | 2,46 / 2,1% / 19% | 2,76 / 1,6% / 18% |
| Posse no teste do motor: parada / longa / sem corte (limites 60 / 41 / 57) | 37 / 14 / 39 | 40 / 10 / 34 |
| Bola na condução: distância média / tempo além de 1 m | 0,65 m / 12% | 0,65 m / 12% |

Na medida do pé, as entradas guardadas não têm o dado: usei 73% destros, 24% canhotos e 3% dos dois, sorteados por atleta. Nas cinco grandes ligas europeias o passe acerta perto de 79% (FBref, 2023/24); o número de passes por time ainda está acima do real.

**Jogo direto, a fraqueza que resta.** Um time que leve a bola para a frente de qualquer jeito ainda venceria 43% dos jogos e perderia 29% (400 partidas, regras 10; nas regras 9, 44% e 32%). Na quarta calibração vencia 87%; na quinta, 68%; na sexta, 60%; nas regras 6, 48%.

- **Quinta calibração:** o chutão só sai no próprio campo e em apuro, a perda da bola pesa mais, finalizar pressionado erra mais e um segundo homem cobre perto da área.
- **Sexta calibração:** o lançamento era quase tão seguro quanto o passe curto. Agora tem o dobro do erro do passe rasteiro e é mais difícil de dominar. O rival passou a alcançar a bola rasteira a 0,50 m do corpo; as regras 6 voltaram a 0,85 m, com o passe mais certeiro.

Não existe ordem de treinador que peça esse jogo, mas isso precisa ser resolvido antes de um treinador de IA que aprenda.

## Comparação com o futebol real

Turno e returno da Série A com os elencos, o cansaço, a moral e a torcida guardados do mundo, regras 10: média de duas temporadas de 380 partidas (`backend/bench/season-lab.ts`). As linhas com * são das regras 10, em 80 a 120 partidas entre elencos iguais; as com †, das regras 7, em 200 partidas, entre elencos fictícios iguais (`wfe_lab`).

| Medida | Motor | Futebol real | Fonte |
|---|---|---|---|
| Gols | 2,42 | 2,85 a 3,28 na Premier League | [1] |
| Vitória do mandante, empate, visitante | 40%, 26%, 33% | sem fonte conferida | |
| Finalizações | 25,7 | cerca de 25 | sem fonte conferida |
| No alvo | 36% † | cerca de um terço | sem fonte conferida |
| Passes | 1.207 * | 849 a 941 | [2] |
| Acerto de passe | 72% * | 78% a 85% | sem fonte conferida |
| Faltas | 23,0 | 25,9 na La Liga | [1] |
| Amarelos | 3,3 * | 3,2 a 5,1 | [1] [3] |
| Vermelhos | 0,17 | menos | sem fonte conferida |
| Escanteios | 11,2 | cerca de 10 | sem fonte conferida |
| Impedimentos | 2,6 | 3 a 4 | sem fonte conferida |
| Bola em jogo | 54,4 min † | cerca de 55 min | [1] |
| Distância por jogador de linha | 10,2 km † | 9,6 a 10,3 km | [4] |

[1] [The Analyst, ligas em 2022-23](https://theanalyst.com/2023/06/top-five-league-stats-goals-cards-time-wasting/) · [2] [The Analyst, jogo direto](https://theanalyst.com/articles/premier-league-teams-still-more-direct-2025-26) · [3] [The Analyst, 2024-25](https://theanalyst.com/articles/premier-league-2024-25-data-trends-stats) · [4] [CIES, distâncias](https://football-observatory.com/Distances-covered-SkillCorner-data-analysis)

**Fora do real, a corrigir:** o centroavante ainda finaliza demais (de 6 a 8 por jogo; o real de um artilheiro fica perto de 4); o melhor artilheiro fez 25 e 29 gols nas duas temporadas; desarmes de menos; passes errados demais e passes demais; bola pouco tempo no pé de alguém (perto de 33% do tempo em jogo). Quase todo vermelho é segundo amarelo. A faixa do teste automático é larga: pega regressão, não prova realismo.

## O nível dos elencos e a diferença entre eles

Até as regras 3, a calibração usava times iguais de um nível só, e escondia dois erros. O ataque ganhava mais com o nível do que a defesa e o goleiro, e a diferença de velocidade contava inteira. Com os elencos reais a Série A saía com 4,6 a 5,2 gols por jogo.

Agora cada atributo é lido contra o nível de uma primeira divisão (0,70), e 55% da diferença chega ao campo; na velocidade e na aceleração, metade. O goleiro parte de um valor mais alto. O defensor também se segura mais dentro da área.

| Série A real, 380 partidas | Antes | Depois (regras 4) |
|---|---|---|
| Gols por jogo | 4,75 | 2,53 |
| Cinco ou mais de diferença | 13,4% | 1,3% |
| Campeão e lanterna, em pontos | 87 e 16 | 75 e 25 |
| Vitória de quem tem 6 ou mais de força a menos | 15% | 19% |

Outro turno e returno, com outro universo e já com o main de 29/12, deu 2,72 gols, 2,1% de goleadas por cinco ou mais, campeão com 80 e lanterna com 29. Nas regras 5: 2,69 gols, 2,9% de goleadas, campeão com 82, lanterna com 22, e 18% de vitórias de quem tem 6 ou mais de força a menos. "Antes" já traz as lesões e as ordens novas, mas não esta correção nem a de pênaltis.

| Times iguais, 200 partidas por nível | 0,45 | 0,60 | 0,70 | 0,80 |
|---|---|---|---|---|
| Gols | 1,6 | 1,9 | 2,2 | 2,5 |
| Finalizações | 13,3 | 18,5 | 21,9 | 26,8 |

Sem as ordens dos treinadores saem menos gols que no mundo. Ainda há alguma subida com o nível.

**Quanto o favorito vence.** Chegam ao campo 66% da diferença entre os elencos (88% nas regras 7, 75% nas 6, 55% nas 5): com a bola mais colada ao pé, o melhor passou a render mais, e 88% faria o favorito vencer demais. Nas regras 8 o saldo por ponto de força ficou em 0,109 e 0,113; nas regras 9, em 0,097 e 0,089; nas regras 10, em 0,085 e 0,073. Duas temporadas guardadas das Séries A, B e D, 1.560 partidas; força é a média dos atributos dos onze titulares, de 0 a 100:

| Força a mais (regras 7) | Partidas | Vence | Perde |
|---|---|---|---|
| até 2 | 440 | 35% | 37% |
| 2 a 4 | 394 | 41% | 31% |
| 4 a 6 | 278 | 44% | 32% |
| 6 a 9 | 236 | 54% | 23% |
| 9 ou mais | 212 | 66% | 15% |

Contar vitórias oscila muito: a mesma versão deu 60% e 71% nas duas temporadas. Por isso `season-lab.ts` mostra também o saldo de gols por ponto de força: 0,078 e 0,100, com erro de 0,01. Com 75%, era 0,066 em uma temporada.

**Divisões mais fracas.** O jogo entre times fracos tinha menos de 2,1 gols. Agora, quando o nível médio dos dois é menor que o de uma primeira divisão, a técnica e a calma dos dois recuperam metade da distância, e a leitura, a marcação e o goleiro não. Vale igual para os dois lados, então não mexe no favorito. As Séries B e D ficaram com 2,2 a 2,3 gols.

## Os atributos decidem?

Em conjunto, sim: com 0,2 a mais em todos, o mandante vence 53% e perde 19% (240 partidas; 1,46 gol contra 0,75). Antes eram 87% e 6%, sem espaço para zebra.

**Goleiro e finalizador, um a um (regras 5).** Nas regras 4 um atributo sozinho quase não aparecia. Agora o que o goleiro e o finalizador têm acima ou abaixo do normal da função conta um pouco mais, o goleiro melhor reage e se lança mais rápido, e o bom finalizador mira mais perto da trave com menos erro. Nas 190 primeiras partidas reais da Série A, mudando só o atributo dos dois times (`backend/bench/season-lab.ts`):

| Mudança | Gols por jogo |
|---|---|
| Goleiros 0,12 piores | 2,98 |
| Goleiros 0,12 melhores | 2,25 |
| Finalizadores 0,12 piores | 2,36 |
| Finalizadores 0,12 melhores | 2,88 |

Os outros atributos, um a um, não foram medidos de novo nas regras 5.

**Gols contra.** Até as regras 4, quase todo gol contra era do goleiro. Eram dois erros: a conta que dizia se a bola ia entrar ignorava efeito, quique e atrito, e ele empurrava para dentro bolas que iam para fora. Agora a conta segue o voo de verdade; o goleiro recolhe a mão quando a bola vai para fora, com erro raro de leitura; e o cruzamento que ia entrar e só raspa nele é gol de quem cruzou. Em 600 partidas entre times iguais, os gols contra caíram de 5% para 1,6% dos gols.

**Jogo direto, fraqueza que continua.** Um time que só lançasse a bola para a frente venceria 54% dos jogos contra um igual e perderia 19%. Sete ajustes foram medidos. Os que tiravam a vantagem aumentavam o valor de avançar, e as finalizações caíam para 10 a 14 por jogo, então nenhum entrou. Nenhuma ordem de treinador pede esse jogo.

## Moral, cansaço, torcida e o dia

Nada disso mexe no placar. Muda o quanto cada um rende: precisão do passe, do chute e do desarme, leitura do jogo e calma. A partir daí o jogo segue pelas mesmas regras.

| Condição | De onde vem | O que muda |
|---|---|---|
| Moral do atleta, de -1 a 1 | mundo (`src/app/world/morale.ts`, congelada em `matches.lineup.morale`; nulo vale 0) | calma, leitura e fôlego, e um pouco da execução |
| Ânimo da equipe | o próprio jogo: gol feito anima, gol sofrido e expulsão abatem; passa em cerca de 10 minutos | soma à moral de todos |
| Fôlego de entrada, de 0 a 1 | mundo (`matches.lineup.condition`), pelo cansaço acumulado | o atleta começa com esse fôlego: corre menos, domina e passa pior |
| Torcida, de -1 a 1 | `matches.match.crowd`: 1 é casa cheia, 0 é campo neutro | ajuda um lado e pesa no outro |
| O dia | semente da partida: parte da equipe toda, parte de cada um. É sorteado antes do jogo e sai na súmula (`day`) | tudo, para cima ou para baixo |
| Goleada | placar | quem vence por dois ou mais administra |

**Medido** (`wfe_lab 240 5000 1 crowd` e afins). A casa cheia dá 46% de vitórias ao mandante e 33% ao visitante. A média histórica da Premier League é 45,8%, e 37,9% na temporada sem público ([The Analyst](https://theanalyst.com/articles/premier-league-home-wins-covid-levels)). Moral máxima contra normal: 49% e 27%, em 160 partidas. Entrar com 0,6 de fôlego contra 1,0: 23% e 56%.

**Moral no mundo.** Sai dos últimos seis jogos em 45 dias, comparados com o esperado pela reputação e pelo mando, com mais peso para mata-mata e quase nenhum para amistoso, e dos minutos de cada um frente ao lugar no elenco. O favorito que só cumpre o papel ganha pouco, de propósito: se a moral seguisse os pontos, os fortes ficariam cada vez mais fortes. Medido com o motor real em quatro universos de um país, 150 dias (`bench/morale-lab.ts`, 75 jogos adultos): média zero, desvio de 0,16 entre equipes, extremos de -0,72 e 0,72, e correlação de -0,16 com a reputação. A amostra é pequena para dizer quanto isso muda a frequência de zebras.

**Zebra.** Na Série A real, sem torcida nem moral, quem tem força 6 pontos menor ou mais vence 19% das vezes. A medida antiga, com 0,2 a menos em tudo, dava 7%. Falta repetir a combinação de casa cheia, confiança e rival cansado com a escala nova.

Não achamos fonte para a frequência real de zebras por diferença de nível; os tamanhos dos efeitos são escolha de projeto. **Falta:** o público real do jogo, contado só depois dele; toda casa vale casa cheia.

## Árbitro que erra e VAR

O motor sabe a verdade de cada lance; o árbitro e o bandeirinha só veem com erro. O impedimento engana quando é por menos de 1 m (desvio de 0,28 m), o contato por 4 cm, o lugar da falta por 0,35 m e a força da entrada por 0,10. Sem VAR, o erro vale, e a súmula conta a verdade com `wrong=`.

`matches.match.var` (padrão: sem VAR) liga a revisão, e o regulamento de cada competição deve decidir. Ela segue os quatro casos do protocolo, inclusive o segundo amarelo indevido, [novo em 2026/27](https://thevarverdict.com/var-changes-2026-27-explained/):

| Caso | O que é conferido |
|---|---|
| Gol | impedimento, ou falta não marcada de quem atacava, no mesmo ataque |
| Pênalti | marcado ou não: houve contato, e foi dentro da área? |
| Vermelho | direto que faltou ou sobrou; segundo amarelo que não existiu |

Impedimento e lugar são exatos no vídeo. Contato e força só mudam em erro claro (2 cm e 0,07). Em lance por pouco perto do gol, o bandeirinha espera o ataque terminar.

O jogo para na fase 3 e nada é dado antes da decisão, então placar e cartão nunca são desfeitos:

| Lance | Detalhe |
|---|---|
| `var_check` | `reason=goal\|penalty\|red_card of=<tick> player=`. Equipe: a que marcou, a que ataca no pênalti, a do acusado no vermelho |
| `var_decision` | o mesmo, mais `result=confirmed\|overturned`; depois vem o que passou a valer |
| `offside` | `player= x= y= pass=<tick do passe> line=`: `x` do atleta e da linha no instante do passe, em centímetros, e `wrong=1` se não houve |

**Medido** em 160 partidas iguais, com VAR: 0,80 revisão por jogo e 0,10 decisão mudada. Sem VAR: 0,13 impedimento e 0,03 pênalti errados por jogo.

**Simplificações:** o pênalti não marcado é revisto na hora, sem esperar a bola parar; o jogador errado (identidade trocada) e o escanteio mal dado não são revistos; não há ida ao monitor; e todo árbitro erra igual.

## Tempo de jogo, vantagem e mata-mata

**Acréscimos.** O motor soma o tempo perdido com gols (40 s), trocas (15 s), cartões (10 s, e mais 20 s na expulsão), pênaltis (20 s) e revisões (a duração delas). Um minuto antes do fim de cada tempo sai `stoppage_time seconds=`, em minutos inteiros e até um quarto do tempo. O tempo não acaba com chute no ar, pênalti por cobrar ou revisão aberta. Com o elenco sem trocas, são cerca de 2 minutos no primeiro tempo e 1,6 no segundo.

**Vantagem.** Se quem sofreu a falta chega antes à bola no campo de ataque, o jogo segue (`advantage`). Se o rival fica com ela em até 3 s, o árbitro volta à falta. O amarelo devido sai na parada seguinte. Pênalti e vermelho param sempre.

**Prorrogação e pênaltis.** `extra_time`, `shootout` e `aggregate_home`/`aggregate_away` (gols da ida) vêm da partida. Com empate no total, jogam-se dois tempos de um terço do normal, com uma troca a mais, e depois a disputa. Cada cobrança é um pênalti jogado: atributos do cobrador e do goleiro, sem sorteio de resultado. Cobram primeiro os de melhor finalização e calma, e quem tem mais atletas em campo deixa os excedentes de fora.

| Lance | Quando |
|---|---|
| `half_time`, `extra_time`, `extra_half_time` | começa o tempo seguinte |
| `shootout_started`, `shootout_goal`, `shootout_miss` | disputa, com `player=` e a equipe que cobra |
| `full_time` | fim; `penalties=4-3`, mandante e visitante, se houve disputa |

`home_score` soma a prorrogação; `home_regular_score` é o dos 90 minutos; `home_penalties` fica sempre à parte, fora do placar e das estatísticas. A duração é `final_tick`, nunca `half_seconds * 2`; ao vivo ela cresce e não diminui. Os minutos de cada atleta incluem os acréscimos.

**Medido** em 200 partidas de mata-mata entre times iguais: 18% vão à prorrogação e 10% aos pênaltis, medidos antes da correção do pênalti, quando 65% das cobranças entravam.

**Simplificações:** a escolha do gol e de quem começa é um sorteio de moeda; o goleiro não é advertido por sair da linha; não há gol fora; e o rebote de um pênalti cobrado no último instante ainda vale por até 2 s.

## Lesões e ordens que dependem do placar

**Lesão.** Nasce do jogo: a entrada faltosa, conforme a força, ou o esforço de quem corre no limite já cansado. Sai `injury player= kind=contact|strain`. O atleta manca até a bola parar e então sai na troca automática pelo reserva mais parecido; sem trocas, sai `withdrawn` e o time segue com um a menos. São 0,5 a 0,6 por jogo. O departamento médico do mundo registra a lesão no mesmo dia e sorteia só o diagnóstico; o risco de lesão "depois do jogo" caiu pela metade para não contar duas vezes. **Não achamos fonte** para a frequência real por partida.

**Ordens condicionais.** `CMD` aceita uma condição no fim: perdendo, empatando, vencendo, perdendo ou vencendo por dois, com jogador a menos ou a mais. Ela é conferida na hora da ordem; se não vale, sai `command_skipped`, que não aparece para as pessoas. O treinador da IA usa isso para avançar quando perde (minutos 60 e 75), administrar quando vence e recuar com um a menos (`planReactions`). Ele combina tudo antes do apito: ainda não lê o jogo.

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

## Formações

O titular ocupa a vaga da sua ordem no elenco: goleiro, lateral-direito, dois zagueiros, lateral-esquerdo, ponta-direita, dois meias, ponta-esquerda, dois atacantes. Em toda formação cada um fica do seu lado, e um teste confere. No 4-3-3, o primeiro atacante joga de meia. No 3-5-2, o lateral-esquerdo fecha a zaga e o ponta-direita vai por dentro. Até 29/12/2026 o 4-3-3 e o 3-5-2 trocavam lados e funções.

Saldo de pontos por jogo entre elencos iguais, 240 partidas por linha (`wfe_lab 240 80000 0 - 1 0`), erro de cerca de 0,17:

| Confronto | Saldo |
|---|---|
| 4-3-3 contra 4-4-2 | -0,32 |
| 3-5-2 contra 4-4-2 | +0,05 |
| 4-3-3 contra 3-5-2 | +0,50 |

Nenhuma vence as outras duas.

**Estilos dos treinadores da IA** em 2.600 partidas com estilos sorteados (`backend/bench/coach-lab.ts`), em pontos por jogo descontados mando e força:

| Estilo | Regras 5, antes do ajuste | Regras 6 | Regras 7 | Regras 9 (1.200 partidas) | IC95 das regras 9 |
|---|---|---|---|---|---|
| Equilibrado | +0,19 | +0,03 | +0,07 | +0,01 | -0,09 a 0,10 |
| Posse | -0,13 | -0,03 | 0,00 | +0,03 | -0,06 a 0,13 |
| Pressão | -0,02 | -0,02 | -0,10 | -0,03 | -0,12 a 0,07 |
| Contra-ataque | +0,03 | +0,06 | +0,05 | 0,00 | -0,10 a 0,09 |
| Pelos lados | -0,08 | -0,04 | -0,03 | -0,01 | -0,11 a 0,08 |

Nas regras 7 a pressão ficou um pouco abaixo, cerca de quatro pontos em 38 rodadas. Nas regras 9 nenhum estilo se separa do acaso.

O que desequilibrava eram a linha e a intensidade, não a formação: linha baixa e estreita rendia demais, parte da fraqueza do jogo direto. O 4-4-2 segue um pouco acima dos outros.

**Titulares poupados nos estaduais.** Na fase de grupos ou de liga de um estadual, contra clube com 20 ou mais pontos de reputação a menos, o treinador da
IA poupa de 1 a 6 titulares: primeiro os mais cansados e, entre iguais, os melhores. O goleiro joga, e o time que sobra rende ao menos 90% do titular. O
motivo fica no plano da partida (`rest`). Clube de pessoa não muda. 860 partidas de cada lado (`backend/bench/state-lab.ts`), com os elencos reais de um
mundo em fevereiro de 2027, todos descansados:

| SP, RJ, MG e RS | Sempre titulares | Poupando |
|---|---|---|
| Gols por jogo | 2,86 | 2,71 |
| Goleadas por 5 ou mais | 5,7% | 3,6% |
| Favorito vence, com 20 ou mais de diferença | 70% | 63% |

Ainda sobram goleadas: os menores clubes desses estados têm no catálogo a reputação mínima, 21. A moral conta minutos: pela fórmula, quem joga metade do
que espera perde cerca de 0,15 numa escala de -1 a 1. Isso é conta, não medida.
