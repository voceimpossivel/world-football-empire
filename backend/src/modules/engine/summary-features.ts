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

/** Média de um trecho da escalação: 0 goleiro, depois a defesa, o meio e, no fim, o ataque. */
const line = (input: EngineInput, team: 0 | 1, from: number, to: number, f: (s: typeof AVERAGE) => number): number => mean(input.rosters[team].slice(from, to), (p, s) => f(s));
const forwards = (input: EngineInput, team: 0 | 1): number => line(input, team, 8, 11, (s) => (s.finishing + s.composure + s.dribbling) / 3);
const middle = (input: EngineInput, team: 0 | 1): number => line(input, team, 5, 8, (s) => (s.passing + s.composure + s.tackling) / 3);
const back = (input: EngineInput, team: 0 | 1): number => line(input, team, 1, 5, (s) => (s.tackling + s.positioning + s.strength) / 3);
/** As ordens de antes do apito: mentalidade e os três ajustes de 0 a 100. */
const tactics = (input: EngineInput, team: 0 | 1): number[] => {
  const at = (type: number): number | undefined => input.commands.find((c) => c.team === team && c.type === type && Number(c.receivedTick) === 0)?.a;
  return [(at(0) ?? 1) - 1, ((at(1) ?? 50) - 50) / 25, ((at(2) ?? 50) - 50) / 25, ((at(3) ?? 50) - 50) / 25];
};

/** Variáveis dos gols esperados de `team`. A primeira é a constante. */
export function features(input: EngineInput, team: 0 | 1): number[] {
  const other = team ? 0 : 1, a = strength(input, team), b = strength(input, other);
  const home = (input.crowd ?? 0) * (team ? -1 : 1);
  return [1, home, (a.attack - b.defence) * 5, (a.attack - b.attack) * 5, (a.defence - b.defence) * 5, (b.keeper - .6) * 3, (a.body - b.body) * 5, (a.condition - b.condition) * 3, (a.morale - b.morale), a.attack * 5 - 3, b.defence * 5 - 3, (a.condition + b.condition - 2) * 3,
    (forwards(input, team) - back(input, other)) * 4, (middle(input, team) - middle(input, other)) * 4, forwards(input, team) * 4 - 2.4, back(input, other) * 4 - 2.4,
    ...tactics(input, team), ...tactics(input, other)];
}
