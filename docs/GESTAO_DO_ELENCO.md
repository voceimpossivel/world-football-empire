# Gestão do elenco profissional

Notas desta frente ficam aqui, para não disputar os documentos comuns.

## Regras

`GET /v1/teams/{teamId}/squad-life` reúne o que quem treina precisa ver, e cinco ações mudam o grupo. Regras em `src/modules/squad/rules.ts`; os números são **suposições de projeto**.

- **Moral explicada.** Cada atleta mostra as partes da própria moral: fase da equipe, minutos, papel, conversas, braçadeira e o quanto o capitão segura.
- **Fase da equipe.** Vale a surpresa: o placar contra o que a diferença de reputação costuma dar. O que se espera saiu de 8.396 jogos do mundo real com o motor de regras 8 (`bench/mood-lab.ts`): quem tem 20 pontos ou mais de vantagem faz 76% dos pontos possíveis, com empate valendo meio, e nunca se espera mais do que isso. A conta anterior, das regras 5, esperava 65% e deixava os grandes em alta à toa. Se o motor mudar o quanto o favorito vence, medir de novo. Vencer ou perder por um gol pesa menos do que por três.
- **Minutos esperados.** Cada um espera minutos pelo lugar na própria posição (`placesOf`), não pelo nível no elenco inteiro: é titular quem entra nos onze em pelo menos duas das três formações; sete outros disputam vaga; o resto é reserva ou promessa, e o goleiro reserva não espera revezar. Antes, 699 de 1.349 equipes reais tinham três ou mais zagueiros esperando ser titulares; agora são 6. A cobrança só começa com cinco jogos.
- **Papel combinado** (peça-chave, titular, rodízio, reserva ou promessa). Prometer mais do que ele se acha anima na hora e cobra minutos depois. Rebaixar abate, e ele só aceita metade da redução. Um papel novo só depois de 30 dias.
- **Conversas** (elogiar, cobrar, encorajar, explicar): três por semana em cada equipe e uma a cada 14 dias com o mesmo atleta. O efeito depende do momento, passa em 28 dias e perde força quando o assunto se repete. Cada atleta responde melhor a um assunto, que só aparece depois da primeira conversa.
- **Capitão.** Calma, experiência e tempo de clube fazem um líder, que segura até um quarto da moral ruim da equipe. Quem perde a braçadeira se abate.
- **Teto.** Papel, conversas e braçadeira, juntos, mexem no máximo 0,25 na moral, de -1 a 1. Conversar não substitui jogar bem.
- **Consequências.** A moral vai a campo, muda a evolução da semana em até 10% e pesa no salário pedido na renovação.
- **Adaptação.** Quem sobe da base com até 21 anos passa e se posiciona pior no começo, até 6%. O efeito some em 180 dias ou 1.350 minutos.
- **Entrosamento.** Quem chega de outro clube, comprado, livre ou emprestado, perde até 3% em passe, colocação e calma; some em 90 dias ou 900 minutos em campo. Quem já foi do clube no último ano não passa por isso. Vale também para os clubes do computador. Em três mundos e uma temporada com o motor real de regras 6, gols, mando, lesões e moral ficaram dentro do acaso.
- **Mentor** (`PUT /v1/teams/{teamId}/players/{playerId}/mentor`). Um atleta de 26 anos ou mais, com liderança de pelo menos 0,55, cuida de um garoto que faz até 21 anos na temporada. Cada dia com ele vale um dia e meio na adaptação ao profissional, e a evolução da semana fica 3% maior depois de sete dias. Cada mentor cuida de um só, com no máximo três por equipe; trocar pede 30 dias desde a última escolha, mesmo depois de encerrar; encerrar pode a qualquer hora. Acaba sozinho quando um dos dois deixa a equipe. O ganho na evolução é pequeno, por conta e não por medida: cerca de 0,04 ponto em um ano para quem subiria 1,26 aos 19.
- **Comissão técnica** (`GET /v1/clubs/{clubId}/crew`). Quem gere cargos contrata, por mês, um preparador físico (1 a 3 pontos a mais de recuperação por noite, de meio em meio conforme o nível, em todas as equipes), um fisioterapeuta (4% a 20% menos tempo fora e menos recaída) e um auxiliar (evolução do profissional 1% a 5% melhor). São pessoas inventadas, de nível 1 a 5, com três candidatos por função a cada mês; clube de mais nome atrai gente melhor.
- **Estatísticas do atleta** (`GET /v1/players/{playerId}/stats` e `GET /v1/teams/{teamId}/stats`). O motor conta por atleta e o servidor guarda por partida: minutos, gols, assistências, chutes, passes, desarmes, interceptações, faltas, defesas, gols sofridos com ele em campo, distância e cartões. A nota vai de 0 a 10, parte de 6,55 e só existe a partir de 10 minutos; compara o volume com o normal da função. Em 120 partidas do motor com elencos reais, a média ficou perto de 6,7, quem marca perto de 8 e o melhor em campo perto de 8,4. Partidas anteriores à migração 0092 têm só o que a súmula diz: o resto vem nulo, nunca zero. Tudo é público para quem enxerga o universo.
- **Volantes e meias.** As três formações só têm vaga de meio-campista. Quem é volante ou meia de ofício entra ali com 5% de desconto, e não mais 12%. No mundo real recém-criado (1.349 equipes principais), 432 equipes trocam de titulares, 441 no total. O time novo contra o antigo, em 1.728 jogos com o motor de regras 7, fez 49,9% dos pontos (erro de 1,0): escolhe gente da posição certa, sem ficar mais forte nem mais fraco.
- **Avisos.** A escalação lista, entre os titulares escolhidos, quem corre risco alto de lesão e quem ainda se adapta ou se entrosa. O dia a dia avisa quando o contrato do atleta acaba em até 183 dias (`contractEnding`); o aviso some quando ele renova.
- **Clubes de IA** não conversam nem combinam papéis; o capitão é o atleta mais indicado. Contratam comissão e escolhem mentor:
  - No primeiro fechamento de mês de cada ano, o clube com caixa (a mesma folga que pede para investir na base) e sem nada atrasado contrata as três funções num nível pelo nome: 1, 2 (reputação 45 ou mais) ou 3 (70 ou mais). Paga por mês o mesmo preço que a pessoa. Sem caixa, fica o ano sem comissão. Guardado em `staff.ai_crew`; deixa de valer quando uma pessoa assume o clube.
  - Na equipe principal, um garoto de até 21 anos para cada veterano em condições de guiar (até três, os melhores primeiro) evolui 3% a mais na semana. A escolha não é gravada.
  - **Medido** em 30/12/2026, antes e depois: `squad-lab.ts` (dois mundos, segunda temporada) deu lesões em jogo 37,9 e 37,7 por mil horas, recaídas 1.264 e 1.168, condição dos escalados 92,9% e 93,2%, evolução até 23 anos 1,82 e 1,84, gols 2,43 e 2,52, vitória do mandante 39% e 43% (duas sementes só). `seasons.ts` (24 clubes, semente 3, dois anos): caixa somado 422 para 402 milhões no segundo ano (5% a menos), clubes no vermelho 1 para 2, transferências 12 para 9. Amostra pequena; o dinheiro em muitos anos não foi medido.

**Medido** com o motor real, só com clubes de IA (`backend/bench/squad-lab.ts`): três mundos, as mesmas sementes, a segunda temporada, 597 jogos adultos.

| | Antes | Depois |
|---|---|---|
| Titulares que entram com menos de 75% de condição | 1,3% | 0,3% |
| Desvio da moral dos titulares; pior caso | 0,27; -1 | 0,23; -0,8 |
| Lesões em jogo por mil horas | 33,0 | 32,5 |
| Pontos ganhos por atleta de até 23 anos no ano | 1,40 | 1,41 |
| Gols por jogo; vitórias do mandante | 2,30; 42,9% | 2,21; 40,2% |

As diferenças de lesões, gols e mando cabem no acaso desta amostra.

**Minutos por posição e moral das regras 8**, dois mundos, as mesmas sementes, a segunda temporada, cerca de 400 jogos adultos: a moral de quem entra em campo ia de -0,63 a 0,76 e passou a ir de -0,52 a 0,57, com média de 0,02 nos dois casos. Lesões (37,9 e 37,2 por mil horas), mando (44,5% e 43,7%) e evolução até 23 anos (1,81 e 1,82) ficaram iguais. Os gols foram de 2,79 para 2,49 por jogo, uma diferença grande para esta amostra. Conferido à parte: os 380 jogos guardados da Série A, com duas sementes, deram 2,63 gols com a moral cheia e 2,71 com ela 25% mais estreita (erro de 0,06 em cada), então a moral mais estreita não tira gols.

**Uma pessoa cuidando do elenco** contra a mesma pessoa parada (`backend/bench/manage-lab.ts`): em 1.194 jogos, nenhum ganho claro de pontos (-0,09 por jogo, erro de 0,06), e com comissão também não (-0,05, erro de 0,06). A comissão reduziu os dias de lesão de 632 para 535 e melhorou a evolução. Prometer papel de peça-chave a muitos piora a moral. É o ponto mais fraco desta parte do jogo.

**Quanto cada alavanca vale em campo**, com o motor de regras 7: os 380 jogos guardados da Série A, repetidos com a mesma semente e a vantagem só num dos lados (760 pares). Nenhuma diferença de pontos passa de duas vezes o erro, então isto mostra só a ordem de grandeza.

| Todo o elenco com | Pontos por jogo | Saldo por jogo |
|---|---|---|
| +0,2 de moral | 0,05 (erro 0,06) | 0,09 (erro 0,09) |
| +5 pontos de condição | 0,02 (erro 0,06) | 0,04 (erro 0,08) |
| +2 pontos em todos os atributos | 0,10 (erro 0,06) | 0,17 (erro 0,09) |

**Lesões contra a vida real.** Três mundos, um ano, todas as categorias, com o motor de regras 6 (30/12/2026). As taxas do modelo continuam suposições; a comparação diz onde ele se afasta. Nada foi mudado: em jogo há lesões demais, fora dele os desfalques são menos do que no real, e baixar só a primeira pioraria a segunda.

| | No jogo | Referência |
|---|---|---|
| Lesões por mil horas de jogo | 33 a 37 | 19,8 ([UEFA 2016/17](https://www.uefa.com/MultimediaFiles/Download/uefaorg/Medical/02/49/97/62/2499762_DOWNLOAD.pdf)); 21 ([UEFA 2018/19](https://www.uefa.com/MultimediaFiles/Download/uefaorg/Medical/02/61/67/86/2616786_DOWNLOAD.pdf)); 24,3 ([Brasileiro de 2019](https://www.scielo.br/j/aob/a/DQRvNXvknXdjFSr9PZ4fCnp/)) |
| Lesões por mil horas de treino | 3,5 a 3,7 | 3,4 ([UEFA 2013/14](https://www.uefa.com/MultimediaFiles/Download/uefaorg/Medical/02/19/04/32/2190432_DOWNLOAD.pdf)); 1,7 (UEFA 2018/19) |
| Lesões por atleta no ano | 1,7 | pouco mais de 50 por clube e temporada ([capítulo sobre recaídas](https://link.springer.com/chapter/10.1007/978-3-662-55713-6_74)) |
| Recaídas entre as lesões | 16% a 18% | 17% no mesmo capítulo; 8% e 9% nos relatórios da UEFA de 2013/14 e 2019/20 |
| Elenco fora por lesão | 7% por dia | 14% dos jogos |

As referências vieram dos resumos da busca, não dos textos completos. Dia e jogo não são a mesma medida na última linha.

**Emprestado para rodízio.** Parado há três jogos (menos de 45 minutos somados), entra de titular no lugar do mais fraco da posição dele, um por jogo, fora das copas e só quando ninguém salvou a escalação. Medido em 31/12/2026 com o motor real (`10` clubes, semente 7, de janeiro a agosto, sete emprestados de rodízio): média de cerca de 200 para 370 minutos, nenhum zerado (antes um); quem vai como titular segue perto de 900. Uma semente só.

**Tamanho do elenco.** No profissional, clube de pessoa vai até 40 contratos; clube de IA, até 28. Há clube real que começa com 37, e com o teto único quem o assumisse só contratava ou pegava emprestado depois de cortar, além de perder o excedente na virada. A inscrição de cada campeonato continua limitando quem joga, e o teto de folha continua valendo.

## Banco

Migrações 0090 a 0099 são desta frente.

| Migração | O que traz |
|---|---|
| 0090 | plano individual de treino, papel combinado, capitão e conversas |
| 0091 | comissão técnica contratada por mês |
| 0092 | o que cada atleta fez em cada partida, com nota; refaz pela súmula o que já foi jogado |
| 0093 | mentor de um garoto |
| 0094 | comissão técnica dos clubes de IA, um nível por ano |

## Testes

- `test/squad-life.test.ts`: regras puras, permissões, prazos, limite semanal sob concorrência, soma das partes igual à moral, a conta do banco igual à do modelo, mentor, exportação e importação.
- `test/crew.test.ts`: contratação e saída, candidatos estáveis no mês, e dois mundos iguais, um com comissão.
- `test/player-stats.test.ts`: conta da nota, soma dos gols igual ao placar, a migração refazendo o mesmo pela súmula.
- Medidores em `backend/bench`: `squad-lab` (condição, lesões, moral e evolução por idade), `manage-lab` (uma pessoa cuidando), `mood-lab` (moral da equipe) e `career-lab` (muitos anos, com motor de mentira).

## Boletim do dia (31/12/2026)

`GET /v1/teams/{teamId}/day-report` e o quadro "Desde ontem no elenco" (início e página do clube) mostram quem cansou ou recuperou, quem mudou de ânimo e por quê, quem se machucou ou voltou, como cada um entrou no jogo de ontem e quem evoluiu. Antes de o dia fechar, o servidor guarda um retrato do elenco de cada clube de pessoa (`squad.day_note`, migração 0095, só os últimos sete dias). O que vale para o grupo vira uma frase; por atleta só aparecem lesão e volta, quem está abaixo de 75% para um jogo em até 3 dias, insatisfação com minutos e quem evoluiu ou caiu. Condição e moral contam a partir de 3 pontos. Os limites são escolha nossa. A comparação é entre uma manhã e a outra: o que a pessoa mudou no próprio dia anterior (conversa, papel) já está nos dois retratos e não aparece.

## Reunião com o elenco (31/12/2026)

`POST /v1/teams/{teamId}/meetings` com tom `support` ou `demand` (migração 0096, `squad.meeting`). Serve à queda de moral que atinge o vestiário inteiro quando o time, favorito, empata e perde.

- Quando: só muda algo com a fase da equipe em -0,10 ou pior (cobrar um time que rende sempre cai mal); uma a cada 30 dias.
- Efeito, por 21 dias diminuindo: apoiar +0,10 se der certo e -0,08 se der errado; cobrar +0,18 ou -0,15.
- Chance: 15% mais 60% vezes a liderança do capitão, menos 20 pontos por reunião nos últimos 90 dias; cobrança cai à metade com a fase em -0,55 ou pior.

Os números são escolha nossa.
## Lesões, condição e ânimo (31/12/2026)

Pedido dos testes: cansaço demais por jogo, elenco quebrado por lesão e vestiário em baixa no meio da tabela e nas férias. Os números são de medição nossa; os alvos são suposições, não dados de um estudo. Só muda o servidor: o motor de partida não foi tocado.

- Condição: um jogo inteiro tira 30 pontos (era 35) e uma noite recupera 42% do cansaço (era 26%). Três dias depois o atleta volta a 87% (era 77%); quatro, 91% (82%); sete, 95% (89%).
- Lesões: taxa depois do jogo de 12 para 7 por mil horas, treino de 3,2 para 2,2, só 60% das quedas em campo viram ausência, prazos mais curtos e menos efeito acumulado.
- O ano do Brusque do teste (calendário e minutos dele, refeito 300 vezes): de 66 para 38 lesões, de 16 para 11 dias fora, pico de 8 para 4 ou 5. O teste contou 89 com as regras antigas; na mesma proporção seriam cerca de 51.
- Ânimo: o peso da fase do time caiu de 1,75 para 1,1, e sem jogo ela é esquecida (inteira até 15 dias, nada depois de 35).
- A fase ganha peso aos poucos: inteira só a partir de 5 jogos em um ano. Antes disso, um tropeço na estreia deixava o vestiário todo em baixa (13 a 14% de chance já no 2º jogo); com a rampa, 0%. Em campo a moral baixa custa pouco (elenco inteiro em -0,40: 1,31 ponto por jogo contra 1,35) e passa em 1 ou 2 jogos na mediana. O quadro do dia diz isso, e diz que o cansaço de um jogo passa em 3 dias.

## Resultado do treino (31/12/2026)

`GET /v1/teams/{teamId}/training/results` traz a última semana (`week`, 7 dias) e as últimas quatro (`month`, 28 dias).

- Por atleta: `changes` (`delta` em pontos inteiros desde `from`; `progress` em fração de ponto desde o retrato mais antigo, `since`), nível, condição e risco antes e agora, minutos em campo.
- Grupo (`summary`): quantos subiram ou caíram 0,1 ponto ou mais nos atributos do foco (`focusImproved`, `focusDeclined`), quantos mudaram de nível e, por atributo, quantos ganharam ou perderam ponto.
- O retrato diário (`squad.day_note`) passou a guardar risco e valor fracionado, por 29 dias (eram 7). Migração 0097. Num mundo que já existia, o resultado enche aos poucos.
- A mudança não vem só do treino: idade, jogos, lesão e sorte semanal entram juntos. A rota não separa essas partes.

Medido com o motor real, universo pequeno, um clube, 18 atletas, média de progresso por atleta em quatro semanas (físico / técnico):

| quatro semanas até | foco físico 80 | foco técnico 80 |
|---|---|---|
| 22/06 | -0,07 / +0,06 | -0,08 / +0,08 |
| 13/07 | -0,07 / +0,07 | -0,08 / +0,11 |
| 10/08 | -0,14 / +0,12 | -0,15 / +0,15 |

Nos adultos a escolha do foco pesa pouco: a diferença entre os dois focos fica em centésimos de ponto. Pontos inteiros quase não mudam em um mês, por isso a tela deve mostrar `progress`.

## Intensidade e foco que se sentem no jogo (31/12/2026)

- Treino acima de 50 cansa mais (80 pesa 285 por dia em vez de 240; `FATIGUE.hard`). Até 50 nada muda. O risco de lesão segue a mesma regra de antes.
- Ritmo de jogo: a intensidade média dos 7 dias antes do jogo mexe em todos os atributos (80 dá +4%, 30 tira 2,7%; velocidade pela metade).
- Foco tático: até +4% de posicionamento e calma no jogo, e quem chegou se adapta 25% mais rápido.
- `training/results` traz `ready` (o que o treino daria hoje) e, em cada período, `matches` com o efeito em cada jogo e o custo em condição.
- Clubes do computador não marcam plano (50, equilibrado): um mundo de teste com a mesma semente conta a mesma história antes e depois.

Medido com o motor real, o mesmo jogo com a mesma semente, 1074 por linha (erro de uns 0,04 ponto):

| treino na semana | pontos por jogo | saldo de gols | lesões no ano (Brusque refeito) | condição |
|---|---|---|---|---|
| 30 | 1,28 | -0,20 | 31 | +1,4 ponto |
| 50 | 1,34 | 0,00 | 38 | - |
| 80 | 1,41 | +0,07 | 49 | -3,2 pontos |
| 80 tático | 1,45 | +0,18 | 49 | igual a 80 |

## Descanso que acaba sozinho

Um atleta posto em descanso não treina, e quem não treina nem joga vai perdendo físico. O descanso termina sozinho quando a condição chega a 95% ou depois de 7 dias (`REST` em `condition.ts`), e o boletim "Desde ontem no elenco" diz quem voltou. O foco individual escolhido continua.


## A comissão nas partidas (31/12/2026)

Antes, o clube de pessoa só trocava se ela mexesse ao vivo. Agora, por padrão, a comissão marca antes do apito as mesmas trocas do treinador
da IA equilibrado (minutos 60, 70 e 78; sai quem tem menos fôlego, se houver reserva que renda ao menos 85%), inclusive com a escalação salva
por ela. Sem escalação salva, também poupa titulares nos estaduais. Não mexe na formação nem nas instruções.

- Desliga e marca quem nunca sai em Escalação, "Comissão na partida" (`PUT /v1/teams/{teamId}/match-helper`, `{auto, keep}`).
- As ordens ficam sem autor e marcadas com `helper` (migração 0190); o banco só aceita assim o tipo 4 em clube de pessoa.
- Quem assiste e dá qualquer ordem ao vivo assume o banco: as trocas da comissão que ainda não aconteceram são canceladas e não gastam limite. Só assistindo, elas saem normalmente.
- Aos 75, conforme o placar (IA e comissão): perdendo, o melhor reserva de ataque entra pelo atacante mais cansado; vencendo, o de defesa
  pelo defensor mais cansado. Pode usar o reserva da terceira troca de cansaço. Depende de haver reserva do setor no banco.
  Medido (dois mundos pequenos, 534 jogos): gols 2,73 para 2,78, empates 22,7% para 22,1%, trocas 2,50 para 2,53.
- Ainda não faz: trocar por cartão amarelo (condição do motor no PR 449). Machucado sai pelo motor, como antes.
- Medido com o motor real, 120 dias, mesmo mundo: clube de pessoa de 0,43 para 2,86 trocas por jogo (IA: 2,89).

## Leitura por partida e quem voltou do descanso

- GET /v1/teams/{teamId}/match-report/{fixtureId}: por relacionado, minutos, condição e ânimo no dia do jogo e no seguinte, lesão daquele jogo com
  previsão e `daysToFit` (dias até a condição voltar a 90%; estimativa com treino padrão quando o dia ainda não chegou). Jogo de mais de um mês vem
  sem antes e depois.
- getDayReport.rested traz também `days` (dias parado) e a condição no começo do descanso e agora.

## Treino individual por atributo

Cada atleta em treino mostra quanto já juntou do próximo ponto e em quantas semanas ele vem no ritmo de hoje (projeção de até 26 semanas, sem a sorte da semana). Em "O que o treino mudou", quem recuou é separado por motivo: 30 anos ou mais, treino individual, pouco jogo ou oscilação normal. Medido no modelo puro (200 atletas, 4 semanas, intensidade 50): aos 18 a 24 anos recuam de 0% a 18%; aos 27, cerca de 20%; aos 30, metade; aos 33, quase todos. É o declínio por idade, não defeito do treino.

- PUT /v1/teams/{teamId}/players/{playerId}/training aceita `drill` (um atributo, `freeKick`, `penalty` ou nulo; sem o campo, fica). getSquadLife
  traz `drill` (nome, desde quando, quanto valia e quanto vale) e `drillOptions`. Goleiro não treina falta nem pênalti; vale para a base também.
- Atributo: sobe ~0,22 ponto por semana com treino máximo e os outros cedem a mesma soma; o nível geral e o teto não mudam. Rende menos com a idade
  e para quando fica 15 pontos acima do resto.
- Falta e pênalti: não são atributos da ficha. Saem de passe, finalização e frieza mais um bônus treinado (até 15), que custa um pouco de cada
  atributo. O motor ainda não lê o bônus: depende da frente do motor.
- Clube do computador: o treinador escolhe o ponto fraco do que a posição pede.
## Balanço da temporada

- GET /v1/teams/{teamId}/season-review?season=2027 (só quem treina a equipe): por formação e largura, jogos, V/E/D e gols; pontos por jogo com o
  time descansado (condição média dos titulares 90% ou mais) e cansado; lesões de jogo e de treino com dias fora; intensidade média de treino;
  trocas nossas e dos adversários por jogo. Descreve o que aconteceu, não separa o efeito de cada escolha.

