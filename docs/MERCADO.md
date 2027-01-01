# O que faz um atleta aceitar um clube

Regra em `answerPlayer` e `descent`, em `backend/src/app/world/market-rules.ts`. Vale para a proposta de uma pessoa, para a dos clubes da IA e para o interesse mostrado na busca do mercado.

- **Descida.** É a diferença de reputação entre o clube atual e o novo. Deixar o país em que joga soma 10 pontos no mesmo continente e 20 em outro. Voltar para o próprio país não soma nada.
- **Limite.** Até 30 pontos, conta só o salário. Reserva e quem tem 32 anos ou mais aceitam descer até 40. Passou disso, só vai por uma vez e meia o salário que pediria.
- **Clubes da IA.** Quem procura reforço usa a mesma conta para não gastar proposta com quem não viria.

## Medidas de 30/12/2026

Mundo real padrão, semente 7. Parte dos atletas profissionais que aceitariam o clube pelo salário que pedem:

| Clube (reputação) | Brasileiros | Estrangeiros que já jogam no Brasil | Mesmo continente | Outro continente |
|---|---|---|---|---|
| Goiatuba (24), antes | 90% | 51% | 83% | 42% |
| Goiatuba, agora | 87% | 19% | 43% | 2% |
| Vila Nova (56), antes | 99% | 94% | 100% | 99% |
| Vila Nova, agora | 99% | 94% | 100% | 81% |

Transferências da IA, da abertura do mundo a 25 de janeiro de 2027, uma execução com o motor de testes: 260 antes e 286 agora. As que mudam de país caindo mais de 20 pontos passaram de 27 para 4.

## O que ainda difere do real

- Vila Nova, Flamengo e Ajax continuam atraindo quase todos: o jogo não olha adaptação, idioma, família nem limite de estrangeiros nessa decisão.
- Os pesos são escolha nossa, sem fonte de fora.

## Atleta livre fora da janela

Quem já estava sem contrato quando a última janela do país fechou pode assinar depois dela. A regra real é o art. 6.3.b do regulamento de transferências da Fifa (contrato encerrado antes do fim do período de inscrição), e a CBF aplica o mesmo: [ESPN, 2024](https://www.espn.com.br/futebol/mercado-da-bola/artigo/_/id/14123197/clubes-podem-contratar-mesmo-apos-fim-da-janela-entenda-regra-cbf-negocios-de-ultima-hora), [FIFA RSTP, julho de 2025](https://jusmundi.com/en/document/rule/en-fifa-federation-internationale-de-football-association-regulations-on-the-status-and-transfer-of-players-2025-fifa-rstp-2025-tuesday-1st-july-2025).

- Vale para quem joga e para a IA. A IA só usa a exceção quando o profissional está abaixo de 20 atletas.
- Quem perde o contrato depois do fechamento espera a janela seguinte. Dispensado na temporada continua esperando a virada, como antes.
- O prazo de inscrição de cada campeonato continua valendo: quem chega tarde treina e joga o que ainda aceita inscrição.
- Empréstimo e compra continuam só com a janela aberta. Pré-contrato e subida da base não mudaram.
- Não tratado: rescisão por justa causa e reposição por licença de atleta (arts. 6.3.a, c e d).
