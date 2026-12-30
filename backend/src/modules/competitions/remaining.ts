import { hash64 } from './draw.ts';
import type { Opening } from './tournament.ts';

type Pair = readonly [number, number];

/**
 * Tabela do que falta de um turno e returno: cada jogo ainda não disputado cai numa rodada, sem clube repetido nela, no menor número de rodadas
 * que a busca achar. A ordem real dos jogos não é seguida. Puro: os mesmos placares e a mesma semente dão a mesma tabela.
 */
export function remainingRounds(clubs: number, played: Opening['played'], seed: bigint): Pair[][] {
  const done = new Set(played.map(([h, a]) => `${h}/${a}`)), games: Pair[] = [];
  for (let h = 1; h <= clubs; h++) for (let a = 1; a <= clubs; a++) if (h !== a && !done.has(`${h}/${a}`)) games.push([h, a]);
  if (!games.length) return [];
  const left = new Array<number>(clubs + 1).fill(0);
  for (const [h, a] of games) { left[h]!++; left[a]!++; }
  // Todos os que ainda têm o máximo de jogos entram em toda rodada; com um jogo a mais para uns do que para outros, às vezes sobra uma rodada.
  for (let rounds = Math.max(...left); ; rounds++) for (let attempt = 0; attempt < 40; attempt++) {
    const slate = colour(clubs, games, rounds, hash64(seed, 21, rounds * 100 + attempt));
    if (slate) return alternate(clubs, slate);
  }
}

/** Dá uma cor (rodada) a cada jogo. Quando os dois clubes não têm rodada livre em comum, troca duas cores ao longo de um caminho. */
function colour(clubs: number, games: readonly Pair[], rounds: number, seed: bigint): Pair[][] | null {
  // at[clube][rodada]: o jogo dele naquela rodada.
  const at = Array.from({ length: clubs + 1 }, () => new Array<number>(rounds).fill(-1)), of = new Array<number>(games.length).fill(-1);
  const order = games.map((_, i) => ({ i, k: hash64(seed, 1, i) })).sort((x, y) => (x.k < y.k ? -1 : 1)).map((x) => x.i);
  const put = (g: number, c: number): void => { of[g] = c; for (const t of games[g]!) at[t]![c] = g; };
  const free = (t: number): number[] => at[t]!.flatMap((g, c) => (g < 0 ? [c] : []));
  /** Inverte a e b no caminho que sai de `from` por a; falso se ele chega a `stop`. */
  const swap = (from: number, a: number, b: number, stop: number): boolean => {
    const path: number[] = [];
    for (let t = from, c = a; at[t]![c]! >= 0; c = c === a ? b : a) {
      const g = at[t]![c]!, [h, v] = games[g]!;
      path.push(g);
      t = h === t ? v : h;
      if (t === stop) return false;
    }
    const next = path.map((g) => (of[g] === a ? b : a));
    for (const g of path) for (const t of games[g]!) at[t]![of[g]!] = -1;
    path.forEach((g, i) => put(g, next[i]!));
    return true;
  };
  let budget = games.length * 60;
  const queue = [...order];
  while (queue.length) {
    if (--budget < 0) return null;
    const g = queue.shift()!, [h, v] = games[g]!, fh = free(h), fv = new Set(free(v)), shared = fh.find((c) => fv.has(c));
    if (shared !== undefined) { put(g, shared); continue; }
    let ok = false;
    for (const a of fv) { for (const b of fh) if (swap(h, a, b, v)) { put(g, a); ok = true; break; } if (ok) break; }
    if (ok) continue;
    // Beco sem saída: tira o jogo que um dos dois tem numa rodada livre do outro e tenta de novo depois.
    if (!fh.length || !fv.size) return null;
    const c = fh[Number(hash64(seed, 2, budget) % BigInt(fh.length))]!, out = at[v]![c]!;
    for (const t of games[out]!) at[t]![c] = -1;
    of[out] = -1;
    put(g, c);
    queue.push(out);
  }
  const slate: Pair[][] = Array.from({ length: rounds }, () => []);
  games.forEach((x, g) => slate[of[g]!]!.push(x));
  return slate.filter((r) => r.length);
}

/** Ordena as rodadas para ninguém jogar muitas seguidas em casa ou fora, com as mais vazias primeiro: são os jogos atrasados. */
function alternate(clubs: number, slate: Pair[][]): Pair[][] {
  const full = Math.max(...slate.map((r) => r.length)), out = slate.filter((r) => r.length < full).sort((a, b) => a.length - b.length), rest = slate.filter((r) => r.length === full);
  const streak = new Array<number>(clubs + 1).fill(0), play = (r: Pair[]): void => { for (const [h, a] of r) { streak[h] = Math.max(0, streak[h]!) + 1; streak[a] = Math.min(0, streak[a]!) - 1; } };
  out.forEach(play);
  const cost = (r: Pair[]): number => r.reduce((n, [h, a]) => n + 4 ** Math.max(0, streak[h]!) + 4 ** Math.max(0, -streak[a]!), 0);
  while (rest.length) {
    const i = rest.reduce((best, r, k) => (cost(r) < cost(rest[best]!) ? k : best), 0), [r] = rest.splice(i, 1);
    play(r!); out.push(r!);
  }
  return out;
}
