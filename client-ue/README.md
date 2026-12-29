# Cliente Unreal (ainda não criado)

Em 29/12/2026 o dono do projeto decidiu começar pela partida em 3D no navegador (`web/src/match3d`). A Unreal fica como evolução futura.

Não há projeto Unreal aqui porque nenhuma máquina usada até agora tem a engine para compilá-lo.
Quando a etapa 11 começar:

1. `sim-core` entra como módulo de terceiros de um plugin `WFESim`, compilado com `/fp:strict`.
2. O teste `wfe_tests` deve dar o mesmo valor `golden` no MSVC. **Isso ainda não foi verificado.**
3. O cliente interpola snapshots. A Unreal anima e desenha; não decide posição de bola, falta ou gol.
4. Unidades: o núcleo usa metros, eixo Z para cima; a Unreal usa centímetros. A conversão fica em um só ponto do plugin.
