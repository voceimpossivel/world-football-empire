# Motor de partidas

## O que existe

Um núcleo de 50 Hz com 22 corpos que se deslocam para posições táticas, respeitando velocidade, aceleração e fadiga, mais o voo da bola (gravidade, arrasto, efeito, quique e rolamento em três gramados).
Uma "máquina de bolas" lança a bola a cada 10 s só para exercitar a física.

**Não existe:** contato entre jogador e bola, passe, chute, gol, drible, goleiro, árbitro, IA, colisão com traves ou entre jogadores. Portanto ainda não há placar.

## Determinismo

- Só `+ - * /` e `sqrt`; funções trigonométricas da biblioteca padrão são proibidas no núcleo.
- Sem fusão de multiplicação e soma (`-ffp-contract=off`, `/fp:strict`).
- Sorteio inteiro (SplitMix64) com semente da partida.
- Hash encadeado do estado a cada 100 ms.

Verificado: mesmo hash em g++ e clang++, com e sem otimização e com instruções FMA, em Linux x64.
**Não verificado:** MSVC/Windows e ARM. Se o MSVC divergir, o cliente continua funcionando por snapshots; só o replay local seria afetado.

## Desenho do futebol (etapas 14 a 27)

Cada decisão, a cada 100 ms, segue: perceber (com erro e campo de visão), listar opções (passe, condução, drible, chute, proteção), estimar o valor de cada uma, escolher conforme atributos, personalidade e tática, e executar com erro que depende de técnica, pressão, equilíbrio, pé e fadiga.
O resultado sai do contato físico: a bola tem velocidade própria e nunca é presa ao pé. Colisão contínua entre passos impede atravessar jogadores e traves.

## Critério de credibilidade

A partida será comparada, em milhares de simulações, com faixas observadas no futebol real: gols, finalizações, precisão de passe, impedimentos, cartões, distância percorrida. As faixas e suas fontes serão escritas aqui antes da calibração. Hoje não há nenhuma.

## Parâmetros iniciais

Arrasto derivado de Cd 0,25, raio 0,11 m e massa 0,43 kg. Restituição, atrito e efeito são **estimativas de projeto**, não medições.

## Categorias

`competitions.rule_set` define duração, trocas e dimensões do campo. Testado com sub-17 e com campo reduzido.
Diferenças de maturação virão dos atributos dos atletas, não de um multiplicador por categoria.
