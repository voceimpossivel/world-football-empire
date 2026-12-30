# Força dos elencos de fora do Brasil

No primeiro mundo real jogado de janeiro a maio de 2027 com o motor, o Crystal Palace liderava a Premier League, o Manchester United era o último e o Bayern
era o quinto. Os elencos de cada liga eram parecidos demais.

**Medida real.** Placares de 48 ligas da temporada em curso, os mesmos que o jogo usa para começar as tabelas. O saldo de gols médio por partida de cada
time, descontado o acaso, varia 0,67 de desvio na liga mediana (Premier League 0,58, Bundesliga 0,71, La Liga 0,99). No jogo eram de 0,3 a 0,4.

**Não era o motor.** Entre dois times iguais em tudo, cada ponto de nível a mais vale cerca de 0,10 gol por partida, tanto em elencos de nível 58 quanto de 76.
Cansaço e moral também não explicavam (861 partidas de seis ligas).

**A conta** (`abroadStrength`, em `real.ts`). A distância entre o elenco do clube e um ponto da própria divisão passa a ser o dobro da distância de reputação:

- nas cinco maiores ligas da Europa, a partir da média: os grandes sobem e os pequenos descem;
- nas outras, a partir de um ponto a 70% do caminho entre a média e o melhor: quase só os pequenos descem. Com a média, o Club Brugge passava do Manchester City.

A reputação, o dinheiro e o Brasil não mudam. Em doze fechamentos de mês sem partidas, os clubes em aperto de onze países são os mesmos.

| Uma temporada inteira, todos descansados (`bench/league-lab.ts`, semente 7) | Antes | Depois |
|---|---|---|
| Premier League: desvio dos pontos | 13,1 | 14,7 |
| Premier League: quatro primeiros | Liverpool, Manchester City, Crystal Palace, Arsenal | Manchester City, Arsenal, Liverpool, Chelsea |
| Bundesliga: quatro primeiros | não medida | Bayern, Leverkusen, Dortmund, Frankfurt |
| Gols por jogo, Premier League | 2,83 | 2,71 |

É uma temporada de cada; numa só, o acaso move um time vários lugares. A Bundesliga teve 2,65 gols por jogo, e o Bayern fez 87 pontos.
Na Liga dos Campeões, 250 confrontos sorteados entre os 36 clubes
deram 2,86 gols por jogo e 4,4% de diferenças de 5 gols ou mais.

**Falta medir** se essa distância se mantém depois de alguns anos de mercado.
