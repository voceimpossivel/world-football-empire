# Mais dez primeiras divisões que atravessam o ano

Estas ligas ficam fora do mundo padrão: entram com `--ligas todas` ou com a sigla do país ([como escolher](ligas-a-mais.md)).

Dez países, 145 clubes. As ligas entram no jogo no ponto real de 30/12/2026, com os 1.140 placares já jogados (`backend/src/app/universe/clubs/results/`), e seguem os regulamentos de `backend/src/modules/competitions/europe-single.ts`. Cada um traz as fontes em `sources` e o que foi simplificado em `simplified`. Sete desses clubes já estavam no jogo, por disputarem um torneio da Uefa.

| País | Liga | Clubes | Formato |
| --- | --- | --- | --- |
| Rússia | Premier Liga | 16 | dois turnos |
| Bulgária | Primeira Liga | 14 | dois turnos, depois 1º a 4º e 5º a 8º em dois turnos e 9º a 14º em um |
| Eslováquia | Primeira Liga | 12 | dois turnos, depois 1º a 6º e 7º a 12º em dois |
| Eslovênia | PrvaLiga | 10 | quatro turnos |
| Israel | Ligat ha’Al | 14 | dois turnos, depois 1º a 6º em dois e 7º a 14º em um |
| Chipre | Primeira Divisão | 14 | dois turnos, depois 1º a 6º em dois e 7º a 14º em um |
| Irã | Pro League | 18 | dois turnos |
| Índia | Super League | 13 | dois turnos, com um clube de folga por rodada; depois a ISL Cup, do 1º ao 6º |
| Tailândia | Thai League 1 | 16 | dois turnos |
| Indonésia | Super League | 18 | dois turnos |

## O que difere da vida real

- Ninguém cai, porque a segunda divisão desses países ainda não é jogada.
- A Uefa suspende os clubes russos: a liga da Rússia não dá vaga europeia no jogo. Bulgária, Eslováquia, Eslovênia, Israel e Chipre passam a classificar pela tabela, com o mesmo número de vagas de 2026–27.
- **Suposições:** os pontos inteiros levados à fase final na Bulgária; os turnos da fase final em Israel e o grupo do título em Chipre; as datas de quase todas as fases finais; a volta da pausa de inverno na Bulgária e na Eslovênia; a pausa da Copa da Ásia no Irã, na Tailândia e na Indonésia; o fim da temporada no Irã.
- **Índia:** o campeão registrado é o primeiro da tabela. A fonte não diz se o título nacional é esse ou o da ISL Cup.
- O jogo extra por vaga europeia na Bulgária e na Eslováquia não é disputado.
- Punições reais aplicadas: Ironi Tiberias, 9 pontos; Malavan, Fajr Sepasi, Java United e Isenmulang Kalteng, 2 cada.
- Os profissionais desses clubes são inventados, e a renda deles é estimativa nossa.
- Um mundo criado antes disto continua sem essas ligas.
