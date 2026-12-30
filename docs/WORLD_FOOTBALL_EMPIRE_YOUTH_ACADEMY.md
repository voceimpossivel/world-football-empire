# Categorias de base

**Existe:** elencos sub-20 e sub-17 em todo clube gerado, evolução semanal, treino com efeito, condição física, estimativas de potencial, lesões, virada de temporada e ligas de base. **Não existe:** captação, observadores, treinadores e estrutura com efeito, sessões de treino em 3D, categorias abaixo do sub-17 e futebol feminino nos universos gerados. O banco aceita 12 categorias; o gerador cria três: profissional, sub-20 e sub-17 masculinos.

## Evolução

Toda semana, em `src/modules/academy/growth.ts`, cada atributo muda por: curva de idade do seu grupo (físico, técnico ou mental) × maturação individual × estímulo (treino e minutos, com retorno decrescente) × ambiente × motivação − declínio − inatividade + variação com semente.

- **Maturação é individual:** dois atletas de 15 anos podem estar em fases físicas diferentes. Isso torna enganosa a avaliação precoce, de propósito.
- **Perfil de crescimento oculto** (`academy.growth_profile`), sorteado ao criar o atleta. Não é um teto chamado "potencial": são fatores, e nenhuma rota os mostra.
- **Estimativa por clube:** todo mês o clube reavalia seus atletas de até 23 anos e recebe faixa e confiança. Mais tempo e mais jogos estreitam a faixa, que também pode estar errada.
- **Ainda sem efeito:** ambiente e motivação existem na fórmula, mas o relógio do mundo não os informa e valem sempre o neutro.

Os números do modelo são suposições de projeto. O teste `growth.test.ts` simula gerações e mostra que a maioria não chega ao profissional, há promessas que falham e estrelas tardias, e mais minutos ou melhor treino levam mais longe.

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

No dia 31/12 (`src/app/world/season.ts`): aposentadorias, renovações, promoções entre categorias, contratação de atletas livres, elencos mínimos e uma nova geração de 14 a 16 anos, do país do clube. Cada decisão fica em `contracts.season_decision`, com o motivo.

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

Ambiente e motivação com efeito no mundo, telas integradas e muitas gerações medidas com o motor real.
