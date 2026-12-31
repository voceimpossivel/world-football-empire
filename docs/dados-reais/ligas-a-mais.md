# Ligas a mais, por escolha de quem cria o mundo

Cada liga a mais custa tempo em todo dia com jogo, porque o motor joga todas as partidas. Por isso o mundo padrão fica como está, e quem cria o mundo escolhe o resto. A escolha é feita uma vez: um mundo pronto não ganha ligas depois.

Na tela, a aba Criar mundo da operação mostra as mesmas escolhas, com quantos clubes cada uma soma. Por comando:

- `create.ts --ligas padrao` (ou sem nada): 1.395 clubes e 72 ligas.
- `create.ts --ligas todas`: 2.313 clubes, 122 ligas, 52 copas nacionais, a [Copa dos Campeões da Concacaf](concacaf.md), as [duas Ligas dos Campeões da AFC](afc.md) e a [Liga dos Campeões e a Copa da Confederação da CAF](caf.md).
- `create.ts --ligas JPN,BEL`: o padrão e o que houver a mais nesses países, pela sigla da FIFA.
- `create.ts --ligas CONCACAF`: o padrão e a copa de clubes da Concacaf, com 12 clubes a mais.
- `create.ts --ligas AFC`: o padrão e as duas Ligas dos Campeões da Ásia, com 35 clubes a mais.
- `create.ts --ligas CAF`: o padrão, a Liga dos Campeões e a Copa da Confederação da África, com 17 clubes a mais.
- Com `CONCACAF,AFC,CAF` juntos, o mundo ganha também a [Copa Intercontinental](intercontinental.md).
- `WFE_PLAY_LIGAS=todas scripts/play.sh`: o mesmo, na primeira vez que o jogo abre.

O que cada país traz está em `backend/src/app/universe/leagues.ts` e nas páginas das [segundas divisões](segundas-divisoes.md), das [terceiras da Europa](terceiras-divisoes.md), das primeiras divisões [que atravessam o ano](primeiras-divisoes.md) e [de ano civil](primeiras-divisoes-ano-civil.md) e das copas ([treze da Europa](copas-da-europa-2.md) e [mais dez](copas-nacionais-3.md)).

## Quanto custa

Medido em 30/12/2026, com o motor real, 4 núcleos e uma execução de cada (semente 7). A coluna "Todas" foi medida de novo com as 52 copas.

| | Padrão | Todas |
| --- | --- | --- |
| Criar o mundo | 10,9 s | 15,0 s |
| Banco no primeiro dia | 74 MB | 95 MB |
| 10 de janeiro de 2027 | 48,6 s (208 jogos) | 52,6 s (215 jogos) |
| 11 de janeiro, sem jogo | 3,0 s | 4,5 s |
| 12 de janeiro | 9,8 s (30 jogos) | 13,7 s (47 jogos) |
| Dia mais cheio já marcado | 408 jogos, 9 de maio | 492 jogos, 4 de abril |

Em janeiro quase todas as ligas a mais estão paradas, e por isso a diferença parece pequena. O dia mais cheio não foi medido em nenhum dos dois mundos; ele tem 21% mais jogos com todas as ligas.

Rússia, Bulgária e México (`--ligas RUS,BUL,MEX`), na mesma máquina e também uma execução só: banco de 77 MB; 10 de janeiro em 52,3 s (208 jogos), 11 em 3,2 s (sem jogo) e 12 em 10,2 s (30 jogos). Os números de jogos são os do padrão, porque as três ligas estão paradas nesses dias. A coluna "Todas" acima foi medida antes de elas entrarem.

Tunísia (`--ligas TUN`), nas mesmas condições: banco de 75 MB. A segunda divisão volta em 23 de janeiro: o dia 23 levou 18,5 s (80 jogos) e o 24, 64,8 s (278 jogos). O dia 24 não foi medido sem a Tunísia, então o que ela soma não está separado.

Islândia, Geórgia e Ilhas Faroé, cada uma com as duas divisões (`--ligas ISL,GEO,FRO`), nas mesmas condições: 1.412 clubes, 78 ligas e banco de 77 MB; 10 de janeiro em 45,2 s (208 jogos), 11 em 3,3 s (sem jogo) e 12 em 9,1 s (30 jogos). As seis ligas começam entre fevereiro e maio, então os dias com jogos delas não foram medidos.

Irlanda, Finlândia e Estônia, também com as duas divisões (`--ligas IRL,FIN,EST`): 1.410 clubes, 78 ligas e banco de 77 MB; 10 de janeiro em 50,0 s (208 jogos), 11 em 7,2 s (sem jogo) e 12 em 13,1 s (30 jogos). Também começam depois de janeiro.

Terceiras divisões de seis países (`--ligas ENG,ESP,FRA,GER,ITA,POR`): 1.530 clubes, 79 ligas e banco de 82 MB; 10 de janeiro em 56,9 s (255 jogos), 11 em 8,6 s (sem jogo), 12 em 15,4 s (39 jogos), 13 em 48,4 s (173 jogos) e 16 em 29,6 s (120 jogos). Estas ligas estão em andamento em janeiro, então o custo aparece desde o primeiro dia.
