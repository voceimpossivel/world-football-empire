import type { EngineInput, EnginePlayer } from './runner.ts';

const AVERAGE = { strength: .6, passing: .6, dribbling: .6, finishing: .6, tackling: .6, positioning: .6, goalkeeping: .6, composure: .6, height: 1.8 };
const mean = (ps: EnginePlayer[], f: (p: EnginePlayer, s: typeof AVERAGE) => number): number => ps.reduce((a, p) => a + f(p, p.skills ?? AVERAGE), 0) / (ps.length || 1);

/** O que um time tem para atacar e defender, só pelos onze que começam. */
export function strength(input: EngineInput, team: 0 | 1) {
  const all = input.rosters[team].slice(0, 11), out = all.slice(1);
  return {
    attack: mean(out, (p, s) => (s.finishing + s.dribbling + s.passing + s.composure) / 4),
    defence: mean(out, (p, s) => (s.tackling + s.positioning + s.strength) / 3),
    keeper: all[0]?.skills?.goalkeeping ?? .6,
    body: mean(out, (p) => (p.maxSpeed / 8 + p.accel / 4.5 + p.stamina / .6) / 3),
    condition: mean(all, (p) => p.condition ?? 1),
    morale: mean(all, (p) => p.morale ?? 0),
  };
}

/** Variáveis dos gols esperados de `team`. A primeira é a constante. */
export function features(input: EngineInput, team: 0 | 1): number[] {
  const a = strength(input, team), b = strength(input, team ? 0 : 1);
  const home = (input.crowd ?? 0) * (team ? -1 : 1);
  return [1, home, (a.attack - b.defence) * 5, (a.attack - b.attack) * 5, (a.defence - b.defence) * 5, (b.keeper - .6) * 3, (a.body - b.body) * 5, (a.condition - b.condition) * 3, (a.morale - b.morale), a.attack * 5 - 3, b.defence * 5 - 3, (a.condition + b.condition - 2) * 3];
}
