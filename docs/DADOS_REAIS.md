# Clubes e atletas reais

O universo padrão tem 1.349 clubes reais em 2027: 235 do Brasil, 286 dos outros nove países da Conmebol (a primeira divisão de todos e a segunda de sete), 105 da Ásia e da Austrália (Coreia do Sul, com duas divisões, Japão, Arábia Saudita, Catar, Emirados e Austrália), 84 da África (Egito, Marrocos, África do Sul, Tunísia e Argélia), 48 da América do Norte (18 do México e os 30 da MLS) e 591 da Europa. Da Europa: as duas primeiras divisões de Inglaterra, Espanha, Itália, Alemanha, França, Portugal e Holanda, Noruega e Suécia, a primeira de Bélgica, Turquia, Escócia, Áustria, Suíça, Grécia, Dinamarca, Tchéquia, Polônia, Croácia, Hungria, Ucrânia, Sérvia e Romênia, 37 clubes de divisões mais baixas que ainda estavam numa copa e os de outros países que estão num torneio da Uefa ([abaixo](#europa)). No Brasil, são as Séries A, B, C e D (20, 20, 24 e 96) e 75 sem divisão nacional, que disputam a Copa do Brasil ou um dos dezessete estaduais. Os 40 das Séries A e B têm elenco real; 24 da C e 42 da D, elenco em parte real, completado até 24 com inventados. Os 132 da primeira divisão de Inglaterra, Espanha, Itália, Alemanha, França, Holanda e Portugal têm elenco real, completado do mesmo jeito onde falta. São **4.675 profissionais reais**. Nos outros 1.111, o clube é real ([catálogo](CLUBES_REAIS.md)) e os 24 profissionais são inventados. A renda dos clubes dos vizinhos, de 35% a 60% da de um brasileiro de mesma reputação, é estimativa nossa, sem fonte. Clube de nome repetido leva a sigla do país: "Nacional (URU)". Abaixo da Série B e fora do Brasil não há equipes de base; quando a fonte não traz fundação, capacidade ou cores, o jogo usa uma estimativa na conta e deixa o dado em branco na tela, com cinza e branco no lugar das cores.

O mundo padrão continua com esses clubes. Quem cria o mundo pode pedir mais, com `create.ts --ligas todas` ou por país (`--ligas JPN,BEL`), e em `scripts/play.sh` com `WFE_PLAY_LIGAS`. Com todas são 1.801 clubes e 103 ligas: [a segunda divisão de dez países](dados-reais/segundas-divisoes.md), [a primeira de mais 21](dados-reais/primeiras-divisoes.md) e a copa nacional de treze. A lista está em `backend/src/app/universe/leagues.ts`.

Atletas (elencos, fotos, notas, carreira e a fonte de cada dado): [dados-reais/atletas.md](dados-reais/atletas.md). Quem monta o mundo é `real.ts`. `create.ts --fictional` ainda cria o mundo inventado, que os testes usam.

Escudos: só os que o Wikimedia Commons lista em domínio público, por escolha da pessoa em 29/12/2026. São 34 dos 40 (faltam Flamengo, Corinthians, Vasco, Sport, Náutico e Red Bull Bragantino, sem versão livre), em `web/public/crests/`, com a página de origem em `web/src/app/crests.json`; os outros clubes usam o desenho genérico. Domínio público é a avaliação de quem publicou no Commons e só trata de direito autoral: **todos continuam sendo marca registrada**. Não há foto de divulgação nem uniforme oficial, e nenhum clube, atleta ou liga autorizou ou patrocina o projeto. Nomes de pessoas e de clubes têm direitos próprios. **Antes de publicar ou vender o jogo, isto precisa de licença ou de parecer jurídico.**

## Europa

A temporada europeia já está no meio quando o mundo começa, em 10 de janeiro de 2027. Por isso cada liga nasce com os **placares reais já disputados** em 2026/27, em `backend/src/app/universe/clubs/results/`, lidos em 30/12/2026, e o jogo sorteia as rodadas que faltam. As punições em pontos de Southampton (4), Juve Stabia (4) e Marselha (1) contam. Limites:

- **Segunda divisão de Portugal:** as fontes de placares não concordam entre si. A tabela começa do zero e o jogo disputa só um turno.
- **As rodadas que faltam** não têm a ordem oficial: respeitam os confrontos e mandos que faltam, entre 10 de janeiro e a última rodada anunciada por cada liga, parando nas datas FIFA. As rodadas reais de 31 de dezembro a 9 de janeiro também são sorteadas pelo jogo.
- Os placares lidos diferem em um gol da tabela publicada em alguns clubes (Braga, Ajax, Go Ahead Eagles, Telstar e Willem II).
- **Elencos reais só na primeira divisão de sete países** ([abaixo](dados-reais/atletas.md#elencos-da-europa)). Nas segundas divisões e nas copas, os atletas são inventados. A renda dos clubes de cada país é estimativa nossa, sem fonte.
- A edição leva o ano em que termina: a temporada 2026/27 é a de 2027.
- As vagas europeias aparecem na tabela, e a Liga dos Campeões, a Liga Europa e a Liga Conferência são disputadas ([abaixo](#europa)). A terceira divisão não existe no mundo: ninguém cai da segunda nem sobe para ela.

**Mais dez primeiras divisões.** Bélgica, Turquia, Escócia, Áustria, Suíça, Grécia, Dinamarca, Tchéquia, Polônia e Croácia também entram na tabela real de 30/12/2026, com as punições de Anderlecht (1) e Volos (3), e cada uma segue o próprio formato: três turnos e divisão em dois grupos na Escócia e na Suíça, quatro turnos na Croácia, grupos por colocação na Áustria, Grécia, Dinamarca e Tchéquia. Limites:

- **Queda e acesso** em Bélgica, Turquia, Escócia, Áustria, Suíça e Polônia ([segundas divisões](dados-reais/segundas-divisoes.md)). Em Grécia, Dinamarca, Tchéquia e Croácia a segunda divisão ainda não é jogada, e na temporada seguinte voltam os mesmos clubes.
- **Basel x Zürich**, interrompido em 19/12/2026, não conta e é jogado de novo.
- Na Tchéquia, do sétimo ao décimo lugar ninguém joga depois da fase regular, porque o formato do grupo deles não foi confirmado. Na Grécia, os pontos levados a cada grupo são os da regra de 2025–26.
- As datas das fases finais são estimadas, menos as da Grécia.

**Copas nacionais.** FA Cup, EFL Cup (Copa da Liga Inglesa), Copa del Rey, Coppa Italia, DFB-Pokal, Taça de Portugal e KNVB Beker começam na fase em que estavam em 30/12/2026, com os confrontos e mandos reais já sorteados, em `clubs/results/cups-2027.json`; o resto é sorteado e jogado no jogo. Limites:

- **Coupe de France:** começa nos 32 avos de final, com os clubes que estavam vivos em 30/12/2026.
- Jogos marcados para antes de 10 de janeiro (oitavas da Copa del Rey e três das oitavas da Taça de Portugal) são jogados no dia 13; a FA Cup tem a terceira fase inteira no dia 10. Cada fase é num dia só.
- 26 clubes de divisões mais baixas entram no mundo por causa das copas, sem liga para jogar.
- De 2027–28 em diante, cada copa usa os clubes que existem no jogo: 64 na Inglaterra e de 34 a 43 nos outros países, em vez de mais de cem.
- Quantos amarelos suspendem e, em alguns países, desde quando há árbitro de vídeo não foram conferidos em fonte.
- **México, Noruega, Suécia e Coreia do Sul (30/12/2026):** temporada dentro do ano civil e elencos inventados. O México joga o Clausura de janeiro a maio e o Apertura de julho a dezembro, cada um com a sua liguilla. São publicadas as datas do Clausura e as rodadas da Noruega; na Suécia, o começo, a pausa e o fim; as da Coreia do Sul e as do Apertura são estimadas. As janelas de transferência são estimadas. O que difere em cada liga está em `simplified`, em `competitions/world.ts`.
- **Segundas divisões de dez países (30/12/2026):** Argentina, Uruguai, Chile, Colômbia, Equador, Peru, Paraguai, Noruega, Suécia e Coreia do Sul, com os clubes de 2027 e elencos inventados. Colômbia e Peru usam o formato de 2026, porque o de 2027 não foi achado, e o mata-mata argentino segue a regra de 2026. Na Coreia, o acesso é em parte suposição. As datas são estimadas entre o começo e o fim conhecidos; na Colômbia e no Peru, o ano inteiro é estimado. No México ninguém cai, como na vida real.
- **Vagas da Noruega e da Suécia na Uefa:** saem da temporada do ano civil anterior. Para 2027/28 seria a de 2026, que o jogo não tem: os clubes que estavam nos torneios de 2026/27 repetem.

**Torneios da Uefa.** Liga dos Campeões, Liga Europa e Liga Conferência de 2026–27 começam no ponto em que estavam em 30/12/2026: 324 placares reais e as duas rodadas de janeiro já marcadas nas duas primeiras, em `clubs/results/uefa-2027.json`; a Conferência já tinha acabado a fase de liga e abre na repescagem. A classificação que sai dos placares foi conferida com a publicada. Limites:

- Os 27 clubes de países sem liga no jogo (`real-guests.ts`) só disputam o torneio da Uefa: não têm campeonato nacional, e o dinheiro deles sai dessa conta. Nome, cidade, cores e estádio são reais; os elencos são inventados, com nomes comuns em cada país.
- Na temporada seguinte cada país mantém o número de vagas que tinha. Nos dezessete países com liga elas vêm da tabela, da copa nacional quando é jogada e dos títulos europeus; nos outros, os mesmos clubes voltam, porque o jogo não tem de onde tirar outros.
- Os jogos que caem na mesma semana de uma copa nacional têm prioridade; quem muda de dia é a copa.

O que cada regulamento simplifica está em `simplified`, em `europe.ts`, `europe-single.ts`, `europe-cups.ts` e `uefa.ts`, em `backend/src/modules/competitions/`.

## Séries C e D

São 838 atletas de 66 clubes, com o `id` do [catálogo](CLUBES_REAIS.md), lidos em 29 e 30/12/2026. `source` traz a página do elenco, ou o site principal onde os anúncios foram lidos, e `squadAsOf`, a data que ela dá.

| | Clubes com atletas reais | Atletas reais | Nascimento | Só o ano | Só prova de maioridade |
|---|---|---|---|---|---|
| Série C | 24 de 24 | 366 | 235 | 127 | 4 |
| Série D | 42 de 96 | 472 | 219 | 249 | 4 |

- **Nome real só com prova de que a pessoa é maior de 18 anos**, e um teste confere uma a uma: nascimento, ano ou presença num elenco profissional de 2024 (`seenPro`; o contrato profissional só é permitido a partir dos 16). Quase 500 atletas dos elencos lidos ficaram de fora por falta dessa prova, não por serem menores. O lugar deles é de atletas inventados.
- **Elencos:** da Wikipédia em português ou inglês, só com data de 2026, e dos sites oficiais. Caxias, Floresta, Maranhão, Altos, América de Natal, Manaus e Ferroviário já têm atletas que os próprios clubes anunciaram para 2027, só renovações e contratações com idade informada; quem não foi anunciado ficou de fora, mesmo podendo ter contrato. No Guarani, três reforços vêm das notícias do clube. O do Marcílio Dias é o da Copa Santa Catarina de 2026. O Figueirense é de 16/1/2026, já bem desatualizado. O do Velo Clube é de fevereiro. Nesses dois, parte dos atletas já deve ter saído.
- **Imprensa regional:** Uberlândia, Anápolis, Nacional, Gama, Botafogo-PB, Itabaiana, Treze, Sousa, Jataiense, Anapolina, Mixto, Luverdense, Sampaio Corrêa, CSA, XV de Piracicaba, Sergipe, FC Cascavel, Novo Hamburgo, Porto Vitória, Atlético-PI, Piauí, North, Campinense, Serra Branca, Manauara, Guarany de Bagé, São Luiz, Imperatriz, Brasil de Pelotas, Ceilândia, Goiatuba, Agro, Tombense, Humaitá, Brasiliense, Santa Catarina e reforços avulsos de outros 24 clubes vêm de notícias de contratação e de listas de elenco para 2027. Daqui saem só nome, posição e idade; textos e fotos não foram copiados. Só foram usados sites cujo `robots.txt` aceita a leitura. É parte de cada elenco: quem não teve a idade publicada ficou de fora. Em alguns atletas (Goiatuba, Agro, Brasiliense, Tombense), a idade vem de uma notícia mais antiga, ou a data da Wikidata ou da Wikipédia, conferida pela carreira ou pelo nome. Na lista do Luverdense, a posição dos laterais Cadu e João Marcos fica só como defesa, porque o lado não é dito.
- **Nascimento:** da Wikidata, pelo artigo que o elenco aponta para o atleta, ou da página do atleta nos sites do Floresta, do Figueirense, do Londrina, do Ferroviário e do Marcílio Dias. Em quatro casos (`byName`) a ligação com a Wikidata é pelo nome: completo, ou o do elenco igual ao de alguém que ela põe no clube. Dois atletas receberam a data que o site de outro clube dá a alguém de mesmo nome. **Só o ano:** do título do artigo ou da idade que o clube informa (Ypiranga, Guarani e os clubes com elenco de 2027), com erro possível de um ano.
- **Joinville:** saiu em 30/12/2026. A página da Wikipédia foi editada em 2026, mas a lista de atletas dela era a mesma de dezembro de 2019. Um teste agora recusa elenco com média de idade acima de 35 anos. Data de edição recente não prova elenco recente: comparar com uma versão antiga da página.
- **Mínimo por clube:** cinco atletas reais; com menos, o elenco todo fica inventado. Os sites do Nacional e da Ponte Preta recusam leitura automática e não foram usados; os termos do ABC só permitem cópia pessoal, e o site dele também ficou de fora.
- **A mesma pessoa em dois elencos** fica num só: vale o das Séries A e B e, entre C e D, o mais novo. Com nome igual e sem data que os separe, o segundo também ficou de fora, mesmo podendo ser homônimo.
- Não há destaque (`star`): força, salário, contrato, pé e posição exata são estimativas do jogo.

## Limites conhecidos

- Nas Séries A e B, oito clubes estão sem ídolos, porque nenhum nome se confirmou; na Série C, outros oito; na Série D, nenhum clube tem ídolos ainda. Os da A e da B: Mirassol, Novorizontino, Athletic, CRB, Cuiabá, Maringá, Operário Ferroviário e São Bernardo.
- Ídolos são pessoas reais, muitas vivas. O jogo guarda só fatos de carreira. Qualquer cargo que tenham no jogo é ficção, e nenhuma autorizou o uso do nome.
- Os países sem liga no jogo existem apenas como nacionalidade.
- Atleta que aparecia em dois clubes ficou no de página mais recente. Homônimos podem ter sido confundidos.
- O equilíbrio com o motor real só foi conferido nas primeiras rodadas. Uma temporada inteira andou com o motor de mentira dos testes, o que prova que o mundo não trava, não que os resultados sejam plausíveis.

## Corrigir ou atualizar

Edite o JSON: uma linha por atleta. `pos` aceita a posição do jogo (`GK RB CB LB DM CM AM RW LW ST`), o setor (`DF MF FW`) ou `?`. Sem `country`, é brasileiro. `backend/test/real.test.ts` confere os arquivos. Mudar o arquivo só afeta universos novos.
