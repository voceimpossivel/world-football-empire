import test from 'node:test';
import assert from 'node:assert/strict';
import { smallUniverse } from '../src/app/universe/generate.ts';
import { foundUniverse } from '../src/app/world/found.ts';
import { getTraining, putTraining } from '../src/app/management.ts';
import { claimClub } from '../src/app/claims.ts';
import { freshDb } from './support.ts';
import { runTo } from './world-support.ts';
import type { Db } from '../src/platform/db.ts';

const CONFIG = { ...smallUniverse, clubsPerDivision: 4, squads: { men_first: 24, men_u20: 20, men_u17: 20 } };
const one = async <T = string>(db: Db, sql: string, args: unknown[] = []): Promise<T> => Object.values((await db.query(sql, args)).rows[0]!)[0] as T;
const plusDays = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10);

/** Um mundo com a mesma semente, em que o clube treina a semana inteira com a intensidade dada. */
async function season(t: Parameters<typeof freshDb>[0], intensity: number) {
  const db = await freshDb(t), { universeId: u } = await foundUniverse(db, CONFIG, 7);
  const me = await one(db, `INSERT INTO identity.app_user (handle) VALUES ('solo') RETURNING id`);
  const c = await one(db, 'SELECT min(id)::text FROM clubs.club'); await claimClub(db, me, c);
  const team = await one(db, `SELECT id FROM clubs.team WHERE club_id = $1 AND category = 'men_first'`, [c]);
  const { next } = await getTraining(db, me, team);
  await putTraining(db, me, team, { weekStart: next.weekStart, focus: 'balanced', intensity });
  await runTo(db, u, plusDays(next.weekStart, 8));
  return getTraining(db, me, team);
}

test('condição da última semana: o treino Pesado baixa a média ao fim da semana, o Leve não', async (t) => {
  const heavy = await season(t, 90), light = await season(t, 10);
  assert.ok(heavy.trainedWeek, 'a semana treinada aparece');
  assert.equal(heavy.trainedWeek, light.trainedWeek);
  assert.ok(heavy.conditionBefore !== null && heavy.conditionAfter !== null, 'há condição antes e depois');
  assert.ok(heavy.conditionAfter! < heavy.conditionBefore!, 'Pesado: a média cai na semana');
  assert.ok(light.conditionAfter! > heavy.conditionAfter!, 'Leve termina acima do Pesado');
});
