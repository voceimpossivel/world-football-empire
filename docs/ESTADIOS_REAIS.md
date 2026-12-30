# Estádios reais

Cadastro em `backend/src/app/universe/stadiums.json`, lido por `stadiums.ts`. Vale só para universos com clubes reais. No universo fictício cada clube tem um estádio próprio e não há shows, porque as cidades inventadas não têm população.

## O que há

| Dado | Quantos | Fonte |
|---|---|---|
| Estádios | 344 | Wikidata e Wikipédia; `source` guarda o endereço. 33 estão sem fonte |
| Clubes com casa | 351 | 115 donos, 83 administram estádio de outro dono, 153 jogam de aluguel |
| Dono conhecido | 278 | 155 públicos, 116 de clube, 7 particulares. Os outros 66 aparecem como "não confirmado" |
| Formato (`plan`) | 48 | texto da Wikipédia: contorno, pista, anéis, cobertura e cantos. Campo que a fonte não diz fica nulo |
| População da cidade | 332 | Wikidata; serve para estimar quantos shows a cidade recebe |

Não há foto, escudo nem marca de patrocinador. Nenhuma foto foi consultada para o formato.

## Regras do jogo

- **Casa.** `owner`: o clube é dono. `concession`: outro é dono, o clube administra. Os dois ficam com a renda, pagam a manutenção e recebem propostas de show; quando dois clubes administram o mesmo estádio, dividem. `tenant`: paga 30% da bilheteria de cada jogo e não paga manutenção.
- **Shows.** As propostas saem no fim de cada mês, conforme a população da cidade e a lotação. O show fecha o estádio dois dias antes e um dia depois. Clube de pessoa tem 14 dias para responder; a IA responde na hora. A resposta não se desfaz.
- **Onde se joga.** Decidido na abertura do dia, nesta ordem: campo neutro do regulamento, escolha do mandante, casa. Show ou outro mandante no mesmo dia leva o jogo a um substituto. Clube da IA com casa pequena leva alguns jogos grandes a um estádio maior.
- **Torcida fora de casa.** Vão 95% na mesma cidade, 80% na mesma região e 60% mais longe.

Todos os números ficam em `STADIUM`, em `backend/src/app/world/stadium-rules.ts`. São **estimativas do jogo, sem fonte**: valor do show por lugar, noites por ano e os 30% de aluguel.

## Limites conhecidos

- 296 estádios sem formato. O desenho dos outros é simplificado, e em 40 deles o contorno não foi confirmado.
- Os contratos entre clubes e donos mudam; os daqui são os da data em `readOn`.
- Capacidade: vale a do catálogo de clubes, salvo erro evidente. Pode diferir do laudo do ano.
- Sem casa: Santa Cruz-AC, Porto-BA, 9 de Octubre, Atlético Rojiblanco e Universidad San Martín.
- Ainda não há desgaste do gramado, obras nem notícia de show.
