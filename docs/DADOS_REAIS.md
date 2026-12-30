# Clubes e atletas reais

O universo padrão tem 1.174 clubes reais em 2027: 235 do Brasil, os 158 da primeira divisão dos outros nove países da Conmebol, 559 da Europa, 90 da Ásia (Coreia do Sul, Japão, Arábia Saudita, Catar, Emirados e Austrália), 84 da África (Egito, Marrocos, África do Sul, Tunísia e Argélia) e 48 da América do Norte (18 do México e os 30 da MLS). Da Europa: as duas primeiras divisões de Inglaterra, Espanha, Itália, Alemanha, França, Portugal e Holanda, a primeira de Bélgica, Turquia, Escócia, Áustria, Suíça, Grécia, Dinamarca, Tchéquia, Polônia, Croácia, Noruega, Suécia, Hungria, Ucrânia, Sérvia e Romênia, 26 clubes de divisões mais baixas que ainda estavam numa copa e os de outros países que estão num torneio da Uefa ([abaixo](#europa)). No Brasil, são as Séries A, B, C e D (20, 20, 24 e 96) e 75 sem divisão nacional, que disputam a Copa do Brasil ou um dos dezessete estaduais. Os 40 das Séries A e B têm elenco real; 23 da C e 38 da D, elenco em parte real, completado até 24 com inventados. São **1.995 profissionais reais**. Nos outros 1.073, o clube é real ([catálogo](CLUBES_REAIS.md)) e os 24 profissionais são inventados. A renda dos clubes dos vizinhos, de 35% a 60% da de um brasileiro de mesma reputação, é estimativa nossa, sem fonte. Clube de nome repetido leva a sigla do país: "Nacional (URU)". Abaixo da Série B e fora do Brasil não há equipes de base; quando a fonte não traz fundação, capacidade ou cores, o jogo usa uma estimativa na conta e deixa o dado em branco na tela, com cinza e branco no lugar das cores.

Os elencos das Séries A e B, de fim de 2026, têm 1.199 atletas e estão em `backend/src/app/universe/real-2027.json`; os das Séries C e D, em `real-lower-2027.json`, ao lado, descritos [abaixo](#séries-c-e-d). Quem monta o mundo é `real.ts`. `create.ts --fictional` ainda cria o mundo inventado, que os testes usam.

Escudos: só os que o Wikimedia Commons lista em domínio público, por escolha da pessoa em 29/12/2026. São 12 dos 40 até agora, em `web/public/crests/`, com a página de origem em `web/src/app/crests.json`; os outros clubes usam o desenho genérico. Domínio público é a avaliação de quem publicou no Commons e só trata de direito autoral: **todos continuam sendo marca registrada**. Não há foto de divulgação nem uniforme oficial, e nenhum clube, atleta ou liga autorizou ou patrocina o projeto. Nomes de pessoas e de clubes têm direitos próprios. **Antes de publicar ou vender o jogo, isto precisa de licença ou de parecer jurídico.**

Fotos: 418 atletas têm foto de licença livre no Wikimedia Commons, listada em `web/src/app/photos.json` com autor, licença e página de origem. As imagens não estão no repositório: `cd web && npm run photos` as baixa, e a página do atleta mostra a foto com o crédito. Ficaram de fora fotos em que o atleta podia ser menor de 18 anos, com pedido de exclusão ou revisão pendente, sem autor quando a licença pede crédito, ou em que o nome do atleta não aparece no arquivo. A ligação com o atleta foi conferida pelos dados do arquivo. Em 29 e 30/12/2026 as imagens foram vistas em miniatura, e saíram aquelas em que o atleta estava de costas, longe demais ou borrado; algumas ainda mostram o lance inteiro ou mais de uma pessoa. A licença trata do direito do fotógrafo: **o direito de imagem do atleta é outro, e nenhum autorizou o uso.**

## Europa

A temporada europeia já está no meio quando o mundo começa, em 10 de janeiro de 2027. Por isso cada liga nasce com os **placares reais já disputados** em 2026/27, em `backend/src/app/universe/clubs/results/`, lidos em 30/12/2026, e o jogo sorteia as rodadas que faltam. As punições em pontos de Southampton (4), Juve Stabia (4) e Marselha (1) contam. Limites:

- **Segunda divisão de Portugal:** as fontes de placares não concordam entre si. A tabela começa do zero e o jogo disputa só um turno.
- **As rodadas que faltam** não têm a ordem oficial: respeitam os confrontos e mandos que faltam, entre 10 de janeiro e a última rodada anunciada por cada liga, parando nas datas FIFA. As rodadas reais de 31 de dezembro a 9 de janeiro também são sorteadas pelo jogo.
- Os placares lidos diferem em um gol da tabela publicada em alguns clubes (Braga, Ajax, Go Ahead Eagles, Telstar e Willem II).
- **Todos os atletas dos clubes europeus são inventados**, e a renda dos clubes de cada país é estimativa nossa, sem fonte.
- A edição leva o ano em que termina: a temporada 2026/27 é a de 2027.
- As vagas europeias aparecem na tabela, e a Liga dos Campeões, a Liga Europa e a Liga Conferência são disputadas ([abaixo](#europa)). A terceira divisão não existe no mundo: ninguém cai da segunda nem sobe para ela.

**Mais dez primeiras divisões.** Bélgica, Turquia, Escócia, Áustria, Suíça, Grécia, Dinamarca, Tchéquia, Polônia e Croácia também entram na tabela real de 30/12/2026, com as punições de Anderlecht (1) e Volos (3), e cada uma segue o próprio formato: três turnos e divisão em dois grupos na Escócia e na Suíça, quatro turnos na Croácia, grupos por colocação na Áustria, Grécia, Dinamarca e Tchéquia. Limites:

- **Ninguém cai:** a segunda divisão desses países ainda não é jogada, e na temporada seguinte voltam os mesmos clubes.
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

## De onde vem cada coisa

| Dado | Fonte | Confiança |
|---|---|---|
| Clubes de cada divisão, cidade, capacidade | Wikipédia em inglês: [Série A](https://en.wikipedia.org/wiki/2027_Campeonato_Brasileiro_S%C3%A9rie_A) e [Série B](https://en.wikipedia.org/wiki/2027_Campeonato_Brasileiro_S%C3%A9rie_B) de 2027, lidas em 29/12/2026 | alta |
| Elenco, setor (defesa, meio, ataque) e nacionalidade | página de cada clube na Wikipédia em inglês (texto CC BY-SA 4.0; daqui saem só os fatos). `squadAsOf` diz a data do elenco na página | boa; alguns têm meses e não trazem as últimas contratações |
| Elenco do São Bernardo | página do clube na [CBF](https://www.cbf.com.br/futebol-brasileiro/times/campeonato-brasileiro/serie-b/2026/31790), mais uma contratação noticiada | nomes sim; posição de quase todos é desconhecida (`?`) |
| Altura de 482 atletas (outros 203 na linha de baixo) | [Wikidata](https://www.wikidata.org) (CC0), propriedade P2048, lida em 29/12/2026 | boa; é a altura declarada, que às vezes varia um ou dois centímetros entre fontes |
| Nascimento (213 atletas) e altura | [openfootball/players](https://github.com/openfootball/players), domínio público (CC0), e a lista da Copa de 2026 na Wikipédia | boa; ligação feita pelo nome, com os ambíguos descartados |
| Nascimento da maioria dos demais; 1.105 atletas com data ao todo | [Wikidata](https://www.wikidata.org), domínio público (CC0), e, em cerca de 20 casos, a página do atleta ou da temporada na Wikipédia. Lidas em 29/12/2026. `wikidata` guarda o item de cada um | ver abaixo |
| Nascimento de 77 atletas | página do elenco ou do atleta no site oficial do próprio clube, lida em 29/12/2026: Atlético Goianiense, Atlético Mineiro, Botafogo-SP, CRB, Criciúma, Cuiabá, Goiás, Internacional, Juventude, Maringá, Náutico, Novorizontino, Red Bull Bragantino e Vitória. Daqui sai só a data; textos e fotos dos sites não foram copiados | boa; clube e nome conferem. A página do Botafogo-SP é de um elenco de temporada anterior, mas a data de nascimento não muda |
| Nascimento de 111 atletas | pesquisa na internet, atleta por atleta, em 29 e 30/12/2026: nome, clube e posição contra imprensa, ESPN e sites de clubes, às vezes repetidos em bases esportivas. Daqui sai só a data. Transfermarkt, Sofascore e CBF ficaram fora da pesquisa | média: a data foi lida no resumo da busca, sem abrir cada ficha. Em 18 só uma fonte apareceu, e apelido comum pode ser homônimo |
| Sub-20 de Palmeiras (41), Grêmio (26), Internacional (13), Cuiabá (10) e Goiás (13) | página do sub-20 no site oficial de cada clube, lida em 29/12/2026, em `real-u20-2027.json`: nome, posição e nascimento. Só entram atletas nascidos de 1º/01/2007 a 29/12/2008, que já tinham 18 anos na coleta e cabem na categoria em 2027 | boa; a página pode estar desatualizada |
| Posição exata, destaque (`star`), cores, fundação e nome tradicional de alguns estádios | conhecimento do assistente que montou o arquivo | **sem fonte conferida** |
| Estado (UF), fundação e história curta | texto próprio, escrito a partir da página de cada clube na Wikipédia (o endereço vai em `source`), em `real-history.json`, para os 160 clubes das quatro séries. O Agro usa uma notícia de jornal | boa; as cópias lidas são de 2025 e 2026, e o texto evita números que mudam, como total de títulos |
| Ídolos (266, sendo 68 falecidos) | escolha do assistente; ligação com o clube, anos e morte conferidos na [Wikidata](https://www.wikidata.org) (CC0) em 29/12/2026, com o item em `wikidata`. Jaconi, Gildo, Dimas Filgueiras e Léo Briglia estão ligados ao clube só pela Wikipédia | boa; homônimos foram separados pelo ano de nascimento. Falta de data de morte **não prova** que a pessoa esteja viva. Quem não se confirmou ficou de fora |
| Treinadores das Séries A e B (39 dos 40 clubes) | [Lance, 20/12/2026](https://www.lance.com.br/futebol-nacional/clubes-da-serie-a-definem-todos-os-treinadores-para-2027-veja-lista.html) para a Série A e [FogãoNET, 18/12/2026](https://www.fogaonet.com/noticias-do-botafogo/alem-botafogo-apenas-mais-dois-clubes-serie-b-nao-tem-tecnico-2027/) para a Série B, conferidos com as páginas das duas divisões na Wikipédia em inglês; Botafogo, CRB e Sport, contratados depois, têm fonte própria em `real-coaches.json` | nomes sim; estilo e reputação são sorteados pelo jogo e não são opinião sobre a pessoa |
| Treinadores da Série C (os 24 clubes) | [página da competição na Wikipédia em inglês](https://en.wikipedia.org/wiki/2027_Campeonato_Brasileiro_S%C3%A9rie_C), conferida clube a clube com uma segunda fonte, a que está em `real-coaches.json` | nomes sim; estilo e reputação são sorteados pelo jogo |
| Treinadores da Série D (72 dos 96 clubes) | imprensa local, federações e clubes, uma fonte por clube em `real-coaches.json`, lidas em 29/12/2026 | nomes sim, com uma fonte só; estilo e reputação são sorteados pelo jogo |
| Reputação e perfil do clube (endividado, comprador...) | decisão de equilíbrio do jogo | não é afirmação sobre o clube |

**Quanto confiar no nascimento.** Quase todos foram ligados à Wikidata pelo artigo que a página do clube ou da temporada na Wikipédia aponta para aquele atleta, ou por um atleta com o mesmo nome entre os citados nessas páginas. Os 22 com `byName` só têm o nome como prova forte: podem ser homônimos. Para medir, comparamos a ligação pelo artigo com datas que já vinham do openfootball: 190 de 196 iguais. Das seis diferentes, uma era de outro ano e cinco divergiam em dias ou meses. Quando a Wikidata traz duas datas, vale a que a Wikipédia confirma; sem confirmação, a idade não muda.

**Por que não são todos.** Faltam 94 datas. Em 61, a data só apareceu em bases esportivas (ogol, zerozero e semelhantes), cujas regras de uso não foram lidas; por escolha da pessoa, em 30/12/2026, elas ficam de fora até isso se resolver. As outras 33 são de 25 atletas do Maringá, cujo elenco neste arquivo é antigo e vai ser trocado, e de 8 de outros quatro clubes, de quem só há um primeiro nome comum, uma idade sem o dia ou fichas que não se ligam ao clube com segurança. O site da CBF proíbe nos termos de uso copiar seus dados, e por isso não foi usado para as datas.

**Menores.** Nenhum atleta com nascimento conhecido tinha menos de 18 anos em 29/12/2026, e um teste confere isso. Onze atletas dos elencos profissionais saíram do arquivo porque são ou podem ser menores. Entre os 94 sem data no arquivo ainda pode haver algum. Outros quatro saíram porque eram a mesma pessoa em dois elencos: ficou o da página mais recente.

O resto é sorteado pela semente e **não é informação sobre a pessoa**: atributos, salário, contrato, pé, e a idade e a altura de quem não as tem no arquivo. São 94 atletas com idade inteiramente sorteada. O caixa e as dívidas dos clubes também são do jogo.

Continuam inventados: o treinador do Athletic, que estava sem um em 29/12/2026, os de 24 clubes da Série D (sem nome confirmado nas fontes; os de Operário-MS e Piauí ficaram de fora de propósito, por terem o mesmo nome de ídolos de outros clubes, e o do Sampaio Corrêa porque as fontes se contradizem), os atletas das bases, menos os 103 do sub-20 citados acima (de propósito, para não usar nomes de menores) e dois atletas que completam o elenco do Ceará, cuja página lista só 18 aproveitáveis. O banco distingue: `content_origin` é `public` para quem é real e `procedural` para quem é inventado.

## Séries C e D

São 796 atletas de 61 clubes, com o `id` do [catálogo](CLUBES_REAIS.md), lidos em 29 e 30/12/2026. `source` traz a página do elenco, ou o site principal onde os anúncios foram lidos, e `squadAsOf`, a data que ela dá.

| | Clubes com atletas reais | Atletas reais | Nascimento | Só o ano | Só prova de maioridade |
|---|---|---|---|---|---|
| Série C | 23 de 24 | 337 | 226 | 107 | 4 |
| Série D | 38 de 96 | 459 | 176 | 272 | 11 |

- **Nome real só com prova de que a pessoa é maior de 18 anos**, e um teste confere uma a uma: nascimento, ano ou presença num elenco profissional de 2024 (`seenPro`; o contrato profissional só é permitido a partir dos 16). Quase 500 atletas dos elencos lidos ficaram de fora por falta dessa prova, não por serem menores. O lugar deles é de atletas inventados.
- **Elencos:** da Wikipédia em português ou inglês, só com data de 2026, e dos sites oficiais. Caxias, Floresta, Maranhão, Altos, América de Natal, Manaus e Ferroviário já têm atletas que os próprios clubes anunciaram para 2027, só renovações e contratações com idade informada; quem não foi anunciado ficou de fora, mesmo podendo ter contrato. No Guarani, três reforços vêm das notícias do clube. O do Marcílio Dias é o da Copa Santa Catarina de 2026. O Figueirense é de 16/1/2026, já bem desatualizado. O do Velo Clube é de fevereiro. Nesses dois, parte dos atletas já deve ter saído.
- **Imprensa regional:** Uberlândia, Anápolis, Nacional, Gama, Botafogo-PB, Itabaiana, Treze, Sousa, Jataiense, Anapolina, Mixto, Luverdense, Sampaio Corrêa, CSA, XV de Piracicaba, Sergipe, FC Cascavel, Novo Hamburgo, Porto Vitória, Atlético-PI, Piauí, North, Campinense, Serra Branca, Manauara, Guarany de Bagé, São Luiz, Imperatriz, Brasil de Pelotas, Ceilândia e reforços avulsos de outros 24 clubes vêm de notícias de contratação e de listas de elenco para 2027. Daqui saem só nome, posição e idade; textos e fotos não foram copiados. Só foram usados sites cujo `robots.txt` aceita a leitura. É parte de cada elenco: quem não teve a idade publicada ficou de fora. Na lista do Luverdense, a posição dos laterais Cadu e João Marcos fica só como defesa, porque o lado não é dito.
- **Nascimento:** da Wikidata, pelo artigo que o elenco aponta para o atleta, ou da página do atleta nos sites do Floresta, do Figueirense, do Londrina, do Ferroviário e do Marcílio Dias. Em quatro casos (`byName`) a ligação com a Wikidata é pelo nome: completo, ou o do elenco igual ao de alguém que ela põe no clube. Dois atletas receberam a data que o site de outro clube dá a alguém de mesmo nome. **Só o ano:** do título do artigo ou da idade que o clube informa (Ypiranga, Guarani e os clubes com elenco de 2027), com erro possível de um ano.
- **Sem nenhum atleta real na Série C:** Goiatuba, com só três idades publicadas; o mínimo por clube é cinco. Os sites do Nacional e da Ponte Preta recusam leitura automática e não foram usados; os termos do ABC só permitem cópia pessoal, e o site dele também ficou de fora.
- **A mesma pessoa em dois elencos** fica num só: vale o das Séries A e B e, entre C e D, o mais novo. Com nome igual e sem data que os separe, o segundo também ficou de fora, mesmo podendo ser homônimo.
- Não há destaque (`star`): força, salário, contrato, pé e posição exata são estimativas do jogo.

## Limites conhecidos

- Nas Séries A e B, oito clubes estão sem ídolos, porque nenhum nome se confirmou; na Série C, outros oito; na Série D, nenhum clube tem ídolos ainda. Os da A e da B: Mirassol, Novorizontino, Athletic, CRB, Cuiabá, Maringá, Operário Ferroviário e São Bernardo.
- Ídolos são pessoas reais, muitas vivas. O jogo guarda só fatos de carreira. Qualquer cargo que tenham no jogo é ficção, e nenhuma autorizou o uso do nome.
- Só o Brasil tem clubes. Os outros 30 países existem apenas como nacionalidade.
- Atleta que aparecia em dois clubes ficou no de página mais recente. Homônimos podem ter sido confundidos.
- O equilíbrio com o motor real só foi conferido nas primeiras rodadas. Uma temporada inteira andou com o motor de mentira dos testes, o que prova que o mundo não trava, não que os resultados sejam plausíveis.

## Corrigir ou atualizar

Edite o JSON: uma linha por atleta. `pos` aceita a posição do jogo (`GK RB CB LB DM CM AM RW LW ST`), o setor (`DF MF FW`) ou `?`. Sem `country`, é brasileiro. `backend/test/real.test.ts` confere os dois arquivos. Mudar o arquivo só afeta universos novos.
