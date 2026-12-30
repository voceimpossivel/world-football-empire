import assert from 'node:assert/strict';
import { test } from 'node:test';
import { realUniverse } from '../src/app/universe/real.ts';
import { WORLD } from '../src/app/universe/real-world.ts';
import { windowOf } from '../src/app/world/divisions.ts';
import { regulations } from '../src/modules/competitions/contract.ts';

const of = (code: string) => regulations.WORLD_CALENDAR.find((x) => x.code === code)!.league;

test('México, Noruega, Suécia e Coreia: rodadas nas datas de cada liga, uma data por rodada', () => {
  const days = (code: string, stage = 'liga') => windowOf(of(code), '2027').stages![stage]!;
  assert.deepEqual(['NOR', 'SWE', 'KOR'].map((c) => [days(c).length, days(c)[0], days(c).at(-1)]), [[30, '2027-03-13', '2027-12-04'], [30, '2027-04-04', '2027-11-28'], [39, '2027-02-28', '2027-12-05']]);
  assert.deepEqual([days('MEX', 'clausura').length, days('MEX', 'apertura').length, days('MEX', 'clausura_final')], [17, 17, ['2027-05-27', '2027-05-30']]);
});

test('México: na liguilla passa quem fez melhor campanha, e só a final vai à prorrogação e aos pênaltis', () => {
  const ties = of('MEX').stages.flatMap((s) => (s.kind === 'knockout' ? [[s.key, s.tie, 'extraTime' in s && s.extraTime]] : []));
  assert.deepEqual(ties.slice(0, 3), [['clausura_quartas', ['merit'], false], ['clausura_semifinal', ['merit'], false], ['clausura_final', ['penalties'], true]]);
});

test('os clubes de cada liga são do país, e a maioria do elenco também', () => {
  const plan = realUniverse(7);
  for (const n of WORLD) {
    const league = plan.leagues.find((l) => l.name === n.title)!, at = plan.countries.findIndex((c) => c.code === n.code);
    assert.equal(plan.confederations[plan.countries[at]!.confederation]!.name, n.confederation);
    assert.ok(league.clubs.every((c) => plan.clubs[c]!.country === at), n.code);
    const squad = plan.players.filter((p) => league.clubs.includes(p.club)), home = squad.filter((p) => p.country === at).length / squad.length;
    assert.ok(home > .5 && home < 1, `${n.code}: ${home}`);
  }
});
