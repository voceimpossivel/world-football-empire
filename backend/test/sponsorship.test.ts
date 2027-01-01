import test from 'node:test';
import assert from 'node:assert/strict';
import type { Db } from '../src/platform/db.ts';
import { smallUniverse } from '../src/app/universe/generate.ts';
import { foundUniverse } from '../src/app/world/found.ts';
import { claimClub } from '../src/app/claims.ts';
import { chooseSponsor, sponsorOffers } from '../src/app/sponsorship.ts';
import { freshDb } from './support.ts';
import { fakeEngine, runTo } from './world-support.ts';

const rows = async <T extends Record<string, unknown>>(db: Db, sql: string, args: unknown[] = []): Promise<T[]> => (await db.query<T>(sql, args)).rows;

test('patrocínio escolhido: fixo menor todo mês e o bônus uma vez, se a meta da liga sair', async (t) => {
  fakeEngine(t);
  const db = await freshDb(t), { universeId } = await foundUniverse(db, { ...smallUniverse, clubsPerDivision: 8 }, 13);
  const [{ id: club }] = await rows<{ id: string }>(db, `SELECT c.id FROM clubs.club c JOIN clubs.team t ON t.club_id = c.id AND t.category = 'men_first'
    JOIN competitions.entry e ON e.team_id = t.id AND e.league_season = '2027' WHERE c.universe_id = $1 ORDER BY c.id LIMIT 1`, [universeId]) as [{ id: string }];
  const [{ id: user }] = await rows<{ id: string }>(db, `INSERT INTO identity.app_user (handle) VALUES ('gestor') RETURNING id`) as [{ id: string }];
  await claimClub(db, user, club);
  const before = await sponsorOffers(db, user, club), [safe, goal] = before.options as [typeof before.options[number], typeof before.options[number]];
  assert.ok(before.canChoose && !before.chosen);
  assert.ok(BigInt(goal.monthlyCents) < BigInt(safe.monthlyCents) && BigInt(goal.bonusCents) > 0n);
  const after = await chooseSponsor(db, user, club, 'goal');
  assert.deepEqual([after.chosen?.plan, after.canChoose], ['goal', false]);
  await assert.rejects(chooseSponsor(db, user, club, 'safe'), { code: 'sponsor_closed' });
  // Meta frouxa de propósito: o teste é o pagamento, não o futebol.
  await db.query('UPDATE finance.sponsor_deal SET need = 8 WHERE club_id = $1', [club]);

  await runTo(db, universeId, '2027-12-31');
  const paid = async (month: string): Promise<bigint> => BigInt((await rows<{ v: string }>(db, `SELECT coalesce(-sum(e.amount_cents), 0)::text v FROM finance.transaction x JOIN finance.entry e ON e.transaction_id = x.id JOIN finance.account a ON a.id = e.account_id
    WHERE x.club_id = $1 AND a.code = 'sponsorship' AND to_char(x.world_day, 'YYYY-MM') = $2`, [club, month]))[0]!.v);
  assert.ok((await paid('2027-01')) < BigInt(safe.monthlyCents) * 95n / 100n, 'mês no fixo reduzido');
  assert.equal((await rows(db, 'SELECT 1 FROM finance.sponsor_deal WHERE club_id = $1 AND won', [club])).length, 1);
  const months = await Promise.all(['02', '03', '04', '05', '06', '07', '08', '09', '10', '11', '12'].map((m) => paid(`2027-${m}`)));
  const withBonus = months.filter((v) => v > BigInt(safe.monthlyCents));
  assert.equal(withBonus.length, 1, String(months));
  // A diretoria pode ter demitido o gestor no fim da temporada: o bônus já está pago, então a leitura é do contrato.
});
