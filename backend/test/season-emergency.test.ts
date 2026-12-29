import test from 'node:test';
import assert from 'node:assert/strict';
import { CATEGORIES, POSITIONS, PROFILES, smallUniverse, type Category } from '../src/app/universe/generate.ts';
import { MAX_AGE, planSeason, rngOf, SQUAD, type Athlete, type Club, type SeasonPlan, type World } from '../src/app/world/season-plan.ts';
import { freshDb } from './support.ts';
import { liveYear, world } from './season-support.ts';

const NAMES = { given: Array.from({ length: 60 }, (_, i) => `Nome${'abcdefghij'[i % 10]}${'klmnop'[Math.floor(i / 10)]}`), family: Array.from({ length: 200 }, (_, i) => `Sobre${'abcdefghij'[i % 10]}${'klmnopqrstuvwxyzabcd'[Math.floor(i / 10)]}`) };
/** Um mundo sorteado e desfalcado: elencos de zero ao máximo, com goleiros raros, idades na borda e contratos acabando. */
function starved(seed: number): World {
  const r = rngOf(String(seed), 'faminto', ''), clubs: Club[] = [], athletes: Athlete[] = [];
  for (let c = 0; c < 6; c++) {
    const club: Club = {
      id: String(c), name: `Clube ${c}`, control: r.chance(.3) ? 'human' : 'ai', reputation: r.int(12, 95), profile: r.pick(PROFILES), country: String(c % 2), confederation: '1',
      categories: new Set(CATEGORIES), budget: { men_first: r.int(1, 9) * 1e8, men_u20: 1e7, men_u17: 3e6 },
    };
    clubs.push(club);
    for (const category of CATEGORIES) {
      const size = r.int(0, SQUAD[category].max), keepers = r.pick([0, 0, 1, 2, 3, size]);
      for (let i = 0; i < size; i++) {
        const age = category === 'men_first' ? r.int(17, 42) : MAX_AGE[category] + 1 - r.int(0, 3);
        athletes.push({
          id: `${c}${category}${i}`, key: `${c}|${category}|${i}`, age, position: i < keepers ? 'GK' : r.pick(POSITIONS.slice(1)), country: club.country, confederation: '1', level: r.int(20, 80), drop: 0,
          potential: null, club, category, until: r.chance(.5) ? '2030-01-01' : null, wage: 1e6, idle: false,
        });
      }
    }
  }
  return { seed: String(seed), nextYear: 2028, clubs, athletes, names: new Map([['0', NAMES], ['1', NAMES]]), usedNames: new Set() };
}
function problems(w: World, plan: SeasonPlan): string[] {
  return w.clubs.flatMap((club) => CATEGORIES.flatMap((c: Category) => {
    const old = plan.outcomes.filter((o) => o.club === club && o.category === c).map((o) => o.athlete), born = plan.newborns.filter((n) => n.club === club && n.draft.category === c).map((n) => n.draft);
    const all = [...old, ...born], { min, max, keepers } = SQUAD[c], gk = all.filter((p) => p.position === 'GK').length;
    return all.length < min || all.length > max || gk < keepers || all.some((p) => p.age > MAX_AGE[c]) ? [`${club.name} ${c}: ${all.length} atletas, ${gk} goleiros`] : [];
  }));
}

test('a virada sempre deixa toda equipe em condição de jogar, por mais que falte gente', () => {
  let rescued = 0;
  for (let seed = 1; seed <= 400; seed++) {
    const w = starved(seed), plan = planSeason(w);
    assert.deepEqual(problems(w, plan), [], `semente ${seed}`);
    if (plan.newborns.some((n) => n.draft.category !== 'men_u17')) rescued++;
  }
  assert.ok(rescued > 50, `${rescued} mundos precisaram criar gente fora do sub-17`);
  const again = (): string => JSON.stringify(planSeason(starved(3)).newborns.map((n) => [n.draft, n.deal, n.growthSeed]));
  assert.equal(again(), again());
});

test('no banco: sem goleiro no sub-20 nem no sub-17, a virada cria um na base em vez de parar', async (t) => {
  const db = await freshDb(t), { universeId } = await world(db, { ...smallUniverse, countries: 1, confederations: 1 }, 21);
  // Os goleiros da base viram atacantes: não sobra nenhum abaixo dos 21 anos no mundo.
  await db.query(`UPDATE players.player p SET position = 'ST', secondary_positions = '{}' FROM academy.squad_member s JOIN clubs.team t ON t.id = s.team_id WHERE s.player_id = p.id AND p.position = 'GK' AND t.category <> 'men_first'`);
  await liveYear(db, universeId, 2027);
  const { rows } = await db.query<{ category: string; n: number }>(`SELECT to_category category, count(*)::int n FROM contracts.season_decision WHERE kind = 'recruited' AND reason = 'minimum_squad' GROUP BY 1`);
  assert.deepEqual(rows.map((r) => r.category), ['men_u20']);
  assert.ok(rows[0]!.n >= 8, `${rows[0]!.n} goleiros criados`);
  await liveYear(db, universeId, 2028);
});
