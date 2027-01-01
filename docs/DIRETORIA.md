# Diretoria, demissão e carreira do técnico

Código: `backend/src/modules/board` (régua, sem banco em `rules.ts`), `backend/src/app/world/board.ts` (reunião do mês) e `backend/src/app/board.ts` (telas e resposta a convite). Os números são escolha do projeto, sem dado real por trás.

Decisão dela (01/01/2027): a demissão vale em todos os mundos, inclusive nos que já existem.

## Meta

Sai da posição do clube pela reputação dentro da divisão: ser campeão (ficar até 2º), brigar na frente (30% de cima), subir (25% de cima, fora da primeira divisão), metade de cima, ou não cair.

## Confiança (0 a 100)

Começa em 60 e soma:

- tabela: `(meta - posição) / times × 80`, no máximo ±30, pesando inteiro só a partir de 10 jogos;
- últimos cinco jogos: `(pontos por jogo - 1,35) × 13`;
- dinheiro: -5 com conta atrasada, -15 em recuperação.

## Reunião do mês

No último dia do mês, só para clube de pessoa. Abaixo de 30, cobra: **aviso**, **ultimato**, **demissão** (três reuniões seguidas). De 40 para cima a cobrança zera; entre 30 e 39 fica como está. Não há cobrança nos primeiros 90 dias no cargo, nem antes de um turno (ou 10 jogos) na temporada. Quem já dirigia um clube quando a diretoria entrou conta os 90 dias a partir daí.

## Depois

- Demitido: perde o cargo (e todos do clube), recebe até três convites de clubes sem pessoa de reputação menor, com 45 dias para responder, e não pode reassumir o clube por um ano.
- Bom trabalho: em junho e dezembro, com confiança 75 ou mais em duas reuniões seguidas e 180 dias de cargo, um clube maior pode convidar.
- A imprensa noticia a demissão. A tela do clube mostra meta, confiança e reuniões; o Início mostra convites e a carreira.

## Medida

`backend/bench/board-lab.ts` julga todos os clubes de um país como se fossem de pessoa, com o motor real.

MEDIDA_PENDENTE

## Ligações com outras frentes

A diretoria não mexe em moral nem em promessas a atletas. Essas regras são das frentes do elenco e da ambição.

## Patrocínio

Até o 3º jogo da liga, quem cuida das finanças escolhe um contrato para a temporada (`GET`/`PUT /v1/clubs/{clubId}/sponsorship`, migração 0231). Os valores são frações da receita de patrocínio do clube:

| Contrato | Fixo | Bônus | Paga o bônus se |
| --- | --- | --- | --- |
| Seguro (e todo clube da IA) | 100% | — | — |
| Por meta | 85% | 35% | terminar na meta da diretoria |
| De campeão | 70% | 100% | ganhar a liga |

O bônus entra no fechamento do mês em que a liga acaba.
