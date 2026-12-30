import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { smallUniverse, type UniverseConfig } from '../src/app/universe/generate.ts';
import { REAL_STADIUMS, homeOf } from '../src/app/universe/stadiums.ts';
import { catalog } from '../src/app/universe/clubs/index.ts';
import { centresOf, TRAINING_CENTRES } from '../src/app/universe/training-centres.ts';
import { answerShowOffer, chooseVenue, clubStadium } from '../src/app/stadium.ts';
import { type ClubEconomy } from '../src/app/world/economy.ts';
import { foundUniverse } from '../src/app/world/found.ts';
import { attendanceAway, cityNights, expectedShows, nightFee, nightsPerYear, STADIUM } from '../src/app/world/stadium-rules.ts';
import { groundsOf, placeMatches, seekShows, shift, substitutes, takes } from '../src/app/world/stadiums.ts';
import { marketSizes } from '../src/app/world/finance.ts';
import { lockUniverse } from '../src/modules/world/contract.ts';
import { recordNews } from '../src/modules/press/contract.ts';
import { balanceDrift } from '../src/modules/finance/contract.ts';
import { inTx, type Db } from '../src/platform/db.ts';
import { AppError } from '../src/platform/errors.ts';
import { start } from './api-support.ts';
import { fakeEngine, runTo } from './world-support.ts';

const CONFIG: UniverseConfig = { ...smallUniverse, countries: 1, confederations: 1, clubsPerDivision: 4, squads: { men_first: 24, men_u20: 20, men_u17: 20 } };
const code = (c: string, ...fields: string[]) => (e: unknown) => { assert.ok(e instanceof AppError, String(e)); assert.deepEqual([e.code, e.fields], [c, fields]); return true; };

test('cadastro: ids e casas sem repetição, dono coerente com o vínculo e nada impossível', () => {
  const { stadiums, homes } = REAL_STADIUMS, at = new Map(stadiums.map((s) => [s.id, s]));
  assert.equal(at.size, stadiums.length);
  assert.equal(new Set(homes.map((h) => h.club)).size, homes.length);
  for (const s of stadiums) {
    assert.match(s.id, /^[a-z]{3}(-[a-z0-9]+)+$/);
    assert.ok(s.capacity >= 500 && s.capacity <= 90_000 && s.name === s.name.trim(), s.id);
    assert.ok(s.source === null || /^https:\/\/(pt|es|en)\.wikipedia\.org\/|^https:\/\/www\.wikidata\.org\//.test(s.source), s.id);
    assert.ok(s.people === null || s.people > 1000, s.id);
    if (s.plan) assert.ok(s.source, `${s.id}: formato sem fonte`);
  }
  for (const h of homes) {
    const s = at.get(h.stadium)!;
    assert.ok(s && s.country === h.country, h.club);
    // Só é dono quem o cadastro diz que é, e quem é dono não paga aluguel.
    assert.equal(h.tenure === 'owner', s.owner?.kind === 'club' && s.owner.name.replace(/ \([A-Z]{3}\)$/, '') === h.name, h.club);
    assert.equal(homeOf(h.country, h.name)?.club, h.club);
  }
  const ids = new Set([...new Set(REAL_STADIUMS.homes.map((h) => h.country))].flatMap((c) => catalog(c).clubs.map((x) => x.id)));
  assert.deepEqual(homes.filter((h) => !ids.has(h.club)).map((h) => h.club), []);
  const who = (id: string) => homes.filter((h) => h.stadium === id).map((h) => `${h.name}:${h.tenure}`).sort();
  assert.deepEqual(who('bra-maracana'), ['Flamengo:concession', 'Fluminense:concession']);
  assert.deepEqual(who('bra-castelao-fortaleza').length ? who('bra-castelao-fortaleza') : who('bra-castelao'), ['Ceará:tenant', 'Fortaleza:tenant']);
});

test('centros de treinamento: clube do catálogo, sem repetição, com fonte e sem número impossível', () => {
  const { centres } = TRAINING_CENTRES;
  assert.equal(new Set(centres.map((c) => `${c.club}/${c.name}`)).size, centres.length);
  const ids = new Set([...new Set(centres.map((c) => c.club.slice(0, 3).toUpperCase()))].flatMap((c) => catalog(c).clubs.map((x) => x.id)));
  for (const c of centres) {
    assert.ok(ids.has(c.club), c.club);
    assert.match(c.source, /^https:\/\/(pt|en)\.wikipedia\.org\/wiki\//);
    assert.ok(c.pitches === null || (c.pitches >= 1 && c.pitches <= 20), c.name);
    assert.ok(c.opened === null || (c.opened >= 1900 && c.opened <= 2026), c.name);
  }
  assert.deepEqual(centresOf('bra-fluminense').map((c) => c.use), ['professional', 'youth']);
});

test('regras: noites de show, aluguel e público fora de casa', () => {
  assert.equal(cityNights(null), 0);
  assert.ok(cityNights(12_000_000) > cityNights(1_000_000) && cityNights(12_000_000) < 12 * cityNights(1_000_000));
  const place = { countryId: '1', region: 'A', city: 'X', cityPeople: 1_000_000 };
  const n = nightsPerYear([{ ...place, id: 'a', capacity: 60_000 }, { ...place, id: 'b', capacity: 20_000 }, { ...place, id: 'c', capacity: 3000 }]);
  assert.deepEqual([n.get('a')! / n.get('b')!, n.has('c')], [3, false]);
  assert.ok(nightFee('international', 50_000, 1, .5) > nightFee('national', 50_000, 1, .5));
  const home: ClubEconomy = { reputation: 60, profile: 'conservative', tier: 1, capacity: 20_000, market: 1 }, gate = { home, awayReputation: 60, homeForm: null, awayForm: null, friendly: false, luck: .5 };
  assert.ok(attendanceAway(gate, 60_000, 'city') > attendanceAway(gate, 60_000, 'region') && attendanceAway(gate, 60_000, 'region') > attendanceAway(gate, 60_000, 'country'));
  assert.equal(attendanceAway(gate, 900, 'city'), 900);
  assert.equal(expectedShows(0, 60_000, 1), 0);
  assert.equal(takes({ startsOn: '2027-05-10', nights: 2 }, '2027-05-08') && takes({ startsOn: '2027-05-10', nights: 2 }, '2027-05-12'), true);
  assert.equal(takes({ startsOn: '2027-05-10', nights: 2 }, '2027-05-07') || takes({ startsOn: '2027-05-10', nights: 2 }, '2027-05-13'), false);
});

async function setup(t: TestContext) {
  fakeEngine(t);
  const x = await start(t), { db } = x, { universeId: u } = await foundUniverse(db, CONFIG, 7);
  const clubs = (await db.query<{ id: string; name: string }>('SELECT id, name FROM clubs.club WHERE universe_id = $1 ORDER BY reputation DESC, id', [u])).rows, mine = clubs[0]!.id;
  const token = await x.login('dono'), me = (await x.call('GET', '/v1/me', { token })).body['id'] as string;
  assert.equal((await x.call('POST', `/v1/clubs/${mine}/claim`, { token })).status, 200);
  return { ...x, u, clubs, mine, token, me };
}
/** Uma proposta de show para o estádio do clube, com a primeira noite no dia pedido. */
const propose = async (db: Db, club: string, day: string, answer: string | null = null): Promise<string> => (await db.query(
  `INSERT INTO infrastructure.show (universe_id, stadium_id, kind, starts_on, nights, offered_on, answer_by, fee_cents, club_id, answer, answered_on)
   SELECT h.universe_id, h.stadium_id, 'international', $2::date, 1, u.current_day, u.current_day + 5, 70000000, h.club_id, $3::text, CASE WHEN $3::text IS NOT NULL THEN u.current_day END FROM infrastructure.home h JOIN world.universe u ON u.id = h.universe_id WHERE h.club_id = $1 RETURNING id`, [club, day, answer])).rows[0].id;

test('pessoa: responde a show, o jogo muda de estádio, o aluguel sai da bilheteria e chega ao outro clube', async (t) => {
  const x = await setup(t), { db, u, me, mine, token } = x;
  const before = await clubStadium(db, me, mine), game = before.inside!.games.find((g) => !g.neutral)!;
  assert.ok(before.canManage && before.home!.tenure === 'owner' && before.home!.rentPercent === 0 && before.inside!.options.length > 0);
  const id = await propose(db, mine, game.day), wire = await x.call('GET', `/v1/clubs/${mine}/stadium`, { token });
  assert.equal(wire.status, 200);
  assert.deepEqual((await clubStadium(db, me, mine)).inside!.offers.map((o) => [o.id, o.games[0]?.fixtureId]), [[id, game.fixtureId]]);

  // Quem é de fora vê o estádio, mas não o dinheiro nem as propostas, e não responde por ele.
  const other = await x.login('outra'), stranger = (await x.call('GET', '/v1/me', { token: other })).body['id'] as string;
  const outside = await clubStadium(db, stranger, mine);
  assert.deepEqual([outside.inside, outside.canManage, outside.home!.name], [null, false, before.home!.name]);
  await assert.rejects(answerShowOffer(db, stranger, mine, id, true), code('forbidden'));
  await assert.rejects(answerShowOffer(db, me, mine, '999999', true), code('show_not_found'));

  assert.deepEqual((await x.call('POST', `/v1/clubs/${mine}/shows/${id}/answer`, { token, body: { accept: true } })).body, { answer: 'accepted', replayed: false });
  assert.equal((await answerShowOffer(db, me, mine, id, true)).replayed, true);
  await assert.rejects(answerShowOffer(db, me, mine, id, false), code('offer_closed'));
  const after = await clubStadium(db, me, mine);
  assert.deepEqual([after.inside!.offers.length, after.shows.map((s) => s.id), after.inside!.games.find((g) => g.fixtureId === game.fixtureId)!.blockedByShow], [0, [id], true]);

  await runTo(db, u, new Date(Date.parse(game.day) + 86_400_000).toISOString().slice(0, 10));
  const played = (await db.query(`SELECT v.reason, v.rent_permille rent, s.name, m.id match FROM infrastructure.venue v JOIN infrastructure.stadium s ON s.id = v.stadium_id JOIN matches.match m ON m.fixture_id = v.fixture_id WHERE v.fixture_id = $1`, [game.fixtureId])).rows[0];
  assert.deepEqual([played.reason, played.rent, played.name !== before.home!.name], ['show', STADIUM.rentPermille, true]);
  const entries = new Map((await db.query<{ key: string; club: string; cents: string }>(`SELECT split_part(t.idempotency_key, ':', 1) key, e.club_id club, e.amount_cents cents FROM finance.transaction t JOIN finance.entry e ON e.transaction_id = t.id JOIN finance.account a ON a.id = e.account_id AND a.code = 'cash' WHERE t.idempotency_key = ANY($1)`, [[`gate:${played.match}`, `rent:${played.match}`, `rented:${played.match}`, `show:${id}`]])).rows.map((r) => [r.key, r]));
  const cents = (k: string) => BigInt(entries.get(k)!.cents);
  assert.equal(cents('rent'), -(cents('gate') * BigInt(STADIUM.rentPermille) / 1000n));
  assert.equal(cents('rented'), -cents('rent'));
  assert.notEqual(entries.get('rented')!.club, mine);
  assert.equal(cents('show'), 70000000n);
  assert.deepEqual(await balanceDrift(db), []);
  const view = (await x.call('GET', `/v1/matches/${played.match}`, { token })).body as { venue: { name: string; reason: string }; attendance: number };
  assert.deepEqual([view.venue.name, view.venue.reason, view.attendance > 0], [played.name, 'show', true]);
  // O show e a mudança de estádio viram notícia, sem o valor do aluguel; e o banco recusa a de um show que não houve.
  const news = (await db.query<{ code: string; params: Record<string, unknown>; show: string | null; match: string | null }>(`SELECT code, params, show_id show, match_id "match" FROM press.news WHERE club_id = $1 AND code IN ('stadium_show', 'moved_by_show', 'moved_match') ORDER BY code`, [mine])).rows;
  assert.deepEqual(news.map((n) => [n.code, n.show, n.match, n.params['stadium']]), [['moved_by_show', null, played.match, played.name], ['stadium_show', id, null, before.home!.name]]);
  assert.ok(news.every((n) => !JSON.stringify(n.params).includes('700')));
  const forge = (day: string, count: number) => inTx(db, (tx) => recordNews(tx, u, day, [{ code: 'stadium_show', importance: 1, category: 'men_first', clubId: mine, showId: id, params: { club: 'A', stadium: 'B', count } }]));
  assert.equal(await forge(game.day, 1), 0, 'o mesmo show não vira notícia duas vezes');
  await assert.rejects(forge(new Date(Date.parse(game.day) + 86_400_000).toISOString().slice(0, 10), 1), /does not match its source/);
});

test('pessoa: leva um jogo a outro estádio, desfaz, e não toma o lugar de quem já está lá', async (t) => {
  const x = await setup(t), { db, u, me, mine, token } = x, s = await clubStadium(db, me, mine), game = s.inside!.games.find((g) => !g.neutral)!;
  // Um estádio livre: o de quem não recebe ninguém naquele dia.
  const hosts = new Set((await db.query<{ s: string }>(`SELECT h.stadium_id s FROM calendar.fixture f JOIN clubs.team t ON t.id = f.home_team_id AND t.category = 'men_first' JOIN infrastructure.home h ON h.club_id = t.club_id WHERE f.universe_id = $1 AND f.world_day = $2`, [u, game.day])).rows.map((r) => r.s));
  const free = s.inside!.options.find((o) => !hosts.has(o.id))!, taken = s.inside!.options.find((o) => hosts.has(o.id));
  if (taken) await assert.rejects(chooseVenue(db, me, mine, game.fixtureId, taken.id), code('venue_unavailable', 'other_game'));
  await assert.rejects(chooseVenue(db, me, mine, game.fixtureId, '999999'), code('stadium_not_found'));
  await assert.rejects(chooseVenue(db, me, mine, '999999', free.id), code('fixture_not_found'));
  assert.equal((await x.call('PUT', `/v1/clubs/${mine}/fixtures/${game.fixtureId}/venue`, { token, body: { stadiumId: free.id } })).status, 200);
  assert.equal((await clubStadium(db, me, mine)).inside!.games.find((g) => g.fixtureId === game.fixtureId)!.chosen!.id, free.id);
  assert.equal((await chooseVenue(db, me, mine, game.fixtureId, null)).chosen, null);
  await chooseVenue(db, me, mine, game.fixtureId, free.id);
  await runTo(db, u, new Date(Date.parse(game.day) + 86_400_000).toISOString().slice(0, 10));
  assert.deepEqual((await db.query('SELECT stadium_id::text s, reason FROM infrastructure.venue WHERE fixture_id = $1', [game.fixtureId])).rows, [{ s: free.id, reason: 'chosen' }]);
  await assert.rejects(chooseVenue(db, me, mine, game.fixtureId, null), code('venue_unavailable', 'too_late'));
});

test('mundo real: casas do cadastro, Maracanã dividido, shows só onde há cidade grande e nunca dois jogos no mesmo estádio', async (t) => {
  fakeEngine(t);
  const x = await start(t), { db } = x, { universeId: u } = await foundUniverse(db, 'real', 1);
  assert.equal((await db.query('SELECT 1 FROM infrastructure.home WHERE universe_id = $1', [u])).rowCount, (await db.query('SELECT 1 FROM clubs.club WHERE universe_id = $1 AND stadium_name IS NOT NULL', [u])).rowCount);
  const g = await inTx(db, (tx) => groundsOf(tx, u)), club = async (n: string) => (await db.query<{ id: string; r: number }>('SELECT id, reputation r FROM clubs.club WHERE universe_id = $1 AND name = $2', [u, n])).rows[0]!;
  const fla = await club('Flamengo'), flu = await club('Fluminense');
  assert.equal(g.homes.get(fla.id)!.stadiumId, g.homes.get(flu.id)!.stadiumId);
  assert.equal(g.stadiums.get(g.homes.get(fla.id)!.stadiumId)!.name, 'Maracanã');
  // Sem o Maracanã, a torcida do Flamengo cabe melhor em outro estádio da própria cidade.
  assert.deepEqual([substitutes(g, fla.id, fla.r, () => false)[0]!.stadium.name, substitutes(g, fla.id, fla.r, () => false)[0]!.distance], ['Nilton Santos', 'city']);
  // Quatro meses só do que é dos estádios: propostas de show no fim do mês e o lugar de cada jogo do dia. As partidas não são jogadas, porque aqui não
  // mudam nada e no mundo real custam minutos; o dia inteiro, com partida e bilheteria, está nos testes do mundo pequeno.
  const seats = await inTx(db, async (tx) => {
    const clock = await lockUniverse(tx, u), markets = await marketSizes(tx, u, clock.day);
    for (let i = 0; i < 120; i++) {
      const day = shift(clock.day, i);
      await placeMatches(tx, { ...clock, day });
      if (shift(day, 1).endsWith('-01')) await seekShows(tx, clock, day, markets);
    }
    return (await tx.query<{ reason: string; n: number }>('SELECT reason, count(*)::int n FROM infrastructure.venue v JOIN calendar.fixture f ON f.id = v.fixture_id WHERE f.universe_id = $1 GROUP BY 1', [u])).rows;
  });
  const by = new Map(seats.map((r) => [r.reason, r.n]));
  assert.ok(by.get('home')! > 1000 && by.get('shared')! > 0 && by.get('show')! > 0, JSON.stringify(seats));
  assert.equal((await db.query(`SELECT 1 FROM infrastructure.venue v JOIN calendar.fixture f ON f.id = v.fixture_id WHERE f.universe_id = $1 AND v.reason <> 'home' GROUP BY v.stadium_id, f.world_day HAVING count(*) > 1`, [u])).rowCount, 0);
  const shows = (await db.query<{ people: number | null; capacity: number; club: string | null; answer: string }>('SELECT s.city_people people, s.capacity, x.club_id club, x.answer FROM infrastructure.show x JOIN infrastructure.stadium s ON s.id = x.stadium_id WHERE x.universe_id = $1', [u])).rows;
  assert.ok(shows.length > 10 && shows.every((s) => s.people && s.capacity >= STADIUM.minCapacity && s.answer), String(shows.length));
});
