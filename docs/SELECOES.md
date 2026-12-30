# Seleções no jogo

O que já se disputa entre países, de onde vieram as regras e o que ainda difere do real. Dados em `backend/src/modules/competitions/nations.ts`; `nations-africa.ts`, `nations-concacaf.ts` e `nations-asia.ts`; abertura do mundo em `backend/src/app/world/nations.ts`; convocação em `nationals.ts`.

| Competição | O que acontece no jogo | Jogos |
|---|---|---|
| Liga das Nações da UEFA | quartas de final em março de 2027 (ida e volta), semifinais, terceiro lugar e final em junho | 12 |
| Eliminatórias da Euro 2028 | os doze grupos publicados, com 54 seleções, mando e data de cada jogo, de março a novembro de 2027 | 192 |
| Eliminatórias da Copa Africana | os doze grupos na situação real depois da quarta rodada; as duas últimas em março de 2027; passam 21, mais Quênia, Tanzânia e Uganda, que são sede | 48 |
| Copa Africana de Nações | 24 seleções, seis grupos, oitavas em diante, de 19 de junho a 17 de julho de 2027 | 52 |
| Liga das Nações da Concacaf | semifinais, terceiro lugar e final em março de 2027 | 4 |
| Preliminar da Copa Ouro | 14 jogos que dão sete vagas | 14 |
| Copa Ouro | 16 seleções, até a final de 11 de julho de 2027 | 39 |
| Copa da Ásia | 24 seleções, os seis grupos sorteados e a chave publicada, de 23 de dezembro de 2027 a 21 de janeiro de 2028 | 51 |

- **As duas se ligam.** Quem ganha ou perde nas quartas da Liga das Nações entra no grupo que o sorteio reservou. Nos grupos G e I a primeira parte começa em março.
- **Vagas.** Vão à Euro os doze primeiros e os oito melhores segundos, comparados só pelos jogos contra os quatro primeiros do grupo. A competição termina sem campeão.
- **Quem joga.** Cada país chama 26. Onde faltam atletas no catálogo o jogo cria os que faltam: 2.313 na primeira data FIFA do mundo padrão, a grande maioria da África e da Concacaf. São marcados como inventados e jogam em clubes que o jogo não tem: não aparecem livres no mercado. Nenhum clube novo entra por causa das seleções.
- **Torneio de um mês.** Copa Africana, Copa Ouro e Copa da Ásia têm lista própria, sete dias antes da apresentação (16 de junho e 17 de dezembro). O atleta fica fora do clube até a seleção cair: volta no dia seguinte ao último jogo dela ou, na fase de grupos, quando a fase inteira acaba.
- **Países novos.** Quarenta e três países entram só com a seleção: 18 da África, 12 da Concacaf e 13 da Ásia. O primeiro dia do mundo padrão continua pesando 74 MB e criar o mundo leva 11 s (30/12/2026, 4 núcleos, uma execução).
- **Na tela.** A tabela mostra o código do país no lugar do escudo: o jogo não tem os escudos das federações e não inventa um.
- **Próxima data.** `getNationalTeam` diz em `nextWindow` o dia da próxima lista e os dias da data FIFA, mesmo antes da primeira convocação.

## Diferenças do real

- Copa da Ásia: a tabela com as datas novas ainda não saiu. Os jogos seguem a de antes do adiamento, com todos os dias mudados igualmente.
- Nos três torneios, o dia da apresentação é o mesmo para todas as seleções, e é suposição. Ainda não há sorteio oficial da fase final da Copa Africana: o jogo sorteia. Datas e sedes supostas estão no campo `simplified` de cada regulamento.
- Os nomes dos atletas inventados são combinações de nomes comuns de cada país, sem relação com atletas reais.
- A sede da fase final da Liga das Nações ainda não foi escolhida: os quatro jogos são em campo neutro.
- As repescagens entre as Ligas A, B e C de março de 2027 não são disputadas.
- A repescagem da Euro, de março de 2028, e as duas vagas guardadas para os países-sede ainda não existem no jogo, nem a própria Euro.
- Esgotados os critérios de campo vem o sorteio: cartões e a classificação da Liga das Nações não desempatam.
- A contagem de amarelos e o número de reservas são suposição: os regulamentos não foram lidos.

Faltam Copa do Mundo e eliminatórias, Copa América.
