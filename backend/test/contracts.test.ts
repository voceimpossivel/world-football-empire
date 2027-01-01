import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { smallUniverse, type UniverseConfig } from '../src/app/universe/generate.ts';
import { foundUniverse } from '../src/app/world/found.ts';
import { chosenLineups } from '../src/app/management.ts';
import { candidates, pickLineup } from '../src/app/world/lineup.ts';
import { HUMAN_ROOM, SQUAD, squadMax } from '../src/app/world/season-plan.ts';
import { answerDeal, severance, type MarketClub, type MarketPlayer } from '../src/app/world/market-rules.ts';
import { clubContracts, freeAgents, reassignPlayer, dismissPlayer, renewContract, seasonPreview, signFreeAgent, promiseReinforcement } from '../src/app/contracts.ts';
import { promiseSigning, reinforcementsOf } from '../src/app/world/reinforcement.ts';
import { replaceContract } from '../src/modules/contracts/contract.ts';
import { turnReputation } from '../src/app/world/health.ts';
import { closeEdition, recordResult } from '../src/modules/competitions/contract.ts';
import { savePreferred } from '../src/modules/matches/contract.ts';
import { balance, balanceDrift, postTransaction, startRecovery } from '../src/modules/finance/contract.ts';
import { inTx, type Db, type Tx } from '../src/platform/db.ts';
import { AppError } from '../src/platform/errors.ts';
import { start } from './api-support.ts';
import { turn } from './season-support.ts';
import { walkTo } from './support.ts';
import { pressDay } from '../src/app/world/press.ts';
import { lockUniverse } from '../src/modules/world/contract.ts';

const CONFIG: UniverseConfig = { ...smallUniverse, countries: 1, confederations: 1, clubsPerDivision: 4, squads: { men_first: 24, men_u20: 20, men_u17: 20 } };
const code = (c: string, ...fields: string[]) => (e: unknown) => { assert.ok(e instanceof AppError, String(e)); assert.deepEqual([e.code, e.fields], [c, fields]); return true; };
const one = async <T = string>(db: Db | Tx, sql: string, args: unknown[] = []): Promise<T> => Object.values((await db.query(sql, args)).rows[0]!)[0] as T;
const give = (db: Db, club: string, cents: bigint) => inTx(db, (tx) => postTransaction(tx, { clubId: club, worldDay: '2027-01-10', description: 'aporte', idempotencyKey: `aporte:${club}`, entries: [{ account: 'cash', cents }, { account: 'equity', cents: -cents }] }));
const JAN = '2027-01-10', NEXT = '2027-01-11';

async function setup(t: TestContext, config = CONFIG) {
  const x = await start(t), { db } = x, { universeId: u } = await foundUniverse(db, config, 7);
  const clubs = (await db.query<{ id: string }>('SELECT id FROM clubs.club WHERE universe_id = $1 ORDER BY reputation DESC, id', [u])).rows.map((r) => r.id), [mine, theirs] = [clubs[0]!, clubs[1]!];
  const who = async (name: string) => { const token = await x.login(name); return { token, id: (await x.call('GET', '/v1/me', { token })).body['id'] as string }; };
  const [owner, rival] = [await who('dono'), await who('rival')];
  for (const [p, c] of [[owner, mine], [rival, theirs]] as const) assert.equal((await x.call('POST', `/v1/clubs/${c}/claim`, { token: p.token })).status, 200);
  for (const c of [mine, theirs]) await give(db, c, 50_000_000_000n);
  const teams = Object.fromEntries((await db.query<{ id: string; category: string }>('SELECT id, category FROM clubs.team WHERE club_id = $1', [mine])).rows.map((r) => [r.category, r.id]));
  const role = async (name: string, r: string) => { const p = await who(name); await db.query('INSERT INTO permissions.club_role (user_id, club_id, role) VALUES ($1,$2,$3)', [p.id, mine, r]); return p; };
  return { ...x, u, mine, theirs, owner, rival, teams, role, me: owner.id, deals: async (club = mine, user = owner.id) => (await clubContracts(db, user, club)).contracts };
}

test('resposta do atleta: o que ele pede ele aceita, e contrato curto custa mais', () => {
  const club = { id: '1', name: 'A', control: 'human', reputation: 60, profile: 'buyer', country: '1', confederation: '1', teams: new Map() } as MarketClub;
  const base: MarketPlayer = { id: '1', key: 'x|2000-01-01', name: 'x', age: 25, seasonAge: 25, position: 'CM', country: '1', confederation: '1', level: 60, potential: null, clubId: '1', category: 'men_first', wage: 0, until: '', moved: false };
  let refused = 0;
  for (let i = 0; i < 40; i++) for (const seasonAge of [17, 21, 27, 30, 33, 36]) for (const years of [1, 2, 3, 4, 5]) {
    const p = { ...base, key: `${i}`, seasonAge }, ask = (wage: number, n: number, to = club) => answerDeal('s', 2027, p, club, [], to, 5_000_000, wage, n), a = ask(100_000, years);
    if (a.ok) continue;
    refused++;
    assert.deepEqual(ask(a.asks!.wage, a.asks!.years), { ok: true }, `${seasonAge} ${years}`);
    assert.equal(ask(a.asks!.wage - 1000, a.asks!.years).ok, false, 'pede o mínimo, sem folga');
    const small = { ...club, reputation: 20, name: 'B' }, b = ask(100_000, years, small);
    // No auge e bom demais para o clube pequeno, salário nenhum o convence até 26 anos. De 27 em diante, salário bem acima pode abrir (ver market-rules.ts).
    if (!b.ok && b.reason === 'ambition') { assert.equal(b.asks, null); if (seasonAge <= 26) assert.equal(ask(9e12, years, small).ok, false); }
    else if (!b.ok) assert.deepEqual(ask(b.asks!.wage, b.asks!.years, small), { ok: true });
  }
  assert.equal(refused, 1200);
  const wants = (years: number) => { const a = answerDeal('s', 2027, base, club, [], club, 5_000_000, 1, years); return a.ok ? 0 : a.asks!.wage; };
  assert.ok(wants(1) > 1.05 * wants(2));
  assert.deepEqual(answerDeal('s', 2027, base, club, [], club, 1, 9e9, 4, 4), { ok: false, reason: 'long_contract', asks: null });
  // Metade do que falta, tudo para lesionado, nunca menos de um mês.
  assert.deepEqual([severance(3650n, 365, false), severance(3650n, 365, true), severance(3650n, 10, false), severance(0n, 10, false)], [21900n, 43800n, 3650n, 1n]);
});

test('renovar: recusa com o que ele aceitaria, aceite, repetição, limites e papéis', async (t) => {
  const x = await setup(t), { db, mine, me } = x, list = await x.deals();
  const [a, b, c] = list.filter((d) => d.category === 'men_first' && d.endsOn < '2029' && d.player.age >= 20 && d.player.age <= 28);
  assert.ok(a && b && c);
  const post = (d: typeof a, body: object, token = x.owner.token) => x.call('POST', `/v1/clubs/${mine}/players/${d!.player.id}/renewal`, { token, body: { contractId: d!.contractId, ...body } });

  const low = await post(a, { wageCentsMonth: '100000', seasons: 4 });
  assert.deepEqual([low.status, low.body['outcome'], low.body['reason'], low.body['offersLeft'], low.body['replayed'], low.body['contractId']], [200, 'refused', 'wage', 2, false, null]);
  assert.deepEqual(Object.keys(low.body['asks']).sort(), ['contractEndsOn', 'seasons', 'wageCentsMonth'], 'nada além do que ele pede');
  assert.deepEqual([(await post(a, { wageCentsMonth: '100000', seasons: 4 })).body['replayed'], await one(db, 'SELECT count(*)::int FROM contracts.offer')], [true, 1], 'repetir não gasta tentativa');
  const asks = low.body['asks'], fair = { wageCentsMonth: asks.wageCentsMonth, seasons: 4 };
  const tries = await Promise.all(Array.from({ length: 4 }, () => post(a, fair)));
  assert.deepEqual(tries.map((r) => [r.status, r.body['outcome']]), Array(4).fill([200, 'accepted']));
  assert.equal(tries.filter((r) => !r.body['replayed']).length, 1);
  assert.equal(new Set(tries.map((r) => r.body['contractId'])).size, 1);
  const rows = (await db.query(`SELECT lower(period)::text s, upper(period)::text e, wage_cents_month::text w FROM contracts.contract WHERE player_id = $1 ORDER BY period`, [a!.player.id])).rows;
  assert.deepEqual([rows.length, rows[0].e, rows[1]], [2, NEXT, { s: NEXT, e: '2031-01-01', w: asks.wageCentsMonth }]);
  assert.equal((await post(a, { ...fair, seasons: 5 })).body['code'], 'version_conflict');
  assert.deepEqual((await post({ ...a!, contractId: tries[0]!.body['contractId'] }, { ...fair, seasons: 5 })).body['fields'], ['not_started']);
  assert.equal(await one(db, `SELECT count(*)::int FROM platform.event WHERE type = 'contracts.contract_renewed'`), 1);
  assert.equal(await one(db, `SELECT count(*)::int FROM platform.audit WHERE action = 'contracts.renew'`), 2);

  // Prazo que não acrescenta nada, prazo longo demais e o limite do mês.
  assert.deepEqual((await post(b, { ...fair, seasons: 1 })).body['fields'], ['seasons']);
  for (const n of [1, 2, 3]) assert.equal((await post(b, { wageCentsMonth: String(100000 + n * 1000), seasons: 5 })).body['offersLeft'], 3 - n);
  const over = await post(b, { wageCentsMonth: '900000', seasons: 5 });
  assert.deepEqual([over.status, over.body['code'], over.body['fields']], [409, 'offer_limit', ['retry_on:2027-02-01']]);
  await assert.rejects(db.query(`INSERT INTO contracts.offer SELECT universe_id, club_id, player_id, kind, made_on, month, 4, contract_id, category, 1, 1, contract_until, outcome, reason, 1, asked_until FROM contracts.offer WHERE attempt = 3`), /attempts_per_month/);
  const old = list.find((d) => d.category === 'men_first' && d.endsOn < '2029' && d.player.age >= 32);
  if (old) assert.deepEqual((await post(old, { wageCentsMonth: old.wageCentsMonth, seasons: 5 })).body['reason'], 'length');

  const huge = await post(c, { wageCentsMonth: '900000000000000', seasons: 4 });
  assert.deepEqual([huge.body['code'], huge.body['fields']], ['payroll_limit', ['wageCentsMonth']]);
  // Quem pode o quê.
  const [boss, finance, base, coach] = [await x.role('esporte', 'sporting_director'), await x.role('contas', 'finance_director'), await x.role('base', 'youth_coordinator'), await x.role('tecnico', 'coach')];
  assert.equal((await post(c, { wageCentsMonth: '100000', seasons: 4 }, boss.token)).status, 200);
  for (const p of [finance, base, coach, x.rival]) assert.equal((await post(c, { wageCentsMonth: '100000', seasons: 4 }, p.token)).body['code'], 'forbidden');
  for (const path of ['contracts', 'season-preview']) for (const [p, status] of [[boss, 200], [finance, 200], [base, 403], [coach, 403], [x.rival, 403]] as const)
    assert.equal((await x.call('GET', `/v1/clubs/${mine}/${path}`, { token: p.token })).status, status);
  assert.equal((await clubContracts(db, finance.id, mine)).canManage, false);
  // A renovação vira notícia do clube quando o dia fecha, sem o salário.
  await inTx(db, async (tx) => pressDay(tx, await lockUniverse(tx, x.u)));
  assert.deepEqual((await db.query(`SELECT code, params FROM press.news WHERE club_id = $1 AND code = 'renewal' AND player_id = $2`, [mine, a!.player.id])).rows, [{ code: 'renewal', params: { player: a!.player.name, club: await one(db, 'SELECT name FROM clubs.club WHERE id = $1', [mine]) } }]);

  await t.test('em acordo de dívida, só cabe salário que as contas sustentam, e ninguém é contratado', async () => {
    await inTx(db, async (tx) => {
      const cash = await balance(tx, mine, 'cash');
      await postTransaction(tx, { clubId: mine, worldDay: '2026-05-31', description: 'd', idempotencyKey: 'd', entries: [{ account: 'payables', cents: -9_000_000_000n }, { account: 'cash', cents: -cash }, { account: 'operations', cents: 9_000_000_000n + cash }] });
      await startRecovery(tx, { universeId: x.u, clubId: mine, distressSince: '2026-05-31', on: JAN, loans: -(await balance(tx, mine, 'loans')), arrears: 9_000_000_000n, discount: 0n, total: 9_000_000_000n - (await balance(tx, mine, 'loans')), graceMonths: 1, months: 36, interestBp: 500n });
    });
    const [d] = (await x.deals()).filter((k) => k.contractId === c!.contractId), more = await clubContracts(db, me, mine);
    assert.equal(more.debtAgreement, true);
    assert.ok(BigInt(more.wagesLimitCentsMonth) < BigInt(more.wagesCentsMonth));
    await assert.rejects(renewContract(db, me, mine, d!.player.id, { contractId: d!.contractId, seasons: 4, wageCentsMonth: String(BigInt(d!.wageCentsMonth) + 1000n) }), code('payroll_limit', 'wageCentsMonth'));
    const same = await renewContract(db, me, mine, d!.player.id, { contractId: d!.contractId, seasons: 4, wageCentsMonth: String(BigInt(d!.wageCentsMonth) - 1000n) });
    assert.equal(same.replayed, false, 'sem aumentar a folha, a proposta chega ao atleta');
    assert.equal((await freeAgents(db, me, mine, { position: 'CM', limit: 5 })).canSign, false);
  });
});

test('mover entre equipes: idade, tamanho, papel, repetição e escalação salva', async (t) => {
  const x = await setup(t), { db, mine, teams } = x, base = await x.role('base', 'youth_coordinator'), list = await x.deals();
  const move = (id: string, from: string, to: string, token = x.owner.token) => x.call('POST', `/v1/clubs/${mine}/players/${id}/move`, { token, body: { fromTeamId: teams[from], toTeamId: teams[to] } });
  const of = (c: string, f: (d: (typeof list)[number]) => boolean = () => true) => list.filter((d) => d.category === c && d.player.position !== 'GK' && f(d));
  const eleven = pickLineup((await inTx(db, (tx) => candidates(tx, [teams['men_u20']!], JAN))).get(teams['men_u20']!)!, 7)!.map((c) => c.playerId);
  await inTx(db, (tx) => savePreferred(tx, { teamId: teams['men_u20']!, universeId: x.u, version: 0, playerIds: eleven, orders: { formation: null, line: null, width: null, intensity: null }, userId: x.me }));

  const kid = of('men_u17')[0]!.player.id, star = eleven[5]!;
  assert.equal((await move(kid, 'men_u17', 'men_first', base.token)).body['code'], 'forbidden', 'o coordenador não mexe no profissional');
  const up = await move(kid, 'men_u17', 'men_u20', base.token);
  assert.deepEqual([up.status, up.body['category'], up.body['startsOn'], up.body['inSavedLineup'], up.body['replayed']], [200, 'men_u20', NEXT, false, false]);
  assert.equal((await move(kid, 'men_u17', 'men_u20')).body['replayed'], true);
  assert.equal((await move(kid, 'men_u17', 'men_first')).body['code'], 'version_conflict', 'ele já não está onde a pessoa o viu');
  assert.equal((await move(kid, 'men_u20', 'men_u17')).status, 200, 'e pode ser devolvido');
  assert.deepEqual((await move(of('men_first', (d) => d.player.age > 22)[0]!.player.id, 'men_first', 'men_u20')).body['fields'], ['to.over_age']);
  assert.equal((await move(star, 'men_u20', 'men_first')).body['inSavedLineup'], true);
  const slot = async (day: string) => (await inTx(db, (tx) => chosenLineups(tx, [teams['men_u20']!], day))).get(teams['men_u20']!)!.playerIds[5];
  assert.deepEqual([await slot(JAN), await slot(NEXT)], [star, null], 'joga hoje; amanhã a vaga fica para o relógio preencher');
  assert.equal(await one(db, `SELECT count(*)::int FROM platform.event WHERE type = 'academy.player_moved'`), 3);

  // Até o mínimo do sub-20 e até o máximo do profissional, sem passar de nenhum.
  const rest = of('men_u20', (d) => d.player.id !== star).map((d) => d.player.id), out = [];
  for (const id of rest.slice(0, 4)) out.push(await move(id, 'men_u20', 'men_first'));
  assert.deepEqual(out.map((r) => r.body['fields'] ?? r.status), [200, 200, 200, ['from.minimum']]);
  assert.equal((await move(of('men_u17')[1]!.player.id, 'men_u17', 'men_u20')).status, 200);
  // Clube de pessoa passa dos 28 do computador: há clube real que começa com 37.
  const size = () => one<number>(db, `SELECT count(*)::int FROM academy.squad_member WHERE team_id = $1 AND period @> $2::date`, [teams['men_first'], NEXT]);
  assert.equal((await move(rest[3]!, 'men_u20', 'men_first')).status, 200);
  assert.ok(await size() > SQUAD.men_first.max);
  assert.deepEqual([squadMax('men_first', 'human'), squadMax('men_first', 'ai'), squadMax('men_u20', 'human')], [HUMAN_ROOM, SQUAD.men_first.max, SQUAD.men_u20.max]);
  const keepers = list.filter((d) => d.category === 'men_u17' && d.player.position === 'GK'), last = [];
  for (const k of keepers) last.push(await move(k.player.id, 'men_u17', 'men_u20'));
  assert.deepEqual(last.at(-1)!.body['fields'], ['from.goalkeepers']);
  assert.equal((await x.call('POST', `/v1/clubs/${mine}/players/${kid}/move`, { token: x.owner.token, body: { fromTeamId: teams['men_u17'], toTeamId: await one(db, 'SELECT id FROM clubs.team WHERE club_id = $1 LIMIT 1', [x.theirs]) } })).body['code'], 'team_not_found');
});

test('dispensar: multa no razão uma vez, lesionado recebe tudo, mínimo de elenco e trava no banco', async (t) => {
  const x = await setup(t), { db, mine, me } = x, list = (await x.deals()).filter((d) => d.category === 'men_first' && d.player.position !== 'GK'), [a, b] = list;
  const fire = (d: typeof a, cents = d!.severanceCents!) => dismissPlayer(db, me, mine, d!.player.id, { contractId: d!.contractId, severanceCents: cents }), cash = () => inTx(db, (tx) => balance(tx, mine, 'cash'));
  const before = await cash(), fine = BigInt(a!.severanceCents!);
  assert.ok(fine >= BigInt(a!.wageCentsMonth));
  await assert.rejects(fire(a, String(fine - 1n)), code('version_conflict', `severance:${fine}`));
  const all = await Promise.all(Array.from({ length: 4 }, () => fire(a)));
  assert.deepEqual(all.map((r) => r.replayed).sort(), [false, true, true, true]);
  assert.equal(before - (await cash()), fine, 'uma multa só');
  assert.deepEqual(await balanceDrift(db), []);
  assert.equal(await one(db, `SELECT count(*)::int FROM academy.squad_member WHERE player_id = $1 AND period @> $2::date`, [a!.player.id, NEXT]), 0);
  assert.equal(await one(db, `SELECT count(*)::int FROM academy.squad_member WHERE player_id = $1 AND period @> $2::date`, [a!.player.id, JAN]), 1, 'ainda joga hoje');
  const posted = (await x.call('GET', `/v1/clubs/${mine}/finance`, { token: x.owner.token })).body['transactions'][0];
  assert.deepEqual([posted.code, posted.entries], ['release', [{ account: 'wages', cents: String(fine) }, { account: 'cash', cents: String(-fine) }]]);

  await db.query(`INSERT INTO medical.injury (universe_id, player_id, type, severity, origin, recurrence, injured_on, expected_from, expected_to, heals_on) VALUES ($1,$2,'fracture','severe','training',false,$3,'2027-04-01','2027-05-01','2027-04-10')`, [x.u, b!.player.id, JAN]);
  const hurt = (await x.deals()).find((d) => d.contractId === b!.contractId)!;
  assert.ok(hurt.injured && BigInt(hurt.severanceCents!) > BigInt(b!.severanceCents!));
  await assert.rejects(fire(b), code('version_conflict', `severance:${hurt.severanceCents}`));
  assert.equal((await fire(hurt)).injured, true);

  // 24 menos 2; o mínimo é 20.
  await fire(list[2]); await fire(list[3]);
  await assert.rejects(fire(list[4]), code('squad_limit', 'from.minimum'));
  const contract = list[5]!.contractId;
  await assert.rejects(db.query(`INSERT INTO contracts.release SELECT $1, universe_id, club_id, (SELECT player_id FROM contracts.contract WHERE id = $1), released_on, category, 1, contract_until, false, severance_cents, transaction_id FROM contracts.release LIMIT 1`, [contract]), /did not end the contract/);
  await assert.rejects(db.query('UPDATE contracts.release SET severance_cents = 1'), /append-only/);

  // Dispensa combinada não vira transferência de graça: ele só volta ao mercado na virada.
  await assert.rejects(signFreeAgent(db, x.rival.id, x.theirs, { playerId: a!.player.id, wageCentsMonth: '100000000', seasons: 2, category: 'men_first' }), code('player_not_transferable', 'released_this_season'));
  await assert.rejects(db.query(`INSERT INTO contracts.offer VALUES ($1,$2,$3,'free_agent',(SELECT current_day FROM world.universe WHERE id = $1),202701,1,NULL,'men_first',0,1,'2029-01-01','accepted')`, [x.u, x.theirs, a!.player.id]), /released this season/);
});

test('livres e virada: dois clubes disputam um atleta, e a prévia diz o que a virada faz', async (t) => {
  const x = await setup(t), { db, mine, theirs, me, u } = x;
  // Gente sem clube de verdade só existe depois de uma virada.
  await walkTo(db, u, '2027-12-29');
  const list = await x.deals(), ending = list.filter((d) => d.endsThisSeason && d.category === 'men_first'), saved = ending.find((d) => d.player.age < 31 && d.will !== 'refuses')!;
  assert.ok(ending.length > 2 && saved, `${ending.length} contratos vencem`);
  const no = await renewContract(db, me, mine, saved.player.id, { contractId: saved.contractId, wageCentsMonth: '100000', seasons: 4 });
  assert.equal((await renewContract(db, me, mine, saved.player.id, { contractId: saved.contractId, ...no.asks! })).outcome, 'accepted');
  const plan = await seasonPreview(db, me, mine), row = (id: string) => plan.players.find((p) => p.player.id === id);
  assert.equal(row(saved.player.id), undefined, 'quem renovou segue como está');
  assert.deepEqual(new Set(list.filter((d) => d.endsThisSeason && d !== saved).map((d) => d.player.id)), new Set(plan.players.filter((p) => ['renewed', 'not_renewed'].includes(p.outcome) || p.contract).map((p) => p.player.id)), 'todo contrato que vence aparece');
  await assert.rejects(seasonPreview(db, x.rival.id, mine), code('forbidden'));
  await walkTo(db, u, '2027-12-31');
  await assert.rejects(renewContract(db, me, mine, ending.at(-1)!.player.id, { contractId: ending.at(-1)!.contractId, wageCentsMonth: '100000', seasons: 4 }), code('window_closed', 'season_turn'));
  await turn(db, u, '2027-12-31');
  const real = new Map((await db.query<{ id: string; kind: string; reason: string; w: string | null }>('SELECT player_id id, kind, reason, wage_cents_month::text w FROM contracts.season_decision WHERE club_id = $1', [mine])).rows.map((r) => [r.id, r]));
  assert.equal(await one(db, 'SELECT count(*)::int FROM contracts.contract WHERE player_id = $1 AND club_id = $2 AND period @> $3::date', [saved.player.id, mine, '2028-01-01']), 1);
  // Quem se aposentou muda a conta dos outros; sem ele, a virada fez o que a prévia disse.
  const retired = [...real.values()].filter((r) => r.kind === 'retired').map((r) => r.id);
  for (const id of retired) if (row(id)) assert.equal(row(id)!.mayRetire, true);
  const same = plan.players.filter((p) => real.get(p.player.id)?.kind === p.outcome && real.get(p.player.id)?.w === (p.contract?.wageCentsMonth ?? null));
  assert.ok(same.length >= plan.players.length - 3 * retired.length - 2, `${same.length} de ${plan.players.length}, ${retired.length} aposentados`);

  await walkTo(db, u, '2028-01-02');
  const free = { position: 'CB' as const, limit: 100 }, found = (await Promise.all((['CB', 'CM', 'ST', 'GK', 'RB', 'LB', 'LW', 'RW'] as const).map((position) => freeAgents(db, me, mine, { ...free, position })))).flatMap((r) => r.players);
  assert.ok(found.length >= 3, `${found.length} livres`);
  assert.deepEqual(Object.keys(found[0]!).sort().filter((k) => k !== 'signableNow'), ['age', 'askWageCentsMonth', 'birthDate', 'countryId', 'guideWageCentsMonth', 'heightCm', 'id', 'interest', 'level', 'name', 'position', 'preferredFoot', 'secondaryPositions', 'why', 'year']);
  // Pé, altura e posições são os da ficha, e o ano acabou de começar: ninguém jogou.
  for (const p of found.slice(0, 5)) {
    const { rows: [card] } = await db.query<{ foot: string; height: number; other: string[] }>('SELECT preferred_foot foot, height_cm height, secondary_positions other FROM players.player WHERE id = $1', [p.id]);
    assert.deepEqual([p.preferredFoot, p.heightCm, p.secondaryPositions, p.year], [card!.foot, card!.height, card!.other, { matches: 0, goals: 0, assists: 0 }]);
  }
  // O teto de salário compara com a régua mostrada, e quem está exatamente no teto entra.
  const cbs = (await freeAgents(db, me, mine, free)).players, wage = (p: { guideWageCentsMonth: string }) => Number(p.guideWageCentsMonth), cap = wage([...cbs].sort((a, b) => wage(a) - wage(b))[cbs.length >> 1]!);
  assert.deepEqual((await freeAgents(db, me, mine, { ...free, maxWageCentsMonth: cap })).players, cbs.filter((p) => wage(p) <= cap));
  // A ordem pedida vale sobre a lista inteira: página a página sai a mesma sequência, sem repetir nem pular.
  for (const sort of ['level', 'wage', 'age'] as const) {
    const whole = (await freeAgents(db, me, mine, { ...free, sort })).players, paged: typeof whole = [];
    for (let after: string | undefined, n = 0; n < 200; n++) {
      const got = await freeAgents(db, me, mine, { ...free, sort, after, limit: 3 });
      paged.push(...got.players);
      if (!(after = got.nextCursor ?? undefined)) break;
    }
    assert.deepEqual(paged.map((p) => p.id), whole.map((p) => p.id), sort);
    assert.deepEqual(whole.map((p) => p.id).sort(), cbs.map((p) => p.id).sort(), sort);
    if (sort === 'age') assert.deepEqual(whole.map((p) => p.age), whole.map((p) => p.age).sort((a, b) => a - b));
    if (sort === 'wage') assert.deepEqual(whole.map(wage), whole.map(wage).sort((a, b) => a - b));
  }
  const sign = (user: string, club: string, p: { id: string }, wageCentsMonth: string, seasons = 1) => signFreeAgent(db, user, club, { playerId: p.id, wageCentsMonth, seasons, category: 'men_first' });
  await assert.rejects(sign(me, mine, found[0]!, '100000'), code('window_closed'));
  await walkTo(db, u, '2028-01-06');
  // Vaga nos dois elencos.
  for (const [user, club] of [[me, mine], [x.rival.id, theirs]] as const) {
    const pros = (await x.deals(club, user)).filter((d) => d.category === 'men_first' && d.player.position !== 'GK');
    if (pros.length > 24) for (const d of pros.slice(24)) await dismissPlayer(db, user, club, d.player.id, { contractId: d.contractId, severanceCents: d.severanceCents! });
  }
  const pick = found.find((p) => p.position !== 'GK')!, ask = await sign(me, mine, pick, '100000'), other = await sign(x.rival.id, theirs, pick, '100000');
  assert.deepEqual([ask.outcome, other.outcome, ask.contractId], ['refused', 'refused', null]);
  const race = await Promise.allSettled([sign(me, mine, pick, ask.asks!.wageCentsMonth, ask.asks!.seasons), sign(x.rival.id, theirs, pick, other.asks!.wageCentsMonth, other.asks!.seasons)]);
  const won = race.flatMap((r) => (r.status === 'fulfilled' ? [r.value] : []));
  assert.equal(won.length, 1);
  assert.equal(won[0]!.outcome, 'accepted');
  for (const r of race) if (r.status === 'rejected') code('player_not_transferable', 'has_contract')(r.reason);
  assert.equal(await one(db, `SELECT count(*)::int FROM contracts.contract WHERE player_id = $1 AND period @> '2028-01-07'::date`, [pick.id]), 1);
  assert.equal(await one(db, `SELECT count(*)::int FROM academy.squad_member WHERE player_id = $1 AND period @> '2028-01-07'::date`, [pick.id]), 1);
  assert.equal(await one(db, `SELECT count(*)::int FROM platform.event WHERE type = 'contracts.contract_signed'`), 1);
  // Sem a trava do código, o banco ainda recusa o segundo contrato e a contratação fora da janela.
  await assert.rejects(db.query(`INSERT INTO contracts.contract (universe_id, club_id, player_id, period, wage_cents_month) VALUES ($1,$2,$3,'[2028-02-01,2029-01-01)',1)`, [u, theirs, pick.id]), /conflicting key|exclusion/);
  await walkTo(db, u, '2028-02-01');
  // A janela fechou em 31/01. Quem tem contrato depois disso não entra por fora, nem direto no banco.
  await assert.rejects(db.query(`INSERT INTO contracts.offer VALUES ($1,$2,$3,'free_agent','2028-02-01',202802,1,NULL,'men_first',0,1,'2029-01-01','accepted')`, [u, mine, pick.id]), /window is closed/);
  // Quem já estava sem clube quando ela fechou pode assinar depois (Fifa, RSTP 6.3.b).
  const left = (await Promise.all((['CB', 'CM', 'ST', 'GK', 'RB', 'LB', 'LW', 'RW'] as const).map((position) => freeAgents(db, me, mine, { ...free, position })))).flatMap((r) => r.players).find((p) => p.interest === 'likely' && p.position !== 'GK')!;
  assert.equal(left.signableNow, true);
  const late = await sign(me, mine, left, left.askWageCentsMonth ?? left.guideWageCentsMonth);
  const taken = late.outcome === 'accepted' ? late : await sign(me, mine, left, late.asks!.wageCentsMonth, late.asks!.seasons);
  assert.equal(taken.outcome, 'accepted');
});

test('temporadas passadas e histórico do clube saem do que está gravado', async (t) => {
  const x = await setup(t, { ...CONFIG, clubsPerDivision: 2 }), { db, mine, u } = x, get = (path: string, token = x.owner.token) => x.call('GET', `/v1/clubs/${mine}/${path}`, { token });
  assert.deepEqual([(await get('history')).body['seasons'], (await get('competitions')).body['seasons']], [[], ['2027']]);
  // O ano sem jogar partidas: placares gravados direto na competição, encerramento, reputação e virada de verdade.
  await walkTo(db, u, '2027-12-31');
  await inTx(db, async (tx) => {
    const games = (await tx.query<{ e: string; round: number; slot: number; h: string; a: string }>(`SELECT edition_id e, round, slot, home_team_id h, away_team_id a FROM calendar.fixture WHERE edition_id IN (SELECT e.id FROM competitions.edition e JOIN competitions.competition c ON c.id = e.competition_id WHERE c.format = 'league') AND universe_id = $1 AND edition_id IS NOT NULL ORDER BY edition_id, round, slot`, [u])).rows;
    for (const [i, g] of games.entries()) await recordResult(tx, { editionId: g.e, round: g.round, slot: g.slot, attempt: 1, homeTeamId: g.h, awayTeamId: g.a, homeScore: i * 7 % 5, awayScore: i * 3 % 4 });
    for (const e of new Set(games.map((g) => g.e))) assert.equal((await closeEdition(tx, e)).closed, true);
    await turnReputation(tx, u, '2027-12-31');
  });
  await turn(db, u, '2027-12-31');
  const now = (await get('competitions')).body, past = (await get('competitions?season=2027')).body, none = await get('competitions?season=1999');
  assert.deepEqual([now['seasons'], none.status, none.body['competitions'], (await get('competitions?season=x')).status], [['2028', '2027'], 200, [], 400]);
  assert.ok(now['competitions'].every((c: any) => c.edition.season === '2028' && c.champion === null));
  assert.deepEqual(past['competitions'].map((c: any) => c.edition.competition.format).sort(), ['cup', 'cup', 'cup', 'league', 'league', 'league'], 'profissional, sub-20 e sub-17');
  for (const c of past['competitions'].filter((c: any) => c.edition.competition.format === 'league')) { // a copa ficou por jogar
    assert.equal(c.edition.state, 'finished');
    assert.equal(c.champion.teamId, c.edition.championTeamId);
    assert.equal(c.champion.name, await one(db, 'SELECT c.name FROM clubs.team t JOIN clubs.club c ON c.id = t.club_id WHERE t.id = $1', [c.edition.championTeamId]));
  }
  const h = (await get('history')).body, [season] = h['seasons'], pro = season.competitions.find((c: any) => c.category === 'men_first');
  assert.equal(season.season, '2027');
  const kept = (await db.query(`SELECT s.position, s.points, s.outcome FROM competitions.final_standing s JOIN clubs.team t ON t.id = s.team_id WHERE t.club_id = $1 AND t.category = 'men_first'`, [mine])).rows[0];
  assert.deepEqual({ position: pro.position, points: pro.points, outcome: pro.outcome }, kept);
  assert.deepEqual([pro.champion, h['totals'].titles, h['totals'].relegations], [kept.position === 1, kept.position === 1 ? 1 : 0, kept.outcome === 'relegated' ? 1 : 0]);
  assert.equal(season.reputation.after, await one(db, 'SELECT reputation FROM clubs.club WHERE id = $1', [mine]));
  const r = (await db.query('SELECT finance, titles FROM clubs.reputation_change WHERE club_id = $1', [mine])).rows[0];
  assert.deepEqual([season.reputation.parts.finance, season.reputation.parts.titles], [r.finance, r.titles]);
  assert.equal((await get('history', x.rival.token)).body['seasons'][0].reputation.parts, null, 'a parte financeira é segredo do clube');
  assert.deepEqual(x.logged, []);
});

test('veterano em queda pede uma temporada e não pede aumento', async (t) => {
  const x = await setup(t), { db } = x;
  const d = (await x.deals()).find((y) => y.renewal && y.category === 'men_first' && y.player.position !== 'GK' && y.endsThisSeason && y.player.age < 32)!;
  await db.query(`UPDATE players.player SET birth_date = '1993-03-01' WHERE id = $1`, [d.player.id]);
  const old = (await x.deals()).find((y) => y.player.id === d.player.id)!;
  assert.equal(old.player.age, 33);
  assert.ok(old.renewal, JSON.stringify(old));
  assert.equal(old.renewal!.seasons, 2);
  // A moral pode mexer até 7,5% para cima; fora isso, ele não passa do que ganha.
  assert.ok(Number(old.renewal!.wageCentsMonth) <= Number(old.wageCentsMonth) * 1.08, `${old.wageCentsMonth} ${old.renewal!.wageCentsMonth}`);
});

test('garoto não aceita renovar ganhando menos do que recebe', async (t) => {
  const x = await setup(t), { db, mine, me } = x;
  const kids = (await x.deals()).filter((y) => y.renewal && y.player.age < 18);
  assert.ok(kids.length > 0, 'sem garoto para conferir');
  const id = kids[0]!.player.id;
  await db.query('UPDATE contracts.contract SET wage_cents_month = wage_cents_month * 3 WHERE player_id = $1', [id]);
  const d = (await x.deals()).find((y) => y.player.id === id)!;
  assert.ok(Number(d.renewal!.wageCentsMonth) >= Number(d.wageCentsMonth), `${d.wageCentsMonth} ${d.renewal!.wageCentsMonth}`);
  const low = await renewContract(db, me, mine, id, { contractId: d.contractId, seasons: d.renewal!.seasons, wageCentsMonth: String(Number(d.wageCentsMonth) - 1000) }).catch((e: { code?: string }) => e.code);
  if (typeof low !== 'string') assert.equal(low?.outcome, 'refused');
});

test('os termos da renovação vêm na lista, sem gastar proposta, e oferecê-los é aceito', async (t) => {
  const x = await setup(t), { db, mine, me } = x, list = await x.deals();
  assert.equal(await one(db, 'SELECT count(*)::int FROM contracts.offer'), 0);
  const willing = list.filter((d) => d.renewal);
  assert.ok(willing.length > 5, `${willing.length} de ${list.length}`);
  assert.ok(willing.every((d) => d.offersLeft === 3));
  for (const { player } of willing) {
    // Lê de novo a cada vez: cada renovação muda a folha, e com ela o salário usual do clube.
    const d = (await x.deals()).find((y) => y.player.id === player.id)!;
    if (!d.renewal) continue;
    const offer = renewContract(db, me, mine, d.player.id, { contractId: d.contractId, ...d.renewal! });
    const got = await offer.catch((e: { code?: string }) => e.code);
    // Só o teto da folha do clube pode barrar; o atleta, não.
    if (typeof got === 'string') assert.match(got, /payroll_limit|wage_limit/, `${d.player.name} ${got}`);
    else assert.equal(got?.outcome, 'accepted', `${d.player.name} ${d.category} ${JSON.stringify([d.renewal, got?.reason, got?.asks, d.will, d.endsOn])}`);
  }
});

test('reforço prometido: só a quem cobra time melhor, um por atleta, dois no clube; chega alguém do nível ou o prazo vence', async (t) => {
  const x = await setup(t), { db, mine, theirs, me } = x;
  // O clube encolhe, e os melhores passam a achá-lo pequeno. A trava da reputação fica de fora só neste teste.
  // De julho em diante a queixa já vira recusa; antes disso a promessa nem teria o que baixar.
  await walkTo(db, x.u, '2027-07-05');
  await db.query('ALTER TABLE clubs.club DISABLE TRIGGER USER');
  await db.query('UPDATE clubs.club SET reputation = reputation - 8 WHERE id = $1', [mine]);
  const list = await x.deals(), open = list.filter((d) => d.reinforcement === 'can');
  assert.ok(open.length >= 1 && open.every((d) => d.gripes.includes('bigger')), `${open.length}`);
  // Quem recusa por se achar grande demais, ou sem queixa nenhuma, não ouve promessa.
  const no = list.find((d) => d.reinforcement === null && d.gripes.length === 0)!;
  await assert.rejects(promiseReinforcement(db, me, mine, no.player.id), { code: 'invalid_request' });
  await assert.rejects(promiseReinforcement(db, x.rival.id, mine, open[0]!.player.id), { code: 'forbidden' });
  const a = open[0]!.player.id, others = list.filter((d) => d.player.id !== a && d.category === 'men_first').slice(0, 2);
  // Duas em aberto é o teto do clube.
  for (const o of others) await inTx(db, (tx) => promiseSigning(tx, { universeId: x.u, clubId: mine, playerId: o.player.id, on: '2027-07-01', until: '2027-07-06', bar: 100 }));
  await assert.rejects(promiseReinforcement(db, me, mine, a), { code: 'invalid_request' });
  await walkTo(db, x.u, '2027-07-08');
  for (const id of [a, a]) await promiseReinforcement(db, me, mine, id);
  assert.equal(await one(db, 'SELECT count(*)::int FROM squad.signing_promise WHERE player_id = $1', [a]), 1);
  assert.equal((await x.deals()).find((d) => d.player.id === a)!.reinforcement, 'waiting');

  const { day, until } = (await db.query<{ day: string; until: string }>('SELECT made_on::text AS "day", until::text AS "until" FROM squad.signing_promise WHERE player_id = $1', [a])).rows[0]!;
  const later = new Date(Date.parse(until) + 86_400_000).toISOString().slice(0, 10);
  assert.equal((await inTx(db, (tx) => reinforcementsOf(tx, mine, later, []))).get(a), 'broken');
  // Um titular de outro clube chega antes do prazo.
  const newcomer = (await x.deals(theirs, x.rival.id)).find((d) => d.category === 'men_first')!;
  assert.ok(await inTx(db, (tx) => replaceContract(tx, { universeId: x.u, playerId: newcomer.player.id, from: theirs, to: mine, on: '2027-08-01', until: '2029-01-01', wageCentsMonth: '100000' })), 'mudou de clube');
  const came = (level: number) => inTx(db, (tx) => reinforcementsOf(tx, mine, '2027-09-01', [{ id: newcomer.player.id, level } as never]));
  assert.equal((await came(100)).get(a), 'done', day);
  assert.equal((await came(0)).get(a), 'waiting', 'abaixo do nível dos titulares não conta');
});

test('promessa de vaga quebrada: na virada a renovação pelo mesmo salário é recusada; a promessa em curso não', async (t) => {
  const x = await setup(t), { db, mine, u } = x;
  const [broken, running] = (await x.deals()).filter((d) => d.category === 'men_first' && d.player.age >= 20 && d.player.age <= 28);
  assert.ok(broken && running);
  // Contratos que acabam em 2028; a promessa feita em 2 de janeiro vence em abril. Sem partidas, o titular prometido não cumpriu nada.
  for (const d of [broken, running]) await db.query(`UPDATE contracts.contract SET period = daterange(lower(period), '2028-01-01') WHERE id = $1`, [d.contractId]);
  await db.query(`INSERT INTO squad.role_promise (universe_id, club_id, player_id, made_on, role, own_role) VALUES ($1,$2,$3,'2027-01-02','regular','regular')`, [u, mine, broken.player.id]);
  await db.query(`INSERT INTO squad.role_promise (universe_id, club_id, player_id, made_on, role, own_role) VALUES ($1,$2,$3,'2027-06-20','regular','regular')`, [u, mine, running.player.id]);
  await walkTo(db, u, '2027-07-05');
  const now = await x.deals(), same = (id: string) => now.find((d) => d.player.id === id)!;
  const ask = (id: string) => x.call('POST', `/v1/clubs/${mine}/players/${id}/renewal`, { token: x.owner.token, body: { contractId: same(id).contractId, wageCentsMonth: same(id).wageCentsMonth, seasons: 4 } });
  const r = await ask(broken.player.id);
  assert.deepEqual([r.body['outcome'], r.body['reason']], ['refused', 'unhappy'], 'quebrou a promessa: não renova pelo mesmo salário');
  const k = await ask(running.player.id);
  assert.notEqual(k.body['reason'], 'unhappy', 'promessa ainda em curso não pesa');
});
