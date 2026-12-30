# Mais dez copas nacionais: Europa, Ásia e África

Estas copas ficam fora do mundo padrão: entram com `--ligas todas` ou com a sigla do país ([como escolher](ligas-a-mais.md)).

Cada uma começa na fase em que estava em 30/12/2026, com os confrontos já sorteados na vida real (`backend/src/app/universe/clubs/results/cups-2027.json`). Regulamentos e fontes: `backend/src/modules/competitions/europe-cups.ts`. Datas: `backend/src/app/world/europe-dates.ts`.

| Sigla | Copa | Fase em 30/12/2026 | Depois |
| --- | --- | --- | --- |
| SRB | Sérvia | quartas, com um jogo das oitavas adiado | jogo único |
| RUS | Rússia | oito clubes no caminho da liga e oito no das regiões | dois caminhos até a final |
| BUL | Bulgária | quartas | semifinal em ida e volta |
| SVK | Eslováquia | quartas, com dois jogos atrasados | jogo único |
| SVN | Eslovênia | quartas | jogo único |
| ISR | Israel | oitavas | jogo único |
| CYP | Chipre | oitavas | semifinal em ida e volta |
| KSA | Arábia Saudita | oitavas | jogo único |
| EGY | Egito | oitavas, com cinco clubes já nas quartas | jogo único |
| ALG | Argélia | fase de 64, com a chave da fase de 32 conhecida | jogo único |

Entram no mundo, sem divisão, 69 clubes de séries mais baixas que ainda estavam na copa: 48 da Argélia, 6 de Israel, 5 da Arábia Saudita, 4 da Rússia, 4 da Eslovênia e 2 da Eslováquia.

## O que é suposição ou difere da vida real

- **Datas:** as da semifinal e da final na Bulgária e na Eslovênia; das quartas em diante em Israel, Chipre e Egito; da fase de 32 à semifinal na Argélia; a semifinal da Eslováquia e a final da Arábia Saudita. Jogos marcados para antes de o mundo começar, ou espalhados por semanas, foram juntados num dia só: a lista está no campo `simplified` de cada regulamento.
- **Rússia:** quem perde no caminho da liga cai para o das regiões, como nas edições anteriores; não foi conferido nesta. De 2028 em diante é um mata-mata simples.
- **Regras não conferidas em fonte:** cartões que suspendem e número de reservas, em todas; a fase em que o árbitro de vídeo começa, em todas que o têm; a prorrogação, em oito das dez (menos Chipre e Egito). Egito e Argélia não têm árbitro de vídeo na copa; na Argélia isso é suposição.
- **Mando:** em Chipre segue a ordem da fonte, que não diz quem recebe.
- **De 2028 em diante** só jogam os clubes que existem no jogo, com menos fases que na vida real. Na Rússia e na Bulgária entram também os da segunda divisão (35 e 30 clubes); num mundo criado antes de ela existir no jogo, a copa segue com os 20 e os 14 de antes.
- **Japão** ficou de fora: a final da Copa do Imperador é em 1º de janeiro, antes de o mundo começar.
- Um mundo criado antes disto continua sem essas copas.
