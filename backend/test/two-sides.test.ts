import test from 'node:test';
import { seal } from './talk-support.ts';
import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import { smallUniverse } from '../src/app/universe/generate.ts';
import { foundUniverse } from '../src/app/world/found.ts';
import { openMarket, wageCeiling } from '../src/app/world/market.ts';
import { feeRange, wageRate, type MarketPlayer } from '../src/app/world/market-rules.ts';
import { marketSize } from '../src/app/world/economy.ts';
import { closeMonth } from '../src/app/world/finance.ts';
import { answerTransfer, proposeTransfer } from '../src/app/transfers.ts';
import { renewContract, signFreeAgent } from '../src/app/contracts.ts';
import { claimClub, releaseClub } from '../src/app/claims.ts';
import { acceptInvite, inviteMember, removeRole } from '../src/app/club-roles.ts';
import { currentWindow, negotiation, propose } from '../src/modules/transfers/contract.ts';
import { balanceDrift, postTransaction } from '../src/modules/finance/contract.ts';
import { lockUniverse } from '../src/modules/world/contract.ts';
import { inTx, migrate, type Db, type Tx } from '../src/platform/db.ts';
import { AppError } from '../src/platform/errors.ts';
import { freshDb, seed, walkTo } from './support.ts';

const CONFIG = { ...smallUniverse, clubsPerDivision: 4, squads: { men_first: 24, men_u20: 20, men_u17: 20 } };
const code = (c: string, ...fields: string[]) => (e: unknown) => { assert.ok(e instanceof AppError, String(e)); assert.deepEqual([e.code, e.fields], [c, fields]); return true; };
const one = async <T = string>(db: Db | Tx, sql: string, args: unknown[] = []): Promise<T> => Object.values((await db.query(sql, args)).rows[0]!)[0] as T;
const person = (db: Db, h: string) => one(db, 'INSERT INTO identity.app_user (handle) VALUES ($1) RETURNING id', [h]);
const photo = (db: Db, u: string) => inTx(db, async (tx) => { const c = await lockUniverse(tx, u); return openMarket(tx, c, (await currentWindow(tx, u, c.day))!); });
const give = (db: Db, club: string, cents: bigint) => inTx(db, (tx) => postTransaction(tx, { clubId: club, worldDay: '2027-01-10', description: 'aporte', idempotencyKey: `aporte:${club}`, entries: [{ account: 'cash', cents }, { account: 'equity', cents: -cents }] }));
/** Escreve direto, sem as regras do banco: o estado que uma versão antiga, ou um combinado, teria deixado. */
const force = (db: Db, sql: string, args: unknown[] = []) => inTx(db, async (tx) => { await tx.query('SET LOCAL session_replication_role = replica'); await tx.query(sql, args); });

test('ninguém fica dos dois lados de uma negociação', async (t) => {
  const db = await freshDb(t), { universeId: u } = await foundUniverse(db, CONFIG, 7);
  const first = await photo(db, u), order = [...first.clubs.values()].sort((a, b) => b.reputation - a.reputation).map((c) => c.id);
  const [mine, theirs, third] = order as [string, string, string];
  const [me, friend, helper] = [await person(db, 'eu'), await person(db, 'amigo'), await person(db, 'ajudante')];
  await claimClub(db, me, mine); await claimClub(db, friend, theirs);
  for (const c of [mine, theirs]) await give(db, c, 50_000_000_000n);
  const m = await photo(db, u), of = (c: string) => m.squads.get(c)!.filter((p) => p.category === 'men_first' && p.position !== 'GK' && p.age >= 18);
  const offer = (p: MarketPlayer, control: 'human' | 'ai' = 'human') => ({ playerId: p.id, feeCents: String(Math.max(100_000, Math.round(feeRange(m.rate, m.seed, p, m.year, control).min * 1.2))), wageCentsMonth: String(p.wage * 3), seasons: 3, category: 'men_first' as const });
  const hire = async (club: string, owner: string, who: string, handle: string) => { const { invite } = await inviteMember(db, owner, club, { userId: who, handle, role: 'sporting_director' }); return acceptInvite(db, who, invite.id); };

  await t.test('quem propôs por um clube e foi para o outro não responde por ele; outra pessoa responde', async () => {
    await hire(mine, me, helper, 'ajudante');
    const n = await proposeTransfer(db, helper, mine, offer(of(theirs)[5]!));
    await removeRole(db, me, mine, helper, 'sporting_director'); // tirado por outro: não espera
    await hire(theirs, friend, helper, 'ajudante');
    for (const action of ['accept', 'reject'] as const) await assert.rejects(answerTransfer(db, helper, theirs, n.id, { version: 1, action }), code('both_sides'));
    await assert.rejects(db.query(`INSERT INTO transfers.move (negotiation_id, seq, made_on, side, control, kind, fee_cents, wage_cents_month, contract_until, reason, actor_user_id)
      SELECT id, 2, opened_on, 'seller', 'human', 'reject', fee_cents, wage_cents_month, contract_until, 'human_decision', $2 FROM transfers.negotiation WHERE id = $1`, [n.id, helper]), /already spoke for the other side/);
    assert.equal((await answerTransfer(db, friend, theirs, n.id, { version: 1, action: 'reject' })).state, 'rejected');
    assert.deepEqual((await db.query('SELECT actor_user_id a FROM transfers.move WHERE negotiation_id = $1 ORDER BY seq', [n.id])).rows, [{ a: helper }, { a: friend }]);
    await removeRole(db, friend, theirs, helper, 'sporting_director');
  });

  await t.test('no máximo três negócios por janela entre os mesmos dois clubes, em qualquer sentido', async () => {
    const deal = async (from: [string, string], to: [string, string], p: MarketPlayer) => { const n = await proposeTransfer(db, to[0], to[1], offer(p)); await answerTransfer(db, from[0], from[1], n.id, { version: 1, action: 'accept' }); return seal(db, to[0], to[1], n.id); };
    const a: [string, string] = [me, mine], b: [string, string] = [friend, theirs], [x, y] = [of(theirs), of(mine)];
    // A quarta conversa começa antes de o limite encher; aceitar é que não dá mais.
    const fourth = await proposeTransfer(db, me, mine, offer(x[9]!));
    for (const [from, to, p] of [[b, a, x[0]!], [a, b, y[0]!], [b, a, x[1]!]] as const) assert.equal((await deal(from, to, p)).state, 'completed');
    await assert.rejects(answerTransfer(db, friend, theirs, fourth.id, { version: 1, action: 'accept' }), code('pair_limit', 'maximum:3'));
    assert.equal((await negotiation(db, fourth.id))!.state, 'open');
    await assert.rejects(proposeTransfer(db, friend, theirs, offer(y[3]!)), code('pair_limit', 'maximum:3'));
    await assert.rejects(db.query('INSERT INTO transfers.transfer SELECT * FROM transfers.transfer LIMIT 1'), /already closed three deals in this window/);
    assert.deepEqual(await balanceDrift(db), []);
  });

  await t.test('largar o clube encerra as conversas dele, e outro clube do universo só depois da carência', async () => {
    const free = order[4]!, spare = of(mine)[7]!, n = await inTx(db, async (tx) => propose(tx, { universeId: u, playerId: spare.id, sellerClubId: mine, buyerClubId: order[4]!, windowCode: 'preseason', openedOn: '2027-01-10', expiresOn: '2027-01-14', toCategory: 'men_first', control: 'ai', feeCents: 100_000n, wageCentsMonth: BigInt(spare.wage), contractUntil: '2030-01-01' }));
    const among = await one<number>(db, `SELECT count(*)::int FROM transfers.negotiation WHERE state = 'open' AND NOT (buyer_club_id = $1 OR seller_club_id = $1)`, [mine]);
    await releaseClub(db, me, mine);
    const after = (await negotiation(db, n.id))!;
    assert.deepEqual([after.state, after.closeReason], ['cancelled', 'manager_left']);
    assert.equal(await one(db, `SELECT count(*)::int FROM transfers.negotiation WHERE state = 'open' AND (buyer_club_id = $1 OR seller_club_id = $1)`, [mine]), 0);
    assert.equal(await one(db, `SELECT count(*)::int FROM transfers.negotiation WHERE state = 'open'`), among, 'as dos outros continuam');
    // O caminho da revisão: assumir quem ia responder.
    await assert.rejects(claimClub(db, me, third), code('club_cooldown', 'retry_on:2027-01-17'));
    await assert.rejects(db.query(`INSERT INTO permissions.club_role (user_id, club_id, role) VALUES ($1,$2,'coach')`, [me, theirs]), /left another club/);
    const { invite } = await inviteMember(db, friend, theirs, { userId: me, handle: 'eu', role: 'coach' });
    await assert.rejects(acceptInvite(db, me, invite.id), code('club_cooldown', 'retry_on:2027-01-17'));
    // Voltar ao que largou, sim; e quem nunca largou assume qualquer um.
    await claimClub(db, me, mine); await releaseClub(db, me, mine);
    await claimClub(db, helper, free);
    await walkTo(db, u, '2027-01-16');
    await assert.rejects(claimClub(db, me, third), code('club_cooldown', 'retry_on:2027-01-17'));
    await walkTo(db, u, '2027-01-17');
    assert.equal((await claimClub(db, me, third)).replayed, false);
  });
});

test('salário: o mesmo teto em todas as portas, e a régua não segue contratos fora de proporção', async (t) => {
  const db = await freshDb(t), { universeId: u } = await foundUniverse(db, CONFIG, 7);
  const first = await photo(db, u), [mine, theirs] = [...first.clubs.values()].sort((a, b) => b.reputation - a.reputation).map((c) => c.id) as [string, string];
  const [me, friend] = [await person(db, 'eu'), await person(db, 'amigo')];
  await claimClub(db, me, mine); await claimClub(db, friend, theirs);
  // Com caixa sem fim, a folha não segura ninguém: só o teto por salário.
  await give(db, mine, 2_000_000_000_000n);
  const m = await photo(db, u), pros = m.squads.get(mine)!.filter((p) => p.category === 'men_first'), most = await inTx(db, (tx) => wageCeiling(tx, u, '2027-01-10')), over = String(most + 1000n);
  const highest = BigInt(await one(db, 'SELECT max(wage_cents_month)::text FROM contracts.contract'));
  assert.ok(most > 2n * highest && most < 10_000_000_000n, `teto ${most}, maior salário ${highest}`);
  const limit = code('wage_limit', 'wageCentsMonth', `maximum:${most}`), target = m.squads.get(theirs)!.find((p) => p.category === 'men_first' && p.position !== 'GK' && p.age >= 20)!;
  const bid = (wageCentsMonth: string) => proposeTransfer(db, me, mine, { playerId: target.id, feeCents: String(feeRange(m.rate, m.seed, target, m.year, 'human').min), wageCentsMonth, seasons: 3, category: 'men_first' });

  await t.test('proposta, contraproposta, renovação e livre', async () => {
    await assert.rejects(bid(over), limit);
    const n = await bid(String(target.wage)), back = await answerTransfer(db, friend, theirs, n.id, { version: 1, action: 'counter', feeCents: String(BigInt(n.feeCents) + 1000n) });
    await assert.rejects(answerTransfer(db, me, mine, n.id, { version: back.version, action: 'counter', feeCents: n.feeCents, wageCentsMonth: over }), limit);
    const deal = (await db.query<{ id: string; p: string }>(`SELECT id, player_id p FROM contracts.contract WHERE club_id = $1 AND player_id = ANY($2) AND upper(period) < '2029-01-02' ORDER BY id`, [mine, pros.filter((p) => p.age >= 20 && p.age < 28).map((p) => p.id)])).rows[0]!;
    await assert.rejects(renewContract(db, me, mine, deal.p, { contractId: deal.id, seasons: 3, wageCentsMonth: over }), limit);
    // Um livre: o vínculo dele acaba hoje.
    const idle = [...m.players.values()].find((p) => p.category === 'men_first' && p.position !== 'GK' && p.age >= 22 && ![mine, theirs].includes(p.clubId))!;
    await force(db, `UPDATE contracts.contract SET period = daterange(lower(period), '2027-01-11') WHERE player_id = $1`, [idle.id]);
    await force(db, `UPDATE academy.squad_member SET period = daterange(lower(period), '2027-01-11') WHERE player_id = $1 AND upper_inf(period)`, [idle.id]);
    await assert.rejects(signFreeAgent(db, me, mine, { playerId: idle.id, wageCentsMonth: over, seasons: 2, category: 'men_first' }), limit);
    await assert.rejects(db.query('UPDATE contracts.contract SET wage_cents_month = 10000000001 WHERE id = $1', [deal.id]), /wage_ceiling|append-only|cannot/);
  });

  await t.test('um clube pagando 200 vezes o normal não move o preço nem o teto dos outros', async () => {
    const all = [...m.players.values()], few = new Set(pros.slice(0, 6).map((p) => p.id));
    const before = wageRate(all), after = wageRate(all.map((p) => (few.has(p.id) ? { ...p, wage: p.wage * 200 } : p)));
    assert.ok(after < 1.25 * before, `régua x${(after / before).toFixed(2)}`);
    await force(db, 'UPDATE contracts.contract SET wage_cents_month = least(wage_cents_month * 200, 9000000000) WHERE player_id = ANY($1)', [[...few]]);
    assert.equal(await inTx(db, (tx) => wageCeiling(tx, u, '2027-01-10')) <= most * 13n / 10n, true, 'teto');
  });

  await t.test('cinquenta anos no teto do banco cabem com folga no bigint', async () => {
    await force(db, 'UPDATE contracts.contract SET wage_cents_month = 10000000000, period = daterange(lower(period), $1)', ['2090-01-01']);
    let day = '2027-01-31';
    for (let k = 1; k <= 24; k++) { day = new Date(Date.UTC(2027, k, 0)).toISOString().slice(0, 10); await walkTo(db, u, day); await inTx(db, (tx) => closeMonth(tx, u, day)); }
    const most = await one(db, 'SELECT max(abs(balance_cents))::text FROM finance.account');
    // Isto são dois anos. Com a folha toda virando atraso, a 16% ao ano, cinquenta anos somam menos de 10400 folhas anuais.
    assert.ok(BigInt(most) * 10_400n < 2n ** 63n - 1n, most);
    assert.deepEqual(await balanceDrift(db), []);
  });
});

test('tamanho de mercado do país: a mediana manda, e um clube sozinho pesa pouco', () => {
  const clubs = Array.from({ length: 8 }, () => ({ paid: 100, usual: 100 }));
  assert.equal(marketSize(clubs), 1);
  const bent = marketSize(clubs.map((c, i) => (i ? c : { ...c, paid: 100_000 })));
  assert.ok(bent <= 1.13, String(bent));
  assert.equal(marketSize(clubs.map((c) => ({ ...c, paid: 200 }))), 2, 'o país inteiro mais rico, sim');
  assert.equal(marketSize([]), 1);
});

test('migração 0045 num banco em uso: salário acima do teto desce a ele, e regulamento e partida antigos ficam como estão', async (t) => {
  const db = await freshDb(t), dir = new URL('../migrations/', import.meta.url);
  await db.query(`DO $$ DECLARE s text; BEGIN FOR s IN SELECT nspname FROM pg_namespace WHERE nspname !~ '^pg_' AND nspname NOT IN ('information_schema', 'public') LOOP EXECUTE format('DROP SCHEMA %I CASCADE', s); END LOOP; END $$; DELETE FROM public.schema_migration`);
  for (const f of (await readdir(dir)).sort().filter((x) => x < '0045')) {
    await db.query(await readFile(new URL(f, dir), 'utf8'));
    await db.query('INSERT INTO public.schema_migration (name) VALUES ($1)', [f]);
  }
  const s = await seed(db, 'men_first', { half: 7200, l: 40, w: 30 });
  await db.query(`INSERT INTO competitions.rule_set (name, version, half_seconds, max_substitutions, pitch_length_m, pitch_width_m) VALUES ('antigo',1,60,5,40,30)`);
  for (const [i, wage] of ['999999999999999', '777'].entries()) await db.query(`INSERT INTO contracts.contract (universe_id, club_id, player_id, period, wage_cents_month) VALUES ($1,$2,$3,'[2027-01-01,2029-01-01)',$4)`, [s.universe, s.clubs[0], s.squads[0]![i], wage]);
  assert.deepEqual((await migrate(db)).slice(0, 1), ['0045_two_sides_and_limits.sql']);
  assert.deepEqual((await db.query('SELECT wage_cents_month::text w FROM contracts.contract ORDER BY id')).rows, [{ w: '10000000000' }, { w: '777' }]);
  assert.equal(await one(db, 'SELECT count(*)::int FROM academy.clock'), 1);
  await db.query(`UPDATE matches.match SET status = 'void' WHERE id = $1`, [s.match]);
  assert.equal(await one(db, `SELECT count(*)::int FROM competitions.rule_set WHERE name = 'antigo'`), 1);
});
