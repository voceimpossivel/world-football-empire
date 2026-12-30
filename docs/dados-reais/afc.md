# As duas Ligas dos Campeões da AFC

## A principal

A "Elite". Opção na criação do mundo: `create.ts --ligas AFC` (ou `todas`). O mundo padrão não a tem. São 32 clubes, 16 em cada região; doze só existem no jogo por ela, do Irã (2), do Uzbequistão (2), do Iraque (1), da Tailândia (3), da China (2), da Malásia (1) e do Vietnã (1). Quem também escolhe a liga de um desses países não recebe os clubes duas vezes.

**O que é real em 2026–27:** os 32 participantes, os placares das seis primeiras rodadas (96 jogos, que somam a tabela publicada), os jogos das duas que faltam e as regras: os oito primeiros de cada região nas oitavas, do 1º contra o 8º, com a volta na casa do melhor; das quartas em diante, jogo único em sede neutra, Oeste contra Leste por sorteio, com o melhor de cada lado em metades opostas da chave. Banco de 12, prorrogação e pênaltis. O regulamento é o oficial de 2026/27.

**Temporadas seguintes:** abrem entre 21 de junho e 31 de julho, quando há campeão e as ligas do continente que atravessam o ano acabaram. Cada país mantém o número de vagas; entram o campeão da Ásia e os mais bem colocados da última liga encerrada no jogo. Em país sem liga encerrada (na primeira virada, também a Coreia do Sul), voltam os mesmos clubes. O sorteio segue o do regulamento: quatro colunas, cada clube recebe os quatro da coluna à direita e visita os quatro da coluna à esquerda, e quem é do mesmo país não se enfrenta.

**O que difere da vida real** está em `simplified`, em `backend/src/modules/competitions/afc.ts`. O principal:

- Cada rodada de uma região é num dia só. As datas exatas de março e abril dentro das janelas publicadas são escolha nossa, e as de 2027–28 repetem as semanas de 2026–27.
- Se a conta de amarelos zera em alguma fase, e desde quando há árbitro de vídeo, não foi conferido: o jogo não zera a conta e usa o vídeo desde o começo.
- Os potes seguem a ordem do clube no país e a reputação no jogo, e não o ranking da AFC.
- Não há fase preliminar, listas A e B nem três janelas de inscrição.
- Os atletas dos doze clubes são inventados, e a renda deles é estimativa nossa.

## Segunda Liga dos Campeões da AFC

A segunda da Ásia, que a AFC chama de "Champions League Two". Entra pela mesma opção. São 32 clubes, oito grupos de quatro, quatro em cada região; 23 deles só existem no jogo por ela, de 17 países sem liga no mundo padrão.

**O que é real em 2026–27:** os 32 participantes, os oito grupos com a tabela final, os confrontos das oitavas sorteados em dezembro e as semanas do mata-mata. O jogo começa nas oitavas, em 10 de fevereiro. Quem ficou em segundo recebe a ida. Prorrogação e pênaltis na volta, sem gol fora de casa; a final é um jogo só, em 15 de maio, em campo neutro.

**Os placares dos grupos:** oito dos doze jogos de cada grupo vêm da fonte. Os quatro últimos foram calculados a partir da tabela final (pontos, gols feitos e sofridos): em seis grupos só um conjunto de placares fecha a conta, e nos outros dois um placar noticiado decidiu. Vários do Leste foram conferidos com a lista de resultados.

**Temporadas seguintes:** abre depois da principal, com os seguintes de cada país, sem repetir quem está nela. Cada país mantém o número de vagas. Os grupos não juntam dois clubes do mesmo país.

**O que difere da vida real** está em `simplified`, em `backend/src/modules/competitions/afc.ts`. O principal:

- Que confrontos do Oeste se cruzam nas quartas não foi publicado onde lemos: seguimos a ordem do sorteio, como no Leste.
- A conta de amarelos não foi achada: vale a da principal. O vídeo fica a critério da AFC, e no jogo começa nas oitavas.
- As listas A e B não são aplicadas.
- Os 16 eliminados nos grupos também existem no mundo, sem jogos até setembro. Os atletas dos 23 clubes são inventados, e a renda deles é estimativa nossa.

Fontes: [regulamento de 2026/27](https://assets.the-afc.com/downloads/tournament-regulations/AFC-Champions-League-Two-2026-27-Competition-Regulations---Feb12upd.pdf), [grupos](https://en.wikipedia.org/wiki/2026%E2%80%9327_AFC_Champions_League_Two_group_stage), [tabela final](https://soccer365.net/competitions/611/), [sorteio](https://www.the-afc.com/en/club/afc_champions_league_two.html/news/draw-produces-exciting-knockout-stage-ties), [chave do Leste](https://www.jleague.jp/en/news/article/35638/).
