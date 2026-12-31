# Premiação das competições

Valores reais por fase, vitória e título, pagos aos clubes no fechamento de cada mês. A tabela fica em `backend/src/app/world/prize-money.ts`.

## Escala

O dinheiro do jogo é menor que o de verdade: a receita anual de referência do Flamengo no jogo é de R$ 243 milhões e a do Real Madrid, de R$ 313 milhões.
Todo prêmio é convertido para reais e multiplicado por **0,1**. A proporção entre competições e entre fases é a real; o valor absoluto não é.
A escala é uma escolha do jogo, não um dado, e pode mudar num lugar só (`PRIZE_SCALE`).

Câmbio: PTAX de 29/12/2026 (US$ 1 = R$ 5,6797; € 1 = R$ 6,0546); libra pela paridade de 0,8367 por euro de 07/12/2026.

## Fontes, conferidas em 30/12/2026

| Competição | Temporada dos valores | Fonte |
|---|---|---|
| Liga dos Campeões, Liga Europa e Liga Conferência | 2026–27, provisórios | [Circular 48/2026 da Uefa](https://www.ksi.is/api/download/media/e1wixrnh/20260713_circular_2026_48_en-1.pdf), cópia publicada pela federação da Islândia |
| Libertadores | 2026 | [Lance!](https://www.lance.com.br/lance-negocios/premiacao-libertadores-2026-bate-valor-recorde-veja-quanto-vale-cada-fase.html), [Trivela](https://trivela.com.br/america-do-sul/premiacao-libertadores-sul-americana-2026-valores-fases-campeao/) |
| Sul-Americana | 2026 | [Trivela](https://trivela.com.br/america-do-sul/premiacao-libertadores-sul-americana-2026-valores-fases-campeao/) |
| Copa do Brasil | 2026 (os de 2027 não saíram) | [Blog de Cassio Zirpoli](https://cassiozirpoli.com.br/premiacao-da-copa-do-brasil-2026-passa-de-r-500-milhoes-confira-as-cotas-de-cada-fase/) |
| Liga dos Campeões da AFC | 2026–27 | [Regulamento da AFC](https://assets.the-afc.com/downloads/tournament-regulations/Amended-ACL-Elite-26-27-Competition-Regulations-Apr28upd.pdf), artigos 52 e 53 |
| Liga dos Campeões e Copa da Confederação da CAF | desde 2025–26 | [Pan-Africa Football](https://panafricafootball.com/article/caf-approves-new-increase-in-prize-money-for-teams-in-champions-league-and-confederation-cup) |
| Copa Intercontinental | edição anterior (a de 2026 não foi publicada) | [MKT Esportivo](https://www.mktesportivo.com/2026/12/qual-a-premiacao-em-dinheiro-da-copa-intercontinental-2026/) |
| Segunda Liga dos Campeões da AFC | desde 2024–25 | [Khel Now](https://khelnow.com/football/indian-football-afc-announce-afc-champions-league-two-prize-money-202406) |
| Copa dos Campeões da Concacaf (só o título) | 2026 | [Bolavip](https://bolavip.com/en/soccer/concacaf-champions-cup-prize-money) |
| Recopa Sul-Americana | 2026 | [Band](https://www.band.com.br/esportes/recopa-sul-americana-quanto-o-flamengo-pode-faturar-se-for-campeao-202602181918) |
| EFL Cup (só a final) | 2025–26 | [Bolavip](https://bolavip.com/en/soccer/2026-efl-cup-prize-money-how-much-does-the-winner-of-arsenal-vs-man-city-get) |
| Coupe de France (só os dois finalistas) | 2025–26 | [FFF](https://www.fff.fr/article/16823-la-finale-lens-nice-en-chiffres.html) |
| Supercopa Rei | 2026 | [Band](https://www.band.com.br/esportes/cbf-aumenta-premiacao-da-supercopa-veja-quanto-o-campeao-vai-receber-202601301234) |
| Coppa Italia | 2025–26; a página se contradiz em alguns valores, e vale a tabela dela | [Salary Leaks](https://www.salaryleaks.com/prize-money/coppa-italia) |
| FA Cup | 2026–27 | [Compound](https://compound.ie/sport/prize-money/football/fa-cup/) |
| DFB-Pokal | 2026–27 | [Football-finance](https://football-finance.com/dfb-pokal-prize-money-2026-27-germanys-cup-pays-e83m-and-rewrites-the-final/), que cita a kicker e a DFB |

## O que falta ou difere do real

- Ligas nacionais (Brasileirão, Premier League e outras) continuam com a conta do jogo: fração da receita da divisão pela posição.
- As demais copas e torneios continentais também.
- Sul-Americana: o valor da primeira fase não foi achado, e ela não paga.
- Uefa: não há fases preliminares no jogo, e a parcela por valor de mercado de televisão não é paga.
- Demais supercopas, Copa del Rey, Taça de Portugal e as copas sem valor em fonte ainda pagam pela conta do jogo.
- AFC: o auxílio de viagem das fases preliminares não se aplica, porque o jogo não as tem.
- Temporada da Uefa pega em andamento: paga só os jogos disputados dentro do mundo, mais a vaga e a posição final.

## Efeito na economia

Somando todas as fases, a Liga dos Campeões distribui no jogo cerca de R$ 1,5 bilhão por temporada, a Liga Europa R$ 340 milhões, a Conferência R$ 170 milhões,
a Libertadores R$ 140 milhões e a Sul-Americana R$ 45 milhões (as da Ásia e da África somam bem menos que a Libertadores) (contas aproximadas sobre os valores das fontes, na escala). Antes, cada copa pagava cerca de 1% da
receita de referência dos participantes. É dinheiro novo no mundo e concentrado nos clubes de torneio continental, como na vida real. O que se mediu está abaixo; o efeito em muitas
temporadas com o motor real **não foi medido**.

### Duas temporadas, com e sem a premiação real (31/12/2026)

Mundo padrão (1.348 clubes), semente 1, `backend/bench/seasons.ts --real` com o motor de teste, de placar sorteado. "Sem" é o main antes do PR 213.

| | 2027 sem | 2027 com | 2028 sem | 2028 com |
|---|---|---|---|---|
| Caixa somado (R$ bilhões) | 21,5 | 21,9 | 23,5 | 24,0 |
| Receita somada (R$ bilhões) | 83,2 | 83,4 | 83,7 | 84,1 |
| Clubes com contas atrasadas | 9 | 16 | 35 | 38 |
| Gini do caixa | 0,638 | 0,640 | 0,660 | 0,658 |
| Transferências | 1.880 | 1.905 | 1.498 | 1.562 |

O efeito é pequeno e não aumenta a concentração do dinheiro. Alguns clubes que antes recebiam pela conta do jogo passam a receber menos, sobretudo nas copas em que só a final tem valor em fonte (EFL Cup, Coupe de France). É uma semente só, e a concentração de títulos **não foi medida**: com placar sorteado ela não diria nada.

## Prêmio por posição nas ligas

Nas ligas o total pago continua o do jogo (4% da receita de referência da divisão); o que vem da vida real é a parte de cada posição.

| Liga | Desenho | Fonte |
|---|---|---|
| Série A do Brasil | cotas de 2026 do 1º ao 16º; os quatro rebaixados não recebem | [Um Dois Esportes](https://www.umdoisesportes.com.br/campeonatos/brasileirao/brasileirao-2026-quanto-cada-clube-recebera-premiacao/) |
| Premier League | uma cota por posição, 20 para o campeão e 1 para o último (2025–26) | [The Esk](https://theesk.org/2026/11/29/the-analysis-series-premier-league-central-payments-2025-26-merit-facility-fees-efl/) |

As demais ligas seguem a curva própria do jogo.
