import test from 'node:test';
import assert from 'node:assert/strict';
import { answerTransfer, proposeTransfer } from '../src/app/transfers.ts';
import { clubContracts, dismissPlayer, reassignPlayer, renewContract } from '../src/app/contracts.ts';
import { ask, borrow, clubLoans, decline, lend, loanOptions, recall } from '../src/app/loans.ts';
import { judge, LOAN, owedTurns, stalled, STALLED, TURN } from '../src/app/world/lending.ts';
import { inTx } from '../src/platform/db.ts';
import { putAthleteTraining, putCaptain, putRole, squadLife, talkTo } from '../src/app/squad-life.ts';
import { settlingOn } from '../src/app/world/settling.ts';
import { athletePlansOn } from '../src/modules/academy/contract.ts';
import { checkIntegrity } from '../src/app/integrity.ts';
import { balanceDrift } from '../src/modules/finance/contract.ts';
import { AppError } from '../src/platform/errors.ts';
import { SLOTS, type Candidate } from '../src/app/world/lineup.ts';
import { descent, MARKET, type MarketClub, type MarketPlayer } from '../src/app/world/market-rules.ts';
import { fakeEngine, runTo } from './world-support.ts';
import { CONFIG, code, setup, spells } from './loans-support.ts';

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
  // Para o clube de uma pessoa o mais fraco também vai, e a proposta diz a verdade: é para o banco.
  for (const [level, position] of [[40, 'CB'], [55, 'GK']] as const) {
    const v = judge(365, owner, { ...p, level, position }, fit(99, level, position), club('h', { control: 'human' }), squad, eleven, true);
    assert.ok(typeof v !== 'string' && v.role === 'bench');
  }
  assert.equal(ask(70, club('h', { control: 'human' })), 'host_not_available');
  assert.equal(ask(70, club('h', { country: '2' })), 'host_abroad');
  assert.equal(ask(70, club('h', { recovering: true })), 'host_debt');
  assert.equal(ask(70, owner), 'host_not_available');
});

test('empréstimo que não rende: só depois de meio ano, na idade de crescer e sem subir', () => {
  const l = { days: STALLED.days, age: 19, growth: 0 };
  assert.equal(stalled(l), true);
  assert.equal(stalled({ ...l, days: STALLED.days - 1 }), false);
  assert.equal(stalled({ ...l, age: STALLED.age + 1 }), false);
  assert.equal(stalled({ ...l, growth: 0.1 }), false);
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

  // O papel prometido é cumprido: quem chegou e ainda não jogou tem a vez, titular ou rodízio.
  const { rows: [hosted] } = await db.query<{ team: string }>(`SELECT t.id team FROM transfers.loan l JOIN clubs.team t ON t.club_id = l.host_club_id AND t.category = l.host_category WHERE l.id = $1`, [r.body['loanId']]);
  await runTo(db, u, '2027-01-11');
  assert.ok((await inTx(db, (tx) => owedTurns(tx, [hosted!.team], '2027-01-12'))).get(hosted!.team)?.has(id));
  assert.ok(TURN.starter > TURN.rotation);

  await runTo(db, u, '2027-06-20');
  await assert.rejects(dismissPlayer(db, me, mine, id, { contractId: deal.contractId, severanceCents: '99999999999' }), (e: unknown) => e instanceof AppError);
  const l = (await x.call('GET', `/v1/clubs/${mine}/loans`, { token })).body['loans'][0];
  assert.deepEqual([l.state, l.player.id, l.host.id], ['running', id, host.club.id]);
  assert.ok(l.minutes > 0, 'jogou pelo clube que o recebeu');
  // O boletim: um por mês desde a saída, somando o mesmo que o total, e o que a volta custaria hoje.
  assert.deepEqual(l.months.map((m: any) => m.month), ['2027-01', '2027-02', '2027-03', '2027-04', '2027-05', '2027-06']);
  const sum = (k: string): number => l.months.reduce((n: number, m: any) => n + m[k], 0);
  assert.equal(sum('minutes'), l.minutes);
  assert.equal(sum('matches'), l.matches);
  assert.ok(Math.abs(sum('growth') - l.growth) < 0.35, `${sum('growth')} ${l.growth}`);
  assert.ok(l.months.every((m: any) => m.matches <= m.games && m.starts <= m.matches));
  // O aviso confere com os últimos quatro jogos do time que o recebeu.
  const { rows: last } = await db.query<{ minutes: number }>(
    `SELECT coalesce(s.minutes, 0)::int minutes FROM transfers.loan l JOIN clubs.team t ON t.club_id = l.host_club_id AND t.category = l.host_category
     JOIN calendar.fixture f ON (f.home_team_id = t.id OR f.away_team_id = t.id) AND f.world_day >= l.starts_on AND f.world_day <= '2027-06-20'
     JOIN matches.match m ON m.fixture_id = f.id AND m.status = 'completed' LEFT JOIN matches.player_stats s ON s.match_id = m.id AND s.player_id = l.player_id
     WHERE l.id = $1 ORDER BY f.world_day DESC LIMIT 4`, [l.loanId]);
  const played = last.reduce((n, r) => n + r.minutes, 0);
  assert.equal(l.warning, l.injured || last.length < 3 ? null : played === 0 ? 'not_playing' : played < 90 * last.length / 4 ? 'playing_little' : null);
  assert.equal(l.recall.blocked?.code ?? null, (await clubLoans(db, me, mine)).window?.open ? null : 'window_closed');
  assert.ok(BigInt(l.recall.forfeitCents) > 0n && BigInt(l.recall.forfeitCents) < BigInt(l.subsidyCents), JSON.stringify(l.recall));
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
  assert.deepEqual([asked.status, asked.body['replayed'], asked.body['answerUntil'] > '2027-01-16'], [200, false, true], JSON.stringify(asked.body));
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
  // Quem fecha a porta ao recusar uma proposta também não recebe mais pedido de empréstimo daquele clube.
  const wanted = (await market())['askable'][0].player.id, offer = (feeCents: string) => proposeTransfer(db, them, theirs, { playerId: wanted, feeCents, wageCentsMonth: '100000', seasons: 2, category: 'men_first' });
  const floor = await offer('1').then(() => '', (e: { fields: string[] }) => e.fields.find((f) => f.startsWith('minimum:'))!.slice(8));
  const sent = await offer(floor);
  // Outra proposta entre os dois fica sem resposta, para vencer.
  const kept2 = (await market())['askable'][1].player.id, pend = (feeCents: string) => proposeTransfer(db, them, theirs, { playerId: kept2, feeCents, wageCentsMonth: '100000', seasons: 2, category: 'men_first' });
  const unanswered = await pend(await pend('1').then(() => '', (e: { fields: string[] }) => e.fields.find((f) => f.startsWith('minimum:'))!.slice(8)));
  assert.deepEqual([unanswered.replyBy, unanswered.expiresOn > '2027-01-16'], [null, true], 'entre pessoas espera até a janela fechar');
  const state = async () => (await db.query('SELECT state FROM transfers.negotiation WHERE id = $1', [unanswered.id])).rows[0].state as string;
  await answerTransfer(db, me, mine, sent.id, { version: sent.version, action: 'reject', block: true });
  const blocked = code('offers_blocked', 'until:2027-02-09');
  await assert.rejects(ask(db, them, theirs, (await market())['askable'][0].player.id, body), blocked);
  await assert.rejects(borrow(db, them, theirs, wanted, { ownerClubId: mine, theyPayCents: '0' }), blocked);
  assert.deepEqual((await page())['requests'], [], 'o pedido que esperava some da fila do dono');
  // Os dias passam e ninguém responde no lugar de ninguém: proposta e pedido seguem pendentes até a janela fechar.
  await runTo(db, u, '2027-01-21');
  const early = await market(), kept = early['asked'].find((r: { player: { id: string } }) => r.player.id === c.player.id);
  assert.deepEqual([kept.requestId, kept.declined, kept.answerUntil >= early['currentDay'], await state()], [sentC.requestId, false, true, 'open']);
  await runTo(db, u, '2027-03-01');
  assert.ok((await db.query('SELECT sum(minutes)::int n FROM academy.match_minutes WHERE player_id = $1', [a.player.id])).rows[0].n > 0, 'jogou no clube do amigo');
  assert.deepEqual(await balanceDrift(db), []);
  assert.deepEqual((await checkIntegrity(db, 0)).flatMap((c) => c.problems), []);
});

test('sintético: só o veterano de destaque conta a mudança de grama como descida', () => {
  const p = (seasonAge: number, level: number) => ({ country: '1', seasonAge, level }) as Parameters<typeof descent>[0];
  const grass = { reputation: 60, country: '1', confederation: '1' } as Parameters<typeof descent>[1], plastic = { ...grass, synthetic: true };
  assert.equal(descent(p(33, 80), grass, plastic), MARKET.synthetic);
  assert.equal(descent(p(24, 80), grass, plastic), 0);
  assert.equal(descent(p(33, 60), grass, plastic), 0);
  assert.equal(descent(p(33, 80), plastic, { ...plastic, reputation: 55 }), 5);
});
