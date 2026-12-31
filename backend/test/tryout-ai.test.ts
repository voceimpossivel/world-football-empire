import test from 'node:test';
import assert from 'node:assert/strict';
import { foundUniverse } from '../src/app/world/found.ts';
import { smallUniverse } from '../src/app/universe/generate.ts';
import { AI_TRYOUT, drawCandidates, REACH } from '../src/app/world/tryout.ts';
import type { MarketClub } from '../src/app/world/market-rules.ts';
import type { NamePool } from '../src/app/universe/names.ts';
import type { TryoutReach } from '../src/modules/academy/contract.ts';
import { balanceDrift } from '../src/modules/finance/contract.ts';
import { checkIntegrity } from '../src/app/integrity.ts';
import { start } from './api-support.ts';
import { fakeEngine, runTo } from './world-support.ts';

test('clubes da IA fazem uma peneira por ano: pagam, levam no máximo um garoto e a base continua dentro dos limites', async (t) => {
  fakeEngine(t);
  const { db } = await start(t), { universeId: u } = await foundUniverse(db, { ...smallUniverse, countries: 1, confederations: 1 }, 5);
  await runTo(db, u, '2027-06-15');
  const { rows } = await db.query<{ club: string; control: string; n: number; month: number; age: number }>(
    `SELECT t.club_id club, k.control, count(*) OVER (PARTITION BY t.club_id)::int n, extract(month FROM t.held_on)::int "month", extract(year FROM t.held_on)::int - extract(year FROM p.birth_date)::int age
     FROM academy.tryout t JOIN academy.tryout_candidate c ON c.tryout_id = t.id JOIN players.player p ON p.id = c.player_id JOIN clubs.club k ON k.id = t.club_id WHERE t.universe_id = $1`, [u]);
  t.diagnostic(`${rows.length} garotos achados`);
  assert.ok(rows.length >= 2);
  for (const r of rows) assert.ok(r.control === 'ai' && r.n <= AI_TRYOUT.signs && r.month >= AI_TRYOUT.month && r.month <= 6 && r.age >= 14 && r.age <= 16, JSON.stringify(r));
  const paid = (await db.query<{ n: number }>(`SELECT count(*)::int n FROM finance.transaction WHERE description = 'Peneira da base'`)).rows[0]!.n;
  assert.ok(paid >= rows.length);
  assert.deepEqual(await balanceDrift(db), []);
  assert.deepEqual((await checkIntegrity(db, 0)).flatMap((c) => c.problems), []);
});

test('alcance dos observadores: nacional traz mais gente, erra menos e custa mais que a local', (t) => {
  const club = { id: '1', name: 'Clube', control: 'ai', reputation: 60, profile: 'traditional', country: '1', confederation: '1', teams: new Map([['men_u17', '1']]), recovering: false } as MarketClub;
  const draw = (reach: TryoutReach) => drawCandidates({ seed: '9', day: '2027-04-05', club, squad: [], investment: 3, focus: 'any', reach, names: { given: Array.from({ length: 40 }, (_, i) => `G${i}`), family: Array.from({ length: 40 }, (_, i) => `F${i}`) } as NamePool, used: new Set() });
  const [local, national] = [draw('local'), draw('national')], width = (l: typeof local) => l.reduce((n, c) => n + c.levelHigh - c.levelLow, 0) / l.length;
  t.diagnostic(`local ${local.length} ±${width(local).toFixed(1)}, nacional ${national.length} ±${width(national).toFixed(1)}`);
  assert.ok(local.length < national.length && width(national) < width(local) && REACH.local.cost < REACH.national.cost);
});
