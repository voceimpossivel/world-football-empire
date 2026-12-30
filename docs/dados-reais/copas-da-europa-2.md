# Mais treze copas nacionais da Europa

Estas copas ficam fora do mundo padrão: entram com `--ligas todas` ou com a sigla do país ([como escolher](ligas-a-mais.md)).

As copas de Bélgica, Turquia, Escócia, Áustria, Suíça, Grécia, Dinamarca, Tchéquia, Polônia, Croácia, Romênia, Hungria e Ucrânia começam na fase em que estavam em 30/12/2026, com os confrontos e os mandos já sorteados na vida real (`backend/src/app/universe/clubs/results/cups-2027.json`). Regulamentos e fontes: `backend/src/modules/competitions/europe-cups.ts`. Datas: `backend/src/app/world/europe-dates.ts`.

| País | Fase em 30/12/2026 | Depois |
| --- | --- | --- |
| Bélgica | quartas | semifinal em ida e volta, com o cruzamento já sorteado |
| Turquia | oitavas | semifinal em ida e volta |
| Escócia | quarta fase, com 32 clubes | semifinal e final em campo neutro |
| Áustria, Suíça, Tchéquia, Polônia, Croácia, Ucrânia | quartas | tudo em jogo único |
| Grécia | quartas | chave conhecida; semifinal em ida e volta; prorrogação só na final |
| Dinamarca | semifinal, em ida e volta | final |
| Romênia | quartas | chave conhecida, em jogo único |
| Hungria | oitavas | jogo único |

Entram no mundo, sem divisão, 25 clubes de séries mais baixas que ainda estavam na copa: 10 da Escócia, 7 da Hungria, 3 da Polônia, 3 da Croácia, 1 da Bélgica e 1 da Suíça. O campeão fica com a melhor vaga europeia que o país tem abaixo da Liga dos Campeões.

## O que é suposição ou difere da vida real

- **Datas:** o dia da final na Bélgica e na Tchéquia, das quais só o mês foi lido, e a semifinal da Polônia.
- **Confrontos:** na Turquia, a chave depois das oitavas não foi lida, e o jogo sorteia. Na Hungria, das quartas só um confronto foi lido.
- **Regras não conferidas em fonte:** cartões que suspendem, número de reservas e fase em que o árbitro de vídeo começa, em todas; prorrogação em Turquia, Áustria, Suíça, Dinamarca, Tchéquia, Polônia, Croácia, Romênia e Ucrânia.
- **Mando:** Suíça e Polônia dão o campo ao clube de divisão mais baixa; no jogo, depois dos confrontos já conhecidos, o mando é sorteado.
- **Suíça:** o Servette entra como classificado, como na página de resultados da SRF; no dia do sorteio, o jogo dele ainda não tinha acabado.
- **De 2028 em diante** só jogam os clubes que existem no jogo, com menos fases que na vida real.
- Um mundo criado antes disto continua sem essas copas.
