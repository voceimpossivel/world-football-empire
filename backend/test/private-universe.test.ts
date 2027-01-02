import test from 'node:test';
import assert from 'node:assert/strict';
import { routes } from '../src/api/v1.ts';
import { viewer } from '../src/modules/matches/viewer.ts';
import { inTx } from '../src/platform/db.ts';
import { start } from './api-support.ts';
import { freshDb, seed } from './support.ts';
import { RULES } from './rules.ts';

const BODIES: Record<string, unknown> = {
  watchPlayer: { playerId: '1' }, putSponsorship: { plan: 'safe' },
  submitCommand: { clientKey: '7b0e2c1e-3f55-4a53-9d0e-0a4a5a0c9d11', side: 'home', type: 'set_line', value: 70 }, setMatchSpeed: { times: 2 }, attendMatch: { side: 'home' }, readyMatch: { side: 'home' }, setTimeOut: { side: 'home', on: true },
  putLineup: { version: 0, starters: Array.from({ length: 11 }, (_, i) => String(i + 1)), bench: [] }, putTraining: { weekStart: '2027-01-11', focus: 'balanced', intensity: 50 },
  appointIdol: { post: 'ambassador', idolId: '1', wageCentsMonth: '100000' }, renewContract: { contractId: '1', seasons: 1, wageCentsMonth: '100000' }, releasePlayer: { contractId: '1', severanceCents: '1' }, movePlayer: { fromTeamId: '1', toTeamId: '2' },
  setSidelined: { sidelined: true }, fineOutburst: { happenedOn: '2027-01-11', fineCents: '100' }, answerQuarrel: { kind: 'mediate' }, answerRaise: { accept: true, wageCentsMonth: '100000' }, signFreeAgent: { playerId: '1', seasons: 1, wageCentsMonth: '100000' }, listPlayer: { playerId: '1', listed: true }, offerPreContract: { playerId: '1', seasons: 1, wageCentsMonth: '100000' }, inviteMember: { userId: '1', handle: 'coach0', role: 'coach' },
  answerShow: { accept: true }, chooseVenue: { stadiumId: null }, startWork: { kind: 'expand', seats: 500, costCents: '1' }, putTicketPrices: { prices: { regional: 100, league: 100, cup: 100, continental: 100, decisive: 100 } },
  lendPlayer: { contractId: '1', hostClubId: '1', subsidyCents: '0' }, recallPlayer: { loanId: '1' }, declineLoan: { requestId: '1' }, borrowPlayer: { ownerClubId: '1', theyPayCents: '0' }, askLoan: { ownerClubId: '1' },
  putAcademyInvestment: { level: 3, costCentsMonth: '1' }, buildPitch: { pitches: 3, costCents: '1' }, openAcademy: { costCentsYear: '1' }, watchPotential: { costCents: '1' }, holdTryout: { focus: 'any', costCents: '1' }, offerFamily: { items: ['job'], costCents: '1' },
  updateWorld: { maxMembers: 3 }, putWorldReady: { to: 'day' }, putWorldSeen: {}, putWorldMemberAway: { away: true }, putPush: { endpoint: 'https://fcm.googleapis.com/x', origin: 'https://jogo.example', on: true },
  proposeRent: { percent: 20 }, answerRent: { accept: true },
  promiseRaise: { days: 30 },
  proposeTransfer: { playerId: '1', feeCents: '1', wageCentsMonth: '100000', seasons: 1 }, answerTransfer: { version: 1, action: 'accept' }, dealPlayerStake: { action: 'sell', pct: 10, priceCents: '1', club: 'x' }, answerStakeOffer: { action: 'accept' },
  putAthleteTraining: { load: 'rest', focus: null }, putAssistant: { on: true }, putMatchHelper: { auto: true }, putSquadRole: { role: 'key' }, talkToPlayer: { topic: 'praise' }, holdSquadMeeting: { tone: 'support' }, putMentor: { mentorId: '1' }, putCaptain: { playerId: '1' }, hireCrewMember: { job: 'physio', name: 'Ana Lima', wageCentsMonth: '100000' },
};
const QUERY: Record<string, string> = { searchPeople: '?handle=coach', getFreeAgents: '?position=ST', getTransferTargets: '?position=ST', getPreContractTargets: '?position=ST', quoteSectors: '?popular=20&premium=8&box=2' };

test('universo particular: para quem não tem cargo nele, toda rota responde como se nada existisse', async (t) => {
  const x = await start(t), { db, s } = x, one = async (sql: string) => String(Object.values((await db.query(sql)).rows[0]!)[0]);
  const competition = (await db.query(`INSERT INTO competitions.competition (universe_id, country_id, name, category, format) VALUES ($1,$2,'Taça','men_first','league') RETURNING id`, [s.universe, s.country])).rows[0]!.id;
  const rules = await one(`INSERT INTO competitions.rule_set (name, version, half_seconds, max_substitutions, pitch_length_m, pitch_width_m) VALUES ('r',1,2700,5,105,68) RETURNING id`);
  const edition = (await db.query(`INSERT INTO competitions.edition (universe_id, competition_id, category, season, rule_set_id) VALUES ($1,$2,'men_first','2027',$3) RETURNING id`, [s.universe, competition, rules])).rows[0]!.id;
  const real: Record<string, string> = { clubId: s.clubs[0]!, teamId: s.teams[0]!, playerId: s.squads[0]![0]!, universeId: s.universe, matchId: s.match, editionId: edition };
  const stranger = await x.login('estranho'), insider = await x.login('coach0'), GONE = '999999999';
  const ask = (name: string, ids: Record<string, string>, token: string) => { const r = routes[name as keyof typeof routes]; return x.call(r.method, r.path.replace(/\{(\w+)\}/g, (_, k: string) => ids[k] ?? (k === 'role' ? 'coach' : '1')) + (QUERY[name] ?? ''), { token, ...(r.body ? { body: BODIES[name] } : {}) }); };
  const scoped = Object.entries(routes).filter(([, r]) => /\{(clubId|teamId|playerId|universeId|matchId|editionId)\}/.test(r.path) && !r.path.startsWith('/v1/operations')).map(([n]) => n);
  assert.ok(scoped.length > 30);
  const open = await ask('getClub', real, stranger);
  assert.equal(open.status, 200, 'universo oficial é de todos');
  await db.query(`UPDATE world.universe SET kind = 'custom' WHERE id = $1`, [s.universe]);

  // Tudo menos o número do pedido, que muda sempre.
  const said = (r: Awaited<ReturnType<typeof ask>>) => { const { requestId: _, ...rest } = r.body; return `${r.status} ${JSON.stringify(rest)}`; }, seen: string[] = [];
  for (const name of scoped) {
    const ids = Object.fromEntries(Object.keys(real).map((k) => [k, GONE])), a = await ask(name, real, stranger), b = await ask(name, ids, stranger);
    assert.notEqual(a.body['code'], 'invalid_request', name);
    if (said(a) !== said(b)) seen.push(`${name}: ${said(a)} x ${said(b)}`);
  }
  assert.deepEqual(seen, []);
  for (const name of ['getClub', 'getClubFixtures', 'getClubCompetitions', 'getClubHistory', 'getClubAbout', 'getStandings', 'getPlayer', 'getUniverseClubs', 'getUniverseNews', 'getClubNews', 'getMatch']) assert.equal((await ask(name, real, insider)).status, 200, name);
  // Ao vivo e na presença, quem confere é a mesma função do replay; aqui o servidor de partida é falso.
  const [me, own] = [(await x.call('GET', '/v1/me', { token: stranger })).body['id'], s.users[0]!];
  await assert.rejects(inTx(db, (tx) => viewer(tx, s.match, me)), /match_not_found/);
  assert.deepEqual((await inTx(db, (tx) => viewer(tx, s.match, own))).mine, [true, false]);
  assert.equal(await one('SELECT count(*) FROM matches.command'), '0');
});

test('o banco só aceita partida que o motor joga', async (t) => {
  const db = await freshDb(t), s = await seed(db);
  const fixture = (await db.query('INSERT INTO calendar.fixture (universe_id, home_team_id, away_team_id, world_day) VALUES ($1,$2,$3,$4) RETURNING id', [s.universe, s.teams[0], s.teams[1], '2027-02-10'])).rows[0]!.id;
  const match = (half: number, l: number, w: number) => db.query(`INSERT INTO matches.match (fixture_id, engine_rules_version, seed, half_seconds, max_substitutions, pitch_length_m, pitch_width_m, surface) VALUES ($1,${RULES},42,$2,5,$3,$4,'dry_grass')`, [fixture, half, l, w]);
  for (const [half, l, w] of [[0, 105, 68], [3601, 105, 68], [2_000_000_000, 105, 68], [2700, 44, 68], [2700, 105, 41]] as const) await assert.rejects(match(half, l, w), { code: '23514' }, `${half} ${l} ${w}`);
  await match(3600, 45, 42);
  const rules = (await db.query<{ c: string }>(`SELECT pg_get_constraintdef(oid) c FROM pg_constraint WHERE conname = 'pitch_fits_engine'`)).rows[0]!.c;
  assert.match(rules, /45.*42.*NOT VALID/);
});
