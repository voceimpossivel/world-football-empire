# Economia

**Existe:** livro contábil por clube em partidas dobradas, idempotente e imutável. **Não existe:** receitas, mercado, inflação, simulador.

## Princípios

- Todo dinheiro tem origem e destino registrados. DRE, balanço e fluxo de caixa são consultas sobre os lançamentos, nunca tabelas paralelas.
- Fontes (transmissão, público, patrocínio, premiação) e ralos (salários, manutenção, impostos, juros) são medidos por temporada. Inflação controlada é consequência desse saldo.
- Transferência é jogo de soma zero entre clubes, menos comissões e taxas.
- Equilíbrio vem de regras visíveis (divisão de cotas, licenciamento, fair play), nunca de manipular resultado em campo.

## Próximo limite conhecido

O lançamento atual é por clube. Um pagamento entre dois clubes precisará de duas transações com a mesma chave na mesma transação do banco; o contrato para isso será definido com o módulo `transfers` (etapa 43).

## Simulador econômico (32.3)

Antes de qualquer mercado aberto, rodar muitas temporadas sem renderização e observar: concentração de riqueza, folha sobre receita, clubes insolventes, preço por faixa de qualidade, subida de clubes pequenos. As metas numéricas serão definidas após a primeira linha de base, não antes.
