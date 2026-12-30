import { doubleRoundRobin, hash64, shuffle } from './draw.ts';
import type { Opening } from './tournament.ts';

type Pair = readonly [number, number];

/**
 * Tabela do que falta de um campeonato de dois a quatro turnos: cada jogo ainda não disputado cai numa rodada, sem clube repetido nela, no menor número de rodadas
 * que a busca achar. A ordem real dos jogos não é seguida. Puro: os mesmos placares e a mesma semente dão a mesma tabela.
 */
export function remainingRounds(clubs: number, played: Opening['played'], seed: bigint, legs = 2): Pair[][] {
  const done = new Map<string, number>(), games: Pair[] = [], each = Math.floor(legs / 2), hosts = new Array<number>(clubs + 1).fill(0);
  for (const [h, a] of played) { done.set(`${h}/${a}`, (done.get(`${h}/${a}`) ?? 0) + 1); hosts[h]!++; }
  const add = (h: number, a: number): void => { games.push([h, a]); hosts[h]!++; };
  for (let h = 1; h <= clubs; h++) for (let a = 1; a <= clubs; a++) if (h !== a) for (let n = done.get(`${h}/${a}`) ?? 0; n < each; n++) add(h, a);
  // Número ímpar de turnos: o jogo a mais é na casa de quem recebeu menos vezes.
  if (legs % 2) for (let h = 1; h <= clubs; h++) for (let a = h + 1; a <= clubs; a++) if ([`${h}/${a}`, `${a}/${h}`].every((k) => (done.get(k) ?? 0) <= each)) { if (hosts[a]! < hosts[h]!) add(a, h); else add(h, a); }
  if (!games.length) return [];
  const left = new Array<number>(clubs + 1).fill(0);
  for (const [h, a] of games) { left[h]!++; left[a]!++; }
  const least = Math.max(...left, Math.ceil(games.length / Math.floor(clubs / 2)));
  for (let rounds = least; ; rounds++) for (let attempt = 0; attempt < 8; attempt++) {
    const slate = colour(clubs, games, rounds, hash64(seed, 21, rounds * 100 + attempt));
    if (slate) return alternate(clubs, slate);
  }
}

/** Um turno: cada clube enfrenta os outros uma vez. */
export const singleTurn = (clubs: number, seed: bigint): Pair[][] =>
  doubleRoundRobin(shuffle(Array.from({ length: clubs }, (_, i) => i + 1), seed)).slice(0, clubs - 1).map((r) => r.map((g) => [g.home, g.away] as const));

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
  const pick = (n: number): number => Number(hash64(seed, 2, budget) % BigInt(n)), queue = [...order];
  while (queue.length) {
    if (--budget < 0) return null;
    const g = queue.shift()!, [h, v] = games[g]!, fh = free(h), fv = free(v), shared = fh.filter((c) => fv.includes(c));
    if (shared.length) { put(g, shared[pick(shared.length)]!); continue; }
    let ok = false;
    for (const a of fv) { for (const b of fh) if (swap(h, a, b, v)) { put(g, a); ok = true; break; } if (ok) break; }
    if (ok) continue;
    // Beco sem saída: mexe em outro canto, trocando duas rodadas a partir de um clube que só joga numa delas, e tenta de novo depois.
    const ends: [number, number, number][] = [];
    for (let t = 1; t <= clubs; t++) if (t !== h && t !== v) { const f = free(t); for (const b of f) for (const a of fv) if (at[t]![a]! >= 0) ends.push([t, a, b]); }
    if (ends.length) swap(...ends[pick(ends.length)]!, 0);
    queue.push(g);
  }
  const slate: Pair[][] = Array.from({ length: rounds }, () => []);
  games.forEach((x, g) => slate[of[g]!]!.push(x));
  return slate.filter((r) => r.length);
}

/** Ordena as rodadas para ninguém jogar muitas seguidas em casa ou fora. As incompletas vêm primeiro: são os jogos atrasados. */
function alternate(clubs: number, slate: Pair[][]): Pair[][] {
  const full = Math.max(...slate.map((r) => r.length)), late = slate.filter((r) => r.length < full).sort((a, b) => a.length - b.length), out = [...late, ...slate.filter((r) => r.length === full)];
  const cost = (): number => {
    const streak = new Array<number>(clubs + 1).fill(0);
    let n = 0;
    for (const r of out) for (const [h, a] of r) { streak[h] = Math.max(0, streak[h]!) + 1; streak[a] = Math.min(0, streak[a]!) - 1; n += 4 ** streak[h]! + 4 ** -streak[a]!; }
    return n;
  };
  for (let best = cost(), better = true; better;) {
    better = false;
    for (let i = late.length; i < out.length; i++) for (let j = i + 1; j < out.length; j++) {
      [out[i], out[j]] = [out[j]!, out[i]!];
      const now = cost();
      if (now < best) { best = now; better = true; } else [out[i], out[j]] = [out[j]!, out[i]!];
    }
  }
  return out;
}
