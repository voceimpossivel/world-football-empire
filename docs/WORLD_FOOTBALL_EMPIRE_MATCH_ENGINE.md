# Motor de partidas

## O que existe

Um núcleo de 50 Hz com 22 corpos que se deslocam para posições táticas, respeitando velocidade, aceleração e fadiga, mais o voo da bola (gravidade, arrasto, efeito, quique e rolamento em três gramados).
Uma "máquina de bolas" lança a bola a cada 10 s só para exercitar a física.

**Não existe:** contato entre jogador e bola, passe, chute, gol, drible, goleiro, árbitro, IA, colisão com traves ou entre jogadores. Portanto ainda não há placar.

## Determinismo

- Só `+ - * /` e `sqrt`; funções trigonométricas da biblioteca padrão são proibidas no núcleo.
- Sem fusão de multiplicação e soma (`-ffp-contract=off`, `/fp:strict`).
- Sorteio inteiro (SplitMix64) com semente da partida.
- Entrada com NaN ou infinito é recusada.
- **Hash encadeado** a cada 100 ms: configuração, elencos, eventos (inclusive ordens recusadas) e todo o estado esportivo. Comando recebido e ainda não aplicado fica fora, porque o momento em que chegou não muda a partida.
- **Trilha:** o hash encadeado a cada 10 s, para localizar divergências sem guardar estados.
- **Estado canônico:** uma única função lista os campos, na mesma ordem, com 8 bytes little-endian cada. Campo novo de estado precisa entrar em `visitState`.

### Travas

`-ffast-math` e `/fp:fast` não compilam. Ao criar a partida e a cada 100 ms, o núcleo confere arredondamento, números subnormais e ausência de multiplicação-soma fundida; se algo estiver errado, a partida para com erro em vez de divergir. O módulo Unreal precisará de `FPSemantics` preciso.

### Versões

| Constante | Muda quando | Valor |
|---|---|---|
| `kEngineVersion` | há nova entrega do núcleo | 0.2.0 |
| `kRulesVersion` | a mesma entrada passa a dar outra partida | 1 |
| `kStateFormat` | o hash passa a cobrir outra coisa | 2 |

### Investigar uma divergência

```
cd backend && node src/app/find-divergence.ts <motorA> <motorB> <entrada> [entradaB]
```

Compara as trilhas, reexecuta só a janela em que se separam e mostra tick, campo e os dois valores exatos. Limite: um desvio que surge e desaparece entre dois pontos seguros não é visto, e também não altera o que vem depois.

Plataformas verificadas: ver TESTING.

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
