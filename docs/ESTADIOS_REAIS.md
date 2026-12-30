# Estádios reais

Cadastro em `backend/src/app/universe/stadiums.json`, lido por `stadiums.ts`. Vale só para universos com clubes reais. No universo fictício cada clube tem um estádio próprio e não há shows, porque as cidades inventadas não têm população.

## O que há

| Dado | Quantos | Fonte |
|---|---|---|
| Estádios | 830, 462 deles na Europa: as duas primeiras divisões de sete países, a primeira de outros dez, a Copa da França e os clubes das copas da Uefa | Wikidata e Wikipédia; `source` guarda o endereço. 83 estão sem fonte própria: valem os dados do catálogo de clubes |
| Clubes com casa | 862 | 256 donos, 283 administram estádio de outro dono, 323 jogam de aluguel |
| Dono conhecido | 665 | 355 públicos, 257 de clube, 53 particulares. Os outros 165 aparecem como "não confirmado" |
| Formato (`plan`) | 143 | texto da Wikipédia e fotos livres do Commons, só consultadas: contorno, pista, anéis, cobertura e cantos. Campo que a fonte não diz fica nulo |
| População da cidade | 791 | Wikidata; serve para estimar quantos shows a cidade recebe |

Não há foto, escudo nem marca de patrocinador. Quando o texto e a foto divergem, vale o texto, menos na ponta aberta da Fonte Nova, que a foto mostra. Foto de baixa certeza não entrou.

## Regras do jogo

- **Casa.** `owner`: o clube é dono. `concession`: outro é dono, o clube administra. Os dois ficam com a renda, pagam a manutenção e recebem propostas de show; quando dois clubes administram o mesmo estádio, dividem. `tenant`: paga 35% da bilheteria de cada jogo e não paga manutenção.
- **Shows.** As propostas saem no fim de cada mês, conforme a população da cidade e a lotação. Show internacional pede 25 mil lugares e festival, 15 mil. O show fecha o estádio dois dias antes e um dia depois. Clube de pessoa tem 14 dias para responder; a IA responde na hora. A resposta não se desfaz.
- **Onde se joga.** Decidido na abertura do dia, nesta ordem: campo neutro do regulamento, escolha do mandante, casa. Show ou outro mandante no mesmo dia leva o jogo a um substituto. Clube da IA cuja casa cabe menos de 30% da torcida estimada leva alguns jogos grandes a um estádio maior.
- **Torcida fora de casa.** Vão 95% na mesma cidade, 80% na mesma região e 60% mais longe.

Todos os números ficam em `STADIUM`, em `backend/src/app/world/stadium-rules.ts`. São **estimativas do jogo**. Os 35% de aluguel entre clubes e o número de noites não têm fonte.

O valor do show foi conferido com notícias lidas em 30/12/2026, não com balanços:

| Estádio | Na imprensa | No jogo |
|---|---|---|
| Morumbi | R$ 2,15 milhões por dia de locação ([BNews](https://www.bnews.com.br/noticias/esporte/gigante-da-serie-a-deve-faturar-cerca-de-r16-milhoes-com-os-shows-do-bts-no-brasil.html)); cerca de R$ 20 milhões em seis eventos de 2025, com bebida e produtos ([Lance!](https://www.lance.com.br/sao-paulo/sao-paulo-projeta-quase-um-terco-da-bilheteria-de-2025-com-shows-saiba-quanto.html)) | show internacional em torno de 2,5 milhões por noite, nacional 1,5 milhão, antes do tamanho do mercado |
| Monumental de Núñez | US$ 650 mil a 750 mil por noite internacional, carta de intenção de 2023 ([La Página Millonaria](https://lapaginamillonaria.com/riverplate/Mas-de-15-millones-de-dolares-la-fortuna-que-cobrara-River-por-20-recitales-en-el-Monumental-20230302-0010.html)) | menor, porque o jogo reduz pelo mercado do país |

## Limites conhecidos

- 687 estádios sem formato, entre eles quase todos os europeus. Dos 143 com formato, 55 estão sem contorno confirmado, e a tela não desenha. Lado que as fontes não mostram é desenhado como os outros; a contagem de anéis vista em foto pode ter erro.
- Os contratos entre clubes e donos mudam; os daqui são os da data em `readOn`.
- Capacidade: vale a do catálogo de clubes; quando ela e o artigo do estádio divergem, vale o artigo. Pode diferir do laudo do ano.
- Sem casa, porque nenhuma fonte lida diz o estádio ou a capacidade: Atlético Santa Rita, Olímpia-MA, Porto-BA, QFC, Urumajó, Purmersteijn, US Endoume, CO Les Ulis e Inter Club d'Escaldes.
- Nos estádios sem dono confirmado, a relação do clube com a casa é suposição.
- Europa: nome e capacidade do catálogo de 30/12/2026, inclusive casas provisórias (Betis em La Cartuja, Rayo Vallecano em Butarque). Dono e administrador vêm da Wikipédia em inglês. Quando a página não cita o clube como administrador, ele entra como inquilino, o que pode subestimar concessões. Quatro estádios em cidades vizinhas usam a população da cidade principal (Lyon, Lille, Nancy, Brighton).
- Ainda não há desgaste do gramado nem obras.

## Centros de treinamento

`backend/src/app/universe/training-centres.json`, lido por `training-centres.ts`: 105 centros de 96 clubes do Brasil e da Europa, lidos na Wikipédia em 30/12/2026. Cidade em 94, uso (profissional, base ou os dois) em 63, número de campos em 48 e ano de abertura em 55; o que a página não diz fica nulo. Entraram só centros em uso com nome conhecido: o do Botafogo (abandonado, segundo a página) e o do Paysandu (em obras) ficaram de fora, e também o Florya, do Galatasaray, que a página dá como fechando em 2025.

É só cadastro: o jogo ainda não usa estes dados. O efeito na formação e no treino é da gestão da base.

## Registro desta frente

O progresso dos estádios fica aqui, e não no MASTER_PROGRESS, para não disputar as mesmas linhas com as outras frentes.

- 30/12/2026: notícias de show no estádio e de jogo levado a outro lugar (migração 0081).
- 30/12/2026: 830 estádios (eram 617), 862 clubes com casa, formato de 143 deles e 105 centros de treinamento.
- 30/12/2026: primeira parte, com dono, aluguel entre clubes, shows e troca de estádio de um jogo, no servidor e na tela (migração 0080).
