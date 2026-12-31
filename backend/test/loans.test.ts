import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { smallUniverse, type UniverseConfig } from '../src/app/universe/generate.ts';
import { foundUniverse } from '../src/app/world/found.ts';
import { clubContracts, dismissPlayer, reassignPlayer, renewContract } from '../src/app/contracts.ts';
import { ask, borrow, clubLoans, decline, lend, loanMarket, loanOptions, recall } from '../src/app/loans.ts';
import { giveTurn, judge, LENDING, LOAN } from '../src/app/world/lending.ts';
import { putAthleteTraining, putCaptain, putRole, squadLife, talkTo } from '../src/app/squad-life.ts';
import { settlingOn } from '../src/app/world/settling.ts';
import { athletePlansOn } from '../src/modules/academy/contract.ts';
import { checkIntegrity } from '../src/app/integrity.ts';
import { balanceDrift, postTransaction } from '../src/modules/finance/contract.ts';
import { inTx } from '../src/platform/db.ts';
import { AppError } from '../src/platform/errors.ts';
import { SLOTS, type Candidate } from '../src/app/world/lineup.ts';
import type { MarketClub, MarketPlayer } from '../src/app/world/market-rules.ts';
import { start } from './api-support.ts';
import { freshDb } from './support.ts';
import { fakeEngine, runTo } from './world-support.ts';

const CONFIG: UniverseConfig = { ...smallUniverse, countries: 1, confederations: 1, clubsPerDivision: 4, squads: { men_first: 24, men_u20: 20, men_u17: 20 } };
const code = (c: string, ...fields: string[]) => (e: unknown) => { assert.ok(e instanceof AppError, String(e)); assert.deepEqual([e.code, e.fields], [c, fields]); return true; };

async function setup(t: TestContext, config = CONFIG, seed = 7) {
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
const spells = async (db: Awaited<ReturnType<typeof setup>>['db'], player: string) => [
  (await db.query(`SELECT club_id c, lower(period)::text a, upper(period)::text b FROM contracts.contract WHERE player_id = $1 ORDER BY period`, [player])).rows,
  (await db.query(`SELECT t.club_id c, t.category k, lower(s.period)::text a, upper(s.period)::text b FROM academy.squad_member s JOIN clubs.team t ON t.id = s.team_id WHERE player_id = $1 ORDER BY s.period`, [player])).rows,
] as const;

test('quem recebe: papel pelo elenco, salário pelo que costuma pagar', () => {
  const club = (id: string, over: Partial<MarketClub> = {}): MarketClub => ({ id, name: id, control: 'ai', reputation: 50, profile: 'balanced', country: '1', confederation: '1', teams: new Map([['men_first', id]]), recovering: false, ...over } as MarketClub);
  const man = (n: number, level: number): MarketPlayer => ({ id: String(n), key: `a${n}|2000-01-01`, name: `a${n}`, age: 25, seasonAge: 25, position: 'CB', country: '1', confederation: '1', level, potential: null, clubId: 'h', category: 'men_first', wage: 100_000, until: '2029-01-01', moved: false });
  const fit = (n: number, level: number, position: string): Candidate => ({ playerId: String(n), position, secondary: [], heightCm: 180, foreign: false, condition: 1, skills: { pace: level, acceleration: level, stamina: level, strength: level, passing: level, dribbling: level, finishing: level, tackling: level, positioning: level, goalkeeping: position === 'GK' ? level : 5, composure: level } });
  // Dois times inteiros, o primeiro no nível 60 e o segundo no 50.
  const eleven = [...SLOTS, ...SLOTS].map((s, i) => fit(i, i < 11 ? 60 : 50, s)), squad = eleven.map((c, i) => man(i, c.skills.pace)), owner = club('o'), p = { ...man(99, 70), age: 19, seasonAge: 19, clubId: 'o', wage: 9_000_000 };
  const ask = (level: number, host = club('h'), position = 'CB') => judge(365, owner, { ...p, level, position: position as MarketPlayer['position'] }, fit(99, level, position), host, squad, eleven);
  const star = ask(70), spare = ask(55);
  assert.ok(typeof star !== 'string' && star.role === 'starter' && star.subsidyCents === (9_000_000n - star.hostPaysCentsMonth) * 12n && star.subsidyCents > 0n);
  assert.ok(typeof spare !== 'string' && spare.role === 'rotation');
  assert.equal(ask(40), 'host_no_place');
  assert.equal(ask(55, club('h'), 'GK'), 'host_no_place', 'goleiro só vai para ser titular');
  assert.equal(ask(70, club('h', { control: 'human' })), 'host_not_available');
  assert.equal(ask(70, club('h', { country: '2' })), 'host_abroad');
  assert.equal(ask(70, club('h', { recovering: true })), 'host_debt');
  assert.equal(ask(70, owner), 'host_not_available');
});

test('empréstimo: sai amanhã, joga lá, ninguém o negocia, e volta antes da virada', async (t) => {
  fakeEngine(t);
  const x = await setup(t), { db, u, me, mine, token } = x, { deal, o } = x.offers[0]!, id = deal.player.id, host = o.clubs[0]!;
  const body = { contractId: deal.contractId, hostClubId: host.club.id, subsidyCents: host.subsidyCents }, path = `/v1/clubs/${mine}/players/${id}`;
  await assert.rejects(lend(db, me, mine, id, { ...body, subsidyCents: String(BigInt(host.subsidyCents) + 1n) }), code('version_conflict', `subsidy:${host.subsidyCents}`));
  await assert.rejects(lend(db, me, mine, id, { ...body, hostClubId: mine }), code('loan_refused', 'host_not_available'));
  const stranger = await x.login('outra');
  assert.equal((await x.call('POST', `${path}/loan`, { token: stranger, body })).status, 403);
  const r = await x.call('POST', `${path}/loan`, { token, body });
  assert.deepEqual([r.status, r.body['startsOn'], r.body['endsOn'], r.body['role'], r.body['replayed']], [200, '2027-01-11', '2027-12-30', host.role, false], JSON.stringify(r.body));
  assert.equal((await x.call('POST', `${path}/loan`, { token, body })).body['replayed'], true);
  const [contracts, squads] = await spells(db, id);
  assert.deepEqual(contracts.map((c) => [c.c, c.a, c.b]).slice(-3).map((c) => c.slice(0, 2)), [[mine, contracts.at(-3)!.a], [host.club.id, '2027-01-11'], [mine, '2027-12-31']]);
  assert.deepEqual(squads.slice(-2), [{ c: host.club.id, k: 'men_first', a: '2027-01-11', b: '2027-12-31' }, { c: mine, k: 'men_u20', a: '2027-12-31', b: null }]);
  await assert.rejects(recall(db, me, mine, id, { loanId: r.body['loanId'] }), code('loan_refused', 'too_soon', 'retry_on:2027-02-09'));
  await assert.rejects(renewContract(db, me, mine, id, { contractId: deal.contractId, seasons: 4, wageCentsMonth: '10000000' }), (e: unknown) => e instanceof AppError);

  await runTo(db, u, '2027-06-20');
  await assert.rejects(dismissPlayer(db, me, mine, id, { contractId: deal.contractId, severanceCents: '99999999999' }), (e: unknown) => e instanceof AppError);
  const l = (await x.call('GET', `/v1/clubs/${mine}/loans`, { token })).body['loans'][0];
  assert.deepEqual([l.state, l.player.id, l.host.id], ['running', id, host.club.id]);
  assert.ok(l.minutes > 0, 'jogou pelo clube que o recebeu');
  // O dono segue vendo o atleta por dentro; quem não é de nenhum dos dois, não.
  const page = (await x.call('GET', `/v1/players/${id}`, { token })).body, outside = (await x.call('GET', `/v1/players/${id}`, { token: stranger })).body;
  // Quem já está perto do próprio teto pode não ter mudado: a página mostra o que está gravado, sem esconder nada do dono.
  const { n } = (await db.query(`SELECT count(*)::int n FROM players.attribute_history WHERE player_id = $1`, [id])).rows[0];
  t.diagnostic(`${n} registros de atributos`);
  assert.deepEqual([page['club'].id, page['attributeHistory'].length, outside['attributeHistory']], [host.club.id, n, null]);
  assert.deepEqual(l.host, page['club']);
  await runTo(db, u, '2028-01-03');
  const after = await spells(db, id), now = after[1].at(-1)!;
  assert.ok(after[0].some((c) => c.c === mine && c.a === '2027-12-31'), 'o contrato com o dono recomeçou');
  assert.ok(after[1].some((s) => s.c === mine && s.a === '2027-12-31') || now.c === mine, 'e o elenco também');
  assert.equal((await db.query(`SELECT 1 FROM transfers.negotiation WHERE player_id = $1 AND opened_on BETWEEN '2027-01-11' AND '2027-12-30' AND state = 'completed'`, [id])).rowCount, 0);
  assert.deepEqual(await balanceDrift(db), []);
  assert.deepEqual((await checkIntegrity(db, 0)).flatMap((c) => c.problems), []);
});

test('volta antecipada: só depois de um mês e com a janela aberta', async (t) => {
  fakeEngine(t);
  const x = await setup(t), { db, u, me, mine } = x, { deal, o } = x.offers[1]!, id = deal.player.id, host = o.clubs[0]!;
  const { loanId } = await lend(db, me, mine, id, { contractId: deal.contractId, hostClubId: host.club.id, subsidyCents: host.subsidyCents });
  await runTo(db, u, '2027-01-12');
  await assert.rejects(lend(db, me, mine, id, { contractId: deal.contractId, hostClubId: host.club.id, subsidyCents: host.subsidyCents }), code('loan_refused', 'on_loan'));
  // A primeira janela com o empréstimo já maduro.
  const { rows: [w] } = await db.query<{ opens: string }>(`SELECT min(opens) opens FROM (SELECT opens FROM transfers.country_window WHERE universe_id = $1 UNION ALL SELECT opens FROM transfers.season_window WHERE universe_id = $1) w WHERE opens > '02-15'`, [u]);
  const [m, day] = w!.opens.split('-');
  await runTo(db, u, '2027-05-02');
  await assert.rejects(recall(db, me, mine, id, { loanId }), code('window_closed'));
  await runTo(db, u, `2027-${m}-${day}`);
  await runTo(db, u, (await clubLoans(db, me, mine)).window!.opensOn);
  const tomorrow = new Date(Date.parse((await clubLoans(db, me, mine)).currentDay) + 86_400_000).toISOString().slice(0, 10), back = await recall(db, me, mine, id, { loanId });
  assert.deepEqual([back.recalled, back.replayed], [true, false]);
  assert.equal((await recall(db, me, mine, id, { loanId })).replayed, true);
  const [contracts, squads] = await spells(db, id);
  assert.deepEqual([contracts.at(-2)!.b, contracts.at(-1)!.a, contracts.at(-1)!.c], [tomorrow, tomorrow, mine]);
  assert.deepEqual([squads.at(-1)!.c, squads.at(-1)!.a, squads.at(-1)!.b], [mine, tomorrow, null]);
  await assert.rejects(db.query('UPDATE transfers.loan SET recalled_on = NULL WHERE id = $1', [loanId]), /only be recalled, once/);
  assert.equal(LOAN.stay, 30);
});

test('dia a dia do elenco: emprestado some da equipe do dono, sem deixar plano, papel ou braçadeira valendo, e volta sem adaptação', async (t) => {
  fakeEngine(t);
  const { db, u, me, mine, offers } = await setup(t), { deal, o } = offers[0]!, id = deal.player.id, host = o.clubs[0]!;
  const home = (await db.query<{ id: string }>(`SELECT id FROM clubs.team WHERE club_id = $1 AND category = 'men_u20'`, [mine])).rows[0]!.id;
  await putAthleteTraining(db, me, home, id, { load: 'extra', focus: 'physical' });
  await putRole(db, me, home, id, 'key');
  await putCaptain(db, me, home, id);
  await lend(db, me, mine, id, { contractId: deal.contractId, hostClubId: host.club.id, subsidyCents: host.subsidyCents });
  await runTo(db, u, '2027-01-20');
  const away = await squadLife(db, me, home);
  assert.ok(away.players.length > 0 && !away.players.some((p) => p.playerId === id));
  assert.ok(away.captain && !away.captain.chosen && away.captain.playerId !== id);
  await assert.rejects(putRole(db, me, home, id, 'regular'), code('player_not_found'));
  await assert.rejects(talkTo(db, me, home, id, 'praise'), code('player_not_found'));
  await assert.rejects(putAthleteTraining(db, me, home, id, { load: 'rest', focus: null }), code('player_not_found'));
  const there = (await db.query<{ id: string }>(`SELECT id FROM clubs.team WHERE club_id = $1 AND category = 'men_first'`, [host.club.id])).rows[0]!.id;
  assert.ok(!(await athletePlansOn(db, there, '2027-01-20')).has(id), 'o plano do dono não vale no outro clube');
  // Outros emprestados podem ter chegado no mesmo clube.
  const fresh = (await settlingOn(db, [there], '2027-01-20')).get(`${there}:${id}`);
  assert.equal(fresh?.kind, 'signing', 'quem chega de outro clube se entrosa, não sobe da base');
  assert.ok(fresh.ready >= .5 && fresh.ready < .8 && fresh.progress < .6, JSON.stringify(fresh));
});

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

test('contrato que acaba no ano: renova antes de emprestar; e quem recebe vê de quem ele é, sem poder mexer no contrato', async (t) => {
  fakeEngine(t);
  const x = await setup(t), { db, u, me, mine, token } = x;
  const all = (await clubContracts(db, me, mine)).contracts.filter((c) => c.category === 'men_u20' && c.player.age >= 18 && !c.injured), ending = all.find((c) => c.endsThisSeason);
  assert.ok(ending, 'há contrato acabando');
  const no = await loanOptions(db, me, mine, ending.player.id);
  assert.deepEqual([no.blocked, no.clubs], [{ code: 'loan_refused', fields: ['contract_ending'] }, []]);
  await assert.rejects(lend(db, me, mine, ending.player.id, { contractId: ending.contractId, hostClubId: x.offers[0]!.o.clubs[0]!.club.id, subsidyCents: '0' }), code('loan_refused', 'contract_ending'));

  // Empresta outro e olha do lado de quem recebe, depois que uma pessoa assume aquele clube.
  const { deal, o } = x.offers[0]!, to = o.clubs[0]!;
  assert.equal((await x.call('POST', `/v1/clubs/${mine}/players/${deal.player.id}/loan`, { token, body: { contractId: deal.contractId, hostClubId: to.club.id, subsidyCents: to.subsidyCents } })).status, 200);
  await runTo(db, u, '2027-01-14');
  const other = await x.login('outra'), them = (await x.call('GET', '/v1/me', { token: other })).body['id'] as string;
  assert.equal((await x.call('POST', `/v1/clubs/${to.club.id}/claim`, { token: other })).status, 200);
  const page = await x.call('GET', `/v1/clubs/${to.club.id}/contracts`, { token: other }), guests = page.body['contracts'].filter((c: { loanedFrom: unknown }) => c.loanedFrom), g = guests.find((c: { player: { id: string } }) => c.player.id === deal.player.id);
  assert.deepEqual([page.status, g.loanedFrom.id, g.category, g.severanceCents, g.offersLeft], [200, mine, 'men_first', null, 0]);
  assert.ok(guests.length < page.body['contracts'].length);
  await assert.rejects(renewContract(db, them, to.club.id, g.player.id, { contractId: g.contractId, wageCentsMonth: '900000000', seasons: 3 }), code('player_not_transferable', 'no_contract'));
  const teams = (await db.query<{ id: string; category: string }>('SELECT id, category FROM clubs.team WHERE club_id = $1', [to.club.id])).rows, team = (k: string) => teams.find((x) => x.category === k)!.id;
  await assert.rejects(reassignPlayer(db, them, to.club.id, g.player.id, { fromTeamId: team('men_first'), toTeamId: team('men_u20') }), code('player_not_found'));
  await assert.rejects(dismissPlayer(db, them, to.club.id, g.player.id, { contractId: g.contractId, severanceCents: '900000000' }), code('player_not_transferable', 'no_contract'));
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

test('entre pessoas: um pede, só o dono decide, e sem o pedido ninguém empurra atleta para o outro', async (t) => {
  fakeEngine(t);
  const x = await setup(t, { ...CONFIG, clubsPerDivision: 6 }, 8), { db, u, me, mine, token } = x;
  const theirs = (await db.query<{ id: string }>('SELECT b.id FROM clubs.club a JOIN clubs.club b ON b.universe_id = a.universe_id AND b.country_id = a.country_id AND b.id <> a.id WHERE a.id = $1 ORDER BY b.reputation DESC, b.id LIMIT 1', [mine])).rows[0]!.id;
  const friend = await x.login('amigo'), them = (await x.call('GET', '/v1/me', { token: friend })).body['id'] as string;
  // Antes de o amigo assumir, o clube é da IA; depois, só com pedido dele.
  assert.equal((await x.call('POST', `/v1/clubs/${theirs}/claim`, { token: friend })).status, 200);
  const market = async () => (await x.call('GET', `/v1/clubs/${theirs}/loan-market`, { token: friend })).body, page = async () => (await x.call('GET', `/v1/clubs/${mine}/loans`, { token })).body;
  const first = await market();
  t.diagnostic(`${first['askable'].length} que dá para pedir`);
  assert.ok(first['askable'].length >= 2 && first['askable'].every((a: { owner: { id: string } }) => a.owner.id === mine) && first['asked'].length === 0);
  const [a, b] = first['askable'], deal = (await clubContracts(db, me, mine)).contracts.find((c) => c.player.id === a.player.id)!;
  const lending = { contractId: deal.contractId, hostClubId: theirs, subsidyCents: a.theyPayCents };
  await assert.rejects(lend(db, me, mine, a.player.id, lending), code('loan_refused', 'host_not_available'));

  const path = `/v1/clubs/${theirs}/players/${a.player.id}/ask-loan`, body = { ownerClubId: mine };
  assert.equal((await x.call('POST', path, { token, body })).status, 403);
  const asked = await x.call('POST', path, { token: friend, body });
  assert.deepEqual([asked.status, asked.body['replayed'], asked.body['answerUntil']], [200, false, '2027-01-16'], JSON.stringify(asked.body));
  assert.equal((await x.call('POST', path, { token: friend, body })).body['replayed'], true);
  const waiting = await market();
  assert.deepEqual(waiting['asked'].map((r: { player: { id: string }; declined: boolean }) => [r.player.id, r.declined]), [[a.player.id, false]]);
  assert.ok(!waiting['askable'].some((y: { player: { id: string } }) => y.player.id === a.player.id));
  // Recusar: some da fila do dono, quem pediu vê a recusa e não pede de novo tão cedo.
  await ask(db, them, theirs, b.player.id, body);
  const q = (await page())['requests'];
  assert.deepEqual(q.map((r: { player: { id: string }; host: { id: string } }) => [r.player.id, r.host.id]).sort(), [[a.player.id, theirs], [b.player.id, theirs]].sort());
  await decline(db, me, mine, b.player.id, { requestId: q.find((r: { player: { id: string } }) => r.player.id === b.player.id).requestId });
  await assert.rejects(ask(db, them, theirs, b.player.id, body), code('loan_refused', 'declined'));
  assert.equal((await market())['asked'].find((r: { player: { id: string } }) => r.player.id === b.player.id).declined, true);

  const r = q.find((y: { player: { id: string } }) => y.player.id === a.player.id);
  const done = await x.call('POST', `/v1/clubs/${mine}/players/${a.player.id}/loan`, { token, body: { contractId: r.contractId, hostClubId: theirs, subsidyCents: r.subsidyCents } });
  assert.deepEqual([done.status, done.body['hostClubId']], [200, theirs], JSON.stringify(done.body));
  assert.deepEqual([(await page())['requests'], (await market())['asked'].map((y: { player: { id: string } }) => y.player.id)], [[], [b.player.id]]);
  // Sem resposta no prazo: o pedido não some, fica vencido para quem pediu.
  const c = (await market())['askable'][0];
  const sentC = await ask(db, them, theirs, c.player.id, body);
  await runTo(db, u, '2027-01-20');
  const late = await market(), gone = late['asked'].find((r: { player: { id: string } }) => r.player.id === c.player.id);
  assert.deepEqual([gone.requestId, gone.declined, gone.answerUntil < late['currentDay']], [sentC.requestId, false, true]);
  await runTo(db, u, '2027-03-01');
  assert.ok((await db.query('SELECT sum(minutes)::int n FROM academy.match_minutes WHERE player_id = $1', [a.player.id])).rows[0].n > 0, 'jogou no clube do amigo');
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
