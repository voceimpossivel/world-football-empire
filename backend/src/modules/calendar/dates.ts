// Distribuição de rodadas em datas. Função pura; dias são inteiros contados desde 1970.
export const toDay = (iso: string): number => Date.parse(`${iso}T00:00:00Z`) / 86_400_000;
export const toIso = (day: number): string => new Date(day * 86_400_000).toISOString().slice(0, 10);

export interface Slate {
  /** Rodadas em ordem; cada jogo é o par de equipes. */
  rounds: (readonly [string, string])[][];
  /** Dias em que cada equipe já joga, em qualquer competição. */
  busy: ReadonlyMap<string, readonly number[]>;
  first: number; last: number;
  /** Dia ideal de cada rodada. */
  targets: number[];
  /** Diferença mínima, em dias, entre dois jogos da mesma equipe: 3 permite sábado e terça. */
  rest: number;
  /** Quanto uma rodada inteira pode se afastar do dia ideal antes de cada jogo passar a procurar o seu. Sem o campo, não há limite. */
  drift?: number;
}

/** Dia de cada jogo, ou null se a janela não comporta. */
export function placeRounds(s: Slate): number[][] | null {
  const whole = wholeRounds(s), { drift } = s;
  // Um só clube ocupado não deve tirar a rodada de todos da data-base.
  if (whole && (drift === undefined || whole.every((r, i) => r.every((d) => Math.abs(d - Math.max(s.first, s.targets[i]!)) <= drift)))) return whole;
  return (whole && gameByGame(s, true)) ?? whole ?? gameByGame(s, true) ?? gameByGame(s, false);
}

/** Cada rodada inteira em um dia, com a menor soma de distâncias aos dias ideais. */
function wholeRounds({ rounds, busy, first, last, targets, rest }: Slate): number[][] | null {
  const width = last - first + 1;
  const from: Int32Array[] = []; // from[i][d]: melhor dia da rodada i entre os que vão até d
  let before = new Float64Array(Math.max(width, 0)); // custo mínimo das rodadas anteriores terminando até o dia d
  for (const [i, round] of rounds.entries()) {
    const blocked = new Uint8Array(before.length);
    for (const team of round.flat()) for (const b of busy.get(team) ?? [])
      for (let d = Math.max(b - rest + 1, first); d <= Math.min(b + rest - 1, last); d++) blocked[d - first] = 1;
    const best = new Float64Array(before.length).fill(Infinity), pick = new Int32Array(before.length).fill(-1);
    for (let d = 0; d < width; d++) {
      const prior = i === 0 ? 0 : d >= rest ? before[d - rest]! : Infinity;
      const cost = blocked[d] ? Infinity : prior + Math.abs(first + d - targets[i]!);
      const keep = d > 0 ? best[d - 1]! : Infinity;
      if (cost < keep) { best[d] = cost; pick[d] = d; } else { best[d] = keep; pick[d] = d > 0 ? pick[d - 1]! : -1; }
    }
    from.push(pick);
    before = best;
  }
  const days: number[] = [];
  for (let i = rounds.length - 1, d = width - 1; i >= 0; i--) {
    const at = d < 0 ? -1 : from[i]![d]!;
    if (at < 0) return null;
    days[i] = first + at;
    d = at - rest;
  }
  return rounds.map((r, i) => r.map(() => days[i]!));
}

/** Sem dia comum para a rodada, cada jogo procura o seu, sem inverter a ordem das rodadas de uma equipe. */
function gameByGame({ rounds, busy, first, last, targets, rest }: Slate, nearTarget: boolean): number[][] | null {
  const taken = new Map<string, number[]>([...busy].map(([t, d]) => [t, [...d]]));
  const previous = new Map<string, number>();
  const out: number[][] = [];
  for (const [i, round] of rounds.entries()) {
    const days: number[] = [];
    for (const teams of round) {
      const free = (d: number): boolean => teams.every((t) => (taken.get(t) ?? []).every((b) => Math.abs(b - d) >= rest));
      let best: number | null = null;
      for (let d = Math.max(first, ...teams.map((t) => (previous.get(t) ?? -Infinity) + rest)); d <= last; d++) {
        if (!free(d)) continue;
        if (best === null || Math.abs(d - targets[i]!) < Math.abs(best - targets[i]!)) best = d;
        if (!nearTarget || d >= targets[i]!) break;
      }
      if (best === null) return null;
      for (const t of teams) { taken.set(t, [...(taken.get(t) ?? []), best]); previous.set(t, best); }
      days.push(best);
    }
    out.push(days);
  }
  return out;
}
