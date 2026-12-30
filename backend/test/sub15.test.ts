import test from 'node:test';
import assert from 'node:assert/strict';
import { generateUniverse, smallUniverse, type UniverseConfig } from '../src/app/universe/generate.ts';
import { foundUniverse } from '../src/app/world/found.ts';
import { adviseOn, type Prospect } from '../src/app/academy.ts';
import type { Db } from '../src/platform/db.ts';
import { freshDb } from './support.ts';
import { fakeEngine, runTo } from './world-support.ts';

const CONFIG: UniverseConfig = { ...smallUniverse, countries: 1, confederations: 1, squads: { ...smallUniverse.squads, men_u15: 16 } };
/** Por categoria: equipes, menor e maior elenco, menor e maior idade na temporada. */
const squads = async (db: Db, day: string) => Object.fromEntries((await db.query(
  `SELECT category k, count(*)::int teams, min(n)::int least, max(n)::int most, min(young)::int young, max(old)::int old, min(keepers)::int keepers FROM (
     SELECT t.id, t.category, count(*) n, min(date_part('year', $1::date) - date_part('year', p.birth_date)) young, max(date_part('year', $1::date) - date_part('year', p.birth_date)) old, count(*) FILTER (WHERE p.position = 'GK') keepers
     FROM clubs.team t JOIN academy.squad_member m ON m.team_id = t.id AND m.period @> $1::date JOIN players.player p ON p.id = m.player_id GROUP BY t.id) x GROUP BY 1`, [day])).rows.map(({ k, ...r }) => [k, r]));

/** Contratos que começam antes de o atleta completar 14 anos. */
const tooYoung = async (db: Db): Promise<number> => (await db.query(`SELECT 1 FROM contracts.contract c JOIN players.player p ON p.id = c.player_id WHERE lower(c.period) < p.birth_date + interval '14 years'`)).rowCount!;
/** Menores de 16 com bolsa acima do teto da equipe. */
const dear = async (db: Db, day: string) => (await db.query(`SELECT x.wage, x.middle FROM (SELECT c.wage_cents_month::float8 wage, p.birth_date, percentile_disc(.5) WITHIN GROUP (ORDER BY o.wage_cents_month)::float8 middle
  FROM academy.squad_member m JOIN players.player p ON p.id = m.player_id JOIN contracts.contract c ON c.player_id = p.id AND c.period @> $1::date
  JOIN academy.squad_member n ON n.team_id = m.team_id AND n.period @> $1::date JOIN contracts.contract o ON o.player_id = n.player_id AND o.period @> $1::date
  WHERE m.period @> $1::date GROUP BY p.id, p.birth_date, c.wage_cents_month) x WHERE x.birth_date > $1::date - interval '16 years' AND x.wage > 1.8 * x.middle`, [day])).rows;

test('sem sub-15 na configuração, o universo não o tem', () => {
  const u = generateUniverse(smallUniverse, 1);
  assert.ok(!u.players.some((p) => p.category === 'men_u15') && !u.leagues.some((l) => l.category === 'men_u15') && !u.ruleSets.some((r) => r.category === 'men_u15'));
  assert.throws(() => generateUniverse({ ...CONFIG, squads: { ...CONFIG.squads, men_u15: 5 } }, 1), RangeError);
});

test('sub-15: joga liga e copa, sobe ao sub-17 na virada, e a nova geração entra nele', async (t) => {
  fakeEngine(t);
  const db = await freshDb(t), { universeId: u } = await foundUniverse(db, CONFIG, 7);
  assert.deepEqual((await squads(db, '2027-01-10'))['men_u15'], { teams: 8, least: 16, most: 16, young: 15, old: 15, keepers: 2 });
  assert.equal(await tooYoung(db), 0);
  assert.deepEqual(await dear(db, '2027-01-10'), []);
  assert.equal((await squads(db, '2027-01-10'))['men_u17'].young, 16);
  const grown = (await db.query<{ id: string }>(`SELECT m.player_id id FROM academy.squad_member m JOIN clubs.team t ON t.id = m.team_id JOIN players.player p ON p.id = m.player_id WHERE t.category = 'men_u15' AND p.birth_date < '2013-01-01'`)).rows.map((r) => r.id);
  await runTo(db, u, '2028-02-05');
  assert.equal(Number((await db.query(`SELECT count(*) n FROM competitions.edition WHERE category = 'men_u15' AND season = '2027' AND state = 'finished'`)).rows[0].n), 3, 'duas ligas e a copa');
  assert.equal(Number((await db.query(`SELECT count(*) n FROM competitions.edition WHERE category = 'men_u15' AND season = '2028'`)).rows[0].n), 3);
  assert.equal(await tooYoung(db), 0);
  const now = await squads(db, '2028-02-05');
  assert.equal(now['men_u15'].teams, 8);
  assert.ok(now['men_u15'].least >= 16 && now['men_u15'].most <= 24 && now['men_u15'].old === 15 && now['men_u15'].young >= 14 && now['men_u15'].keepers >= 2, JSON.stringify(now));
  assert.ok(now['men_u17'].least >= 16 && now['men_u17'].old === 17 && now['men_u17'].keepers >= 2, JSON.stringify(now));
  const up = Number((await db.query(`SELECT count(*) n FROM academy.squad_member m JOIN clubs.team t ON t.id = m.team_id WHERE m.player_id = ANY($1) AND m.period @> '2028-02-05'::date AND t.category = 'men_u17'`, [grown])).rows[0].n);
  t.diagnostic(`${up} de ${grown.length} de 15 anos subiram ao sub-17; ${JSON.stringify(now)}`);
  assert.ok(up >= grown.length / 2, `${up} de ${grown.length}`);
  // A opinião do clube muda aos poucos: o erro de cada observador é um só, e a primeira revisão troca a estimativa de nascimento.
  const [shift] = (await db.query<{ n: number; middle: number; wide: number }>(`WITH e AS (SELECT player_id, club_id, estimated_on d, (low + high) / 2.0 mid, row_number() OVER w k FROM academy.potential_estimate WINDOW w AS (PARTITION BY player_id, club_id ORDER BY estimated_on))
    SELECT count(*)::int n, avg(abs(b.mid - a.mid))::float8 middle, percentile_disc(.99) WITHIN GROUP (ORDER BY abs(b.mid - a.mid))::float8 wide FROM e a JOIN e b USING (player_id, club_id) WHERE b.k = a.k + 1 AND a.k > 1`)).rows;
  t.diagnostic(`meio da faixa entre duas revisões: ${shift!.middle.toFixed(2)} em média, 99% até ${shift!.wide}, em ${shift!.n} revisões`);
  assert.ok(shift!.n > 1000 && shift!.middle < 1.5 && shift!.wide <= 4);
});

test('conselho: garoto de 15 anos acima da equipe de cima sobe', () => {
  const p: Prospect = { category: 'men_u15', age: 15, level: 44, potential: 55, growth: 2, lastYear: true, contractEnding: false, injured: false, share: 60 }, y = { position: 60, first: 62, above: 42, own: 35 };
  assert.equal(adviseOn(p, y).action, 'move_up');
  assert.notEqual(adviseOn({ ...p, age: 14 }, y).action, 'move_up');
});
