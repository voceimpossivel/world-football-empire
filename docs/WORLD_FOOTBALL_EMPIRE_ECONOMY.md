# Economia

**Existe:** livro contábil por clube, receitas e despesas mensais, dívida, premiação, acordo de dívida, reputação que muda com os resultados, compra, venda, renovação e dispensa de atletas e laboratórios de medição. **Não existe:** inflação, impostos, comissões, comercial, obras, cenário econômico que muda.

## Princípios

- Todo dinheiro tem origem e destino registrados, em partidas dobradas, idempotentes e imutáveis. DRE, balanço e fluxo de caixa são consultas sobre os lançamentos, nunca tabelas paralelas.
- O caixa nunca fica negativo: o banco recusa. O que o clube não consegue pagar vira atraso, na conta `payables`.
- Transferência é soma zero entre clubes: compra e venda entram na mesma transação do banco.
- Equilíbrio vem de regras visíveis, nunca de manipular resultado em campo.

## De onde vem e para onde vai

As regras são funções puras em `src/app/world/economy.ts`, usadas pelo relógio do mundo e pelo laboratório. **Todos os valores são suposições de projeto**, calibradas no laboratório, sem fonte real. Receita de referência é a que se espera de um clube daquela reputação, divisão e país.

| Fonte | Regra |
|---|---|
| Bilheteria | público da partida, limitado pelo estádio; amistoso tem metade do público e do preço; base é gratuita |
| Shows e aluguel do estádio | só em universo real: dono ou administrador recebe por noite de show e 35% da bilheteria de quem joga lá; regras em `docs/ESTADIOS_REAIS.md` |
| Transmissão | 30% da receita de referência da liga: metade igual para todos, metade pela posição |
| Patrocínio | 45% da receita de referência do próprio clube |
| Prêmio de liga | 4% da receita de referência da liga, no fim, maior para quem termina acima |
| Prêmio da copa | 1% da receita de referência dos inscritos; todas as fases somam o mesmo, então cada uma paga ao clube o dobro da anterior; a primeira não paga |
| Venda de atletas | valor da transferência, no dia do acordo |

| Despesa | Regra |
|---|---|
| Folha | contrato por contrato, proporcional aos dias |
| Dispensa | metade dos salários que faltam no contrato; lesionado recebe tudo; nunca menos de um mês. Sai do caixa na hora |
| Estádio | por lugar, mais caro com a reputação; clube que encolheu fecha setores; quem joga de aluguel não paga manutenção e deixa 35% da bilheteria |
| Funcionamento e base | 11,5% e 6% da receita de referência; a base vai de metade ao triplo conforme o investimento escolhido (ver YOUTH_ACADEMY) |
| Juros | 8% ao ano; atraso custa 16%; dívida em acordo, 5% |

- O mês fecha uma vez por universo (`finance.closing`). Sem caixa, o clube toma empréstimo até dever 60% da receita anual; depois disso a conta atrasa e o período fica em `finance.distress`.
- **A copa não criou dinheiro novo em prêmios:** o 1% saiu dos 5% das ligas. Ela trouxe bilheteria (em média 2,3 jogos a mais por equipe por ano), e o funcionamento subiu de 10% para 11,5% para compensar, calibrado com `economy-lab.ts`, com e sem `--no-cup`.
- Folha sugerida: até 70% da receita. A folha inicial fica perto de 59%.
- O tamanho do mercado de cada país é medido uma vez e não muda.

## Mercado

Compra e venda definitivas entre clubes, em duas janelas por ano: 5 a 31 de janeiro e 1 a 31 de julho. No mundo real, os clubes do Brasil seguem as datas da CBF para 2027, de 4 de janeiro a 2 de março e de 19 de julho a 10 de setembro, repetidas todo ano. Vale a janela do país de quem compra: um clube pode vender ao exterior com a sua fechada. As janelas dos vizinhos não foram achadas e ficam com as do jogo. As janelas extras da CBF, só para transferência nacional, ainda não existem. Regras em `src/app/world/market.ts` e `market-rules.ts`.

- Proposta, contraproposta, aceite ou recusa, com 7 dias para responder. O dinheiro muda no dia do acordo; contrato e elenco, no dia seguinte.
- No fechamento, o jogo confere de novo caixa, tamanho mínimo e máximo dos elencos, goleiros e se o comprador não tem contas atrasadas nem acordo de dívida. Um atleta muda de clube no máximo uma vez por janela.
- **Clube com pessoa no comando nunca responde sozinho.** Sem resposta, a proposta vence.
- **Preço com limite para pessoas:** entre dois clubes de pessoas, de 0,4 a 2,5 vezes a avaliação do mercado; comprando da IA, até 6 vezes. Fora disso, `price_out_of_range`, com os limites. O motivo está em SECURITY.
- **Teto de folha para pessoas:** 85% da receita de um ano típico, ou mais se as contas sustentam; em acordo, só o que elas sustentam. Na temporada em que o clube caiu de divisão, o teto é o que ele sustenta com a receita nova, e quem já gasta mais mantém a folha sem aumentar (nunca fica acima do teto comum). Contratos em vigor não mudam. Acima disso, `payroll_limit`. Vale para compra, renovação e contratação de livre.
- **Sigilo:** o comprador vê faixa de nível, não o valor real; o vendedor não vê o salário nem o prazo oferecidos ao atleta.
- A IA só compra para o profissional, atletas de 18 anos ou mais, e decide conforme o perfil do clube.
- **Dívida em dia não impede a IA de comprar:** ela separa 30% do que deve e gasta parte do que sobra. Conta atrasada ou acordo ainda impedem.
- **Na folha, o reforço pesa pela diferença** para o salário de quem ele substitui, que sai por venda ou no fim do contrato.
- **Salário recusado não encerra a conversa da IA:** se o atleta pede até 30% mais e a folha aguenta, o clube paga. O histórico guarda o oferecido e o combinado. A pessoa vê quanto o atleta queria e decide.
- Menores: ver YOUTH_ACADEMY.
- **Quem está em aperto vende mais fácil:** clube da IA em acordo ou com atraso pede 35% menos, e os outros procuram mais quem está em acordo.
- **Fora desta versão:** empréstimo de atleta por clubes da IA (o de pessoas está em YOUTH_ACADEMY), cláusulas, agentes, parcelas e comissões.
- Universo criado antes da migração 0017 não tem janelas e portanto não tem mercado, até alguém chamar `openWindows` para ele. Não há comando para isso.

## Contratos decididos pela pessoa

Regras em `src/app/contracts.ts`; tudo vale a partir do dia seguinte e nada é aceito em 31/12, dia da virada.

- **Renovar:** o atleta responde na hora e, se recusa, diz o que aceitaria. São três propostas por atleta e mês.
- **Dispensar:** a multa é mostrada antes. Se ela subiu desde então, o pedido volta para a pessoa decidir. O elenco não desce do mínimo.
- **Livres:** só com a janela aberta. Quem foi dispensado no ano só volta ao mercado na virada, para dispensa combinada não virar transferência barata.
- **Mover entre equipes** não muda o contrato nem custa nada.
- **Prévia da virada:** mostra quem o jogo renovaria, dispensaria ou promoveria se a pessoa não fizesse mais nada.

## Dívida, reputação e folha

O atraso sem fim dos clubes grandes foi corrigido. A causa: a folha de cada virada perseguia para sempre a de abertura, sem olhar divisão nem dívidas, e o atraso corria a 16% ao ano sem saída. São três regras, iguais para clubes de pessoas e da IA:

1. **Reputação muda com os resultados**, uma vez por ano: posição contra o esperado, títulos, acesso, queda e dívidas. No máximo 6 pontos por ano. A média do país é mantida e a dispersão é corrigida aos poucos: subir é passar à frente de alguém.
2. **A folha da virada acompanha o porte** (reputação e divisão). Quem deve só tem o que as contas sustentam, com piso de 30% da receita. Clube da IA com caixa acima de um quarto da receita anual aumenta a folha, conforme o perfil, até o dobro da de referência, ou até gastar por ano um oitavo do excedente, se isso for mais. Quem está em dia não persegue folha menor que metade da receita, se as contas a sustentam. O clube da IA também escolhe quanto investe na base (ver YOUTH_ACADEMY). Nos clubes da IA, o contrato novo compensa os que seguem em vigor (de 0,7 a 1,35 vez o salário usual), para a folha chegar à pretendida sem esperar anos.
3. **Acordo de dívida.** Seis meses seguidos de atraso acima de um mês de receita viram uma dívida só, a 5% ao ano: 12 meses só de juros e depois 3 a 15 anos de parcelas, com aviso três meses antes.

- **Desconto:** só os juros cobrados durante o aperto e, no caso extremo, o que não cabe em 15 anos. No máximo um a cada dez anos.
- **Custo:** o clube não compra, não toma empréstimo e perde 3 pontos de reputação no ano. Com mais de três parcelas para trás, o acordo se rompe, o que falta volta a ser atraso, o clube perde mais 3 pontos e outro só vem depois de 12 meses.
- Quem vê as finanças do clube recebe a situação, os prazos e o aviso em `GET /v1/clubs/{clubId}/finance`.

**Medido** com `bench/health-lab.ts`, universo de 24 clubes e motor de mentira (placar sorteado):

| | Antes | Depois |
|---|---|---|
| Juros pagos no mundo em 2041, em milhões por ano, 3 sementes | 917 a 1.079 | 3 a 8 |

Em 30 anos houve 33 acordos: 18 cumpridos e 15 rompidos. A média e a dispersão da reputação ficaram estáveis. **Quase metade dos acordos se rompe:** pode ser rigor demais, e falta repetir com o motor real e o universo padrão.

## Medir

| Ferramenta, em `backend/` | O que faz | Cuidado |
|---|---|---|
| `node src/app/world/economy-lab.ts` | muitas temporadas em memória, com as regras do jogo; `--payroll world` é o modo mais próximo do mundo, `--no-cup` tira a copa e `--set regra=valor` testa uma mudança | placar sorteado pela reputação, sem mercado |
| `node bench/market-lab.ts` | universo de 24 clubes no relógio de verdade, com e sem mercado | placar do motor de teste: mede dinheiro e elenco, não futebol |
| `node bench/health-lab.ts` | dívida, acordos e reputação ano a ano, clube a clube, no relógio de verdade | mesmo motor de teste |
| `node bench/seasons.ts --seed=1 --seasons=25 --out=x.json` | temporadas inteiras com relógio, mercado e motor de futebol real; `--countries` e `--clubs` mudam o tamanho, `--full-squads` começa com elencos de 24 e `--real` usa os clubes verdadeiros | cerca de 45 min por 25 temporadas de 16 clubes, um núcleo por universo; precisa de `WFE_MATCH_RUNNER` |
| `node bench/market-cost.ts` | tempo do mercado por dia no universo padrão | só essa parte do dia |
| `node src/app/balance.ts <universo> <ano inicial> <ano final>` | mede um universo ano a ano pelo próprio histórico, só leitura; `compare` mostra a diferença entre dois relatórios | limites dos alarmes são provisórios; só avisam |

**Medido com `market-lab`, 10 temporadas, com e sem mercado, antes do acordo de dívida e da copa:** o talento se espalha mais entre os clubes e a folha sobe de 3 a 8 pontos percentuais da receita. É um universo pequeno e sem o motor real; serve para comparar regras, não para prever o jogo.

### Estádios, shows e aluguel no mundo real

`bench/seasons.ts --real --seed=1 --seasons=5` com o motor de mentira (só o dinheiro vale, os placares não), com e sem os estádios, antes da comissão técnica (0091). Receita em bilhões da moeda do jogo.

| Ano | Receita sem / com | Caixa sobre a receita sem / com | Clubes no vermelho sem / com | Transferências sem / com |
|---|---|---|---|---|
| 2027 | 54,4 / 55,5 | 24,8% / 25,5% | 69 / 49 | 249 / 283 |
| 2028 | 54,3 / 55,5 | 27,8% / 29,2% | 71 / 61 | 196 / 254 |
| 2029 | 53,9 / 55,1 | 29,9% / 32,4% | 84 / 56 | 289 / 359 |
| 2030 | 53,8 / 54,9 | 34,7% / 36,6% | 60 / 36 | 309 / 410 |
| 2031 | 53,8 / 54,9 | 37,6% / 40,5% | 39 / 32 | 377 / 467 |

A receita sobe 2% e menos clubes ficam no vermelho. O caixa parado, que já crescia, cresce um pouco mais: 3 pontos a mais em cinco anos. Foi uma semente só, com as 14 primeiras ligas da Europa e sem as dez seguintes.

Com a casa de mais 220 clubes, uma temporada medida do mesmo jeito (2027, `dc5df7a` contra `27afbef`): receita de 68,2 para 68,4 bilhões, caixa de 25,5% para 25,8% da receita e clubes no vermelho de 76 para 70. Diferença pequena, de uma semente só.

Com obras no estádio, duas temporadas em dois mundos reais de 1.349 clubes (sementes 1 e 2, placares do motor falso, `9f58c103` sem obras contra `58f4bb92` com obras):

| Semente | Ano | Versão | Receita (bi) | Caixa/receita | Clubes no vermelho | Transferências |
|---|---|---|---|---|---|---|
| 1 | 2027 | sem / com | 83,2 / 83,2 | 28,7% / 28,6% | 23 / 23 | 773 / 772 |
| 1 | 2028 | sem / com | 83,5 / 83,6 | 31,6% / 31,4% | 53 / 50 | 843 / 875 |
| 2 | 2027 | sem / com | 82,8 / 82,8 | 28,7% / 28,6% | 26 / 26 | 815 / 815 |
| 2 | 2028 | sem / com | 83,2 / 83,2 | 31,7% / 31,3% | 64 / 68 | 845 / 844 |

O vermelho desce 3 numa semente e sobe 4 na outra: nenhuma direção clara com duas sementes. Os clubes no vermelho mais que dobram do primeiro para o segundo ano com e sem obras, então isso não vem daqui: ver "O corte antes do atraso". As obras são raras: até novembro de 2028, na semente 2, só Palmeiras, Arsenal, Barcelona e Tottenham construíram, 19.200 lugares por 322 milhões. A primeira versão também limitava a bilheteria ao tamanho da torcida: tirava receita de 223 clubes, 93 deles em mais de 5%, e foi descartada.

### 25 temporadas com o motor real

Regras do `main` em `da18c51`, 14.448 partidas, nenhum universo parou. Dados em `docs/load/temporadas-25-da18c51.json`; a primeira medição, com regras anteriores, em `temporadas-25.json`. A, B e C têm 2 países e divisões de 4 clubes; D tem 1 país e divisões de 8. Todos têm 16 clubes.

| Do 1º ao 25º ano | A | B | C | D |
|---|---|---|---|---|
| Caixa de todos os clubes, em % da receita do ano | 15 → 110 | 21 → 113 | 19 → 107 | 22 → 141 |
| Melhor atleta do mundo | 96 → 86 | 91 → 81 | 92 → 90 | 86 → 82 |
| Corte dos 5% melhores | 72 → 67 | 72,5 → 69 | 72 → 69 | 72 → 68 |
| Títulos do maior campeão de cada primeira divisão, em 25 | 23 e 23 | 12 e 23 | 19 e 23 | 19 |

- **O caixa cresce e depois para.** Do 3º ao 16º ano sobram de 2% a 17% da receita por ano; do 19º em diante, a sobra fica entre -4% e 4%. O dinheiro não se concentra: a desigualdade de caixa cai.
  - Por que cresce: a folha cai de 66% a 69% da receita para 52% a 57% no 5º ano e só volta ao nível inicial entre o 17º e o 21º.
  - Por que para alto: o clube só gasta o caixa acima de meio ano de receita, e aos poucos (`ambitionReserve` e `AMBITION`).
- **Os craques não são repostos.** Atletas de 23 a 30 anos com nível 80 ou mais eram de 5 a 10 por universo no 1º ano; do 9º em diante, são de 0 a 5. A média cai de 1 a 2 pontos, e a variação entre eles (desvio padrão), de 8,5 a 9,9 para 6,6 a 8,6. Consulta feita no banco ano sim, ano não, até o 17º ou o 21º ano; não está no JSON.
  - Causa provável, lida no código e ainda sem teste isolado: em `growth.ts`, o ganho é proporcional ao que falta para 100, então quem já é bom evolui menos e as gerações se aproximam. O nível dos jovens foi calibrado pela média do profissional, não pelos melhores.
- **Um clube domina, e não é só pelo tamanho da divisão:** com 8 clubes, o maior campeão ainda leva 19 de 25.
- **Cuidado:** são quatro universos pequenos. Servem para achar tendência, não para prever o universo padrão de 168 clubes.

### Depois da correção dos craques

Medido em `c420085` (PR 18), com as mesmas sementes e o mesmo motor. Dados em `docs/load/temporadas-25-c420085.json`.

| No 25º ano, antes → depois | A | B | C | D |
|---|---|---|---|---|
| Melhor atleta do mundo | 86 → 90 | 81 → 88 | 90 → 91 | 82 → 95 |
| Corte dos 5% melhores (72 a 72,5 no 1º ano) | 67 → 71 | 69 → 72 | 69 → 75 | 68 → 71 |
| Caixa de todos os clubes, em % da receita do ano | 110 → 96 | 113 → 112 | 107 → 93 | 141 → 131 |
| Títulos do maior campeão de cada primeira divisão, em 25 | 23 e 23 → 16 e 23 | 12 e 23 → 11 e 23 | 19 e 23 → 24 e 20 | 19 → 18 |

- **Os craques voltam.** Atletas de 23 a 30 anos com nível 80 ou mais: de 5 a 10 no 1º ano e de 7 a 11 no 25º. Entre o 9º e o 13º ano há um vale, de 0 a 6: a base que nasce com o mundo não tem os jovens acima da safra. Em C, o corte dos 5% melhores passou do inicial e ainda subia; só 50 temporadas dizem se para.
- **O caixa quase não muda, e a folha cai do mesmo jeito.** Perder craques não era a causa.
- **Também não é efeito do elenco pequeno do teste.** Com elencos iniciais de 24, em A, B e C, a folha cai mais devagar, até 51% a 59% da receita, e o caixa chega a 87%, 75% e 70% no 12º ano; com 18, chega a 87%, 99% e 61%.
- **O que se sabe da queda:** em D, o peso salarial do elenco sobe 19% até o 5º ano, e o que se paga por unidade de peso cai 27%. Falta explicar por que os contratos novos saem tão abaixo da folha de referência.

### Depois da correção do caixa parado

Medido em `d923bde`, com as mesmas sementes e o mesmo motor. Dados em `docs/load/temporadas-25-d923bde.json`.

| Em 25 anos, antes → depois | A | B | C | D |
|---|---|---|---|---|
| Caixa de todos os clubes no 25º ano, em % da receita do ano | 96 → 39 | 112 → 36 | 93 → 34 | 131 → 47 |
| Maior valor em qualquer ano | 98 → 45 | 112 → 48 | 93 → 42 | 131 → 54 |
| Menor folha em qualquer ano, em % da receita | 51 → 58 | 55 → 60 | 56 → 59 | 56 → 57 |
| Transferências pagas, em 25 anos | 335 → 115 | 270 → 122 | 224 → 95 | 329 → 98 |

- **Eram três causas:**
  1. **Defeito no acordo de dívida.** Quem adiantava parcelas ficava à frente do prazo, a parcela seguinte saía negativa e devolvia o dinheiro ao caixa. A dívida quase não andava, e o clube seguia anos em aperto, com a folha cortada e o caixa cheio.
  2. **Contratos novos ignoravam os antigos.** Um elenco com contratos baratos em vigor deixava a folha abaixo da pretendida até eles vencerem.
  3. **Clube rico gastava pouco do que sobrava.** A reserva era de meio ano de receita, e o gasto do excedente, de 8% a 35% por ano. Agora são um quarto de ano e 24% a 100%.
- **Efeito ruim: o mercado encolheu para menos da metade.** Com a folha perto do limite, sobra menos espaço para contratar. É o próximo ajuste.
- **Os títulos quase não se espalharam:** em A, B e C, com divisões de 4 clubes, o maior campeão segue com 12 a 24 dos 25. Em D, com 8 clubes, caiu de 18 para 10, com 5 campeões. É um mundo só: não prova que o dinheiro era a causa.

### Títulos com o motor 0.6.0

O domínio de um clube vinha do motor: a diferença de qualidade entre os times pesava demais. O motor 0.6.0 (PR 42) corrigiu. Mundos de teste em `docs/load/temporadas-motor-0.6.0.json`; antes é a tabela de cima, com o motor 0.4.0 e a mesma correção do caixa.

| Títulos por clube, em ordem | Temporadas | Antes | Depois |
|---|---|---|---|
| A, primeiro país (4 clubes na divisão) | 25 | 14, 7, 4 | 12, 6, 2, 2, 2, 1 |
| A, segundo país (4 clubes na divisão) | 25 | 17, 8 | 7, 4, 4, 4, 4, 2 |
| D (8 clubes na divisão) | 13 | 5, 4, 2, 1, 1 | 5, 4, 2, 2 |

- Em A os campeões dobram ou triplicam. Em D quase nada muda, e uma terceira semente com 8 clubes deu 6 campeões em 10 anos: divisões e amostras pequenas variam muito.
- Referência: de 2003 a 2026 o Brasileirão teve 9 campeões, e o maior deles venceu 5 vezes.

**Clubes reais do Brasil, temporada 2027, uma semente:**

| Série A | Motor de regras 3 | Motor 0.6.0 | Brasileirão de 2025 |
|---|---|---|---|
| Pontos do campeão e do último | 102 e 12 | 71 e 31 | 79 e 17 |
| Desvio padrão dos pontos | 23,1 | 12,1 | 14,3 |
| Gols por partida | 5,05 | 2,58 | sem fonte lida |
| Empates | 11% | 26% | sem fonte lida |

Nas Séries B, C e D saíram 2,15, 1,93 e 2,02 gols por partida. Em 2028, no mesmo mundo, a Série A teve 2,29 gols por partida, 26% de empates, Palmeiras campeão de novo com 75 pontos e o último com 30; a B teve 2,31 gols, a C 1,97 e a D 2,02. Dois títulos do mesmo clube em dois anos não dizem como ficam os títulos no longo prazo.

### Ajuste do mercado

As três regras acima (dívida em dia, diferença na folha e salário melhorado), em 10 temporadas de 24 clubes com o motor falso dos testes, três sementes:

| Em 10 anos, antes → depois | 1 | 2 | 3 | Soma |
|---|---|---|---|---|
| Transferências pagas | 129 → 126 | 104 → 159 | 102 → 109 | 335 → 394 |
| Recusas do atleta por salário | 51 → 33 | 42 → 20 | 38 → 20 | 131 → 73 |
| Caixa no 10º ano, em % da receita | 40 → 45 | 41 → 44 | 37 → 44 | |

O ganho é pequeno (18%) e varia muito entre as sementes; não desfaz a queda da correção do caixa. As compras somam de 1% a 7% da receita dos clubes. Na Série A real de 2025, a venda de atletas foi 26% da receita, mas boa parte vai para o exterior, e aqui ainda faltam os clubes ricos de fora.

### O atleta sem contrato também escolhe

Achado do teste geral: na virada do ano, titulares sem contrato saíam de clubes grandes para clubes minúsculos, por uma fração do salário. Eram os clubes que escolhiam, um por vez, e ninguém recusava. Agora, em `planSeason` (`CHOICE`):

- os atletas livres escolhem primeiro, do melhor ao pior, e cada um vai para o maior clube que ele melhora e que tem vaga e folha;
- ele recusa clube cujo nível fica mais de 4 pontos abaixo do seu, a não ser que seja do porte do clube que deixou, e salário menor que 20% do anterior;
- quem está acima da média do mundo e sobrou baixa a exigência uma vez: até 8 pontos, 30% do salário usual e até duas vagas além do elenco pretendido;
- depois de uma temporada inteira parado, aceita qualquer clube e salário;
- para completar o elenco mínimo, o clube procura antes quem aceita ir; só sem mais ninguém fica com quem não queria;
- quem ainda está acima da média do mundo e ficou sem clube quase sempre espera uma proposta (10% param, eram 35%).

Medido com a mesma fotografia do mundo real em 31/12/2027 (criada sem jogar o ano), três sementes da virada, profissionais que trocaram de clube sem taxa:

| Antes → depois | 1 | 2 | 3 |
|---|---|---|---|
| Trocaram de clube | 313 → 436 | 312 → 432 | 323 → 431 |
| Nível mais de 10 pontos acima do clube novo | 30 → 0 | 35 → 0 | 27 → 0 |
| De reputação 60 ou mais para menos de 45 | 33 → 21 | 28 → 19 | 30 → 19 |
| Queda de 20 pontos ou mais de reputação | 114 → 100 | 102 → 107 | 102 → 103 |
| Nível 60 ou mais, menos de 33 anos, sem clube em janeiro | 6 → 0 | 13 → 0 | 12 → 0 |
| Os mesmos, sem clube ou que pararam | 14 → 3 | 23 → 3 | 18 → 2 |

Quem ainda desce muito é reserva: o nível dele já era o do clube menor. A quantidade de quedas de 20 pontos não mudou. Em 20 viradas de cinco universos pequenos, a diferença de nível entre clubes ficou igual (desvio médio de 5,16 antes e depois). Uma versão com queda de até 8 pontos e três vagas extras já na primeira rodada baixava para 4,74 e foi descartada. Outra, sem a segunda rodada e sem olhar o clube anterior, deixava craques acima de 70 sem time em um mundo já jogado; o teste geral achou isso.

### Clubes da IA contratam livres durante o ano

Antes só uma pessoa contratava quem estava sem clube; para a IA, o livre de janeiro ficava parado até a virada seguinte. Agora, nos dias de janela em que o clube procura alguém (`marketDay`), ele olha primeiro os livres acima da média dos profissionais (`pickFree`): mesma régua de interesse das compras, sem taxa, com a folha como limite e a mesma resposta do atleta que uma pessoa recebe. Clube em acordo de dívida ou com conta em atraso não contrata, e quem chega livre não troca de clube outra vez na mesma janela.

5 temporadas de 24 clubes com o motor falso dos testes (`bench/market-lab.ts`), três sementes:

| Em 5 anos, antes → depois | 11 | 12 | 13 | Soma |
|---|---|---|---|---|
| Livres acima da média que passaram o ano parados | 7 → 3 | 24 → 11 | 24 → 8 | 55 → 22 |
| Livres contratados nas janelas | 0 → 15 | 0 → 11 | 0 → 25 | 0 → 51 |
| Transferências pagas | 54 → 45 | 43 → 42 | 42 → 39 | 139 → 126 |

As compras pagas caem um pouco, porque parte das vagas passa a ser de livres. Com todos os livres, e não só os acima da média, elas caíam para 33. O nível do quarto mais rico e do mais modesto dos clubes não muda.

**Falta medir:** 50 e 100 temporadas, o universo padrão com o motor real e preço por faixa de qualidade. As metas numéricas só serão definidas depois disso. Inflação (seção 45) ainda não começou: os preços são constantes.

### Veteranos nos elencos
Depois de anos de viradas, os atletas de 34 anos ou mais eram 7,5% dos elencos profissionais. Nas Séries A e B reais de 2027 são de 15,0% a 18,1%: o
piso conta como jovem todo atleta sem data de nascimento publicada, e o teto só olha quem tem data. Três regras somavam o mesmo desconto: a evolução já
baixa o nível com a idade, o clube descontava a idade outra vez ao renovar, e 8 em cada 10 atletas com mais de 32 anos que ficavam sem clube paravam,
por melhores que fossem.

Agora renovar ou assinar com um livre desconta um quinto do que desconta uma compra (`KEEPING`): não há taxa a recuperar. A chance de parar cresce mais
devagar e vai até os 42 anos (goleiros, 45). Quem fica sem clube insiste mais quanto mais novo e melhor for.

Médias de quatro sementes, 24 clubes e 15 viradas, contando da oitava em diante (`bench/ages-lab.ts`), sem partidas nem mercado:

| Idade | Antes | Depois | Séries A e B reais |
|---|---|---|---|
| 34 ou mais | 7,5% | 14,6% | 15,0% a 18,1% |
| 36 ou mais | 1,9% | 5,7% | 7,6% a 9,2% |
| 38 ou mais | 0,5% | 2,0% | 3,2% a 3,8% |

O nível médio não mudou (62,7). Ainda há menos atletas de 36 ou mais do que na vida real. A coluna "Antes" usa três sementes.

### 50 e 100 temporadas
**100 viradas de gerações**, quatro sementes, 24 clubes, sem partidas nem mercado (`bench/generations-lab.ts <semente> 100`): o nível médio dos
profissionais sobe de 60 para 63 nos primeiros 20 anos e fica entre 62,6 e 63,7 até o ano 100. A distância entre clubes (desvio) cai de 6,5 para 4,6 no mesmo começo e
depois não cai mais. O melhor atleta fica entre 78 e 89. Não há inflação de atributos nem falta de renovação.

**50 temporadas de dinheiro e mercado**, três sementes, 24 clubes, placar do motor de mentira (`bench/market-lab.ts --seasons 50 --json`), médias do período:

| Período | Receita | Caixa, sobre a receita | Folha, sobre a receita | Clubes no vermelho | Transferências por ano | Quarto mais forte e mais modesto |
|---|---|---|---|---|---|---|
| 2027 | 1.353 mi | 31% | 74% | 1,7 | 8 | 66,6 e 51,2 |
| 2028 a 2036 | 1.311 mi | 42% | 69% | 1,9 | 11 | 66,4 e 55,4 |
| 2037 a 2046 | 1.282 mi | 56% | 74% | 0,4 | 13 | 66,0 e 57,5 |
| 2047 a 2056 | 1.316 mi | 60% | 76% | 0,7 | 13 | 66,8 e 58,0 |
| 2057 a 2066 | 1.282 mi | 64% | 75% | 0,8 | 11 | 67,0 e 57,6 |
| 2067 a 2076 | 1.267 mi | 71% | 75% | 0,7 | 13 | 66,4 e 57,5 |

A receita não infla e não há quebra em série: 11 alarmes de insolvência em 150 anos somados, quase todos nos primeiros dez. **Em aberto:** o caixa parado ainda cresce
devagar, de 31% para 71% da receita; os clubes modestos se aproximam dos fortes; e há poucas compras, cerca de uma a cada dois anos por clube. Com o motor de mentira,
isto não diz nada sobre títulos.

### Caixa parado nas décadas: causa e correção
No ano 50, três dos 24 clubes de cada mundo guardavam de 36% a 55% de todo o caixa; sem eles, o resto ficava entre 30% e 43% da receita. Eram duas causas:
1. **A IA nunca investia na base**, por mais dinheiro que tivesse: ficava sempre no nível usual.
2. **A folha pretendida só seguia a reputação.** A cota igual da TV não segue: um clube de reputação 5 recebia cerca de 18 milhões por ano, pagava 6 em salários e guardava o resto.

Mesmas sementes e mesmo laboratório, médias do período:

| Período | Caixa, sobre a receita: antes → depois | Folha, sobre a receita | Clubes no vermelho | Transferências por ano |
|---|---|---|---|---|
| 2028 a 2036 | 41% → 32% | 69% → 67% | 1,9 → 1,8 | 11 → 8 |
| 2037 a 2046 | 55% → 40% | 74% → 73% | 0,4 → 0,6 | 13 → 10 |
| 2047 a 2056 | 60% → 40% | 76% → 73% | 0,7 → 0,8 | 13 → 9 |
| 2057 a 2066 | 62% → 41% | 76% → 73% | 0,8 → 0,7 | 11 → 8 |

Só com o investimento na base, o período de 2047 a 2056 ficava em 49%. No fim, os três mais ricos guardam de 31% a 42%. O nível médio de todas as categorias sobe
meio ponto (49,5 para 50,1). **Efeito ruim:** há menos compras ainda. **Em aberto:** a aproximação entre modestos e fortes.

### Procura por reforços
Em um mundo de 42 anos, com a janela aberta, 16 dos 24 clubes não podiam comprar ninguém: 10 por falta de caixa, 6 por folha cheia. Os 8 que podiam tinham
de 75 a 403 atletas que os melhorariam, mas 7 eram conservadores ou endividados, que só procuravam alguém em 5% dos dias de janela. Agora os perfis mais calmos procuram em 12% a 20%
dos dias (`STYLE`, em `market-rules.ts`); comprador e investidor não mudaram. Mesmas três sementes, sobre a correção do caixa:

| Período | Transferências por ano | Caixa, sobre a receita | Clubes no vermelho | Bons atletas parados |
|---|---|---|---|---|
| 2028 a 2036 | 8 → 13 | 32% → 25% | 1,8 → 1,9 | 2,1 → 1,2 |
| 2037 a 2046 | 10 → 15 | 40% → 35% | 0,6 → 0,7 | 0,3 → 0,5 |

São 24 clubes: cada um passa de uma compra a cada dois ou três anos para duas a cada três. Ainda é menos do que na vida real.

### Nove anos com o motor real, depois das correções do caixa e do mercado

`bench/seasons.ts --countries=1 --clubs=12 --full-squads`, sementes 1 a 3, regras do mundo de 30/12/2026 e motor 0.8.0. Três mundos inventados de 24
clubes, 861 partidas por ano em cada. Os oito primeiros anos têm o balanço completo.

| | 2027 | 2030 | 2034 |
|---|---|---|---|
| Caixa parado, sobre a receita do ano | 23% a 29% | 29% a 34% | 32% a 41% |
| Clubes no vermelho, de 24 | 0 a 2 | 0 a 1 | 0 |
| Transferências pagas | 10 a 16 | 9 a 12 | 8 a 25 |

- Nenhum mundo quebrou, e em nenhum ano houve mais de 3 clubes no vermelho.
- **Títulos:** em nove anos, o maior campeão da primeira divisão ganhou 3, 4 e 4.
- **O caixa ainda sobe,** 2 pontos por ano em média. Nas décadas simuladas sem o motor ele para perto de 40%; aqui isso ainda não foi visto.
- Gols por jogo entre 1,87 e 2,25: são clubes médios. Não vale para as ligas reais.

### Um ano inteiro do mundo real: o que o mercado mostrou

Mundo real, semente 7, 1º de janeiro a 31 de dezembro de 2027, motor de verdade, código `abd7d4e4` (antes das correções abaixo): 24.736 partidas, 2,39 gols
por jogo, 42% de vitórias do mandante, 26% de empates, 1,5% com cinco gols ou mais de diferença. Houve 805 transferências, somando 2,4 bilhões, a maior de
36 milhões. Clubes em aperto: nenhum até julho, 19 no fechamento de dezembro e 25 na virada. É uma semente e um ano.

Três coisas não pareciam futebol, e cada uma tinha causa no código:

- **Craque barato.** O preço quase não subia com o nível: um atleta de nível 86 valia menos de um ano do próprio salário. Agora `value()` multiplica por
  `(nível / 60)^5`, e a idade pesa mais depois dos 30.
- **Craque que desce.** Atleta no auge aceitava clube 30 pontos de reputação menor. `drop()` limita a descida de quem se destacaria no comprador; veterano desce mais.
- **Rico que não compra.** Os clubes do topo ficavam sem verba e não tentavam nada. `purse()` dá uma verba por ano para o primeiro reforço.

`bench/window-lab.ts` mede as duas janelas do primeiro ano sem jogar as partidas. Antes é o código do PR 151; depois, com as regras novas:

| Duas janelas, sem partidas | Semente 1, antes | Depois | Semente 7, antes | Depois |
|---|---|---|---|---|
| Transferências | 472 | 1.456 | 506 | 1.450 |
| Total pago, em milhões | 1.106 | 5.096 | 1.201 | 5.261 |
| Compras dos 40 maiores clubes | 10 | 33 | 7 | 32 |
| Vendas para clube 15 ou mais pontos de reputação abaixo | 18% | 4% | 16% | 5% |
| Atletas que saem assim de clube de reputação 85 ou mais | 10 | 2 | 9 | 3 |
| Preço mediano em janeiro, em salários mensais | 12,7 | 38,3 | 12,7 | 39,8 |
| Clubes em aperto no fim | 47 | 15 | 49 | 18 |

O preço de veteranos também caiu (`CURVE`): John Stones, com 33 anos, custava 43 milhões na primeira versão destas regras e agora sai por 11 a 13.

Ainda irreal: as maiores compras são de clubes médios (Sampdoria para Blackburn, 60 milhões), Mario Hermoso, com 32 anos, custa 26 a 27, e o mesmo atleta
às vezes troca de clube nas duas janelas. Serve para comparar, não para prever um ano jogado.

### O corte antes do atraso

A thread dos estádios mediu, em dois mundos reais, 23 e 26 clubes no vermelho no fim de 2027 e de 50 a 68 no fim de 2028, com ou sem obras. A causa: clubes
endividados e em reconstrução abrem gastando em salários de 85% a 95% da receita, e a folha só era cortada na virada de quem **já** tinha contas em atraso.

`payrollTarget` agora trata o clube da IA que gasta mais do que sustenta (`careful`): a folha desce até o que as contas sustentam mais o que o caixa cobre em 12
meses, no máximo 20% por virada (`carefulMonths`, `carefulCut`). Clube de pessoa não muda. Sem o limite de 20%, os elencos perdiam atletas de 25 a 29 anos e o
teste das dez viradas falhava.

`market-lab`, 24 clubes, sementes 11 e 12, soma dos clubes no vermelho no fim de cada ano, de 2028 a 2034 (resultados sorteados, sem o motor):

| | Semente 11 | Semente 12 |
|---|---|---|
| Só com as regras novas do mercado | 17 | 16 |
| Com o corte antecipado | 12 | 12 |

O efeito é de cerca de um quarto, em duas sementes.

No mundo real, a thread dos estádios repetiu 2027 com resultados sorteados. Clubes no vermelho no fim do ano: 7 e 12 (sementes 1 e 2), contra 23 e 26
antes. Só com as regras do mercado, a semente 1 dá os mesmos 7: a queda do primeiro ano vem do mercado e dos elencos, porque o corte só age na virada.
Transferências: de 773 para 1.721 e de 815 para 1.772. Foi antes do último ajuste no preço dos veteranos. **O efeito do corte em 2028 ainda não foi medido.**

## Séries A a D no primeiro ano

Medido em 29/12/2026, um ano do mundo real, semente 7, com o motor falso dos testes (placares sorteados). Clubes em aperto financeiro no fim de 2027:

| Divisão | Clubes | Em aperto |
|---|---|---|
| Série A | 20 | 0 |
| Série B | 20 | 2 |
| Série C | 24 | 1 |
| Série D | 96 | 10 |
| Sem divisão | 38 | 17 |

Sem os estaduais, 11 dos 14 clubes sem divisão terminavam o ano em aperto. Com eles são 17 de 38: a proporção cai, mas eles ainda passam de abril a dezembro pagando folha e estrutura quase sem jogos. Um ano e uma semente não dizem nada sobre o longo prazo das quatro divisões.

Com os nove vizinhos no mundo, o mesmo teste (semente 7, motor de teste, até 31/12/2027) terminou com 8 dos 158 clubes deles em aperto, e com 16 de 38 entre os brasileiros sem divisão. Os prêmios da Libertadores e da Sul-Americana seguem a regra das copas: uma verba pelo tamanho dos inscritos, dividida por fase. Os valores reais não foram usados.

Com os dezessete estaduais (393 clubes, mesmo teste e semente), 30 dos 75 clubes brasileiros sem divisão terminaram 2027 em aperto, contra 6 dos 96 da Série D. A proporção continua perto de 40%: mais estaduais dão jogos até março, mas não mudam o resto do ano.

Com as 14 ligas da Europa (665 clubes, semente 7, motor de teste, até 20/01/2028), 21 dos 272 clubes europeus terminaram em aperto, quatro deles entre os 18 da primeira divisão de Portugal. Todas as ligas acabaram na data, e as 14 temporadas seguintes abriram em junho. É um ano e uma semente: não diz nada sobre o longo prazo.

Com as sete copas nacionais (691 clubes, mesma semente, até o fim de 2027), 22 dos 298 clubes europeus terminaram em aperto, sete deles entre os 26 sem liga no jogo; na primeira divisão de Portugal, nenhum. Todas as copas acabaram na data, as da temporada seguinte abriram com as ligas, e nenhum clube jogou com menos de três dias de descanso. Na Copa do Brasil, as fases 3 e 4 seguem saindo de quatro a dezessete dias depois da data-base, porque dividem fevereiro com os estaduais.

Com os três torneios da Uefa (750 clubes, mesma semente e motor, até o fim de 2027), 28 dos 59 clubes que só jogam a Uefa terminaram em aperto: sem liga, eles recebem de agosto a maio e pagam o ano inteiro. Todos os torneios acabaram, e nenhum clube jogou com menos de três dias de descanso. Os campeões saem de placares sorteados e não dizem nada sobre a força de ninguém.

Com mais dez ligas da Europa (860 clubes, semente 7, motor de teste, até 05/01/2028), 7 dos 142 clubes delas terminaram 2027 em aperto. Todos os campeonatos de 2027 acabaram, os seguintes abriram, e nenhum clube jogou com menos de três dias de descanso. A Copa do Brasil segue com jogos até 20 dias longe da data-base.

Com México, Noruega, Suécia e Coreia do Sul (930 clubes, semente 7, motor de teste, até 05/01/2028), 2 dos 64 clubes delas terminaram 2027 em aperto, os dois da Noruega. Todos os campeonatos de 2027 acabaram, e nenhum clube jogou com menos de três dias de descanso. Um ano e uma semente não dizem nada sobre o longo prazo.

Com as 14 ligas da Europa do Leste, da Ásia, da Austrália e da África (1.144 clubes, semente 7, motor de teste, até 05/01/2028), 22 dos 218 clubes delas terminaram 2027 em aperto, três em cada uma destas: Arábia Saudita, Emirados e África do Sul. Entre os brasileiros sem divisão, são 30 de 75. Os 79 campeonatos de 2027 acabaram, e nenhum clube jogou com menos de três dias de descanso. A maior distância entre a data-base e o jogo foi de 14 dias, na final da Liga Europa.

Com a Major League Soccer e as seleções (1.174 clubes, mesma semente e motor, até 05/01/2028), 2 ou 3 dos 30 clubes da liga terminaram em aperto, conforme a data da medida, e 30 dos 75 brasileiros sem divisão. Os campeonatos de 2027 acabaram, nenhum clube jogou com menos de três dias de descanso, e o maior atraso, de 14 dias, continua na 3ª e na 4ª fase da Copa do Brasil. É uma simulação só, com placar sorteado.

### Abertura do mundo real: o mesmo clube, a mesma situação

O perfil financeiro dos clubes do catálogo (todos menos os das Séries A e B) era sorteado a cada mundo, e a dívida saía dele. O Bayern abria um mundo
devendo 1,01 bilhão e outro devendo 10 milhões. Agora o perfil e a dívida são do clube, com teto de meio ano de receita. O jogo empresta até 0,6
(`RULES.creditLimit`), então ninguém mais abre devendo o que ele próprio não emprestaria.

Folha de abertura sobre a que o clube sustenta, em dois mundos (`financialHealth` no primeiro dia):

| Clube | Antes | Depois |
|---|---|---|
| Aston Villa | 171% e 99% | 109% e 106% |
| Villarreal | 227% e 106% | 77% e 77% |
| Benfica | 141% e 315% | 121% e 120% |
| Everton | 119% e 231% | 137% e 140% |
| Tottenham | 63% e 69% | 72% e 67% |

Entre os 1.272 pares clube e mundo de fora do Brasil, os que abrem acima de 130% caem de 419 para 317. Os que sobravam eram sobretudo clubes sem liga no
jogo, caso da seção seguinte. As Séries A e B ficaram de fora aqui; estão na seção seguinte.

### Dívida das Séries A e B

A dívida de abertura vinha de um sorteio por mundo sobre o perfil: um clube endividado abria devendo de 0,9 a 1,7 ano de receita, acima do que o jogo
empresta (0,6). Agora `openingDebt` usa seis faixas, iguais em todos os mundos, que seguem a ordem noticiada das dívidas (fontes em
`docs/dados-reais/atletas.md`). O tamanho é do jogo: aqui não há os acordos de décadas que sustentam a dívida real.

| Clubes | Dívida de abertura, em anos de receita |
|---|---|
| Atlético Mineiro, Botafogo, Corinthians, São Paulo | 0,50 (teto) |
| Internacional, Santos, Vasco da Gama | 0,40 |
| Cruzeiro, Fluminense, Grêmio, Náutico, Palmeiras, Red Bull Bragantino, Sport | 0,30 |
| Flamengo, Vitória | 0,20 |
| Doze clubes, como Bahia e Fortaleza | 0,10 |
| Oito clubes, como Mirassol e Juventude | 0,02 |

Doze fechamentos de mês sem partidas, sementes 7 e 8. Clubes das Séries A e B em aperto no fim: 7 e 7 antes, 2 e 2 depois (Botafogo e Internacional, que
caíram para a Série B com dívida de Série A). Sem bilheteria nem prêmios, o aperto é maior do que num ano jogado: serve para comparar, não para prever.

### Clubes sem liga no jogo

São 139 no mundo real: 64 de fora (Estrela Vermelha, Slovan Bratislava, Bradford City) e 75 pequenos do Brasil. Recebiam só patrocínio, 45% da receita
usual, e abriam com a folha de quem também tem TV e bilheteria. São dois casos diferentes:

- **Jogam um campeonato nacional que o jogo não mostra.** `unseenLeague` estima a renda dele: cota e prêmio médios para o porte e 17 jogos em casa contra
  times iguais. Entra todo mês, com descrição que diz que é de fora do jogo. Vale para quem não tem divisão em país com menos de quatro divisões no jogo.
- **Não jogam campeonato nacional nenhum.** É o caso do Brasil abaixo da Série D. A folha e a dívida de abertura passam a caber no patrocínio.

Medida: mundo real, semente 7, doze fechamentos de mês seguidos, sem partidas. Faltam, portanto, estaduais, copas, mercado e virada, com e sem a mudança.

| Clubes sem liga no jogo | Em aperto no fim do ano, antes | Depois |
|---|---|---|
| Brasil (75) | 44 | 9 |
| Outros países (64) | 28 | 0 |

É uma semente e um ano. O nível dos atletas dos 75 pequenos não mudou, só o salário: alguns podem sair no mercado por ganharem menos do que outros pagariam.

### O segundo ano e o peso de uma compra (30/12/2026)

Duas temporadas do mundo real (1.349 clubes), com placares sorteados em vez do motor de futebol. "Antes" é o main 9f58c103; "depois" tem elencos de fora mais desiguais (PR 151), mercado e corte da folha (PR 167).

| | Semente 1, antes | depois | Semente 2, antes | depois |
|---|---|---|---|---|
| Clubes no vermelho, fim de 2027 | 23 | 7 | 26 | 12 |
| Clubes no vermelho, fim de 2028 | 53 | 33 | 64 | 37 |
| Transferências em 2028 | 843 | 1.524 | 845 | 1.540 |
| Caixa sobre a receita, 2028 | 31,6% | 29,7% | 31,7% | 29,5% |

Só o mercado e os elencos, sem o corte da folha, deixam 39 clubes no vermelho na semente 1. **O número ainda sobe do primeiro para o segundo ano.** A causa está abaixo.

As compras diante da receita anual do comprador, em duas janelas e duas sementes (`bench/window-lab.ts`): a mediana fica entre 4% e 7% em todos os tamanhos de clube, e sobram de 3 a 5 folhas em caixa. O exagero era raro: 29 de 2.470 compradores pagaram mais de 30% da receita por um atleta, e o pior pagou 67%. O teto por atleta (`dearest`) caiu de 0,8 para 0,4 da folha de um ano: restam 20 casos, o pior com 40%, e o volume do mercado quase não muda (3.540 para 3.536 milhões em janeiro, na semente 7).

### De onde vêm os clubes no vermelho no segundo ano

Semente 1, com as contas de cada clube gravadas no fim de cada mês (`bench/seasons.ts --clubs-csv`), placares sorteados. No fim de 2028 há 43 clubes com conta atrasada ou caixa negativo, 3% dos 1.349. A contagem não é a mesma da tabela acima, que olha só o caixa.

| Grupo | No mundo | No vermelho no fim de 2028 |
|---|---|---|
| Empréstimo de abertura acima de 40% da receita prevista **e** rebaixado | 26 | 18 (69%) |
| Sem nenhuma das duas coisas | 860 | 8 (menos de 1%) |

- O vermelho do primeiro ano (17 clubes) é todo de perfil endividado.
- O que aparece no segundo ano vem de quem já abriu devendo e caiu de divisão: a receita encolhe e os contratos continuam. Todos os 18 rebaixados no vermelho tinham o empréstimo alto.
- A receita prevista no primeiro ano não é a causa: a recebida ficou em 1,02 da prevista na mediana.

No futebol de verdade, o rebaixado com dívida também sofre, e algumas ligas pagam uma ajuda de queda (a Inglaterra, por exemplo). Essa ajuda não existe no jogo. Nenhuma regra foi mudada por causa desta medida.

## Premiação real das competições

Oito competições pagam os valores anunciados por fase, vitória e título, numa escala do jogo: [dados-reais/premiacao.md](dados-reais/premiacao.md). As demais seguem a conta por fração da receita.
