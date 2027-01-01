import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { completeMatch, submitCommand } from '../src/modules/matches/contract.ts';
import { postTransaction } from '../src/modules/finance/contract.ts';
import { inTx, type Db } from '../src/platform/db.ts';
import { start } from './api-support.ts';

const one = async (db: Db, sql: string, args: unknown[] = []): Promise<string> => (await db.query<{ id: string }>(sql, args)).rows[0]!.id;
const ROLES = ['owner', 'coach', 'sporting_director', 'finance_director', 'youth_coordinator'];

/** Um usuário por papel no clube 0, mais coach1, que só administra o clube 1. */
async function setup(t: TestContext) {
  const x = await start(t);
  const { db, s } = x;
  const tokens: Record<string, string> = { rival: await x.login('coach1'), nobody: await x.login('visitante') };
  for (const role of ROLES) {
    const token = tokens[role] = await x.login(role);
    const me = await x.call('GET', '/v1/me', { token });
    await db.query('INSERT INTO permissions.club_role (user_id, club_id, role) VALUES ($1,$2,$3)', [me.body['id'], s.clubs[0], role]);
  }
  const get = (path: string, who = 'owner') => x.call('GET', path, { token: tokens[who]! });
  const denied = async (path: string, who: string, status: number, code: string) => {
    const r = await get(path, who);
    assert.deepEqual([r.status, r.body['code']], [status, code], `${who} ${path}`);
  };
  return { ...x, get, denied };
}

/** As cores com que o banco cria um clube sem cores informadas. */
const DEFAULT_COLOURS = { main: '#1F2937', second: '#FFFFFF' };
test('meus clubes e página do clube', async (t) => {
  const { db, s, get, denied } = await setup(t);
  const user = (await get('/v1/me', 'finance_director')).body['id'];
  // Dois clubes só em universos diferentes.
  const world2 = await one(db, `INSERT INTO world.universe (name, kind, current_day) VALUES ('Outro','official','2027-03-01') RETURNING id`);
  const land = await one(db, `INSERT INTO world.country (universe_id, code, name) VALUES ($1,'X','X') RETURNING id`, [world2]);
  const away = await one(db, `INSERT INTO clubs.club (universe_id, country_id, name, short_name, control, content_origin) VALUES ($1,$2,'Longe','LG','ai','procedural') RETURNING id`, [world2, land]);
  await db.query(`INSERT INTO permissions.club_role VALUES ($1,$2,'coach'), ($1,$3,'youth_coordinator')`, [user, s.clubs[0], away]);
  const mine = await get('/v1/me/clubs', 'finance_director');
  assert.deepEqual(mine.body, { clubs: [
    { id: s.clubs[0], name: 'Atlético Farol', shortName: 'T0', colours: DEFAULT_COLOURS, universeId: s.universe, currentDay: '2027-01-10', worldName: 'Teste', people: 7, roles: ['coach', 'finance_director'], permissions: ['academy.invest', 'contracts.view', 'finance.post', 'finance.view', 'lineup.edit', 'match.command', 'squad.view', 'stadium.manage', 'training.edit', 'transfers.view'] },
    { id: away, name: 'Longe', shortName: 'LG', colours: DEFAULT_COLOURS, universeId: world2, currentDay: '2027-03-01', worldName: 'Outro', people: 1, roles: ['youth_coordinator'], permissions: ['academy.scout', 'lineup.edit_youth', 'squad.move_youth', 'squad.view', 'training.edit_youth'] },
  ] });
  assert.deepEqual((await get('/v1/me/clubs', 'nobody')).body, { clubs: [] });

  const { teams, ...club } = (await get(`/v1/clubs/${s.clubs[1]}`, 'nobody')).body;
  assert.deepEqual(club, { id: s.clubs[1], name: 'Porto Bravo', shortName: 'T1', colours: DEFAULT_COLOURS, universeId: s.universe, currentDay: '2027-01-10', control: 'ai', manager: 'coach1', country: { id: s.country, code: 'AUR', name: 'Aurora' }, pace: null, coach: null, claimFrom: null });
  assert.deepEqual(teams.map((x: { category: string }) => x.category), ['men_first', 'men_u20', 'men_u17']);
  for (const p of ['', '/fixtures', '/finance', '/presence']) await denied(`/v1/clubs/999999${p}`, 'owner', 404, 'club_not_found');
  const seen = await get(`/v1/clubs/${s.clubs[1]}/presence`, 'rival');
  assert.deepEqual(seen.body['members'].find((m: { userId: string }) => m.userId === s.users[1]), { userId: s.users[1], handle: 'coach1', status: 'offline' });
});

test('elenco: vigência, atributos do dia e salário só para quem pode', async (t) => {
  const { db, s, get, denied } = await setup(t);
  const [a, b, gone, future] = s.squads[0]!;
  const join = (p: string | undefined, period: string) => db.query('INSERT INTO academy.squad_member (universe_id, team_id, player_id, period) VALUES ($1,$2,$3,$4)', [s.universe, s.teams[0], p, period]);
  await join(a, '[2027-01-10,)'); await join(b, '[2026-01-01,2027-01-11)'); await join(gone, '[2026-01-01,2027-01-10)'); await join(future, '[2027-01-11,)');
  await db.query(`UPDATE players.player SET birth_date = '2008-01-11' WHERE id = $1`, [a]); // faz 19 amanhã
  const attr = (day: string, v: number) => db.query('INSERT INTO players.attribute_history VALUES ($1,$2,$3,$3,$3,$3,$3,$3,$3,$3,$3,$3,$3)', [a, day, v]);
  await attr('2026-06-01', 40); await attr('2027-01-10', 41); await attr('2027-01-11', 99);
  const deal = (club: string | undefined, p: string | undefined, period: string, wage: string) => db.query('INSERT INTO contracts.contract (universe_id, club_id, player_id, period, wage_cents_month) VALUES ($1,$2,$3,$4,$5)', [s.universe, club, p, period, wage]);
  await deal(s.clubs[0], a, '[2026-01-01,2027-01-11)', '9999999999'); await deal(s.clubs[0], a, '[2027-01-11,2030-01-01)', '1');
  await deal(s.clubs[1], b, '[2026-01-01,2029-01-01)', '777'); // vínculo com outro clube não aparece

  const path = `/v1/teams/${s.teams[0]}/squad`;
  const full = await get(path);
  assert.equal(full.status, 200);
  assert.deepEqual([full.body['clubId'], full.body['category'], full.body['currentDay']], [s.clubs[0], 'men_first', '2027-01-10']);
  const v = 41;
  assert.deepEqual(full.body['players'], [
    { id: a, name: 'Jogador 0-0', birthDate: '2008-01-11', age: 18, preferredFoot: 'right', heightCm: 178, position: 'CM', secondaryPositions: [], condition: null, morale: 0, injury: null, cards: [], unregistered: [], contract: { endsOn: '2027-01-10', wageCentsMonth: '9999999999' },
      attributes: { effectiveOn: '2027-01-10', pace: v, acceleration: v, stamina: v, strength: v, passing: v, dribbling: v, finishing: v, tackling: v, positioning: v, goalkeeping: v, composure: v } },
    { id: b, name: 'Jogador 0-1', birthDate: '2008-05-01', age: 18, preferredFoot: 'right', heightCm: 178, position: 'CM', secondaryPositions: [], condition: null, morale: null, injury: null, cards: [], unregistered: [], contract: null, attributes: null },
  ]);
  assert.deepEqual((await get(path, 'sporting_director')).body, full.body);
  for (const who of ['coach', 'youth_coordinator']) assert.deepEqual((await get(path, who)).body['players'][0].contract, { endsOn: '2027-01-10', wageCentsMonth: null });
  for (const who of ['finance_director', 'rival', 'nobody']) await denied(path, who, 403, 'forbidden');
  await denied('/v1/teams/999999/squad', 'owner', 404, 'team_not_found');
});

test('jogos: ordem, filtros, páginas sem falta nem repetição', async (t) => {
  const { db, s, get } = await setup(t);
  const team = (club: number, cat: string) => one(db, 'SELECT id FROM clubs.team WHERE club_id = $1 AND category = $2', [s.clubs[club], cat]);
  const [u20, u17, rival20, rival17] = [await team(0, 'men_u20'), await team(0, 'men_u17'), await team(1, 'men_u20'), await team(1, 'men_u17')];
  const comp = await one(db, `INSERT INTO competitions.competition (universe_id, name, category) VALUES ($1,'Copa Aurora sub-20','men_u20') RETURNING id`, [s.universe]);
  const rules = await one(db, `INSERT INTO competitions.rule_set (name, version, half_seconds, max_substitutions, pitch_length_m, pitch_width_m) VALUES ('r',1,2700,5,105,68) RETURNING id`);
  const edition = await one(db, `INSERT INTO competitions.edition (universe_id, competition_id, category, season, rule_set_id) VALUES ($1,$2,'men_u20','2027',$3) RETURNING id`, [s.universe, comp, rules]);
  await db.query(`INSERT INTO competitions.entry (edition_id, universe_id, category, team_id, seed) VALUES ($1,$2,'men_u20',$3,1), ($1,$2,'men_u20',$4,2)`, [edition, s.universe, u20, rival20]);
  const play = (home: string, away: string, day: string, e: string | null = null) => one(db,
    `INSERT INTO calendar.fixture (universe_id, edition_id, category, phase, round, slot, attempt, home_team_id, away_team_id, world_day) VALUES ($1,$2,$3,$4,$5,$5,$5,$6,$7,$8) RETURNING id`,
    [s.universe, e, e && 'men_u20', e && 'league', e && 1, home, away, day]);
  const cup = await play(rival20, u20, '2027-01-05', edition);
  const inner = await play(u20, u17, '2027-01-11'); // entre equipes da casa: uma vez só
  const same = [await play(u17, rival20, '2027-01-12'), await play(rival17, u20, '2027-01-12')];
  const base = `/v1/clubs/${s.clubs[0]}/fixtures`;
  const all = await get(base, 'nobody');
  assert.equal(all.body['nextCursor'], null);
  assert.deepEqual(all.body['fixtures'].map((f: { id: string }) => f.id), [cup, s.fixture, inner, ...same]);
  const other = { clubId: s.clubs[1], name: 'Porto Bravo', shortName: 'T1', colours: DEFAULT_COLOURS };
  assert.deepEqual(all.body['fixtures'].slice(0, 2), [
    { id: cup, day: '2027-01-05', teamId: u20, category: 'men_u20', venue: 'away', opponent: other, competition: { id: comp, name: 'Copa Aurora sub-20', season: '2027', editionId: edition, format: 'league', round: 1, replay: false, stage: null, leg: 1 }, match: null },
    { id: s.fixture, day: '2027-01-10', teamId: s.teams[0], category: 'men_first', venue: 'home', opponent: other, competition: null, match: { id: s.match, status: 'live', score: null, penalties: null, kickoffAt: null } },
  ]);
  const paged: string[] = [];
  let cursor: string | null = null, pages = 0;
  do {
    const r = await get(`${base}?limit=2${cursor ? `&cursor=${cursor}` : ''}`);
    paged.push(...r.body['fixtures'].map((f: { id: string }) => f.id));
    // Um jogo novo antes do cursor não desloca as páginas seguintes.
    if (!pages++) await play(u20, rival20, '2027-01-01');
    cursor = r.body['nextCursor'];
  } while (cursor);
  assert.deepEqual([paged, pages], [[cup, s.fixture, inner, ...same], 3]);
  assert.deepEqual((await get(`${base}?from=2027-01-10&to=2027-01-10`)).body['fixtures'].map((f: { id: string }) => f.id), [s.fixture]);

  // Por equipe: o jogo entre equipes da casa aparece pelo lado de quem foi pedido.
  const only = async (team: string) => (await get(`${base}?teamId=${team}`)).body['fixtures'].map((f: any) => [f.id, f.teamId, f.venue, f.opponent.clubId]);
  assert.deepEqual(await only(u17), [[inner, u17, 'away', s.clubs[0]], [same[0], u17, 'home', s.clubs[1]]]);
  assert.deepEqual((await only(s.teams[0]!)), [[s.fixture, s.teams[0], 'home', s.clubs[1]]]);
  const p1 = (await get(`${base}?teamId=${u17}&limit=1`)).body, p2 = (await get(`${base}?teamId=${u17}&limit=1&cursor=${p1['nextCursor']}`)).body;
  assert.deepEqual([p1['fixtures'][0].id, p2['fixtures'][0].id, p2['nextCursor']], [inner, same[0], null]);
  for (const team of [rival20, '999999']) assert.equal((await get(`${base}?teamId=${team}`)).body['code'], 'team_not_found');

  for (const q of ['teamId=x', 'limit=0', 'limit=101', 'limit=1e1', 'limit=', 'cursor=2027-02-30_1', 'cursor=x', 'from=0000-01-01', 'from=2027-13-01', 'from=2027-02-01&to=2027-01-01', 'limit=1&limit=2', 'admin=1', '__proto__=1'])
    assert.deepEqual((await get(`${base}?${q}`)).body['code'], 'invalid_request', q);
  assert.equal((await get('/v1/me?x=1')).status, 400);
  assert.equal((await get(`${base}?limit=100`)).status, 200);
});

test('finanças: saldos e extrato só para quem pode, sem lançamento de outro clube', async (t) => {
  const { db, s, get, denied } = await setup(t);
  const post = (club: string, n: number, cents: bigint) => inTx(db, (tx) => postTransaction(tx, {
    clubId: club, worldDay: '2027-01-10', description: `Bilheteria ${n}`, idempotencyKey: `t${n}`, entries: [{ account: 'cash', cents }, { account: 'tickets', cents: -cents }] }));
  const ids: string[] = [];
  for (let i = 1; i <= 5; i++) ids.unshift((await post(s.clubs[0]!, i, i === 5 ? 9007199254740993n : BigInt(i))).id);
  const alien = (await post(s.clubs[1]!, 1, 500n)).id;
  const path = `/v1/clubs/${s.clubs[0]}/finance`;
  const first = await get(`${path}?limit=2`, 'finance_director');
  assert.deepEqual(first.body['accounts'], [{ code: 'cash', kind: 'asset', balanceCents: '9007199254741003' }, { code: 'tickets', kind: 'revenue', balanceCents: '-9007199254741003' }]);
  const { postedAt, ...top } = first.body['transactions'][0];
  assert.ok(Date.parse(postedAt));
  assert.deepEqual(top, { id: ids[0], code: 'other', worldDay: '2027-01-10', description: 'Bilheteria 5', entries: [{ account: 'cash', cents: '9007199254740993' }, { account: 'tickets', cents: '-9007199254740993' }] });
  const rest = await get(`${path}?cursor=${first.body['nextCursor']}`);
  assert.deepEqual([...first.body['transactions'], ...rest.body['transactions']].map((x) => x.id), ids);
  assert.equal(rest.body['nextCursor'], null);
  assert.ok(!ids.includes(alien));
  for (const who of ['coach', 'sporting_director', 'youth_coordinator', 'rival', 'nobody']) await denied(path, who, 403, 'forbidden');

  // O código sai da chave do razão, sem o prefixo de importação nem ids.
  const keys: [string, string][] = [['opening-balance', 'opening_balance'], ['gate:987654', 'gate'], ['imported:3f0c:gate:987654', 'gate'], ['prize:2027:Liga: Série A', 'prize'],
    ['month:2027-01:wages', 'wages'], ['imported:3f0c:month:2027-01:arrears', 'arrears'], ['987654', 'other'], ['match987654:x', 'other'], ['month:2027-01', 'other'], ['', 'other']];
  for (const [idempotencyKey] of keys) await inTx(db, (tx) => postTransaction(tx, { clubId: s.clubs[0]!, worldDay: '2027-01-10', description: 'x', idempotencyKey, entries: [{ account: 'cash', cents: 1n }, { account: 'tickets', cents: -1n }] }));
  const page = (await get(`${path}?limit=${keys.length}`)).body['transactions'];
  assert.deepEqual(page.map((x: { code: string }) => x.code).reverse(), keys.map(([, code]) => code));
  assert.doesNotMatch(JSON.stringify(page), /987654|3f0c|imported/);
});

test('partida: escalações para os dois lados, ordens táticas só do próprio', async (t) => {
  const { db, s, get, denied } = await setup(t);
  const order = (side: 0 | 1, a: number) => submitCommand(db, { matchId: s.match, userId: s.users[side]!, side, clientKey: randomUUID(), type: 1, a }, 100);
  await submitCommand(db, { matchId: s.match, userId: s.users[0]!, side: 0, clientKey: randomUUID(), type: 3, a: 70 }, 0); // antes do apito
  await order(0, 60); await order(1, 70); await order(1, 900); // a última é recusada pelo motor
  const path = `/v1/matches/${s.match}`;
  const live = await get(path);
  assert.deepEqual([live.body['status'], live.body['score'], live.body['events'], live.body['completedAt']], ['live', null, [], null]);
  await completeMatch(db, s.match);
  const kinds = async (who: string) => (await get(path, who)).body['events'].map((e: { type: string; side: string | null }) => [e.type, e.side]);
  const common = [['match_started', null], ['half_time', null], ['full_time', null]], play = ([k]: string[]) => !['match_started', 'half_time', 'full_time'].includes(k!) && !k!.startsWith('command_');
  const mine = await kinds('coach'), theirs = await kinds('rival');
  assert.deepEqual(mine.filter(([k]: string[]) => k!.startsWith('command_')), [['command_applied', 'home'], ['command_applied', 'home']]);
  assert.deepEqual(theirs.filter(([k]: string[]) => k!.startsWith('command_')), [['command_applied', 'away'], ['command_rejected', 'away']]);
  for (const l of [mine, theirs]) assert.deepEqual(l.filter((e: string[]) => !e[0]!.startsWith('command_') && !play(e)), common);
  assert.deepEqual(mine.filter(play), theirs.filter(play), 'os lances são os mesmos para os dois');
  const goals = (side: string) => mine.filter(([k, who]: string[]) => k === 'goal' && who === side).length;
  const m = (await get(path, 'rival')).body;
  // Dois tempos de 3.000 tiques, mais os acréscimos que o árbitro anunciou.
  const added = m['events'].filter((e: { type: string }) => e.type === 'stoppage_time').reduce((n: number, e: { detail: string }) => n + 50 * Number(/seconds=(\d+)/.exec(e.detail)![1]), 0);
  assert.deepEqual([m['status'], m['score'], m['home'].clubId, m['away'].name, m['finalTick']], ['completed', { home: goals('home'), away: goals('away') }, s.clubs[0], 'Porto Bravo', 6000 + added]);
  assert.deepEqual(m['home'].lineup.map((p: { playerId: string }) => p.playerId), s.squads[0]);
  assert.deepEqual(m['away'].lineup[3], { rosterIndex: 3, playerId: s.squads[1]![3], name: 'Jogador 1-3', heightCm: 178, rating: null }); // partida curta demais para dar nota
  // As ordens do começo aparecem só para o próprio lado; a dada durante o jogo (o 60 e o 70 aos 100 tiques) não conta.
  const own = (await get(path, 'coach')).body;
  assert.deepEqual([own['home'].orders, own['away'].orders], [{ formation: null, line: null, width: null, intensity: 70 }, null]);
  assert.deepEqual([m['home'].orders, m['away'].orders], [null, null], 'o outro lado não vê, e quem não deu ordem antes do apito tem o padrão');
  const lines = (t: { changes: { tick: number; line: number | null }[] }) => t.changes.map((c) => [c.tick > 0, c.line]);
  assert.deepEqual([lines(own['home']), lines(own['away']), lines(m['home']), lines(m['away'])], [[[true, 60]], [], [], [[true, 70]]], 'a recusada não entra');
  await denied(path, 'nobody', 403, 'forbidden');
  await denied('/v1/matches/999999', 'owner', 404, 'match_not_found');
});

test('placar do motor chega à partida e à agenda', async (t) => {
  const real = process.env['WFE_MATCH_RUNNER'];
  t.after(() => { process.env['WFE_MATCH_RUNNER'] = real; });
  process.env['WFE_MATCH_RUNNER'] = new URL('./fake-engine.mjs', import.meta.url).pathname;
  const { db, s, get } = await setup(t);
  await completeMatch(db, s.match);
  const m = (await get(`/v1/matches/${s.match}`, 'rival')).body;
  const goals = (side: string) => m['events'].filter((e: { type: string; side: string }) => e.type === 'goal' && e.side === side).length;
  assert.deepEqual(m['score'], { home: goals('home'), away: goals('away') });
  assert.deepEqual((await get(`/v1/clubs/${s.clubs[0]}/fixtures`)).body['fixtures'][0].match, { id: s.match, status: 'completed', score: m['score'], penalties: null, kickoffAt: null });
});
