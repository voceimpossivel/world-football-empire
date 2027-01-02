import test from 'node:test';
import assert from 'node:assert/strict';
import { smallUniverse } from '../src/app/universe/generate.ts';
import { foundUniverse } from '../src/app/world/found.ts';
import { getTraining, putTraining } from '../src/app/management.ts';
import { putAthleteTraining, squadLife } from '../src/app/squad-life.ts';
import { trainingResults } from '../src/app/training-results.ts';
import { claimClub } from '../src/app/claims.ts';
import { freshDb } from './support.ts';
import { runTo } from './world-support.ts';
import type { Db } from '../src/platform/db.ts';

const CONFIG = { ...smallUniverse, clubsPerDivision: 4, squads: { men_first: 24, men_u20: 20, men_u17: 20 } };
const one = async <T = string>(db: Db, sql: string, args: unknown[] = []): Promise<T> => Object.values((await db.query(sql, args)).rows[0]!)[0] as T;
const plusDays = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10);

/** Um mundo com a mesma semente; com treino individual em 'dribbling' para os atletas de linha, ou sem ele. */
async function season(t: Parameters<typeof freshDb>[0], drilled: boolean) {
  const db = await freshDb(t), { universeId: u } = await foundUniverse(db, CONFIG, 7);
  const me = await one(db, `INSERT INTO identity.app_user (handle) VALUES ('solo') RETURNING id`);
  const c = await one(db, 'SELECT min(id)::text FROM clubs.club'); await claimClub(db, me, c);
  const team = await one(db, `SELECT id FROM clubs.team WHERE club_id = $1 AND category = 'men_first'`, [c]);
  const { next, players } = await getTraining(db, me, team);
  await putTraining(db, me, team, { weekStart: next.weekStart, focus: 'balanced', intensity: 50 });
  if (drilled) for (const p of players.slice(0, 12)) await putAthleteTraining(db, me, team, p.playerId, { load: 'auto', focus: null, drill: 'dribbling' }).catch(() => null);
  await runTo(db, u, plusDays(next.weekStart, 29));
  return { db, me, team, results: await trainingResults(db, me, team) };
}

test('treino individual: o atributo escolhido aparece no resumo, e sem ele não aparece', async (t) => {
  const withDrill = await season(t, true), without = await season(t, false);
  const s = withDrill.results.month.summary, none = without.results.month.summary;
  assert.ok(s.drilled > 0, 'há atletas com treino individual');
  assert.equal(none.drilled, 0, 'sem treino individual não há quem conte');
  assert.ok(s.drillImproved >= s.drillDeclined, 'o atributo escolhido sobe mais do que cai');
  assert.ok(s.drillImproved > 0, 'alguém melhorou no atributo que treinou');
  const tagged = withDrill.results.month.players.filter((p) => p.drill === 'dribbling');
  assert.equal(tagged.length, s.drilled, 'cada treinado tem o atributo marcado');
  void squadLife;
});
