import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { exportUniverse, importUniverse } from '../src/app/universe-transfer.ts';
import { claimClub, releaseClub } from '../src/app/claims.ts';
import { smallUniverse, type UniverseConfig } from '../src/app/universe/generate.ts';
import { foundUniverse } from '../src/app/world/found.ts';
import { advanceDay } from '../src/app/world/clock.ts';
import { candidates, pickLineup } from '../src/app/world/lineup.ts';
import { openMarket, settle } from '../src/app/world/market.ts';
import { advance, currentWindow, propose } from '../src/modules/transfers/contract.ts';
import { lockUniverse } from '../src/modules/world/contract.ts';
import { setTrainingPlan } from '../src/modules/academy/contract.ts';
import { createEdition, createRegulation, createStagedEdition, linkAward, type Regulation, type Source } from '../src/modules/competitions/contract.ts';
import { scheduleEdition } from '../src/modules/calendar/contract.ts';
import { academyOf, buildPitch, clubTryouts, holdTryout, signCandidate } from '../src/app/academy.ts';
import { lend, loanOptions } from '../src/app/loans.ts';
import { clubContracts, dismissPlayer, renewContract } from '../src/app/contracts.ts';
import { checkIntegrity } from '../src/app/integrity.ts';
import { universeTables } from '../src/app/universe-catalog.ts';
import { approveStep } from '../src/app/universe-version.ts';
import type { UniverseStep } from '../src/modules/world/contract.ts';
import { balance, balanceDrift, openAccounts, postTransaction, startRecovery } from '../src/modules/finance/contract.ts';
import { completeMatch, savePreferred, submitCommand, verifyReplay } from '../src/modules/matches/contract.ts';
import { inTx, type Db } from '../src/platform/db.ts';
import { compare, fingerprint } from '../src/platform/fingerprint.ts';
import { freshDb, seed, walkTo } from './support.ts';
import { fakeEngine, runTo, story } from './world-support.ts';

const folder = (t: TestContext) => { const d = mkdtempSync(join(tmpdir(), 'wfe-un-')); t.after(() => rmSync(d, { recursive: true, force: true })); return join(d, 'universo'); };
const one = async (db: Db, sql: string, args: unknown[] = []): Promise<string> => (await db.query<{ id: string }>(sql, args)).rows[0]!.id;
const print = (db: Db) => inTx(db, fingerprint);
const post = (db: Db, clubId: string, key: string) => inTx(db, (tx) => postTransaction(tx, { clubId, worldDay: '2027-01-10', description: 'Bilheteria', idempotencyKey: key, entries: [{ account: 'cash', cents: 9007199254740993n }, { account: 'tickets', cents: -9007199254740993n }] }));
const STEP: UniverseStep = { to: 2, name: 'só do teste', mode: 'assisted', summary: 'nada', apply: async () => {} };

const TINY: UniverseConfig = { ...smallUniverse, countries: 1, confederations: 1, clubsPerDivision: 2, squads: { ...smallUniverse.squads, men_first: 24 } }; // folga para vender alguém

/**
 * Um ano e uma virada vividos por quatro clubes, com ao menos uma linha em cada tabela exportada. O mundo produz quase tudo; à mão, só o que
 * ele não faz sozinho, ou não faz com certeza: gente mandando em clube, uma transferência, dívida, trecho desfeito, amistoso anulado, treino avulso e passo de versão.
 */
async function rich(t: TestContext, db: Db) {
  fakeEngine(t, { cards: true });
  const { universeId: u, leagues, clubIds } = await foundUniverse(db, TINY, 21, { name: 'Teste' });
  const [home, away] = [await one(db, `INSERT INTO identity.app_user (handle) VALUES ('coach0') RETURNING id`), await one(db, `INSERT INTO identity.app_user (handle) VALUES ('coach1') RETURNING id`)];
  const first = leagues.find((l) => l.category === 'men_first' && l.tier === 1)!, country = first.countryId;
  const game = (await db.query<{ day: string; team: string; club: string }>(`SELECT world_day::text "day", home_team_id team, club_id club FROM calendar.fixture f JOIN clubs.team t ON t.id = home_team_id WHERE edition_id = $1 ORDER BY world_day LIMIT 1`, [first.editionId])).rows[0]!;
  await db.query(`UPDATE world.confederation SET name = 'União\u2028"Austral"\\n' WHERE universe_id = $1`, [u]);
  await claimClub(db, home, game.club);
  const open = await one(db, `INSERT INTO competitions.competition (universe_id, country_id, name, category, format) VALUES ($1,$2,'Torneio sem jogos','men_u17','league') RETURNING id`, [u, country]);
  const rules = await one(db, 'SELECT rule_set_id id FROM competitions.edition WHERE id = $1', [first.editionId]);
  const table = await one(db, `SELECT id FROM competitions.table_rule WHERE promotion_slots = 0 AND relegation_slots = 0`);
  await inTx(db, async (tx) => {
    // Nunca começa: segura a base do ano seguinte e deixa um país citado no resumo da virada.
    await createEdition(tx, { competitionId: open, season: '2027', ruleSetId: rules, tableRuleId: table, drawSeed: 6n, teamIds: leagues.filter((l) => l.category === 'men_u17').flatMap((l) => l.teamIds) });
    // Dois torneios em fases, jogados pelo relógio do mundo: quem cai na semifinal do primeiro decide o segundo.
    const ko = (key: string, from: Source[]) => ({ key, kind: 'knockout' as const, from, legs: 1 as const, tie: ['penalties' as const], pairing: 'open' as const, host: 'merit' as const });
    const regs: Regulation[] = [
      { name: 'Teste maior', version: 1, pools: { todos: 4 }, stages: [ko('semifinal', [{ pool: 'todos' }]), ko('final', [{ stage: 'semifinal', take: 'winners' }])], champion: { stage: 'final', take: 'winners' }, awards: { caidos: [{ stage: 'semifinal', take: 'losers' }] } },
      { name: 'Teste menor', version: 1, pools: { vindos: 2 }, stages: [ko('final', [{ pool: 'vindos' }])], champion: { stage: 'final', take: 'winners' } }];
    const staged: string[] = [];
    for (const [i, reg] of regs.entries()) {
      const competitionId = (await tx.query<{ id: string }>(`INSERT INTO competitions.competition (universe_id, name, category, format) VALUES ($1,$2,'men_first','staged') RETURNING id`, [u, reg.name])).rows[0]!.id;
      const pools: Record<string, { teamId: string; country: string }[]> = i ? {} : { todos: leagues.filter((l) => l.category === 'men_first').flatMap((l) => l.teamIds).slice(0, 4).map((teamId) => ({ teamId, country: 'AAA' })) };
      const { editionId } = await createStagedEdition(tx, { competitionId, season: '2027', ruleSetId: rules, regulationId: await createRegulation(tx, reg), drawSeed: 8n, pools });
      await scheduleEdition(tx, editionId, { from: '2027-03-01', to: '2027-10-01', stages: i ? { final: ['2027-06-01'] } : { semifinal: ['2027-03-10'], final: ['2027-05-10'] } });
      staged.push(editionId);
    }
    await linkAward(tx, staged[0]!, 'caidos', staged[1]!, 'vindos');
    await setTrainingPlan(tx, { teamId: game.team, weekStart: '2027-01-18', focus: 'physical', intensity: 70 });
    const best = pickLineup((await candidates(tx, [game.team], '2027-01-10')).get(game.team)!, 7)!;
    for (const sql of [`INSERT INTO squad.play_promise SELECT c.universe_id, c.club_id, c.player_id, '2027-01-10', '2027-03-10'`, `INSERT INTO squad.signing_promise SELECT c.universe_id, c.club_id, c.player_id, '2027-01-10', '2027-09-07', 60`, `INSERT INTO squad.outburst_fine SELECT c.universe_id, c.club_id, c.player_id, '2027-01-10', '2027-01-10', 100, true`])
      await tx.query(`${sql} FROM contracts.contract c WHERE c.club_id = $1 ORDER BY c.player_id LIMIT 1`, [game.club]);
    await tx.query(`INSERT INTO transfers.listing (universe_id, club_id, player_id, made_on, listed) SELECT c.universe_id, c.club_id, c.player_id, '2027-01-10', true FROM contracts.contract c WHERE c.club_id = $1 ORDER BY c.player_id LIMIT 1`, [game.club]);
    await tx.query(`INSERT INTO staff.crew_term (universe_id, club_id, job, name, level, period, wage_cents_month) VALUES ($1,$2,'physio','Pessoa de Teste',3,'[2027-01-11,2027-03-01)',500000)`, [u, game.club]);
    const at = { universeId: u, teamId: game.team, clubId: game.club, playerId: best[0]!.playerId, day: '2027-01-10' };
    await tx.query(`INSERT INTO academy.athlete_plan (universe_id, team_id, player_id, starts_on, load, focus) VALUES ($1,$2,$3,$4::date + 1,'extra','physical')`, [u, at.teamId, at.playerId, at.day]);
    await tx.query(`INSERT INTO academy.ceiling_gain (universe_id, player_id, points) SELECT universe_id, player_id, 1.5 FROM academy.growth_profile WHERE universe_id = $1 AND player_id = $2
      ON CONFLICT (player_id) DO NOTHING`, [u, at.playerId]);
    await tx.query(`INSERT INTO academy.potential_watch VALUES ($1,$2,$3,$4,$4::date + 91,300000)`, [u, at.clubId, at.playerId, at.day]);
    await tx.query(`INSERT INTO academy.potential_watch_standing VALUES ($1,$2,$3,true,$4::date)`, [u, at.clubId, at.playerId, at.day]);
    await tx.query(`INSERT INTO academy.drill VALUES ($2,$1,$3,$4,'freeKick',60)`, [u, at.teamId, at.playerId, at.day]);
    await tx.query('INSERT INTO academy.set_piece (universe_id, player_id, free_kick) VALUES ($1,$2,500000)', [u, at.playerId]);
    await tx.query(`INSERT INTO squad.role_promise (universe_id, club_id, player_id, made_on, role, own_role) VALUES ($1,$2,$3,$4,'key','regular')`, [u, at.clubId, at.playerId, at.day]);
    await tx.query(`INSERT INTO squad.unrest (universe_id, club_id, player_id, week, heat, stage, causes) VALUES ($1,$2,$3,'2027-01-04',80,'wants_out','{offer,wage}')`, [u, at.clubId, at.playerId]);
    await tx.query(`INSERT INTO squad.exit_promise (universe_id, club_id, player_id, made_on, until) VALUES ($1,$2,$3,$4,'2027-05-10')`, [u, at.clubId, at.playerId, at.day]);
    await tx.query(`INSERT INTO squad.raise_promise (universe_id, club_id, player_id, made_on, until, wage_cents_month) VALUES ($1,$2,$3,$4,'2027-05-10',500000)`, [u, at.clubId, at.playerId, at.day]);
    await tx.query(`INSERT INTO squad.sideline (universe_id, club_id, player_id, period) VALUES ($1,$2,$3,'[2027-01-11,2027-01-13)')`, [u, at.clubId, at.playerId]);
    await tx.query(`WITH q AS (INSERT INTO squad.quarrel (universe_id, club_id, player_id, other_id, happened_on) VALUES ($1,$2,$3,$4,$5) RETURNING *)
      INSERT INTO squad.quarrel_ruling (quarrel_id, ruled_on, kind, blamed_id, fine_cents) SELECT id, happened_on, 'fine', player_id, 5000 FROM q`, [u, at.clubId, at.playerId, best[1]!.playerId, at.day]);
    await tx.query(`INSERT INTO squad.outburst (universe_id, club_id, player_id, happened_on, kind) VALUES ($1,$2,$3,$4,'slack')`, [u, at.clubId, at.playerId, at.day]);
    await tx.query(`WITH r AS (INSERT INTO squad.raise_request (universe_id, club_id, player_id, made_on, reason, wage_cents_month) VALUES ($1,$2,$3,$4,'valued',200000) RETURNING *)
      INSERT INTO squad.raise_answer (request_id, answered_on, accepted) SELECT id, made_on, false FROM r`, [u, at.clubId, at.playerId, at.day]);
    await tx.query(`INSERT INTO squad.captain (universe_id, team_id, player_id, named_on) VALUES ($1,$2,$3,$4)`, [u, at.teamId, at.playerId, at.day]);
    await tx.query(`INSERT INTO squad.mentor (universe_id, team_id, player_id, mentor_id, chosen_on) VALUES ($1,$2,$3,$4,$5)`, [u, at.teamId, at.playerId, best[1]!.playerId, at.day]);
    await tx.query(`INSERT INTO squad.talk (universe_id, team_id, player_id, talked_on, topic, reaction, reason, effect) VALUES ($1,$2,$3,$4,'praise','good','fits',8)`, [u, at.teamId, at.playerId, at.day]);
    await tx.query(`INSERT INTO squad.meeting (universe_id, team_id, held_on, tone, reaction, effect) VALUES ($1,$2,$3,'support','good',10)`, [u, at.teamId, at.day]);
    await tx.query(`INSERT INTO squad.assistant_care (universe_id, team_id) VALUES ($1,$2)`, [u, at.teamId]);
    await tx.query(`INSERT INTO matches.helper_off (universe_id, team_id) VALUES ($1,$2)`, [u, at.teamId]);
    await tx.query(`INSERT INTO matches.kept_player (universe_id, team_id, player_id) SELECT $1, $2, player_id FROM academy.squad_member WHERE team_id = $2 LIMIT 1`, [u, at.teamId]);
    await savePreferred(tx, { teamId: game.team, universeId: u, version: 0, playerIds: best.map((c) => c.playerId), orders: { formation: '4-3-3', line: null, width: null, intensity: null }, userId: home });
  });
  await db.query(`INSERT INTO transfers.country_window VALUES ($1,$2,'preseason','01-04','02-10')`, [u, country]);
  await db.query(`INSERT INTO academy.training_session (team_id, world_day, focus, intensity) VALUES ($1,'2027-01-12','passe',60)`, [game.team]);
  await db.query(`INSERT INTO calendar.fixture (universe_id, home_team_id, away_team_id, world_day) SELECT $1, min(id), max(id), '2027-01-15' FROM clubs.team WHERE universe_id = $1 AND category = 'men_first'`, [u]);
  await db.query(`WITH t AS (INSERT INTO clubs.team (universe_id, country_id, category) VALUES ($1,$2,'men_first') RETURNING *)
    INSERT INTO academy.call_up (universe_id, team_id, player_id, period) SELECT $1, t.id, (SELECT min(id) FROM players.player WHERE country_id = $2 AND gender = 'men'), '[2027-03-22,2027-03-31)' FROM t`, [u, country]);
  await db.query(`UPDATE clubs.club SET region = 'SP', founded_on = make_date(founded_year, 5, 1), history = 'História de teste.', history_source = 'https://exemplo.test/' WHERE id = $1`, [game.club]);
  await db.query(`INSERT INTO staff.idol (universe_id, club_id, name, line, from_year, to_year, deceased, content_origin) VALUES ($1,$2,'Ídolo de Teste','GK',1980,1990,true,'procedural')`, [u, game.club]);
  await db.query(`WITH i AS (INSERT INTO staff.idol (universe_id, club_id, name, line, deceased, content_origin) VALUES ($1,$2,'Ídola em Cargo','MF',false,'procedural') RETURNING *)
    INSERT INTO staff.post_term (universe_id, club_id, idol_id, idol_name, post, period, wage_cents_month, content_origin) SELECT universe_id, club_id, id, name, 'ambassador', '[2027-01-11,2027-05-01)', 300000, content_origin FROM i`, [u, game.club]);
  // Uma peneira com um garoto assinado.
  await inTx(db, (tx) => postTransaction(tx, { clubId: game.club, worldDay: '2027-01-10', description: 'aporte', idempotencyKey: 'aporte-peneira', entries: [{ account: 'cash', cents: 10_000_000_000n }, { account: 'equity', cents: -10_000_000_000n }] }));
  const { tryout } = await holdTryout(db, home, game.club, { focus: 'any', costCents: (await clubTryouts(db, home, game.club)).costCents });
  await signCandidate(db, home, game.club, tryout.id, 1);
  const ground = (await academyOf(db, home, game.club)).ground!;
  await buildPitch(db, home, game.club, { pitches: ground.pitches, costCents: ground.next!.costCents });
  // Um atleta emprestado, com salário acima do que o outro clube paga: o dono cobre a diferença.
  for (const c of (await clubContracts(db, home, game.club)).contracts.filter((x) => x.player.age >= 18 && !x.injured)) {
    if (!(await loanOptions(db, home, game.club, c.player.id)).clubs.length) continue;
    await db.query('UPDATE contracts.contract SET wage_cents_month = 9000000 WHERE id = $1', [c.contractId]);
    // O clube que paga a diferença: com a escalação que prefere quem tem promessa, o primeiro host pode pagar o salário inteiro.
    const host = (await loanOptions(db, home, game.club, c.player.id)).clubs.find((h) => h.subsidyCents !== '0') ?? (await loanOptions(db, home, game.club, c.player.id)).clubs[0]!;
    assert.notEqual(host.subsidyCents, '0');
    await lend(db, home, game.club, c.player.id, { contractId: c.contractId, hostClubId: host.club.id, subsidyCents: host.subsidyCents });
    break;
  }
  await runTo(db, u, '2027-01-15');
  await advanceDay(db, u, { checkpoint: async (p) => { if (p === 'created') await db.query(`UPDATE matches.match SET status = 'void'`); } });

  await inTx(db, async (tx) => {
    const c = await lockUniverse(tx, u), m = await openMarket(tx, c, (await currentWindow(tx, u, c.day))!), p = m.squads.get(clubIds[2]!)!.filter((x) => x.category === 'men_first' && x.position !== 'GK' && !x.moved && x.age > 20).sort((a, b) => a.level - b.level)[0]!; // O mais fraco: o craque não desceria.
    const n = await propose(tx, { universeId: u, playerId: p.id, sellerClubId: p.clubId, buyerClubId: clubIds[3]!, windowCode: m.windowOf(clubIds[3]!).code, openedOn: c.day, expiresOn: c.day, toCategory: 'men_first', control: 'ai', feeCents: 100_000n, wageCentsMonth: BigInt(p.wage * 5), contractUntil: '2030-01-01' });
    assert.equal((await settle(tx, m, await advance(tx, n, c.day, { kind: 'accept', side: 'seller', control: 'ai' }))).state, 'completed');
  });

  // Um pedido de empréstimo recusado: no mundo inventado pequeno, nenhum clube menor teria lugar para os garotos dela.
  await db.query(`INSERT INTO transfers.watch (universe_id, club_id, player_id, added_on, listed, last_year, offered, guide_cents) SELECT universe_id, club_id, player_id, '2027-01-10', true, false, false, 100000000 FROM transfers.listing WHERE universe_id = $1 ORDER BY id LIMIT 1`, [u]);
  await db.query(`INSERT INTO transfers.watch_change (universe_id, club_id, player_id, day, kind, from_cents, to_cents) SELECT universe_id, club_id, player_id, '2027-01-11', 'price', 100000000, 120000000 FROM transfers.watch WHERE universe_id = $1`, [u]);
  await db.query(`INSERT INTO transfers.closed_door (universe_id, seller_club_id, buyer_club_id, negotiation_id, closed_on, reopens_on) SELECT universe_id, seller_club_id, buyer_club_id, id, '2027-01-10', '2027-02-09' FROM transfers.negotiation WHERE universe_id = $1 ORDER BY id LIMIT 1`, [u]);
  await db.query(`INSERT INTO transfers.talk (negotiation_id, universe_id, round, ask_wage_cents, ask_seasons, ask_signing_cents, floor_wage_cents, signing_cents, agent_cents, paid_transaction_id)
    SELECT negotiation_id, universe_id, 1, new_wage_cents_month, 2, 100, new_wage_cents_month, 100, 10, purchase_transaction_id FROM transfers.transfer WHERE universe_id = $1 ORDER BY negotiation_id LIMIT 1`, [u]);
  await db.query(`INSERT INTO transfers.payment_plan (negotiation_id, universe_id, installments, bonus_cents, bonus_games)
    SELECT negotiation_id, universe_id, 2, 100, 10 FROM transfers.transfer WHERE universe_id = $1 ORDER BY negotiation_id LIMIT 1`, [u]);
  await db.query(`INSERT INTO transfers.installment (universe_id, negotiation_id, player_id, payer_club_id, receiver_club_id, amount_cents, agreed_on, games)
    SELECT universe_id, negotiation_id, player_id, to_club_id, from_club_id, 100, completed_on, 10 FROM transfers.transfer WHERE universe_id = $1 ORDER BY negotiation_id LIMIT 1`, [u]);
  // Uma cláusula de revenda e um repasse dela, sobre a venda feita acima.
  await db.query(`INSERT INTO transfers.sell_on (universe_id, player_id, debtor_club_id, creditor_club_id, pct, negotiation_id, created_on) SELECT universe_id, player_id, to_club_id, from_club_id, 20, negotiation_id, completed_on FROM transfers.transfer WHERE universe_id = $1 ORDER BY negotiation_id LIMIT 1`, [u]);
  await db.query(`INSERT INTO transfers.levy (universe_id, negotiation_id, kind, payer_club_id, receiver_club_id, amount_cents, made_on, payer_transaction_id, receiver_transaction_id)
    SELECT universe_id, negotiation_id, 'sell_on', from_club_id, to_club_id, 1, completed_on, sale_transaction_id, purchase_transaction_id FROM transfers.transfer WHERE universe_id = $1 ORDER BY negotiation_id LIMIT 1`, [u]);
  await db.query(`INSERT INTO transfers.stake (universe_id, player_id, owner_club_id, holder_club_id, kind, pct, price_cents, season, made_on, owner_transaction_id, holder_transaction_id)
    SELECT universe_id, player_id, to_club_id, from_club_id, 'returned', 20, 1, season, completed_on, purchase_transaction_id, sale_transaction_id FROM transfers.transfer WHERE universe_id = $1 ORDER BY negotiation_id LIMIT 1`, [u]);
  await db.query(`INSERT INTO transfers.sell_on_closed (sell_on_id, universe_id, stake_id) SELECT s.id, s.universe_id, k.id FROM transfers.sell_on s JOIN transfers.stake k ON k.universe_id = s.universe_id WHERE s.universe_id = $1 ORDER BY s.id LIMIT 1`, [u]);
  await db.query(`INSERT INTO transfers.stake_offer (universe_id, player_id, from_club_id, to_club_id, action, pct, price_cents, made_on, expires_on)
    SELECT universe_id, player_id, from_club_id, to_club_id, 'sell', 10, 1, completed_on, completed_on FROM transfers.transfer WHERE universe_id = $1 ORDER BY negotiation_id LIMIT 1`, [u]);
  await db.query(`INSERT INTO transfers.loan_request (universe_id, player_id, owner_club_id, host_club_id, asked_on, valid_until, declined_on)
    SELECT c.universe_id, min(c.player_id), c.club_id, $2, '2027-01-13', '2027-01-19', '2027-01-14' FROM contracts.contract c WHERE c.club_id = $1 GROUP BY 1, 3`, [game.club, clubIds[2]]);
  // Uma renovação aceita e uma dispensa, pela pessoa.
  const deals = (await clubContracts(db, home, game.club)).contracts.filter((x) => x.category === 'men_first' && x.player.position !== 'GK' && x.player.age > 20 && x.player.age < 28 && !x.injured).sort((a, b) => Number(a.wageCentsMonth) - Number(b.wageCentsMonth));
  const renewed = deals.find((x) => x.endsThisSeason)!, fired = deals.find((x) => x !== renewed)!;
  const ask = await renewContract(db, home, game.club, renewed.player.id, { contractId: renewed.contractId, wageCentsMonth: '100000', seasons: 4 });
  assert.equal((await renewContract(db, home, game.club, renewed.player.id, { contractId: renewed.contractId, wageCentsMonth: ask.asks!.wageCentsMonth, seasons: ask.asks!.seasons })).outcome, 'accepted');
  await dismissPlayer(db, home, game.club, fired.player.id, { contractId: fired.contractId, severanceCents: fired.severanceCents! });

  // Na estreia, com a partida aberta: ordens das duas pessoas e um trecho desfeito.
  await runTo(db, u, game.day);
  let match = '';
  await advanceDay(db, u, { checkpoint: async (p) => {
    if (p !== 'created') return;
    match = await one(db, `SELECT m.id FROM matches.match m JOIN calendar.fixture f ON f.id = fixture_id WHERE edition_id = $1 AND world_day = $2`, [first.editionId, game.day]);
    const order = (a: number, tick: number) => submitCommand(db, { matchId: match, userId: home, side: 0, clientKey: randomUUID(), type: 1, a }, tick);
    await order(70, 500);
    const { seq } = await order(55, 2600);
    const undo = await one(db, `INSERT INTO matches.rollback (match_id, from_tick, to_tick, reason, note, actor_user_id) VALUES ($1,2700,2500,'agreement','combinado',$2) RETURNING id`, [match, away]);
    await db.query('INSERT INTO matches.command_void VALUES ($1,0,$2,$3)', [match, seq, undo]);
    await db.query(`INSERT INTO matches.control_change (match_id, side, tick, control) VALUES ($1,1,10,'autopilot')`, [match]);
  } });
  // Dois apertos: o pico do primeiro é maior que qualquer saldo de fim de dia, e só o comando original sabe disso. O segundo fica aberto.
  const debt = (day: string, key: string, cents: bigint) => inTx(db, (tx) => postTransaction(tx, { clubId: clubIds[1]!, worldDay: day, description: 'Dívida', idempotencyKey: key, entries: [{ account: 'payables', cents: -cents }, { account: 'operations', cents }] }));
  await debt('2027-02-10', 'd1', 900n);
  await debt('2027-02-10', 'd2', -700n);
  await post(db, clubIds[0]!, 'jogo:1');
  await runTo(db, u, '2028-01-02');
  await debt('2028-01-02', 'd3', 400n);
  // Um acordo aberto, com desconto: o aperto dele começou em maio.
  await inTx(db, async (tx) => {
    const clubId = clubIds[3]!, loans = -(await balance(tx, clubId, 'loans'));
    await postTransaction(tx, { clubId, worldDay: '2027-05-31', description: 'Dívida', idempotencyKey: 'd4', entries: [{ account: 'payables', cents: -9000n }, { account: 'operations', cents: 9000n }] });
    await startRecovery(tx, { universeId: u, clubId, distressSince: '2027-05-31', on: '2028-01-02', loans, arrears: 9000n, discount: 100n, total: loans + 8900n, graceMonths: 1, months: 36, interestBp: 500n });
  });
  assert.equal((await db.query(`SELECT 1 FROM competitions.edition e JOIN competitions.competition c ON c.id = e.competition_id WHERE c.format = 'staged' AND e.state = 'finished'`)).rowCount, 2);
  // O universo inventado não diz o tamanho das cidades, e sem ele não há show: um já combinado e um pedido de outro estádio.
  await db.query(`INSERT INTO infrastructure.show (universe_id, stadium_id, kind, starts_on, nights, offered_on, answer_by, fee_cents, club_id, answer, answered_on)
    SELECT h.universe_id, h.stadium_id, 'national', '2028-03-10', 2, '2028-01-01', '2028-01-15', 5000, h.club_id, 'accepted', '2028-01-02' FROM infrastructure.home h WHERE h.club_id = $1`, [clubIds[1]]);
  await db.query(`INSERT INTO infrastructure.work (universe_id, stadium_id, club_id, seats, closed_seats, cost_cents, started_on, ready_on, kind, sectors)
    SELECT h.universe_id, h.stadium_id, h.club_id, -120, 250, 500000000, '2028-01-02', '2028-06-01', 'sectors', '{"popular":100,"premium":120,"box":30}' FROM infrastructure.home h WHERE h.club_id = $1`, [clubIds[1]]);
  await db.query(`INSERT INTO infrastructure.ticket_price (universe_id, club_id, kind, percent) SELECT universe_id, club_id, 'decisive', 150 FROM infrastructure.home WHERE club_id = $1`, [clubIds[1]]);
  await db.query(`INSERT INTO infrastructure.venue_request (fixture_id, stadium_id, requested_on)
    SELECT f.id, (SELECT stadium_id FROM infrastructure.home WHERE club_id = $2), '2028-01-02' FROM calendar.fixture f JOIN clubs.team t ON t.id = f.home_team_id WHERE f.universe_id = $1 AND t.category = 'men_first' AND t.club_id <> $2 AND f.world_day > '2028-01-05' ORDER BY f.world_day, f.id LIMIT 1`, [u, clubIds[1]]);
  await db.query(`INSERT INTO infrastructure.sector_price (universe_id, club_id, sector, percent) SELECT universe_id, club_id, 'box', 130 FROM infrastructure.home WHERE club_id = $1`, [clubIds[1]]);
  // Um inquilino com a saída marcada.
  await db.query(`INSERT INTO infrastructure.tenancy_end (universe_id, club_id, stadium_id, to_stadium_id, ordered_on, ends_on)
    SELECT h.universe_id, h.club_id, h.stadium_id, (SELECT o.stadium_id FROM infrastructure.home o WHERE o.universe_id = h.universe_id AND o.stadium_id <> h.stadium_id ORDER BY o.stadium_id LIMIT 1), '2028-01-02', '2028-02-01' FROM infrastructure.home h WHERE h.club_id = $1`, [clubIds[1]]);
  await db.query(`INSERT INTO infrastructure.rent_deal (universe_id, club_id, stadium_id, permille, offer_permille, offer_by, answer_by, accepted, answered_on) SELECT universe_id, club_id, stadium_id, 300, 250, club_id, '2028-02-01', false, '2028-01-03' FROM infrastructure.home WHERE club_id = $1`, [clubIds[1]]);
  await approveStep(db, u, { version: 2, userId: home, note: 'aprovado no teste' }, [STEP]);
  return { universe: u, clubs: clubIds, human: game.club, owner: home, match };
}

test('universo que viveu um ano', async (t) => {
  const db = await freshDb(t), s = await rich(t, db), dir = folder(t);
  await t.test('vai e volta idêntico, sem pessoas, e os replays conferem', (t) => roundTrip(t, db, s, dir));
  await t.test('pasta adulterada, outro esquema e versão desconhecida são recusados, sem deixar nada', (t) => forgery(t, dir));
});

async function roundTrip(t: TestContext, db: Db, s: Awaited<ReturnType<typeof rich>>, dir: string) {
  assert.deepEqual((await checkIntegrity(db, 4)).flatMap((c) => c.problems), []);
  const m = await exportUniverse(db, s.universe, dir);
  assert.deepEqual(Object.entries(m.tables).filter(([, f]) => !f.rows).map(([n]) => n), [], 'tabela exportada sem nenhuma linha neste teste: acrescente uma em rich()');
  assert.deepEqual([m.users, m.universe], [2, { name: 'Teste', version: 2 }]);
  const file = (n: string) => readFileSync(join(dir, `${n}.jsonl`), 'utf8');
  assert.match(file('world.season_turn'), /"countryId": "1"/);
  assert.match(file('finance.distress'), /"peak_cents": 900/);

  assert.equal(statSync(dir).mode & 0o077, 0);
  assert.equal(existsSync(`${dir}.partial`), false);
  assert.deepEqual(Object.keys(m.tables).filter((n) => /^(identity|permissions|multiplayer|platform|public)\.|preferred/.test(n)), []);
  assert.doesNotMatch(readdirSync(dir).map((f) => readFileSync(join(dir, f), 'utf8')).join(''), /coach[01]/);

  // Destino com outro universo: todos os ids mudam. E o próprio banco de origem, ao lado do original.
  const other = await freshDb(t), told = await story(db, s.universe);
  await seed(other);
  await completeMatch(other, await one(other, 'SELECT id FROM matches.match'));
  for (const target of [other, db]) {
    const before = Number((await target.query('SELECT count(*) n FROM identity.app_user')).rows[0].n);
    const { universeId } = await importUniverse(target, dir, [STEP]);
    assert.notEqual(universeId, s.universe);
    assert.deepEqual(await story(target, universeId), told);
    const match = await one(target, `SELECT r.match_id id FROM matches.rollback r JOIN matches.match m ON m.id = match_id JOIN calendar.fixture f ON f.id = fixture_id WHERE universe_id = $1`, [universeId]);
    assert.notEqual(match, s.match);
    assert.deepEqual(await verifyReplay(target, match), await verifyReplay(db, s.match));
    assert.equal((await verifyReplay(target, match)).ok, true);

    // Pessoas viram contas anônimas e encerradas, sem cargo, e o clube delas chega com a IA, livre para ser assumido.
    assert.deepEqual((await checkIntegrity(target, 4)).flatMap((c) => c.problems.map((x) => `${c.name} ${x.id}`)), [], 'a importação não parece adulteração');
    assert.deepEqual(await balanceDrift(target), []);
    const users = (await target.query('SELECT handle, deleted_at FROM identity.app_user ORDER BY id')).rows.slice(before);
    assert.equal(users.length, 2);
    for (const x of users) { assert.match(x.handle, /^apagado-/); assert.ok(x.deleted_at); }
    const club = async (id: string) => one(target, 'SELECT id FROM clubs.club WHERE universe_id = $1 AND name = $2', [universeId, (await db.query('SELECT name FROM clubs.club WHERE id = $1', [id])).rows[0].name]);
    assert.equal((await target.query(`SELECT 1 FROM clubs.club WHERE universe_id = $1 AND control <> 'ai'`, [universeId])).rowCount, 0);
    assert.equal((await target.query('SELECT 1 FROM permissions.club_role r JOIN clubs.club c ON c.id = r.club_id WHERE c.universe_id = $1', [universeId])).rowCount, 0);
    const again = folder(t);
    assert.deepEqual((await exportUniverse(target, universeId, again)).tables, m.tables);
    if (target === other) {
      assert.equal(await one(db, 'SELECT control id FROM clubs.club WHERE id = $1', [s.human]), 'human', 'exportar não mexe na origem');
      // Largado o clube na origem, os dois seguem iguais: a dívida é quitada e o prêmio de 2027, já pago, não é pago de novo.
      await releaseClub(db, s.owner, s.human);
      await Promise.all([runTo(db, s.universe, '2028-02-02'), runTo(target, universeId, '2028-02-02')]);
      assert.deepEqual(await story(target, universeId), await story(db, s.universe));
    }
    const heir = await one(target, `INSERT INTO identity.app_user (handle) VALUES ('herdeiro') RETURNING id`);
    assert.equal((await claimClub(target, heir, await club(s.human))).replayed, false);

    // O mundo continua: a chave antiga não engole um lançamento novo e as travas seguem ligadas.
    assert.equal((await post(target, await club(s.clubs[0]!), 'jogo:1')).replayed, false);
    await assert.rejects(target.query(`UPDATE matches.match SET final_hash = '0' WHERE id = $1`, [match]), /closed/);
    await assert.rejects(target.query('DELETE FROM finance.entry'), /append-only/);
    await assert.rejects(target.query(`UPDATE finance.account SET balance_cents = 1`), /follows/);
    await assert.rejects(target.query(`INSERT INTO finance.distress (club_id, since, peak_cents) VALUES ($1,'2028-01-01',1)`, [await club(s.clubs[2]!)]), /follows/);
    await assert.rejects(target.query(`UPDATE world.universe SET current_day = current_day + 2 WHERE id = $1`, [universeId]), /one day at a time/);
    await assert.rejects(target.query(`UPDATE competitions.edition SET state = 'running' WHERE universe_id = $1 AND state = 'finished'`, [universeId]), /finished/);
  }
  for (const x of ['rule_set', 'table_rule']) assert.equal((await db.query(`SELECT 1 FROM competitions.${x}`)).rowCount, m.tables[`competitions.${x}`]!.rows, 'regulamento igual é reaproveitado');
}

test('importado no meio de um dia da temporada, com outros ids, o mundo conta a mesma história até o ano seguinte', async (t) => {
  fakeEngine(t);
  const [a, b] = [await freshDb(t), await freshDb(t)], config = { ...smallUniverse, countries: 1, confederations: 1 };
  const { universeId: ua } = await foundUniverse(a, config, 11), dir = folder(t);
  await foundUniverse(b, TINY, 12);
  const day = (await a.query<{ d: string }>(`SELECT min(world_day)::text d FROM calendar.fixture WHERE universe_id = $1 AND world_day > '2027-05-02'`, [ua])).rows[0]!.d;
  await runTo(a, ua, day);
  const fall = (at: string) => assert.rejects(advanceDay(a, ua, { checkpoint: (p) => { if (p === at) throw new Error('queda'); } }), /queda/);
  // Partida jogada cujo aviso não foi entregue: o aviso não viajaria, e a liga do destino nunca terminaria.
  await fall('played');
  await assert.rejects(exportUniverse(a, ua, dir), /resultado\(s\) que ainda não chegaram/);
  await fall('consumed');
  assert.equal((await a.query(`SELECT 1 FROM competitions.edition e JOIN competitions.competition c ON c.id = e.competition_id AND c.format = 'cup' WHERE e.universe_id = $1 AND e.state = 'running'`, [ua])).rowCount, 3, 'copas pela metade');
  await exportUniverse(a, ua, dir);
  const { universeId: ub } = await importUniverse(b, dir);
  assert.notEqual(ub, ua);
  assert.deepEqual(await story(b, ub), await story(a, ua));

  // Rodadas, fins de mês, títulos, prêmios, virada e a estreia da temporada nova.
  await Promise.all([runTo(a, ua, '2028-02-03'), runTo(b, ub, '2028-02-03')]);
  const told = await story(a, ua);
  assert.deepEqual(await story(b, ub), told);
  // Empate na copa pede outro jogo: descontados esses, o total é sempre o mesmo.
  assert.equal(Number(told['jogos']!.split(':')[0]) - (await a.query('SELECT 1 FROM calendar.fixture WHERE attempt = 2')).rows.length, 105);
  for (const db of [a, b]) {
    assert.deepEqual((await checkIntegrity(db, 4)).flatMap((c) => c.problems), []);
    assert.deepEqual(await balanceDrift(db), []);
  }
});

test('só a transação que cria o clube pode trazer o passado dele, e só antes do primeiro lançamento', async (t) => {
  const db = await freshDb(t), s = await seed(db);
  const attempt = (posted: boolean) => inTx(db, async (tx) => {
    const c = (await tx.query<{ id: string }>(`INSERT INTO clubs.club (universe_id, country_id, name, short_name, control, content_origin) VALUES ($1,$2,'Novo','NV','ai','procedural') RETURNING id`, [s.universe, s.country])).rows[0]!.id;
    if (posted) { await openAccounts(tx, [c]); await postTransaction(tx, { clubId: c, worldDay: '2027-01-10', description: 'x', idempotencyKey: 'x', entries: [{ account: 'cash', cents: 1n }, { account: 'equity', cents: -1n }] }); }
    await tx.query(`INSERT INTO finance.distress (club_id, since, until, peak_cents) VALUES ($1,'2026-01-01','2026-02-01',5)`, [c]);
    await assert.rejects(tx.query('SAVEPOINT a; DELETE FROM finance.distress'), /follows/);
    await tx.query('ROLLBACK TO a');
  });
  await assert.rejects(attempt(true), /follows/);
  await attempt(false);
  await assert.rejects(db.query(`INSERT INTO finance.distress (club_id, since, peak_cents) VALUES ($1,'2027-01-01',5)`, [s.clubs[0]]), /follows/);
});

test('id escondido no resumo da virada é traduzido ou recusado', async (t) => {
  const db = await freshDb(t), s = await seed(db);
  await completeMatch(db, s.match);
  await walkTo(db, s.universe, '2027-12-31');
  for (const [summary, ok] of [[{ held: [{ countryId: s.country }] }, true], [{ held: [{ countryId: '999' }] }, false], [{ champions: [{ clubId: s.clubs[0] }] }, false], [{}, true]] as const) {
    await db.query('BEGIN; ALTER TABLE world.season_turn DISABLE TRIGGER append_only; DELETE FROM world.season_turn; ALTER TABLE world.season_turn ENABLE TRIGGER append_only; COMMIT');
    await db.query(`INSERT INTO world.season_turn VALUES ($1, 2027, '2027-12-31', $2)`, [s.universe, summary]);
    if (ok) await exportUniverse(db, s.universe, folder(t)); else await assert.rejects(exportUniverse(db, s.universe, folder(t)), /season_turn tem linha/);
  }
});

test('exportação recusa partida em andamento, mistura de universos e universo inexistente', async (t) => {
  const db = await freshDb(t), s = await seed(db);
  await assert.rejects(exportUniverse(db, s.universe, folder(t)), /1 partida\(s\) em andamento/);
  await assert.rejects(exportUniverse(db, '999', folder(t)), /universo 999 não existe/);
  await completeMatch(db, s.match);
  const o = await one(db, `INSERT INTO world.universe (name, kind, current_day) VALUES ('Outro','custom','2027-01-01') RETURNING id`);
  const c = await one(db, `INSERT INTO world.country (universe_id, code, name) VALUES ($1,'X','X') RETURNING id`, [o]);
  const p = await one(db, `INSERT INTO players.player (universe_id, country_id, full_name, birth_date, gender, preferred_foot, height_cm) VALUES ($1,$2,'P','2008-01-01','men','left',170) RETURNING id`, [o, c]);
  await exportUniverse(db, s.universe, folder(t));
  await db.query(`INSERT INTO academy.potential_estimate VALUES ($1,$2,'2027-01-01',50,80,0.7)`, [p, s.clubs[0]]); // nenhuma chave do banco impede isto
  const dir = folder(t);
  for (const u of [s.universe, o]) await assert.rejects(exportUniverse(db, u, dir), /potential_estimate tem linha que aponta para outro universo/);
  assert.equal(existsSync(dir), false);
});

async function forgery(t: TestContext, dir: string) {
  const target = await freshDb(t);
  const before = await print(target), mf = join(dir, 'manifest.json'), good = readFileSync(mf, 'utf8');
  const manifest = (f: (m: any) => void) => { const m = JSON.parse(good); f(m); writeFileSync(mf, JSON.stringify(m)); };
  /** Troca o conteúdo e refaz a soma: simula quem adultera sabendo o formato. */
  const forge = async (table: string, f: (s: string) => string, error: RegExp) => {
    const file = join(dir, `${table}.jsonl`), old = readFileSync(file, 'utf8'), text = f(old);
    assert.notEqual(text, old);
    writeFileSync(file, text);
    await assert.rejects(importUniverse(target, dir, [STEP]), /exportação corrompida/);
    manifest((m) => { m.tables[table] = { rows: text.split('\n').length - 1, sha256: createHash('sha256').update(text).digest('hex') }; });
    await assert.rejects(importUniverse(target, dir, [STEP]), error);
    writeFileSync(file, old);
    writeFileSync(mf, good);
  };
  await forge('finance.entry', (x) => x.replace('-9007199254740993', '-9007199254740992'), /not balanced/);
  await forge('players.player', (x) => x.replace('2008-05-01', '1980-05-01').replace('"men"', '"women"'), /not eligible/);
  await forge('clubs.team', (x) => x.replace('"club_id": 1', '"club_id": 77'), /club_or_country/);
  await forge('world.country', (x) => x.replace('"confederation_id": 1', '"confederation_id": 77'), /divergente em: world\.country/);
  await forge('finance.account', (x) => x.replace(/"balance_cents": -?[1-9]\d*/, '"balance_cents": 7'), /divergente em: finance\.account/);
  await forge('finance.distress', (x) => x.replace('"until": null', '"until": "2028-01-02"'), /divergente em: finance\.distress/);
  await forge('transfers.transfer', (x) => x.replace('"fee_cents": 100000', '"fee_cents": 100001'), /does not follow its negotiation/);
  await forge('calendar.team_day', (x) => x.replace(/2027-0\d-\d\d/, '2027-12-24'), /divergente em: calendar\.team_day/);
  await forge('competitions.edition', (x) => x.replace(/"champion_team_id": \d+/, '"champion_team_id": 999'), /champion_iff_finished/);
  await forge('world.universe', (x) => x + x.replace('"id": 1', '"id": 2'), /exatamente um universo/);

  await assert.rejects(importUniverse(target, dir, []), /versão 2, e este código só conhece até a 1/);
  manifest((m) => { m.users = 3; });
  await assert.rejects(importUniverse(target, dir, [STEP]), /divergente em: usuários/);
  manifest((m) => { m.migrations.pop(); });
  await assert.rejects(importUniverse(target, dir, [STEP]), /outras migrações/);
  manifest((m) => { m.format = 2; });
  await assert.rejects(importUniverse(target, dir, [STEP]), /formato de exportação desconhecido/);
  assert.deepEqual(compare(before, await print(target)), []);
  writeFileSync(mf, good);
  await importUniverse(target, dir, [STEP]);
}

test('toda tabela do banco está classificada, e uma nova sem classificação é recusada', async (t) => {
  const db = await freshDb(t);
  const names = async () => (await inTx(db, universeTables)).map((x) => x.name);
  const base = await names();
  assert.ok(base.includes('matches.match'));
  // Ligada ao universo por chave estrangeira: entra sozinha.
  await db.query('CREATE TABLE world.weather (country_id bigint REFERENCES world.country, day date, rain int, PRIMARY KEY (country_id, day))');
  assert.deepEqual((await names()).filter((n) => !base.includes(n)), ['world.weather']);
  const refused = async (ddl: string, error: RegExp) => { await db.query(`DROP TABLE IF EXISTS world.x; CREATE TABLE world.x ${ddl}`); await assert.rejects(names(), error); };
  await refused('(name text)', /world\.x: tabela não classificada/);
  await refused('(universe_id bigint REFERENCES world.universe, seen_by bigint)', /world\.x\.seen_by: pode guardar uma referência/);
  await refused('(universe_id bigint REFERENCES world.universe, extra jsonb)', /world\.x\.extra: pode guardar uma referência/);
  await refused('(universe_id bigint REFERENCES world.universe, code text UNIQUE)', /é única entre universos/);
  await refused('(universe_id bigint REFERENCES world.universe, s uuid REFERENCES identity.session)', /depende de identity\.session, que não é exportada/);
});

test('volume: universo sintético com dezenas de milhares de linhas', async (t) => {
  const db = await freshDb(t), dir = folder(t), target = await freshDb(t);
  const u = await synthetic(db, 1000, 60);
  const m = await exportUniverse(db, u, dir);
  const rows = Object.values(m.tables).reduce((n, f) => n + f.rows, 0);
  assert.ok(rows > 50_000, String(rows));
  const { universeId } = await importUniverse(target, dir);
  assert.deepEqual((await exportUniverse(target, universeId, folder(t))).tables, m.tables);
});

/** Só dados de teste: atletas com evolução, contratos e lançamentos balanceados. */
export async function synthetic(db: Db, players: number, history: number): Promise<string> {
  const u = await one(db, `INSERT INTO world.universe (name, kind, current_day) VALUES ('Sintético','custom','2027-01-01') RETURNING id`);
  const c = await one(db, `INSERT INTO world.country (universe_id, code, name) VALUES ($1,'S','S') RETURNING id`, [u]);
  await db.query(`INSERT INTO clubs.club (universe_id, country_id, name, short_name, control, content_origin) SELECT $1, $2, 'Clube ' || n, 'CL', 'ai', 'procedural' FROM generate_series(1, 20) n`, [u, c]);
  await db.query(`INSERT INTO finance.account (club_id, code, kind) SELECT id, code, kind FROM clubs.club, (VALUES ('cash','asset'),('tickets','revenue')) a(code, kind) WHERE universe_id = $1`, [u]);
  await db.query(`INSERT INTO players.player (universe_id, country_id, full_name, birth_date, gender, preferred_foot, height_cm) SELECT $1, $2, 'Atleta ' || n, date '2000-01-01' + n % 3000, 'men', 'right', 160 + n % 40 FROM generate_series(1, $3::int) n`, [u, c, players]);
  await db.query(`INSERT INTO players.attribute_history SELECT id, date '2017-01-01' + n * 30, 1 + n % 99, 50, 50, 50, 50, 50, 50, 50, 50, 50, 50 FROM players.player, generate_series(1, $2::int) n WHERE universe_id = $1`, [u, history]);
  await db.query(`INSERT INTO contracts.contract (universe_id, club_id, player_id, period, wage_cents_month) SELECT $1, (SELECT min(id) FROM clubs.club WHERE universe_id = $1) + id % 20, id, daterange('2027-01-01', '2028-01-01'), 1000 * (id % 500) FROM players.player WHERE universe_id = $1`, [u]);
  await db.query(`WITH t AS (INSERT INTO finance.transaction (club_id, world_day, description, idempotency_key) SELECT id, date '2020-01-01' + n, 'x', 's' || n FROM clubs.club, generate_series(1, $2::int / 10) n WHERE universe_id = $1 RETURNING id, club_id)
    INSERT INTO finance.entry (club_id, transaction_id, account_id, amount_cents) SELECT t.club_id, t.id, a.id, CASE a.code WHEN 'cash' THEN 100 ELSE -100 END * (1 + t.id % 1000) FROM t JOIN finance.account a USING (club_id)`, [u, players]);
  return u;
}
