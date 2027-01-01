import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { smallUniverse, type UniverseConfig } from '../src/app/universe/generate.ts';
import { clubContracts, renewContract, seasonPreview } from '../src/app/contracts.ts';
import { answerTransfer, proposeTransfer } from '../src/app/transfers.ts';
import { offerPreContract, preContracts, preContractTargets } from '../src/app/pre-contracts.ts';
import { checkIntegrity } from '../src/app/integrity.ts';
import { AMBITION, LAST_YEAR, lastYear, merit, pull, snubs, stance, type LastYearFacts } from '../src/app/world/ambition.ts';
import { foundUniverse } from '../src/app/world/found.ts';
import { decisionDay, preContractDay, seekingOn } from '../src/app/world/pre-contracts.ts';
import { renewalDay } from '../src/app/world/early-renewals.ts';
import { answerOffer, askingPrice, leaving, type MarketPlayer } from '../src/app/world/market-rules.ts';
import { decisions } from '../src/app/world/aside.ts';
import { replaceContract } from '../src/modules/contracts/contract.ts';
import { postTransaction } from '../src/modules/finance/contract.ts';
import { inTx } from '../src/platform/db.ts';
import { AppError } from '../src/platform/errors.ts';
import { start } from './api-support.ts';
import { turn } from './season-support.ts';
import { walkTo } from './support.ts';

const code = (c: string, ...fields: string[]) => (e: unknown) => { assert.ok(e instanceof AppError, String(e)); assert.deepEqual([e.code, e.fields], [c, fields]); return true; };

test('craque no auge não desce; garoto, veterano e quem volta para casa têm outra conta', () => {
  assert.ok(merit(40) < merit(65) && merit(65) < merit(80) && merit(80) < merit(90) && merit(99) === merit(87));
  const star = { key: 'a', level: 80, seasonAge: 26, position: 'ST' as const, country: 'BR' }, at = (reputation: number, country = 'BR') => ({ reputation, country });
  assert.deepEqual([snubs(star, at(88), at(84)), snubs(star, at(88), at(70)), snubs(star, at(60), at(70)), snubs(star, at(60), at(57))], [false, true, false, false], 'subir, ou ir para um clube do mesmo tamanho, sempre pode');
  assert.deepEqual([snubs({ ...star, seasonAge: 33 }, at(88), at(60)), snubs({ ...star, seasonAge: 17 }, at(88), at(60)), snubs({ ...star, level: 62 }, at(88), at(55))], [false, false, false]);
  assert.deepEqual([snubs({ ...star, seasonAge: 33, position: 'GK' }, at(88), at(60)), snubs(star, at(88, 'ES'), at(70)), snubs(star, at(88, 'ES'), at(60))], [true, false, true]);
});

test('renovação: quem ficou grande demais recusa, a paciência varia de um para outro, e a moral pesa', () => {
  const p = (key: string, level = 72, seasonAge = 25) => ({ key, level, seasonAge, position: 'CM' as const }), of = (level: number, reputation: number, morale = 0, age = 25) =>
    Array.from({ length: 400 }, (_, i) => stance('s', 2027, p(`k${i}`, level, age), { reputation }, morale)).filter((x) => x.will === 'refuses').length / 400;
  assert.equal(of(72, 85), 0);
  const some = of(76, 72); assert.ok(some > .2 && some < .8, String(some));
  assert.equal(of(85, 60), 1);
  assert.ok(of(76, 72, .4) < some && of(76, 72, -.4) > some);
  assert.equal(of(85, 40, 0, 34), 0, 'veterano fica');
  assert.ok(of(50, 60, AMBITION.unhappy) > .4, 'infeliz, nem quem está no clube certo quer ficar');
  assert.deepEqual(stance('s', 2027, p('x'), { reputation: 60 }), stance('s', 2027, p('x'), { reputation: 60 }));
});

test('último ano: o bom jogador cobra o que o clube não entrega; o reserva e o garoto não', () => {
  const base: LastYearFacts = { seasonAge: 26, level: 70, reputation: merit(70), rank: 8, share: .8, wageRatio: 1, morale: 0, calm: .5, campaign: { title: false, falling: false, continental: false } };
  // Clube do tamanho dele, jogando e bem pago: nada pesa o bastante.
  assert.equal(lastYear(base, true).state, 'calm');
  // Encostado: o titular cobra com menos da metade dos minutos, o reserva só quando quase não entra.
  assert.deepEqual(lastYear({ ...base, share: .2 }, true), { state: 'leaves', gripes: ['bigger', 'bench'] });
  assert.equal(lastYear({ ...base, rank: 15, share: .2, level: 55, reputation: 70 }, true).state, 'calm');
  assert.equal(lastYear({ ...base, rank: 25, share: 0, level: 55, reputation: 70, calm: .2 }, true).state, 'leaves');
  const sits = { ...base, level: 60, reputation: 75, share: .2 };
  assert.deepEqual(lastYear(sits, true), { state: 'demands', gripes: ['bench'] });
  assert.equal(lastYear({ ...sits, wageRatio: .5 }, true).state, 'leaves');
  // Antes de julho só recusa quem acumulou muita queixa.
  assert.equal(lastYear({ ...sits, wageRatio: .5 }, false).state, 'calm');
  assert.equal(lastYear({ ...sits, wageRatio: .5, morale: -.5, rank: LAST_YEAR.star }, false).state, 'leaves');
  // A campanha pesa no titular: título e continente seguram, a queda empurra, e a estrela sem continente cobra.
  const flat = { ...base, share: .2, campaign: { title: false, falling: false, continental: false } };
  assert.equal(lastYear(flat, true).state, 'leaves');
  assert.equal(lastYear({ ...flat, campaign: { ...flat.campaign, title: true } }, true).state, 'calm');
  assert.deepEqual(lastYear({ ...base, level: 60, reputation: 75, campaign: { title: false, falling: true, continental: false } }, true).gripes, ['results']);
  // No meio da tabela nada muda; cair pesa mais na estrela do que no titular.
  assert.equal(lastYear({ ...base, rank: 1 }, true).state, 'calm');
  assert.equal(lastYear({ ...base, rank: 1, campaign: { ...base.campaign, falling: true } }, true).state, 'leaves');
  assert.equal(lastYear({ ...base, campaign: { ...base.campaign, falling: true } }, true).state, 'demands');
  // Reforço prometido segura a cobrança por time melhor; não trazido, pesa mais do que antes. O lugar prometido segura a do banco.
  const down = { ...base, rank: 1, campaign: { ...base.campaign, falling: true } };
  for (const reinforcement of ['waiting', 'done'] as const) assert.equal(lastYear({ ...down, reinforcement }, true).state, 'calm');
  assert.deepEqual(lastYear({ ...down, reinforcement: 'broken' }, true), { state: 'leaves', gripes: ['bigger', 'results', 'promise'] });
  assert.equal(lastYear({ ...flat, placePromised: true }, true).state, 'calm');
  // Fora da idade, ou sem queixa nenhuma.
  assert.equal(lastYear({ ...sits, seasonAge: 19 }, true).state, 'calm');
  assert.equal(lastYear({ ...base, reputation: 99, rank: 1, calm: 0 }, true).state, 'calm');
});

test('proposta de fora: clube maior, salário melhor e banco puxam; clube igual não', () => {
  const p = { wage: 100 };
  assert.ok(pull(p, 0, 100, false, null) < 0 && pull(p, -10, 100, false, null) > 0 && pull(p, 0, 200, false, null) > 0 && pull(p, 0, 100, true, null) > pull(p, 0, 100, false, null));
  assert.ok(pull(p, -5, 130, false, .5, -.5) > pull(p, -5, 130, false, .5, .5));
  assert.deepEqual([seekingOn('2027-06-30'), seekingOn('2027-07-01'), seekingOn('2027-12-10'), seekingOn('2027-12-11')], [false, true, true, false]);
  // Segunda-feira, com pelo menos duas semanas para pensar, e sempre antes da virada.
  for (const [day, due] of [['2027-07-01', '2027-07-19'], ['2027-07-05', '2027-07-19'], ['2027-12-10', '2027-12-27']]) assert.equal(decisionDay(day!), due);
});

const CONFIG: UniverseConfig = { ...smallUniverse, countries: 1, confederations: 1, clubsPerDivision: 4, squads: { men_first: 24, men_u20: 20, men_u17: 20 } };
async function setup(t: TestContext) {
  const x = await start(t), { db } = x, { universeId: u } = await foundUniverse(db, CONFIG, 7);
  const ids = (await db.query<{ id: string }>('SELECT id FROM clubs.club WHERE universe_id = $1 ORDER BY reputation DESC, id', [u])).rows.map((r) => r.id), big = ids[0]!, small = ids.at(-1)!;
  const who = async (name: string, club: string) => { const token = await x.login(name), id = (await x.call('GET', '/v1/me', { token })).body['id'] as string; assert.equal((await x.call('POST', `/v1/clubs/${club}/claim`, { token })).status, 200); return { token, id }; };
  const rich = await who('grande', big), poor = await who('pequeno', small);
  for (const c of [big, small]) await inTx(db, (tx) => postTransaction(tx, { clubId: c, worldDay: '2027-01-10', description: 'aporte', idempotencyKey: `aporte:${c}`, entries: [{ account: 'cash', cents: 50_000_000_000n }, { account: 'equity', cents: -50_000_000_000n }] }));
  const seed = (await db.query('SELECT seed::text s FROM world.universe WHERE id = $1', [u])).rows[0].s as string;
  const week = async (day: string) => { await walkTo(db, u, day); return inTx(db, (tx) => preContractDay(tx, { id: u, day, seed })); };
  return { ...x, u, big, small, rich, poor, week };
}

test('pré-contrato: procura, prazo para o dono, assinatura, e a virada o encontra no clube novo', async (t) => {
  const x = await setup(t), { db, big, small, rich, poor } = x;
  assert.deepEqual([(await preContractTargets(db, rich.id, big, { position: 'CB', limit: 50 })).players, (await preContracts(db, rich.id, big)).period], [[], { opensOn: '2027-07-01', closesOn: '2027-12-10', open: false }]);
  await walkTo(db, x.u, '2027-07-01');
  const listed = [];
  for (const position of ['CB', 'CM', 'ST', 'RB', 'LB', 'AM', 'DM', 'RW', 'LW', 'GK'] as const) listed.push(...(await preContractTargets(db, rich.id, big, { position, limit: 100 })).players);
  const theirs = listed.filter((p) => p.club.id === small && p.interest === 'likely').sort((a, b) => b.level.low + b.level.high - a.level.low - a.level.high);
  assert.ok(theirs.length >= 3, `${theirs.length} em fim de contrato no menor clube`);
  assert.ok(listed.every((p) => p.club.id !== big && !('until' in p)));
  const [star, second] = theirs as [typeof theirs[0], typeof theirs[0]], deal = async (id: string) => (await clubContracts(db, poor.id, small)).contracts.find((c) => c.player.id === id)!;
  assert.deepEqual([(await deal(star.id)).suitors, (await deal(star.id)).nextClub], [[], null]);

  const send = (id: string, wage: string, seasons = 2, token = rich.token, club = big) => x.call('POST', `/v1/clubs/${club}/pre-contracts`, { token, body: { playerId: id, wageCentsMonth: wage, seasons } });
  const low = await send(star.id, '1');
  assert.deepEqual([low.status, low.body['outcome'], low.body['reason'], low.body['decidesOn'], low.body['offersLeft']], [200, 'refused', 'wage', null, 2]);
  // Bem mais do que ele pede: o clube maior e o salário o puxam para fora.
  const wage = String(3n * BigInt(low.body['asks'].wageCentsMonth)), yes = await send(star.id, wage), again = await send(star.id, wage);
  assert.deepEqual([yes.body['outcome'], yes.body['decidesOn'], yes.body['contractEndsOn'], again.body['replayed']], ['listening', '2027-07-19', '2029-12-31', true]);
  assert.equal((await send(star.id, String(BigInt(wage) + 1000n))).body['code'], 'already_negotiating');
  assert.equal((await send(star.id, wage, 2, poor.token)).body['code'], 'forbidden');
  assert.deepEqual((await send(star.id, wage, 2, poor.token, small)).body['fields'], ['own_player']);

  // O dono fica sabendo, sem o valor, e ele já não quer renovar.
  const now = await deal(star.id);
  assert.deepEqual([now.will, now.willReason, now.suitors.map((s) => [s.clubId, s.decidesOn])], ['refuses', now.willReason, [[big, '2027-07-19']]]);
  assert.ok(now.willReason === 'outside_offer' || now.willReason === 'ambition');
  const no = await renewContract(db, poor.id, small, star.id, { contractId: now.contractId, seasons: 3, wageCentsMonth: now.wageCentsMonth });
  assert.deepEqual([no.outcome, no.reason, no.asks], ['refused', now.willReason, null]);
  const theirView = await preContracts(db, poor.id, small);
  assert.deepEqual(theirView.deals.map((d) => [d.player.id, d.direction, d.state, d.day, d.wageCentsMonth]), [[star.id, 'out', 'deciding', '2027-07-19', null]]);

  // Outro atleta: proposta igual à que ele pede, e o dono renova a tempo.
  const ask = (await send(second.id, '1')).body['asks'];
  if (ask) await send(second.id, ask.wageCentsMonth, ask.seasons);
  const mine = await deal(second.id);
  if (mine.will !== 'refuses') {
    const first = await renewContract(db, poor.id, small, second.id, { contractId: mine.contractId, seasons: 3, wageCentsMonth: '100000' });
    assert.equal((await renewContract(db, poor.id, small, second.id, { contractId: mine.contractId, seasons: first.asks!.seasons, wageCentsMonth: first.asks!.wageCentsMonth })).outcome, 'accepted');
  }

  // Porta fechada ao recusar uma venda também impede acertar de graça com outro atleta do mesmo clube.
  const third = theirs[2]!.id, offer = (feeCents: string) => proposeTransfer(db, rich.id, big, { playerId: third, feeCents, wageCentsMonth: '100000', seasons: 2, category: 'men_first' });
  const floor = await offer('1').then(() => '', (e: { fields: string[] }) => e.fields.find((f) => f.startsWith('minimum:'))!.slice(8));
  const sale = await offer(floor);
  await answerTransfer(db, poor.id, small, sale.id, { version: sale.version, action: 'reject', block: true });
  await assert.rejects(offerPreContract(db, rich.id, big, { playerId: third, seasons: 2, wageCentsMonth: wage }), code('offers_blocked', 'until:2027-07-31'));

  const done = await x.week('2027-07-19');
  assert.ok(done.signed >= 1, JSON.stringify(done));
  const signed = await deal(star.id);
  assert.deepEqual([signed.will, signed.nextClub?.clubId, signed.suitors, signed.category, signed.endsOn], ['gone', big, [], 'men_first', '2027-12-31']);
  await assert.rejects(renewContract(db, poor.id, small, star.id, { contractId: signed.contractId, seasons: 3, wageCentsMonth: wage }), code('player_not_transferable', 'pre_contract'));
  await assert.rejects(offerPreContract(db, rich.id, big, { playerId: star.id, seasons: 2, wageCentsMonth: '1000' }), code('player_not_transferable', 'pre_contract'));
  if (mine.will !== 'refuses') assert.equal((await deal(second.id)).nextClub, null, 'quem renovou não sai');
  const periods = (await db.query(`SELECT club_id c, lower(period)::text a, upper(period)::text b FROM contracts.contract WHERE player_id = $1 AND upper(period) > '2027-07-19' ORDER BY period`, [star.id])).rows;
  assert.deepEqual([periods.length, periods[0].c, periods[0].b, periods[1]], [2, small, '2028-01-01', { c: big, a: '2028-01-01', b: '2030-01-01' }]);
  await assert.rejects(db.query('DELETE FROM transfers.pre_contract'), /append|change|forbid/i);
  assert.ok(!(await seasonPreview(db, poor.id, small)).players.some((p) => p.player.id === star.id));

  await walkTo(db, x.u, '2027-12-31');
  await turn(db, x.u, '2027-12-31');
  await walkTo(db, x.u, '2028-01-01');
  const team = (await db.query(`SELECT t.club_id c, t.category k FROM academy.squad_member s JOIN clubs.team t ON t.id = s.team_id WHERE s.player_id = $1 AND s.period @> '2028-01-01'::date`, [star.id])).rows;
  assert.deepEqual(team, [{ c: big, k: 'men_first' }]);
  assert.deepEqual((await checkIntegrity(db, 4)).flatMap((c) => c.problems), []);
});

test('proposta de fora se cobre: abaixo do valor ele não conversa, a partir dele a resposta volta a ser sobre o contrato', async (t) => {
  const x = await setup(t), { db, big, small, rich, poor } = x;
  await walkTo(db, x.u, '2027-07-01');
  const listed = [];
  for (const position of ['CB', 'CM', 'ST', 'RB', 'LB', 'AM', 'DM', 'RW', 'LW', 'GK'] as const) listed.push(...(await preContractTargets(db, rich.id, big, { position, limit: 100 })).players);
  const send = (id: string, wage: string) => x.call('POST', `/v1/clubs/${big}/pre-contracts`, { token: rich.token, body: { playerId: id, wageCentsMonth: wage, seasons: 2 } });
  let seen = 0;
  for (const p of listed.filter((q) => q.club.id === small && q.interest === 'likely')) {
    const low = await send(p.id, '1');
    if (!low.body['asks']) continue;
    await send(p.id, String(3n * BigInt(low.body['asks'].wageCentsMonth)));
    const c = (await clubContracts(db, poor.id, small)).contracts.find((y) => y.player.id === p.id)!;
    if (c.willReason !== 'outside_offer') continue;
    const below = await renewContract(db, poor.id, small, p.id, { contractId: c.contractId, seasons: 3, wageCentsMonth: String(BigInt(c.keepWageCentsMonth!) - 1000n) });
    assert.equal(below.outcome === 'refused' && below.reason === 'outside_offer', c.will === 'refuses');
    const over = await renewContract(db, poor.id, small, p.id, { contractId: c.contractId, seasons: 3, wageCentsMonth: c.keepWageCentsMonth! });
    assert.notEqual(over.reason, 'outside_offer');
    seen++;
    break;
  }
  assert.equal(seen, 1, 'ninguém foi tentado por proposta de fora neste mundo');
});

test('sozinhos, os clubes da IA disputam quem acaba contrato, e o segundo semestre se repete igual', async (t) => {
  const run = async () => {
    const x = await setup(t), sum = { approaches: 0, signed: 0, stayed: 0 };
    for (let d = Date.parse('2027-07-05'); d <= Date.parse('2027-12-27'); d += 7 * 864e5) { const r = await x.week(new Date(d).toISOString().slice(0, 10)); for (const k of ['approaches', 'signed', 'stayed'] as const) sum[k] += r[k]; }
    const list = (await x.db.query(`SELECT p.full_name n, a.name de, b.name para, signed_on::text d, wage_cents_month::text w FROM transfers.pre_contract x JOIN players.player p ON p.id = x.player_id JOIN clubs.club a ON a.id = from_club_id JOIN clubs.club b ON b.id = to_club_id ORDER BY d, n`)).rows;
    return { sum, list, x };
  };
  const [a, b] = [await run(), await run()];
  assert.deepEqual([a.sum, a.list], [b.sum, b.list]);
  assert.ok(a.sum.approaches > 0 && a.sum.signed === a.list.length, JSON.stringify(a.sum));
  await walkTo(a.x.db, a.x.u, '2027-12-31');
  await turn(a.x.db, a.x.u, '2027-12-31');
});

test('dia travado: a decisão de pré-contrato que falha fica em análise e sai no dia seguinte', async (t) => {
  const x = await setup(t), { db, u, big, small, rich } = x;
  await walkTo(db, u, '2027-07-01');
  const listed = [];
  for (const position of ['CB', 'CM', 'ST', 'RB', 'LB', 'AM', 'DM', 'RW', 'LW', 'GK'] as const) listed.push(...(await preContractTargets(db, rich.id, big, { position, limit: 100 })).players);
  const star = listed.filter((p) => p.club.id === small && p.interest === 'likely').sort((a, b) => b.level.low + b.level.high - a.level.low - a.level.high)[0]!;
  const send = (wage: string) => x.call('POST', `/v1/clubs/${big}/pre-contracts`, { token: rich.token, body: { playerId: star.id, wageCentsMonth: wage, seasons: 2 } });
  const yes = await send(String(3n * BigInt((await send('1')).body['asks'].wageCentsMonth)));
  assert.equal(yes.body['outcome'], 'listening');
  const due = yes.body['decidesOn'] as string, next = new Date(Date.parse(due) + 864e5).toISOString().slice(0, 10);
  const seed = (await db.query('SELECT seed::text s FROM world.universe WHERE id = $1', [u])).rows[0].s as string;
  await walkTo(db, u, due);
  await inTx(db, (tx) => preContractDay(tx, { id: u, day: due, seed }, decisions(tx, { id: u, day: due }, { aside: true, inject: (d) => { if (d === 'pre_contract_decision') throw new Error('falha na decisão'); } })));
  const state = async () => (await preContracts(db, rich.id, big)).deals.filter((e) => e.player.id === star.id).map((e) => [e.state, e.day]);
  await walkTo(db, u, next);
  assert.deepEqual(await state(), [['deciding', next]], 'continua em análise, nunca recusada');
  assert.equal((await inTx(db, (tx) => preContractDay(tx, { id: u, day: next, seed }))).signed, 1);
  assert.deepEqual((await state()).map((s) => s[0]), ['signed']);
  await assert.rejects(db.query(`UPDATE transfers.approach SET decides_on = decides_on - 1`), /append-only/);
});

test('clube da IA: quem chegou hoje não trava o dia ao ser olhado para renovação', async (t) => {
  const x = await setup(t), { db, u } = x, seed = (await db.query('SELECT seed::text s FROM world.universe WHERE id = $1', [u])).rows[0].s as string;
  await db.query(`UPDATE clubs.club SET control = 'ai' WHERE universe_id = $1`, [u]);
  // Quem renovaria hoje; desfaz e faz o contrato dele começar amanhã, como o de quem o clube acabou de comprar.
  const found: { club: string; player: string }[] = [], undo = new Error('desfaz');
  let day = '', next = '';
  for (const [d, n] of [['2027-03-01', '2027-03-02'], ['2027-03-08', '2027-03-09'], ['2027-03-15', '2027-03-16'], ['2027-03-22', '2027-03-23']]) {
    day = d!; next = n!;
    await walkTo(db, u, day);
    await assert.rejects(inTx(db, async (tx) => {
    await renewalDay(tx, { id: u, day, seed });
    found.push(...(await tx.query<{ club: string; player: string }>(`SELECT club_id::text club, player_id::text player FROM contracts.offer WHERE universe_id = $1 AND kind = 'renewal'`, [u])).rows);
    throw undo;
    }), undo);
    if (found.length) break;
  }
  assert.ok(found.length > 0);
  await inTx(db, async (tx) => { for (const f of found) {
    const c = (await tx.query<{ until: string; wage: string }>(`SELECT upper(period)::text "until", wage_cents_month::text wage FROM contracts.contract WHERE player_id = $1 AND club_id = $2 AND period @> $3::date`, [f.player, f.club, next])).rows[0]!;
    await replaceContract(tx, { universeId: u, playerId: f.player, from: f.club, to: f.club, on: next, until: c.until, wageCentsMonth: c.wage });
  } });
  await inTx(db, (tx) => renewalDay(tx, { id: u, day, seed }));
  const again = await db.query('SELECT 1 FROM contracts.offer WHERE universe_id = $1 AND player_id = ANY($2::bigint[])', [u, found.map((f) => f.player)]);
  assert.equal(again.rowCount, 0);
});

test('clube da IA: renova cedo com o titular que aceita ficar, e põe à venda quem sairia de graça', async (t) => {
  const x = await setup(t), { db, u } = x, seed = (await db.query('SELECT seed::text s FROM world.universe WHERE id = $1', [u])).rows[0].s as string;
  await db.query(`UPDATE clubs.club SET control = 'ai' WHERE universe_id = $1`, [u]);
  await walkTo(db, u, '2027-02-22');
  assert.equal(await inTx(db, (tx) => renewalDay(tx, { id: u, day: '2027-02-22', seed })), 0, 'antes de março, ninguém');
  let done = 0;
  for (const day of ['2027-03-01', '2027-03-08', '2027-03-15', '2027-03-22']) { await walkTo(db, u, day); done += await inTx(db, (tx) => renewalDay(tx, { id: u, day, seed })); }
  assert.ok(done > 0);
  const kept = (await db.query(`SELECT o.player_id id, o.contract_until::text "until", c.club_id = o.club_id same, upper(c.period)::text ends, c.wage_cents_month = o.wage_cents_month wage
    FROM contracts.offer o JOIN contracts.contract c ON c.player_id = o.player_id AND c.period @> '2027-04-01'::date WHERE o.universe_id = $1 AND o.kind = 'renewal'`, [u])).rows;
  assert.equal(kept.length, done);
  assert.equal(new Set(kept.map((k) => k.id)).size, done, 'cada um renova uma vez só');
  for (const k of kept) assert.ok(k.same && k.wage && k.ends === k.until && k.until > '2028-01-01', JSON.stringify(k));
  assert.equal(await inTx(db, (tx) => renewalDay(tx, { id: u, day: '2027-03-23', seed })), 0, 'só às segundas');
  assert.deepEqual((await checkIntegrity(db)).filter((i) => i.problems.length), []);

  const club = { id: '1', name: 'Pequeno', control: 'ai' as const, reputation: 50, profile: 'traditional' as const, country: '1', confederation: '1', teams: new Map() };
  const star: MarketPlayer = { id: '9', key: 'craque|2001', name: 'craque', age: 25, seasonAge: 26, position: 'CM', country: '1', confederation: '1', level: 84, potential: null, clubId: '1', category: 'men_first', wage: 100_000_000, until: '2028-01-01', moved: false };
  assert.deepEqual([leaving(seed, 2027, star, club), leaving(seed, 2027, { ...star, until: '2029-01-01' }, club), leaving(seed, 2027, { ...star, level: 50 }, club)], [true, false, false]);
  const s = { club, squad: [star], money: { cash: 1e12, loans: 0, payables: 0, payroll: 1e8, suggested: 2e8 }, rate: 1e6, seed, year: 2027, day: '2027-07-05' }, long = { ...star, until: '2029-01-01' };
  assert.equal(answerOffer(s, star, askingPrice(s, star)).kind, 'accept', 'único da posição, mas sairia de graça');
  const sLong = { ...s, squad: [long, { ...long, id: '10', key: 'b|2001', level: 60 }] }; assert.deepEqual(answerOffer(sLong, long, askingPrice(sLong, long)), { kind: 'reject', reason: 'key_player' });
});
