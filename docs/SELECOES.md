# Seleções no jogo

O que já se disputa entre países, de onde vieram as regras e o que ainda difere do real. Dados em `backend/src/modules/competitions/nations.ts`; `nations-africa.ts`, `nations-concacaf.ts`, `nations-asia.ts` `nations-world.ts` e `euro.ts`; abertura do mundo em `backend/src/app/world/nations.ts`; convocação em `nationals.ts`.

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
| Eliminatórias da Copa de 2030, Ásia | 46 seleções: dez confrontos de ida e volta em março de 2027 e nove grupos de quatro até março de 2028; passam 18 | 128 |
| Eliminatórias da Copa de 2030, Concacaf | 35 seleções: onze confrontos em setembro de 2027 e seis grupos de quatro até março de 2028; passam 12 | 94 |
| Eliminatórias da Copa Africana de 2028 | as 54 seleções: seis confrontos em junho de 2027 e doze grupos de quatro em setembro, outubro e novembro; passam 24 | 156 |
| Repescagem da Euro 2028 | em março de 2028, com 8 ou 12 seleções: o formato depende de quantas das quatro sedes usam as duas vagas guardadas | 6, 8 ou 9 |
| Euro 2028 | 24 seleções, de 9 de junho a 9 de julho de 2028, com as datas e a chave publicadas | 51 |

- **Liga das Nações e Euro se ligam.** Quem ganha ou perde nas quartas da Liga das Nações entra no grupo que o sorteio reservou. Nos grupos G e I a primeira parte começa em março.
- **Vagas.** Vão à Euro os doze primeiros e os oito melhores segundos, comparados só pelos jogos contra os quatro primeiros do grupo. A competição termina sem campeão.
- **Repescagem da Euro.** Abre quando as eliminatórias acabam. Duas vagas são das melhores sedes que não passaram direto (Inglaterra, Irlanda, Escócia, País de Gales). Usadas as duas, são dois caminhos de quatro; uma, três caminhos; nenhuma, quatro confrontos de ida e volta. Entram os segundos colocados que sobraram e os vencedores de grupo da Liga das Nações, na ordem dela. Duas sedes não caem no mesmo caminho, nem a Irlanda do Norte com uma delas.
- **Sorteio da Euro.** Cada sede classificada é a cabeça do grupo já publicado para ela, e a Irlanda do Norte, a do grupo D. Os outros vão a potes pela classificação geral das eliminatórias.
- **Mundo criado antes.** Um mundo aberto antes desta versão não guardou a classificação geral, e por isso segue sem repescagem e sem Euro.
- **Quem joga.** Cada país chama 26. Onde faltam atletas no catálogo o jogo cria os que faltam: 3.034 na primeira data FIFA do mundo padrão, a grande maioria de fora da Europa e da América do Sul. São marcados como inventados e jogam em clubes que o jogo não tem: não aparecem livres no mercado. Nenhum clube novo entra por causa das seleções.
- **Torneio de um mês.** Copa Africana, Copa Ouro, Copa da Ásia e Euro têm lista própria, sete dias antes da apresentação (16 de junho e 17 de dezembro de 2027, 2 de junho de 2028). O atleta fica fora do clube até a seleção cair: volta no dia seguinte ao último jogo dela ou, na fase de grupos, quando a fase inteira acaba.
- **Eliminatória com sorteio por fazer.** O país que entra direto na segunda fase é convocado mesmo antes do sorteio, e não marca amistoso naquela data.
- **Países novos.** Oitenta e cinco países entram só com a seleção: 24 da África, 26 da Concacaf e 35 da Ásia. O primeiro dia do mundo padrão continua pesando 74 MB e criar o mundo leva 13 s (30/12/2026, 4 núcleos, uma execução).
- **Na tela.** A tabela mostra o código do país no lugar do escudo: o jogo não tem os escudos das federações e não inventa um.
- **Próxima data.** `getNationalTeam` diz em `nextWindow` o dia da próxima lista e os dias da data FIFA, mesmo antes da primeira convocação.

## Diferenças do real

- Eliminatórias da Copa de 2030: só entram as fases com datas anunciadas. Quem passa fica guardado: a terceira fase da Ásia e a final da Concacaf ainda não existem no jogo. As rodadas de março de 2028 na Ásia e o dia de cada rodada na Concacaf são suposição, e o jogo sorteia no início de cada fase.
- Copa Africana de 2028: a sede sai até fevereiro de 2027 e a imprensa fala em 28 seleções. Até haver anúncio, as 54 disputam as 24 vagas, e a fase final não existe no jogo.
- América do Sul, África, Europa e Oceania não têm formato ou datas oficiais para 2030 (30/12/2026) e por isso não têm eliminatória no jogo.
- Copa da Ásia: a tabela com as datas novas ainda não saiu. Os jogos seguem a de antes do adiamento, com todos os dias mudados igualmente.
- Nos quatro torneios, o dia da apresentação é o mesmo para todas as seleções, e é suposição. Ainda não há sorteio oficial da fase final da Copa Africana: o jogo sorteia. Datas e sedes supostas estão no campo `simplified` de cada regulamento.
- Os nomes dos atletas inventados são combinações de nomes comuns de cada país, sem relação com atletas reais.
- A sede da fase final da Liga das Nações ainda não foi escolhida: os quatro jogos são em campo neutro.
- As repescagens entre as Ligas A, B e C de março de 2027 não são disputadas.
- Euro: cada fase do mata-mata é num dia só, os jogos das sedes contam como campo neutro, e a regra oficial dos potes não foi lida.
- Esgotados os critérios de campo vem o sorteio: cartões e a classificação da Liga das Nações não desempatam.
- A contagem de amarelos e o número de reservas são suposição: os regulamentos não foram lidos.

Faltam a Copa do Mundo, as demais eliminatórias e a Copa América.
