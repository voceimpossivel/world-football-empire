// Sorteios e tabelas de jogos. Funções puras: mesma entrada e mesma semente, mesmo resultado em qualquer máquina.
const M = (1n << 64n) - 1n;

/** SplitMix64: valor de 64 bits para a semente e uma sequência de rótulos. */
export function hash64(seed: bigint, ...labels: number[]): bigint {
  let z = seed & M;
  for (const l of [0, ...labels]) {
    z = (z ^ BigInt(l)) + 0x9e3779b97f4a7c15n & M;
    z = (z ^ z >> 30n) * 0xbf58476d1ce4e5b9n & M;
    z = (z ^ z >> 27n) * 0x94d049bb133111ebn & M;
    z ^= z >> 31n;
  }
  return z;
}

// Um rótulo por uso, para que um sorteio não repita o outro.
const LABEL = { shuffle: 1, home: 2, coin: 3, lot: 4 };

export function shuffle<T>(items: readonly T[], seed: bigint): T[] {
  const out = [...items];
  // O resto da divisão por no máximo algumas dezenas, em 64 bits, tem viés desprezível.
  for (let i = out.length - 1; i > 0; i--) {
    const j = Number(hash64(seed, LABEL.shuffle, i) % BigInt(i + 1));
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}

export interface Pair<T> { home: T; away: T }

/**
 * Turno e returno pelo método do círculo, com o padrão canônico de mandos (o mínimo de repetições no turno).
 * O returno inverte o mando e começa pela segunda rodada, deixando a primeira para o fim: na ordem idêntica,
 * a virada do turno daria três mandos seguidos. Com número ímpar, cada equipe folga uma vez por turno.
 */
export function doubleRoundRobin<T>(teams: readonly T[]): Pair<T>[][] {
  const odd = teams.length % 2 === 1;
  const n = teams.length + (odd ? 1 : 0), m = n - 1;
  const first: Pair<T>[][] = [];
  for (let r = 0; r < m; r++) {
    const games: Pair<T>[] = [];
    if (!odd) games.push(r % 2 ? { home: teams[m]!, away: teams[r]! } : { home: teams[r]!, away: teams[m]! });
    for (let k = 1; k < n / 2; k++) {
      const [a, b] = [teams[(r + k) % m]!, teams[(r - k + m) % m]!];
      games.push(k % 2 ? { home: b, away: a } : { home: a, away: b });
    }
    first.push(games);
  }
  const second = first.map((g) => g.map(({ home, away }) => ({ home: away, away: home })));
  return [...first, ...second.slice(1), second[0]!];
}

/** Ordem das posições na chave: em cada par, a soma é tamanho + 1; os dois primeiros só se encontram na final. */
function bracketOrder(size: number): number[] {
  let o = [1];
  while (o.length < size) o = o.flatMap((s, i) => (i % 2 ? [o.length * 2 + 1 - s, s] : [s, o.length * 2 + 1 - s]));
  return o;
}

export const cupRounds = (entrants: number): number => 32 - Math.clz32(entrants - 1);

/**
 * Primeira fase da copa. teams vem do mais forte para o mais fraco. São cabeças de chave o quarto
 * superior da chave ou todos os que folgam, o que for maior; os demais são sorteados. Folga: away nulo.
 */
export function cupFirstRound<T>(teams: readonly T[], seed: bigint): { home: T; away: T | null }[] {
  const size = 2 ** cupRounds(teams.length);
  const heads = Math.max(size - teams.length, Math.floor(size / 4), 1);
  const placed = [...teams.slice(0, heads), ...shuffle(teams.slice(heads), seed)];
  const order = bracketOrder(size);
  const out: { home: T; away: T | null }[] = [];
  for (let i = 0; i < size; i += 2) {
    const [strong, weak] = [Math.min(order[i]!, order[i + 1]!), Math.max(order[i]!, order[i + 1]!)];
    const a = placed[strong - 1]!, b = placed[weak - 1] ?? null;
    out.push(b === null ? { home: a, away: null } : cupPair(a, b, seed, 1, i / 2 + 1));
  }
  return out;
}

/** Mando de um confronto de copa, sorteado. */
export function cupPair<T>(a: T, b: T, seed: bigint, round: number, slot: number): Pair<T> {
  return hash64(seed, LABEL.home, round, slot) & 1n ? { home: b, away: a } : { home: a, away: b };
}

/** Confronto que nem o jogo de desempate resolveu: sorteio entre os dois. */
export const coinToss = <T>(home: T, away: T, seed: bigint, round: number, slot: number): T => (hash64(seed, LABEL.coin, round, slot) & 1n ? away : home);

/** Ordem do sorteio na classificação: menor valor à frente. */
export const lot = (seed: bigint, entrySeed: number): bigint => hash64(seed, LABEL.lot, entrySeed);
