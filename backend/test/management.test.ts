import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { inTx, type Db } from '../src/platform/db.ts';
import { publish } from '../src/platform/events.ts';
import { runConsumers } from '../src/app/consumers.ts';
import { chosenLineups } from '../src/app/management.ts';
import { createGrowthProfiles, processDay, recordMinutes } from '../src/modules/academy/contract.ts';
import { constant } from '../src/modules/academy/growth.ts';
import { createEdition, createTableRule } from '../src/modules/competitions/contract.ts';
import { scheduleEdition } from '../src/modules/calendar/contract.ts';
import { recordAttributes } from '../src/modules/players/contract.ts';
import { start } from './api-support.ts';
import { shift } from '../src/app/world/stadiums.ts';
import { openDay } from '../src/app/world/clock.ts';
import { walkTo } from './support.ts';

const one = async (db: Db, sql: string, args: unknown[] = []): Promise<string> => (await db.query<{ id: string }>(sql, args)).rows[0]!.id;
const ROLES = ['owner', 'coach', 'sporting_director', 'finance_director', 'youth_coordinator'];

/** Um usuário por papel no clube 0; coach1 no clube 1. Elencos de 16 com contrato: o primeiro e o último são goleiros. */
async function setup(t: TestContext) {
  const x = await start(t), { db, s } = x;
  const tokens: Record<string, string> = { rival: await x.login('coach1'), nobody: await x.login('visitante') }, ids: Record<string, string> = {};
  for (const role of ROLES) {
    const token = tokens[role] = await x.login(role);
    ids[role] = (await x.call('GET', '/v1/me', { token })).body['id'];
    await db.query('INSERT INTO permissions.club_role (user_id, club_id, role) VALUES ($1,$2,$3)', [ids[role], s.clubs[0], role]);
  }
  for (const i of [0, 1]) {
    const squad = s.squads[i]!;
    await db.query(`INSERT INTO academy.squad_member (universe_id, team_id, player_id, period) SELECT $1, $2, x, '[2026-07-01,)' FROM unnest($3::bigint[]) x`, [s.universe, s.teams[i], squad]);
    await db.query(`INSERT INTO contracts.contract (universe_id, club_id, player_id, period, wage_cents_month) SELECT $1, $2, x, '[2026-07-01,2029-07-01)', 100 FROM unnest($3::bigint[]) x`, [s.universe, s.clubs[i], squad]);
    await db.query(`UPDATE players.player SET position = 'GK' WHERE id = ANY($1)`, [[squad[0], squad[15]]]);
  }
  const send = (method: string, path: string, who: string, body?: unknown) => x.call(method, path, { token: tokens[who]!, body });
  const get = (path: string, who = 'owner') => send('GET', path, who);
  const fails = async (r: ReturnType<typeof send>, status: number, code: string, fields?: string[]) => {
    const { status: got, body } = await r;
    assert.deepEqual([got, body['code'], ...(fields ? [body['fields']] : [])], [status, code, ...(fields ? [fields] : [])]);
  };
  const team = (club: number, category: string) => one(db, 'SELECT id FROM clubs.team WHERE club_id = $1 AND category = $2', [s.clubs[club], category]);
  return { ...x, tokens, ids, send, get, fails, team };
}
const pickOf = (squad: string[], version = 0, extra = {}) => ({ version, starters: squad.slice(0, 11), bench: squad.slice(11), ...extra });
const chosen = (db: Db, teams: string[], day: string) => inTx(db, (tx) => chosenLineups(tx, teams, day));

/** Espera n conexões deste banco ficarem paradas em alguma trava. */
async function blocked(db: Db, n: number): Promise<void> {
  const until = Date.now() + 5000;
  while ((await db.query(`SELECT 1 FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock'`)).rowCount !== n) {
    assert.ok(Date.now() < until, `esperava ${n} conexões paradas`);
    await new Promise((r) => setTimeout(r, 5));
  }
}

/** As cores com que o banco cria um clube sem cores informadas. */
const DEFAULT_COLOURS = { main: '#1F2937', second: '#FFFFFF' };
test('escalação: papéis, sigilo, validação e versão', async (t) => {
  const { db, s, send, get, fails, team } = await setup(t);
  const squad = s.squads[0]!, first = `/v1/teams/${s.teams[0]}/lineup`, u20 = `/v1/teams/${await team(0, 'men_u20')}/lineup`;
  assert.deepEqual((await get(first)).body, {
    teamId: s.teams[0], clubId: s.clubs[0], category: 'men_first', currentDay: '2027-01-10', canEdit: true, version: 0, starters: [], bench: [],
    orders: { formation: null, line: null, width: null, intensity: null }, updatedAt: null, updatedBy: null, deadline: null, autoSubs: true, keep: [],
  });
  for (const who of ['finance_director', 'rival', 'nobody']) await fails(get(first, who), 403, 'forbidden');
  for (const who of ['sporting_director', 'finance_director', 'youth_coordinator', 'rival', 'nobody']) await fails(send('PUT', first, who, pickOf(squad)), 403, 'forbidden');
  await fails(send('PUT', '/v1/teams/999999/lineup', 'owner', pickOf(squad)), 404, 'team_not_found');
  // Coordenador de base: edita o sub-20, não o profissional.
  assert.deepEqual([(await get(first, 'youth_coordinator')).body['canEdit'], (await get(u20, 'youth_coordinator')).body['canEdit']], [false, true]);
  await fails(send('PUT', u20, 'youth_coordinator', pickOf(squad)), 400, 'invalid_request', squad.map((_, i) => `${i < 11 ? `starters.${i}` : `bench.${i - 11}`}.not_in_squad`));
  await db.query(`INSERT INTO academy.squad_member (universe_id, team_id, player_id, period) SELECT universe_id, $1, player_id, period FROM academy.squad_member WHERE team_id = $2`, [await team(0, 'men_u20'), s.teams[0]]);
  assert.equal((await send('PUT', u20, 'youth_coordinator', pickOf(squad))).status, 200);
  await db.query(`UPDATE players.player SET birth_date = '2006-12-31' WHERE id = $1`, [squad[4]]); // faz 21 em 2027
  await fails(send('PUT', u20, 'youth_coordinator', pickOf(squad, 1)), 400, 'invalid_request', ['starters.4.over_age']);

  // A sugestão da comissão: quem vê o elenco lê, ninguém a grava por ler, e ela passa na validação como está.
  for (const who of ['rival', 'nobody']) await fails(get(`${first}/suggested`, who), 403, 'forbidden');
  assert.deepEqual((await get(`${first}/suggested`)).body['starters'], [], 'sem avaliação dos atletas não há sugestão');
  await inTx(db, (tx) => recordAttributes(tx, '2027-01-04', squad.map((playerId) => ({ playerId, values: constant(50) }))));
  const hint = (await get(`${first}/suggested`, 'coach')).body as { starters: { playerId: string; position: string }[]; bench: { playerId: string }[] };
  assert.deepEqual([hint.starters.length, hint.starters[0]!.position, hint.bench.length], [11, 'GK', 5]);
  assert.equal((await get(first)).body['version'], 0);
  assert.equal((await send('PUT', first, 'coach', { version: 0, starters: hint.starters.map((p) => p.playerId), bench: hint.bench.map((p) => p.playerId) })).status, 200);
  await db.query('DELETE FROM matches.preferred_lineup WHERE team_id = $1', [s.teams[0]]);

  // Cada regra, sozinha, recusa a escalação e diz onde e por quê.
  const swap = (i: number, id: string) => squad.map((p, k) => (k === i ? id : p));
  const refuse = (list: string[], field: string) => fails(send('PUT', first, 'coach', pickOf(list)), 400, 'invalid_request', [field]);
  await refuse(swap(3, s.squads[1]![3]!), 'starters.3.not_in_squad');
  await refuse(swap(12, squad[2]!), 'bench.1.repeated');
  await refuse([squad[1]!, squad[11]!, ...squad.slice(2, 11)], 'starters.0.not_goalkeeper');
  await refuse([...squad.slice(0, 10), squad[15]!], 'starters.10.goalkeeper_outfield');
  await db.query(`UPDATE contracts.contract SET period = '[2026-07-01,2027-01-10)' WHERE player_id = $1`, [squad[13]]);
  await refuse(squad, 'bench.2.no_contract');
  await db.query(`UPDATE contracts.contract SET period = '[2026-07-01,2027-01-11)' WHERE player_id = $1`, [squad[13]]); // hoje é o último dia
  await db.query(`UPDATE players.player SET retired_on = '2027-01-10' WHERE id = $1`, [squad[14]]);
  await refuse(squad, 'bench.3.retired');
  await db.query('UPDATE players.player SET retired_on = NULL WHERE id = $1', [squad[14]]);
  for (const bad of [{ starters: squad.slice(0, 10) }, { bench: [...squad.slice(11), ...squad.slice(1, 4)] }, { orders: { line: 101 } }, { orders: { formation: '5-5-5' } }, { orders: { substitute: 1 } }])
    await fails(send('PUT', first, 'coach', pickOf(squad, 0, bad)), 400, 'invalid_request');

  // A primeira gravação de todas também é disputada: a tabela tem duas chaves únicas, e quem perde recebe conflito, nunca defeito.
  for (let n = 0; n < 25; n++) {
    const race = await Promise.all(['owner', 'coach', 'owner', 'coach'].map((who) => send('PUT', first, who, pickOf(squad))));
    assert.deepEqual(race.map((r) => r.status).sort(), [200, 409, 409, 409]);
    await db.query('DELETE FROM matches.preferred_lineup WHERE team_id = $1', [s.teams[0]]);
  }
  // Dois administradores partem da mesma versão ao mesmo tempo: um grava, o outro é avisado.
  for (const version of [0, 1]) {
    const race = await Promise.all(['owner', 'coach', 'owner', 'coach'].map((who, i) => send('PUT', first, who, pickOf(squad, version, { orders: { line: 60 + i } }))));
    assert.deepEqual(race.map((r) => r.status).sort(), [200, 409, 409, 409]);
    assert.ok(race.every((r) => r.status === 200 || r.body['code'] === 'version_conflict'));
    const now = (await get(first)).body;
    assert.deepEqual([now['version'], now['orders'].line], [version + 1, race.find((r) => r.status === 200)!.body['orders'].line]);
  }
  const saved = (await send('PUT', first, 'coach', pickOf(squad, 2, { orders: { formation: '4-3-3', intensity: 0 } }))).body;
  assert.deepEqual(saved['starters'].map((p: { position: string }) => p.position), ['GK', 'RB', 'CB', 'CB', 'LB', 'RW', 'CM', 'CM', 'LW', 'ST', 'ST']);
  assert.deepEqual([saved['version'], saved['orders']], [3, { formation: '4-3-3', line: null, width: null, intensity: 0 }]);
  assert.deepEqual((await get(first, 'coach')).body, saved);
  assert.ok(![...saved['starters'], ...saved['bench']].some((p) => p.problem));
  // O banco recusa o que o código deixasse passar.
  await assert.rejects(db.query('DELETE FROM matches.preferred_player WHERE team_id = $1 AND slot = 5', [s.teams[0]]), /incomplete/);
  await assert.rejects(db.query('UPDATE matches.preferred_lineup SET version = 9 WHERE team_id = $1', [s.teams[0]]), /one version/);
});

test('escalação escolhida para o relógio: vagas nulas, ordens do motor e indisponíveis explicados', async (t) => {
  const { db, s, send, get } = await setup(t);
  const squad = s.squads[0]!, [a, b] = s.teams as [string, string], path = `/v1/teams/${a}/lineup`;
  assert.equal((await chosen(db, [a, b], '2027-01-10')).size, 0);
  const { body } = await send('PUT', path, 'coach', pickOf(squad, 0, { orders: { width: 70, formation: '3-5-2' } }));
  const userId = await one(db, 'SELECT updated_by id FROM matches.preferred_lineup');
  assert.deepEqual([...await chosen(db, [a, b], '2027-01-10')], [[a, { playerIds: squad.slice(0, 11), bench: squad.slice(11), orders: [{ type: 0, a: 2, b: 0 }, { type: 2, a: 70, b: 0 }], userId }]]);
  assert.equal(body['version'], 1);
  // Contrato acaba depois do dia 10; um reserva muda de equipe; o goleiro se aposenta.
  await db.query(`UPDATE contracts.contract SET period = '[2026-07-01,2027-01-11)' WHERE player_id = $1`, [squad[3]]);
  await db.query(`UPDATE academy.squad_member SET period = '[2026-07-01,2027-01-11)' WHERE player_id = $1`, [squad[12]]);
  await db.query(`UPDATE players.player SET retired_on = '2027-01-11' WHERE id = $1`, [squad[0]]);
  assert.equal((await chosen(db, [a], '2027-01-10')).get(a)!.playerIds.includes(null), false);
  const next = (await chosen(db, [a], '2027-01-11')).get(a)!;
  assert.deepEqual([next.playerIds, next.bench], [[null, squad[1], squad[2], null, ...squad.slice(4, 11)], [squad[11], ...squad.slice(13)]]);
  await walkTo(db, s.universe, '2027-01-11');
  const seen = (await get(path)).body;
  assert.deepEqual([...seen['starters'], ...seen['bench']].flatMap((p, i) => (p.problem ? [[i, p.problem]] : [])), [[0, 'retired'], [3, 'no_contract'], [12, 'not_in_squad']]);
  // Ninguém disponível: o relógio escala sozinho.
  await db.query(`UPDATE academy.squad_member SET period = '[2026-07-01,2027-01-12)' WHERE team_id = $1`, [a]);
  assert.equal((await chosen(db, [a], '2027-01-12')).size, 0);
});

test('treino: só a próxima semana, por papel, com condição e sem fatores ocultos', async (t) => {
  const { db, s, send, get, fails, team } = await setup(t);
  const path = `/v1/teams/${s.teams[0]}/training`, u20 = `/v1/teams/${await team(0, 'men_u20')}/training`, squad = s.squads[0]!;
  await inTx(db, async (tx) => {
    await createGrowthProfiles(tx, s.universe, '2027-01-04', squad.slice(0, 15).map((playerId, seed) => ({ playerId, seed, goalkeeper: false })));
    await recordMinutes(tx, s.match, [{ playerId: squad[1]!, minutes: 90 }], '2027-01-09');
    await processDay(tx, s.universe, '2027-01-09');
  });
  const plan = { weekStart: '2027-01-11', focus: 'technical', intensity: 80 };
  const before = (await get(path, 'sporting_director')).body; // 10/01/2027 é domingo
  assert.deepEqual([before['canEdit'], before['current'], before['next']], [false, { weekStart: '2027-01-04', focus: 'balanced', intensity: 50, source: 'default' }, { weekStart: '2027-01-11', focus: 'balanced', intensity: 50, source: 'default' }]);
  const condition = new Map(before['players'].map((p: { playerId: string; condition: number }) => [p.playerId, p.condition]));
  assert.deepEqual([condition.get(squad[0]!), condition.get(squad[1]!), condition.get(squad[15]!), condition.size], [0.985, 0.7, null, 16]);
  assert.deepEqual(Object.keys(before['players'][0]), ['playerId', 'name', 'condition']);
  for (const who of ['finance_director', 'rival', 'nobody']) await fails(get(path, who), 403, 'forbidden');
  for (const who of ['sporting_director', 'finance_director', 'youth_coordinator', 'rival', 'nobody']) await fails(send('PUT', path, who, plan), 403, 'forbidden');
  assert.equal((await send('PUT', u20, 'youth_coordinator', plan)).status, 200);
  for (const weekStart of ['2027-01-04', '2027-01-12', '2027-01-18']) await fails(send('PUT', path, 'coach', { ...plan, weekStart }), 400, 'invalid_request', ['weekStart']);
  await send('PUT', path, 'coach', plan);
  const after = (await send('PUT', path, 'owner', { ...plan, intensity: 90 })).body;
  assert.deepEqual([after['current'].source, after['next']], ['default', { ...plan, intensity: 90, source: 'plan' }]);
  await walkTo(db, s.universe, '2027-01-18');
  const later = (await get(path)).body;
  assert.deepEqual([later['current'].source, later['current'].intensity, later['next'].weekStart], ['inherited', 90, '2027-01-25']);
});

test('competições: posição, tabela honesta sem placar, chave da copa', async (t) => {
  const { db, s, get, fails, team } = await setup(t);
  const teams = [s.teams, [await team(0, 'men_u20'), await team(1, 'men_u20')]] as string[][];
  const rules = await one(db, `INSERT INTO competitions.rule_set (name, version, half_seconds, max_substitutions, pitch_length_m, pitch_width_m) VALUES ('r',1,60,5,105,68) RETURNING id`);
  const make = async (name: string, category: string, format: 'league' | 'cup', season: string, teamIds: string[], window: { from: string; to: string }) => {
    const competitionId = await one(db, `INSERT INTO competitions.competition (universe_id, country_id, name, category, tier, format) VALUES ($1,$2,$3,$4,$5,$6)
      ON CONFLICT (universe_id, name) DO UPDATE SET name = excluded.name RETURNING id`, [s.universe, s.country, name, category, format === 'league' ? 1 : null, format]);
    return inTx(db, async (tx) => {
      const tableRuleId = await createTableRule(tx, { name: 't', version: 1, pointsWin: 3, pointsDraw: 1, tiebreakers: ['goal_difference'], promotionSlots: 0, relegationSlots: 0 });
      const { editionId } = await createEdition(tx, { competitionId, season, ruleSetId: rules, ...(format === 'league' ? { tableRuleId } : {}), drawSeed: 7n, teamIds });
      await scheduleEdition(tx, editionId, window);
      return editionId;
    });
  };
  await make('Liga', 'men_first', 'league', '2026', teams[0]!, { from: '2027-01-11', to: '2027-01-30' }); // temporada velha: não aparece
  const league = await make('Liga', 'men_first', 'league', '2027', teams[0]!, { from: '2027-02-01', to: '2027-11-30' });
  const cup = await make('Copa', 'men_u20', 'cup', '2027', teams[1]!, { from: '2027-02-01', to: '2027-11-30' });
  const path = `/v1/clubs/${s.clubs[0]}/competitions`;
  const list = async (club = 0) => (await get(`/v1/clubs/${s.clubs[club]}/competitions`, 'nobody')).body['competitions'].map((c: any) => [c.edition.id, c.matchesWithoutScore, c.league, c.cup]);
  assert.deepEqual(await list(), [[league, 0, { position: null, played: 0, points: 0 }, null], [cup, 0, null, { round: 1, stage: null, rounds: 1, status: 'alive' }]]);

  // Partida concluída sem placar: conta à parte, e a tabela continua zerada e sem posição.
  const fixtures = (await db.query<{ id: string; home: string; edition: string }>('SELECT id, home_team_id home, edition_id edition FROM calendar.fixture WHERE edition_id = ANY($1) ORDER BY world_day, id', [[league, cup]])).rows;
  const [f1] = fixtures.filter((f) => f.edition === league), [c1] = fixtures.filter((f) => f.edition === cup);
  await db.query(`INSERT INTO matches.match (fixture_id, engine_rules_version, seed, half_seconds, max_substitutions, pitch_length_m, pitch_width_m, surface, status, final_hash, final_tick, completed_at, state_format, engine_version, engine_build)
    VALUES ($1,1,1,60,5,105,68,'dry_grass','completed','0',6000,now(),1,'0','0')`, [f1!.id]);
  const label = (i: number) => ({ teamId: s.teams[i], clubId: s.clubs[i], name: ['Atlético Farol', 'Porto Bravo'][i], shortName: `T${i}`, colours: DEFAULT_COLOURS });
  const zero = { position: null, played: 0, won: 0, drawn: 0, lost: 0, goalsFor: 0, goalsAgainst: 0, points: 0, byLot: false };
  const blank = (await get(`/v1/editions/${league}/standings`, 'nobody')).body;
  assert.deepEqual([blank['matchesWithoutScore'], blank['bracket'], blank['table']], [1, null, [{ ...zero, team: label(0) }, { ...zero, team: label(1) }]]);
  assert.deepEqual(blank['edition'], { id: league, season: '2027', seasonStartsYear: 2027, state: 'scheduled', championTeamId: null, competition: { id: blank['edition'].competition.id, name: 'Liga', format: 'league', category: 'men_first', tier: 1 } });

  const report = (id: string, score: [number, number]) => inTx(db, (tx) => publish(tx, { type: 'matches.match_completed', version: 1, source: 'test', data: { matchId: id, fixtureId: id, score } }));
  await report(f1!.id, f1!.home === s.teams[1] ? [2, 0] : [0, 2]); // o clube 1 vence
  await report(c1!.id, c1!.home === teams[1]![0] ? [1, 0] : [0, 1]); // o clube 0 é campeão da copa
  await runConsumers(db);
  assert.deepEqual(await list(), [[league, 1, { position: 2, played: 1, points: 0 }, null], [cup, 0, null, { round: 1, stage: null, rounds: 1, status: 'champion' }]]);
  assert.deepEqual((await list(1))[1][3], { round: 1, stage: null, rounds: 1, status: 'eliminated' });
  const table = (await get(`/v1/editions/${league}/standings`)).body['table'];
  assert.deepEqual(table.map((r: any) => [r.position, r.team.teamId, r.goalsFor, r.points]), [[1, s.teams[1], 2, 3], [2, s.teams[0], 0, 0]]);
  const tree = (await get(`/v1/editions/${cup}/standings`)).body;
  assert.deepEqual([tree['table'], tree['bracket'].length, tree['bracket'][0].winnerTeamId, tree['bracket'][0].decidedBy, tree['edition'].championTeamId], [null, 1, teams[1]![0], 'match', teams[1]![0]]);
  assert.deepEqual([blank['rounds'], tree['rounds'], tree['bracket'][0].games], [null, 1, [{ fixtureId: c1!.id, day: '2027-02-01', homeTeamId: c1!.home, match: null }]]);
  assert.deepEqual((await get(`/v1/universes/${s.universe}/clubs`)).body['clubs'][0].division, { competitionId: blank['edition'].competition.id, name: 'Liga', tier: 1 });
  await fails(get('/v1/editions/999999/standings'), 404, 'edition_not_found');
  await fails(get('/v1/clubs/999999/competitions'), 404, 'club_not_found');
});

test('perfil do atleta: cada clube vê só o que é seu', async (t) => {
  const { db, s, get, fails } = await setup(t);
  const id = s.squads[0]![1]!, path = `/v1/players/${id}`;
  await inTx(db, async (tx) => {
    for (const [day, v] of [['2026-12-01', 40], ['2027-01-04', 41], ['2027-01-11', 99]] as const) await recordAttributes(tx, day, [{ playerId: id, values: constant(v) }]);
    await createGrowthProfiles(tx, s.universe, '2027-01-04', [{ playerId: id, seed: 5, goalkeeper: false }]);
    await recordMinutes(tx, '1', [{ playerId: id, minutes: 90 }], '2026-12-31');
    await recordMinutes(tx, '2', [{ playerId: id, minutes: 70 }], '2027-01-01');
    await recordMinutes(tx, '3', [{ playerId: id, minutes: 0 }], '2027-01-05');
  });
  await db.query(`INSERT INTO academy.potential_estimate (player_id, club_id, estimated_on, low, high, confidence) VALUES ($1,$2,'2027-01-01',60,70,0.5), ($1,$2,'2026-12-01',55,75,0.4), ($1,$2,'2027-02-01',1,2,0.4), ($1,$3,'2027-01-02',10,20,0.3)`, [id, s.clubs[0], s.clubs[1]]);
  // A observação paga é do clube que comprou: quem não tem permissão vê o preço e nada do que ela revelou.
  const { attributeHistory, potentialEstimates, injuries, marketValueCents, watch, ...common } = (await get(path, 'coach')).body;
  assert.deepEqual([watch.blocked, watch.low, watch.high], ['permission', null, null]);
  // A régua de mercado segue o mesmo sigilo: só quem vê o elenco do atleta.
  assert.match(marketValueCents, /^[1-9]\d*$/);
  assert.deepEqual(common, {
    id, name: 'Jogador 0-1', position: 'CM', realPlayer: false, estimated: [], secondaryPositions: [], birthDate: '2008-05-01', age: 18, preferredFoot: 'right', heightCm: 178, retired: false, career: null, careerEstimate: null,
    country: { id: s.country, code: 'AUR', name: 'Aurora' }, universeId: s.universe, currentDay: '2027-01-10',
    club: { id: s.clubs[0], name: 'Atlético Farol', shortName: 'T0', colours: DEFAULT_COLOURS }, team: { id: s.teams[0], category: 'men_first' }, season: { year: 2027, matches: 1, minutes: 70 },
    // A formação é pública: o clube onde o mundo o registrou, e o atual não paga a si mesmo.
    formation: [{ clubId: s.clubs[0], name: 'Atlético Farol', fromAge: 18, toAge: 18, fromSource: false, current: true, abroadPct: .5, homePct: null }],
    // À venda é informação de mercado, pública como a busca de transferências: vale para todos.
    listed: false, listedWhy: null,
    pass: { clubId: s.clubs[0], name: 'Atlético Farol', pct: 100, others: [] },
    // Sem observação, o dono vê o ritmo do próprio garoto pela faixa pública; o auge é a faixa da posição, igual para todos.
    growth: { pace: common.growth.pace, paceSpread: common.growth.paceSpread, peakFrom: 28, peakTo: 30 },
  });
  // Sigilo do ritmo: sem observação, quem não é dono não sabe o ritmo; o auge é o mesmo para quem joga na posição.
  // Dono do garoto (na academia) vê o ritmo pela faixa pública de 15; quem não é dono veria 'unknown' (coberto pelo teste de observação).
  assert.deepEqual([['normal', 'prodigy', 'late'].includes(common.growth.pace), common.growth.paceSpread], [true, 15]);
  assert.deepEqual(injuries, []);
  assert.deepEqual(attributeHistory.map((a: any) => [a.effectiveOn, a.pace]), [['2027-01-04', 41], ['2026-12-01', 40]]);
  assert.deepEqual(potentialEstimates.map((e: any) => [e.clubId, e.estimatedOn, e.low, e.high]), [[s.clubs[0], '2027-01-01', 60, 70], [s.clubs[0], '2026-12-01', 55, 75]]);
  const rival = (await get(path, 'rival')).body;
  assert.deepEqual([rival['marketValueCents'], rival['attributeHistory'], rival['potentialEstimates'].map((e: any) => [e.clubId, e.low])], [null, null, [[s.clubs[1], 10]]]);
  for (const who of ['nobody', 'finance_director']) { const { watch: w, ...rest } = (await get(path, who)).body; assert.deepEqual(rest, { ...common, growth: { pace: 'unknown', paceSpread: null, peakFrom: 28, peakTo: 30 }, attributeHistory: null, potentialEstimates: [], injuries: null, marketValueCents: null }); assert.equal(w?.low ?? null, null); }
  // Trocou de clube: o antigo deixa de ver os atributos.
  await db.query(`UPDATE contracts.contract SET period = '[2026-07-01,2027-01-10)' WHERE player_id = $1`, [id]);
  await db.query(`INSERT INTO contracts.contract (universe_id, club_id, player_id, period, wage_cents_month) VALUES ($1,$2,$3,'[2027-01-10,2028-01-01)',1)`, [s.universe, s.clubs[1], id]);
  assert.deepEqual([(await get(path, 'coach')).body['attributeHistory'], (await get(path, 'rival')).body['attributeHistory'].length, (await get(path)).body['team']], [null, 2, null]);
  await fails(get('/v1/players/999999'), 404, 'player_not_found');
});

test('assumir e devolver clube: corrida, um por universo, auditoria', async (t) => {
  const { db, s, send, get, fails, tokens, login } = await setup(t);
  const club = (u: string, c: string, name: string) => one(db, `INSERT INTO clubs.club (universe_id, country_id, name, short_name, control, content_origin, reputation) VALUES ($1,$2,$3,'NN','ai','procedural',30) RETURNING id`, [u, c, name]);
  const free = await club(s.universe, s.country, 'Livre'), other = await club(s.universe, s.country, 'Outro');
  const team = await one(db, `INSERT INTO clubs.team (universe_id, club_id, category) VALUES ($1,$2,'men_first') RETURNING id`, [s.universe, free]);
  const custom = await one(db, `INSERT INTO world.universe (name, kind, current_day) VALUES ('Particular','custom','2027-01-01') RETURNING id`);
  const land = await one(db, `INSERT INTO world.country (universe_id, code, name) VALUES ($1,'X','X') RETURNING id`, [custom]);
  const priv = await club(custom, land, 'Particular');
  const users = ['u1', 'u2', 'u3', 'u4'];
  for (const u of users) tokens[u] = await login(u);
  const claim = (who: string, id: string) => send('POST', `/v1/clubs/${id}/claim`, who);
  const audits = async () => (await db.query<{ action: string; n: number }>(`SELECT action, count(*)::int n FROM platform.audit WHERE action LIKE 'clubs.%' GROUP BY 1 ORDER BY 1`)).rows.map((r) => [r.action, r.n]);
  const control = async (id: string) => (await get(`/v1/clubs/${id}`)).body['control'];

  // Quatro pessoas querem o mesmo clube.
  // A linha presa segura todas até as quatro estarem no meio do pedido.
  const hold = await db.connect();
  await hold.query('BEGIN'); await hold.query('SELECT 1 FROM clubs.club WHERE id = $1 FOR UPDATE', [free]);
  const pending = users.map((u) => claim(u, free));
  await blocked(db, 4).finally(async () => { await hold.query('COMMIT'); hold.release(); });
  const race = await Promise.all(pending);
  assert.deepEqual(race.map((r) => r.body['code'] ?? 'ok').sort(), ['club_taken', 'club_taken', 'club_taken', 'ok']);
  const winner = users[race.findIndex((r) => r.status === 200)]!, [loser] = users.filter((u) => u !== winner);
  assert.deepEqual((await claim(winner, free)).body, { clubId: free, replayed: true });
  assert.deepEqual([await control(free), await audits()], ['human', [['clubs.claim', 1]]]);
  assert.deepEqual((await get('/v1/me/clubs', winner)).body['clubs'].map((c: any) => [c.id, c.roles]), [[free, ['owner']]]);
  await fails(claim(winner, other), 409, 'already_has_club');
  await fails(claim('coach', other), 409, 'already_has_club'); // já trabalha em um clube deste universo
  await fails(claim(loser!, priv), 404, 'club_not_found');
  await fails(claim(loser!, '999999'), 404, 'club_not_found');
  await assert.rejects(db.query(`INSERT INTO permissions.club_role (user_id, club_id, role) VALUES ($1,$2,'owner')`, [s.users[1], free]), /one_owner_per_club/);
  await assert.rejects(db.query(`INSERT INTO permissions.club_role (user_id, club_id, role) SELECT user_id, $2, 'owner' FROM permissions.club_role WHERE club_id = $1`, [free, other]), /one_owned_club_per_universe/);

  // Devolver: só o dono; os demais papéis e a escalação saem juntos.
  const helper = await one(db, `INSERT INTO identity.app_user (handle) VALUES ('ajudante') RETURNING id`);
  await db.query(`INSERT INTO permissions.club_role (user_id, club_id, role) VALUES ($1,$2,'coach')`, [helper, free]);
  await inTx(db, async (tx) => {
    await tx.query('INSERT INTO matches.preferred_lineup (team_id, universe_id, version, updated_by) VALUES ($1,$2,1,$3)', [team, s.universe, s.users[1]]);
    await tx.query('INSERT INTO matches.preferred_player SELECT $1, $2, n - 1, p FROM unnest($3::bigint[]) WITH ORDINALITY x (p, n)', [team, s.universe, s.squads[1]!.slice(0, 11)]);
  });
  for (const who of ['rival', 'owner', loser!]) await fails(send('DELETE', `/v1/clubs/${free}/claim`, who), 403, 'forbidden');
  await fails(send('DELETE', '/v1/clubs/999999/claim', winner), 404, 'club_not_found');
  const back = await Promise.all([1, 2].map(() => send('DELETE', `/v1/clubs/${free}/claim`, winner)));
  assert.deepEqual(back.map((r) => r.status).sort(), [204, 403]);
  assert.deepEqual([await control(free), await audits()], ['ai', [['clubs.claim', 1], ['clubs.release', 1]]]);
  assert.equal((await db.query(`SELECT 1 FROM permissions.club_role WHERE club_id = $1 UNION ALL SELECT 1 FROM matches.preferred_lineup`, [free])).rowCount, 0);

  // A mesma pessoa tenta dois clubes ao mesmo tempo: fica com um. Apagar a conta o devolve à IA.
  const greedy = await Promise.all([free, other].map((id) => claim(loser!, id)));
  assert.deepEqual(greedy.map((r) => r.status).sort(), [200, 409]);
  const mine = [free, other][greedy.findIndex((r) => r.status === 200)]!;
  assert.equal(await control(mine), 'human');
  await send('DELETE', '/v1/me', loser!);
  await runConsumers(db);
  assert.deepEqual([await control(mine), (await db.query('SELECT 1 FROM permissions.club_role WHERE club_id = $1', [mine])).rowCount], ['ai', 0]);

  // Escolha do clube: só universos oficiais, em páginas, filtrados por país.
  assert.deepEqual((await get('/v1/universes', 'nobody')).body, { universes: [{ id: s.universe, name: 'Teste', access: 'official', currentDay: '2027-01-10', countries: [{ id: s.country, code: 'AUR', name: 'Aurora', continent: null, clubs: 4 }], pace: null }] });
  await fails(get(`/v1/universes/${custom}/clubs`), 404, 'universe_not_found');
  const all = `/v1/universes/${s.universe}/clubs`, p1 = (await get(`${all}?limit=3`)).body, p2 = (await get(`${all}?limit=3&cursor=${p1['nextCursor']}`)).body;
  assert.deepEqual([...p1['clubs'], ...p2['clubs']].map((c: any) => c.id), [...s.clubs, free, other]);
  assert.equal(p2['nextCursor'], null);
  assert.deepEqual(p1['clubs'][2], { id: free, name: 'Livre', shortName: 'NN', colours: DEFAULT_COLOURS, country: { id: s.country, code: 'AUR', name: 'Aurora' }, reputation: 30, control: 'ai', division: null });
  assert.deepEqual([(await get(`${all}?country=${s.country}`)).body['clubs'].length, (await get(`${all}?country=${land}`)).body['clubs'].length], [4, 0]);
  await fails(send('PUT', '/v1/teams/1/lineup', 'nobody', {}), 400, 'invalid_request');
  for (const [m, p] of [['POST', `/v1/clubs/${free}/claim`], ['DELETE', `/v1/clubs/${free}/claim`], ['PUT', `/v1/teams/${team}/lineup`], ['GET', '/v1/universes']] as const) assert.equal((await send(m, p, 'ghost')).status, 401);
});

test('papel perdido durante a gravação: a escalação não sobrevive à devolução', async (t) => {
  const { db, s, send, ids } = await setup(t);
  const lock = await db.connect(), key = `SELECT pg_advisory_lock(hashtextextended($1, 0))`;
  await lock.query(key, [`club-roles:${s.clubs[0]}`]);
  const release = send('DELETE', `/v1/clubs/${s.clubs[0]}/claim`, 'owner'); await blocked(db, 1);
  const save = send('PUT', `/v1/teams/${s.teams[0]}/lineup`, 'coach', pickOf(s.squads[0]!)); await blocked(db, 2).finally(async () => { await lock.query('SELECT pg_advisory_unlock_all()'); lock.release(); });
  assert.deepEqual([(await release).status, (await save).status], [204, 403]);
  assert.equal((await db.query('SELECT 1 FROM matches.preferred_lineup')).rowCount, 0);
  const { rows } = await db.query<{ detail: { removed: { userId: string; role: string }[] } }>(`SELECT detail FROM platform.audit WHERE action = 'clubs.release'`);
  assert.ok(rows[0]!.detail.removed.some((r) => r.userId === ids['coach'] && r.role === 'coach'));
});

test('comissão nas partidas: troca no clube de pessoa por padrão, poupa quem foi marcado e desliga', async (t) => {
  const { db, s, send, get } = await setup(t);
  const squad = s.squads[0]!, a = s.teams[0]!, path = `/v1/teams/${a}`;
  await db.query(`UPDATE clubs.club SET control = 'human' WHERE id = $1`, [s.clubs[0]]);
  await db.query('UPDATE world.universe SET seed = 7 WHERE id = $1 AND seed IS NULL', [s.universe]);
  const first = await get(`${path}/lineup`);
  assert.deepEqual([first.body['autoSubs'], first.body['keep']], [true, []]);
  assert.equal((await send('PUT', `${path}/match-helper`, 'rival', { auto: false })).status, 403);
  await inTx(db, (tx) => recordAttributes(tx, '2027-01-04', [...squad, ...s.squads[1]!].map((playerId) => ({ playerId, values: constant(50) }))));
  await send('PUT', `${path}/lineup`, 'coach', pickOf(squad));
  const kept = squad.slice(1, 4);
  const saved = await send('PUT', `${path}/match-helper`, 'coach', { auto: true, keep: kept });
  assert.deepEqual([saved.body['autoSubs'], [...saved.body['keep']].sort()], [true, [...kept].sort()]);
  const swaps = async (day: string) => (await db.query<{ a: number; userId: string | null }>(
    `SELECT c.a, c.user_id "userId" FROM matches.command c JOIN matches.lineup l ON l.match_id = c.match_id AND l.side = c.side AND l.roster_index = 0
     JOIN matches.match m ON m.id = c.match_id JOIN calendar.fixture f ON f.id = m.fixture_id
     WHERE c.type = 4 AND l.player_id = $1 AND f.world_day = $2 ORDER BY c.a`, [squad[0], day])).rows;
  const rules = await one(db, `INSERT INTO competitions.rule_set (name, version, half_seconds, max_substitutions, pitch_length_m, pitch_width_m) VALUES ('r',1,60,5,105,68) RETURNING id`);
  const match = async (day: string) => {
    const competitionId = await one(db, `INSERT INTO competitions.competition (universe_id, country_id, name, category, tier, format) VALUES ($1,$2,'Liga','men_first',1,'league')
      ON CONFLICT (universe_id, name) DO UPDATE SET name = excluded.name RETURNING id`, [s.universe, s.country]);
    await inTx(db, async (tx) => {
      const tableRuleId = await createTableRule(tx, { name: `t ${day}`, version: 1, pointsWin: 3, pointsDraw: 1, tiebreakers: ['goal_difference'], promotionSlots: 0, relegationSlots: 0 });
      const { editionId } = await createEdition(tx, { competitionId, season: day.slice(0, 7), ruleSetId: rules, tableRuleId, drawSeed: 7n, teamIds: [a, s.teams[1]!] });
      await scheduleEdition(tx, editionId, { from: day, to: shift(day, 14) });
    });
    const at = await one(db, 'SELECT min(f.world_day)::text id FROM calendar.fixture f WHERE f.world_day >= $1', [day]);
    await walkTo(db, s.universe, at);
    await openDay(db, s.universe);
    return at;
  };
  const planned = await swaps(await match('2027-01-11'));
  assert.ok(planned.length >= 1, 'a comissão marca trocas');
  // Sem autor (é ordem da comissão) e nunca sobre quem foi marcado nem sobre o goleiro.
  assert.ok(planned.every((c) => c.userId === null && c.a > 3), JSON.stringify(planned));
  await send('PUT', `${path}/match-helper`, 'coach', { auto: false, keep: [] });
  assert.deepEqual(await swaps(await match('2027-02-15')), []);
});
