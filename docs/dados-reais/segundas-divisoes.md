# Segundas divisões que atravessam o ano

Estas ligas ficam fora do mundo padrão: entram com `--ligas todas` ou com a sigla do país ([como escolher](ligas-a-mais.md)).

Dez países, 163 clubes. As ligas entram no jogo no ponto real de 30/12/2026, com os placares já jogados (`backend/src/app/universe/clubs/results/`), e seguem os regulamentos de `backend/src/modules/competitions/europe-lower.ts`. Cada um traz as fontes em `sources` e o que foi simplificado em `simplified`.

| País | Divisão | Clubes | Sobem | Caem da primeira | Repescagem entre as duas |
| --- | --- | --- | --- | --- | --- |
| Bélgica | Challenger Pro League | 15, com 4 equipes B | 1º e o vencedor do mata-mata do 2º ao 5º | 17º e 18º | não há |
| Turquia | 1. Lig | 20 | 1º, 2º e o vencedor do mata-mata: do 4º ao 7º jogam entre si e o 3º espera na final | 16º a 18º | não há |
| Escócia | Championship | 10, quatro turnos | 1º | 12º | 11º contra o vencedor do mata-mata do 2º ao 4º |
| Áustria | 2. Liga | 16, com 3 equipes B | 1º | 12º | não há |
| Suíça | Challenge League | 10, quatro turnos | 1º | 12º | 11º contra o 2º |
| Polônia | I liga | 18 | 1º, 2º e o vencedor do mata-mata do 3º ao 6º | 16º a 18º | não há |
| Japão | J2 League | 20 | 1º, 2º e o vencedor do mata-mata do 3º ao 6º | 18º a 20º | não há |
| Sérvia | Prva Liga | 16, depois grupos de 6 e 10 | 1º e 2º | 15º e 16º | não há |
| Ucrânia | Primeira Liga | 16, com 2 equipes B | 1º e 2º | 15º e 16º | 13º e 14º contra 3º e 4º |
| Romênia | Liga II | 22, depois um grupo de 6 e dois de 8 | 1º e 2º | 15º e 16º | 13º e 14º contra 3º e 4º |

Equipe B não sobe: a vaga passa ao clube seguinte.

## O que difere da vida real

- Ninguém cai da segunda divisão, porque a terceira desses países ainda não é jogada.
- **Sérvia:** caem dois; na vida real caem quatro nesta temporada, porque a liga encolhe.
- **Ucrânia e Romênia:** quem enfrenta quem nas duas repescagens é suposição.
- **Japão:** no mata-mata, o empate classifica o mais bem colocado, como nos anos anteriores. A regra de 2026–27 não foi achada.
- As datas dos mata-matas são estimadas, menos onde a fonte as dá. Os critérios de desempate da segunda divisão são, em quase todos, os da primeira, sem conferência.
- Os profissionais desses 163 clubes são inventados, e a renda deles é estimativa nossa.
- Um mundo criado antes disto continua só com a primeira divisão desses países.
