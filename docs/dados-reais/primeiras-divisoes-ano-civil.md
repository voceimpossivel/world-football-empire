# Mais onze primeiras divisões de ano civil

Estas ligas ficam fora do mundo padrão: entram com `--ligas todas` ou com a sigla do país ([como escolher](ligas-a-mais.md)).

Onze países, 11 ligas de 2027 que começam e terminam no mesmo ano. Os regulamentos estão em `backend/src/modules/competitions/world.ts`, com as fontes em `sources` e o que foi simplificado em `simplified`; as datas, em `backend/src/app/world/world-dates.ts`.

| País | Liga | Clubes | Formato |
| --- | --- | --- | --- |
| China | Super League | 16 | dois turnos |
| Irlanda | Premier Division | 10 | quatro turnos |
| Cazaquistão | Premier Liga | 16 | dois turnos |
| Finlândia | Veikkausliiga | 12 | dois turnos, depois 1º a 6º em dois e 7º a 12º em um |
| Islândia | Besta deild | 12 | dois turnos, depois 1º a 6º e 7º a 12º em um |
| Estônia | Meistriliiga | 10 | quatro turnos |
| Letônia | Virslīga | 10 | quatro turnos |
| Geórgia | Erovnuli Liga | 10 | quatro turnos |
| Belarus | Premier Liga | 16 | dois turnos |
| Ilhas Faroé | Premier Liga | 10 | três turnos |
| Canadá | Canadian Premier League | 8 | quatro turnos, depois semifinal e final |

## O que difere da vida real

- **Datas:** na China, na Irlanda e no Cazaquistão, o começo e o fim são os anunciados e as rodadas do meio são estimadas. Na Finlândia, só o começo foi anunciado. Nos outros sete, as datas são estimadas pelas de 2026.
- **Regras:** nenhum regulamento de 2027 foi lido. Formato e desempates são os de 2026.
- **Clubes:** no Canadá são os de 2026, porque a lista de 2027 não foi achada. Na Estônia e em Belarus, a lista ainda depende das licenças. O calendário do Cazaquistão é preliminar.
- **Árbitro de vídeo:** só a China o usa no jogo, e a fonte não o confirma. Nos outros, o uso não foi conferido, e o jogo não o usa.
- Quem enfrenta quem na semifinal do Canadá é suposição.
- Ninguém cai, porque a segunda divisão desses países ainda não é jogada. No Canadá é assim também na vida real.
- Os profissionais desses clubes são inventados, e a renda deles é estimativa nossa.
- Um mundo criado antes disto continua sem essas ligas.
