# Copa dos Campeões da Concacaf

Opção na criação do mundo: `create.ts --ligas CONCACAF` (ou `todas`). O mundo padrão não a tem. São 27 clubes: nove do México, seis da MLS e doze que só existem no jogo por ela, de Canadá (3), Costa Rica (3), Honduras (3), Jamaica (2) e Haiti (1). Quem também escolhe o Canadá (`--ligas CONCACAF,CAN`) não recebe os canadenses duas vezes.

**O que é real em 2027:** os 27 participantes, os onze confrontos da primeira fase, os cinco clubes que entram nas oitavas, o mando e a chave até a final, do sorteio publicado. O regulamento é o de 2026, o mais novo achado: dois amarelos suspendem, com a conta zerada depois da primeira fase e das quartas; banco de 12; o atleta joga por um clube só na edição; gol fora desempata; das quartas em diante decide em casa quem somou mais pontos desde as oitavas, com os desempates oficiais até as vitórias fora; a final é um jogo só, na casa da melhor campanha.

**Edições seguintes:** abrem em 31 de dezembro. Cada país mantém o número de vagas. México, Estados Unidos e, se escolhido, Canadá mandam os mais bem colocados da última liga encerrada; nos outros países, sem liga no jogo, voltam os mesmos clubes. Entram direto nas oitavas o campeão e o melhor de cada região (México; Estados Unidos e Canadá; América Central; Caribe). Na vida real essas vagas vêm da Leagues Cup, da Copa Centro-Americana e da Copa do Caribe, que o jogo não tem.

**O que difere da vida real** está em `simplified`, em `backend/src/modules/competitions/concacaf.ts`. O principal:

- Cada fase é jogada num dia só. A primeira fase real vai de 2 a 25 de fevereiro.
- Confronto de ida e volta empatado também em gols fora é decidido por uma disputa de pênaltis sorteada, sem prorrogação, porque o motor só conhece a soma dos gols.
- A fase em que o árbitro de vídeo começa não foi conferida: o jogo usa as oitavas.
- O confronto entre as duas últimas chaves das quartas foi deduzido: as fontes citam os outros três.
- Os atletas dos doze clubes são inventados, e a renda deles é estimativa nossa.
