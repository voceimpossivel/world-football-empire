import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Rng } from '../src/app/universe/rng.ts';
import { drawEuro, drawPlayOffs, playOffs } from '../src/app/world/euro.ts';
import { regulations } from '../src/modules/competitions/contract.ts';
import { progress, type Entrant, type Progress, type Regulation, type StageResult } from '../src/modules/competitions/tournament.ts';

const { EURO, EURO_HEADS, EURO_HOSTS, EURO_PLAYOFFS_2, EURO_PLAYOFFS_3, EURO_PLAYOFFS_4, EURO_QUALIFIERS, EURO_RANKING, LEAGUE_WINNERS, NATION_DATES } = regulations;
const hosts: readonly string[] = EURO_HOSTS;
/** Joga tudo: vence quem vem antes na lista. */
const play = (r: Regulation, pools: Record<string, string[]>, order: readonly string[]): Progress => {
  const entrants: Entrant[] = Object.entries(pools).flatMap(([pool, l]) => l.map((teamId) => ({ teamId, pool, country: teamId, seed: 0 }))).map((e, i) => ({ ...e, seed: i + 1 }));
  let p = progress(r, entrants, 3n, []);
  for (let n = 0; !p.finished && n < 12; n++) p = progress(r, entrants, 3n, p.games.map((g): StageResult => { const home = order.indexOf(g.homeTeamId) < order.indexOf(g.awayTeamId); return { round: g.round, slot: g.slot, leg: g.leg, homeScore: home ? 1 : 0, awayScore: home ? 0 : 1 }; }));
  return p;
};
/** Uma classificação geral com as sedes nestas colocações. */
const table = (at: Record<string, number>): string[] => {
  const out = EURO_RANKING.filter((c) => !(c in at));
  for (const [c, i] of Object.entries(at).sort((a, b) => a[1] - b[1])) out.splice(i - 1, 0, c);
  return out;
};

test('repescagem: as vagas das sedes mudam o número de seleções e de caminhos', () => {
  // Todas dentro; uma fora; as quatro fora, uma delas entre os piores segundos.
  for (const [at, used, left, size, regulation] of [
    [{ ENG: 1, WAL: 2, IRL: 13, SCO: 14 }, [], 4, 8, EURO_PLAYOFFS_4], [{ ENG: 1, WAL: 2, IRL: 13, SCO: 30 }, ['SCO'], 4, 12, EURO_PLAYOFFS_3],
    [{ ENG: 22, WAL: 30, IRL: 31, SCO: 32 }, ['ENG', 'WAL'], 3, 8, EURO_PLAYOFFS_2],
  ] as const) {
    const overall = table(at), direct = overall.slice(0, 20), p = playOffs(overall, direct, overall.slice(12, 24)), all = [...p.seconds, ...p.league];
    assert.deepEqual([p.hosts, p.seconds.length, all.length, new Set([...direct, ...p.hosts, ...all]).size], [used, left, size, 20 + used.length + size]);
    // Vencedor de grupo da Liga das Nações ainda de fora vem antes de qualquer outro.
    const open = LEAGUE_WINNERS.filter((c) => ![...direct, ...p.hosts, ...p.seconds].includes(c));
    assert.ok(p.league.every((c) => LEAGUE_WINNERS.includes(c)) || open.every((c) => p.league.includes(c)));
    for (let n = 0; n < 40; n++) {
      const rng = new Rng(`teste/${n}`), draw = drawPlayOffs(p, (l) => rng.shuffle(l));
      assert.equal(draw.regulation, regulation);
      assert.deepEqual(Object.values(draw.pools).flat().sort(), [...all].sort());
      assert.ok(Object.values(draw.pools).every((x) => x.filter((c) => hosts.includes(c) || c === 'NIR').length < 2), JSON.stringify(draw.pools));
      const end = play(regulation, draw.pools, EURO_RANKING);
      assert.deepEqual([end.finished, end.awards['euro']!.length], [true, 4 - used.length]);
      assert.ok(end.stages.every((s) => NATION_DATES[regulation.name]![s.key]));
      if (regulation === EURO_PLAYOFFS_4) assert.ok(end.stages.every((s) => p.seconds.includes(s.ties[0]!.homeTeamId) !== p.seconds.includes(s.ties[0]!.awayTeamId)));
      // No caminho, o pote 1 recebe o pote 4, o 2 recebe o 3, e a final é na casa de quem venceu o primeiro jogo.
      else for (const [k, [a, b, c, d]] of Object.entries(draw.pools)) assert.deepEqual(end.stages.find((s) => s.key === `${k}_semifinal`)!.ties.map((t) => [t.homeTeamId, t.awayTeamId]), [[a, d], [b, c]]);
    }
  }
});

test('Euro: as sedes nos grupos delas, um de cada pote, e a chave publicada com os terceiros', () => {
  const thirds = (EURO.stages.find((s) => s.key === 'oitavas') as { slots: { thirds: Record<string, string> } }).slots.thirds;
  // 1B pega o terceiro de A, D, E ou F; 1F, de A, B ou C; 1E, de A a D; 1C, de D, E ou F.
  const may = ['ADEF', 'ABC', 'ABCD', 'DEF'];
  assert.equal(Object.keys(thirds).length, 15);
  for (const [k, v] of Object.entries(thirds)) assert.ok([...v].sort().join('') === k && [...v].every((c, i) => may[i]!.includes(c)), `${k} ${v}`);
  const teams = EURO_RANKING.slice(0, 24);
  for (let n = 0; n < 40; n++) {
    const rng = new Rng(`euro/${n}`), pools = drawEuro(teams, (l) => rng.shuffle(l));
    assert.deepEqual(Object.values(pools).flat().sort(), [...teams].sort());
    for (const [c, k] of Object.entries(EURO_HEADS)) if (teams.includes(c)) assert.equal(pools[k]![0], c);
    const end = play(EURO, pools, EURO_RANKING);
    assert.deepEqual([end.finished, end.championTeamId, end.games.length], [true, EURO_RANKING[0], 51]);
  }
  assert.deepEqual(new Set(Object.keys(NATION_DATES[EURO.name]!)), new Set(EURO.stages.map((s) => s.key)));
});

test('eliminatórias: a classificação geral tem as 54, cada uma uma vez', () => {
  const awards = Object.entries(EURO_QUALIFIERS.awards!).filter(([k]) => k.startsWith('colocacao_')).map(([, [s]]) => (s as unknown as { stages: string[] }).stages.length);
  assert.deepEqual(awards, [12, 12, 12, 12, 6]);
});
