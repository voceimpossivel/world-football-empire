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

test('ligas de ano civil, menos as de data publicada: três dias entre rodadas, fora das datas FIFA, dentro do ano e com as datas anunciadas', () => {
  const alone = regulations.WORLD_CALENDAR.filter((x) => !['MEX', 'NOR', 'SWE', 'KOR'].includes(x.code)).flatMap((x) => [x, ...(x.second ? [{ code: x.code, league: x.second.league }] : [])]);
  assert.equal(alone.length, 17);
  for (const { code, league } of alone) for (const year of ['2027', '2028', '2034']) {
    const stages = windowOf(league, year).stages!;
    assert.deepEqual(Object.keys(stages).sort(), league.stages.map((x) => x.key).sort(), code);
    for (const days of Object.values(stages)) for (const [i, d] of days.entries()) {
      if (i) assert.ok(Date.parse(d) - Date.parse(days[i - 1]!) >= 3 * 86_400_000, `${code} ${year}: ${d}`);
      assert.ok(d.startsWith(year) && d.slice(5) <= '12-12', `${code}: ${d}`);
      if (year === '2027') assert.ok(![['03-22', '03-30'], ['06-07', '06-15'], ['09-20', '10-05'], ['11-08', '11-16']].some(([x, z]) => d.slice(5) >= x! && d.slice(5) <= z!), `${code}: ${d}`);
    }
    const first = Object.values(stages)[0]!;
    for (const later of Object.values(stages).slice(1)) assert.ok(later[0]! > first.at(-1)!, `${code}: a fase seguinte começa depois da regular`);
  }
  assert.deepEqual(['CHN', 'IRL', 'KAZ'].map((c) => { const d = windowOf(of(c), '2027').stages!['liga']!; return [d.length, d[0], d.at(-1)]; }), [[30, '2027-02-28', '2027-10-24'], [36, '2027-02-07', '2027-10-31'], [30, '2027-03-07', '2027-10-31']]);
});

test('os clubes de cada liga são do país, e a maioria do elenco também', () => {
  const plan = realUniverse(7, 'all');
  for (const n of WORLD) {
    const league = plan.leagues.find((l) => l.name === n.title)!, at = plan.countries.findIndex((c) => c.code === n.code);
    assert.equal(plan.confederations[plan.countries[at]!.confederation]!.name, n.confederation);
    assert.ok(league.clubs.every((c) => plan.clubs[c]!.country === at), n.code);
    const squad = plan.players.filter((p) => league.clubs.includes(p.club));
    // Elenco real conferido pode ter menos da metade do país (a MLS tem); a maioria vale só para o gerado.
    assert.ok(squad.every((p) => Number.isInteger(p.country) && p.country >= 0 && p.country < plan.countries.length), n.code);
    const made = squad.filter((p) => p.origin !== 'public');
    if (made.length) {
      const home = made.filter((p) => p.country === at).length / made.length;
      assert.ok(home > .5 && home <= 1, `${n.code}: ${home}`);
    }
  }
});
