/**
 * Partida resumida, só nos mundos que a ligam (world.universe.summary_matches), para jogo sem clube de gente:
 * em vez dos 50 passos por segundo do motor, sorteia minuto a minuto gols, cartões, lesões e trocas, com taxas medidas no motor.
 * A mesma entrada dá sempre o mesmo resultado, e por isso dá para refazer e conferir. Táticas e formação não pesam aqui.
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { protocol, type EngineInput, type EngineResult, type PlayerStats } from './runner.ts';
import { features } from './summary-features.ts';

interface Model {
  rules: number; weights: number[]; assisted: number; own: number; ticks: number[];
  per90: Record<'goals' | 'assists' | 'yellow' | 'red' | 'second' | 'injury' | keyof Omit<PlayerStats, 'goals' | 'assists' | 'day'>, number>[];
}
let model: Model | undefined;
const load = (): Model => (model ??= JSON.parse(readFileSync(new URL('./summary-model.json', import.meta.url), 'utf8')) as Model);

// Calibração contra o motor: semente 7 (3 dias de fevereiro, 502 jogos) e semente 101 (3 dias, 250 jogos). Lesões somadas: 486 contra 515 do motor.
export const SUMMARY_VERSION = 'summary-6';
const MINUTE = 3000;

function random(seed: Buffer): () => number {
  let [a, b, c, d] = [0, 4, 8, 12].map((i) => seed.readUInt32LE(i)) as [number, number, number, number];
  return () => { // sfc32
    const t = (((a + b) | 0) + d) | 0;
    d = (d + 1) | 0; a = b ^ (b >>> 9); b = (c + (c << 3)) | 0; c = (c << 21) | (c >>> 11); c = (c + t) | 0;
    return (t >>> 0) / 4294967296;
  };
}

export function summarize(input: EngineInput): EngineResult {
  const m = load(), seed = createHash('sha256').update(protocol(input)).digest(), next = random(seed);
  const pick = <T>(items: T[], weight: (x: T) => number): T | undefined => {
    let total = 0; for (const x of items) total += weight(x);
    let r = next() * total;
    for (const x of items) if ((r -= weight(x)) <= 0 && weight(x) > 0) return x;
    return undefined;
  };
  const poisson = (mean: number): number => { let n = 0, p = next(); const l = Math.exp(-mean); while (p > l) { p *= next(); n++; } return n; };
  const expected = ([0, 1] as const).map((t) => Math.exp(features(input, t).reduce((s, x, i) => s + x * m.weights[i]!, 0)));
  const events: EngineResult['events'] = [{ tick: 0, type: 'match_started', team: -1, seq: 0, detail: '' }];
  const score: [number, number] = [0, 0];
  interface On { index: number; slot: number; from: number; to: number; booked: boolean }
  const squads = ([0, 1] as const).map((t) => ({
    on: input.rosters[t].slice(0, 11).map((_, i): On => ({ index: i, slot: i, from: 0, to: -1, booked: false })), all: [] as On[],
    used: new Set<number>(), subs: 0, out: 0,
    orders: input.commands.filter((c) => c.team === t && c.type === 4).sort((a, b) => Number(a.receivedTick) - Number(b.receivedTick) || a.seq - b.seq),
  }));
  for (const s of squads) { s.all = [...s.on]; for (const p of s.on) s.used.add(p.index); }
  const allowed = (when: number, t: 0 | 1): boolean => {
    const d = score[t] - score[1 - t]!, men = squads[t]!.on.length - squads[1 - t]!.on.length;
    return [true, d < 0, d === 0, d > 0, d <= -2, d >= 2, men < 0, men > 0][when] ?? true;
  };
  const swap = (t: 0 | 1, out: On, index: number, tick: number): void => {
    const s = squads[t]!, come: On = { index, slot: out.slot, from: tick, to: -1, booked: false };
    out.to = tick; s.on[s.on.indexOf(out)] = come; s.all.push(come); s.used.add(index); s.subs++;
    events.push({ tick, type: 'substitution', team: t, seq: 0, detail: `out=${out.index} in=${index}` });
  };
  const remove = (t: 0 | 1, p: On, tick: number): void => { p.to = tick; squads[t]!.on.splice(squads[t]!.on.indexOf(p), 1); };
  const skill = (t: 0 | 1, p: On, key: 'finishing' | 'passing'): number => input.rosters[t][p.index]?.skills?.[key] ?? .6;

  const minute = (at: number, rate: number): void => {
    for (const t of [0, 1] as const) {
      const s = squads[t]!, o = (1 - t) as 0 | 1, tick = at * MINUTE + Math.floor(next() * MINUTE);
      for (const c of s.orders.filter((c) => Number(c.receivedTick) <= at * MINUTE)) {
        s.orders.splice(s.orders.indexOf(c), 1);
        const out = s.on.find((p) => p.index === c.a);
        if (out && !s.used.has(c.b) && c.b < input.rosters[t].length && s.subs < input.maxSubs && allowed(c.when ?? 0, t)) swap(t, out, c.b, tick);
      }
      for (const p of [...s.on]) {
        const r = m.per90[p.slot]!;
        if (next() < 0.26 * r.red / 90) { events.push({ tick, type: 'red_card', team: t, seq: 0, detail: `player=${p.index} reason=serious_foul` }); remove(t, p, tick); continue; }
        // Quem já tem amarelo se cuida: o segundo sai na frequência medida para ele.
        if (next() < 0.88 * r.yellow * (p.booked ? 0.31 : 1.18) / 90) {
          events.push({ tick, type: 'yellow_card', team: t, seq: 0, detail: `player=${p.index}` });
          if (p.booked) { events.push({ tick, type: 'red_card', team: t, seq: 0, detail: `player=${p.index} reason=second_yellow` }); remove(t, p, tick); continue; }
          p.booked = true;
        }
        if (next() < 0.75 * r.injury / 90 * (1.6 - .6 * (input.rosters[t][p.index]?.condition ?? 1))) {
          events.push({ tick, type: 'injury', team: t, seq: 0, detail: `player=${p.index} kind=${next() < .5 ? 'strain' : 'contact'}` });
          const bench = input.rosters[t].map((_, i) => i).find((i) => i >= 11 && !s.used.has(i) && !s.orders.some((c) => c.b === i));
          if (bench !== undefined && s.subs < input.maxSubs) swap(t, p, bench, tick); else remove(t, p, tick);
        }
      }
      // Cada homem a menos tira um quarto do ataque e dá um quarto ao rival.
      const short = 11 - s.on.length, extra = 11 - squads[o]!.on.length;
      for (let n = poisson(0.96 * expected[t]! * rate * (score[0] === score[1] ? 1.01 : 1) * .75 ** short * 1.25 ** extra); n > 0; n--) {
        score[t]++;
        if (next() < m.own) {
          const p = pick(squads[o]!.on, (x) => (x.slot >= 1 && x.slot <= 4 ? 1 : .1));
          events.push({ tick, type: 'goal', team: t, seq: 0, detail: p ? `player=${p.index} own=1` : '' });
          continue;
        }
        const by = pick(s.on, (x) => m.per90[x.slot]!.goals * (skill(t, x, 'finishing') + .1) ** 3.5);
        const from = next() < m.assisted ? pick(s.on.filter((x) => x !== by), (x) => m.per90[x.slot]!.assists * (skill(t, x, 'passing') + .1) ** 2) : undefined;
        events.push({ tick, type: 'goal', team: t, seq: 0, detail: by ? `player=${by.index}${from ? ` assist=${from.index}` : ''}` : '' });
      }
    }
  };
  // Há jogo travado e jogo aberto para os dois lados. Com o placar igual os dois buscam mais o gol: sem isto, saem empates demais.
  const tempo = .8 + .4 * next();
  for (let at = 0; at < 90; at++) minute(at, tempo / 90);
  const regularScore: [number, number] = [score[0], score[1]];
  const level = (): boolean => !!(input.extraTime || input.shootout) && score[0] + (input.aggregate?.[0] ?? 0) === score[1] + (input.aggregate?.[1] ?? 0);
  let end = 90;
  if (input.extraTime && level()) { for (let at = 90; at < 120; at++) minute(at, tempo / 90); end = 120; }
  let penalties: [number, number] | undefined;
  if (input.shootout && level()) {
    penalties = [0, 0];
    for (let kick = 0; kick < 5 || penalties[0] === penalties[1]; kick++) for (const t of [0, 1] as const) if (next() < .76) penalties[t]++;
  }
  const spread = m.ticks[Math.floor(next() * m.ticks.length)]!;
  const ticks = spread + (end - 90) * MINUTE;
  events.push({ tick: ticks, type: 'full_time', team: -1, seq: 0, detail: '' });
  events.sort((a, b) => a.tick - b.tick);

  const count = (t: number, type: string, index: number, key = 'player'): number => events.filter((e) => e.team === t && e.type === type && new RegExp(`(?:^| )${key}=${index}(?: |$)`).test(e.detail) && !e.detail.includes('own=1')).length;
  const players = ([0, 1] as const).map((t) => input.rosters[t].map((_, index): PlayerStats => {
    const p = squads[t]!.all.find((x) => x.index === index);
    const zero = { goals: 0, assists: 0, shots: 0, onTarget: 0, passes: 0, completed: 0, tackles: 0, tacklesWon: 0, interceptions: 0, fouls: 0, saves: 0, touches: 0, distance: 0, day: 0 };
    if (!p) return zero;
    const r = m.per90[p.slot]!, part = ((p.to < 0 ? ticks : p.to) - p.from) / 270_000, goals = count(t, 'goal', index), assists = count(t, 'goal', index, 'assist');
    const onTarget = goals + poisson(Math.max(0, r.onTarget - r.goals) * part), shots = onTarget + poisson(Math.max(0, r.shots - r.onTarget) * part);
    const passes = poisson(r.passes * part), tackles = poisson(r.tackles * part);
    return {
      goals, assists, shots, onTarget, passes, completed: Math.round(passes * (r.passes ? r.completed / r.passes : 0)), tackles, tacklesWon: Math.round(tackles * (r.tackles ? r.tacklesWon / r.tackles : 0)),
      interceptions: poisson(r.interceptions * part), fouls: poisson(r.fouls * part), saves: poisson(r.saves * part), touches: poisson(r.touches * part), distance: Math.round(r.distance * part), day: 0,
    };
  })) as [PlayerStats[], PlayerStats[]];
  const hash = createHash('sha256').update(JSON.stringify([events, score, players])).digest('hex').slice(0, 16);
  return { engineVersion: SUMMARY_VERSION, engineBuild: 'summary', rulesVersion: input.rules ?? m.rules, stateFormat: 5, ticks, hash, trackPeriod: 500, track: hash, score, regularScore, ...(penalties ? { penalties } : {}), events, players };
}
