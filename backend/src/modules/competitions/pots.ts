import { hash64, shuffle } from './draw.ts';

/** Rodadas por posição: o clube i do pote g é g * tamanho + i, com o mandante primeiro. */
type Rounds = readonly (readonly (readonly [number, number])[])[];
const read = (rounds: readonly string[]): Rounds => rounds.map((r) => r.split(' ').map((g) => [parseInt(g[0]!, 36), parseInt(g[1]!, 36)] as const));
/**
 * Tabelas da fase de liga, tiradas da tabela real da Uefa de 2026–27 e guardadas só como posições nos potes.
 * 4x9 (Liga dos Campeões e Liga Europa): oito rodadas, um jogo em casa e um fora contra cada pote, o próprio incluído.
 * 6x6 (Liga Conferência): seis rodadas, um jogo contra cada pote, três em casa. O teste confere tudo isso.
 */
export const POTS: Readonly<Record<string, Rounds>> = {
  '4x9': read([
  '0k 14 2s 38 7i 9n bq d5 ez fc hp jg l6 oa rx ty uv wm',
  '4f 52 6j 8e a1 co gd iw k9 mh nl pu q7 st v3 xb y0 zr',
  '06 1m 27 3n 4p 5u as bv cy dh fx gi jq lk or t8 we z9',
  '7c 80 9g dl ea hf i4 kj m5 n2 o3 pb qt r6 u1 vs xw yz',
  '1h 2a 4t 5l 69 8y be f3 id j0 kv mx po qc rn sg wu z7',
  '0r 3d 61 75 94 ab c2 em gw h8 lf nz sp tj uq vo xk yi',
  '1v 43 b7 c9 dr e0 g6 js k8 mp on qi tf ua w2 x5 yh zl',
  '0g 2q 3x 5b 6z 7w 8o 9u aj fk ht im ly ne p1 rc s4 vd',
]),
  '6x6': read([
  '0a 3q 51 8r 9h bw c7 em fu iy jg ks nd ol p2 v4 xt z6',
  '18 20 43 6i 75 ao dc gf he l9 mk qb rz sv tn up wj yx',
  '0l 4s 5y 62 7t 9v cw db e8 fa gp ij m3 nz oq r1 uk xh',
  '1e 2u 3f 87 a6 bn h0 jr k4 lx pi qc s9 t5 vm wo yd zg',
  '39 5c b4 dt ev g6 i2 j1 kh ln mq o0 ps rf u8 xa y7 zw',
  '0x 1z 2d 4g 6p 7m 8j 9b ak ci fl ho n5 qy se tr vu w3',
]),
};

/** Quantos rivais de um mesmo país estrangeiro um clube pode ter; do próprio país, nenhum. */
const FOREIGN = 2, STEPS = 250_000;
/**
 * Põe cada clube numa posição do próprio pote, por sorteio, e troca posições dentro dos potes até ninguém enfrentar clube do próprio país nem mais
 * de dois de outro. Se o conjunto de clubes não permitir, fica o melhor que achou. Só depende da semente, dos clubes e da ordem deles.
 */
export function drawPots(table: Rounds, ranked: readonly string[], pots: number, country: (team: string) => string, seed: bigint): { home: string; away: string }[][] {
  const size = ranked.length / pots, seats = Array.from({ length: pots }, (_, p) => shuffle(ranked.slice(p * size, (p + 1) * size), hash64(seed, 21, p))).flat();
  const rivals: number[][] = seats.map(() => []);
  for (const [a, b] of table.flat()) { rivals[a]!.push(b); rivals[b]!.push(a); }
  const from = seats.map(country), costOf = (i: number): number => {
    const met = new Map<string, number>();
    for (const r of rivals[i]!) met.set(from[r]!, (met.get(from[r]!) ?? 0) + 1);
    let cost = 0;
    for (const [c, n] of met) cost += c === from[i] ? 5 * n : Math.max(0, n - FOREIGN);
    return cost;
  };
  const swap = (a: number, b: number): void => { [seats[a], seats[b]] = [seats[b]!, seats[a]!]; [from[a], from[b]] = [from[b]!, from[a]!]; };
  // Aceita de vez em quando uma troca pior, para a busca não parar num beco. Um gerador só, semeado uma vez, porque são milhares de passos.
  let state = Number(hash64(seed, 22, 0) & 0x7fffffffn) || 1, wrong = seats.reduce((n, _, i) => n + costOf(i), 0);
  const next = (n: number): number => (state = (state * 48271) % 2147483647) % n;
  for (let step = 0; step < STEPS && wrong > 0; step++) {
    const a = next(seats.length), b = Math.floor(a / size) * size + next(size);
    if (from[a] === from[b]) continue;
    const near = new Set([a, b, ...rivals[a]!, ...rivals[b]!]), total = (): number => { let n = 0; for (const i of near) n += costOf(i); return n; }, before = total();
    swap(a, b);
    const worse = total() - before;
    // Troca 1 pior passa em 1 de cada 7 vezes; 2 pior, em 1 de 49; 3 pior, em 1 de 343. Só inteiros: igual em qualquer máquina.
    if (worse > 0 && (worse > 3 || next(7 ** worse) !== 0)) swap(a, b); else wrong += worse;
  }
  return table.map((r) => r.map(([a, b]) => ({ home: seats[a]!, away: seats[b]! })));
}
