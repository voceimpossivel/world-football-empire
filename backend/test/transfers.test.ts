import test from 'node:test';
import { seal } from './talk-support.ts';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { Rng } from '../src/app/universe/rng.ts';
import { POSITIONS, PROFILES, smallUniverse, squadPositions, wageWeight, type Profile } from '../src/app/universe/generate.ts';
import { foundUniverse } from '../src/app/world/found.ts';
import { freePlayers, marketDay, openMarket, settle, study, type Market } from '../src/app/world/market.ts';
import { SOLIDARITY } from '../src/app/world/rights.ts';
import { dealStake, stakeOptions } from '../src/app/world/stakes.ts';
import { agentAnswer, agentAsk, answerOffer, answerPlayer, appraiser, askingPrice, feeRange, lookingToday, MARKET, observe, sighted, pickFree, purse, shelve, wageRoom, value, answerFree, type Buyer, type MarketClub, type MarketPlayer, type Money } from '../src/app/world/market-rules.ts';
import { HUMAN_ROOM } from '../src/app/world/season-plan.ts';
import { answerStakeOffer, answerTransfer, dealPlayerStake, listNegotiations, playerStakes, proposeTransfer, transferTargets } from '../src/app/transfers.ts';
import { claimClub, releaseClub } from '../src/app/claims.ts';
import { answerDue } from '../src/app/replies.ts';
import { AI_REPLY, advance, currentWindow, negotiation, owedOnSale, propose, type Negotiation, type NewNegotiation } from '../src/modules/transfers/contract.ts';
import { ATTRIBUTES, recordAttributes, type AttributeValues } from '../src/modules/players/contract.ts';
import { balanceDrift, postTransaction } from '../src/modules/finance/contract.ts';
import { lockUniverse, nextDay } from '../src/modules/world/contract.ts';
import { inTx, type Db, type Tx } from '../src/platform/db.ts';
import { AppError } from '../src/platform/errors.ts';
import { decisions } from '../src/app/world/aside.ts';
import { start } from './api-support.ts';
import { turn } from './season-support.ts';
import { happenings } from '../src/app/happenings.ts';
import { freshDb, walkTo } from './support.ts';

const CONFIG = { ...smallUniverse, clubsPerDivision: 4, squads: { men_first: 24, men_u20: 20, men_u17: 20 } };
const code = (c: string, ...fields: string[]) => (e: unknown) => { assert.ok(e instanceof AppError, String(e)); assert.deepEqual([e.code, e.fields], [c, fields]); return true; };
const one = async <T = string>(db: Db | Tx, sql: string, args: unknown[] = []): Promise<T> => Object.values((await db.query(sql, args)).rows[0]!)[0] as T;
/** O dia só com o mercado, sem partidas nem academia: a mesma transação do relógio, em milissegundos. */
const live = (db: Db, u: string) => inTx(db, async (tx) => { const c = await lockUniverse(tx, u), r = await marketDay(tx, c); await nextDay(tx, u, c.day); return r; });
const liveTo = async (db: Db, u: string, day: string) => { while ((await one(db, 'SELECT current_day::text FROM world.universe WHERE id = $1', [u])) < day) await live(db, u); };
const photo = (db: Db, u: string): Promise<Market> => inTx(db, async (tx) => { const c = await lockUniverse(tx, u); return openMarket(tx, c, (await currentWindow(tx, u, c.day))!); });
const cash = (db: Db, club: string): Promise<string> => one(db, `SELECT balance_cents::text FROM finance.account WHERE club_id = $1 AND code = 'cash'`, [club]);
const allCash = (db: Db, u: string): Promise<string> => one(db, `SELECT sum(a.balance_cents)::text FROM finance.account a JOIN clubs.club c ON c.id = a.club_id WHERE c.universe_id = $1 AND a.code = 'cash'`, [u]);
const give = (db: Db, club: string, day: string, cents: bigint, key: string) => inTx(db, (tx) => postTransaction(tx, { clubId: club, worldDay: day, description: key, idempotencyKey: key, entries: [{ account: 'cash', cents }, { account: 'equity', cents: -cents }] }));

test('uma janela inteira entre clubes da IA: o dinheiro só troca de mãos, e fora dela nada acontece', async (t) => {
  const db = await freshDb(t), { universeId: u } = await foundUniverse(db, { ...CONFIG, clubsPerDivision: 6 }, 15);
  const before = await allCash(db, u), clubs = (await db.query<{ id: string }>('SELECT id FROM clubs.club ORDER BY id')).rows.map((r) => r.id);
  const each = new Map(await Promise.all(clubs.map(async (c) => [c, BigInt(await cash(db, c))] as const)));
  await liveTo(db, u, '2027-02-01');
  const { rows } = await db.query<{ from: string; to: string; fee: string; player: string; day: string; wage: string; until: string }>(
    `SELECT from_club_id "from", to_club_id "to", fee_cents::text fee, player_id player, completed_on::text "day", new_wage_cents_month::text wage, new_contract_until::text "until" FROM transfers.transfer ORDER BY negotiation_id`);
  assert.ok(rows.length >= 3, `${rows.length} transferências`);
  assert.equal(await allCash(db, u), before, 'a soma dos caixas do universo não muda');
  for (const r of rows) { each.set(r.from, each.get(r.from)! + BigInt(r.fee)); each.set(r.to, each.get(r.to)! - BigInt(r.fee)); }
  for (const c of clubs) assert.equal(await cash(db, c), String(each.get(c)));
  assert.deepEqual(await balanceDrift(db), []);
  for (const r of rows) {
    const deals = (await db.query(`SELECT club_id club, lower(period)::text "from", upper(period)::text "until", wage_cents_month::text wage FROM contracts.contract WHERE player_id = $1 ORDER BY lower(period)`, [r.player])).rows;
    assert.equal(deals.length, 2);
    assert.deepEqual([deals[0].club, deals[0].until, deals[1]], [r.from, deals[1].from, { club: r.to, from: deals[1].from, until: r.until, wage: r.wage }]);
    assert.equal(deals[1].from > r.day, true, 'vale a partir do dia seguinte');
    assert.deepEqual((await db.query(`SELECT t.club_id c FROM academy.squad_member s JOIN clubs.team t ON t.id = s.team_id WHERE s.player_id = $1 AND s.period @> '2027-02-01'::date`, [r.player])).rows, [{ c: r.to }]);
  }
  const sizes = (await db.query<{ n: number }>(`SELECT count(*)::int n FROM academy.squad_member s JOIN clubs.team t ON t.id = s.team_id WHERE category = 'men_first' AND s.period @> '2027-02-01'::date GROUP BY t.id`)).rows.map((r) => r.n);
  assert.ok(Math.min(...sizes) >= 20 && Math.max(...sizes) <= 30, sizes.join());
  assert.equal(await one(db, `SELECT count(*)::int FROM transfers.negotiation WHERE state = 'open'`), 0, 'a janela fechou sem conversa pendurada');
  assert.equal(await one(db, `SELECT count(*)::int FROM finance.account WHERE code = 'cash' AND balance_cents < 0`), 0);

  // Quem compra melhora o salário na mesma conversa, até o limite; o histórico guarda o oferecido e o combinado.
  const raises = (await db.query<{ x: number }>(`SELECT (t.new_wage_cents_month / o.wage_cents_month::float8) x FROM transfers.transfer t JOIN transfers.move o ON (o.negotiation_id, o.seq) = (t.negotiation_id, 1)`)).rows.map((r) => r.x);
  assert.ok(raises.some((x) => x > 1) && raises.every((x) => x >= 1 && x <= MARKET.wageStretch), raises.join());

  const made = await one(db, 'SELECT count(*)::int FROM transfers.move');
  for (let i = 0; i < 3; i++) assert.deepEqual(await live(db, u), { open: false, answered: 0, offers: 0, transfers: 0, expired: 0, signed: 0 });
  assert.equal(await one(db, 'SELECT count(*)::int FROM transfers.move'), made);

  await t.test('o histórico não se altera nem se apaga', async () => {
    for (const sql of ['UPDATE transfers.transfer SET fee_cents = 1', 'DELETE FROM transfers.transfer', 'UPDATE transfers.move SET fee_cents = 1', 'DELETE FROM transfers.move', 'DELETE FROM transfers.negotiation', 'TRUNCATE transfers.move'])
      await assert.rejects(db.query(sql), /append-only/, sql);
    await assert.rejects(db.query(`UPDATE transfers.negotiation SET state = 'open', awaiting = 'seller', closed_on = NULL, close_reason = NULL, version = version + 1 WHERE state = 'completed'`), /is closed/);
  });
});

test('pessoa no comando: propostas, contrapropostas, aceite, recusa e sigilo', async (t) => {
  const x = await start(t), { db } = x, { universeId: u } = await foundUniverse(db, CONFIG, 7);
  const tokens = { owner: await x.login('dono'), rival: await x.login('rival'), stranger: await x.login('visitante') };
  // Dono de um clube forte e outra pessoa em um segundo clube.
  const first = await photo(db, u), order = [...first.clubs.values()].sort((a, b) => b.reputation - a.reputation), mine = order[1]!.id, theirs = order[2]!.id;
  const user = (await x.call('GET', '/v1/me', { token: tokens.owner })).body['id'], other = (await x.call('GET', '/v1/me', { token: tokens.rival })).body['id'];
  assert.equal((await x.call('POST', `/v1/clubs/${mine}/claim`, { token: tokens.owner })).status, 200);
  assert.equal((await x.call('POST', `/v1/clubs/${theirs}/claim`, { token: tokens.rival })).status, 200);
  await give(db, mine, '2027-01-10', 50_000_000_000n, 'aporte');
  const m = await photo(db, u), of = (club: string, f: (p: MarketPlayer) => boolean = () => true) => m.squads.get(club)!.filter((p) => p.category === 'men_first' && p.position !== 'GK' && p.age >= 18 && f(p));
  const ai = order.find((c) => ![mine, theirs].includes(c.id) && of(c.id).length > 20)!.id;
  const offer = (p: MarketPlayer, over = {}) => ({ playerId: p.id, feeCents: '100000000', wageCentsMonth: String(p.wage * 3), seasons: 3, category: 'men_first' as const, ...over });
  const fromAi = (p: MarketPlayer, buyer = ai, over: Partial<NewNegotiation> = {}): Promise<Negotiation> => inTx(db, async (tx) => propose(tx, {
    universeId: u, playerId: p.id, sellerClubId: p.clubId, buyerClubId: buyer, windowCode: 'preseason', openedOn: (await lockUniverse(tx, u)).day, expiresOn: '2027-01-14', toCategory: 'men_first', control: 'ai',
    feeCents: 5_000_000_00n, wageCentsMonth: BigInt(p.wage * 3), contractUntil: '2030-01-01', ...over,
  }));

  /** Um atleta do vendedor da IA e uma oferta que ele responde com o próprio preço. */
  async function countering(list: MarketPlayer[]): Promise<{ player: MarketPlayer; fee: string; ask: number }> {
    return inTx(db, async (tx) => {
      const c = await lockUniverse(tx, u), now = await openMarket(tx, c, (await currentWindow(tx, u, c.day))!);
      await study(tx, now, list.map((p) => p.clubId));
      for (const player of list) {
        const seller = { club: now.clubs.get(player.clubId)!, squad: now.squads.get(player.clubId)!, money: now.money.get(player.clubId)!, rate: now.rate, seed: now.seed, year: now.year, day: now.day };
        const ask = askingPrice(seller, now.players.get(player.id)!), fee = Math.round(.85 * ask / 100_000) * 100_000;
        if (answerOffer(seller, now.players.get(player.id)!, fee).kind === 'counter') return { player, fee: String(fee), ask };
      }
      throw new Error('ninguém contrapropõe');
    });
  }

  await t.test('proposta pela API, recusas com código e nenhuma mudança quando falha', async () => {
    const [target] = of(ai), post = (body: unknown, who: keyof typeof tokens = 'owner') => x.call('POST', `/v1/clubs/${mine}/transfers`, { token: tokens[who], body });
    for (const who of ['rival', 'stranger'] as const) assert.equal((await post(offer(target!), who)).body['code'], 'forbidden');
    const poor = await post(offer(target!, { feeCents: '900000000000000' }));
    assert.deepEqual([poor.status, poor.body['code']], [409, 'insufficient_funds']);
    assert.deepEqual((await post(offer(of(mine)[0]!))).body['fields'], ['own_player']);
    assert.equal((await post(offer(target!, { playerId: '999999' }))).body['code'], 'player_not_found');
    for (const bad of [{ feeCents: '0' }, { feeCents: '-5' }, { feeCents: '1.5' }, { seasons: 6 }, { seasons: 0 }, { category: 'women_first' }, { extra: 1 }]) assert.equal((await post(offer(target!, bad))).status, 400, JSON.stringify(bad));
    assert.equal(await one(db, 'SELECT count(*)::int FROM transfers.negotiation'), 0);

    // Pouco menos do que o vendedor pede: ele responde na hora com o preço dele.
    const t0 = await countering(of(ai));
    const ok = await post(offer(t0.player, { feeCents: t0.fee }));
    assert.equal(ok.status, 201);
    assert.deepEqual([ok.body['role'], ok.body['state'], ok.body['awaiting'], ok.body['version'], ok.body['expiresOn'], ok.body['contractEndsOn'], ok.body['blockedUntil']], ['buyer', 'open', 'buyer', 2, '2027-01-17', '2029-12-31', null]);
    assert.equal(ok.body['athlete'], null, 'clube da IA responde sozinho');
    assert.equal((await post(offer(t0.player, { feeCents: t0.fee }))).body['code'], 'already_negotiating');
    const answer = `/v1/clubs/${mine}/transfers/${ok.body['id']}/answer`, say = (body: unknown, who: keyof typeof tokens = 'owner', path = answer) => x.call('POST', path, { token: tokens[who], body });
    assert.equal((await say({ version: 2, action: 'accept' }, 'rival', `/v1/clubs/${theirs}/transfers/${ok.body['id']}/answer`)).body['code'], 'negotiation_not_found', 'quem não é parte nem sabe que ela existe');
    assert.equal((await say({ version: 1, action: 'withdraw' })).body['code'], 'version_conflict');
    assert.equal((await say({ version: 2, action: 'reject', block: true })).body['code'], 'invalid_request', 'só quem vende fecha a porta');
    const out = await say({ version: 2, action: 'withdraw' });
    assert.deepEqual([out.body['state'], out.body['history'].length], ['withdrawn', 3]);
    assert.equal((await say({ version: 3, action: 'withdraw' })).body['code'], 'negotiation_closed');
    assert.equal((await post(offer(t0.player, { feeCents: t0.fee }))).body['code'], 'talked_today');
    assert.equal(await one(db, `SELECT count(*)::int FROM platform.audit WHERE action LIKE 'transfers.%'`), 2);
    assert.deepEqual(x.logged, []);
  });

  await t.test('duas pessoas: contraproposta, versão e aceite concorrente viram uma transferência só', async () => {
    const [p] = of(theirs), before = [BigInt(await cash(db, mine)), BigInt(await cash(db, theirs))], total = await allCash(db, u);
    const { min } = feeRange(m.rate, m.seed, p!, m.year, 'human'), agreed = BigInt(2 * min);
    const n = await proposeTransfer(db, user, mine, offer(p!, { feeCents: String(min) }));
    const seen = (await listNegotiations(db, other, theirs, { limit: 10 })).negotiations[0]!;
    assert.deepEqual([seen.id, seen.role, seen.wageCentsMonth, seen.contractEndsOn, seen.history[0]!.wageCentsMonth], [n.id, 'seller', null, null, null], 'o vendedor não vê o salário oferecido');
    // Antes de acertar o preço, os dois sabem se o atleta iria; o salário que o convence é só do comprador, e é o da busca.
    const asked = (await listNegotiations(db, user, mine, { limit: 1 })).negotiations[0]!.athlete!, target = (await transferTargets(db, user, mine, { name: p!.name, limit: 100 })).players.find((y) => y.id === p!.id)!;
    assert.deepEqual([asked.interest, asked.why, asked.wageCentsMonth], [target.interest, target.why, target.guideWageCentsMonth]);
    assert.deepEqual(seen.athlete, { interest: asked.interest, why: asked.why, wageCentsMonth: null });
    await assert.rejects(answerTransfer(db, other, theirs, n.id, { version: 1, action: 'counter', feeCents: '1', wageCentsMonth: '5' }), code('invalid_request', 'wageCentsMonth'));
    await assert.rejects(answerTransfer(db, other, theirs, n.id, { version: 1, action: 'withdraw' }), code('invalid_request', 'action'));
    await assert.rejects(answerTransfer(db, user, mine, n.id, { version: 1, action: 'accept' }), code('not_your_turn'));
    assert.equal((await answerTransfer(db, other, theirs, n.id, { version: 1, action: 'counter', feeCents: String(agreed) })).version, 2);
    assert.equal(await one(db, `SELECT count(*)::int FROM platform.event WHERE type = 'transfers.answer_needed' AND data->>'negotiationId' = $1`, [n.id]), 2);
    const talks = await answerTransfer(db, user, mine, n.id, { version: 2, action: 'accept' });
    assert.deepEqual([talks.state, talks.awaiting, talks.talk!.round], ['open', 'buyer', 1], 'clubes acertados: falta o atleta');
    await assert.rejects(answerTransfer(db, user, mine, n.id, { version: talks.version, action: 'accept' }), code('invalid_request', 'action'));
    const { wageCentsMonth, seasons, signingCents } = talks.talk!.ask!;
    const tries = await Promise.allSettled(Array.from({ length: 4 }, () => answerTransfer(db, user, mine, n.id, { version: talks.version, action: 'terms', wageCentsMonth, seasons, signingCents })));
    const won = tries.flatMap((r) => (r.status === 'fulfilled' ? [r.value] : []));
    assert.equal(won.length, 1);
    for (const r of tries) if (r.status === 'rejected') code('negotiation_closed')(r.reason);
    const extra = BigInt(signingCents) + BigInt(Math.round(Number(wageCentsMonth) * 12 * seasons * .05));
    assert.deepEqual([won[0]!.state, won[0]!.feeCents, won[0]!.history.map((h) => `${h.side}:${h.kind}`)], ['completed', String(agreed), ['buyer:offer', 'seller:counter', 'buyer:accept', 'player:counter', 'buyer:counter', 'player:accept']]);
    assert.deepEqual([BigInt(await cash(db, mine)), BigInt(await cash(db, theirs))], [before[0]! - agreed - extra, before[1]! + agreed], 'luvas e comissão saem do comprador');
    assert.equal(BigInt(await allCash(db, u)), BigInt(total) - extra);
    assert.equal(await one(db, `SELECT count(*)::int FROM platform.event WHERE type = 'transfers.transfer_completed'`), 1);
    assert.equal(await one(db, 'SELECT club_id FROM contracts.contract WHERE player_id = $1 AND period @> $2::date', [p!.id, '2027-01-10']), theirs, 'hoje ainda é do antigo clube');
    assert.equal(await one(db, 'SELECT club_id FROM contracts.contract WHERE player_id = $1 AND period @> $2::date', [p!.id, '2027-01-11']), mine);
    // Uma vez por janela.
    await assert.rejects(proposeTransfer(db, other, theirs, offer(p!)), code('player_not_transferable', 'moved_this_window'));
  });

  await t.test('o atleta recusa salário baixo: nada muda, e só o comprador sabe quanto ele queria', async () => {
    const p = [...of(theirs)].sort((a, b) => a.level - b.level)[1]!, total = await allCash(db, u);
    const n = await proposeTransfer(db, user, mine, offer(p, { wageCentsMonth: '100000', feeCents: String(feeRange(m.rate, m.seed, p, m.year, 'human').max) }));
    await answerTransfer(db, other, theirs, n.id, { version: 1, action: 'accept' });
    const talking = (await listNegotiations(db, user, mine, { limit: 1 })).negotiations[0]!;
    // Muito abaixo do que ele aceitaria: encerra na primeira.
    const r = await answerTransfer(db, user, mine, n.id, { version: talking.version, action: 'terms', wageCentsMonth: '100000', seasons: 2, signingCents: '0' });
    assert.deepEqual([r.state, r.closeReason], ['rejected', 'wage']);
    assert.equal((await listNegotiations(db, other, theirs, { limit: 1 })).negotiations[0]!.history.at(-1)!.wageCentsMonth, null);
    const asked = (await listNegotiations(db, user, mine, { limit: 1 })).negotiations[0]!.history.at(-1)!;
    assert.ok(Number(asked.wageCentsMonth) > .7 * p.wage);
    assert.equal(await allCash(db, u), total);
    assert.equal(await one(db, 'SELECT count(*)::int FROM contracts.contract WHERE player_id = $1', [p.id]), 1);
  });

  await t.test('proposta da IA a um clube de pessoa espera por ela e vence; nunca é aceita sozinha', async () => {
    const [a, b] = of(mine), n = await fromAi(a!, ai, { feeCents: 90_000_000_000n }), kept = await fromAi(b!, ai, { expiresOn: '2027-01-12' });
    await live(db, u); await live(db, u);
    assert.equal((await negotiation(db, kept.id))!.state, 'open');
    await live(db, u);
    const late = (await negotiation(db, kept.id))!;
    assert.deepEqual([late.state, late.closeReason, late.closedOn, late.version], ['expired', 'deadline', '2027-01-12', 2]);
    assert.equal((await negotiation(db, n.id))!.state, 'open', 'mesmo uma oferta absurda de boa');
    // Aceita por quem manda, mas o comprador não tem o dinheiro: cancelada, sem mexer em nada.
    const r = await answerTransfer(db, user, mine, n.id, { version: 1, action: 'accept' });
    assert.deepEqual([r.state, r.closeReason], ['cancelled', 'no_cash']);
    assert.equal(await one(db, 'SELECT count(*)::int FROM contracts.contract WHERE player_id = $1', [a!.id]), 1);
    // Recusar também é decisão dela.
    const again = await fromAi(b!);
    assert.equal((await answerTransfer(db, user, mine, again.id, { version: 1, action: 'reject' })).closeReason, 'human_decision');
  });

  await t.test('mínimo e máximo do elenco valem para todos, e quem não pode agora continua com a conversa aberta', async () => {
    const day = '2027-01-13', team = await one(db, `SELECT id FROM clubs.team WHERE club_id = $1 AND category = 'men_first'`, [mine]);
    const cut = (n: number) => db.query(`WITH s AS (SELECT s.player_id FROM academy.squad_member s JOIN players.player p ON p.id = s.player_id WHERE team_id = $1 AND s.period @> $2::date + 1 AND p.position <> 'GK' ORDER BY player_id OFFSET 2 LIMIT $3)
      UPDATE academy.squad_member x SET period = daterange(lower(period), $2::date) FROM s WHERE x.player_id = s.player_id AND x.team_id = $1`, [team, day, n]);
    const size = Number(await one(db, 'SELECT count(*) FROM academy.squad_member WHERE team_id = $1 AND period @> $2::date + 1', [team, day]));
    await cut(size - 20);
    const p = (await photo(db, u)).squads.get(mine)!.find((x) => x.category === 'men_first' && x.position !== 'GK' && !x.moved)!, n = await fromAi(p, ai, { expiresOn: '2027-01-20' });
    await assert.rejects(answerTransfer(db, user, mine, n.id, { version: 1, action: 'accept' }), code('squad_limit', 'seller.minimum'));
    assert.equal((await negotiation(db, n.id))!.state, 'open');
    // Do outro lado: elenco cheio não compra.
    const full = await one(db, `SELECT id FROM clubs.team WHERE club_id = $1 AND category = 'men_first'`, [theirs]);
    const youth = (await db.query<{ id: string }>(`SELECT s.player_id id FROM academy.squad_member s JOIN clubs.team t ON t.id = s.team_id JOIN players.player p ON p.id = s.player_id
      WHERE t.club_id = $1 AND category IN ('men_u20', 'men_u17') AND s.period @> $2::date + 1 AND p.position <> 'GK' ORDER BY player_id LIMIT 20`, [theirs, day])).rows.map((r) => r.id);
    await db.query('UPDATE academy.squad_member SET period = daterange(lower(period), $2::date) WHERE player_id = ANY($1)', [youth, day]);
    await db.query('INSERT INTO academy.squad_member (universe_id, team_id, player_id, period) SELECT $1, $2, p, daterange($3::date, NULL) FROM unnest($4::bigint[]) p', [u, full, day, youth]);
    assert.ok((await photo(db, u)).squads.get(theirs)!.filter((x) => x.category === 'men_first').length >= HUMAN_ROOM); // clube de pessoa cabe até aqui
    await assert.rejects(proposeTransfer(db, other, theirs, offer(of(ai)[2]!)), code('squad_limit', 'buyer.maximum'));
  });

  await t.test('menores: abaixo de 16 nunca; com 16 ou 17, só no mesmo país e por até três anos', async () => {
    const now = await photo(db, u), me = now.clubs.get(mine)!, minor = (f: (p: MarketPlayer, c: MarketClub) => boolean) => [...now.players.values()].find((p) => p.clubId !== mine && now.clubs.get(p.clubId)!.control === 'ai' && p.position !== 'GK' && f(p, now.clubs.get(p.clubId)!))!;
    const child = minor((p) => p.age < 16), abroad = minor((p, c) => p.age >= 16 && p.age < 18 && c.country !== me.country), home = minor((p, c) => p.age >= 16 && p.age < 18 && c.country === me.country);
    const ask = (p: MarketPlayer, seasons = 3) => proposeTransfer(db, user, mine, offer(p, { category: 'men_u20', seasons }));
    await assert.rejects(ask(child), code('player_not_transferable', 'under_16'));
    await assert.rejects(ask(abroad), code('player_not_transferable', 'foreign_minor'));
    await assert.rejects(ask(home, 4), code('invalid_request', 'seasons'));
    assert.equal((await ask(home)).history[0]!.kind, 'offer');
    // Mesmo que o código erre, o banco não deixa.
    await assert.rejects(fromAi(child, mine), /under 16/);
    await assert.rejects(fromAi(abroad, mine), /only domestic/);
    const found = (await transferTargets(db, user, mine, { position: child.position, maxAge: 17, limit: 100 })).players;
    assert.ok(found.every((p) => p.age >= 16 && now.clubs.get(p.club.id)!.country === me.country));
  });

  await t.test('busca: páginas completas, filtros e só a estimativa do próprio clube', async () => {
    // O próprio atleta mostra a régua de mercado na ficha.
    const own = (await db.query<{ id: string }>("SELECT c.player_id id FROM contracts.contract c WHERE c.club_id = $1 ORDER BY c.player_id LIMIT 1", [mine])).rows[0]!.id;
    assert.match((await x.call('GET', `/v1/players/${own}`, { token: tokens.owner })).body['marketValueCents'], /^[1-9]\d*$/);
    const get = (q: string, who: keyof typeof tokens = 'owner', club = mine) => x.call('GET', `/v1/clubs/${club}/transfer-targets?${q}`, { token: tokens[who] });
    const now = await photo(db, u), full = (await get('position=ST&limit=100')).body, ids = full['players'].map((p: { id: string }) => p.id), paged: string[] = [];
    for (let cursor = ''; ;) { const r = (await get(`position=ST&limit=7${cursor && `&cursor=${cursor}`}`)).body; paged.push(...r['players'].map((p: { id: string }) => p.id)); if (!r['nextCursor']) break; cursor = r['nextCursor']; }
    assert.ok(ids.length > 14);
    assert.deepEqual(paged, ids);
    // Ordem pedida: a mesma lista, inteira e em páginas, na direção pedida.
    for (const [sort, direction, of] of [['value', 'desc', (p: any) => Number(p.guideFeeCents)], ['age', 'asc', (p: any) => p.age], ['wage', 'desc', (p: any) => Number(p.guideWageCentsMonth)], ['level', 'desc', (p: any) => p.level.low + p.level.high]] as const) {
      const q = `position=ST&sort=${sort}&direction=${direction}`, whole = (await get(`${q}&limit=100`)).body['players'], seen: string[] = [];
      for (let cursor = ''; ;) { const r = (await get(`${q}&limit=7${cursor && `&cursor=${cursor}`}`)).body; seen.push(...r['players'].map((p: any) => p.id)); if (!r['nextCursor']) break; cursor = r['nextCursor']; }
      assert.deepEqual(seen, whole.map((p: any) => p.id), sort);
      assert.deepEqual([...seen].sort(), [...ids].sort(), sort);
      assert.deepEqual(whole.map(of), whole.map(of).sort((a: number, b: number) => (direction === 'asc' ? a - b : b - a)), sort);
    }
    assert.equal((await get('position=ST&sort=age&cursor=0_100_5')).status, 400);
    // Atleta barato não pode aparecer valendo zero: a proposta nasce com a régua no campo de valor, e zero não se envia.
    assert.ok(full['players'].every((y: { guideFeeCents: string }) => Number(y.guideFeeCents) > 0));
    const p = full['players'][0], real = now.players.get(p.id)!, seen = sighted(now.seed, now.clubs.get(mine)!, real, 2027);
    assert.deepEqual(Object.keys(p).sort(), ['age', 'birthDate', 'blockedUntil', 'category', 'club', 'countryId', 'fitsPayroll', 'guideFeeCents', 'guideWageCentsMonth', 'heightCm', 'id', 'interest', 'level', 'listed', 'listedWhy', 'name', 'position', 'preContract', 'preferredFoot', 'releaseClauseCents', 'secondaryPositions', 'why', 'year']);
    // Pé, altura, posições e jogos do ano são os da página do atleta.
    for (const y of full['players'].slice(0, 3)) {
      const card = (await x.call('GET', `/v1/players/${y.id}`, { token: tokens.owner })).body, total = (await x.call('GET', `/v1/players/${y.id}/stats`, { token: tokens.owner })).body['seasons'].find((s: { year: number }) => s.year === 2027)?.total;
      assert.deepEqual([y.preferredFoot, y.heightCm, y.secondaryPositions], [card['preferredFoot'], card['heightCm'], card['secondaryPositions']]);
      // Atleta de outro clube: o valor de mercado não vai na ficha.
      assert.equal(card['marketValueCents'], null);
      assert.deepEqual(y.year, { matches: total?.matches ?? 0, goals: total?.goals ?? 0, assists: total?.assists ?? 0 });
    }
    assert.deepEqual(p.level, { low: seen.low, high: seen.high });
    const theirsView = (await get('position=ST&limit=100', 'rival', theirs)).body['players'];
    assert.ok(theirsView.some((q: { id: string; level: unknown }) => { const mineView = full['players'].find((y: { id: string }) => y.id === q.id); return mineView && JSON.stringify(mineView.level) !== JSON.stringify(q.level); }), 'cada clube enxerga do seu jeito');
    const young = (await get('position=ST&limit=100&minAge=18&maxAge=22&minLevel=40')).body['players'];
    assert.ok(young.length && young.length < ids.length && young.every((y: { age: number; level: { low: number; high: number } }) => y.age >= 18 && y.age <= 22 && y.level.low + y.level.high >= 80));
    // Teto de preço: compara com a régua mostrada, inclui quem está no teto e continua valendo de uma página para a outra.
    const fee = (y: { guideFeeCents: string }) => Number(y.guideFeeCents), cap = [...full['players']].map(fee).sort((a, b) => a - b)[ids.length >> 1]!, cheap = full['players'].filter((y: { guideFeeCents: string }) => fee(y) <= cap);
    assert.ok(cheap.length && cheap.length < ids.length);
    const head = (await get(`position=ST&limit=3&maxFeeCents=${cap}`)).body, two = (await get(`position=ST&limit=100&maxFeeCents=${cap}&cursor=${head['nextCursor']}`)).body;
    assert.deepEqual([...head['players'], ...two['players']], cheap);
    // Salário e interesse: o que a lista diz é o que o atleta responde, e quem viria e cabe na folha vem antes.
    type Row = { id: string; level: { low: number; high: number }; guideWageCentsMonth: string; interest: string; fitsPayroll: boolean };
    const rows = full['players'] as Row[], squadOf = (c: string) => [...now.players.values()].filter((y) => y.clubId === c), wage = (y: Row) => Number(y.guideWageCentsMonth);
    for (const y of rows) {
      const q = now.players.get(y.id)!, answer = (w: number) => answerPlayer(now.seed, 2027, q, now.clubs.get(q.clubId)!, squadOf(q.clubId), now.clubs.get(mine)!, w);
      // A tela mostra o pedido do empresário, acima do mínimo: com um pouco menos o atleta ainda aceitaria.
      assert.ok(answer(wage(y)).ok && answer(Math.ceil(wage(y) * .93)).ok, `${q.name}: ${y.guideWageCentsMonth}`);
      if (y.interest !== 'no') { const a = answer(0); assert.equal(y.interest, !a.ok && a.reason === 'club_level' ? 'unlikely' : 'likely', q.name); }
    }
    const rank = (y: Row) => (y.interest === 'likely' && y.fitsPayroll ? 0 : 1), sum = (y: Row) => y.level.low + y.level.high;
    assert.ok(rows.every((y, i) => !i || rank(rows[i - 1]!) < rank(y) || (rank(rows[i - 1]!) === rank(y) && sum(rows[i - 1]!) >= sum(y))));
    const top = rows.map(wage).sort((a, b) => a - b)[rows.length >> 1]!;
    assert.deepEqual((await get(`position=ST&limit=100&maxWageCentsMonth=${top}`)).body['players'], rows.filter((y) => wage(y) <= top));
    // Sem posição: por trecho do nome, sem ligar para acento, ou pelo clube dono. Os números são os mesmos da busca por posição.
    const bare = (n: string) => n.normalize('NFD').replace(/\p{M}/gu, '').toUpperCase(), word = bare(p.name).split(' ').at(-1)!;
    const named = (await get(`name=${encodeURIComponent(word)}&limit=100`)).body['players'] as { id: string; name: string }[];
    assert.ok(named.length && named.every((y) => bare(y.name).includes(word)));
    assert.deepEqual(named.find((y) => y.id === p.id), p);
    const squad = (await get(`club=${p.club.id}&limit=100`)).body['players'] as { id: string; position: string; club: { id: string } }[];
    assert.ok(squad.length > 11 && squad.every((y) => y.club.id === p.club.id) && new Set(squad.map((y) => y.position)).size > 3);
    assert.deepEqual(squad.find((y) => y.id === p.id), p);
    assert.equal((await get(`club=${mine}`)).body['players'].length, 0);
    for (const bad of ['', 'maxAge=20', 'name=ab']) assert.equal((await get(bad)).body['code'], 'invalid_request', bad);
    for (const [who, club] of [['rival', mine], ['stranger', mine]] as const) assert.equal((await get('position=ST', who, club)).body['code'], 'forbidden');
    for (const q of ['', 'position=XX', 'position=ST&cursor=1', 'position=ST&minAge=0', 'position=ST&maxFeeCents=0', 'position=ST&maxFeeCents=1.5', 'position=ST&maxWageCentsMonth=0', 'position=ST&cursor=2_90_1']) assert.equal((await get(q)).status, 400, q);
    assert.equal((await x.call('GET', `/v1/clubs/${mine}/transfers`, { token: tokens.stranger })).body['code'], 'forbidden');
    const listed = (await x.call('GET', `/v1/clubs/${mine}/transfers?state=closed&limit=2`, { token: tokens.owner })).body;
    assert.deepEqual([listed['negotiations'].length, listed['window'], listed['canNegotiate'], listed['nextCursor'] !== null], [2, { code: 'preseason', opensOn: '2027-01-05', closesOn: '2027-01-31', open: true }, true, true]);
    assert.deepEqual(x.logged, []);
  });

  await t.test('clube da IA responde a uma pessoa no fim do dia; largado o clube, as conversas dele acabam', async () => {
    // O atleta mais dispensável do vendedor, por muito dinheiro.
    const now = await photo(db, u), seller = [...now.clubs.values()].find((c) => c.control === 'ai' && now.squads.get(c.id)!.filter((p) => p.category === 'men_first').length > 22)!;
    const p = now.squads.get(seller.id)!.filter((y) => y.category === 'men_first' && y.position !== 'GK' && !y.moved && y.age > 20).sort((a, b) => a.level - b.level)[0]!;
    const n = await proposeTransfer(db, user, mine, offer(p, { feeCents: String(feeRange(now.rate, now.seed, p, now.year, 'ai').max), wageCentsMonth: String(p.wage * 5) }));
    await live(db, u);
    await seal(db, user, mine, n.id);
    const done = (await negotiation(db, n.id))!;
    assert.deepEqual([done.state, done.closeReason], ['completed', 'completed']);
    const waiting = (await listNegotiations(db, user, mine, { state: 'open', limit: 50 })).negotiations.filter((y) => y.awaiting === 'seller' && y.role === 'seller');
    assert.ok(waiting.length > 0);
    await releaseClub(db, user, mine);
    for (const w of waiting) { const y = (await negotiation(db, w.id))!; assert.deepEqual([y.state, y.closeReason, y.version], ['cancelled', 'manager_left', w.version + 1]); }
    await live(db, u);
  });

  await t.test('clube da IA: preço dele, última palavra e porta fechada para quem ofende', async () => {
    await claimClub(db, user, mine);
    const day = await one(db, 'SELECT current_day::text FROM world.universe WHERE id = $1', [u]);
    const sellers = [...(await photo(db, u)).clubs.values()].filter((c) => c.control === 'ai').map((c) => c.id);
    const now = await photo(db, u), from = (club: string) => now.squads.get(club)!.filter((p) => p.category === 'men_first' && p.position !== 'GK' && p.age >= 20 && !p.moved);
    const first = await countering(sellers.flatMap(from));
    let n = await proposeTransfer(db, user, mine, offer(first.player, { feeCents: first.fee }));
    assert.deepEqual([n.state, n.awaiting, n.feeCents], ['open', 'buyer', String(first.ask)], 'pede o preço dele');
    // Insistir um pouco abaixo, subindo: ele cede cada vez menos, três vezes, e acabou.
    const bid = (share: number) => String(Math.round(share * first.ask / 100_000) * 100_000), asked = [first.ask];
    for (const share of [.86, .87]) {
      assert.ok(Number(bid(share)) >= Number(n.keepTalkingFeeCents), 'o que a tela pede para a conversa seguir basta');
      n = await answerTransfer(db, user, mine, n.id, { version: n.version, action: 'counter', feeCents: bid(share) });
      assert.equal(n.state, 'open');
      asked.push(Number(n.feeCents));
    }
    const [one_, two, three] = asked as [number, number, number];
    assert.ok(two < one_ && three < two && one_ - two > two - three && three >= .9 * one_ - 100_000, asked.join(' '));
    assert.ok(Number(bid(.88)) < Number(n.keepTalkingFeeCents), 'e a tela já dizia que isto não bastava');
    n = await answerTransfer(db, user, mine, n.id, { version: n.version, action: 'counter', feeCents: bid(.88) });
    assert.deepEqual([n.state, n.closeReason, n.blockedUntil], ['rejected', 'fee_too_low', null], 'recusa comum não fecha a porta');
    // Um centavo ofende: não há proposta nova por nenhum atleta daquele clube até a porta reabrir.
    const rude = sellers.find((c) => c !== first.player.clubId && from(c).length > 3)!, [p, q] = from(rude);
    const no = await proposeTransfer(db, user, mine, offer(p!, { feeCents: '1' }));
    const until = new Date(Date.parse(`${day}T00:00:00Z`) + MARKET.doorDays * 86_400_000).toISOString().slice(0, 10);
    assert.deepEqual([no.state, no.closeReason, no.blockedUntil], ['rejected', 'insulting_offer', until]);
    await assert.rejects(proposeTransfer(db, user, mine, offer(q!)), code('offers_blocked', `until:${until}`));
    assert.equal((await transferTargets(db, user, mine, { club: rude, limit: 5 })).players[0]!.blockedUntil, until);
    // Entre pessoas, quem vende decide se fecha a porta.
    const mineNow = (await photo(db, u)).squads.get(theirs)!.filter((y) => y.category === 'men_first' && y.position !== 'GK' && y.age >= 20 && !y.moved);
    const price = String(feeRange(now.rate, now.seed, mineNow[0]!, now.year, 'human').min);
    const friend = await proposeTransfer(db, user, mine, offer(mineNow[0]!, { feeCents: price }));
    const shut = await answerTransfer(db, other, theirs, friend.id, { version: 1, action: 'reject', block: true });
    assert.equal(shut.blockedUntil, until);
    await assert.rejects(proposeTransfer(db, user, mine, offer(mineNow[1]!, { feeCents: price })), code('offers_blocked', `until:${until}`));
    await releaseClub(db, user, mine);
  });

  await t.test('fora da janela ninguém propõe nem responde, nem direto no banco', async () => {
    await liveTo(db, u, '2027-02-01');
    await assert.rejects(proposeTransfer(db, other, theirs, offer(of(ai)[3]!)), code('window_closed'));
    await assert.rejects(answerTransfer(db, other, theirs, '1', { version: 1, action: 'accept' }), code('window_closed'));
    await assert.rejects(fromAi(of(ai)[3]!, theirs, { expiresOn: '2027-02-05' }), /window is closed/);
    const w = await currentWindow(db, u, '2027-02-01');
    assert.deepEqual(w, { code: 'midseason', opensOn: '2027-07-01', closesOn: '2027-07-31', open: false });
    assert.deepEqual((await currentWindow(db, u, '2027-08-01'))!.opensOn, '2028-01-05');
    assert.deepEqual(await balanceDrift(db), []);
  });
});

test('percentual da próxima venda e solidariedade: quem guardou parte recebe na revenda, e o formador recebe a dele', async (t) => {
  const db = await freshDb(t), { universeId: u } = await foundUniverse(db, CONFIG, 21);
  const ids = (await db.query<{ id: string }>('SELECT id FROM clubs.club WHERE universe_id = $1 ORDER BY id', [u])).rows.map((r) => r.id);
  // Três clubes do mesmo país, tratado como Brasil para a solidariedade nacional.
  await db.query(`UPDATE world.country SET code = 'BRA' WHERE id = (SELECT country_id FROM clubs.club WHERE id = $1)`, [ids[0]]);
  const [a, b, c] = (await db.query<{ id: string }>('SELECT id FROM clubs.club WHERE country_id = (SELECT country_id FROM clubs.club WHERE id = $1) ORDER BY id', [ids[0]])).rows.map((r) => r.id) as [string, string, string];
  for (const club of [a, b, c]) await give(db, club, '2027-01-05', 100_000_000_000n, `aporte-${club}`);
  await liveTo(db, u, '2027-01-05');
  const player = await one(db, `SELECT p.id FROM players.player p JOIN contracts.contract x ON x.player_id = p.id AND x.club_id = $1 AND upper_inf(x.period) IS FALSE JOIN academy.squad_member s ON s.player_id = p.id JOIN clubs.team y ON y.id = s.team_id AND y.category = 'men_first'
    WHERE p.position <> 'GK' AND p.birth_date BETWEEN '2007-01-01' AND '2007-12-31' ORDER BY p.id LIMIT 1`, [a]);
  const sell = (from: string, to: string, fee: bigint, sellOnPct: number) => inTx(db, async (tx) => {
    const day = await lockUniverse(tx, u), m = await openMarket(tx, day, (await currentWindow(tx, u, day.day))!), p = m.players.get(player)!;
    const n = await propose(tx, { universeId: u, playerId: player, sellerClubId: from, buyerClubId: to, windowCode: m.windowOf(to).code, openedOn: day.day, expiresOn: day.day, toCategory: 'men_first', control: 'ai', feeCents: fee, wageCentsMonth: BigInt(p.wage * 5), contractUntil: '2030-01-01', sellOnPct });
    const done = await settle(tx, m, await advance(tx, n, day.day, { kind: 'accept', side: 'seller', control: 'ai' }));
    return done;
  });
  assert.equal((await sell(a, b, 1_000_000_00n, 20)).state, 'completed');
  assert.deepEqual((await db.query('SELECT debtor_club_id d, creditor_club_id c, pct FROM transfers.sell_on')).rows, [{ d: b, c: a, pct: 20 }]);
  assert.equal(await one(db, 'SELECT count(*)::int FROM transfers.levy'), 0);
  // O atleta é revendido: A leva os 20% combinados.
  // Na janela do meio do ano.
  await liveTo(db, u, '2027-07-05');
  const before = await Promise.all([a, b].map((x) => cash(db, x)));
  assert.equal((await sell(b, c, 3_000_000_00n, 0)).state, 'completed');
  const paid = (await db.query<{ kind: string; payer_club_id: string; receiver_club_id: string; amount_cents: string }>('SELECT kind, payer_club_id, receiver_club_id, amount_cents FROM transfers.levy ORDER BY id')).rows;
  assert.deepEqual(paid.filter((x) => x.kind === 'sell_on'), [{ kind: 'sell_on', payer_club_id: b, receiver_club_id: a, amount_cents: '60000000' }]);
  assert.ok(paid.every((x) => x.payer_club_id === b), JSON.stringify(paid));
  const out = paid.reduce((n, x) => n + BigInt(x.amount_cents), 0n), toA = paid.filter((x) => x.receiver_club_id === a).reduce((n, x) => n + BigInt(x.amount_cents), 0n);
  assert.equal(BigInt(await cash(db, b)), BigInt(before[1]!) + 3_000_000_00n - out);
  assert.equal(BigInt(await cash(db, a)), BigInt(before[0]!) + toA);
  assert.deepEqual(await balanceDrift(db), []);
  // Cumprida, a cláusula não cobra de novo.
  assert.deepEqual(await inTx(db, (tx) => owedOnSale(tx, player, b)), []);
});

test('solidariedade: dentro do Brasil pela lei, entre países pela FIFA, e o vendedor e o comprador não pagam a si', async (t) => {
  assert.deepEqual([12, 14, 18, 20].map(SOLIDARITY.brazil), [50, 100, 50, 0]);
  assert.equal([12, 13, 14, 15, 16, 17, 18, 19].reduce((n, a) => n + SOLIDARITY.brazil(a), 0), 600);
  assert.equal(Array.from({ length: 12 }, (_, i) => SOLIDARITY.abroad(12 + i)).reduce((n, x) => n + x, 0), 500);
});

test('fatia do passe: vender, receber na revenda, recomprar, e a cláusula sobre o lucro', async (t) => {
  const db = await freshDb(t), { universeId: u } = await foundUniverse(db, CONFIG, 7);
  const first = await photo(db, u), rich = [...first.clubs.values()].filter((c) => ['buyer', 'investor', 'traditional'].includes(c.profile));
  for (const c of first.clubs.values()) await give(db, c.id, '2027-01-05', 100_000_000_000n, `aporte-${c.id}`);
  await liveTo(db, u, '2027-01-05');
  const run = <T>(work: (tx: Tx, m: Market) => Promise<T>) => inTx(db, async (tx) => { const day = await lockUniverse(tx, u); return work(tx, await openMarket(tx, day, (await currentWindow(tx, u, day.day))!)); });
  const now = await photo(db, u);
  const owner = [...now.clubs.values()].find((c) => !rich.some((r) => r.id === c.id))?.id ?? rich[0]!.id;
  const young = now.squads.get(owner)!.filter((p) => p.category === 'men_first' && p.position !== 'GK' && p.seasonAge >= 19 && p.seasonAge <= 23 && !p.moved).sort((a, b) => b.level - a.level)[0]!;
  const options = () => run((tx, m) => stakeOptions(tx, m, owner, young.id));
  const sell = (await options()).find((o) => o.action === 'sell' && o.pct === 20)!;
  assert.equal(sell.refusal, null);
  const before = BigInt(await cash(db, owner));
  await run(async (tx, m) => dealStake(tx, m, owner, young.id, (await stakeOptions(tx, m, owner, young.id)).find((o) => o.action === 'sell' && o.pct === 20)!));
  assert.equal(BigInt(await cash(db, owner)), before + sell.priceCents);
  assert.deepEqual((await inTx(db, (tx) => owedOnSale(tx, young.id, owner))).map((s) => [s.creditorClubId, s.pct]), [[sell.clubId, 20]]);
  assert.ok((await options()).every((o) => o.refusal === 'done_this_season'), 'um negócio de fatia por temporada');
  // Recomprar custa mais do que se recebeu: ir e voltar não dá lucro.
  const back = (await options()).find((o) => o.action === 'buy_back')!;
  assert.ok(back.priceCents > sell.priceCents);
  assert.deepEqual(await balanceDrift(db), []);
});

test('revenda: a fatia vendida sem o atleta sair recebe sobre o valor todo, e a cláusula sobre o lucro só sobre o que passou do preço pago', async (t) => {
  const db = await freshDb(t), { universeId: u } = await foundUniverse(db, CONFIG, 21);
  const [a, b, c] = (await db.query<{ id: string }>('SELECT id FROM clubs.club WHERE country_id = (SELECT min(country_id) FROM clubs.club WHERE universe_id = $1) ORDER BY id', [u])).rows.map((r) => r.id) as [string, string, string];
  for (const club of [a, b, c]) await give(db, club, '2027-01-05', 100_000_000_000n, `aporte-${club}`);
  await liveTo(db, u, '2027-01-05');
  const player = await one(db, `SELECT p.id FROM players.player p JOIN academy.squad_member s ON s.player_id = p.id JOIN clubs.team y ON y.id = s.team_id AND y.category = 'men_first' AND y.club_id = $1
    WHERE p.position <> 'GK' AND p.birth_date BETWEEN '2005-01-01' AND '2007-12-31' ORDER BY p.id LIMIT 1`, [a]);
  const market = async <T>(work: (tx: Tx, m: Market) => Promise<T>) => inTx(db, async (tx) => { const day = await lockUniverse(tx, u); return work(tx, await openMarket(tx, day, (await currentWindow(tx, u, day.day))!)); });
  const sell = (from: string, to: string, fee: bigint, sellOnPct: number) => market(async (tx, m) => {
    const p = m.players.get(player)!;
    const n = await propose(tx, { universeId: u, playerId: player, sellerClubId: from, buyerClubId: to, windowCode: m.windowOf(to).code, openedOn: m.day, expiresOn: m.day, toCategory: 'men_first', control: 'ai', feeCents: fee, wageCentsMonth: BigInt(p.wage * 5), contractUntil: '2030-01-01', sellOnPct, sellOnProfit: sellOnPct > 0 });
    return settle(tx, m, await advance(tx, n, m.day, { kind: 'accept', side: 'seller', control: 'ai' }));
  });
  // a vende a b e fica com 20% do lucro; b vende a um quarto clube uma fatia de 10% sem o atleta sair.
  assert.equal((await sell(a, b, 1_000_000_00n, 20)).state, 'completed');
  await liveTo(db, u, '2027-07-05');
  await db.query(`UPDATE clubs.club SET profile = 'investor' WHERE universe_id = $1`, [u]);
  const stake = await market(async (tx, m) => {
    const o = (await stakeOptions(tx, m, b, player)).find((x) => x.action === 'sell' && x.pct === 10)!;
    await dealStake(tx, m, b, player, o);
    return o;
  });
  assert.notEqual(stake.clubId, b);
  assert.equal((await sell(b, c, 3_000_000_00n, 0)).state, 'completed');
  const paid = (await db.query<{ receiver: string; cents: string }>(`SELECT receiver_club_id receiver, amount_cents::text cents FROM transfers.levy WHERE kind = 'sell_on' ORDER BY amount_cents`)).rows;
  // 10% do valor todo ao dono da fatia; 20% dos 2.000.000 de lucro a quem vendeu primeiro.
  assert.deepEqual(paid, [{ receiver: stake.clubId, cents: '30000000' }, { receiver: a, cents: '40000000' }]);
  assert.deepEqual(await balanceDrift(db), []);
});

test('fatia entre duas pessoas: um propõe, o outro aceita ou recusa, e o dinheiro só anda no aceite', async (t) => {
  const db = await freshDb(t), { universeId: u } = await foundUniverse(db, CONFIG, 7);
  const [mine, friends] = (await db.query<{ id: string }>('SELECT id FROM clubs.club WHERE universe_id = $1 ORDER BY id LIMIT 2', [u])).rows.map((r) => r.id) as [string, string];
  const [me, friend] = [await one(db, `INSERT INTO identity.app_user (handle) VALUES ('eu') RETURNING id`), await one(db, `INSERT INTO identity.app_user (handle) VALUES ('amigo') RETURNING id`)];
  await claimClub(db, me, mine); await claimClub(db, friend, friends);
  for (const c of [mine, friends]) await give(db, c, '2027-01-05', 100_000_000_000n, `aporte-${c}`);
  await liveTo(db, u, '2027-01-10');
  const player = await one(db, `SELECT p.id FROM players.player p JOIN academy.squad_member s ON s.player_id = p.id AND s.period @> '2027-01-10'::date JOIN clubs.team y ON y.id = s.team_id AND y.category = 'men_first' AND y.club_id = $1
    WHERE p.position <> 'GK' AND p.birth_date BETWEEN '2003-01-01' AND '2007-12-31' ORDER BY p.id LIMIT 1`, [mine]);
  const name = await one(db, 'SELECT name FROM clubs.club WHERE id = $1', [friends]);
  const offer = (await playerStakes(db, me, mine, player)).options.find((o) => o.action === 'sell' && o.pct === 20 && o.club === name)!;
  assert.ok(offer.propose && offer.source!.profile === null && !offer.refusal, JSON.stringify(offer));
  const propose = (priceCents: string) => dealPlayerStake(db, me, mine, player, { action: 'sell', pct: 20, priceCents, club: name });
  await assert.rejects(propose(String(BigInt(offer.propose.maxCents) + 1n)), (e: AppError) => e.code === 'price_out_of_range');
  const before = [await cash(db, mine), await cash(db, friends)];
  assert.deepEqual(await propose(offer.priceCents), { ok: true, proposed: true });
  assert.deepEqual([await cash(db, mine), await cash(db, friends)], before, 'proposta não move dinheiro');
  const waiting = async (user: string, club: string) => (await listNegotiations(db, user, club, { limit: 5 })).rights.offers;
  const [received] = await waiting(friend, friends);
  assert.ok(received && received.received && received.pct === 20);
  assert.ok(received.age! >= 19 && received.level!.low < received.level!.high && received.worthCents === offer.priceCents, JSON.stringify(received));
  assert.deepEqual((await waiting(me, mine)).map((o) => [o.id, o.received]), [[received.id, false]]);
  await assert.rejects(answerStakeOffer(db, me, mine, received.id, 'accept'), code('negotiation_not_found'), 'quem propôs não aceita a própria');
  await answerStakeOffer(db, friend, friends, received.id, 'reject');
  assert.deepEqual(await waiting(friend, friends), []);
  await propose(offer.priceCents);
  const [again] = await waiting(friend, friends);
  // Pendente o mês inteiro, até a janela fechar.
  await liveTo(db, u, '2027-01-31');
  assert.equal((await waiting(friend, friends)).length, 1);
  await answerStakeOffer(db, friend, friends, again!.id, 'accept');
  assert.deepEqual([await cash(db, mine), await cash(db, friends)].map(BigInt), [BigInt(before[0]!) + BigInt(offer.priceCents), BigInt(before[1]!) - BigInt(offer.priceCents)]);
  assert.deepEqual((await inTx(db, (tx) => owedOnSale(tx, player, mine))).map((s) => [s.creditorClubId, s.pct]), [[friends, 20]]);
  await assert.rejects(answerStakeOffer(db, friend, friends, again!.id, 'accept'), code('negotiation_not_found'));
  assert.deepEqual(await balanceDrift(db), []);
});

test('o banco recusa transferência pela metade', async (t) => {
  const db = await freshDb(t), { universeId: u } = await foundUniverse(db, CONFIG, 7), m = await photo(db, u);
  const p = [...m.players.values()].find((x) => x.age >= 20 && x.category === 'men_first')!, buyer = [...m.clubs.values()].find((c) => c.id !== p.clubId)!;
  const deal = { universeId: u, playerId: p.id, sellerClubId: p.clubId, buyerClubId: buyer.id, windowCode: 'preseason', openedOn: '2027-01-10', expiresOn: '2027-01-17', toCategory: 'men_first', control: 'ai', feeCents: 100n, wageCentsMonth: 100_000n, contractUntil: '2029-01-01' } as const;
  const { id } = await inTx(db, (tx) => propose(tx, deal));
  await assert.rejects(db.query(`UPDATE transfers.negotiation SET version = 2, fee_cents = 200 WHERE id = $1`, [id]), /does not match its history/);
  await assert.rejects(inTx(db, async (tx) => {
    await tx.query(`UPDATE transfers.negotiation SET version = 2, state = 'completed', awaiting = NULL, closed_on = '2027-01-10', close_reason = 'completed' WHERE id = $1`, [id]);
    await tx.query(`INSERT INTO transfers.move VALUES ($1,2,'2027-01-10','player',NULL,'accept',100,100000,'2029-01-01',NULL)`, [id]);
  }), /does not match its history/, 'concluída sem transferência');
  const paid = (club: string, cents: bigint) => inTx(db, (tx) => postTransaction(tx, { clubId: club, worldDay: '2027-01-10', description: 'x', idempotencyKey: `x${club}`, entries: [{ account: 'cash', cents }, { account: 'operations', cents: -cents }] }));
  const [sale, purchase] = [await paid(p.clubId, 100n), await paid(buyer.id, -99n)];
  const record = `INSERT INTO transfers.transfer VALUES ($1,$2,$3,$4,$5,2027,'preseason','2027-01-10',100,'men_first','men_first',1,100000,'2029-01-01','2029-01-01',$6,$7)`, args = [id, u, p.id, p.clubId, buyer.id, sale.id, purchase.id];
  const complete = async (tx: Tx) => {
    await tx.query(`UPDATE transfers.negotiation SET version = 2, state = 'completed', awaiting = NULL, closed_on = '2027-01-10', close_reason = 'completed' WHERE id = $1`, [id]);
    await tx.query(`INSERT INTO transfers.move VALUES ($1,2,'2027-01-10','player',NULL,'accept',100,100000,'2029-01-01',NULL)`, [id]);
    await tx.query(record, args);
  };
  await assert.rejects(inTx(db, complete), /did not swap the contracts/);
  await assert.rejects(inTx(db, async (tx) => {
    await complete(tx);
    await tx.query(`UPDATE contracts.contract SET period = daterange(lower(period), '2027-01-11') WHERE player_id = $1`, [p.id]);
    await tx.query(`INSERT INTO contracts.contract (universe_id, club_id, player_id, period, wage_cents_month) VALUES ($1,$2,$3,'[2027-01-11,2029-01-01)',100000)`, [u, buyer.id, p.id]);
  }), /money does not match/, 'saiu 99 de um lado e entrou 100 do outro');
  assert.equal(await one(db, 'SELECT count(*)::int FROM transfers.transfer'), 0);
  // Universo criado antes desta migração não tem janelas, e nele o mercado não existe.
  const old = await foundUniverse(db, { ...CONFIG, countries: 1, confederations: 1 }, 9);
  await db.query('DELETE FROM transfers.season_window WHERE universe_id = $1', [old.universeId]);
  await walkTo(db, old.universeId, '2027-01-20');
  assert.deepEqual([await currentWindow(db, old.universeId, '2027-01-20'), (await live(db, old.universeId)).open], [null, false]);
});

test('bom atleta sem contrato: o clube da IA o contrata na janela, com contrato, elenco e registro no mesmo ato', async (t) => {
  const db = await freshDb(t), { universeId: u } = await foundUniverse(db, { ...CONFIG, clubsPerDivision: 6 }, 13);
  // A primeira virada solta os livres, e a janela de janeiro de 2028 os encontra.
  await liveTo(db, u, '2027-12-30');
  // Este atalho não joga partidas nem fecha meses: a receita do ano, de que sai a folha possível, entra de uma vez.
  for (const { club, wages } of (await db.query<{ club: string; wages: string }>(`SELECT club_id club, sum(wage_cents_month)::text wages FROM contracts.contract WHERE period @> '2027-12-30'::date GROUP BY 1`)).rows) {
    const cents = 60n * BigInt(wages);
    await inTx(db, (tx) => postTransaction(tx, { clubId: club, worldDay: '2027-12-30', description: 'patrocínio do ano', idempotencyKey: `receita:${club}`, entries: [{ account: 'cash', cents }, { account: 'sponsorship', cents: -cents }] }));
  }
  await liveTo(db, u, '2027-12-31');
  await turn(db, u, '2027-12-31');
  await liveTo(db, u, '2028-01-01');
  // Um dos livres volta em grande forma: interessa a qualquer clube deste mundo.
  const free = (await inTx(db, (tx) => freePlayers(tx, u, '2028-01-01', {}))).filter((p) => p.position !== 'GK' && p.age >= 20 && p.age <= 30 && !p.released);
  await inTx(db, (tx) => recordAttributes(tx, '2028-01-01', [{ playerId: free[0]!.id, values: Object.fromEntries(ATTRIBUTES.map((a) => [a, 72])) as AttributeValues }]));
  await liveTo(db, u, '2028-02-01');
  const { rows } = await db.query<{ club: string; player: string; day: string; wage: string; until: string; control: string }>(
    `SELECT o.club_id club, o.player_id player, o.made_on::text "day", o.wage_cents_month::text wage, o.contract_until::text "until", c.control FROM contracts.offer o JOIN clubs.club c ON c.id = o.club_id WHERE kind = 'free_agent' AND outcome = 'accepted'`);
  assert.ok(rows.length >= 1, `${rows.length} contratados`);
  for (const r of rows) {
    assert.ok(r.control === 'ai' && r.day >= '2028-01-05' && r.day <= '2028-01-31', r.day);
    assert.deepEqual((await db.query(`SELECT club_id club, (lower(period) - 1)::text "day", upper(period)::text "until", wage_cents_month::text wage FROM contracts.contract WHERE player_id = $1 ORDER BY period DESC LIMIT 1`, [r.player])).rows,
      [{ club: r.club, day: r.day, until: r.until, wage: r.wage }]);
    assert.deepEqual((await db.query(`SELECT t.club_id club, t.category FROM academy.squad_member s JOIN clubs.team t ON t.id = s.team_id WHERE s.player_id = $1 AND s.period @> '2028-02-01'::date`, [r.player])).rows, [{ club: r.club, category: 'men_first' }]);
  }
  assert.equal(await one(db, `SELECT count(*)::int FROM contracts.offer o JOIN transfers.transfer x ON x.player_id = o.player_id AND x.completed_on >= '2028-01-01'`), 0, 'quem chegou livre não é revendido na mesma janela');
});

test('livre: clube em acordo de dívida, com elenco cheio ou sem folha não contrata, e ninguém desce de um gigante', () => {
  const club = (reputation: number, over: Partial<MarketClub> = {}): MarketClub => ({ id: String(reputation), name: `C${reputation}`, control: 'ai', reputation, profile: 'buyer', country: '1', confederation: '1', teams: new Map(), ...over });
  const man = (key: string, position: MarketPlayer['position'], level: number, clubId: string): MarketPlayer => ({ id: key, key, name: key, age: 26, seasonAge: 26, position, country: '1', confederation: '1', level, potential: null, clubId, category: 'men_first', wage: 1e6, until: '2030-01-01', moved: false });
  const big = club(95), mine = club(60), clubs = new Map([big, mine].map((c) => [c.id, c])), money: Money = { cash: 1e10, loans: 0, payables: 0, payroll: 2e7, suggested: 1e8 };
  const squad = squadPositions(24, 'men_first').map((p, i) => man(`m${i}`, p, 60, mine.id)), star = man('livre', 'ST', 72, mine.id);
  const pick = (over: Partial<Buyer> = {}, p = star) => pickFree({ club: mine, squad, money, rate: 1, seed: 's', year: 2028, ...over }, [p], clubs, () => 0);
  assert.equal(pick()?.player, star);
  assert.equal(pick({ club: { ...mine, recovering: true } }), null);
  assert.equal(pick({ money: { ...money, payables: 1 } }), null);
  assert.equal(pick({ money: { ...money, suggested: 1e6 } }), null);
  assert.equal(pick({ squad: [...squad, ...squad.slice(0, 4)] }), null);
  assert.equal(pick({}, { ...star, clubId: big.id, level: 80 }), null);
});

test('livre bom sem último clube pede o salário do nível e não vai para um clube muito abaixo dele', () => {
  const club = (reputation: number): MarketClub => ({ id: String(reputation), name: `C${reputation}`, control: 'ai', reputation, profile: 'traditional', country: '1', confederation: '1', teams: new Map() });
  const p: MarketPlayer = { id: 'l', key: 'livre', name: 'livre', age: 26, seasonAge: 26, position: 'ST', country: '1', confederation: '1', level: 74, potential: null, clubId: '', category: 'men_first', wage: 0, until: '2028-01-01', moved: false };
  const ask = (to: number, wage: number, level = 74) => answerFree('s', 2028, { ...p, level }, undefined, club(to), () => 1_000_000, 100_000, wage, 3);
  assert.deepEqual(ask(56, 5_000_000), { ok: false, reason: 'ambition', asks: null });
  const big = ask(80, 200_000);
  assert.ok(!big.ok && big.asks!.wage >= 800_000, 'no patamar dele, pede ao menos 80% do mercado');
  assert.ok(ask(80, 2_000_000).ok);
  const near = ask(62, 200_000, 70); // 70: acima do corte mesmo na estimativa do observador
  assert.ok(!near.ok && near.reason === 'wage' && near.asks!.wage > 800_000, 'um pouco abaixo do patamar ele vem, pedindo mais');
  assert.ok(ask(56, 200_000, 50).ok, 'quem não é de nível de titular segue como antes');
});

test('os atalhos do comprador não mudam nenhuma avaliação, e quem fica fora da faixa seria recusado', () => {
  for (const [a, b] of [['', 'açaí|2001'], ['semente/observer/2027/Grêmio/', 'João|2001-02-03'], ['tudo', '']] as const) {
    const whole = new Rng(a + b), split = Rng.under(a)(b);
    assert.deepEqual(Array.from({ length: 8 }, () => split.u32()), Array.from({ length: 8 }, () => whole.u32()));
    assert.equal(split.fork('x').u32(), whole.fork('x').u32());
  }
  const r = new Rng('comprador'), sum = createHash('md5'), nation = () => r.pick(['1', '2', '3']);
  let wanted = 0, looked = 0, all = 0;
  for (let w = 0; w < 48; w++) {
    const club = (id: string): MarketClub => ({ id, name: `Clube ${id}`, control: 'ai', reputation: r.int(5, 95), profile: PROFILES[w % PROFILES.length]!, country: nation(), confederation: 'x', recovering: r.chance(.1), teams: new Map() });
    const man = (id: string, clubId: string, level: number): MarketPlayer => { const age = r.int(16, 39); return { id, key: `${id}|${w}`, name: id, age, seasonAge: age + r.int(0, 1), position: r.pick(POSITIONS), country: nation(), confederation: 'x', level, potential: null, clubId, category: r.pick(['men_first', 'men_u20', 'men_u17'] as const), wage: r.int(200, 90_000) * 1000, until: '2029-12-31', moved: r.chance(.05) }; };
    const me = { ...club('eu'), recovering: false }, sellers = Array.from({ length: 8 }, (_, i) => club(`v${i}`)), squad = Array.from({ length: r.int(0, 34) }, (_, i) => man(`m${i}`, 'eu', me.reputation / 2 + r.range(15, 40)));
    const payroll = squad.reduce((n, p) => n + p.wage, 1e6), others = Array.from({ length: 1500 }, (_, i) => man(`p${i}`, `v${i % 8}`, r.range(15, 92)));
    const appraise = appraiser({ club: me, squad, money: { cash: payroll * r.range(0, 60), loans: 0, payables: 0, payroll, suggested: payroll * r.range(.7, 3) }, rate: r.range(3e5, 3e7), seed: String(w), year: 2027 });
    const within = new Set(appraise.within(shelve(others)));
    others.forEach((p, i) => {
      const got = appraise(p, sellers[i % 8]!);
      if (got) { wanted++; assert.ok(within.has(p), `${p.key} interessa e não foi olhado`); sum.update(`${w}/${p.id}/${got.max}/${got.wage}/${got.score};`); }
    });
    looked += within.size; all += others.length;
  }
  assert.ok(wanted > 2000 && looked < all / 2, `${wanted} interessam, ${looked} de ${all} olhados`);
  // Calculado com o avaliador que sorteava para cada atleta do mundo, antes dos atalhos. Refeito quando mudar de país passou a pesar: sem esse peso, volta a dar 41298b55640705632d24a1079ec1ca82.
  // E de novo com preço que cresce com o nível, orçamento do ano e craque que não desce, o teto por atleta em 0,4 da folha do ano e a recusa por ambição. Sem a recusa (snubs), volta a dar e19419e948550b628626a022d29b58fa.
  // Refeito com a curva do craque veterano (o mesmo sem os atalhos). Sem ela (STAR acima de qualquer nível), volta a dar d64f3064317a277cfaea4bad8b791cc2.
  assert.equal(sum.digest('hex'), '389ae78d65e0db3df8a3bba216fb23f7');
});

test('diante da mesma situação, cada perfil de clube decide de um jeito', () => {
  const club = (profile: Profile, name = 'Clube', reputation = 60): MarketClub => ({ id: name, name, control: 'ai', reputation, profile, country: '1', confederation: '1', teams: new Map() });
  const man = (key: string, clubId: string, over: Partial<MarketPlayer> = {}): MarketPlayer => ({ id: key, key, name: key, age: 26, seasonAge: 26, position: 'ST', country: '1', confederation: '1', level: 60, potential: null, clubId, category: 'men_first', wage: 5_000_000, until: '2029-01-01', moved: false, ...over });
  const POS = ['GK', 'GK', 'RB', 'RB', 'CB', 'CB', 'CB', 'CB', 'LB', 'LB', 'DM', 'DM', 'CM', 'CM', 'CM', 'AM', 'AM', 'RW', 'RW', 'LW', 'LW', 'ST', 'ST', 'ST'] as const;
  const squad = POS.map((position, i) => man(`m${i}`, 'Clube', { position, level: 60 - (i % 3) * 4 })), money: Money = { cash: 2e10, loans: 0, payables: 0, payroll: 1.2e8, suggested: 2.4e8 };
  const base = { squad, money, rate: 2e6, seed: '1', year: 2027 }, young = man('garoto', 'Rival', { level: 70, age: 20, seasonAge: 20 }), old = man('veterano', 'Rival', { level: 70, age: 34, seasonAge: 34 }), rival = club('seller', 'Rival');
  const table = PROFILES.map((profile) => {
    const c = club(profile), appraise = appraiser({ ...base, club: c });
    return { profile, garoto: appraise(young, rival)?.max ?? 0, veterano: appraise(old, rival)?.max ?? 0, pede: askingPrice({ ...base, club: c, day: '2027-01-10' }, squad[21]!) };
  });
  // Todo perfil aparece no mercado: o mais calmo, uns três dias por janela. O clube de uma pessoa nunca procura sozinho.
  const days = (c: MarketClub): number => Array.from({ length: 2000 }, (_, i) => lookingToday('1', c, `dia${i}`)).filter(Boolean).length / 2000;
  for (const profile of PROFILES) assert.ok(days(club(profile)) > .09, profile);
  assert.ok(days(club('investor')) > 1.5 * days(club('conservative')));
  assert.equal(days({ ...club('investor'), control: 'human' }), 0);
  const by = Object.fromEntries(table.map((r) => [r.profile, r])) as Record<Profile, (typeof table)[number]>;
  assert.equal(new Set(table.map(({ profile: _, ...r }) => JSON.stringify(r))).size, PROFILES.length, JSON.stringify(table));
  assert.ok(by.investor.garoto > by.buyer.garoto && by.buyer.garoto > by.conservative.garoto, JSON.stringify(table));
  assert.ok(by.indebted.pede < by.developer.pede && by.developer.pede < by.investor.pede, 'quem precisa vende barato, quem investe segura');

  // O preço do vendedor: contrato curto, reserva e dívida baixam.
  const s = { ...base, club: club('conservative'), day: '2027-01-10' }, star = squad[21]!, price = (p: MarketPlayer, m = money) => askingPrice({ ...s, squad: squad.map((x) => (x.id === p.id ? p : x)), money: m }, p);
  const short = { ...star, until: '2028-01-01' };
  assert.ok(price(short) < .8 * price(star));
  assert.ok(price(star, { ...money, payables: 1 }) < .7 * price(star));
  assert.ok(price(squad[23]!) < price(star));
  const ask = price(star), seller = { ...s, squad };
  assert.deepEqual([answerOffer(seller, star, ask).kind, answerOffer(seller, star, Math.round(.7 * ask)).kind, answerOffer(seller, star, Math.round(.3 * ask)).kind, answerOffer(seller, star, Math.round(.7 * ask), 2, ask).kind], ['accept', 'counter', 'reject', 'reject']);
  // Quem deve não compra; quem não tem espaço na folha também não.
  for (const m of [{ ...money, payables: 1 }, { ...money, suggested: .8 * money.payroll }, { ...money, cash: 0 }]) assert.equal(appraiser({ ...base, money: m, club: club('buyer') })(young, rival), null);
  // Empréstimo em dia só encolhe a compra: metade do caixa em dívida ainda deixa comprar, e dívida muito acima dele não.
  const buys = (loans: number) => purse({ ...base, squad, money: { ...money, loans, suggested: 2e9 }, club: club('buyer') });
  assert.ok(buys(0) > buys(1.2 * money.cash) && buys(1.2 * money.cash) > 0 && buys(9 * money.cash) === 0);
  // Folha: o reforço conta só pela diferença para quem ele substitui, e o segundo da janela só entra com folga de verdade.
  const lean = { ...base, club: club('buyer'), money: { ...money, suggested: money.payroll } }, last = squad.filter((p) => p.position === 'ST').sort((a, b) => a.level - b.level)[0]!;
  assert.equal(wageRoom({ ...lean, money: { ...lean.money, cash: 3 * money.payroll } }, 'ST'), .95 * money.payroll - money.payroll + last.wage);
  assert.equal(wageRoom(lean, 'ST'), MARKET.stretch * money.payroll - money.payroll + last.wage, 'com muito caixa, a primeira contratação pode esticar a folha');
  assert.ok(wageRoom({ ...lean, squad: [...squad, man('novo', 'Clube', { position: 'GK', moved: true })] }, 'ST') < 0);
  // O atleta: descer de nível custa mais do que subir.
  const need = (reputation: number) => { const r = answerPlayer('1', 2027, star, club('buyer', 'Clube', 60), squad, club('buyer', 'Destino', reputation), 1); assert.ok(!r.ok); return r.minimum; };
  assert.ok(need(85) < need(60) && need(60) < need(35));
  // Descer demais pede um salário fora do comum, e deixar o país pesa como descer mais; voltar para casa não pesa. Veterano aceita um pouco mais, não tudo.
  const goes = (reputation: number, over: { country?: string; confederation?: string } = {}, age = 26, country = '1', level = 40) => {
    const p = man('x', 'Clube', { country, age, seasonAge: age, level }), r = answerPlayer('1', 2027, p, club('buyer', 'Clube', 60), [p], { ...club('buyer', 'Destino', reputation), ...over }, 1);
    assert.ok(!r.ok); return r.reason === 'wage';
  };
  const near = { country: '2' }, overseas = { country: '3', confederation: '2' };
  assert.deepEqual([[31, {}], [29, {}], [39, near], [41, near], [49, overseas], [51, overseas]].map(([r, c]) => goes(r as number, c as object)), [true, false, false, true, false, true]);
  assert.deepEqual([goes(31, overseas, 26, '3'), goes(21, {}, 33), goes(19, {}, 33), goes(39, overseas, 33), goes(41, overseas, 33)], [true, true, false, false, true]);
  // Quem sobraria no clube novo desce bem menos: no auge quase nada, veterano um pouco.
  assert.deepEqual([goes(57, {}, 26, '1', 90), goes(53, {}, 26, '1', 90), goes(45, {}, 33, '1', 90), goes(30, {}, 33, '1', 90)], [true, false, true, false]);
  // O preço cresce mais depressa que o salário: perto da média custa o de sempre, e um craque custa vários anos do que ganha.
  const years = (level: number) => value(1, level, 25, 'ST') / (12 * wageWeight(level, 25));
  assert.ok(years(85) > 4 * years(60) && years(50) < .5 * years(60), `${years(50)} ${years(60)} ${years(85)}`);
  assert.ok(value(1, 82, 33, 'ST') < .2 * value(1, 82, 26, 'ST'), 'veterano craque custa pouco');
  // Orçamento do ano: caixa preso a dívida e folha ainda paga uma contratação por janela; a segunda, só com o que sobra. Ninguém gasta quase um ano de folha num atleta.
  const big = { ...base, club: club('buyer'), money: { cash: 6 * money.payroll, loans: 10 * money.payroll, payables: 0, payroll: money.payroll, suggested: money.payroll } };
  assert.ok(purse(big) > money.payroll && purse({ ...big, squad: [...squad, man('novo', 'Clube', { moved: true })] }) < .5 * purse(big));
  assert.equal(purse({ ...big, money: { ...money, cash: 1e15 } }), MARKET.dearest * (12 * money.suggested));
  assert.ok(purse({ ...big, money: { ...money, cash: 1e15 } }) < 6 * money.suggested, 'nem com caixa sem fim um atleta custa meio ano de folha');
  // Entre dois do mesmo nível, interessa mais quem ainda poderá ser vendido.
  const wants = (seasonAge: number) => appraiser({ ...base, club: club('traditional') })(man('igual', 'Rival', { level: 66, age: seasonAge, seasonAge }), rival)!;
  assert.ok(wants(26).score > wants(31).score);
  // A estimativa erra, é estável e nunca lê o potencial.
  const seen = observe('1', rival, young, 2027);
  assert.notEqual(seen.level, young.level);
  assert.deepEqual(observe('1', rival, { ...young, potential: 99 }, 2027), seen);
});

test('janela por país: vale a de quem compra, na IA, na pessoa e no banco', async (t) => {
  const db = await freshDb(t), { universeId: u } = await foundUniverse(db, { ...CONFIG, countries: 2, clubsPerDivision: 6 }, 13);
  // Um país compra até março e volta em 19/7; o outro segue a janela do universo.
  const long = await one(db, 'SELECT max(id) FROM world.country WHERE universe_id = $1', [u]);
  await db.query(`INSERT INTO transfers.country_window VALUES ($1,$2,'preseason','01-04','03-02'), ($1,$2,'midseason','07-19','09-10')`, [u, long]);
  const clubsOf = async (own: boolean) => (await db.query<{ id: string }>(`SELECT id FROM clubs.club WHERE universe_id = $1 AND (country_id = $2) = $3 ORDER BY id`, [u, long, own])).rows.map((r) => r.id);
  const [mine, others] = [await clubsOf(true), await clubsOf(false)];
  assert.deepEqual([(await currentWindow(db, u, '2027-02-15', mine[0]))!.open, (await currentWindow(db, u, '2027-02-15', others[0]))!.open], [true, false]);
  assert.deepEqual(await currentWindow(db, u, '2027-03-03', mine[0]), { code: 'midseason', opensOn: '2027-07-19', closesOn: '2027-09-10', open: false });
  // O aviso de janela fechando segue o país do clube, como o mercado.
  const warned = async (club: string) => (await happenings(db, u, [club], '2027-01-29')).filter((h) => h.kind === 'window').map((h) => h.day);
  await liveTo(db, u, '2027-01-29');
  assert.deepEqual([await warned(mine[0]!), await warned(others[0]!)], [[], ['2027-01-31']]);
  await liveTo(db, u, '2027-02-25');
  // Fevereiro: só o país com a janela aberta procura atleta.
  const february = (await db.query<{ buyer: string }>(`SELECT buyer_club_id buyer FROM transfers.negotiation WHERE opened_on >= '2027-02-01'`)).rows;
  assert.ok(february.length > 0 && february.every((x) => mine.includes(x.buyer)), JSON.stringify(february));
  const m = await photo(db, u), p = [...m.players.values()].find((x) => mine.includes(x.clubId) && x.age > 20 && x.category === 'men_first' && !x.moved)!;
  await assert.rejects(inTx(db, (tx) => propose(tx, { universeId: u, playerId: p.id, sellerClubId: p.clubId, buyerClubId: others[0]!, windowCode: 'preseason', openedOn: m.day, expiresOn: m.day, toCategory: 'men_first', control: 'ai', feeCents: 1000n, wageCentsMonth: 1000n, contractUntil: '2029-01-01' })), /window is closed/);
  // Uma pessoa em cada país: a de fora da janela não propõe, mas responde a quem está na dela.
  const [buyer, seller] = [await one(db, `INSERT INTO identity.app_user (handle) VALUES ('compra') RETURNING id`), await one(db, `INSERT INTO identity.app_user (handle) VALUES ('vende') RETURNING id`)];
  await claimClub(db, buyer, mine[0]!); await claimClub(db, seller, others[0]!);
  const wanted = [...m.players.values()].find((x) => x.clubId === others[0] && x.age > 20 && x.age < 30 && x.position === 'CM' && x.category === 'men_first' && !x.moved)!;
  await give(db, mine[0]!, m.day, 10n ** 12n, 'aporte');
  const { min, max } = feeRange(m.rate, m.seed, wanted, m.year, 'human');
  const n = await proposeTransfer(db, buyer, mine[0]!, { playerId: wanted.id, feeCents: String(Math.round((min + max) / 2)), wageCentsMonth: String(wanted.wage), seasons: 2, category: 'men_first' });
  await assert.rejects(proposeTransfer(db, seller, others[0]!, { playerId: p.id, feeCents: '1000', wageCentsMonth: '1000', seasons: 2, category: 'men_first' }), code('window_closed'));
  assert.equal((await answerTransfer(db, seller, others[0]!, n.id, { version: n.version, action: 'reject' })).state, 'rejected');
  // Fim da janela de cada um: nada aberto atravessa.
  await liveTo(db, u, '2027-03-04');
  assert.equal(await one(db, `SELECT count(*)::int FROM transfers.negotiation WHERE state = 'open'`), 0);
});

test('craque veterano perde preço mais devagar; abaixo do nível de craque a idade pesa como antes', () => {
  const at = (level: number, age: number) => value(100_000, level, age, 'ST');
  const keeps = (level: number, age: number) => at(level, age) / at(level, 26);
  for (const age of [32, 34, 36]) {
    assert.equal(keeps(60, age).toFixed(9), keeps(70, age).toFixed(9), 'até o nível 70 a curva é a mesma');
    assert.ok(keeps(78, age) > keeps(70, age) && keeps(74, age) > keeps(70, age) && keeps(74, age) < keeps(78, age), 'sobe aos poucos até o 78');
  }
  for (let level = 60; level <= 90; level++) for (let age = 24; age < 42; age++) {
    assert.ok(at(level + 1, age) > at(level, age), `mais nível vale mais (${level}, ${age})`);
    assert.ok(at(level, age + 1) <= at(level, age), `mais idade não vale mais (${level}, ${age})`);
  }
});

test('dia travado: a resposta que falha é tentada no dia seguinte, e no último dia da janela a conversa de pessoa não se perde', async (t) => {
  const x = await start(t), { db } = x, { universeId: u } = await foundUniverse(db, CONFIG, 7), token = await x.login('dono');
  const first = await photo(db, u), order = [...first.clubs.values()].sort((a, b) => b.reputation - a.reputation), mine = order[1]!.id;
  const user = (await x.call('GET', '/v1/me', { token })).body['id'] as string;
  assert.equal((await x.call('POST', `/v1/clubs/${mine}/claim`, { token })).status, 200);
  await give(db, mine, '2027-01-10', 50_000_000_000n, 'aporte');
  const squad = (id: string) => first.squads.get(id)!.filter((p) => p.category === 'men_first' && p.position !== 'GK' && p.age >= 18);
  const players = squad(order.find((c) => c.id !== mine && squad(c.id).length > 20)!.id);
  // A proposta de uma pessoa é respondida na hora: para haver uma esperando o dia, ela entra direto no registro.
  const seller = players[0]!.clubId;
  const send = (i: number) => inTx(db, async (tx) => {
    const c = await lockUniverse(tx, u), w = (await currentWindow(tx, u, c.day))!;
    return propose(tx, {
      universeId: u, playerId: players[i]!.id, sellerClubId: seller, buyerClubId: mine, toCategory: 'men_first', windowCode: w.code, openedOn: c.day, expiresOn: w.closesOn, control: 'human', actor: user,
      feeCents: 100_000_000n, wageCentsMonth: BigInt(players[i]!.wage * 3), contractUntil: '2030-01-01',
    });
  });
  /** O dia do mercado com as respostas falhando, já depois das três tentativas. */
  const failing = () => inTx(db, async (tx) => {
    const c = await lockUniverse(tx, u);
    await marketDay(tx, c, decisions(tx, c, { aside: true, inject: (d) => { if (d === 'market_reply') throw new Error('falha na resposta'); } }));
    await nextDay(tx, u, c.day);
  });
  const state = async (id: string) => { const n = (await inTx(db, (tx) => negotiation(tx, id)))!; return [n.state, n.awaiting]; };
  const today = () => one(db, 'SELECT current_day::text FROM world.universe WHERE id = $1', [u]);

  const early = await send(0);
  await failing();
  assert.deepEqual(await state(early.id), ['open', 'seller'], 'continua em análise');
  await live(db, u);
  assert.notDeepEqual(await state(early.id), ['open', 'seller'], 'no dia seguinte é respondida');

  await liveTo(db, u, '2027-01-31'); // o último dia da janela
  const late = await send(1), day = await today();
  await assert.rejects(failing(), /falha na resposta/, 'o dia espera em vez de a proposta vencer');
  assert.deepEqual([await state(late.id), await today()], [['open', 'seller'], day]);
});

test('resposta em minutos: com prazo configurado, o clube do computador responde depois, e só uma vez', async (t) => {
  AI_REPLY.seconds = 300;
  t.after(() => { AI_REPLY.seconds = 0; });
  const x = await start(t), { db } = x, { universeId: u } = await foundUniverse(db, CONFIG, 7), token = await x.login('dono');
  const first = await photo(db, u), order = [...first.clubs.values()].sort((a, b) => b.reputation - a.reputation), mine = order[1]!.id;
  const user = (await x.call('GET', '/v1/me', { token })).body['id'] as string;
  assert.equal((await x.call('POST', `/v1/clubs/${mine}/claim`, { token })).status, 200);
  await give(db, mine, '2027-01-10', 50_000_000_000n, 'aporte');
  const squad = (id: string) => first.squads.get(id)!.filter((p) => p.category === 'men_first' && p.position !== 'GK' && p.age >= 18);
  const target = squad(order.find((c) => c.id !== mine && squad(c.id).length > 20)!.id)[0]!;
  const sent = await proposeTransfer(db, user, mine, { playerId: target.id, feeCents: '100000000', wageCentsMonth: String(target.wage * 3), seasons: 3, category: 'men_first' });
  assert.deepEqual([sent.state, sent.awaiting], ['open', 'seller']);
  const wait = Date.parse(sent.replyBy!) - Date.now();
  assert.ok(wait > 50_000 && wait <= 300_000, String(wait));
  assert.equal(await answerDue(db), 0, 'antes da hora nada sai');
  await db.query('UPDATE transfers.pending_reply SET reply_at = now() WHERE negotiation_id = $1', [sent.id]);
  assert.equal(await answerDue(db), 1);
  const after = (await inTx(db, (tx) => negotiation(tx, sent.id)))!;
  assert.ok(after.state !== 'open' || after.awaiting === 'buyer');
  assert.equal(await answerDue(db), 0);
  // A pessoa volta depois: a resposta está na lista, marcada para avisar.
  assert.equal((await listNegotiations(db, user, mine, { limit: 10 })).negotiations.find((n) => n.id === sent.id)!.answeredLater, true);

  // O dia vira antes da hora marcada: o fechamento do dia responde, e a hora que chega depois não faz nada.
  const other = squad(order.find((c) => c.id !== mine && c.id !== target.clubId && squad(c.id).length > 20)?.id ?? target.clubId).find((p) => p.id !== target.id)!;
  const second = await proposeTransfer(db, user, mine, { playerId: other.id, feeCents: '100000000', wageCentsMonth: String(other.wage * 3), seasons: 3, category: 'men_first' });
  assert.ok(second.replyBy);
  await live(db, u);
  const closed = (await inTx(db, (tx) => negotiation(tx, second.id)))!;
  assert.ok(closed.state !== 'open' || closed.awaiting === 'buyer', 'respondida no fechamento');
  await db.query('UPDATE transfers.pending_reply SET reply_at = now()');
  assert.equal(await answerDue(db), 0);
  assert.equal((await inTx(db, (tx) => negotiation(tx, second.id)))!.version, closed.version);
});

test('o empresário cede metade do caminho, nunca pede menos do que já ofereceram e encerra na terceira', () => {
  const ask = agentAsk(100_000, 27, false, [1, 5]), offer = { ...ask, wageCents: 105_000 };
  assert.deepEqual([ask.wageCents, ask.seasons, ask.signingCents], [110_000, 3, 330_000]);
  assert.equal(agentAnswer(1, 100_000, ask, ask).kind, 'accept');
  const back = agentAnswer(1, 100_000, ask, offer);
  assert.ok(back.kind === 'counter' && back.ask.wageCents >= offer.wageCents && back.ask.wageCents < ask.wageCents, JSON.stringify(back));
  // Sem luvas, o salário pedido não cai abaixo do que já estava na mesa.
  const bare = agentAnswer(1, 100_000, ask, { ...offer, signingCents: 0 });
  assert.ok(bare.kind === 'counter' && bare.ask.wageCents >= offer.wageCents);
  assert.equal(agentAnswer(1, 100_000, ask, { ...ask, wageCents: 60_000 }).kind, 'reject');
  assert.equal(agentAnswer(3, 100_000, ask, offer).kind, 'reject');
  // Luvas maiores compensam salário.
  assert.equal(agentAnswer(1, 100_000, ask, { ...offer, signingCents: ask.signingCents + 40_000 * 36 }).kind, 'accept');
});
