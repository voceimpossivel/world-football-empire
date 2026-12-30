# Liga dos Campeões e Copa da Confederação da CAF

As duas entram juntas, pela mesma opção.

## Liga dos Campeões

A principal da África. Opção na criação do mundo: `create.ts --ligas CAF` (ou `todas`). O mundo padrão não a tem. São 16 clubes; oito só existem no jogo por ela, de Angola (2), da Tanzânia (2), da Mauritânia, dos Camarões, do Sudão e da Guiné (1 cada).

**O que é real em 2026–27:** os 16 participantes e os quatro grupos, os placares das três primeiras rodadas (24 jogos, que somam a tabela publicada), os jogos das três que faltam e os fins de semana dessas rodadas. Passam os dois primeiros; nas quartas, primeiro contra segundo de outro grupo, com a volta na casa do primeiro. Quartas, semifinais e final são em dois jogos, com gols fora de casa e, no empate, pênaltis, sem prorrogação. Banco de nove. Quem já jogou o torneio por outro clube pode jogar, como a CAF decidiu para 2026/27.

**Temporadas seguintes:** abrem entre 21 de junho e 31 de julho, quando há campeão e as ligas do continente que atravessam o ano acabaram. Cada país mantém o número de vagas; entram o campeão da África e os mais bem colocados da última liga encerrada no jogo. Em país sem liga no jogo voltam os mesmos clubes. O sorteio tem quatro potes e não junta dois clubes do mesmo país num grupo.

**O que difere da vida real** está em `simplified`, em `backend/src/modules/competitions/caf.ts`. O principal:

- O regulamento publicado pela CAF não diz de que temporada é. Desde que fase há árbitro de vídeo e quem recebe a volta da final não foram achados em fonte: o jogo usa o vídeo a partir das quartas e sorteia o mando.
- As datas exatas das quartas, das semifinais e da final são escolha nossa. A CAF anunciou a final entre 9 e 31 de maio.
- A quarta rodada, de 8 a 10 de janeiro, é jogada em 10 de janeiro, o dia em que o mundo abre.
- Os potes seguem a reputação no jogo, e não o ranking da CAF. Não há fases preliminares.
- Os atletas desses clubes são inventados, e a renda deles é estimativa nossa.

Fontes: [regulamento da CAF](https://www.cafonline.com/media/5lcnnvja/caf-cl-regulations.pdf), [fase de grupos](https://en.wikipedia.org/wiki/2026%E2%80%9327_CAF_Champions_League_group_stage), [datas dos grupos](https://dailysports.net/news/caf-confirms-202627-champions-league-and-confederation-cup-group-stage-dates/).

## Copa da Confederação

A segunda da África, no mesmo formato. São 16 clubes; nove só existem no jogo por ela: Azam e Singida Black Stars (Tanzânia), Primeiro de Agosto (Angola), Al-Ahli de Trípoli (Líbia), ASKO Kara (Togo, no catálogo como AS Kozah), Red Arrows (Zâmbia), Maniema Union (RD Congo), Black Bulls (Moçambique) e Réal de Bamako (Mali).

**O que é real em 2026–27:** os 16 participantes, os quatro grupos, os placares das três primeiras rodadas (24 jogos, que somam a tabela publicada), os jogos das três que faltam e os fins de semana dos grupos, das quartas e das semifinais.

**Temporadas seguintes:** abre depois da Liga dos Campeões. Cada país mantém o número de vagas e entram os seguintes da última liga, sem repetir quem já está na Liga dos Campeões. O campeão defende o título, se não tiver subido para ela. Na vida real a vaga também vem da copa nacional; no jogo, só da liga.

**O que difere da vida real:** o regulamento próprio desta copa não foi lido, e cartões, banco, inscrição e árbitro de vídeo são os da Liga dos Campeões. O dia da final não está anunciado (a CAF deu de 9 a 31 de maio): o jogo usa 9 e 16 de maio. A fonte também não diz se a final tem um ou dois jogos: usamos dois, como na outra. Os atletas dos nove clubes são inventados.

Fonte: [Copa da Confederação de 2026–27](https://en.wikipedia.org/wiki/2026%E2%80%9327_CAF_Confederation_Cup).
