# Telas da base e do elenco

Registro da frente das telas de gestão do time, da base ao profissional. Regras de desenho em `web/README.md`; decisões na seção "Interface de gestão" da ARCHITECTURE.

## O que existe

| Tela | Onde | Desde |
|---|---|---|
| Base: degraus, conselho da comissão, subir de equipe, virada do ano | `pages/academy.tsx` | PR 69 |
| Ficha de desenvolvimento: nível, faixa estimada, o que falta para subir | `pages/development.tsx` | PR 69, 108 |
| Peneiras, investimento, empréstimos | `pages/tryouts.tsx`, `investment.tsx`, `loans.tsx` | PR 108 |
| Alcance da peneira: local, regional ou nacional | `pages/tryouts.tsx` | depois do PR 229 |
| Mercado em abas (buscar, sem clube, emprestar, propostas), posição à vista e passos da negociação | `pages/transfers.tsx`, `market-tabs.tsx` | 31/12/2026 |
| Base: o que pede decisão no alto e o conselho como botão; aviso de proposta recebida com prazo | `pages/academy.tsx`, `transfers.tsx` | 31/12/2026 |
| Treino e comissão: o que muda em cada intensidade, atalhos, candidatos comparados | `pages/training.tsx`, `crew.tsx` | 31/12/2026 |
| Finanças e ingressos: o que decidir, contra o preço de costume, comissão em noites e em parte do caixa | `pages/finance.tsx`, `stadium.tsx`, `crew.tsx` | 31/12/2026 |
| Notícias: o que chegou desde a última visita, resultados compactos | `pages/news.tsx` | 31/12/2026 |
| Base: jogos dos garotos, o que fazer com o principal cheio, peneiras explicadas | `pages/academy.tsx`, `move.tsx`, `investment.tsx` | 31/12/2026 |
| Dia a dia: poupar com um toque quem está em risco; fichas mais baixas; resultados em uma linha nas notícias | `pages/daily.tsx`, `ui/style.css` | 31/12/2026 |
| Dia a dia: escolher o capitão e ver quem está em risco | `pages/daily.tsx` | 31/12/2026 |
| Calendário abre no time principal | `pages/fixtures.tsx` | 31/12/2026 |
| Dia a dia: conversa, treino próprio, papel, capitão | `pages/daily.tsx` | PR 108 |
| Comissão técnica | `pages/crew.tsx` | PR 108 |
| Gestão na página do atleta | `pages/manage.tsx` | PR 108 |
| Estatísticas do atleta e do elenco | `pages/stats.tsx` | PR 113 |
| Lotação de cada equipe da base | `pages/academy.tsx`, `move.tsx` | PR 113 |
| Centro de treinamento, com a obra de mais um campo | `pages/ground.tsx` | PR 113, 135 |
| Carreira real antes do jogo | `pages/career.tsx` | PR 135 |
| Mentor | `pages/daily.tsx` | PR 135 |
| Títulos na carreira real, com a fonte de cada atleta | `pages/career.tsx` | depois do PR 149 |
| Pegar atleta emprestado de outro clube, no Mercado | `pages/borrow.tsx` | depois do PR 191 |
| Pedir atleta emprestado a outro treinador, com o andamento dos pedidos | `pages/borrow.tsx` | depois do PR 205 |
| Pedidos de empréstimo de outros clubes: aviso, aceitar, recusar | `pages/loans.tsx`, `dashboard.tsx` | depois do PR 145 |

## Como é conferido

Cada tela tem teste no Chromium com API e PostgreSQL reais em `web/test/e2e/`, que compara o que aparece com o que está no banco, e auditoria de acessibilidade em tela de celular. Quatro casos usam resposta alterada no próprio teste, porque o mundo de teste não os produz: equipe cheia, clube sem caixa para a obra, carreira real e pedido em que o dono paga parte do salário.

## O que está fraco

- As listas mostram camisas, sem rostos.
- Nos jogos de antes da contagem não há finalizações, passes, desarmes nem nota; a tela diz em quantos jogos cada média foi medida.
- O número de campos de muitos centros é suposto, e a tela avisa.
| Treino: quem está sobrecarregado, com o descanso a um toque; cada foco em uma linha | testes resilience, world, accessibility, season e daily no navegador |
| Contratos: renovações em risco agrupadas pelo motivo, com o que fazer | testes why, accessibility, market e loan-requests no navegador |
| Dia a dia: o abatimento do grupo dito uma vez | testes daily, accessibility e season no navegador |
| Transferências: fichas mais baixas no celular | testes market e accessibility no navegador |
| Transferências: busca em uma linha por atleta no celular, que abre ao toque | testes market, pre-contracts e accessibility no navegador |
| Contratos: quem pode sair este ano no alto; empréstimo diz quanto a folha economiza | testes why, loan-requests, loans, market e accessibility no navegador |
| Transferências: valor de referência na linha da busca | testes market, pre-contracts, why e accessibility no navegador |
| Base: renovar na lista de quem sai na virada do ano | testes academy, accessibility e season no navegador; renovação conferida no jogo |
| Base: oferta "Criar a base" para clube sem base, com custo por ano perto do caixa | testes academy e accessibility no navegador |
| Mercado: ordenar a busca e os sem clube (lista inteira, no servidor) | testes market, pre-contracts, borrow e accessibility no navegador |
| Treino: "O que o treino mudou" por atleta, em 7 dias e 4 semanas, com frações de ponto | getTrainingResults |
| Base: amistosos do sub-20 novo e a frase "quem joga evolui mais" (também na ficha) | testes academy e accessibility no navegador |
| Treino: cada intensidade diz o que se ganha e o risco, com os números medidos (GESTAO_DO_ELENCO) | testes daily, accessibility e resilience no navegador |
| Escalação: "Quem trocar hoje" com o motivo, comparar dois atletas e melhores por posição | testes world, matchday, suggested, menu, accessibility e resilience no navegador |
- Base e Contratos mostram o preço de renovar; a Base soma os cinco melhores e quanto é a mais que hoje.
- Emprestados mês a mês: quanto jogou, alerta de quem não joga ou não evolui, e o que custa chamar de volta.
- Elenco: o melhor apto de cada posição e onde falta reserva, com atalho para o mercado.
- Ficha do atleta: no alto, condição, moral, salário, fim do contrato, uma frase do que fazer e o atalho para decidir; "Pôr à venda" também na Gestão da ficha.
