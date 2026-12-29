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

## Laboratório de equilíbrio

`node src/app/balance.ts <universo> <ano inicial> <ano final>` mede um universo ano a ano pelo próprio histórico, só leitura: idade e renovação, nível dos atletas, evolução dos jovens, concentração de talento, folha, caixa, clubes no vermelho, receita e desigualdade (Gini). `compare` mostra o que mudou entre dois relatórios, por exemplo antes e depois de uma mudança de regra.

- Os alarmes têm **limites provisórios** e só avisam. Nada é corrigido sozinho.
- Indicador sem dado sai vazio, e o relatório lista o que ainda não dá para medir: títulos, mercado, dívidas e receitas externas.
- Foi conferido com um mundo pequeno de resposta conhecida. **Nenhuma simulação de 5 a 100 temporadas foi medida ainda**: depende do relógio do mundo.
