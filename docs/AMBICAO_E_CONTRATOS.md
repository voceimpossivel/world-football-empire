# Ambição do atleta e fim de contrato

Regras em `backend/src/app/world/ambition.ts` (puras) e `backend/src/app/world/pre-contracts.ts` (a semana do mundo). Migração 0110. Os números são suposições nossas, ajustadas em mundos simulados; nenhum vem de estudo.

## O que cada atleta quer

- **O clube que ele merece.** Cada nível corresponde a uma reputação: a do clube em que um atleta assim é o terceiro melhor do elenco, medida no mundo real do primeiro dia. Nível 75 merece um clube de reputação 80; nível 82, um de 90.
- **Craque não desce.** Dos 18 aos 31 anos (goleiro, até 34), ele recusa por qualquer salário um clube mais de 12 pontos abaixo do que merece. Para voltar ao próprio país, a folga sobe para 22. Trocar por um clube até 4 pontos menor que o atual não conta como descer. Veterano e garoto continuam nas regras de [MERCADO.md](MERCADO.md).
- **Renovar.** Se o próprio clube ficou pequeno para ele, o atleta se nega a renovar. Cada um tem a sua paciência, de 4 a 16 pontos, sorteada pela semente do mundo a cada ano, e a moral a aumenta ou diminui em até 8. Com moral muito baixa (−0,45 ou menos), seis em cada dez se negam mesmo sem ambição.

## Pré-contrato

- De 1 de julho a 10 de dezembro, um clube pode procurar quem tem contrato só até o fim do ano, completa 20 anos ou mais e já fez 18.
- Se a proposta agrada, o atleta pensa por pelo menos 14 dias e decide na segunda-feira seguinte. Nesse prazo o clube atual pode renovar, mas precisa cobrir o salário de fora, e pode ouvir um não.
- Quem assina joga até o fim do ano onde está e chega ao clube novo na virada, sem valor de transferência. O contrato novo é um contrato comum; `transfers.pre_contract` guarda de onde ele veio.
- O que pesa: salário, tamanho do clube, estar no banco, moral e temperamento.
- Clube da IA contrata até 2 e perde até 3 por ano desse modo. O limite de perda não vale para o clube de uma pessoa.
- A pessoa vê em Contratos quem a procura, quem não quer renovar e por quê; em Transferências, quem pode contratar.
- Na virada, atleta de clube da IA que não quer ficar vai ao mercado de livres. Se ninguém o contrata, sete em cada dez voltam atrás.

## A disputa do último ano

Só em clube de pessoa (`lastYear` em `ambition.ts`, fatos em `world/dispute.ts`). No profissional, de 20 a 34 anos, no último ano de contrato, contam pontos de queixa: clube menor do que ele merece (só os 18 melhores), poucos minutos (menos de 45% para os 11 melhores, menos de 10% para os outros; vale 3 pontos), campanha do time, salário abaixo de 88% do usual, moral baixa; os cinco primeiros e o temperamento também pesam. De julho em diante, 3 pontos viram pedido (30% a mais para renovar) e 4 viram recusa; antes disso só recusa quem soma 7. Quem cobra algo passa a ser procurado, e quem recusa aceita a melhor proposta. As contas são do dia: escalar, subir na tabela ou levantar a moral muda a resposta. A campanha pesa nos 11 melhores: brigar por título (até o 3º lugar) ou jogar competição continental tira 2 pontos; estar na zona de queda ou perto soma 2, e 3 nos 5 melhores. Quem está no meio da tabela não ganha nem perde nada. A tabela é lida também nas ligas em fases, como a Série A.

O Início mostra quem está no último ano, titulares primeiro, com o que pesa e a renovação a um toque, e muda de tom nos últimos 60 dias.

O prazo de seis meses segue o costume do futebol. Não confirmamos o texto do regulamento da FIFA em fonte oficial.

## Vestiário

Só no profissional masculino de clube de pessoa. Regras em `backend/src/modules/squad/unrest.ts`, a semana do mundo em `backend/src/app/world/unrest.ts`, a tela em `web/src/pages/dressing-room.tsx`. Migração 0111. Brigas são sorteadas pelo jogo e não usam nada da vida real dos atletas.

- **Queixa.** Toda segunda-feira cada atleta guarda três quartos da queixa anterior e soma o que ainda incomoda: poucos minutos, papel prometido e não cumprido, proposta de clube maior recusada, salário baixo para o nível, ambição, saída prometida e não cumprida, afastamento. Com 40 ele reclama; com 75 pede para sair, e só desiste abaixo de 50. A moral cai até 0,15.
- **Briga.** No máximo uma por semana em cada clube. Fica mais provável com moral baixa e com quem reclama ou quer sair; um bom capitão evita até metade. Quem quer sair pode discutir com o treinador. Os envolvidos perdem moral por 28 dias.
- **Respostas.** Em até 14 dias: conversar, que pode falhar, ou multar em 10% do salário do mês, descontados do salário. A qualquer momento: prometer a saída, que acalma por 120 dias e pesa mais se não for cumprida, ou afastar por 14 dias, no máximo dois atletas por vez.
- Conversar e afastar pedem a permissão de escalar; prometer a saída e multar, a de contratos.

Uma temporada em 24 clubes de pessoa que ninguém administrou, em quatro mundos pequenos com placares simplificados (`node bench/unrest-lab.ts --seed=11` e `--seed=21`): 46 atletas reclamaram, 10 pediram para sair, houve 14 brigas entre atletas e 2 com o treinador. O motivo mais comum foi jogar pouco.

## Medidas de 30/12/2026

Mundo real padrão, semente 7, de 1 de agosto de 2027 à virada, sem jogos (`node bench/window-lab.ts --seed=7 --year --from=2027-08-01`):

| Medida | Valor |
|---|---|
| Procuras | 1.120 |
| Pré-contratos assinados | 462 |
| Ouviram e ficaram | 569 |
| Assinaram com clube maior em 3 pontos ou mais | 307 (66%) |
| Assinaram com clube menor em 3 a 9 pontos | 22 (5%); nenhum desceu 10 ou mais |
| Negaram-se a renovar e saíram na virada | 62, todos com clube novo |
| Transferências pagas na janela | 774, com 32 descidas de 15 pontos ou mais (4%) |

É uma execução só, de um semestre, e sem o efeito de jogos na moral.

Seis temporadas em dois mundos pequenos (16 clubes, sementes 1 e 2, placares do motor simplificado, `bench/seasons.ts`), antes e depois desta mudança:

| Medida | Antes | Depois |
|---|---|---|
| Gols por jogo, média das seis temporadas | 2,49 | 2,47 |
| Atletas de nível 75 ou mais no sexto ano | 18 e 18 | 18 e 17 |
| Clubes no vermelho no sexto ano | 1 e 0 | 0 e 0 |
| Transferências pagas do segundo ao sexto ano, nos dois mundos | 89 | 41 |
| Atletas que trocaram de clube, de 2027 a março de 2029, nos dois mundos | 439 | 457 |

As vendas pagas caem pela metade, mas o total de trocas não: em 2028 nenhum atleta recusou proposta nesses mundos, e os clubes fizeram menos ofertas (de 27 para 10). A leitura é que eles já se reforçam de graça na virada. São mundos pequenos, com poucos destinos para um craque; falta repetir várias temporadas no mundo inteiro.

## Renovação durante o ano nos clubes da IA

De março a junho, uma vez por semana e antes de os outros clubes poderem procurar, o clube da IA renova com um titular em último ano que aceita ficar. Quem não quer renovar fica à venda. Regras em `early-renewals.ts` e `leaving` (market-rules.ts).

Mundo real, semente 7, 2027 inteiro com placar sorteado (`fake-engine.mjs`), 60 clubes de pessoa sem ninguém, uma execução de cada lado:

| Em 2027 | Antes | Depois |
|---|---|---|
| Pré-contratos | 475 | 437 |
| Vendas pagas | 1.809 | 1.824 |
| Clubes da IA: atleta que recusou ficar na virada | 90 | 9 |
| Renovações dos clubes da IA antes da virada | 0 | 2.372 |

Só o primeiro ano foi medido com jogos, e as finanças dos dois lados não foram comparadas. Uma medição anterior sem jogos (abaixo) indicou menos vendas do segundo ano em diante com esta reação; sem bilheteria, ela não é conclusiva.

## Forçar a saída e pedir aumento

Só no profissional de clube de pessoa, junto da conta semanal do vestiário.

- Quem pediu para sair, sem saída prometida e sem estar afastado, pode treinar mal (tira a moral dele por duas semanas) ou dizer à imprensa que quer sair (tira um pouco da moral de todos por três semanas e vira notícia). Conversar corta a chance pela metade; afastar quase apaga o efeito no grupo.
- O empresário pede aumento quando o atleta ganha menos de 75% do usual para o nível dele, ou depois de uma proposta recusada. Uma vez a cada seis meses, no máximo dois pedidos abertos por clube. Aceitar troca o salário a partir de amanhã, com o mesmo prazo e os tetos de uma renovação. Recusar ou não responder em 21 dias aumenta a queixa.

Medido com placar sorteado, 16 clubes de pessoa sem ninguém, um ano, uma execução: 11 treinos ruins, 5 declarações e 30 pedidos de aumento (cerca de 1 ocorrência e 2 pedidos por clube).

### Teto e contraproposta

- O pedido nunca passa do dobro do salário de hoje, nem de 1,2 vez o maior salário do elenco.
- Em vez de aceitar ou recusar, a pessoa pode propor o valor do meio (o empresário aceita em 50% das vezes), o valor do meio com mais um ano (75%) ou um bônus de seis meses da diferença sem mexer no salário (60%). Ele responde na hora, pela semente do mundo, uma vez por pedido; a recusa vale como um não.

## O que a pessoa vê antes de propor

A busca, o pré-contrato e a lista de livres dizem o motivo da recusa (quer clube maior, ou acha o clube pequeno e pede bem mais). Nos contratos, cada recusa vem com o que dá para fazer. Proposta de fora se cobre: uma renovação com salário 10% acima da maior proposta volta a ser conversada como as outras.

## Três anos no mundo inteiro

Medido em 30/12/2026, semente 7, mercado, contratos, finanças e viradas de 2027 a 2029, sem partidas e sem copas continentais depois de 2027, uma execução.

| Transferências pagas | 2027 | 2028 | 2029 |
|---|---|---|---|
| Antes desta mudança | 1.455 | 517 | 704 |
| Com ela | 1.459 | 495 | 677 |
| Com ela e os clubes da IA renovando cedo e oferecendo à venda | 1.555 | 477 | 604 |

A queda do segundo ano aparece também sem esta mudança, mas a causa não está demonstrada: esta medição não joga partidas, então não há bilheteria e a despesa passa a receita. Uma medição de dois anos com placar sorteado, feita pela frente de arquitetura, teve receita 12% acima da despesa e vendas de 1.745 para 1.543. A reação dos clubes da IA não foi adotada naquela hora; foi medida de novo com jogos (acima).

## O que ainda falta

- Clube da IA não passa pelo vestiário: os atletas dele saem só pela ambição.
- Queixa e briga não viram notícia; aparecem só na tela do elenco.
- Medir o vestiário com o motor real e com alguém respondendo.
- O atleta não olha idioma, família nem adaptação.

## Avisos na tela inicial e na do clube

Proposta de outro clube por quem está em fim de contrato aparece como aviso, com o prazo e o botão que abre a renovação ali mesmo. Quem já assinou para o ano seguinte também aparece. Antes, os dois casos só eram vistos na tela de contratos. Vale para quem pode ver contratos; emprestado de outro clube não entra.

## Pré-contrato a partir da busca do mercado

O resultado da busca de atletas traz "Assinar para janeiro" em quem está em fim de contrato. A resposta aparece no Início: até quando ele decide, que aceitou e quando chega, ou que não aceitou (por duas semanas). Com três avisos ou mais, eles viram uma lista só, do que vence antes para o que só informa.

## Quanto isso aparece, e o intervalo por clube

Mundo real inteiro, duas temporadas, placar sorteado, 60 clubes de pessoa sem ninguém respondendo (o pior caso). Por clube e ano, na média, 2027 e 2028: 5,5 e 5,9 atletas reclamam, 0,5 e 1,0 pedem saída, 1,2 e 1,4 brigas, 0,8 e 2,3 declarações ou treinos ruins, 0,9 e 2,6 pedidos de aumento. Os clubes do computador assinaram 533 e 454 pré-contratos, ao lado de 2.045 e 1.905 vendas pagas. Dos 500 maiores salários, 1 por ano saiu por pré-contrato, e 19 e 35 deixaram o clube sem taxa (inclui quem parou).

Sem resposta, um clube chegava a 27 incidentes e 16 pedidos num ano. Agora há intervalo por clube: um pedido de aumento novo a cada 30 dias, um incidente a cada 14, e o mesmo atleta só força de novo depois de 28. Em `bench/unrest-lab.ts` (2 mundos, 16 clubes, 2 temporadas), a média por clube e ano foi de 5,4 para 2,6 incidentes e de 5,7 para 4,0 pedidos.

Não há número real confiável sobre queixas e brigas para comparar; o julgamento de que não cansa é meu.

## Vender e ser procurado (31/12/2026)

- Cada clube da IA escolhia um só alvo entre milhares, e o elenco de uma pessoa quase nunca era o escolhido. Agora, por dia de janela, procura-se comprador para quem está à venda (chance de 25% por atleta, 80 clubes olhando) e, às vezes (3%), por qualquer atleta do clube. Quem está à venda e não melhora ninguém sai por 60% do que vale a um clube com vaga. Números em `SALES` (`world/listings.ts`), todos suposições.
- A pessoa põe à venda pela tela de contratos (`POST /v1/clubs/{clubId}/listings`, migração 0114).
- Pré-contrato recusado diz o motivo: assinou com outro, renovou, faltou vaga ou folha, preferiu um clube maior, ou preferiu ficar. É a leitura do que se sabe no dia, não um dado do atleta.

## Craques e rebaixados (31/12/2026)

- Os 200 melhores em último ano são procurados mesmo sem serem o alvo número um de um clube (`PRE_CONTRACT.coveted`).
- Metade dos atletas no auge, do tamanho do clube para cima, não renova antes de ouvir o mercado (`WAITS`). Contratos iniciais dos craques reais vencem espalhados entre um e dois anos.
- Em clube rebaixado, quem é do tamanho dele ou maior quer sair, e pode ser vendido.
- De graça, o comprador oferece até 30% acima do que o atleta ganha, se couber na folha (`PRE_CONTRACT.freeRaise`), e quem deixou o contrato correr não tem apego ao clube na hora de decidir. Janela de julho a dezembro de 2031 (mundo real, placar sorteado), 200 melhores: procurados 23 para 28, pré-contratos 8 para 10; no mundo, 552 para 599.

## Promessa de mais jogos e multa (31/12/2026)

- A quem reclama de jogar pouco dá para prometer mais jogos, com meta: entrar em uma parte dos jogos dos próximos 60 dias (a que ele espera jogar menos 20 pontos, nunca menos de 30%, gravada na promessa, migração 0116). Jogo com ele lesionado não conta. Enquanto vale, a falta de jogos pesa 30%; se o prazo passar sem a meta, soma 18 à queixa por até 120 dias, mesmo que ele esperasse pouco, e ele passa um ano sem aceitar outra. Uma promessa por atleta a cada 180 dias.
- Quem força a saída pode ser multado em 10% do salário do mês. Chance de baixar a cabeça por quatro semanas: 20% mais 60% vezes a paciência; senão, a queixa sobe (12, sumindo em 56 dias). Números em `UNREST.play`, `UNREST.fined` e `DISCIPLINE`; todos suposições.
- Medido (`bench/unrest-lab.ts --press`, 16 clubes, um ano, apertando todo botão sem escalar quem recebeu a promessa): pedidos para sair sobem de 0,4 para 0,9 por clube. Só multando, 0,4 para 0,4. Nenhum botão resolve sozinho.
- Acompanhamento: o vestiário mostra em quantos jogos ele entrou desde a promessa, quantos faltam da meta, se ainda dá tempo; a duas semanas do prazo o aviso aparece no Início.

## O atleta satisfeito (31/12/2026)

- Titular (espera jogar metade ou mais) que joga o que esperava, sem queixa, de 21 a 33 anos, contrato acabando neste ano ou no próximo e salário na faixa pode se oferecer para ficar: 5% a mais por até 2 temporadas a mais (`LOYAL`, migração 0117). Quem sonha com clube maior não se oferece. Aparece em "Querem ficar", não conta como cobrança, não ocupa o lugar de pedido do empresário, e recusar ou deixar passar não magoa. Sem contraproposta.
- Liderança: satisfeito com perfil de líder (`LEADER.min` 0,6) faz as queixas dos outros crescerem 20% menos. O vestiário mostra até dois.
- Medido (`bench/unrest-lab.ts --worlds=6 --people=8`, 48 clubes de pessoa, um ano), antes e depois, por clube: reclamaram 2,19 e 1,33; pedidos para sair 0,29 e 0,19; brigas entre atletas 0,52 e 0,46; treinos ruins 0,27 e 0,19; declarações 0,15 e 0,08; pedidos do empresário 1,29 e 1,25; ofertas para ficar 0 e 0,42. Com 16 clubes as brigas tinham subido (0,44 para 0,56): era amostra pequena. Números são suposições.

## O que o dono faz sobre cada motivo

Além de renovar (que cobre o salário), a tela de Contratos oferece, a quem acaba este ano:

- **Joga pouco:** prometer vaga. É o papel "titular regular" que o elenco já tem; segura a queixa do banco por 60 dias, depois valem os minutos jogados.
- **Quer clube maior ou o time vai mal:** prometer reforço. Precisa chegar, em até 240 dias, alguém de fora do nível do 11º do elenco. Duas em aberto por clube. Vencido o prazo sem ninguém, o atleta volta com a queixa de promessa quebrada, no vestiário e no último ano.
- **Insatisfeito:** a conversa que o dia a dia já tem.

O botão só aparece quando a promessa baixaria o tom dele. Quem recusa por ser grande demais para o clube não ouve promessa nenhuma, e antes de julho ela raramente muda algo. Os números (60 e 240 dias, duas promessas) são suposições nossas, sem medição em temporadas.
