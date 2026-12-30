# Copa Intercontinental da FIFA

Os seis campeões continentais do ano, em cinco jogos únicos, com prorrogação e pênaltis. Existe só no mundo que tem os torneios de todos os continentes: `create.ts --ligas CONCACAF,AFC,CAF` (ou `todas`). O mundo padrão não a tem.

**Como é:** segue o formato e as semanas de 2026. Em 25 de agosto, o campeão da Ásia ou o da África recebe o da Oceania; em 18 de setembro, o vencedor visita o outro. Em dezembro, em campo neutro: o campeão da Libertadores contra o da Concacaf no dia 8, o vencedor contra o de Ásia, África e Oceania no dia 11, e a final contra o campeão da Europa no dia 15.

**Quando abre:** entre 21 de junho e 31 de julho, com os campeões da Ásia, da África, da Concacaf e da Europa conhecidos. A vaga da América do Sul espera a final da Libertadores, em novembro.

**O que difere da vida real** está em `simplified`, em `backend/src/modules/competitions/intercontinental.ts`:

- A FIFA ainda não publicou a edição de 2027. Quando publicar, formato e datas precisam ser conferidos.
- Quem recebe a Oceania se reveza entre Ásia e África, como de 2024 a 2026. É leitura nossa das três edições, e não regra achada no regulamento.
- A liga da Oceania não é jogada: o Auckland FC, campeão dela em 2026, representa o continente todo ano. No jogo ele disputa a liga da Austrália, como na vida real.
- Cartões e banco não foram achados em fonte: dois amarelos tiram de um jogo, com 12 reservas.

Fontes: [jogos de 2026](https://inside.fifa.com/news/qatar-host-final-matches-intercontinental-cup-2026), [tabela de dezembro](https://inside.fifa.com/news/match-schedule-announced-ntercontinental-cup-qatar-2026), [formato](https://en.wikipedia.org/wiki/2026_FIFA_Intercontinental_Cup).
