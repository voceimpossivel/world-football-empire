import test from 'node:test';
import { seal } from './talk-support.ts';
import assert from 'node:assert/strict';
import { smallUniverse } from '../src/app/universe/generate.ts';
import { foundUniverse } from '../src/app/world/found.ts';
import type { Tx } from '../src/platform/db.ts';
import { openMarket, payrollCeiling, payrollLimit, type Market } from '../src/app/world/market.ts';
import { feeRange, type MarketPlayer } from '../src/app/world/market-rules.ts';
import { answerTransfer, proposeTransfer } from '../src/app/transfers.ts';
import { financialHealth } from '../src/app/world/finance.ts';
import { currentWindow, negotiation, propose } from '../src/modules/transfers/contract.ts';
import { postTransaction } from '../src/modules/finance/contract.ts';
import { lockUniverse } from '../src/modules/world/contract.ts';
import { inTx, type Db } from '../src/platform/db.ts';
import { AppError } from '../src/platform/errors.ts';
import { start } from './api-support.ts';

const CONFIG = { ...smallUniverse, clubsPerDivision: 4, squads: { men_first: 24, men_u20: 20, men_u17: 20 } };
const photo = (db: Db, u: string): Promise<Market> => inTx(db, async (tx) => { const c = await lockUniverse(tx, u); return openMarket(tx, c, (await currentWindow(tx, u, c.day))!); });
const give = (db: Db, club: string, cents: bigint, key: string) => inTx(db, (tx) => postTransaction(tx, { clubId: club, worldDay: '2027-01-10', description: key, idempotencyKey: key, entries: [{ account: 'cash', cents }, { account: 'equity', cents: -cents }] }));
const is = (code: string, field?: string) => (e: unknown) => { assert.ok(e instanceof AppError, String(e)); assert.equal(e.code, code); if (field) assert.equal(e.fields[0], field); return true; };

test('duas pessoas combinadas não passam dinheiro nem atletas de um clube ao outro, e a folha tem teto', async (t) => {
  const x = await start(t), { db } = x, { universeId: u } = await foundUniverse(db, CONFIG, 7);
  const first = await photo(db, u), order = [...first.clubs.values()].sort((a, b) => b.reputation - a.reputation), mine = order[1]!.id, theirs = order[2]!.id, ai = order[0]!.id;
  const who = async (name: string, club: string) => {
    const token = await x.login(name);
    assert.equal((await x.call('POST', `/v1/clubs/${club}/claim`, { token })).status, 200);
    return { token, id: (await x.call('GET', '/v1/me', { token })).body['id'] as string };
  };
  const me = await who('um', mine), ally = await who('dois', theirs);
  await give(db, mine, 900_000_000_000n, 'aporte');
  const m = await photo(db, u), of = (club: string) => m.squads.get(club)!.filter((p) => p.category === 'men_first' && p.position !== 'GK' && p.age >= 20);
  const offer = (p: MarketPlayer, over = {}) => ({ playerId: p.id, feeCents: String(range(p).max), wageCentsMonth: String(p.wage * 2), seasons: 3, category: 'men_first' as const, ...over });
  const range = (p: MarketPlayer) => feeRange(m.rate, m.seed, p, m.year, 'human');

  await t.test('preço fora da faixa é recusado na proposta, com os limites, e nada fica gravado', async () => {
    const p = of(theirs)[0]!, { min, max } = range(p);
    for (const fee of [1, min - 1, max + 1, 500_000_000_000]) {
      const r = await x.call('POST', `/v1/clubs/${mine}/transfers`, { token: me.token, body: offer(p, { feeCents: String(fee) }) });
      assert.deepEqual([r.status, r.body['code'], r.body['fields']], [409, 'price_out_of_range', ['feeCents', `minimum:${min}`, `maximum:${max}`]]);
    }
    assert.equal((await db.query('SELECT 1 FROM transfers.negotiation')).rowCount, 0);
    for (const [q, fee] of [[p, min], [of(theirs)[7]!, range(of(theirs)[7]!).max]] as const) {
      const n = await proposeTransfer(db, me.id, mine, offer(q, { feeCents: String(fee) }));
      await answerTransfer(db, me.id, mine, n.id, { version: 1, action: 'withdraw' });
    }
  });

  await t.test('nem despejando o caixa num clube da IA que o outro assumiria depois', async () => {
    const p = of(ai)[0]!, { min, max } = feeRange(m.rate, m.seed, p, m.year, 'ai');
    assert.ok(max > 2 * range(p).max, 'a IA pode pedir caro por um titular');
    await assert.rejects(proposeTransfer(db, me.id, mine, offer(p, { feeCents: String(max + 1) })), is('price_out_of_range', 'feeCents'));
    const n = await proposeTransfer(db, me.id, mine, offer(p, { feeCents: String(min) }));
    assert.deepEqual([n.state, n.closeReason, n.blockedUntil], ['rejected', 'insulting_offer', '2027-02-09'], 'oferta de um centavo a IA recusa na hora e não ouve mais');
    await assert.rejects(proposeTransfer(db, me.id, mine, offer(of(ai)[1]!)), is('offers_blocked', 'until:2027-02-09'));
  });

  await t.test('nem na contraproposta, nem no aceite de uma conversa que a IA começou', async () => {
    const [, p, q] = of(theirs), n = await proposeTransfer(db, me.id, mine, offer(p!));
    await assert.rejects(answerTransfer(db, ally.id, theirs, n.id, { version: 1, action: 'counter', feeCents: String(range(p!).max * 50) }), is('price_out_of_range', 'feeCents'));
    assert.equal((await negotiation(db, n.id))!.version, 1);
    await answerTransfer(db, me.id, mine, n.id, { version: 1, action: 'withdraw' });
    // A IA abriu a conversa e uma pessoa assumiu o clube depois: o preço antigo não vale mais por si só.
    const old = await inTx(db, async (tx) => propose(tx, {
      universeId: u, playerId: q!.id, sellerClubId: theirs, buyerClubId: mine, windowCode: 'preseason', openedOn: (await lockUniverse(tx, u)).day, expiresOn: '2027-01-14', toCategory: 'men_first', control: 'ai',
      feeCents: BigInt(range(q!).max) * 40n, wageCentsMonth: BigInt(q!.wage * 2), contractUntil: '2030-01-01',
    }));
    await assert.rejects(answerTransfer(db, ally.id, theirs, old.id, { version: 1, action: 'accept' }), is('price_out_of_range', 'feeCents'));
    assert.equal((await negotiation(db, old.id))!.state, 'open', 'ainda dá para acertar o preço');
  });

  await t.test('quem caiu de divisão só pode gastar o que sustenta, e quem já gasta mais não aumenta', async () => {
    // Um clube da segunda divisão cujo teto comum (85% da receita) passa do que as contas sustentam e da folha atual.
    const second = (await db.query<{ id: string; top: string }>(`SELECT DISTINCT t.club_id id, a.id top FROM clubs.team t JOIN competitions.entry n ON n.team_id = t.id JOIN competitions.edition e ON e.id = n.edition_id
      JOIN competitions.competition k ON k.id = e.competition_id JOIN competitions.competition a ON a.country_id = k.country_id AND a.region IS NULL AND a.category = k.category AND a.tier = 1
      WHERE k.universe_id = $1 AND t.category = 'men_first' AND k.region IS NULL AND k.tier = 2 ORDER BY 1 LIMIT 1`, [u])).rows[0]!;
    const read = async (tx: Tx) => ({ ...(await payrollLimit(tx, second.id)), h: (await financialHealth(tx, [second.id])).get(second.id)! });
    const before = await inTx(db, read), held = [before.h.payrollCents, before.h.suggestedPayrollCents].reduce((a, b) => (a > b ? a : b)), undo = new Error('desfaz');
    assert.equal(before.beforeRelegation, null);
    assert.ok(held < before.limit, `o clube do teste precisa ter folga: ${held} ${before.limit}`);
    let after: Awaited<ReturnType<typeof read>> | undefined;
    await assert.rejects(inTx(db, async (tx) => {
      // As inscrições de uma edição sorteada são travadas; só o teste escreve no passado.
      await tx.query('SET LOCAL session_replication_role = replica');
      // Como se ele tivesse jogado a primeira divisão no ano passado. Cópia da edição atual, com o ano trocado.
      const edition = (await tx.query<{ id: string }>(`INSERT INTO competitions.edition OVERRIDING SYSTEM VALUE
        SELECT (jsonb_populate_record(NULL::competitions.edition, to_jsonb(e) || jsonb_build_object('id', e.id + 1000000, 'season', '2026'))).*
          FROM competitions.edition e WHERE competition_id = $1 LIMIT 1 RETURNING id`, [second.top])).rows[0]!.id;
      await tx.query(`INSERT INTO competitions.entry (edition_id, universe_id, category, team_id, seed) SELECT $1, $2, 'men_first', id, 1 FROM clubs.team WHERE club_id = $3 AND category = 'men_first'`, [edition, u, second.id]);
      after = await read(tx);
      throw undo;
    }), (e) => e === undo);
    assert.equal(after!.limit, held);
    assert.equal(after!.beforeRelegation, before.limit, 'a tela recebe o teto que valia sem a queda');
  });

  await t.test('a folha do comprador não passa do que o clube sustenta; o vendedor não fica sabendo do salário', async () => {
    const [p, q, r] = of(theirs).slice(3).sort((y, z) => y.wage - z.wage), health = await inTx(db, async (tx) => (await financialHealth(tx, [mine])).get(mine)!);
    const cap = [health.suggestedPayrollCents, health.projectedRevenueCents * 85n / 1200n].reduce((a, b) => (a > b ? a : b)), all = cap - BigInt(m.squads.get(mine)!.reduce((n, y) => n + y.wage, 0)), extra = (all - 400_000_000n) / 4n, room = all - extra * 4n;
    assert.ok(extra > 0n, String(all));
    // Salários antigos deixam pouca folga: assim quem para a proposta é a folha, e não o teto por salário.
    await inTx(db, async (tx) => { await tx.query('SET LOCAL session_replication_role = replica'); await tx.query('UPDATE contracts.contract SET wage_cents_month = wage_cents_month + $2 WHERE player_id = ANY($1)', [m.squads.get(mine)!.slice(0, 4).map((y) => y.id), extra]); });
    await assert.rejects(proposeTransfer(db, me.id, mine, offer(p!, { wageCentsMonth: String(room + 1n) })), is('payroll_limit', 'wageCentsMonth'));
    await assert.rejects(proposeTransfer(db, me.id, mine, offer(of(order[3]!.id)[0]!, { wageCentsMonth: '9000000000000' })), is('payroll_limit', 'wageCentsMonth'), 'vale também contra a IA');
    // Duas propostas que cabem sozinhas e não juntas: a segunda não se conclui, mesmo no mesmo dia.
    const wage = String(room * 7n / 10n), a = await proposeTransfer(db, me.id, mine, offer(q!, { wageCentsMonth: wage })), b = await proposeTransfer(db, me.id, mine, offer(r!, { wageCentsMonth: wage }));
    await answerTransfer(db, ally.id, theirs, a.id, { version: 1, action: 'accept' });
    assert.equal((await seal(db, me.id, mine, a.id)).state, 'completed');
    const second = await answerTransfer(db, ally.id, theirs, b.id, { version: 1, action: 'accept' });
    assert.deepEqual([second.state, second.closeReason, second.wageCentsMonth], ['cancelled', 'payroll_limit', null]);
  });
  assert.deepEqual(x.logged, []);
});
