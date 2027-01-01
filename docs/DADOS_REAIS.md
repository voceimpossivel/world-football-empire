# Clubes e atletas reais

O universo padrão tem 1.367 clubes reais em 2027: 253 do Brasil, 286 dos outros nove países da Conmebol (a primeira divisão de todos e a segunda de sete), 105 da Ásia e da Austrália (Coreia do Sul, com duas divisões, Japão, Arábia Saudita, Catar, Emirados e Austrália), 84 da África (Egito, Marrocos, África do Sul, Tunísia e Argélia), 48 da América do Norte (18 do México e os 30 da MLS) e 591 da Europa. Da Europa: as duas primeiras divisões de Inglaterra, Espanha, Itália, Alemanha, França, Portugal e Holanda, Noruega e Suécia, a primeira de Bélgica, Turquia, Escócia, Áustria, Suíça, Grécia, Dinamarca, Tchéquia, Polônia, Croácia, Hungria, Ucrânia, Sérvia e Romênia, 37 clubes de divisões mais baixas que ainda estavam numa copa e os de outros países que estão num torneio da Uefa ([abaixo](#europa)). No Brasil, são as Séries A, B, C e D (20, 20, 24 e 96) e 75 sem divisão nacional, que disputam a Copa do Brasil ou um dos vinte e um estaduais. Os 40 das Séries A e B têm elenco real; 24 da C e 42 da D, elenco em parte real, completado até 24 com inventados. Os 132 da primeira divisão de Inglaterra, Espanha, Itália, Alemanha, França, Holanda e Portugal têm elenco real, completado do mesmo jeito onde falta. São **mais de 4.700 profissionais reais**. Nos outros, o clube é real ([catálogo](CLUBES_REAIS.md)) e os 24 profissionais são inventados. A renda dos clubes dos vizinhos, de 35% a 60% da de um brasileiro de mesma reputação, é estimativa nossa, sem fonte. Clube de nome repetido leva a sigla do país: "Nacional (URU)". Abaixo da Série B e fora do Brasil não há equipes de base; quando a fonte não traz fundação, capacidade ou cores, o jogo usa uma estimativa na conta e deixa o dado em branco na tela, com cinza e branco no lugar das cores.

O mundo padrão continua com esses clubes. Quem cria o mundo pode pedir mais, na tela de operação (aba Criar mundo) ou com `create.ts --ligas todas` ou por país (`--ligas JPN,BEL`), e em `scripts/play.sh` com `WFE_PLAY_LIGAS`. Com todas são 2.238 clubes e 120 ligas: a segunda divisão de vinte países ([catorze](dados-reais/segundas-divisoes.md) e [mais seis de ano civil](dados-reais/primeiras-divisoes-ano-civil.md)), [a primeira de mais 21](dados-reais/primeiras-divisoes.md), copas nacionais, a [Copa dos Campeões da Concacaf](dados-reais/concacaf.md), as [duas Ligas dos Campeões da AFC](dados-reais/afc.md) e a [Liga dos Campeões e a Copa da Confederação da CAF](dados-reais/caf.md). A lista está em `backend/src/app/universe/leagues.ts`.

Atletas (elencos, fotos, notas, carreira e a fonte de cada dado): [dados-reais/atletas.md](dados-reais/atletas.md). Quem monta o mundo é `real.ts`. `create.ts --fictional` ainda cria o mundo inventado, que os testes usam.

Escudos: só os que o Wikimedia Commons lista em domínio público, por escolha da pessoa em 29/12/2026. São 34 dos 40 (faltam Flamengo, Corinthians, Vasco, Sport, Náutico e Red Bull Bragantino, sem versão livre), em `web/public/crests/`, com a página de origem em `web/src/app/crests.json`; os outros clubes usam o desenho genérico. Domínio público é a avaliação de quem publicou no Commons e só trata de direito autoral: **todos continuam sendo marca registrada**. Não há foto de divulgação nem uniforme oficial, e nenhum clube, atleta ou liga autorizou ou patrocina o projeto. Nomes de pessoas e de clubes têm direitos próprios. **Antes de publicar ou vender o jogo, isto precisa de licença ou de parecer jurídico.**

## Europa

A temporada europeia já está no meio quando o mundo começa, em 10 de janeiro de 2027. Por isso cada liga nasce com os **placares reais já disputados** em 2026/27, em `backend/src/app/universe/clubs/results/`, lidos em 30/12/2026, e o jogo sorteia as rodadas que faltam. As punições em pontos de Southampton (4), Juve Stabia (4) e Marselha (1) contam. Limites:

- **Segunda divisão de Portugal:** as fontes de placares não concordam entre si. A tabela começa do zero e o jogo disputa só um turno.
- **As rodadas que faltam** não têm a ordem oficial: respeitam os confrontos e mandos que faltam, entre 10 de janeiro e a última rodada anunciada por cada liga, parando nas datas FIFA. As rodadas reais de 31 de dezembro a 9 de janeiro também são sorteadas pelo jogo.
- Os placares lidos diferem em um gol da tabela publicada em alguns clubes (Braga, Ajax, Go Ahead Eagles, Telstar e Willem II).
- **Elencos reais só na primeira divisão de sete países** ([abaixo](dados-reais/atletas.md#elencos-da-europa)). Nas segundas divisões e nas copas, os atletas são inventados. A renda dos clubes de cada país é estimativa nossa, sem fonte.
- A edição leva o ano em que termina: a temporada 2026/27 é a de 2027.
- As vagas europeias aparecem na tabela, e a Liga dos Campeões, a Liga Europa e a Liga Conferência são disputadas ([abaixo](#europa)). No mundo padrão a terceira divisão não existe: ninguém cai da segunda nem sobe para ela. Seis países têm as divisões de baixo [como opção](dados-reais/terceiras-divisoes.md).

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

Contagens, fontes, regras e limites destes elencos ficam em [Elencos reais das Séries C e D](dados-reais/series-c-d.md).

## Limites conhecidos

- Nas Séries A e B, oito clubes estão sem ídolos, porque nenhum nome se confirmou; na Série C, outros oito; na Série D, nenhum clube tem ídolos ainda. Os da A e da B: Mirassol, Novorizontino, Athletic, CRB, Cuiabá, Maringá, Operário Ferroviário e São Bernardo.
- Ídolos são pessoas reais, muitas vivas. O jogo guarda só fatos de carreira. Qualquer cargo que tenham no jogo é ficção, e nenhuma autorizou o uso do nome.
- Os países sem liga no jogo existem apenas como nacionalidade.
- Atleta que aparecia em dois clubes ficou no de página mais recente. Homônimos podem ter sido confundidos.
- O equilíbrio com o motor real só foi conferido nas primeiras rodadas. Uma temporada inteira andou com o motor de mentira dos testes, o que prova que o mundo não trava, não que os resultados sejam plausíveis.

## Corrigir ou atualizar

Edite o JSON: uma linha por atleta. `pos` aceita a posição do jogo (`GK RB CB LB DM CM AM RW LW ST`), o setor (`DF MF FW`) ou `?`. Sem `country`, é brasileiro. `backend/test/real.test.ts` confere os arquivos. Mudar o arquivo só afeta universos novos.

## História dos clubes dos estaduais

`backend/src/app/universe/real-history-regional.json` traz texto curto e data de fundação de 89 clubes brasileiros do mundo padrão que ficam fora das Séries A a D. Os textos são nossos, escritos a partir dos fatos do artigo da Wikipédia em português citado em cada um (CC BY-SA 4.0), sem cópia de trechos e sem ídolos. A data só entra quando o artigo a traz por inteiro e o ano bate com o catálogo. Alguns ficam sem história por falta de artigo ou de ano de fundação, como o QFC e o Olímpia-MA.

`backend/src/app/universe/real-history-world.json` faz o mesmo, pelo id do catálogo, para 1075 clubes de fora: os da primeira divisão da Inglaterra, Espanha, Itália, Alemanha, França, Argentina, Portugal, Países Baixos, Uruguai, México, Colômbia, Chile, Paraguai, Equador, Peru, Bolívia e Venezuela; a da Escócia, Bélgica, Turquia, Grécia, Áustria, Suíça e Dinamarca; e parte das divisões de baixo da Argentina, Uruguai, Paraguai, Equador e Peru; as segundas divisões de Portugal e dos Países Baixos; e a primeira da Tchéquia, Polônia, Croácia, Hungria, Ucrânia, Sérvia e Romênia, além de clubes da Noruega, da Suécia e das divisões de baixo da Inglaterra, Espanha, Itália e Alemanha, e clubes da Coreia do Sul, dos Estados Unidos, do Canadá e do Japão, da França, da Bélgica, do mundo árabe, da África do Sul, da Austrália e da Nova Zelândia, além de clubes do Chile, da Colômbia e de ligas menores da Europa. Os demais clubes de fora ainda estão sem história. O texto fica só no que não envelhece (fundação, cidade, cores, estádio e feitos), em português do Brasil e sem frase de encher, por isso alguns são curtos; o do Dinamo Zagreb usa a Wikipédia em inglês. `ano.py` e `pente.py`, na pasta do projeto, conferem anos e termos. Os últimos 148 vêm das Wikipédias em inglês, espanhol e francês, quando não há artigo em português; o link da revisão lida fica no campo `source`.
