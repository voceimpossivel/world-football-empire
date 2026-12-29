# Catálogo de clubes reais

Clubes de cada divisão, um arquivo por país, em `backend/src/app/universe/clubs/countries/`; os torneios entre países ficam em `clubs/continental/`, um por confederação, e só citam os clubes. Hoje os campeonatos do jogo ainda não leem este catálogo: ele é a fonte de participantes para ligá-los.

| País | Clubes | Campeonatos com participantes |
|---|---|---|
| Brasil | 381 (341 daqui e 40 das Séries A e B, descritos em `real-2027.json`) | Séries A (20), B (20), C (24) e D (96), Copa do Brasil (128) e Supercopa Rei (2) de 2027; 32 listas estaduais, abaixo |
| Argentina | 101 | Primera División (30) e Primera Nacional (36) de 2027; Torneo Federal A (37) de 2026 |
| Bolívia | 16 | División Profesional (16) de 2027 |
| Chile | 44 | Liga de Primera (16) de 2027; Liga de Ascenso (16) e Segunda División (14) de 2026 |
| Colômbia | 36 | Liga (20) e Torneo (16) DIMAYOR de 2027 |
| Equador | 16 | LigaPro Serie A (16) de 2027 |
| Paraguai | 26 | Copa de Primera (12) de 2027; División Intermedia (16) de 2026 |
| Peru | 72 | Liga 1 (18) e Liga 2 (18) de 2027; Liga 3 (37) de 2026 |
| Uruguai | 27 | Liga AUF (16) de 2027; Segunda División (14) de 2026 |
| Venezuela | 29 | Liga FUTVE (14) de 2027; Liga FUTVE 2 (17) de 2026 |

São 748 clubes em 10 países. Torneios entre países: **Libertadores de 2027** (28 nos grupos, 13 na fase 2 e 6 na fase 1) e **Sul-Americana de 2027** (12 nos grupos e 32 na fase 1). As vagas que saem dos próprios torneios não estão aqui.

Uma divisão marcada 2026 é a lista mais recente encontrada, não a de 2027: um clube que subiu ou caiu pode aparecer nas duas. `tier` segue a lista mais nova.

### Estaduais do Brasil

São 32 listas de 20 estados; cada uma traz `region` (estado) e `level` (divisão dentro dele). Vale a lista mais nova: 14 são de 2027, 17 de 2026 e a do Piauí é de 2025.

| Divisões com lista | Estados |
|---|---|
| Quatro | RJ |
| Três | MG, SC |
| Duas | AM, BA, PR, RS, SP |
| Só a primeira | AC, AL, CE, ES, GO, PA, PB, PE, PI, RO, RR, SE |
| Nenhuma, por falta de lista atual na fonte | AP, DF, MA, MS, MT, RN, TO |

Os estados sem lista só têm aqui os clubes das competições nacionais. Faltam também as Séries A3 e A4 de São Paulo. Em Pernambuco as duas divisões foram unificadas em 2026–27 (31 clubes).

Não há escudo, uniforme, foto nem elenco. Nenhum clube autorizou ou patrocina o projeto. **Antes de publicar ou vender o jogo, os nomes precisam de licença ou de parecer jurídico.**

## De onde vem cada coisa

| Dado | Fonte |
|---|---|
| Participantes, cidade e estado | páginas de 2027 na Wikipédia em português; `sources` guarda a versão exata lida em `readOn` |
| Participantes dos outros países e torneios da CONMEBOL | páginas da temporada na Wikipédia em inglês |
| Estado ou província fora do Brasil | Wikidata, pela cidade; cinco preenchidos à mão |
| Ranking | nos clubes da Libertadores de fora do Brasil, o da CONMEBOL de 14/12/2026; no Brasil, o Ranking Nacional de Clubes de 2027 da CBF, pela Wikipédia |
| Estádio e capacidade | tabela da competição (na Série D, a referência de 2026) e, sem ela, a página do clube |
| Fundação | página do clube; sem ela, a Wikidata (CC0) |
| Cores | códigos de cor do uniforme principal na página do clube; se só há uma, a segunda é branco ou preto. Aproximação |
| Sigla (`short`) | gerada, sem repetição no país. **Não é a oficial** |
| Reputação | **estimada** por fórmula, com o ranking e a divisão; fora do Brasil, também com a capacidade do estádio. Não é afirmação sobre o clube |

O texto da Wikipédia é CC BY-SA 4.0; daqui saem só os fatos. Nada vem do Transfermarkt nem de bases derivadas dele.

## Limites conhecidos

- Campo sem informação fica nulo. No Brasil: 7 clubes sem estádio, 58 sem capacidade, 13 sem fundação e 15 sem cores.
- Clube fora das quatro séries nacionais tem `tier` nulo, e a reputação vem só da divisão estadual.
- Três cidades foram corrigidas à mão: Niteroiense, Barra Mansa e Grapiúna.
- A Wikipédia e a Wikidata divergem no ano de fundação de 9 clubes, em geral por refundação; vale a Wikipédia.
- A capacidade do Canarinho, do São Raimundo-RR, foi corrigida: a tabela da Série D repetia a do Castelão do Maranhão.
- Mandos da Série D de 2027 ainda não foram publicados; os estádios podem mudar.
- Fora do Brasil, ficam nulos: estádio de 20 clubes, capacidade de 59, fundação de 40 e cores de 52. São quase todos de divisões menores, sem página própria.
- 12 equipes reservas do Peru, da Venezuela e do Brasil disputam ligas de acesso e trazem `reserve`.
- Faltam as divisões sem lista publicada nas fontes: segundas da Bolívia e do Equador, terceiras do Paraguai e do Uruguai e as regionais.
- A Sul-Americana está na ordem das vagas de cada país, sem ranking.
- No Brasil, clubes sem posição no ranking ficam no fim das listas, em ordem alfabética.

## Acrescentar um país

Crie `countries/XXX.json` com o código de três letras; `index.ts` o encontra sozinho. `id` e `short` de quem já existe não mudam. Vaga ainda não definida fica de fora, nunca com um palpite. `backend/test/clubs.test.ts` confere tudo.
