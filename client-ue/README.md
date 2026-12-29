# Cliente Unreal (ainda não criado)

Não há projeto Unreal aqui porque nenhuma máquina usada até agora tem a engine para compilá-lo.
Quando a etapa 11 começar:

1. `sim-core` entra como módulo de terceiros de um plugin `WFESim`, compilado com `/fp:strict`.
2. O teste `wfe_tests` deve dar o mesmo valor `golden` no MSVC. **Isso ainda não foi verificado.**
3. O cliente interpola snapshots. A Unreal anima e desenha; não decide posição de bola, falta ou gol.
4. Unidades: o núcleo usa metros, eixo Z para cima; a Unreal usa centímetros. A conversão fica em um só ponto do plugin.
