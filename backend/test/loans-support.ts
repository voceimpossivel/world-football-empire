// O que os dois arquivos de teste de empréstimo usam para montar o mundo.
import { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { smallUniverse, type UniverseConfig } from '../src/app/universe/generate.ts';
import { foundUniverse } from '../src/app/world/found.ts';
import { clubContracts } from '../src/app/contracts.ts';
import { loanOptions } from '../src/app/loans.ts';
import { postTransaction } from '../src/modules/finance/contract.ts';
import { inTx } from '../src/platform/db.ts';
import { AppError } from '../src/platform/errors.ts';
import { start } from './api-support.ts';

export const CONFIG: UniverseConfig = { ...smallUniverse, countries: 1, confederations: 1, clubsPerDivision: 4, squads: { men_first: 24, men_u20: 20, men_u17: 20 } };
export const code = (c: string, ...fields: string[]) => (e: unknown) => { assert.ok(e instanceof AppError, String(e)); assert.deepEqual([e.code, e.fields], [c, fields]); return true; };

export async function setup(t: TestContext, config = CONFIG, seed = 7) {
  const x = await start(t), { db } = x, { universeId: u } = await foundUniverse(db, config, seed);
  const mine = (await db.query<{ id: string }>('SELECT id FROM clubs.club WHERE universe_id = $1 ORDER BY reputation DESC, id LIMIT 1', [u])).rows[0]!.id;
  const token = await x.login('dono'), me = (await x.call('GET', '/v1/me', { token })).body['id'] as string;
  assert.equal((await x.call('POST', `/v1/clubs/${mine}/claim`, { token })).status, 200);
  await inTx(db, (tx) => postTransaction(tx, { clubId: mine, worldDay: '2027-01-10', description: 'aporte', idempotencyKey: 'aporte', entries: [{ account: 'cash', cents: 50_000_000_000n }, { account: 'equity', cents: -50_000_000_000n }] }));
  // O melhor garoto do sub-20 que algum clube receberia.
  const deals = (await clubContracts(db, me, mine)).contracts.filter((c) => c.category === 'men_u20' && c.player.age >= 18 && !c.injured);
  const offers = [];
  for (const deal of deals) { const o = await loanOptions(db, me, mine, deal.player.id); if (o.clubs.length) offers.push({ deal, o }); }
  assert.ok(offers.length > 3, 'há quem receba garotos da base');
  return { ...x, u, mine, token, me, offers };
}
export const spells = async (db: Awaited<ReturnType<typeof setup>>['db'], player: string) => [
  (await db.query(`SELECT club_id c, lower(period)::text a, upper(period)::text b FROM contracts.contract WHERE player_id = $1 ORDER BY period`, [player])).rows,
  (await db.query(`SELECT t.club_id c, t.category k, lower(s.period)::text a, upper(s.period)::text b FROM academy.squad_member s JOIN clubs.team t ON t.id = s.team_id WHERE player_id = $1 ORDER BY s.period`, [player])).rows,
] as const;
