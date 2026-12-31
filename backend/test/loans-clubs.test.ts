import test from 'node:test';
import assert from 'node:assert/strict';
import { smallUniverse } from '../src/app/universe/generate.ts';
import { foundUniverse } from '../src/app/world/found.ts';
import { clubContracts } from '../src/app/contracts.ts';
import { borrow, decline, loanMarket } from '../src/app/loans.ts';
import { giveTurn, LENDING, LOAN } from '../src/app/world/lending.ts';
import { checkIntegrity } from '../src/app/integrity.ts';
import { balanceDrift } from '../src/modules/finance/contract.ts';
import { SLOTS, type Candidate } from '../src/app/world/lineup.ts';
import { start } from './api-support.ts';
import { freshDb } from './support.ts';
import { fakeEngine, runTo } from './world-support.ts';
import { CONFIG, code, setup } from './loans-support.ts';

test('clubes da IA emprestam entre si: só titular garantido, dentro dos limites, e todos voltam', async (t) => {
  fakeEngine(t);
  const db = await freshDb(t), { universeId: u } = await foundUniverse(db, { ...smallUniverse, countries: 1, confederations: 1, clubsPerDivision: 6, squads: { men_first: 24, men_u20: 24, men_u17: 20 } }, 7);
  await runTo(db, u, '2027-06-01');
  const rows = async (sql: string) => (await db.query(sql)).rows;
  const loans = await rows(`SELECT l.*, l.starts_on::text d, extract(year FROM age(l.agreed_on, p.birth_date))::int age, a.control, b.control hosting, a.reputation >= b.reputation down, p.position FROM transfers.loan l JOIN players.player p ON p.id = l.player_id JOIN clubs.club a ON a.id = l.owner_club_id JOIN clubs.club b ON b.id = l.host_club_id`);
  t.diagnostic(`${loans.length} empréstimos entre 12 clubes`);
  assert.ok(loans.length >= 4, `${loans.length}`);
  assert.ok(loans.every((l: Record<string, unknown>) => Number(l['age']) >= LOAN.youngest && l['role'] === 'starter' && l['control'] === 'ai' && l['hosting'] === 'ai'));
  assert.ok(loans.every((l: Record<string, unknown>) => l['down'] === true), 'ninguém vai jogar num clube maior');
  assert.ok(loans.filter((l: Record<string, unknown>) => l['position'] === 'GK').length <= loans.length / 4, 'goleiro é exceção');
  for (const k of ['owner_club_id', 'host_club_id']) assert.ok((await rows(`SELECT 1 FROM transfers.loan GROUP BY ${k} HAVING count(*) > ${LENDING.out}`)).length === 0, k);
  assert.equal((await rows(`SELECT 1 FROM academy.squad_member m JOIN clubs.team t ON t.id = m.team_id WHERE t.category = 'men_first' AND m.period @> DATE '2027-06-01' GROUP BY t.id HAVING count(*) > 28`)).length, 0);
  assert.deepEqual((await checkIntegrity(db)).filter((c) => c.problems.length), []);
  await runTo(db, u, '2028-01-02');
  assert.equal((await rows(`SELECT 1 FROM transfers.loan l JOIN academy.squad_member m ON m.player_id = l.player_id AND m.period @> DATE '2027-12-31' JOIN clubs.team t ON t.id = m.team_id WHERE t.club_id <> l.owner_club_id`)).length, 0, 'todos voltaram');
});

test('clube da IA pede um garoto da pessoa: poucos pedidos, resposta uma vez, e aceitar é emprestar', async (t) => {
  fakeEngine(t);
  const x = await setup(t, { ...CONFIG, clubsPerDivision: 6 }, 8), { db, u, me, mine, token } = x, page = async () => (await x.call('GET', `/v1/clubs/${mine}/loans`, { token })).body;
  assert.deepEqual((await page())['requests'], []);
  await runTo(db, u, '2027-01-14'); // a primeira quarta-feira é 13/01
  const [q] = (await page())['requests'];
  assert.ok(q, 'alguém pediu');
  assert.deepEqual([q.askedOn, q.answerUntil, q.startsOn, q.endsOn, q.role, q.player.age >= LOAN.youngest], ['2027-01-13', '2027-01-19', '2027-01-15', '2027-12-30', 'starter', true]);
  const facts = (await db.query(`SELECT b.control, b.reputation <= a.reputation down FROM clubs.club a, clubs.club b WHERE a.id = $1 AND b.id = $2`, [mine, q.host.id])).rows[0];
  assert.deepEqual(facts, { control: 'ai', down: true });
  const path = `/v1/clubs/${mine}/players/${q.player.id}`, body = { requestId: q.requestId }, stranger = await x.login('outra');
  assert.equal((await x.call('POST', `${path}/decline-loan`, { token: stranger, body })).status, 403);
  assert.deepEqual((await x.call('POST', `${path}/decline-loan`, { token, body })).body, { requestId: q.requestId, replayed: false });
  assert.deepEqual((await x.call('POST', `${path}/decline-loan`, { token, body })).body, { requestId: q.requestId, replayed: true });
  await assert.rejects(decline(db, me, mine, q.player.id, { requestId: '999999' }), code('loan_not_found'));
  assert.deepEqual((await page())['requests'], []);
  await assert.rejects(db.query('UPDATE transfers.loan_request SET declined_on = NULL WHERE id = $1', [q.requestId]), /only be declined, once/);

  let day = '2027-01-14', r = undefined as typeof q;
  for (const next of ['2027-01-21', '2027-01-28', '2027-02-04', '2027-02-11']) { if (r) break; await runTo(db, u, day = next); [r] = (await page())['requests']; }
  assert.ok(r && r.player.id !== q.player.id, 'quem foi negado não é pedido de novo logo em seguida');
  const done = await x.call('POST', `/v1/clubs/${mine}/players/${r.player.id}/loan`, { token, body: { contractId: r.contractId, hostClubId: r.host.id, subsidyCents: r.subsidyCents } });
  assert.deepEqual([done.status, done.body['role'], done.body['hostClubId']], [200, 'starter', r.host.id], JSON.stringify(done.body));
  const after = await page();
  assert.deepEqual([after['requests'], after['loans'].map((l: { player: { id: string } }) => l.player.id)], [[], [r.player.id]]);
  await runTo(db, u, '2027-04-01');
  // Cada empréstimo vira uma notícia, com quem recebe na frente; o pedido e o recusado não aparecem para ninguém.
  const news = (await db.query(`SELECT n.loan_id, n.club_id host, n.other_club_id owner, n.world_day::text d FROM press.news n WHERE code = 'loan' ORDER BY loan_id`)).rows;
  assert.deepEqual(news, (await db.query('SELECT id loan_id, host_club_id host, owner_club_id owner, agreed_on::text d FROM transfers.loan ORDER BY id')).rows);
  assert.ok(news.some((n: { owner: string; d: string }) => n.owner === mine && n.d === day));
  // Quem empresta não pode aparecer como quem recebe.
  await assert.rejects(db.query(`INSERT INTO press.news (universe_id, world_day, code, importance, category, club_id, other_club_id, player_id, loan_id, params)
    SELECT universe_id, world_day, code, importance, category, other_club_id, club_id, player_id, loan_id, params FROM press.news WHERE code = 'loan' LIMIT 1`), /does not match its source/);
  const { rows } = await db.query<{ n: number; open: number }>(`SELECT count(*)::int n, max(k)::int open FROM (SELECT (SELECT count(*) FROM transfers.loan_request b WHERE b.owner_club_id = a.owner_club_id AND a.asked_on BETWEEN b.asked_on AND b.valid_until) k FROM transfers.loan_request a) z`);
  t.diagnostic(`${rows[0]!.n} pedidos até abril`);
  assert.ok(rows[0]!.open <= LENDING.asks);
  assert.deepEqual((await checkIntegrity(db)).filter((c) => c.problems.length), []);
});

test('a pessoa pega emprestado: só o que sobra num clube que não é menor, até dois, com a conta que viu, e ele volta', async (t) => {
  fakeEngine(t);
  const x = await start(t), { db } = x, { universeId: u } = await foundUniverse(db, { ...CONFIG, clubsPerDivision: 6 }, 8);
  // O menor clube do país: todos os outros podem emprestar a ele.
  const mine = (await db.query<{ id: string }>('SELECT id FROM clubs.club WHERE universe_id = $1 ORDER BY reputation, id LIMIT 1', [u])).rows[0]!.id, token = await x.login('dono'), me = (await x.call('GET', '/v1/me', { token })).body['id'] as string;
  assert.equal((await x.call('POST', `/v1/clubs/${mine}/claim`, { token })).status, 200);
  const page = async () => (await x.call('GET', `/v1/clubs/${mine}/loan-market`, { token })).body, first = await page();
  t.diagnostic(`${first['athletes'].length} oferecidos`);
  assert.ok(first['blocked'] === null && first['athletes'].length >= 2);
  for (const a of first['athletes']) assert.ok(a.player.age >= LOAN.youngest && a.role === 'starter' && a.owner.id !== mine && a.level.low < a.level.high && a.year.matches >= 0);
  const sums = first['athletes'].map((y: { level: { low: number; high: number } }) => y.level.low + y.level.high);
  assert.deepEqual(sums, [...sums].sort((m, n) => n - m));
  const [a] = first['athletes'], path = `/v1/clubs/${mine}/players/${a.player.id}/borrow`, body = { ownerClubId: a.owner.id, theyPayCents: a.theyPayCents }, stranger = await x.login('outra');
  assert.equal((await x.call('POST', path, { token: stranger, body })).status, 403);
  assert.equal((await x.call('GET', `/v1/clubs/${mine}/loan-market`, { token: stranger })).status, 403);
  await assert.rejects(borrow(db, me, mine, a.player.id, { ...body, theyPayCents: String(BigInt(a.theyPayCents) + 1n) }), code('version_conflict', `subsidy:${a.theyPayCents}`));
  const keeper = (await db.query<{ p: string }>(`SELECT s.player_id p FROM academy.squad_member s JOIN clubs.team c ON c.id = s.team_id WHERE c.club_id = $1 AND c.category = 'men_first' ORDER BY 1 LIMIT 1`, [mine])).rows[0]!.p;
  await assert.rejects(borrow(db, me, mine, keeper, body), code('loan_refused', 'not_offered'));
  const cash = async () => (await db.query(`SELECT club_id c, balance_cents::text v FROM finance.account WHERE code = 'cash' AND club_id = ANY($1) ORDER BY 1`, [[mine, a.owner.id]])).rows as { c: string; v: string }[], before = await cash();
  const r = await x.call('POST', path, { token, body });
  assert.deepEqual([r.status, r.body['hostClubId'], r.body['subsidyCents'], r.body['replayed']], [200, mine, a.theyPayCents, false], JSON.stringify(r.body));
  assert.equal((await x.call('POST', path, { token, body })).body['replayed'], true);
  const moved = (await cash()).map((c, i) => [c.c, BigInt(c.v) - BigInt(before[i]!.v)] as const);
  for (const [c, v] of moved) assert.equal(v, c === mine ? BigInt(a.theyPayCents) : -BigInt(a.theyPayCents));
  assert.ok(!(await page())['athletes'].some((y: { player: { id: string } }) => y.player.id === a.player.id));

  // Quem o recebeu o vê como emprestado, e com dois ninguém mais é oferecido.
  const guest = (await clubContracts(db, me, mine)).contracts.find((c) => c.player.id === a.player.id)!;
  assert.deepEqual([guest.loanedFrom!.id, guest.startsOn], [a.owner.id, '2027-01-11']);
  const [b] = (await page())['athletes'];
  await borrow(db, me, mine, b.player.id, { ownerClubId: b.owner.id, theyPayCents: b.theyPayCents });
  const full = await loanMarket(db, me, mine);
  assert.deepEqual([full.athletes, full.blocked], [[], { code: 'loan_refused', fields: ['guests_limit', `maximum:${LENDING.into}`] }]);
  await runTo(db, u, '2027-06-20');
  assert.ok((await db.query('SELECT sum(minutes)::int n FROM academy.match_minutes WHERE player_id = $1', [a.player.id])).rows[0].n > 0, 'jogou pelo clube da pessoa');
  await runTo(db, u, '2028-01-03');
  assert.equal((await db.query(`SELECT 1 FROM academy.squad_member m JOIN clubs.team c ON c.id = m.team_id WHERE m.player_id = ANY($1) AND c.club_id = $2 AND m.period @> DATE '2028-01-02'`, [[a.player.id, b.player.id], mine])).rowCount, 0, 'voltaram');
  assert.deepEqual(await balanceDrift(db), []);
  assert.deepEqual((await checkIntegrity(db, 0)).flatMap((c) => c.problems), []);
});

test('emprestado de rodízio parado: entra de titular na posição dele e o titular vai para o banco', () => {
  const skills = (v: number) => ({ pace: v, acceleration: v, stamina: v, strength: v, passing: v, dribbling: v, finishing: v, tackling: v, positioning: v, composure: v, goalkeeping: v });
  const man = (playerId: string, position: string, v: number): Candidate => ({ playerId, position, secondary: [], heightCm: 180, foreign: false, condition: 1, skills: skills(v) });
  const xi = [...SLOTS.map((p, i) => man(String(i + 1), p, p === 'CB' && i === 3 ? 60 : 70)), man('12', 'GK', 50), man('13', 'ST', 55)], loanee = man('99', 'CB', 40);
  const out = giveTurn(xi, [...xi, loanee], new Set(['99']));
  assert.equal(out[3]!.playerId, '99', 'no lugar do zagueiro mais fraco');
  assert.deepEqual([out.length, out.at(-1)!.playerId], [xi.length, '4']);
  // Já no banco, só troca de lugar; goleiro e quem não tem posição parecida ficam como estavam.
  assert.equal(giveTurn([...xi.slice(0, 12), loanee], [...xi, loanee], new Set(['99']))[12]!.playerId, '4');
  assert.deepEqual(giveTurn(xi, [...xi, man('98', 'GK', 40)], new Set(['98'])), xi);
});
