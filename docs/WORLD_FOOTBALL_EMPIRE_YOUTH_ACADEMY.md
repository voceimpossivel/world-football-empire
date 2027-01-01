# Categorias de base

**Existe:** elencos sub-20, sub-17 e sub-15 em todo clube gerado, evolução semanal, treino com efeito, condição física, estimativas de potencial, lesões, virada de temporada, ligas e copas de base, investimento com efeito, peneiras, conselho da comissão sobre cada jovem e empréstimo para ganhar rodagem. **Não existe:** rede de observadores, treinadores e instalações físicas com efeito, sessões de treino em 3D, categorias abaixo do sub-15 e futebol feminino nos universos gerados. O banco aceita 12 categorias; o gerador cria quatro: profissional, sub-20, sub-17 e sub-15 masculinos.

## Evolução

Toda semana, em `src/modules/academy/growth.ts`, cada atributo muda por: curva de idade do seu grupo (físico, técnico ou mental) × maturação individual × estímulo (treino e minutos, com retorno decrescente) × ambiente × motivação − declínio − inatividade + variação com semente.

- **Maturação é individual:** dois atletas de 15 anos podem estar em fases físicas diferentes. Isso torna enganosa a avaliação precoce, de propósito.
- **Perfil de crescimento oculto** (`academy.growth_profile`), sorteado ao criar o atleta: são ritmos, e nenhuma rota os mostra.
- **Teto oculto** (`academy.growth_ceiling`), um por atleta, em nível geral. Sai do nível que ele tem ao entrar no mundo, da idade, dos fatores e de um sorteio, e não muda mais. A evolução freia nos últimos 4 pontos e para no teto. Treino, minutos, estrutura e moral mudam só quanto ele se aproxima; nenhum deles levanta o teto. Em mundos que já andavam, o teto é sorteado na primeira semana depois da atualização.
- **O treino sozinho forma um garoto, não um adulto:** dos 17 aos 22 anos o treino passa a valer 75% e o jogo 150% do que valiam.
- **Jogo entre profissionais:** até os 20 anos, cada minuto no profissional vale 35% a mais do que na base; a diferença some aos 23. Nas contas puras, em dois anos dos 18 aos 20, 60 minutos por semana rendem 4,6 pontos no profissional, 4,4 na base e 3,2 para quem não joga. Com os cinco emprestados de `bench/loans-lab.ts`, a diferença não aparece: são poucos.
- **Sem clube:** até os 24 anos, quem está sem clube treina por conta própria com carga 15 (a de um clube costuma ser 50). Antes não treinava: aos 20, num mundo jogado, quem saía do sub-20 sem contrato perdia 2 pontos no ano. Nas contas puras, com a carga nova fica perto de parado (0,10 aos 19, -0,02 aos 20), e quem tem clube e não joga ganha 0,78. A carga é escolha nossa.
- **Ritmo com limite:** somar talento, treino no máximo, estrutura ótima e boa fase rende cada vez menos.
- **Estimativa por clube:** todo mês o clube reavalia seus atletas de até 23 anos e recebe faixa e confiança. Mais tempo e mais jogos estreitam a faixa, que também pode estar errada. O erro de cada observador é um só: com o atleta parado, o meio da faixa anda em média 0,3 ponto entre duas revisões. Antes, o erro era sorteado de novo todo mês, e a faixa pulava. A primeira revisão ainda troca a estimativa de nascimento, que sai de outra conta.
- **Ambiente** é o investimento do clube na base vezes o coordenador, quando há um. **Motivação** existe na fórmula, mas o relógio do mundo ainda não a informa e vale sempre o neutro.

Os números do modelo são suposições de projeto. O teste `growth.test.ts` simula gerações e mostra que a maioria não chega ao profissional, há promessas que falham e estrelas tardias, e mais minutos ou melhor treino levam mais longe.

Medido em `bench/growth-lab.ts`, com 1.500 garotos de nível 36 aos 14 anos, só contas puras. Nível médio aos 30, antes e depois do teto:

| Vida | Antes | Agora |
|---|---|---|
| Comum (treino 55, 45 minutos por semana) | 58,7 | 59,0 |
| Treina e joga bem, em boa estrutura | 65,4 | 63,2 |
| Tudo no máximo o tempo todo | 75,5 | 65,9 |
| Não joga | 55,3 | 55,1 |
| Parado dos 17 aos 19 | 51,2 | 51,9 |

O maior salto em um ano, com tudo no máximo, caiu de 20 para 11 pontos. Em 20 viradas com 3 sementes (`bench/generations-lab.ts`), os cinco melhores do mundo terminam em 80,0, contra 79,8 antes. O auge continua perto dos 26 anos: quem entra adulto no mundo tem uma folga no teto, porque sem ela, em mundos jogados, o auge caía para os 22 ou 23. Falta medir com partidas e mercado reais.

## Investimento na base

Cinco níveis (`INVESTMENT`, em `src/modules/academy/program.ts`). O 2 é o usual, de quem não decidiu nada. O clube da IA escolhe em 31/12 o nível do ano seguinte (`academyChoice`, em `economy.ts`): o maior que o caixa acima de um quarto de ano de receita paga por alguns anos, de 2 (formador) a 6 (comprador). Sem sobra, com contas em atraso ou em acordo, volta ao usual. A mudança vale do mês seguinte em diante e custa meses inteiros; o mês em curso não muda, nem direto no banco. Quem larga o clube deixa a base voltar ao usual.

| Nível | Custo sobre o usual | Evolução semanal | Nova geração da virada | Erro de quem avalia peneira |
|---|---|---|---|---|
| 1 | 0,5 | -5% | -1 ponto | 5 |
| 2 | 1 | neutro | 0 | 4 |
| 3 | 1,15 | +3% | +0,7 | 3,3 |
| 4 | 1,3 | +6% | +1,3 | 2,7 |
| 5 | 1,5 | +8% | +1,8 | 2,3 |

Os níveis 3, 4 e 5 também acrescentam teto a quem treina nas equipes de base: 0,6, 1,2 e 1,8 ponto por ano, até 8 (`academy.ceiling_gain`, migração 0250). O custo foi baixado para o investimento se pagar em oito anos na medida de `bench/return-lab.ts`; depois do oitavo ano o custo acumulado volta a passar o valor dos formados.

A nova geração usa a média dos doze meses do ano: investir só em dezembro quase não rende. Os números são **supostos**. Medido em `bench/academy-lab.ts`, com 1.500 atletas de nível 40 aos 15 anos: a média aos 21 vai de 53,3 (nível 1) a 53,8 (2) e 54,6 (5); os que chegam a 60 vão de 4% a 6% e 9%, e a 12% com coordenador.

## Peneiras

O clube de uma pessoa paga meio mês do gasto usual da base e vê 12 garotos inventados, de 14 a 16 anos no ano, com posição pedida ou de todas. Uma a cada 90 dias, nunca depois de 15 de dezembro; 21 dias para decidir; até três assinam, com contrato de três temporadas, e entram no sub-15 (até 15 anos) ou no sub-17 no dia seguinte. Quem não assina nunca vira atleta do universo.

- A API mostra faixas de nível e de potencial, com o erro do observador; os atributos verdadeiros ficam ocultos em `academy.tryout_candidate.draft`.
- Nível e potencial saem na mesma escala, a da página do atleta (`rating`). O conselho compara posições diferentes, então usa `levelOf`, que desconta o que é próprio de cada uma, e leva a estimativa para essa escala.
- Quem aparece é, em média, quatro pontos mais fraco do que a safra que o clube já acompanhava. Os três que os observadores mais gostam ficam 1,6 (nível 1), 3 (nível 2) e 5,5 pontos (nível 5) acima da safra comum.
- Esses números valem para clubes de nível até 60. Nos mais fortes, quem bate à porta não acompanha o nível do clube (`walkIn`): sem isso, uma peneira do maior clube trazia em média 0,9 garoto já acima do meio do sub-20; agora, 0,24, como nos outros.
- Ninguém aparece antes dos 14 anos completos, e quem tem menos de 16 recebe no máximo uma vez e meia a mediana da equipe em que entra. São regras do jogo; o texto atual da lei brasileira não foi conferido.
- Os clubes da IA não fazem peneira.

## Conselho da comissão

`GET /v1/clubs/{clubId}/academy` traz, para cada jovem, nível, evolução em 90 dias, estimativa, minutos no ano, prazos e um conselho com motivos: promover, subir ao sub-20, renovar, dispensar, emprestar, dar minutos ou manter. É opinião, em `adviseOn`: usa só o que o clube vê e erra junto com a estimativa dele.

## Quem deixa o sub-20

Na virada do ano em que faz 21, o atleta sai do sub-20: fica no profissional do clube, acha outro clube ou para. Cada clube da IA tem uma vaga de aposta, além do elenco pretendido, para um livre do país de até 22 anos que esteja até 10 pontos abaixo do nível do clube (`BET`, em `src/app/world/season-plan.ts`). De quem não acha clube aos 21 ou 22 anos e está abaixo da média do mundo, 80% param; o resto tenta mais um ano.

Medido em `bench/graduates-lab.ts`, três sementes, cerca de 1.100 formados por versão, sem partidas nem mercado: com clube, de 8% para 11%; parados sem clube, de 60% para 15%; fim de carreira, de 33% para 73%. Em 20 viradas com duas sementes, a média do profissional subiu 0,2 a 0,3 ponto. Em mundos jogados com partidas e mercado (três sementes, segunda temporada), os atletas de 20 anos que terminam o ano sem clube caíram de 79 para 27, e a evolução média da idade subiu de -0,05 para 0,42 ponto. **Fraco:** quem encerra a carreira some do jogo, sem outra função.

## Centro de treinamento

Cada clube tem um centro com campos para a base (`academy.training_ground`, migração 0103; regras em `src/modules/academy/ground.ts`). Cada campo soma 0,75% à evolução semanal das equipes de base, até o oitavo; cinco, a média do mundo, é o neutro. De 1 a 8 campos, o efeito vai de menos 3% a mais 2,25%. Os números são supostos.

- **Dado real, só onde há fonte:** nome, cidade, ano e campos vêm de `training-centres.json`. No mundo real, 96 clubes têm o nome do centro e 41 o número de campos. Nos outros o jogo supõe os campos pelo tamanho do clube e marca `estimated`. Campo só do profissional não conta para a base.
- **Obra:** `POST /v1/clubs/{clubId}/academy/pitches` encomenda mais um campo, um por vez: 120 dias, por 40% do gasto usual da base num ano, até oito. Não constrói quem está em acordo de dívida ou sem caixa.
- **Clube da IA:** em 31/12, constrói um campo se tem menos do que quer (o usual do seu tamanho, mais dois para formador e investidor, mais um para vendedor, comprador e tradicional) e se, depois de pagar, ainda guarda um quarto da receita do ano em caixa. No mundo de clubes verdadeiros, a média vai de 4,8 para 5,2 campos em três anos e para aí.
- **Falta:** manutenção dos campos, centro do profissional com efeito e tela.

## Empréstimo

O clube de uma pessoa empresta um atleta de 18 anos ou mais, da base ou do profissional, a um clube da IA do mesmo país, para jogar no profissional dele (`src/app/loans.ts`). Vale do dia seguinte até 30 de dezembro: a virada já o encontra em casa, com o contrato de antes.

- **Quem aceita:** o clube só o recebe se ele entra no melhor time (titular) ou no segundo (rodízio), pela mesma conta que escala os clubes da IA. Goleiro, só como titular.
- **Dinheiro:** quem recebe paga o que costuma pagar por aquele nível. O resto do salário até o fim do acordo o dono paga no dia, de uma vez.
- **Volta antecipada:** depois de 30 dias, com a janela aberta. O que foi pago adiantado não volta.
- **Não sai:** lesionado, quem deixaria a equipe abaixo do mínimo, com a janela fechada ou a menos de 60 dias do fim do ano. Emprestado não é vendido, renovado nem dispensado.
- No banco são três contratos seguidos (dono, quem recebeu, dono) e o acordo em `transfers.loan`.

Medido em `bench/loans-lab.ts`, com o motor de teste e campeonato curto, cinco garotos do sub-20 em cada um de dois mundos: emprestados jogaram 828 e 504 minutos, contra 468 e 432 dos mesmos garotos em casa, e evoluíram 0,62 e 0,72 ponto contra 0,52 e 0,70. O ganho é pequeno porque a temporada ali tem uns dez jogos. Só no modelo de evolução, aos 18 anos, 38 jogos no ano rendem 1,43 ponto e nenhum jogo, 0,95. Minuto no profissional vale o mesmo que minuto na base: não há ganho por nível do adversário.

**Entre clubes da IA** (`lendingDay`, em `src/app/world/lending.ts`): às quartas-feiras, com a janela aberta, cada clube oferece quem tem de 18 a 22 anos e não entraria nem no segundo time do próprio profissional. Só vai para clube do mesmo país, de reputação igual ou menor, onde seria titular; entre esses, o de maior reputação. O terceiro goleiro do profissional não sai. No máximo um por semana, dois fora e dois recebidos por clube. Volta em 31 de dezembro, como os demais. Atleta não é emprestado a clube de pessoa.

Medido em `bench/ai-loans-lab.ts`, com o motor de teste e três mundos iguais com e sem a regra: os mesmos 85 atletas jogaram em média 1.366, 1.353 e 1.379 minutos emprestados, contra 1.409, 1.266 e 1.404 sem a regra, e evoluíram 0,68, 0,56 e 0,66 ponto contra 0,67, 0,53 e 0,64. O ganho é muito pequeno: em casa já jogavam no sub-20, e o que muda é jogar entre profissionais. No mundo de clubes verdadeiros, as duas primeiras quartas-feiras de janela fizeram 125 e 45 empréstimos, em 2,6 s e 2,2 s; nenhum foi para clube de reputação maior e 5 eram goleiros. Antes dessas duas travas eram 258 empréstimos, 31 para clube maior e 101 goleiros.

**Pedido a uma pessoa:** na mesma quarta-feira e pelas mesmas regras, um clube da IA pede um atleta ao clube de uma pessoa (`transfers.loan_request`). No máximo um pedido novo por semana e dois à espera; ela responde até a terça seguinte, e ninguém pede o mesmo atleta de novo por 28 dias. Os pedidos vêm em `getClubLoans`, com a conta do dia: aceitar é `lendPlayer`, recusar é `declineLoan`. O pedido some da lista se já não dá para aceitar (atleta lesionado, vendido ou emprestado, janela fechada, clube sem lugar para ele).

**Contrato acabando:** o clube de uma pessoa só empresta quem tem contrato para o ano seguinte (`loan_refused`, `contract_ending`), porque ele volta na véspera da virada, sem dia para renovar. Quem recebe vê o dono em `loanedFrom` (`getClubContracts`) e não renova, dispensa nem muda o atleta de equipe.

**Notícia:** cada empréstimo combinado no profissional vira notícia pública no mesmo dia (código `loan`, migração 0105), sem dizer a divisão do salário. O pedido não vira notícia: só o clube que o recebeu o vê.

**Pegar emprestado:** `getLoanMarket` mostra quem os clubes da IA do país emprestariam hoje ao clube de uma pessoa, e `borrowPlayer` fecha o acordo. Valem as regras dos empréstimos entre clubes da IA (sobra no dono, dono de reputação igual ou maior, titular em quem recebe, no máximo dois recebidos). O dono recusa se um clube da IA com reputação mais de 5 pontos acima também o escalaria. O nível vem na faixa que os observadores enxergam. No mundo real de 10/01/2027: Ceará 49 oferecidos, Avaí 21, Maringá 4, Brasiliense 3; Palmeiras nenhum; em até 0,9 s. Os números são escolha nossa, não medida de clubes reais.

**Entre duas pessoas** (migração 0106): `getLoanMarket` traz em `askable` os atletas de clubes de outras pessoas do país que dá para pedir (18 anos ou mais, sem lesão, contrato além do ano, com lugar no profissional de quem pede), e em `asked` os pedidos à espera ou recusados. `askLoan` grava o pedido; nada muda até o dono aceitar (`lendPlayer`) ou recusar (`declineLoan`), em até seis dias. Sem o pedido, ninguém manda atleta para o clube de outra pessoa. Na resposta, caixa, folha e vagas de quem pediu são conferidos de novo. No máximo quatro pedidos à espera por clube, um por atleta, e quem foi recusado não pede o mesmo por 28 dias. Pedido de pessoa não conta no limite de pedidos da IA. O dono não propõe o empréstimo: só responde. Os números são escolha nossa.

**Falta:** empréstimo entre pessoas, ao exterior e com opção de compra.

## Campeonatos de base

Toda divisão cujos clubes têm base tem liga sub-20, sub-17 e sub-15 em pontos corridos, e cada categoria tem a sua copa nacional, com todos esses clubes. No mundo real, são as bases das Séries A e B do Brasil; as Séries C e D e os clubes de fora não têm base no jogo.

- Ninguém sobe nem cai pela tabela da base: na virada, ela vai para a divisão do profissional do clube. Se faltar vaga, porque subiu um clube sem base, as ligas se enchem de cima para baixo e ninguém fica de fora.
- As copas de base não pagam prêmio nem mexem na reputação. O título sai na imprensa e no histórico do clube, contado à parte.
- Os nomes e o formato são do jogo, não os dos torneios reais.

Medido em `bench/youth-lab.ts`, um país de duas divisões de oito clubes, um ano com o motor de teste:

| Minutos por atleta no ano | Antes | Agora |
|---|---|---|
| Primeira divisão, sub-20 e sub-17 | 867 e 774 | 990 e 864 |
| Segunda divisão, sub-20 e sub-17 | 46 e 1 | 958 e 893 |

O mundo real passa de 7.646 para 8.422 jogos marcados na fundação, 10% a mais, e o ano do teste, de 18 para 25 segundos.

**Falta:** regulamentos próprios da base, torneios entre países. Um universo criado antes disto ganha as copas na virada, mas não a liga de base da segunda divisão.

## Sub-15

Garotos que fazem 15 no ano, todos inventados também no mundo real, em jogos de dois tempos de 35 minutos. Quem completa 16 no ano novo sobe ao sub-17 na virada, se tem nível; a nova geração entra no sub-15, e o sub-17 só completa vagas com quem tem 16. Peneira: até 15 anos, o garoto assina no sub-15. O conselho manda subir quem tem 15 e já está acima do meio do sub-17. Ninguém do sub-15 é negociado nem emprestado.

É opcional na configuração (`squads.men_u15`): um universo criado antes dele segue sem sub-15, com garotos de 15 e 16 anos entrando no sub-17.

- **Custo:** o universo padrão vai de 10.752 para 13.776 atletas, o mundo real ganha 720 garotos e 768 jogos por ano, e o ano de `bench/youth-lab.ts` vai de 22 para 27 segundos.
- **Efeito em 20 viradas** (`bench/generations-lab.ts`, três sementes, sem partidas): a média do profissional sobe 0,8 ponto, e os cinco melhores ficam em 79,2 contra 79,8. As gerações não mudam de patamar.

## Treino e condição

- Cada equipe tem um plano semanal: foco (equilibrado, físico, técnico, tático ou goleiros) e intensidade de 0 a 100. Mudança vale a partir da semana seguinte.
- O cansaço sobe com jogo e treino e baixa toda noite, de 18% a 34%: mais fôlego recupera antes, e a idade pesa a partir dos 28. Quem só treina em intensidade 50 fica perto de 94%; depois de 90 minutos, um atleta comum volta a uns 90% em uma semana. Os valores são **supostos**. Atleta cansado perde posição na escalação da IA e entra em campo com menos fôlego.
- **Plano individual** (`academy.athlete_plan`), do dia seguinte em diante, em qualquer equipe: carga automática, descanso, leve, normal ou extra, e um foco próprio. Descansar recupera mais e evolui menos; treinar mais cansa e aumenta o risco. Na automática, a comissão alivia quem chega ao dia com cansaço de 30% ou mais, também nos clubes de IA.
- **Risco de lesão** mostrado em quatro níveis, com o motivo: cansaço, idade, histórico ou volta recente. É uma leitura do mesmo modelo que sorteia as lesões, não uma previsão.

## Lesões

O mundo decide, pela carga real do dia; o motor de partidas não simula lesão. Regras em `src/modules/medical`, tabela `medical.injury`.

- Oito tipos e quatro gravidades, de 2 a 260 dias. O risco cresce com carga, cansaço, idade e lesões anteriores.
- A data real de volta (`heals_on`) fica oculta. O clube vê uma previsão, que pode errar.
- Lesionado não treina, perde ritmo e o banco recusa sua escalação. Machucou depois de o treinador escalar: entra um substituto.
- **Falta de atletas:** com menos de 14 disponíveis, a equipe chama gente de outras categorias só para aquele dia; com menos de 11, inscreve garotos novos. Com vaga no banco, sobem garotos da base, que só cede quem sobra (time e sete reservas) se também joga no dia. Assim o mundo nunca para.
- **Medido em universos gerados** (`node src/app/world/injury-lab.ts --universe <id>`): 26 a 31 lesões por 1.000 h de jogo, 3,4 a 3,8 por 1.000 h de treino e 5% a 7% do elenco fora. As taxas são **supostas**, ordens de grandeza plausíveis sem estudo citado. A medida confirma a calibração, não o realismo.

## Virada de temporada

No dia 31/12 (`src/app/world/season.ts`): aposentadorias, renovações, promoções entre categorias, contratação de atletas livres, elencos mínimos e uma nova geração de 14 ou 15 anos completos, do país do clube. Ninguém entra num clube antes de completar 14 anos, nem no primeiro dia do mundo, e o teto da bolsa de quem tem menos de 16 vale também aqui. Cada decisão fica em `contracts.season_decision`, com o motivo.

**Nível da nova geração.** O ganho da evolução diminui perto de 100. Com a mesma distância do profissional em todo clube, os jovens dos clubes fortes paravam até 10 pontos abaixo dele, os clubes ficavam parecidos e os craques sumiam. Agora a distância encurta nos clubes acima de 60, e 8% dos jovens, em qualquer clube, nascem de 8 a 20 pontos acima da safra. Medido em 20 viradas com 16 clubes e 4 sementes, sem partidas nem mercado (`backend/bench/generations-lab.ts`):

| Depois de 20 temporadas | Começo | Antes | Agora |
|---|---|---|---|
| Cinco melhores atletas | 79 a 81 | 72 a 74 | 78 a 81 |
| Desvio entre atletas | 7,9 a 9,1 | 5,2 a 5,4 | 6,4 a 7,1 |
| Desvio entre clubes | 5,8 a 6,9 | 3,1 a 3,5 | 4,6 a 5,3 |

"Começo" e "Antes" têm 3 sementes. A média dos profissionais sobe de 2 a 3 pontos em 20 temporadas; antes subia até 1. Falta repetir com partidas e mercado reais: clubes mais diferentes podem concentrar ainda mais os títulos.

**No clube de uma pessoa** é ela quem renova, dispensa e move atletas entre as equipes durante o ano, com idade e tamanho do elenco conferidos. `GET /v1/clubs/{clubId}/season-preview` mostra o que a virada faria com o elenco de hoje. O que ela não decidir, o jogo resolve renovando por um ano só o mínimo para jogar.

## Proteção de menores

Os atletas da base são inventados, mesmo nos clubes reais. O banco impõe:

- ninguém com menos de 16 anos é negociado;
- com 16 ou 17, só entre clubes do mesmo país e com contrato de até três anos. Vale também para atleta livre.

São regras do jogo, inspiradas na proteção de menores, sem conferência com um regulamento real. Nenhum mecanismo de compra aleatória envolverá atletas da base.

## O que falta para a etapa 36

Motivação com efeito no mundo, instalações, telas integradas e muitas gerações medidas com o motor real.

## Peneira dos clubes do computador e alcance dos observadores

Cada clube da IA faz uma peneira por ano, numa segunda entre março e maio, se o caixa tem quatro vezes o preço. Leva no máximo um garoto, o de melhor estimativa, se o nível visto não fica abaixo do meio da categoria; ele ocupa a vaga que a nova geração daria a outro. Medido em `bench/seasons.ts` (um país, 8 clubes, motor real), 6 temporadas, antes e depois: nível médio 49,4 e 49,7, p95 69,0 e 69,0, caixa 0,32 e 0,34 da receita.

A pessoa escolhe até onde os observadores procuram (`reach`, migração 0107): local (8 garotos, erro 25% maior, 60% do preço), regional (12, o usual) ou nacional (16, erro 25% menor, o dobro do preço). Não há regiões geográficas no jogo, e estrangeiro menor de 18 não vem: o alcance é isso. Os números são escolha nossa.


## Clube sem equipe de base

Clube que só tem o profissional (no mundo real do jogo, as Séries C e D e quem está fora da pirâmide: 1.308 de 1.348 no mundo padrão) não paga "Categorias de base", não recebe oferta de coordenador da base e não encomenda campo da base. Antes pagava 6% da receita de referência por nada. Dar base e peneira a esses clubes é etapa à parte: pede atletas e campeonatos novos.

## Quem empresta a uma pessoa

Qualquer clube da IA do país, maior ou menor. Entram os garotos que sobram (até 22 anos, os 4 melhores) e, à parte, até 2 reservas de 23 a 31 anos. O clube menor que o do dono só leva quem seria titular; o maior leva também quem entraria no rodízio. O dono ainda prefere um clube bem maior que o da pessoa, se ele escalaria o atleta. Medido no mundo real no dia inicial, antes e depois: Flamengo 0 e 16 nomes, Palmeiras 0 e 15, Vitória 0 e 53, Figueirense (C) 6 e 13, CSA (D) 10 e 47. A tela mostra até 40.

## Quem assume um clube sem base

O jogo oferece criar a base, com o custo por ano antes de confirmar. A pessoa aceita agora, depois ou nunca; nada é cobrado enquanto não aceita. Aceitando, o clube ganha um sub-20 com 18 garotos inventados de 16 a 19 anos, do país e no nível do clube, paga um quarto da despesa usual da base mais os salários e tem peneira local. Clubes da IA continuam sem.

Dá para fechar depois: os garotos saem sem multa e a despesa para. Com jogo marcado ou emprestado em curso, só depois dele. Reabrir, só no ano seguinte. Quem larga o clube fecha a base junto, se der.

O sub-20 novo não joga na temporada em que nasce, porque os campeonatos dela já foram sorteados em janeiro. Entra na copa nacional sub-20 da temporada seguinte, onde o país a tem. Não entra na liga sub-20, que tem número fixo de vagas, preenchidas pela divisão do profissional. Não existe estadual sub-20 no jogo.

Conferido no mundo real com o motor de teste: o sub-20 aberto pelo Trem em fevereiro de 2027 estava na Copa Sub-20 do Brasil de 2028. Custo para o Trem na oferta: 395 mil por ano (151 mil de salários e 244 mil da estrutura).

**Amistosos da primeira temporada.** O sub-20 recém-criado não tem campeonato até o ano seguinte, então ao criar a base o jogo marca até 6 amistosos, um a cada 35 dias até 30 de novembro, contra sub-20 de clubes do computador do mesmo país, os de reputação mais próxima. Não têm bilheteria, os minutos contam na evolução e os placares vêm em `friendlies` (getAcademy). Fechar a base desmarca os que ainda não foram abertos.

## Boletim do emprestado

`getClubLoans` entrega, para cada atleta emprestado:

- `months`: um boletim por mês no clube que o recebeu (o atual é parcial): jogos do time, partidas em que atuou, como titular, minutos, nota média (nula quando não há nota), nível no fim do mês e quanto mudou.
- `warning`: `not_playing` (nenhum minuto nos últimos 4 jogos do time) ou `playing_little` (menos de um quarto deles). Só com 3 jogos ou mais; lesionado não recebe aviso. Quem joga, mas depois de 180 dias fora, com até 23 anos, não subiu de nível, recebe `not_improving`.
- `recall`: se dá para chamar de volta hoje e, se não, o motivo (`too_soon`, `window_closed`, `squad_limit`). Regra: 30 dias depois da saída, com janela aberta e vaga na categoria. Não há multa: `forfeitCents` é o que o dono pagou adiantado pelos dias que faltam e não volta, e o salário inteiro volta à folha dele (`wageCentsMonth`).

Medir: `bench/loan-report-lab.ts` (boletim, motor real) e `bench/loans-lab.ts` (emprestado contra quem ficou).

O papel da proposta é cumprido: no clube que recebe, quem foi para ser titular e jogou menos de 225 minutos nos últimos 3 jogos da equipe (ou, no rodízio, menos de 45) entra de titular. Vale em liga e amistoso e quando ninguém salvou a escalação.

Vale a pena emprestar? Medido com `bench/loan-growth-lab.ts` (mundo padrão de um país, três sementes, os mesmos 12 atletas emprestados ou não, até 30/11, motor de teste): a evolução segue os minutos. Antes da vez garantida ao titular, 6 jogavam bem menos fora e a média era igual (0,90 fora, 0,88 em casa). Depois, a média fora é de 2040 minutos e +1,04, contra 1778 e +0,86 em casa; quem já era titular no sub-20 ainda joga um pouco menos fora.


## Proposta à família (comprar entre bases)

Pedido da dona do projeto (31/12): "Comprar jogadores entre bases, so pode subir com mais de 16 anos, propostas para familia emprego e etc para trazer jogadores da base pesquise historias reais e aplique".

**O que existe hoje é só o servidor.** A pessoa ainda não consegue fazer a proposta pela tela: `GET /v1/clubs/{clubId}/family-targets` e `POST /v1/clubs/{clubId}/players/{playerId}/family-offer` esperam a tela da frente "Criar as telas de gestão da base e do elenco".

### Caso real em que o pacote se baseia
Conferido com a página aberta. Nenhum atleta do jogo usa dado real: os garotos são todos inventados.

- Emprego a um responsável e mudança da família: a Wikipédia em português diz que Endrick foi para a base do Palmeiras com dez anos, mudou-se para a capital paulista com os pais, e o clube deu ao pai um emprego de auxiliar de limpeza ([Endrick, revisão 73950149](https://pt.wikipedia.org/w/index.php?title=Endrick&oldid=73950149)).

Moradia, escola e plano de saúde como parte da proposta são escolha nossa.

### Regras de idade e de indenização
São escolhas do jogo, inspiradas na Lei Geral do Esporte (14.597/2023, art. 99) e no art. 19 do regulamento de transferências da FIFA. **Os textos oficiais não foram abertos** (a rede deste ambiente não os alcança): antes de apresentar estas regras como as reais, alguém precisa conferi-las na fonte.

- Proposta à família só para 14 e 15 anos; com 16 e 17 vale a transferência comum.
- Ninguém com menos de 16 anos entra no elenco profissional.
- Menor não muda de país.
- O clube que formou recebe indenização: 20 vezes o salário mensal por ano de formação, com teto de 200 vezes.

### Outros valores do jogo (supostos)
- Valor anual de cada item (emprego R$ 24 mil, moradia R$ 18 mil, escola R$ 8 mil, saúde R$ 5 mil), pago de uma vez até os 18.
- Como a família decide, os 14 dias para o dono responder e uma busca por ano de cada clube do computador.

## Faixa de potencial com observação paga

- A faixa observada tem 30 pontos na primeira compra e estreita 5 a cada período de 91 dias, até 10 pontos após quatro períodos. O topo fica 1,5 acima do teto escondido; o piso fica na faixa que o uso normal alcança. A faixa inicial é gravada na primeira compra e não muda depois.
- Preço: R$ 3 mil por período em base própria e R$ 6 mil em outra base, multiplicado de 1 a 4 conforme o nível do garoto acima do esperado para a idade (degraus de R$ 500).
- Mundos criados antes desta regra (teto com `rule = 0`) mantêm o teto antigo. A faixa deles é a que esse teto cumpre, mesmo mais larga que 10 no primeiro ano.
- Escolha do jogo, sem pesquisa real: tudo acima. Para a prática real, as páginas abertas foram a Wikipédia em inglês sobre o programa de formação da Inglaterra (EPPP, indenização fixa por idade abaixo de 18 anos) e sobre o "scout" (observação contínua e concorrência forte por jovens). Os valores de indenização do jogo não saem daí.

### Testes afrouxados (escolha de 01/01/2027, aprovada pelo coordenador)

- `growth.test.ts`, teto: a diferença entre o uso comum e o melhor cuidado passou de 3 para 2 pontos, porque o teto do garoto agora fica no máximo 4 acima do uso normal (para a faixa observada de 10 pontos se cumprir).
- `growth.test.ts`, adulto que só treina: a folga contra o garoto que só treina saiu (de 0,05 para 0), pelo mesmo motivo: com o teto mais perto, quem não joga sente mais a falta.
- Valores fixos da curva de carreira (`GOLDEN`) atualizados para a regra nova.

### Prêmio do garoto que se destaca (escolha do jogo)
- A indenização segue a regra de 20 vezes o salário por ano, com teto de 200 vezes. Sobre ela soma-se 10% por ponto de nível visto acima de 70, e a observação usada é a mesma que a pessoa lê. Os números são supostos.
- Concorrência (escolha do jogo): um garoto de nível visto 72 ou mais pode receber propostas de dois clubes da IA no ano; 78 ou mais, de três. A lista da pessoa mostra `rivals`, quantos outros clubes já propuseram.
- Ajudas à família que mexem na moral do garoto: **não feitas** nesta entrega.
- Ajuda da família soma à moral do garoto (escolha do jogo): 3 pontos de moral por item em uso (emprego, moradia, escola, saúde), teto de 12. Só vale enquanto o clube que cuida da família é o mesmo, e aparece no total da moral sem mudar o contrato da API.
- Escolha pelo pacote (escolha do jogo): quando mais de um clube da IA propõe ao mesmo garoto no mesmo dia, a família decide primeiro pela proposta de maior pacote (item de necessidade vale o dobro; clube de reputação maior desempata), e o garoto só sai uma vez.
- Proposta da pessoa a um clube da IA fica aberta por 14 dias. Clubes da IA podem cobrir na mesma janela; na data, a família compara os pacotes pela mesma régua e fica com o que aceitar primeiro (do melhor para o pior). Quem perde recebe o motivo `rival`; a proposta vencedora é a de mesmo garoto e data com resultado aceito.
- Enquanto a proposta está aberta, a pessoa vê quantos rivais disputam o garoto (`rivals`) e pode juntar itens ao pacote (`raise`, sem cobrança até a família aceitar). Itens não saem.
