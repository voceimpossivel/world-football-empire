import test from 'node:test';
import assert from 'node:assert/strict';
import { regulations, remainingRounds } from '../src/modules/competitions/contract.ts';
import { windowOf } from '../src/app/world/divisions.ts';
import { entrants } from '../src/app/universe/clubs/index.ts';
import { SINGLE as EUROPEAN } from '../src/app/universe/real-europe.ts';
import { FAR } from '../src/app/universe/real-world.ts';
import { finalTable, progress, type Opening, type Progress, type StageResult } from '../src/modules/competitions/tournament.ts';

const SINGLE = [...EUROPEAN, ...FAR];
const play = (code: string, opening: Opening | null, seed = 5n): { p: Progress; clubs: string[]; at: (key: string) => Progress['stages'][number] } => {
  const n = SINGLE.find((x) => x.code === code)!, clubs = entrants(code, n.list, 2027).map((c) => c.id), results: StageResult[] = [];
  const list = clubs.map((teamId, i) => ({ teamId, pool: 'clubes', seed: i + 1, country: code, region: null }));
  for (;;) {
    const p = progress(n.first, list, seed, results, opening), left = p.games.filter((g) => !results.some((x) => x.round === g.round && x.slot === g.slot && x.leg === g.leg));
    if (!left.length) return { p, clubs, at: (key) => p.stages.find((s) => s.key === key)! };
    for (const [i, g] of left.entries()) results.push({ round: g.round, slot: g.slot, leg: g.leg, homeScore: (results.length * 7919 + i) % 4, awayScore: (results.length * 104729 >> 2) % 3, penalties: [5, 4] });
  }
};
const underway = (code: string): Opening => {
  const n = SINGLE.find((x) => x.code === code)!, clubs = entrants(code, n.list, 2027).map((c) => c.id), c = n.results.competitions.find((x) => x.competition === n.list)!, at = (id: string): number => clubs.indexOf(id) + 1;
  const played = c.results.map(([h, a, x, y]) => [at(h), at(a), x, y] as const);
  assert.ok(played.every(([h, a]) => h && a), code);
  return { played, rounds: remainingRounds(clubs.length, played, 7n, (n.first.stages[0] as { legs: number }).legs), deductions: (c.deductions ?? []).map(([id, points]) => [at(id), points] as const) };
};

test('ligas de uma divisão que atravessam o ano: do meio da temporada real ao campeão, cada par se enfrenta o número certo de vezes', () => {
  for (const n of SINGLE) {
    const o = underway(n.code), size = n.first.pools['clubes']!, legs = (n.first.stages[0] as { legs: number }).legs, { p, clubs } = play(n.code, o), met = new Map<string, number>(), hosted = new Map<string, number>();
    for (const [h, a] of [...o.played, ...o.rounds.flat()]) {
      const k = [h, a].sort((x, y) => x - y).join('/');
      met.set(k, (met.get(k) ?? 0) + 1); hosted.set(`${h}/${a}`, (hosted.get(`${h}/${a}`) ?? 0) + 1);
    }
    assert.ok(met.size === size * (size - 1) / 2 && [...met.values()].every((x) => x === legs) && [...hosted.values()].every((x) => x <= Math.ceil(legs / 2)), n.code);
    assert.ok(o.rounds.every((r) => new Set(r.flat()).size === r.length * 2), n.code);
    assert.ok(p.championTeamId && p.stages[0]!.groups[0]!.every((r) => r.played === (size - 1) * legs), n.code);
    const table = finalTable(p, n.first);
    assert.deepEqual([table[0]!.teamId, table.map((r) => r.position), table.map((r) => r.teamId).sort()], [p.championTeamId, clubs.map((_, i) => i + 1), [...clubs].sort()], n.code);
    if (n.extra) assert.equal(p.awards['vaga_europeia']!.length, 1, n.code);
  }
});

test('temporada inteira de três e de quatro turnos: mandos divididos e nenhum confronto repetido na virada', () => {
  for (const [code, games] of [['SCO', 33], ['SUI', 33], ['CRO', 36]] as const) {
    const { p, clubs } = play(code, null), league = p.games.filter((g) => g.stage === 'liga'), per = clubs.length / 2;
    assert.equal(league.length, games * per, code);
    for (const c of clubs) assert.ok(Math.abs(league.filter((g) => g.homeTeamId === c).length - games / 2) <= .5, code);
    const pairs = (r: number): string[] => league.filter((g) => g.round === r).map((g) => [g.homeTeamId, g.awayTeamId].sort().join('/')), turn = 2 * (clubs.length - 1);
    assert.equal(pairs(turn).filter((x) => pairs(turn + 1).includes(x)).length, 0, code);
  }
});

test('fase final: leva os pontos da regular, pela metade no grupo do meio da Grécia, e a punição não é cobrada duas vezes', () => {
  const o = underway('GRE'), { p, at } = play('GRE', o), regular = new Map(at('liga').groups[0]!.map((r) => [r.teamId, r.points]));
  for (const key of ['titulo', 'europa', 'permanencia']) for (const r of at(key).groups[0]!) {
    const own = p.games.filter((g) => g.stage === key && [g.homeTeamId, g.awayTeamId].includes(r.teamId)).length;
    assert.ok(r.played === 26 + own, key);
    const base = key === 'europa' ? Math.ceil(regular.get(r.teamId)! / 2) : regular.get(r.teamId)!;
    assert.ok(r.points >= base && r.points <= base + 3 * own, `${key} ${r.teamId}`);
  }
  assert.deepEqual([at('titulo').groups[0]!.length, at('europa').groups[0]!.length, at('permanencia').groups[0]!.length], [4, 4, 6]);
  const volos = at('liga').groups[0]!.find((r) => r.teamId === 'gre-volos')!, won = volos.won * 3 + volos.drawn;
  assert.equal(volos.points, won - 3);
  const later = p.stages.slice(1).flatMap((s) => s.groups.flat()).find((r) => r.teamId === 'gre-volos')!, full = later.won * 3 + later.drawn;
  assert.equal(later.points, full - 3 - (at('europa').groups[0]!.includes(later) ? Math.floor(volos.points / 2) : 0));
});

test('jogo extra pela vaga europeia: na Dinamarca o quarto recebe; na Áustria, o primeiro do grupo de baixo', () => {
  const den = play('DEN', null), aut = play('AUT', null);
  assert.deepEqual([den.at('vaga1').ties[0]!.homeTeamId, den.at('vaga1').ties[0]!.awayTeamId], [den.at('titulo').groups[0]![3]!.teamId, den.at('permanencia').groups[0]![0]!.teamId]);
  assert.deepEqual([aut.at('vaga1').ties[0]!.homeTeamId, aut.at('vaga1').ties[0]!.awayTeamId], [aut.at('permanencia').groups[0]![0]!.teamId, aut.at('titulo').groups[0]![3]!.teamId]);
  // O terceiro decide em casa.
  assert.equal(aut.at('vaga2').ties[0]!.awayTeamId, aut.at('titulo').groups[0]![2]!.teamId);
});

test('datas dessas ligas: três dias entre rodadas, nada em data FIFA e todas acabam antes de junho reabrir', () => {
  for (const { first, code } of SINGLE) for (const [y, left] of [['2027', undefined], ['2027', underway(code).rounds.length], ['2028', undefined], ['2035', undefined]] as const) {
    const w = windowOf(first, y, left), days = Object.values(w.stages!);
    for (const list of days) for (const [i, d] of list.entries()) if (i) assert.ok(Date.parse(d) - Date.parse(list[i - 1]!) >= 3 * 86_400_000, `${first.name} ${y}: ${d}`);
    if (left) assert.ok(days.flat().every((d) => d >= '2027-01-10'), first.name);
    if (y === '2027') for (const d of days.flat()) assert.ok(!(d >= '2027-03-22' && d <= '2027-03-30'), `${first.name}: ${d}`);
    assert.ok(days.flat().every((d) => d.slice(5) >= '07-10' || d.slice(5) <= '06-07'), first.name);
  }
  assert.equal(new Set(regulations.REGULATIONS.map((r) => `${r.name}/${r.version}/${r.pools['clubes']}`)).size >= regulations.EUROPE_SINGLE.length, true);
});

test('formatos novos: turno único no Egito, sete rodadas finais embaixo na Sérvia, metade dos pontos na Romênia e finais na Austrália', () => {
  const egy = play('EGY', underway('EGY')), srb = play('SRB', null), rou = play('ROU', null), aus = play('AUS', underway('AUS'));
  const own = (p: Progress, key: string, team: string): number => p.games.filter((g) => g.stage === key && [g.homeTeamId, g.awayTeamId].includes(team)).length;
  assert.deepEqual([egy.at('titulo'), egy.at('permanencia'), srb.at('titulo'), srb.at('permanencia'), rou.at('titulo'), rou.at('permanencia')].map((s, i) => [s.groups[0]!.length, own([egy, egy, srb, srb, rou, rou][i]!.p, s.key, s.groups[0]![0]!.teamId)]),
    [[6, 5], [14, 13], [6, 5], [8, 7], [6, 10], [10, 9]]);
  const regular = new Map(rou.at('liga').groups[0]!.map((r) => [r.teamId, r.points]));
  for (const r of rou.at('titulo').groups[0]!) assert.ok(r.points >= Math.ceil(regular.get(r.teamId)! / 2) && r.points <= Math.ceil(regular.get(r.teamId)! / 2) + 30);
  assert.deepEqual([rou.at('vaga2').ties[0]!.homeTeamId], [rou.at('titulo').groups[0]![3]!.teamId]);
  const table = aus.at('liga').groups[0]!.map((r) => r.teamId), semi = aus.at('semifinal').ties.flatMap((t) => [t.homeTeamId, t.awayTeamId]);
  assert.ok(semi.includes(table[0]!) && semi.includes(table[1]!) && semi.every((t) => table.indexOf(t!) < 6));
  assert.deepEqual(aus.at('eliminatoria').ties.map((t) => [t.homeTeamId, t.awayTeamId].map((x) => table.indexOf(x!) + 1).sort()).sort(), [[3, 6], [4, 5]]);
});
