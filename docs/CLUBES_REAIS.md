# Catálogo de clubes reais

Clubes de cada divisão, um arquivo por país, em `backend/src/app/universe/clubs/`. Hoje os campeonatos do jogo ainda não leem este catálogo: ele é a fonte de participantes para ligá-los.

| País | Clubes | Campeonatos com participantes |
|---|---|---|
| Brasil | 174 (134 daqui e 40 das Séries A e B, descritos em `real-2027.json`) | Séries A (20), B (20), C (24) e D (96), Copa do Brasil (128) e Supercopa Rei (2) de 2027 |

Não há escudo, uniforme, foto nem elenco. Nenhum clube autorizou ou patrocina o projeto. **Antes de publicar ou vender o jogo, os nomes precisam de licença ou de parecer jurídico.**

## De onde vem cada coisa

| Dado | Fonte |
|---|---|
| Participantes, cidade e estado | páginas de 2027 na Wikipédia em português; `sources` guarda a versão exata lida em `readOn` |
| Ranking | Ranking Nacional de Clubes de 2027 da CBF, pela Wikipédia |
| Estádio e capacidade | tabela da competição (na Série D, a referência de 2026) e, sem ela, a página do clube |
| Fundação | página do clube; sem ela, a Wikidata (CC0) |
| Cores | códigos de cor do uniforme principal na página do clube; se só há uma, a segunda é branco ou preto. Aproximação |
| Sigla (`short`) | gerada, sem repetição no país. **Não é a oficial** |
| Reputação | **estimada** por fórmula, com o ranking e a divisão. Não é afirmação sobre o clube |

O texto da Wikipédia é CC BY-SA 4.0; daqui saem só os fatos. Nada vem do Transfermarkt nem de bases derivadas dele.

## Limites conhecidos

- Campo sem informação fica nulo. No Brasil: 2 clubes sem estádio e 11 sem capacidade.
- A Wikipédia e a Wikidata divergem no ano de fundação de 9 clubes, em geral por refundação; vale a Wikipédia.
- A capacidade do Canarinho, do São Raimundo-RR, foi corrigida: a tabela da Série D repetia a do Castelão do Maranhão.
- Mandos da Série D de 2027 ainda não foram publicados; os estádios podem mudar.
- Clubes sem posição no ranking ficam no fim das listas, em ordem alfabética.

## Acrescentar um país

Crie o arquivo com o código de três letras e inclua-o em `CATALOGS`, em `index.ts`. `id` e `short` de quem já existe não mudam. Vaga ainda não definida fica de fora, nunca com um palpite. `backend/test/clubs.test.ts` confere tudo.
