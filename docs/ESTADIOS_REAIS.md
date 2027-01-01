# Estádios reais

Cadastro em `backend/src/app/universe/stadiums.json`, lido por `stadiums.ts`. Vale só para universos com clubes reais. No universo fictício cada clube tem um estádio próprio e não há shows, porque as cidades inventadas não têm população.

## O que há

| Dado | Quantos | Fonte |
|---|---|---|
| Estádios | 934, 462 deles na Europa: as duas primeiras divisões de sete países, a primeira de outros dez, a Copa da França e os clubes das copas da Uefa | Wikidata e Wikipédia; `source` guarda o endereço. 83 estão sem fonte própria: valem os dados do catálogo de clubes |
| Clubes com casa | 966 | 272 donos, o resto administra estádio de outro dono ou joga de aluguel. Em 01/01/2027 entraram 104 clubes da League One, League Two, Serie C e 3. Liga, com nome e lotação do catálogo e dono pelo artigo da Wikipédia quando ele diz |
| Dono conhecido | 665 | 355 públicos, 257 de clube, 53 particulares. Os outros 165 aparecem como "não confirmado" |
| Formato (`plan`) | 169 | texto da Wikipédia e fotos livres do Commons, só consultadas: contorno, pista, anéis, cobertura e cantos. Campo que a fonte não diz fica nulo |
| População da cidade | 791 | Wikidata; serve para estimar quantos shows a cidade recebe |

Na Europa o contorno sai do texto, por três regras: arquibancada contínua ("bowl") ou cantos fechados viram retângulo de cantos arredondados; quatro arquibancadas separadas ou planta retangular viram retângulo reto; quem tem pista de atletismo, ou cujo texto diz oval, vira oval. É uma simplificação: o Emirates, por exemplo, é mais curvo do que o desenho.

Não há foto, escudo nem marca de patrocinador. Quando o texto e a foto divergem, vale o texto, menos na ponta aberta da Fonte Nova, que a foto mostra. Foto de baixa certeza não entrou.

## Regras do jogo

- **Casa.** `owner`: o clube é dono. `concession`: outro é dono, o clube administra. Os dois ficam com a renda, pagam a manutenção e recebem propostas de show; quando dois clubes administram o mesmo estádio, dividem. `tenant`: paga 35% da bilheteria de cada jogo e não paga manutenção.
- **Shows.** As propostas saem no fim de cada mês, conforme a população da cidade e a lotação. Show internacional pede 25 mil lugares e festival, 15 mil. O show fecha o estádio dois dias antes e um dia depois. Clube de pessoa tem 14 dias para responder; a IA responde na hora. A resposta não se desfaz. Depois de um show, o gramado natural fica gasto por 10 dias e os jogos disputados ali têm o mesmo risco a mais de lesão do sintético (10%, estimativa sem fonte). A tela mostra em cada proposta quanto ela rende em jogos de bilheteria, quanto custa levar os jogos para outro lugar e o efeito no gramado, e lista os jogos de quem joga ali de aluguel.
- **Fim de contrato** (migração 0086). Quem administra o estádio sozinho pode encerrar o contrato de um inquilino do computador, com 30 dias de aviso. No dia, o clube passa a jogar no melhor substituto do país, que a tela mostra antes, com o aluguel por temporada que se deixa de receber. Contrato de clube de pessoa não pode ser encerrado.
- **Onde se joga.** Decidido na abertura do dia, nesta ordem: campo neutro do regulamento, escolha do mandante, casa. Show ou outro mandante no mesmo dia leva o jogo a um substituto. Clube da IA cuja casa cabe menos de 30% da torcida estimada leva alguns jogos grandes a um estádio maior.
- **Torcida fora de casa.** Vão 95% na mesma cidade, 80% na mesma região e 60% mais longe.

Todos os números ficam em `STADIUM`, em `backend/src/app/world/stadium-rules.ts`. São **estimativas do jogo**. Os 35% de aluguel entre clubes e o número de noites não têm fonte.

O valor do show foi conferido com notícias lidas em 30/12/2026, não com balanços:

| Estádio | Na imprensa | No jogo |
|---|---|---|
| Morumbi | R$ 2,15 milhões por dia de locação ([BNews](https://www.bnews.com.br/noticias/esporte/gigante-da-serie-a-deve-faturar-cerca-de-r16-milhoes-com-os-shows-do-bts-no-brasil.html)); cerca de R$ 20 milhões em seis eventos de 2025, com bebida e produtos ([Lance!](https://www.lance.com.br/sao-paulo/sao-paulo-projeta-quase-um-terco-da-bilheteria-de-2025-com-shows-saiba-quanto.html)) | show internacional em torno de 2,5 milhões por noite, nacional 1,5 milhão, antes do tamanho do mercado |
| Monumental de Núñez | US$ 650 mil a 750 mil por noite internacional, carta de intenção de 2023 ([La Página Millonaria](https://lapaginamillonaria.com/riverplate/Mas-de-15-millones-de-dolares-la-fortuna-que-cobrara-River-por-20-recitales-en-el-Monumental-20230302-0010.html)) | menor, porque o jogo reduz pelo mercado do país |

## Obras

Só o clube dono da casa amplia o estádio, uma obra por vez, paga à vista. O gasto vira patrimônio (conta `stadium`), e não despesa. Regras em `stadium-rules.ts`, todas estimativas do jogo:

- **Custo.** 6 mil por lugar novo (casa grande; 1,2 mil em casa pequena) vezes o tamanho do mercado do país. É bem menos que o real: o Anfield Road End custou cerca de £80 milhões por 7 mil lugares. Meta: onde a torcida é pelo menos 1,5 vez a casa, a mediana para se pagar é de cerca de 5 anos em ampliação e camarotes e 3 em bares (antes 10, 14 e 4). Onde a torcida não passa muito da casa, ampliar continua sem valer.
- **Prazo.** 150 dias e mais um a cada 50 lugares. Até a entrega ficam fechados lugares em número igual à metade dos novos, no máximo 15% da casa.
- **Tamanho.** Nenhuma obra leva a casa além de 1,3 vez o que o tamanho do clube pede. A bilheteria de quem já joga num estádio grande não muda: limitar o público tirava até 31% da receita de clubes como Santa Cruz e Kaizer Chiefs.
- **Clube da IA.** Amplia um quarto da casa por vez, só se a torcida enche e se o gasto volta em 11 anos. Faz a parte que o dinheiro livre paga: guarda em caixa 20% da receita de um ano. Quem tem conta em atraso, acordo de dívida ou empréstimo acima de metade da receita não constrói.

O desenho do estádio não muda com a obra. Obra não atrapalha show nem fecha a casa inteira.

## Limites conhecidos

- 669 estádios sem formato, a maior parte na Europa. Dos 161 com formato, 41 estão sem contorno confirmado, e a tela não desenha. Lado que as fontes não mostram é desenhado como os outros; a contagem de anéis vista em foto pode ter erro.
- Os contratos entre clubes e donos mudam; os daqui são os da data em `readOn`.
- Capacidade: vale a do catálogo de clubes; quando ela e o artigo do estádio divergem, vale o artigo. Pode diferir do laudo do ano.
- Sem casa, porque nenhuma fonte lida diz o estádio ou a capacidade: Atlético Santa Rita, Olímpia-MA, Porto-BA, QFC, Urumajó, Purmersteijn, US Endoume, CO Les Ulis e Inter Club d'Escaldes.
- Nos estádios sem dono confirmado, a relação do clube com a casa é suposição.
- Europa: nome e capacidade do catálogo de 30/12/2026, inclusive casas provisórias (Betis em La Cartuja, Rayo Vallecano em Butarque). Dono e administrador vêm da Wikipédia em inglês. Quando a página não cita o clube como administrador, ele entra como inquilino, o que pode subestimar concessões. Quatro estádios em cidades vizinhas usam a população da cidade principal (Lyon, Lille, Nancy, Brighton).
- Ainda não há desgaste do gramado.
- Piso sintético em 30 estádios: 17 da América do Sul e 12 da Europa pelo quadro do artigo da Wikipédia, e o Pacaembu pela imprensa, porque o artigo ainda diz grama natural. Gramado híbrido conta como grama. Ficaram de grama o Excelsior e o Jean-Bouin, que o artigo diz sintéticos mas a imprensa conta que trocaram por híbrido, e o do ADO Den Haag, sem confirmação. Dos artigos em inglês, 350 foram lidos; os outros ficam de grama até serem lidos.
- Universo já criado fica com todos os campos de grama.

## Centros de treinamento

`backend/src/app/universe/training-centres.json`, lido por `training-centres.ts`: 105 centros de 96 clubes do Brasil e da Europa, lidos na Wikipédia em 30/12/2026. Cidade em 94, uso (profissional, base ou os dois) em 63, número de campos em 48 e ano de abertura em 55; o que a página não diz fica nulo. Entraram só centros em uso com nome conhecido: o do Botafogo (abandonado, segundo a página) e o do Paysandu (em obras) ficaram de fora, e também o Florya, do Galatasaray, que a página dá como fechando em 2025.

É só cadastro: o jogo ainda não usa estes dados. O efeito na formação e no treino é da gestão da base.

## Evoluções, público e preço do ingresso (migração 0084)

Pedido da pessoa (30/12/2026): obras com custo e tempo parado e mais receita depois; escolher cadeiras e camarotes; grama natural ou artificial; drenagem, com casos raros de campo alagado; público conforme fase do time, clima, campeonato e fase; preço do ingresso decidido por quem administra. Números em `STADIUM` (stadium-rules.ts), `SECTORS` e `DEMAND` (economy.ts) e `WEATHER` (weather.ts). São estimativas do jogo.

- **Obras** (uma por vez, só na casa própria, pagas no dia): ampliar; nova divisão dos setores; bares, lojas e estacionamento (3 níveis, +5% de bilheteria cada); trocar o gramado; melhorar a drenagem (3 níveis). Gramado e drenagem fecham o campo: os jogos vão para outro estádio e não se marca show. Obra de campo não começa com show já assinado no período.
- **Setores**: popular ocupa 0,75 de um lugar e paga 0,6; premium ocupa 1,4 e paga 2,2; camarote ocupa 2,5 e paga 6. Premium e camarote só vendem até 12% e 3% da torcida do clube. Com a divisão de costume (20% popular, 8% premium, 2% camarotes) a bilheteria é exatamente a de antes. O popular traz mais gente, não mais dinheiro.
- **Procura e preço por setor** (migração 0088): a popular enche mais com o time em boa fase e em jogo grande; premium e camarote crescem com o campeonato, a fase e o tamanho da cidade do estádio (1 numa cidade de 1,5 milhão, entre 0,8 e 1,25). Quanto maior o preço do setor, menos gente, com peso 1,1 na popular, 0,8 na cadeira, 0,65 no premium e 0,55 no camarote. Jogo comum ao preço de costume soma, no mundo todo, 1,8% a menos que antes. Todos esses números são estimativas do jogo. A receita do jogo já não é um múltiplo inteiro do público: a média muda com a mistura de setores.
- **Borderô** (migração 0087): depois de cada jogo em casa, quem tem permissão de finanças ou de estádio vê na tela da partida os pagantes, a ocupação, o público por setor, a renda, o ingresso médio, o aluguel e o que teria vindo ao preço de costume. Jogo levado a outro estádio não tem divisão por setor. Partidas anteriores à migração não têm borderô.
- **Gramado sintético** (revisto em 31/12/2026): manutenção diária 15% menor e 10% mais noites de show (estimativa sem fonte; antes eram 25%). O tapete é trocado a cada 8 anos e a manutenção guarda um oitavo do preço por ano (o Allianz Parque trocou o seu depois de cerca de 6 anos, por uns R$ 10 a 11 milhões: [Band](https://www.band.com.br/esportes/wtorre-assina-contrato-e-inicia-troca-do-gramado-do-allianz-parque-estimada-em-r-11-milhoes-202512111827)). O risco de lesão nos jogos ali é 10% maior (estimativa: os estudos acham o total parecido com o da grama e mais lesão de tornozelo; [revisão de 2023](https://pubmed.ncbi.nlm.nih.gov/35593739/), [estudo de elite de 2006](https://pubmed.ncbi.nlm.nih.gov/16990444/)). Parte dos jogadores e clubes reais reclama do piso ([ESPN](https://www.espn.com.br/futebol/brasileirao/artigo/_/id/16088769/cbf-autoriza-gramado-sintetico-proxima-edicao-campeonato-brasileiro-apos-polemica)); o jogo só avisa na tela, ainda não muda a vontade de assinar. A reserva anual do tapete não passa de 3% da receita de referência do clube.
- **Chuva e campo alagado**: num mês médio, chance de temporal 2%, chuva forte 8% e fraca 20%. Cada país (e, no Brasil, o Nordeste e o Sul) tem meses mais chuvosos e mais secos (`CLIMATE` em `weather.ts`): estimativa pelo regime conhecido, não medição. Alaga em 80%, 35% ou 3% dos temporais conforme a drenagem, e em 10% das chuvas fortes com drenagem simples. A drenagem de abertura sai do tamanho da casa, porque nenhuma fonte a diz. Campo alagado: atraso ou parada de 15 a 60 minutos, registrados na partida, grama molhada no motor e risco de lesão 1,5 vez maior. Na partida ao vivo com pessoa no jogo, o relógio para nesse minuto por 15 segundos, com aviso na tela (`floodSeconds` em `live.ts`); o motor não muda. **Aberto:** a bola não muda além do piso molhado, e o 3D não desenha a chuva parando o jogo.
- **Público**: ocupação de antes, vezes o campeonato (estadual 0,85; copa 0,95; liga 1; continental 1,1), a fase (oitavas 1,05; quartas 1,12; semifinal 1,25; final 1,4; liga de 0,95 a 1,05 ao longo das rodadas) e a chuva (0,97; 0,88; 0,75).
- **Clubes de massa** (`MASS`): 0,8 ponto de lotação por ponto de reputação acima de 65, até 14 pontos. No Brasileirão 2025 o Corinthians e o Palmeiras ocuparam perto de 80% dos lugares e Bahia e Flamengo de 74% a 78% ([ranking](https://netvasco.com.br/n/376059/vasco-teve-a-6-maior-taxa-de-ocupacao-de-estadio-entre-os-times-da-serie-a-em-2025); as fontes divergem em alguns pontos). O número é estimativa do jogo.
- **Preço**: de 50% a 200% do de costume, por tipo de jogo (estadual, liga, copa, continental, decisivo). A procura cai menos em jogo de mais atração. O clube da IA cobra o de costume.

Retorno de trocar grama por sintético, mediana dos donos por série, em temporadas (`bench/works-return.ts`, 31/12/2026):

| Série | Antes | Depois |
|---|---|---|
| A | cerca de 1 nos clubes com muito show | 12 |
| B | não medido | 78 |
| C | 7 | não se paga |
| D | 31 | não se paga |

Os bares ficaram mais baratos em casa pequena e média: C de 18 para 11 temporadas, D de 33 para 17.

- **Pesquisa**: num clube inglês, cerca de 6% dos lugares (hospitalidade) dão perto de 40% da renda do dia (Bournemouth); o Athletico estima ter gasto R$ 4 milhões no sintético e economizar cerca de R$ 2,4 milhões por ano; instalação estimada de R$ 4 a 12 milhões, em cerca de dois meses. Não achamos estudo confiável de lesão em campo alagado no futebol: o estudo achado (futebol australiano) diz que chão apenas macio machuca menos o joelho.

**Medição (30/12/2026), com e sem as regras novas.** `bench/seasons.ts --real`, duas temporadas, sementes 1 e 2, motor falso (só o dinheiro vale).

| Clubes no vermelho | 1º ano sem | 1º ano com | 2º ano sem | 2º ano com |
| --- | --- | --- | --- | --- |
| semente 1 | 16 | 11 | 44 | 32 |
| semente 2 | 14 | 15 | 45 | 39 |

A receita total do mundo ficou de 0,2% a 0,4% menor com as regras novas, e a despesa não mudou de forma relevante. Na data dessa medição o clube da IA não fazia as obras novas nem mudava preço, então ela cobre o público (chuva, campeonato, fase), não o retorno das obras.

Desde 31/12/2026 o clube da IA cobra 130% em jogo de muita procura (a partir de 1,2 vez a comum) e, sem o que ampliar, melhora serviços que se pagam no prazo ou, com dez vezes o preço em caixa livre, a drenagem. Medido (duas temporadas, sementes 1 e 2, contra o jogo sem essas regras): clubes no vermelho no 2º ano 38 contra 40 e 32 contra 48; receita total igual (diferença de até 0,1%).

Futebol com chuva, motor real, turno e returno da Série A duas vezes (760 jogos, `bench/league-lab.ts --rounds=2 --surface=wet_grass`): 2,50 gols na grama seca e 2,62 na molhada; amarelos 3,63 e 4,28 por jogo. Chove em cerca de 3 jogos em 10, então o efeito na temporada é pequeno.

## Obras que se pagam (31/12/2026, migração 0085)

Quem jogou meia temporada com o Brusque viu uma obra de 1.500 lugares custar 14,4 milhões e render 60 mil por ano. O que mudou:

- **Custo por lugar pelo tamanho da casa**: 1.200 até 8 mil lugares, subindo até 6.000 a partir de 40 mil. Serviços, de 60 a 600 por lugar; setores seguem a mesma escala. Estimativas do jogo: não achamos fonte de custo por lugar para clubes das Séries B a D.
- **Lugar novo enche conforme a procura** (`NEW_SEATS` em `economy.ts`): com torcida do dobro da casa, 1,8 vez a ocupação comum (no máximo 95%); com a casa do tamanho da torcida, um quarto dela. Pede 40% da manutenção de um lugar antigo.
- **Serviços** rendem 10% da bilheteria por nível (antes 5%).
- A tela diz em quantos anos a obra se paga, ou que não se paga em 40.

`bench/works-return.ts`, mundo real, anos para pagar (mediana dos clubes donos do estádio):

| Divisão | Ampliar 25%, torcida maior que a casa: antes → depois | Ampliar, casa sobrando | Serviços: antes → depois | Camarotes: antes → depois |
| --- | --- | --- | --- | --- |
| A | 33 → 12 | 32 → mais de 100 | 20 → 8 | 23 → 15 |
| B | 59 → 11 | 58 → mais de 100 | 34 → 11 | 43 → 27 |
| C | mais de 100 → 10 | mais de 100 → mais de 100 | 61 → 18 | 61 → 39 |
| D | mais de 100 → 61 | mais de 100 → mais de 100 | mais de 100 → 33 | mais de 100 → 32 |

Brusque, 1.500 lugares: de 14,4 milhões e 234 anos para 4,3 milhões e cerca de 10 anos. **Aberto:** na Série D, com cerca de dez jogos em casa por ano, ampliar continua sem se pagar.

Dinheiro, duas temporadas, sementes 1 e 2 (`bench/seasons.ts --real`), antes → depois: clubes no vermelho no 1º ano 6 → 6 e 5 → 5; no 2º, 16 → 21 e 29 → 24. Receita total quase igual (até 0,1% a mais). Caixa somado no fim do 2º ano 4% menor, porque virou obra. Obras dos clubes da IA em dois anos: 29 e 36 antes, 136 e 147 depois (cerca de um em cada dez clubes), quase todas nas duas primeiras divisões de cada país.

## Registro desta frente

O progresso dos estádios fica aqui, e não no MASTER_PROGRESS, para não disputar as mesmas linhas com as outras frentes.

- 30/12/2026: contorno de 37 grandes estádios da Europa, a partir do texto da Wikipédia.
- 30/12/2026: obras no estádio próprio (migração 0082), até onde a torcida pede.
- 30/12/2026: notícias de show no estádio e de jogo levado a outro lugar (migração 0081).
- 30/12/2026: 830 estádios (eram 617), 862 clubes com casa, formato de 143 deles e 105 centros de treinamento.
- 30/12/2026: primeira parte, com dono, aluguel entre clubes, shows e troca de estádio de um jogo, no servidor e na tela (migração 0080).
- 30/12/2026: piso do estádio em 30 campos sintéticos (migração 0083). Antes, toda partida era em grama seca; agora ela é jogada no piso do lugar onde acontece. Medido com o motor real, duas vezes o turno e returno da Série A em cada piso (760 jogos): 2,73 gols na grama e 2,51 no sintético, mandante 41% e 43%. Repetir com `bench/league-lab.ts --rounds=2 --surface=synthetic`.
- 30/12: evoluções do estádio, público e preço do ingresso (acima), ramo sobre o piso real. Falta medir duas temporadas.

### Aluguel combinado

O inquilino e o clube que manda no estádio podem combinar outro aluguel, de 15% a 50% da bilheteria (`rent_deal`, migração 0089). Clube do computador e dono público respondem na hora: aceitam receber de 32% para cima e pagar até 38%. Entre pessoas a proposta espera 14 dias. O combinado vale só na casa do inquilino; jogo levado a outro estádio continua pagando 35%. Os limites são estimativas do jogo. Quem recebe a proposta é avisado no Início (e no celular, se ligou os avisos), quem propôs vê o resultado por 7 dias, e a tela diz quanto a mudança vale por jogo.

### Atleta e gramado sintético

Jogador de destaque (nível 70 ou mais) com 30 anos ou mais vê a ida de um clube de grama para um de sintético como 10 pontos de reputação a menos. Vale para compra, pré-contrato e recusa por clube menor; salário de uma vez e meia o mínimo ainda convence. Não muda a renovação no próprio clube nem quem já joga no sintético. Quando o piso é o que decide, a busca, a proposta e o pré-contrato dizem "prefere não jogar em gramado sintético", e a troca de gramado avisa antes da obra. Os 10 pontos e a idade são estimativas, e o efeito não foi medido em temporada simulada (só atinge clubes com casa sintética).
