import { MOOD, moodCrowd, moodNew, moodOf } from '../src/app/world/mood.ts';
import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { smallUniverse, type UniverseConfig } from '../src/app/universe/generate.ts';
import { REAL_STADIUMS, homeOf } from '../src/app/universe/stadiums.ts';
import { catalog } from '../src/app/universe/clubs/index.ts';
import { centresOf, TRAINING_CENTRES } from '../src/app/universe/training-centres.ts';
import { hardPitchMatches, WORN_DAYS } from '../src/modules/infrastructure/contract.ts';
import { answerRent, clubRentNews, proposeRent, answerShowOffer, chooseTicketPrices, chooseVenue, clubStadium, endTenancy, orderWork } from '../src/app/stadium.ts';
import { aiWorks } from '../src/app/world/works.ts';
import { match } from '../src/app/reads.ts';
import { finishWorks, floodedMatches, type Sectors } from '../src/modules/infrastructure/contract.ts';
import { floodRisk, weatherOf, wetness } from '../src/app/world/weather.ts';
import { aiPercent, appealOf, decisive, crowdBySector, sectorPriceOf, sectorTakings, DEMAND, attendance, gateMoney, type Gate, referenceRevenue, gatePrice, stadiumUpkeep, ticketPrice, USUAL_SECTORS, type ClubEconomy } from '../src/app/world/economy.ts';
import { foundUniverse } from '../src/app/world/found.ts';
import { seatYear, expansion, worksLoss, affordableWork, attendanceAway, betterDrainage, biggestWork, cityNights, evolutionReturn, expectedShows, moreServices, newPitch, seatCost, nightFee, nightsPerYear, refit, seatsBySector, sectorsAllowed, STADIUM, wantedUpgrade, wantedWork, workPlan, workReturn } from '../src/app/world/stadium-rules.ts';
import { groundsOf, placeMatches, seekShows, shift, substitutes, takes } from '../src/app/world/stadiums.ts';
import { marketSizes, occasionOf } from '../src/app/world/finance.ts';
import { lockUniverse } from '../src/modules/world/contract.ts';
import { recordNews } from '../src/modules/press/contract.ts';
import { balanceDrift, postTransaction } from '../src/modules/finance/contract.ts';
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
    if (s.surface) assert.ok(s.source, `${s.id}: piso sem fonte`);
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

async function setup(t: TestContext, config = CONFIG) {
  fakeEngine(t);
  const x = await start(t), { db } = x, { universeId: u } = await foundUniverse(db, config, 7);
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
  assert.ok(BigInt((await clubStadium(db, me, mine)).inside!.offers[0]!.lostCents) > 0n, 'a proposta diz o que custa levar o jogo para outro lugar');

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

test('regras: obra custa por lugar, fecha parte da casa e só compensa onde a torcida enche', () => {
  const club = (reputation: number, capacity: number): ClubEconomy => ({ reputation, profile: 'conservative', tier: 1, capacity, market: 1 });
  assert.deepEqual(workPlan(20_000, 5000, 1, 10_000), { seats: 5000, closedSeats: 2500, days: 250, costCents: 50_000_000_000n });
  assert.deepEqual([seatCost(6000), seatCost(20_000), seatCost(40_000), seatCost(90_000)], [1200, 3000, 6000, 6000], 'arquibancada de estádio pequeno é mais barata');
  assert.equal(workPlan(20_000, 10_000, 1, 10_000).closedSeats, 3000, 'nunca mais de 15% da casa');
  assert.deepEqual([biggestWork(600, 30), biggestWork(20_000, 90), biggestWork(119_800, 100), biggestWork(9000, 30), biggestWork(40_000, 30)], [500, 10_000, 0, 3000, 0]);
  assert.ok(workReturn(club(90, 30_000), 5000, 22) > 0, 'casa cheia rende mais com mais lugares');
  assert.ok(wantedWork(club(90, 30_000), 22) === 7500, 'um quarto da casa por vez');
  assert.deepEqual([wantedWork(club(30, 12_000), 22), wantedWork(club(90, 90_000), 22)], [0, 0], 'casa maior que a torcida não paga a obra');
  // Sem o que ampliar, a IA melhora os serviços que se pagam; sem dinheiro, nada.
  assert.equal(wantedUpgrade(club(90, 90_000), 22, 3, 1e12)?.kind, 'services');
  assert.equal(wantedUpgrade(club(90, 90_000), 22, 1, 0), null);
  assert.deepEqual([aiPercent(1), aiPercent(1.19), aiPercent(1.2), aiPercent(1.6)], [100, 100, 130, 130]);
  assert.equal(wantedUpgrade({ ...club(90, 90_000), services: 3 }, 22, 1, 1e12)?.kind, 'drainage');
  // A obra bem escolhida (torcida bem maior que a casa) se paga; a mal escolhida não.
  const years = (c: ClubEconomy, seats: number) => Number(workPlan(c.capacity!, seats, 1, seatYear(c, 22)).costCents) / 100 / workReturn(c, seats, 22);
  for (const [r, n] of [[90, 30_000], [60, 12_000], [45, 6000]] as const) assert.ok(years(club(r, n), 1500) > 8 && years(club(r, n), 1500) < 12, `casa cheia ${n}: ${years(club(r, n), 1500)}`);
  for (const [r, n] of [[60, 30_000], [45, 20_000], [90, 30_000], [45, 6000]] as const) assert.ok(years(club(r, n), 1500) > 5 && years(club(r, n), 1500) < 12, `prazo de ampliar em ${n}: ${years(club(r, n), 1500)}`);
  const cost = Number(workPlan(30_000, 7500, 1, 1000).costCents);
  assert.deepEqual([affordableWork(30_000, 7500, 1, cost * 2, 1000), affordableWork(30_000, 7500, 1, cost / 2, 1000), affordableWork(30_000, 7500, 1, cost / 100, 1000), affordableWork(30_000, 7500, 1, -1, 1000)], [7500, 3700, 0, 0], 'faz a parte que o dinheiro paga');
});

test('piso: a partida é jogada no piso do estádio em que acontece, e a tela mostra qual é', async (t) => {
  const { db, u, me, mine } = await setup(t), game = (await clubStadium(db, me, mine)).inside!.games.find((g) => !g.neutral)!;
  assert.equal((await clubStadium(db, me, mine)).home!.surface, 'grass');
  await db.query(`UPDATE infrastructure.stadium SET surface = 'synthetic' WHERE id = (SELECT stadium_id FROM infrastructure.home WHERE club_id = $1)`, [mine]);
  assert.equal((await clubStadium(db, me, mine)).home!.surface, 'synthetic');
  await runTo(db, u, new Date(Date.parse(game.day) + 86_400_000).toISOString().slice(0, 10));
  const { rows } = await db.query<{ stadium: string; match: string; mine: boolean }>(`SELECT s.surface stadium, m.surface match, m.fixture_id = $2 mine FROM infrastructure.venue v JOIN infrastructure.stadium s ON s.id = v.stadium_id JOIN matches.match m ON m.fixture_id = v.fixture_id JOIN calendar.fixture f ON f.id = v.fixture_id WHERE f.universe_id = $1`, [u, game.fixtureId]);
  assert.ok(rows.some((r) => r.mine && r.match === 'synthetic') && rows.some((r) => r.match === 'dry_grass'));
  assert.ok(rows.every((r) => (r.stadium === 'synthetic') === (r.match === 'synthetic')));
  // Grama gasta por um show: o jogo nela também machuca mais, até passarem os dias de recuperação.
  const grass = (await db.query<{ id: string; stadium: string }>(`SELECT m.id, v.stadium_id stadium FROM infrastructure.venue v JOIN infrastructure.stadium s ON s.id = v.stadium_id JOIN matches.match m ON m.fixture_id = v.fixture_id JOIN calendar.fixture f ON f.id = v.fixture_id WHERE f.universe_id = $1 AND f.world_day = $2 AND s.surface = 'grass' LIMIT 1`, [u, game.day])).rows[0]!;
  const show = async (daysBefore: number) => {
    await db.query(`INSERT INTO infrastructure.show (universe_id, stadium_id, kind, starts_on, nights, offered_on, answer_by, fee_cents, answer, answered_on) VALUES ($1, $2, 'national', $3::date - $4::int, 1, '2027-01-01', '2027-01-05', 100, 'accepted', '2027-01-02')`, [u, grass.stadium, game.day, daysBefore]);
    return (await hardPitchMatches(db, u, game.day)).includes(grass.id);
  };
  // Show não se apaga (é registro): primeiro o antigo demais, depois o do último dia que ainda conta.
  assert.equal(await show(WORN_DAYS + 1), false);
  assert.equal(await show(WORN_DAYS), true);
});

test('setores: cada um tem a própria procura e o próprio preço; no jogo comum ao preço de costume nada muda', () => {
  const c = club(70, 40_000, { sectors: USUAL_SECTORS }), plain = gate(club(70, 40_000)), usual = gate(c), big: Gate = { ...usual, appeal: 1.33, homeForm: .7 };
  assert.equal(gateMoney(usual), attendance(plain) * ticketPrice(plain.home));
  const rate = (g: Gate, k: 'popular' | 'standard' | 'premium') => { const s = crowdBySector(g, attendance(g))[k]; return s.sold / s.seats; };
  assert.ok(rate(big, 'popular') > rate(usual, 'popular') && rate(big, 'premium') / rate(usual, 'premium') > rate(big, 'standard') / rate(usual, 'standard'));
  // Preço: o popular espanta mais que o camarote.
  const sold = (k: 'popular' | 'box', percent: number) => { const g = gate({ ...c, sectorPrices: { popular: 100, standard: 100, premium: 100, box: 100, [k]: percent } }); return crowdBySector(g, attendance(g))[k].sold; };
  assert.ok(sold('popular', 150) / sold('popular', 100) < sold('box', 150) / sold('box', 100));
  // Cada setor rende a sua fatia: somadas, a bilheteria do jogo.
  assert.ok(Math.abs((['popular', 'standard', 'premium', 'box'] as const).reduce((n, k) => n + sectorTakings(big, k), 0) - gateMoney(big)) <= 2);
  assert.ok(sectorPriceOf(usual, 'popular') < sectorPriceOf(usual, 'standard') && sectorPriceOf(usual, 'standard') < sectorPriceOf(usual, 'box'));
  assert.ok(attendance(gate({ ...c, city: 12_000_000 })) >= attendance(gate({ ...c, city: 100_000 })));
});

test('obra: o que se perde enquanto ela dura depende do que fecha', () => {
  const c = club(60, 20_000), e = expansion(20_000, 2000, 1, 1000);
  assert.ok(worksLoss(c, e, 22) >= 0);
  const pitch = newPitch(20_000, 'synthetic', 1);
  assert.ok(worksLoss(c, pitch, 22) > 0 && worksLoss(c, { ...pitch, days: pitch.days * 2 }, 22) > worksLoss(c, pitch, 22));
  assert.ok(worksLoss(c, { ...e, closedSeats: 10_000 }, 22) > worksLoss(c, e, 22));
});

test('borderô: quem cuida do mandante vê renda, público por setor e o que o preço fez; o visitante não', async (t) => {
  const { db, u, me, mine } = await setup(t), game = (await clubStadium(db, me, mine)).inside!.games.find((g) => !g.neutral)!;
  await chooseTicketPrices(db, me, mine, { regional: 200, league: 200, cup: 200, continental: 200, decisive: 200 });
  await runTo(db, u, new Date(Date.parse(game.day) + 86_400_000).toISOString().slice(0, 10));
  const id = (await db.query<{ id: string }>('SELECT id FROM matches.match WHERE fixture_id = $1', [game.fixtureId])).rows[0]!.id;
  const m = await match(db, me, id), g = m.gate!;
  const sectors = Object.values(g.sectors!);
  assert.equal(sectors.reduce((n, x) => n + x.sold, 0), m.attendance);
  assert.equal(sectors.reduce((n, x) => n + x.seats, 0), g.capacity);
  assert.ok(sectors.every((x) => x.sold <= x.seats));
  assert.ok(g.pricePercent === 200 && g.usualSpectators! > m.attendance!, `preço dobrado afasta: ${m.attendance} de ${g.usualSpectators}`);
  const booked = (await db.query<{ c: string }>(`SELECT e.amount_cents::text c FROM finance.entry e JOIN finance.account a ON a.id = e.account_id JOIN finance.transaction x ON x.id = e.transaction_id WHERE x.idempotency_key = $1 AND a.code = 'cash'`, [`gate:${id}`])).rows[0]!.c;
  assert.equal(g.revenueCents, booked);
  const recent = (await clubStadium(db, me, mine)).inside!.recent!;
  assert.ok(recent.games >= 1 && recent.games <= 3 && (['popular', 'standard', 'premium', 'box'] as const).every((k) => recent.sold[k] <= recent.seats[k]));
  const other = (await db.query<{ id: string }>(`SELECT m.id FROM matches.match m JOIN calendar.fixture f ON f.id = m.fixture_id JOIN clubs.team a ON a.id = f.away_team_id WHERE a.club_id = $1 AND m.status = 'completed' LIMIT 1`, [mine])).rows[0];
  if (other) assert.equal((await match(db, me, other.id)).gate, null);
});

test('pessoa: contrata a obra, paga à vista, joga com lugares fechados e recebe a casa maior', async (t) => {
  const x = await setup(t), { db, u, me, mine, token } = x, cash = async () => BigInt((await db.query(`SELECT coalesce(sum(e.amount_cents), 0)::text c FROM finance.entry e JOIN finance.account a ON a.id = e.account_id WHERE a.club_id = $1 AND a.code = 'cash'`, [mine])).rows[0].c);
  const seats = async () => (await db.query<{ s: number; c: number }>('SELECT s.capacity s, c.stadium_capacity c FROM infrastructure.home h JOIN infrastructure.stadium s ON s.id = h.stadium_id JOIN clubs.club c ON c.id = h.club_id WHERE c.id = $1', [mine])).rows[0]!;
  const view = await clubStadium(db, me, mine), before = await seats(), pick = view.inside!.works[0]!;
  assert.ok(view.work === null && pick.seats === STADIUM.minWork && before.s === before.c);
  // Dinheiro de sobra, para a obra caber.
  await inTx(db, (tx) => postTransaction(tx, { clubId: mine, worldDay: view.currentDay, description: 'aporte', idempotencyKey: 'aporte', entries: [{ account: 'cash', cents: BigInt(pick.costCents) }, { account: 'equity', cents: -BigInt(pick.costCents) }] }));
  const had = await cash(), order = { kind: 'expand' as const, seats: pick.seats, costCents: pick.costCents }, path = `/v1/clubs/${mine}/stadium/works`;
  const stranger = (await x.call('GET', '/v1/me', { token: await x.login('outra') })).body['id'] as string;
  await assert.rejects(orderWork(db, stranger, mine, order), code('forbidden'));
  await assert.rejects(orderWork(db, me, mine, { ...order, costCents: '1' }), code('version_conflict', `cost:${pick.costCents}`));
  await assert.rejects(orderWork(db, me, mine, { ...order, seats: 550 }), code('invalid_request', 'seats'));
  await assert.rejects(orderWork(db, me, mine, { ...order, seats: 200_000 }), code('work_unavailable', 'too_big'));
  const r = await x.call('POST', path, { token, body: order });
  assert.deepEqual([r.status, r.body['replayed'], r.body['readyOn']], [200, false, pick.readyOn], JSON.stringify(r.body));
  assert.equal((await orderWork(db, me, mine, order)).replayed, true);
  await assert.rejects(orderWork(db, me, mine, { ...order, seats: 600 }), code('work_unavailable', 'under_way'));
  assert.equal(had - await cash(), BigInt(pick.costCents), 'cobrada uma vez só');
  const during = await seats(), now = await clubStadium(db, me, mine);
  assert.deepEqual([during.s, during.c], [before.s - pick.closedSeats, before.s - pick.closedSeats]);
  assert.deepEqual([now.work!.readyOn, now.inside!.works], [pick.readyOn, []]);
  for (const sql of ['DELETE FROM infrastructure.work', 'UPDATE infrastructure.work SET seats = 9000', 'TRUNCATE infrastructure.work']) await assert.rejects(db.query(sql));

  await runTo(db, u, pick.readyOn);
  assert.equal((await seats()).s, during.s, 'a entrega é no fim do dia');
  await runTo(db, u, new Date(Date.parse(pick.readyOn) + 86_400_000).toISOString().slice(0, 10));
  assert.deepEqual(await seats(), { s: before.s + pick.seats, c: before.s + pick.seats });
  assert.equal((await clubStadium(db, me, mine)).work, null);
  assert.deepEqual(await balanceDrift(db), []);
});

test('clube da IA com empréstimo antigo e dinheiro livre amplia a casa pequena; com conta em atraso, não', async (t) => {
  const { db, u, mine } = await setup(t, { ...CONFIG, clubsPerDivision: 20 }), one = async (sql: string, args: unknown[]) => (await db.query(sql, args)).rows[0];
  const club = (await one(`SELECT c.id, h.stadium_id stadium FROM clubs.club c JOIN infrastructure.home h ON h.club_id = c.id JOIN clubs.team t ON t.club_id = c.id AND t.category = 'men_first'
    WHERE c.universe_id = $1 AND h.tenure = 'owner' AND c.id <> $2 AND EXISTS (SELECT FROM finance.account a WHERE a.club_id = c.id AND a.code = 'loans' AND a.balance_cents < 0) ORDER BY c.reputation DESC, c.id LIMIT 1`, [u, mine])) as { id: string; stadium: string };
  const day = (await one('SELECT current_day::text d, seed::text FROM world.universe WHERE id = $1', [u])) as { d: string; seed: string }, big = 100_000_000_000n;
  // Casa pequena para a torcida do maior clube; com poucos jogos em casa por ano nenhuma obra se paga.
  await inTx(db, async (tx) => { await tx.query('UPDATE infrastructure.stadium SET capacity = 9000 WHERE id = $1', [club.stadium]); await tx.query('UPDATE clubs.club SET stadium_capacity = 9000 WHERE id = $1', [club.id]); });
  const post = (key: string, account: string, cents: bigint) => inTx(db, (tx) => postTransaction(tx, { clubId: club.id, worldDay: day.d, description: key, idempotencyKey: key, entries: [{ account: 'equity', cents: -cents }, { account, cents }] as never }));
  await post('aporte', 'cash', big);
  // O sorteio de cada mês depende do dia: em dez anos de tentativas, sem jogar nada, alguma cai.
  const tryAll = async (): Promise<number> => {
    for (let m = 0; m < 120; m++) {
      const last = new Date(Date.UTC(2027, m + 1, 0)).toISOString().slice(0, 10);
      await inTx(db, (tx) => aiWorks(tx, { id: u, seed: day.seed }, last));
      const n = (await one('SELECT count(*)::int n FROM infrastructure.work WHERE club_id = $1', [club.id])).n as number;
      if (n) return n;
    }
    return 0;
  };
  await post('atraso', 'payables', -1n);
  assert.equal(await tryAll(), 0, 'conta em atraso vem antes');
  await post('quitado', 'payables', 1n);
  assert.equal(await tryAll(), 1);
  assert.equal((await one('SELECT count(*)::int n FROM infrastructure.work WHERE club_id = $1', [mine])).n, 0, 'clube de pessoa decide sozinho');
  assert.deepEqual(await balanceDrift(db), []);
});

const club = (reputation: number, capacity: number, more: Partial<ClubEconomy> = {}): ClubEconomy => ({ reputation, profile: 'conservative', tier: 1, capacity, market: 1, ...more });
const gate = (home: ClubEconomy, luck = .5) => ({ home, awayReputation: home.reputation, homeForm: null, awayForm: null, friendly: false, luck });

test('regras: a divisão de costume não muda nada; premium e camarote rendem até acabar quem compra; popular ajuda quem não enche', () => {
  for (const [r, n] of [[30, 6000], [55, 20_000], [85, 48_000]] as const) for (const luck of [0, .5, .99]) {
    const plain = gate(club(r, n), luck), usual = gate(club(r, n, { sectors: USUAL_SECTORS }), luck);
    assert.deepEqual([attendance(usual), gateMoney(usual), gateMoney(plain)], [attendance(plain), gateMoney(plain), attendance(plain) * ticketPrice(plain.home)]);
  }
  const money = (r: number, n: number, sectors: Sectors) => gateMoney(gate(club(r, n, { sectors })));
  assert.ok(money(85, 48_000, { popular: 200, premium: 120, box: 30 }) > money(85, 48_000, USUAL_SECTORS) * 1.05);
  assert.ok(money(30, 20_000, { popular: 200, premium: 250, box: 100 }) < money(30, 20_000, USUAL_SECTORS), 'clube pequeno não tem a quem vender');
  assert.ok(attendance(gate(club(40, 20_000, { sectors: { popular: 600, premium: 80, box: 20 } }))) > attendance(gate(club(40, 20_000))));
  assert.equal(gateMoney(gate(club(60, 20_000, { services: 2 }))), Math.round(gateMoney(gate(club(60, 20_000))) * 1.2));
  assert.ok(stadiumUpkeep(club(60, 20_000, { synthetic: true })) < stadiumUpkeep(club(60, 20_000)));
  // Clube pequeno com casa grande: a reserva do tapete para em 3% da receita.
  const small = club(10, 20_000, { synthetic: true });
  const care = stadiumUpkeep(club(10, 20_000)) * .85;
  assert.ok(Math.abs(stadiumUpkeep(small) - care - referenceRevenue(small) * .03) < 1e-6);
});

test('regras: nova divisão ocupa o mesmo espaço, custa pelo que entra e fecha o que sai', () => {
  const to = { popular: 200, premium: 120, box: 30 }, p = refit(48_000, null, to, 1)!, seats = seatsBySector(48_000 + p.seats, to), was = seatsBySector(48_000, USUAL_SECTORS);
  assert.ok(p.seats < 0 && !p.closed && p.closedSeats >= -p.seats);
  assert.equal(Object.values(seats).reduce((a, b) => a + b, 0), 48_000 + p.seats);
  assert.equal(Number(p.costCents), Math.round(((seats.premium - was.premium) * STADIUM.sectorCost.premium + (seats.box - was.box) * STADIUM.sectorCost.box) / 1000) * 100_000);
  const years = Number(p.costCents) / 100 / evolutionReturn(club(85, 48_000), p, 28);
  assert.ok(years > 4 && years < 7, `paga-se em ${years} anos`);
  assert.equal(refit(48_000, null, USUAL_SECTORS, 1), null, 'nada muda');
  assert.equal(refit(48_000, { popular: 0, premium: 0, box: 0 }, { popular: 600, premium: 0, box: 0 }, 1), null, 'é demais de uma vez');
  assert.ok(!sectorsAllowed({ popular: 700, premium: 0, box: 0 }) && sectorsAllowed(to));
  assert.deepEqual([moreServices(20_000, 3, 1), betterDrainage(20_000, 3, 1)], [null, null]);
  assert.ok(newPitch(48_000, 'synthetic', 1).closed && newPitch(48_000, 'synthetic', 1).costCents === 684_000_000n);
});

test('chuva: igual na cidade inteira, a mesma para a mesma semente, e a drenagem decide quem alaga', () => {
  const count = (drainage: number) => {
    let flooded = 0, rainy = 0;
    for (let i = 0; i < 20_000; i++) { const w = weatherOf('7', `dia${i}`, { key: 'a', city: 'Rio', region: 'RJ', drainage }); if (w.pitch === 'flooded') { flooded++; assert.ok(w.stop!.minutes >= 15 && w.stop!.minutes <= 60 && (w.stop!.at === 0 || w.stop!.at >= 10)); } else assert.equal(w.stop, null); if (w.rain !== 'none') rainy++; }
    return { flooded: flooded / 20_000, rainy: rainy / 20_000 };
  };
  const [poor, good, best] = [count(1), count(2), count(3)];
  for (const [i, c] of [poor, good, best].entries()) assert.ok(Math.abs(c!.flooded - floodRisk(i + 1)) < .005 && Math.abs(c!.rainy - .3) < .015, JSON.stringify(c));
  assert.ok(poor!.flooded > good!.flooded && good!.flooded > best!.flooded);
  // Cada lugar tem a sua estação de chuva, e no ano a média fica perto de um.
  assert.ok(wetness('BRA', 'SP', '2027-01-15') > 1 && wetness('BRA', 'SP', '2027-07-15') < 1 && wetness('BRA', 'PE', '2027-05-15') > 1 && wetness('BRA', 'RS', '2027-01-15') === 1);
  assert.ok(wetness('ESP', null, '2027-07-15') < wetness('ENG', null, '2027-07-15'));
  for (const [c, r] of [['BRA', 'SP'], ['BRA', 'PE'], ['ESP', null], ['ENG', null]] as const) assert.ok(Math.abs(floodRisk(1, c, r) / floodRisk(1) - 1) < .15);
  const at = (key: string) => weatherOf('7', '2027-03-01', { key, city: 'Rio', region: 'RJ', drainage: 3 }).rain;
  assert.equal(at('a'), at('b'));
});

test('pessoa: escolhe os setores, melhora serviços e troca o gramado; no campo em obra ninguém joga, e a entrega vale na bilheteria', async (t) => {
  const x = await setup(t), { db, u, me, mine, token } = x, path = `/v1/clubs/${mine}/stadium`, one = async (sql: string, args: unknown[] = [mine]) => (await db.query(sql, args)).rows[0];
  const day = (await clubStadium(db, me, mine)).currentDay, next = (d: string, n = 1) => new Date(Date.parse(d) + n * 86_400_000).toISOString().slice(0, 10);
  await inTx(db, (tx) => postTransaction(tx, { clubId: mine, worldDay: day, description: 'aporte', idempotencyKey: 'aporte', entries: [{ account: 'cash', cents: 10n ** 12n }, { account: 'equity', cents: -(10n ** 12n) }] }));
  const view = (await clubStadium(db, me, mine)), house = view.home!;
  assert.deepEqual([house.sectorsKnown, house.services, view.inside!.evolve.sectors, view.inside!.evolve.pitch!.surface], [false, 0, true, 'synthetic']);
  // Preço antes de contratar.
  const want = { popular: 20, premium: 12, box: 2 }, quote = await x.call('GET', `${path}/sectors?popular=20&premium=12&box=2`, { token }), option = quote.body['option'] as { costCents: string; readyOn: string; capacity: number; closedSeats: number };
  assert.equal(quote.status, 200, JSON.stringify(quote.body));
  assert.equal((await x.call('GET', `${path}/sectors?popular=20&premium=8&box=2`, { token })).body['option'], null);
  assert.equal((await x.call('GET', `${path}/sectors?popular=90&premium=8&box=2`, { token })).status, 400);
  const order = { kind: 'sectors' as const, ...want, costCents: option.costCents };
  const r = await x.call('POST', `${path}/works`, { token, body: order });
  assert.deepEqual([r.status, r.body['kind'], r.body['readyOn'], r.body['replayed']], [200, 'sectors', option.readyOn, false], JSON.stringify(r.body));
  assert.equal((await orderWork(db, me, mine, order)).replayed, true);
  assert.equal((await clubStadium(db, me, mine)).home!.capacity, house.capacity - option.closedSeats);
  await assert.rejects(orderWork(db, me, mine, { kind: 'services', costCents: '1' }), code('work_unavailable', 'under_way'));
  await inTx(db, (tx) => finishWorks(tx, u, option.readyOn));
  const after = (await clubStadium(db, me, mine)).home!;
  assert.deepEqual([after.capacity, after.sectorsKnown, after.sectors.premium], [option.capacity, true, Math.round(option.capacity * .12)]);

  const services = (await clubStadium(db, me, mine)).inside!.evolve.services!;
  await orderWork(db, me, mine, { kind: 'services', costCents: services.costCents });
  await inTx(db, (tx) => finishWorks(tx, u, services.readyOn));
  assert.deepEqual([(await clubStadium(db, me, mine)).home!.services, (await clubStadium(db, me, mine)).home!.capacity], [1, option.capacity]);

  // Gramado: os jogos em casa vão para outro estádio até a entrega.
  const pitch = (await clubStadium(db, me, mine)).inside!, cost = pitch.evolve.pitch!.costCents, game = pitch.games.find((g) => !g.neutral && g.day <= pitch.evolve.pitch!.readyOn)!;
  await assert.rejects(orderWork(db, me, mine, { kind: 'pitch', surface: 'grass', costCents: cost }), code('work_unavailable', 'best_already'));
  await orderWork(db, me, mine, { kind: 'pitch', surface: 'synthetic', costCents: cost });
  const digging = await clubStadium(db, me, mine);
  assert.deepEqual([digging.work!.closed, digging.home!.surface, digging.inside!.games.find((g) => g.fixtureId === game.fixtureId)!.blockedByWorks], [true, 'grass', true]);
  await runTo(db, u, next(game.day));
  const v = await one(`SELECT v.reason, v.stadium_id::text <> h.stadium_id::text away FROM infrastructure.venue v JOIN infrastructure.home h ON h.club_id = $1 WHERE v.fixture_id = $2`, [mine, game.fixtureId]);
  assert.deepEqual(v, { reason: 'works', away: true });
  await runTo(db, u, next(digging.work!.readyOn));
  assert.equal((await clubStadium(db, me, mine)).home!.surface, 'synthetic');
  assert.deepEqual(await balanceDrift(db), []);
});

test('campo alagado: a partida diz quando parou e é jogada em grama molhada', async (t) => {
  const { db, u, me, mine } = await setup(t), game = (await clubStadium(db, me, mine)).inside!.games.find((g) => !g.neutral)!, home = (await clubStadium(db, me, mine)).home!;
  await runTo(db, u, game.day);
  const { seed } = (await db.query<{ seed: string }>('SELECT seed::text FROM world.universe WHERE id = $1', [u])).rows[0]!;
  // A pior drenagem e uma cidade em que chove forte nesse dia.
  let city = 0;
  while (weatherOf(seed, game.day, { key: 'x', city: `C${city}`, region: null, drainage: 1 }).rain !== 'storm') city++;
  const key = Array.from({ length: 200 }, (_, i) => `campo${i}`).find((k) => weatherOf(seed, game.day, { key: k, city: `C${city}`, region: null, drainage: 1 }).pitch === 'flooded')!;
  await db.query('UPDATE infrastructure.stadium SET city = $2, region = NULL, key = $3, drainage = 1 WHERE id = $1', [home.id, `C${city}`, key]);
  await runTo(db, u, new Date(Date.parse(game.day) + 86_400_000).toISOString().slice(0, 10));
  const m = (await db.query<{ id: string; surface: string }>('SELECT id, surface FROM matches.match WHERE fixture_id = $1', [game.fixtureId])).rows[0]!, venue = (await match(db, me, m.id)).venue!;
  assert.equal(m.surface, 'wet_grass');
  assert.deepEqual(venue.weather, weatherOf(seed, game.day, { key, city: `C${city}`, region: null, drainage: 1 }));
  assert.deepEqual(await floodedMatches(db, u, game.day), [m.id]);
});

test('público: depende do campeonato, da fase e do tempo; preço alto só se aguenta em jogo grande', () => {
  const at = (kind: 'regional' | 'league' | 'cup' | 'continental', stage: string | null = null, progress = .5) => appealOf({ kind, stage, progress });
  assert.ok(at('regional') < at('cup') && at('cup') < at('league') && at('league') < at('continental'));
  assert.ok(at('cup', 'oitavas') < at('cup', 'quartas') && at('cup', 'quartas') < at('cup', 'semifinal') && at('cup', 'semifinal') < at('cup', 'final'));
  assert.ok(at('league', null, 0) < at('league', null, 1));
  assert.deepEqual([at('continental', 'apertura_final'), at('cup', 'semifinal_2'), at('cup', 'fase3')], [at('continental', 'final'), at('cup', 'semifinal'), at('cup')]);
  assert.deepEqual(['oitavas', 'quartas', 'fase2', null].map((stage) => decisive({ kind: 'cup', stage, progress: .5 })), [false, true, false, false]);
  assert.deepEqual(occasionOf({ friendly: false, format: 'staged', region: null, tier: null, country: null, stage: 'grupos', round: 1, rounds: 6 }), { kind: 'continental', stage: 'grupos', progress: 0 });
  assert.equal(occasionOf({ friendly: true, format: null, region: null, tier: null, country: null, stage: null, round: null, rounds: null }), null);

  const home = club(60, 30_000), with_ = (price: number, appeal: number) => ({ ...gate(home), price, appeal }), money = (p: number, a: number) => gateMoney(with_(p, a));
  assert.equal(attendance(with_(1, 1)), attendance(gate(home)), 'com o preço de costume num jogo comum, nada muda');
  assert.ok(attendance(with_(1.5, 1)) < attendance(with_(1, 1)) && attendance(with_(.7, 1)) > attendance(with_(1, 1)));
  assert.equal(gatePrice(with_(1.5, 1)), Math.round(ticketPrice(home) * 1.5));
  // Subir o preço em metade: no estadual perde renda ou quase nada ganha; numa final rende bem mais.
  const gain = (a: number) => money(1.5, a) / money(1, a);
  assert.ok(gain(appealOf({ kind: 'regional', stage: null, progress: .5 })) < 1 && gain(appealOf({ kind: 'cup', stage: 'final', progress: .5 })) > 1.04, `${gain(.85)} ${gain(1.33)}`);
  assert.ok(attendance({ ...gate(home), weather: DEMAND.rain.storm }) < attendance({ ...gate(home), weather: DEMAND.rain.heavy }) && attendance({ ...gate(home), weather: DEMAND.rain.none }) === attendance(gate(home)));
});

test('pessoa: define o preço do ingresso, vê o efeito antes, e o jogo cobra o que foi escolhido', async (t) => {
  const { db, u, me, mine, token, call } = await setup(t), view = (await clubStadium(db, me, mine)).inside!, league = view.tickets.find((x) => x.kind === 'league')!;
  assert.equal(league.percent, 100);
  const [cheap, usual, dear] = [50, 100, 200].map((p) => league.options.find((o) => o.percent === p)!);
  assert.ok(cheap!.crowd > usual!.crowd && usual!.crowd > dear!.crowd && BigInt(dear!.priceCents) > BigInt(usual!.priceCents));
  const prices = { regional: 100, league: 200, cup: 200, continental: 200, decisive: 200 };
  assert.equal((await call('PUT', `/v1/clubs/${mine}/stadium/tickets`, { token, body: { prices: { ...prices, league: 205 } } })).status, 400);
  assert.equal((await call('PUT', `/v1/clubs/${mine}/stadium/tickets`, { token, body: { prices } })).status, 200);
  assert.deepEqual((await clubStadium(db, me, mine)).inside!.tickets.map((x) => x.percent), [100, 200, 200, 200, 200]);
  const game = view.games.find((g) => !g.neutral && g.competition !== null)!;
  await runTo(db, u, new Date(Date.parse(game.day) + 86_400_000).toISOString().slice(0, 10));
  const r = (await db.query<{ cents: string; n: number }>(`SELECT e.amount_cents::text cents, a.spectators n FROM matches.match m JOIN matches.attendance a ON a.match_id = m.id JOIN finance.transaction t ON t.club_id = $1 AND t.idempotency_key = 'gate:' || m.id
    JOIN finance.entry e ON e.transaction_id = t.id JOIN finance.account c ON c.id = e.account_id AND c.code = 'cash' WHERE m.fixture_id = $2`, [mine, game.fixtureId])).rows[0]!;
  assert.equal((await db.query<{ p: string }>('SELECT g.price_cents::text p FROM matches.gate_report g JOIN matches.match m ON m.id = g.match_id WHERE m.fixture_id = $1', [game.fixtureId])).rows[0]!.p, dear!.priceCents, 'cobra o preço escolhido');
  // A média fica acima da cadeira: com o dobro do preço, o popular some primeiro.
  assert.ok(Number(r.cents) / r.n >= Number(dear!.priceCents));
});

test('inquilino: quem manda no estádio encerra o contrato com aviso, e no dia o clube muda de casa', async (t) => {
  const x = await setup(t), { db, u, me, mine } = x, stranger = (await x.call('GET', '/v1/me', { token: await x.login('outra') })).body['id'] as string;
  const other = (await db.query<{ club: string; stadium: string }>(`SELECT h.club_id club, m.stadium_id stadium FROM infrastructure.home m JOIN infrastructure.home h ON h.club_id <> m.club_id JOIN clubs.club c ON c.id = h.club_id JOIN clubs.club mc ON mc.id = m.club_id AND mc.country_id = c.country_id WHERE m.club_id = $1 AND c.control = 'ai' ORDER BY c.reputation, c.id LIMIT 1`, [mine])).rows[0]!;
  await db.query(`UPDATE infrastructure.home SET stadium_id = $2, tenure = 'tenant' WHERE club_id = $1`, [other.club, other.stadium]);
  const tenant = (await clubStadium(db, me, mine)).inside!.tenants.find((x) => x.clubId === other.club)!;
  assert.ok(BigInt(tenant.rentCents) > 0n && tenant.endsOn === null && tenant.blocked === null);
  await assert.rejects(endTenancy(db, stranger, mine, other.club), code('forbidden'));
  await assert.rejects(endTenancy(db, me, mine, mine), code('tenancy_unavailable', 'not_tenant'));
  const done = await endTenancy(db, me, mine, other.club);
  assert.deepEqual([done.movesTo, (await endTenancy(db, me, mine, other.club)).replayed], [tenant.movesTo, true]);
  const home = async () => (await db.query<{ stadium: string; name: string }>('SELECT h.stadium_id stadium, c.stadium_name name FROM infrastructure.home h JOIN clubs.club c ON c.id = h.club_id WHERE h.club_id = $1', [other.club])).rows[0]!;
  assert.equal((await home()).stadium, other.stadium, 'durante o aviso continua aqui');
  await runTo(db, u, new Date(Date.parse(done.endsOn) + 86_400_000).toISOString().slice(0, 10));
  const after = await home();
  assert.ok(after.stadium !== other.stadium && after.name === done.movesTo);
  assert.ok(!(await clubStadium(db, me, mine)).inside!.tenants.some((x) => x.clubId === other.club));
});

test('aluguel: o computador aceita dentro da sua faixa, a pessoa responde, e o combinado vale na própria casa', async (t) => {
  const x = await setup(t), { db, me, mine } = x;
  const other = (await db.query<{ club: string; stadium: string }>(`SELECT h.club_id club, m.stadium_id stadium FROM infrastructure.home m JOIN infrastructure.home h ON h.club_id <> m.club_id JOIN clubs.club c ON c.id = h.club_id JOIN clubs.club mc ON mc.id = m.club_id AND mc.country_id = c.country_id WHERE m.club_id = $1 AND c.control = 'ai' ORDER BY c.reputation, c.id LIMIT 1`, [mine])).rows[0]!;
  await db.query(`UPDATE infrastructure.home SET stadium_id = $2, tenure = 'tenant' WHERE club_id = $1`, [other.club, other.stadium]);
  const row = async () => (await clubStadium(db, me, mine)).inside!.tenants.find((y) => y.clubId === other.club)!;
  const before = await row();
  assert.deepEqual([before.talk!.percent, before.talk!.offer], [35, null]);
  assert.equal((await proposeRent(db, me, mine, other.club, 45)).status, 'refused');
  assert.equal((await proposeRent(db, me, mine, other.club, 38)).status, 'agreed');
  const after = await row();
  assert.equal(after.talk!.percent, 38);
  assert.ok(BigInt(after.rentCents) > BigInt(before.rentCents));
  await assert.rejects(proposeRent(db, me, mine, mine, 20), code('tenancy_unavailable', 'not_tenant'));
  await assert.rejects(answerRent(db, me, mine, other.club, true), code('offer_closed'));

  // O inquilino passa a ser de uma pessoa: a proposta espera, quem propôs não responde por ela, e o outro lado aceita.
  await db.query(`UPDATE clubs.club SET control = 'human' WHERE id = $1`, [other.club]);
  const rival = (await x.call('GET', '/v1/me', { token: await x.login('rival') })).body['id'] as string;
  await db.query(`INSERT INTO permissions.club_role (user_id, club_id, role) VALUES ($1,$2,'owner')`, [rival, other.club]);
  assert.equal((await proposeRent(db, me, mine, other.club, 45)).status, 'pending');
  assert.deepEqual((await row()).talk!.offer!.mine, true);
  await assert.rejects(answerRent(db, me, mine, other.club, true), code('offer_closed'));
  assert.deepEqual((await clubRentNews(db, me, mine)).news.map((n) => n.state), ['waiting']);
  assert.deepEqual((await clubRentNews(db, rival, other.club)).news.map((n) => [n.state, n.percent, n.other !== null]), [['asked', 45, true]]);
  await assert.rejects(clubRentNews(db, rival, mine), code('forbidden'));
  assert.equal((await clubStadium(db, rival, other.club)).inside!.rent!.offer!.percent, 45);
  assert.equal((await answerRent(db, rival, other.club, other.club, true)).status, 'agreed');
  assert.equal((await row()).talk!.percent, 45);
  assert.deepEqual((await clubRentNews(db, me, mine)).news.map((n) => n.state), ['agreed']);
  assert.deepEqual((await clubRentNews(db, rival, other.club)).news, [], 'quem respondeu não precisa de aviso');
});

test('humor da torcida: a forma e o resto entram no público, limitado a 10%; o total é do humor', () => {
  const calm = { points: 14, played: 10, priceLost: 0, soldDaysAgo: [], workDaysAgo: null };
  const even = moodOf(calm);
  assert.equal(even.total, 50 + even.results);
  assert.ok(moodCrowd(moodOf({ ...calm, points: 0 })) <= .85, 'forma ruim tira público, até o teto de 15%');
  assert.ok(moodCrowd(moodOf({ ...calm, points: 30 })) >= 1.15, 'forma boa põe público, até o teto de 15%');
  const sour = moodOf({ ...calm, points: 0, priceLost: .5, soldDaysAgo: [0, 10, 20] });
  assert.equal(sour.price, -MOOD.priceMost);
  assert.equal(moodNew(sour), -10);
  assert.ok(moodCrowd(moodOf({ ...calm, workDaysAgo: 30 })) >= 1);
  assert.equal(moodOf({ ...calm, soldDaysAgo: [MOOD.memory] }).idols, 0);
});
