# Seleções no jogo

O que já se disputa entre países, de onde vieram as regras e o que ainda difere do real. Dados em `backend/src/modules/competitions/nations.ts`; abertura do mundo em `backend/src/app/world/nations.ts`; convocação em `nationals.ts`.

| Competição | O que acontece no jogo | Jogos |
|---|---|---|
| Liga das Nações da UEFA | quartas de final em março de 2027 (ida e volta), semifinais, terceiro lugar e final em junho | 12 |
| Eliminatórias da Euro 2028 | os doze grupos publicados, com 54 seleções, mando e data de cada jogo, de março a novembro de 2027 | 192 |

- **As duas se ligam.** Quem ganha ou perde nas quartas da Liga das Nações entra no grupo que o sorteio reservou. Nos grupos G e I a primeira parte começa em março.
- **Vagas.** Vão à Euro os doze primeiros e os oito melhores segundos, comparados só pelos jogos contra os quatro primeiros do grupo. A competição termina sem campeão.
- **Quem joga.** Cada país chama 26. Em 17 países faltam atletas no catálogo: o jogo cria os que faltam, cerca de 390 no mundo real, marcados como inventados e sem clube. Nenhum clube novo entra por causa das seleções.
- **Na tela.** A tabela mostra o código do país no lugar do escudo: o jogo não tem os escudos das federações e não inventa um.
- **Próxima data.** `getNationalTeam` diz em `nextWindow` o dia da próxima lista e os dias da data FIFA, mesmo antes da primeira convocação.

## Diferenças do real

- A sede da fase final da Liga das Nações ainda não foi escolhida: os quatro jogos são em campo neutro.
- As repescagens entre as Ligas A, B e C de março de 2027 não são disputadas.
- A repescagem da Euro, de março de 2028, e as duas vagas guardadas para os países-sede ainda não existem no jogo, nem a própria Euro.
- Esgotados os critérios de campo vem o sorteio: cartões e a classificação da Liga das Nações não desempatam.
- A contagem de amarelos e o número de reservas são suposição: os regulamentos não foram lidos.

Faltam Copa do Mundo e eliminatórias, Copa América, Copa da Ásia e Copa Africana.
