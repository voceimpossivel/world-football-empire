# Economia

**Existe:** livro contábil por clube, receitas e despesas mensais, dívida, premiação, compra e venda de atletas e laboratórios de medição. **Não existe:** inflação, impostos, comissões, comercial, obras, cenário econômico que muda.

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
| Transmissão | 30% da receita de referência da liga: metade igual para todos, metade pela posição |
| Patrocínio | 45% da receita de referência do próprio clube |
| Premiação | 5% da receita de referência da liga, no fim |
| Venda de atletas | valor da transferência, no dia do acordo |

| Despesa | Regra |
|---|---|
| Folha | contrato por contrato, proporcional aos dias |
| Estádio | por lugar, mais caro com a reputação |
| Funcionamento e base | 10% e 6% da receita de referência |
| Juros | 8% ao ano; atraso custa 16% |

- O mês fecha uma vez por universo (`finance.closing`). Sem caixa, o clube toma empréstimo até dever 60% da receita anual; depois disso a conta atrasa e o período fica em `finance.distress`.
- Folha sugerida à IA: até 70% da receita. A folha inicial fica perto de 59%.
- O tamanho do mercado de cada país é medido uma vez e não muda.

## Mercado

Compra e venda definitivas entre clubes, em duas janelas por ano: 5 a 31 de janeiro e 1 a 31 de julho. Regras em `src/app/world/market.ts` e `market-rules.ts`.

- Proposta, contraproposta, aceite ou recusa, com 7 dias para responder. O dinheiro muda no dia do acordo; contrato e elenco, no dia seguinte.
- No fechamento, o jogo confere de novo caixa, tamanho mínimo e máximo dos elencos, goleiros e se o comprador não tem contas atrasadas. Um atleta muda de clube no máximo uma vez por janela.
- **Clube com pessoa no comando nunca responde sozinho.** Sem resposta, a proposta vence.
- **Sigilo:** o comprador vê faixa de nível, não o valor real; o vendedor não vê o salário nem o prazo oferecidos ao atleta.
- A IA só compra para o profissional, atletas de 18 anos ou mais, e decide conforme o perfil do clube.
- Menores: ver YOUTH_ACADEMY.
- **Fora desta versão:** empréstimo de atleta, cláusulas, agentes, parcelas e comissões.
- Universo criado antes da migração 0017 não tem janelas e portanto não tem mercado, até alguém chamar `openWindows` para ele. Não há comando para isso.

## Defeito conhecido

**Poucos clubes grandes acumulam atraso sem fim ao longo dos anos.** Depois do limite de empréstimo, a dívida atrasada cresce com juros e nada a encerra: não há falência, venda forçada nem intervenção. A correção está em andamento em outra branch. Até lá, a economia de longo prazo não é confiável.

## Medir

| Ferramenta, em `backend/` | O que faz | Cuidado |
|---|---|---|
| `node src/app/world/economy-lab.ts` | muitas temporadas em memória, com as regras do jogo; `--set regra=valor` testa uma mudança | placar sorteado pela reputação, sem mercado |
| `node bench/market-lab.ts` | universo de 24 clubes no relógio de verdade, com e sem mercado | placar do motor de teste: mede dinheiro e elenco, não futebol |
| `node bench/market-cost.ts` | tempo do mercado por dia no universo padrão | só essa parte do dia |
| `node src/app/balance.ts <universo> <ano inicial> <ano final>` | mede um universo ano a ano pelo próprio histórico, só leitura; `compare` mostra a diferença entre dois relatórios | limites dos alarmes são provisórios; só avisam |

**Medido com `market-lab`, 10 temporadas, com e sem mercado:** o talento se espalha mais entre os clubes e a folha sobe de 3 a 8 pontos percentuais da receita. É um universo pequeno e sem o motor real; serve para comparar regras, não para prever o jogo.

**Falta medir:** 25, 50 e 100 temporadas no universo padrão com o motor real, e preço por faixa de qualidade. As metas numéricas só serão definidas depois disso. Inflação (seção 45) ainda não começou: os preços são constantes.
