import assert from 'node:assert/strict';
import { test } from 'node:test';
import { smallUniverse } from '../src/app/universe/generate.ts';
import { foundUniverse } from '../src/app/world/found.ts';
import { createNationalTeams } from '../src/app/world/nationals.ts';
import { openNations } from '../src/app/world/nations.ts';
import { freePlayers } from '../src/app/world/market.ts';
import { closeMonth } from '../src/app/world/finance.ts';
import { regulations } from '../src/modules/competitions/contract.ts';
import { progress, stageSizes, type Entrant, type Progress, type Regulation, type StageResult } from '../src/modules/competitions/tournament.ts';
import { inTx } from '../src/platform/db.ts';
import { EditionLeaders, EditionRound, Standings, UniverseCompetitions } from '../src/api/v1.ts';
import { editionLeaders, editionRound, universeCompetitions } from '../src/app/championships.ts';
import { editionStandings } from '../src/app/reads.ts';
import { freshDb } from './support.ts';
import { fakeEngine, runTo } from './world-support.ts';

const { EURO, AFRICA_NEXT, ASIA_WORLD, CONCACAF_WORLD, WORLD_ENTRIES, ASIA_CUP, ASIA_GROUPS, ASIA_RANKING, AFRICA_CUP, AFRICA_GROUPS, AFRICA_QUALIFIERS, AFRICA_RANKING, CONCACAF_ENTRIES, CONCACAF_FINALS, CONCACAF_RANKING, GOLD_CUP, GOLD_PRELIMS, EURO_GROUPS, EURO_QUALIFIERS, EURO_RANKING, NATION_DATES, NATIONS_LEAGUE, QUARTERS, LATE_ENTRIES } = regulations;

test('eliminatórias da Euro: 54 seleções, 192 jogos, cada uma joga uma vez por rodada e pega cada rival em casa e fora', () => {
  const known = EURO_GROUPS.flatMap((g) => g.teams.split(' ')), all = [...known, ...QUARTERS.flatMap((q) => q.teams)];
  assert.equal(new Set(all).size, 54);
  assert.deepEqual([...all].sort(), [...EURO_RANKING].sort());
  assert.equal(new Set(LATE_ENTRIES.map((l) => l.award)).size, 8);
  let total = 0;
  for (const g of EURO_GROUPS) {
    const n = g.teams.split(' ').length + (g.late ? 1 : 0), rounds = g.games.split(' / ').map((r) => r.split(' ')), games = rounds.flat();
    assert.equal(rounds.length, g.days.split(' ').length, g.key);
    assert.equal(new Set(games).size, n * (n - 1), g.key);
    assert.equal(games.length, n * (n - 1), g.key);
    for (const r of rounds) assert.equal(new Set(r.join('')).size, r.length * 2, g.key);
    total += games.length;
  }
  assert.equal(total, 192);
});

const enter = (reg: Regulation, only?: (pool: string) => boolean): Entrant[] => { let n = 0; return Object.entries(reg.pools).flatMap(([pool, size]) => Array.from({ length: size }, (_, i) => ({ teamId: `${pool}-${i}`, pool, seed: ++n, country: 'X', region: null }))).filter((e) => !only || only(e.pool)); };
const fresh = (p: Progress, results: StageResult[]) => p.games.filter((g) => !results.some((r) => r.round === g.round && r.slot === g.slot && r.leg === g.leg));

test('quem decide em casa nas quartas da Liga das Nações é o primeiro da lista, em qualquer sorteio', () => {
  for (let s = 1n; s <= 20n; s++) for (const g of progress(NATIONS_LEAGUE, enter(NATIONS_LEAGUE), s, []).games.filter((x) => x.leg === 2)) assert.ok(g.homeTeamId.endsWith('-0'), g.homeTeamId);
});

test('grupos sem a vaga da Liga das Nações começam em março; os outros esperam sem segurar ninguém', () => {
  const late = (p: string) => p.endsWith('_liga'), entrants = enter(EURO_QUALIFIERS), early = progress(EURO_QUALIFIERS, entrants.filter((e) => !late(e.pool)), 1n, []);
  const march = new Set(['grupo_g_marco', 'grupo_i_marco', 'grupo_h', 'grupo_j', 'grupo_k', 'grupo_l']);
  assert.deepEqual(new Set(early.games.map((g) => g.stage)), march);
  assert.equal(early.finished, false);
  assert.equal(early.games.length, 4 * 20 + 2 * 4);
  const whole = progress(EURO_QUALIFIERS, entrants, 1n, []), key = (g: { round: number; slot: number; leg: number }) => `${g.round}/${g.slot}/${g.leg}`;
  // Os jogos já marcados não mudam de número nem de dono quando as vagas são preenchidas.
  const after = new Map(whole.games.map((g) => [key(g), g]));
  for (const g of early.games) assert.deepEqual(after.get(key(g)), g);
});

test('a tabela de março continua em junho, e vão à Euro os doze primeiros e os oito melhores segundos contra os quatro primeiros', () => {
  const entrants = enter(EURO_QUALIFIERS), results: StageResult[] = [], strength = new Map(entrants.map((e, i) => [e.teamId, (i * 7) % 11]));
  for (let p = progress(EURO_QUALIFIERS, entrants, 3n, results); !p.finished; p = progress(EURO_QUALIFIERS, entrants, 3n, results)) {
    const next = fresh(p, results);
    assert.ok(next.length);
    for (const g of next) results.push({ round: g.round, slot: g.slot, leg: g.leg, homeScore: Math.max(0, Math.round((strength.get(g.homeTeamId)! - strength.get(g.awayTeamId)!) / 3)) + g.slot % 2, awayScore: Math.max(0, Math.round((strength.get(g.awayTeamId)! - strength.get(g.homeTeamId)!) / 3)) + g.round % 2 });
  }
  const p = progress(EURO_QUALIFIERS, entrants, 3n, results), stage = (k: string) => p.stages.find((s) => s.key === k)!.groups[0]!;
  assert.equal(p.games.length, 192);
  assert.equal(p.championTeamId, null);
  assert.ok(stage('grupo_g').every((r) => r.played === 8));
  assert.equal(p.awards['euro']!.length, 20);
  assert.deepEqual(p.awards['euro']!.slice(0, 12), EURO_GROUPS.map((g) => stage(g.key)[0]!.teamId));
  // Refaz a conta dos segundos à mão: só jogos contra os quatro primeiros do grupo.
  const points = EURO_GROUPS.map((g) => {
    const table = stage(g.key), me = table[1]!.teamId, top = new Set(table.slice(0, 4).map((r) => r.teamId)); let pts = 0, n = 0;
    for (const x of p.games) if ((x.homeTeamId === me && top.has(x.awayTeamId)) || (x.awayTeamId === me && top.has(x.homeTeamId))) {
      const r = results.find((y) => y.round === x.round && y.slot === x.slot)!, d = (r.homeScore - r.awayScore) * (x.homeTeamId === me ? 1 : -1); n++; pts += d > 0 ? 3 : d === 0 ? 1 : 0;
    }
    assert.equal(n, 6, g.key);
    return { me, pts };
  });
  const inside = new Set(p.awards['euro']!.slice(12)), low = Math.min(...points.filter((x) => inside.has(x.me)).map((x) => x.pts));
  assert.equal(inside.size, 8);
  assert.ok(points.filter((x) => !inside.has(x.me)).every((x) => x.pts <= low));
});

test('no mundo: a Liga das Nações tem campeão, os oito das quartas entram nas eliminatórias e o ano acaba com vinte vagas', async (t) => {
  fakeEngine(t);
  const db = await freshDb(t), { universeId: u } = await foundUniverse(db, { ...smallUniverse, countries: 1, confederations: 1 }, 7);
  const { rows: [c] } = await db.query<{ id: string }>('SELECT min(id) id FROM world.confederation WHERE universe_id = $1', [u]);
  await db.query('INSERT INTO world.country (universe_id, confederation_id, code, name) SELECT $1, $2, x, x FROM unnest($3::text[]) x', [u, c!.id, [...EURO_RANKING, ...AFRICA_RANKING, ...CONCACAF_RANKING, ...ASIA_RANKING, 'GUF']]);
  await inTx(db, async (tx) => { await createNationalTeams(tx, u); await openNations(tx, { universeId: u, seed: '7' }); });
  await runTo(db, u, '2027-11-18');
  const { rows } = await db.query<{ name: string; state: string; champion: string | null; games: number; late: number }>(
    `SELECT c.name, e.state, e.champion_team_id champion, (SELECT count(*)::int FROM competitions.result r WHERE r.edition_id = e.id) games,
       (SELECT coalesce(max(abs(f.world_day - d.day)), 0)::int FROM calendar.fixture f JOIN competitions.result r ON r.edition_id = f.edition_id AND (r.round, r.slot, r.attempt) = (f.round, f.slot, f.attempt)
          JOIN LATERAL (SELECT min(abs(f.world_day - x)) n, (array_agg(x ORDER BY abs(f.world_day - x)))[1] "day" FROM calendar.stage_days s, unnest(s.days) x WHERE s.edition_id = e.id AND s.stage = r.stage) d ON true WHERE f.edition_id = e.id) late
     FROM competitions.edition e JOIN competitions.competition c ON c.id = e.competition_id WHERE c.name = ANY($1) ORDER BY 1`, [[EURO_QUALIFIERS.name, NATIONS_LEAGUE.name]]);
  assert.deepEqual(rows.map((r) => [r.name, r.state, r.games, r.late]), [[EURO_QUALIFIERS.name, 'finished', 192, 0], [NATIONS_LEAGUE.name, 'finished', 12, 0]]);
  assert.deepEqual(rows.map((r) => r.champion === null), [true, false]);
  assert.equal((await db.query(`SELECT 1 FROM competitions.award WHERE award = 'euro'`)).rowCount, 20);
  // Seleção sem atletas no jogo foi completada com inventados, sem clube, e só eles.
  const { rows: [made] } = await db.query<{ n: number; real: number; nations: number }>(`SELECT count(*)::int n, count(*) FILTER (WHERE p.content_origin <> 'procedural')::int "real", count(DISTINCT p.country_id)::int nations FROM players.player p JOIN world.country k ON k.id = p.country_id WHERE k.code = ANY($1)`, [EURO_RANKING]);
  assert.equal(made!.nations, 54);
  assert.equal(made!.real, 0);
  assert.ok(made!.n >= 54 * 36);
  // Na API, seleção é equipe sem clube, com o nome do país.
  const me = (await db.query<{ id: string }>(`INSERT INTO identity.app_user (handle) VALUES ('torcida') RETURNING id`)).rows[0]!.id, { competitions } = UniverseCompetitions.parse(await universeCompetitions(db, me, u));
  for (const name of [EURO_QUALIFIERS.name, NATIONS_LEAGUE.name]) {
    const { id } = competitions.find((x) => x.name === name)!.edition, view = Standings.parse(await editionStandings(db, me, id)), day = EditionRound.parse(await editionRound(db, me, id));
    EditionLeaders.parse(await editionLeaders(db, me, id));
    assert.ok(day.fixtures.length && day.fixtures.every((f) => f.home.clubId === null && EURO_RANKING.includes(f.home.name)));
    assert.equal(view.edition.championTeamId === null, name === EURO_QUALIFIERS.name);
    if (name === EURO_QUALIFIERS.name) assert.ok(view.stages!.every((x) => x.groups.flat().every((r) => r.team.clubId === null)) && view.stages!.length === 14);
  }
  // África e Concacaf: tudo jogado nos dias marcados, com campeão nos torneios; quem caiu voltou ao clube no dia seguinte ao último jogo.
  const others = (await db.query<{ name: string; state: string; champion: boolean; games: number }>(`SELECT c.name, e.state, e.champion_team_id IS NOT NULL champion, (SELECT count(*)::int FROM competitions.result r WHERE r.edition_id = e.id) games
     FROM competitions.edition e JOIN competitions.competition c ON c.id = e.competition_id WHERE c.name = ANY($1)`, [[AFRICA_CUP, AFRICA_QUALIFIERS, CONCACAF_FINALS, GOLD_CUP, GOLD_PRELIMS].map((x) => x.name)])).rows;
  assert.deepEqual(new Map(others.map((x) => [x.name, [x.state, x.champion, x.games]])), new Map([[AFRICA_QUALIFIERS.name, ['finished', false, 48]], [AFRICA_CUP.name, ['finished', true, 52]], [CONCACAF_FINALS.name, ['finished', true, 4]], [GOLD_PRELIMS.name, ['finished', false, 14]], [GOLD_CUP.name, ['finished', true, 39]]]));
  const { rows: stays } = await db.query<{ code: string; players: number; back: string; last: string }>(`SELECT k.code, count(*)::int players, (upper(u.period) - 1)::text back,
       (SELECT max(f.world_day)::text FROM calendar.fixture f WHERE t.id IN (f.home_team_id, f.away_team_id) AND f.world_day BETWEEN '2027-06-16' AND '2027-07-17') "last"
     FROM academy.call_up u JOIN clubs.team t ON t.id = u.team_id JOIN world.country k ON k.id = t.country_id WHERE lower(u.period) = '2027-06-16' GROUP BY k.code, u.period, t.id`);
  assert.equal(stays.length, 40);
  assert.ok(stays.every((x) => x.players === 26 && x.back === x.last), JSON.stringify(stays.filter((x) => x.back !== x.last)));
  assert.ok(new Set(stays.map((x) => x.back)).size >= 5);
  // Quem foi criado para a seleção joga fora do jogo: não aparece livre no mercado.
  const outside = (await db.query<{ id: string }>('SELECT id FROM players.player WHERE outside')).rows.map((x) => x.id);
  assert.ok(outside.length > 1500);
  assert.deepEqual((await inTx(db, (tx) => freePlayers(tx, u, '2027-07-01', {}))).filter((x) => outside.includes(x.id)), []);
  // Eliminatórias da Copa: quem entra na segunda fase da Concacaf é chamado em setembro antes de haver sorteio, e não marca amistoso.
  const { rows: world } = await db.query<{ name: string; stage: string; games: number; teams: number }>(`SELECT c.name, f.stage, count(DISTINCT f.id)::int games, count(DISTINCT t)::int teams
     FROM calendar.fixture f JOIN competitions.edition e ON e.id = f.edition_id JOIN competitions.competition c ON c.id = e.competition_id, unnest(ARRAY[f.home_team_id, f.away_team_id]) t WHERE c.name = ANY($1) GROUP BY 1, 2 ORDER BY 1, 2`, [[ASIA_WORLD.name, CONCACAF_WORLD.name, AFRICA_NEXT.name]]);
  assert.deepEqual(new Set(world.map((x) => [x.name, x.stage, x.games, x.teams].join(' '))), new Set([[CONCACAF_WORLD.name, 'primeira', 22, 22], [CONCACAF_WORLD.name, 'segunda', 72, 24], [ASIA_WORLD.name, 'primeira', 20, 20], [ASIA_WORLD.name, 'segunda', 108, 36], [AFRICA_NEXT.name, 'primeira', 12, 12], [AFRICA_NEXT.name, 'segunda', 144, 48]].map((x) => x.join(' '))));
  assert.equal((await db.query(`SELECT 1 FROM calendar.fixture f JOIN calendar.fixture g ON g.world_day = f.world_day AND g.id > f.id AND ARRAY[f.home_team_id, f.away_team_id] && ARRAY[g.home_team_id, g.away_team_id]
     JOIN clubs.team t ON t.id = f.home_team_id AND t.club_id IS NULL`)).rowCount, 0);
  // A Copa Africana de 2028 tem as 24 vagas decididas em 16 de novembro, duas por grupo, sempre nos dias marcados.
  const { rows: next } = await db.query<{ state: string; through: number; off: number }>(`SELECT e.state, (SELECT count(*)::int FROM competitions.award a WHERE a.edition_id = e.id) through,
     (SELECT count(*)::int FROM calendar.fixture f JOIN calendar.stage_days s ON s.edition_id = f.edition_id AND s.stage = f.stage WHERE f.edition_id = e.id AND NOT f.world_day = ANY(s.days)) off
     FROM competitions.edition e JOIN competitions.competition c ON c.id = e.competition_id WHERE c.name = $1`, [AFRICA_NEXT.name]);
  assert.deepEqual(next, [{ state: 'finished', through: 24, off: 0 }]);
  // O mês fecha com torneio de seleções em andamento: nenhum clube recebe prêmio por ele.
  await inTx(db, (tx) => closeMonth(tx, u, '2027-11-30'));
  // A Copa da Ásia atravessa a virada do ano, com as seleções reunidas desde 17 de dezembro.
  await runTo(db, u, '2028-01-22');
  const { rows: asia } = await db.query<{ state: string; champion: boolean; games: number; first: string; last: string }>(`SELECT e.state, e.champion_team_id IS NOT NULL champion, count(*)::int games, min(f.world_day)::text "first", max(f.world_day)::text "last"
     FROM competitions.edition e JOIN competitions.competition c ON c.id = e.competition_id JOIN calendar.fixture f ON f.edition_id = e.id JOIN competitions.result r ON r.edition_id = e.id AND (r.round, r.slot, r.attempt) = (f.round, f.slot, f.attempt) WHERE c.name = $1 GROUP BY e.id`, [ASIA_CUP.name]);
  assert.deepEqual(asia, [{ state: 'finished', champion: true, games: 51, first: '2027-12-23', last: '2028-01-21' }]);
  const { rows: called } = await db.query<{ players: number; back: string }>(`SELECT count(*)::int players, (upper(period) - 1)::text back FROM academy.call_up WHERE lower(period) = '2027-12-17' GROUP BY team_id, period`);
  assert.equal(called.length, 24);
  assert.ok(called.every((x) => x.players === 26) && called.filter((x) => x.back <= '2028-01-05').length === 8);
  // Novembro de 2027 define a repescagem de março; a repescagem, a Euro de junho. A Inglaterra e as outras três sedes nunca ficam todas de fora.
  await runTo(db, u, '2028-07-10');
  const { rows: euro } = await db.query<{ name: string; state: string; champion: boolean; teams: number; games: number; decider: boolean; first: string; last: string }>(`SELECT c.name, e.state, c.decider, e.champion_team_id IS NOT NULL champion, (SELECT count(*)::int FROM competitions.entry n WHERE n.edition_id = e.id) teams,
       count(*)::int games, min(f.world_day)::text "first", max(f.world_day)::text "last" FROM competitions.edition e JOIN competitions.competition c ON c.id = e.competition_id JOIN calendar.fixture f ON f.edition_id = e.id
       JOIN competitions.result r ON r.edition_id = e.id AND (r.round, r.slot, r.attempt) = (f.round, f.slot, f.attempt) WHERE c.name = $1 OR c.name LIKE 'Repescagem da Euro%' GROUP BY e.id, c.id ORDER BY 1`, [EURO.name]);
  assert.deepEqual(euro[0], { name: EURO.name, state: 'finished', decider: false, champion: true, teams: 24, games: 51, first: '2028-06-09', last: '2028-07-09' });
  assert.ok(euro.length === 2 && euro[1]!.state === 'finished' && euro[1]!.decider && !euro[1]!.champion && ['8 6', '12 9', '8 8'].includes(`${euro[1]!.teams} ${euro[1]!.games}`), JSON.stringify(euro[1]));
  assert.ok(euro[1]!.first === '2028-03-23' && ['2028-03-27', '2028-03-28'].includes(euro[1]!.last)) // dois caminhos acabam um dia antes;
  const { rows: squads } = await db.query<{ players: number; back: string; last: string }>(`SELECT count(*)::int players, (upper(x.period) - 1)::text back, (SELECT max(f.world_day)::text FROM calendar.fixture f JOIN competitions.edition e ON e.id = f.edition_id JOIN competitions.competition c ON c.id = e.competition_id AND c.name = $1
       WHERE x.team_id IN (f.home_team_id, f.away_team_id)) "last" FROM academy.call_up x WHERE lower(x.period) = '2028-06-02' GROUP BY x.team_id, x.period`, [EURO.name]);
  assert.equal(squads.length, 24);
  assert.ok(squads.every((x) => x.players === 26 && x.back >= x.last));
  assert.equal((await db.query(`SELECT 1 FROM calendar.fixture f JOIN calendar.fixture g ON g.world_day = f.world_day AND g.id > f.id AND ARRAY[f.home_team_id, f.away_team_id] && ARRAY[g.home_team_id, g.away_team_id]
     JOIN clubs.team t ON t.id = f.home_team_id AND t.club_id IS NULL`)).rowCount, 0);
});

test('África: as tabelas de novembro saem dos placares, a sede fica fora da conta e passam 21; na Concacaf, sete da repescagem', () => {
  const codes = AFRICA_GROUPS.flatMap((g) => g.teams.split(' '));
  // As seis que caíram na preliminar de março de 2026 não estão nos grupos.
  assert.deepEqual([...codes, 'CHA', 'DJI', 'MRI', 'SEY', 'STP', 'SWZ'].sort(), [...AFRICA_RANKING].sort());
  assert.equal(new Set(codes).size, 48);
  const pools = Object.fromEntries(AFRICA_GROUPS.flatMap((g) => { const t = g.teams.split(' '); return g.host ? [[g.key, t.slice(0, -1)], [`${g.key}_sede`, t.slice(-1)]] : [[g.key, t]]; })) as Record<string, string[]>;
  let seed = 0;
  const entrants = Object.keys(AFRICA_QUALIFIERS.pools).flatMap((pool) => pools[pool]!.map((teamId) => ({ teamId, pool, seed: ++seed, country: teamId }))), start = progress(AFRICA_QUALIFIERS, entrants, 7n, []);
  // Pontos e saldo publicados depois da quarta rodada: https://en.africatopsports.com/afcon-2027-qualifiers-all-group-standings-after-matchday-4/
  const table = (key: string) => start.stages.find((x) => x.key === key)!.groups[0]!.map((r) => `${r.teamId} ${r.points} ${r.goalsFor - r.goalsAgainst}`);
  assert.deepEqual([table('grupo_a'), table('grupo_h'), table('grupo_l')], [['MAR 12 9', 'GAB 6 1', 'NIG 3 -6', 'LES 3 -4'], ['UGA 6 1', 'LBY 5 1', 'BOT 4 0', 'TUN 3 -2'], ['GNB 10 7', 'NGA 7 0', 'MAD 2 -3', 'TAN 2 -4']]);
  assert.equal(start.games.length, 48);
  const end = progress(AFRICA_QUALIFIERS, entrants, 7n, start.games.map((g) => ({ round: g.round, slot: g.slot, leg: g.leg, homeScore: 0, awayScore: 0 }))), through = end.awards['copa_africana']!;
  assert.equal(through.length, 21);
  assert.ok(['KEN', 'UGA', 'TAN'].every((x) => !through.includes(x)) && through.includes('LBY') && !through.includes('BOT'));
  assert.throws(() => stageSizes({ ...AFRICA_QUALIFIERS, stages: AFRICA_QUALIFIERS.stages.map((s, i) => (i || s.kind !== 'groups' ? s : { ...s, played: [...s.played!, s.fixtures![0]![0]!.concat(1, 0) as never] })) }), /placares inválidos em grupo_a/);
  assert.ok([...CONCACAF_ENTRIES.semifinalistas, ...CONCACAF_ENTRIES.repescagem, ...CONCACAF_ENTRIES.liga_b].every((x) => x === 'GUF' || CONCACAF_RANKING.includes(x))); // a Guiana Francesa não é da FIFA
});

test('Copa da Ásia: a chave é a publicada, com o adversário dos terceiros conforme os grupos que classificam', () => {
  let seed = 0;
  const entrants = ASIA_GROUPS.flatMap((g) => g.teams.split(' ').map((teamId) => ({ teamId, pool: g.key, seed: ++seed, country: teamId }))), order = new Map(entrants.map((e) => [e.teamId, e.seed]));
  assert.equal(new Set(entrants.map((e) => e.teamId)).size, 24);
  assert.ok(entrants.every((e) => ASIA_RANKING.includes(e.teamId)));
  // Quem vem antes no grupo ganha; nos grupos A, C, D e F o terceiro ganha do último por mais gols.
  const goals = (h: string, a: string): number => (ASIA_GROUPS.some((g) => 'grupo_a grupo_c grupo_d grupo_f'.includes(g.key) && g.teams.slice(8) === `${[h, a].sort((x, y) => order.get(x)! - order.get(y)!).join(' ')}`) ? 5 : 1);
  const play = (p: Progress): StageResult[] => p.games.map((g) => { const home = order.get(g.homeTeamId)! < order.get(g.awayTeamId)!, n = goals(g.homeTeamId, g.awayTeamId); return { round: g.round, slot: g.slot, leg: g.leg, homeScore: home ? n : 0, awayScore: home ? 0 : n }; });
  const groups = progress(ASIA_CUP, entrants, 7n, []), last = progress(ASIA_CUP, entrants, 7n, play(groups)), pairs = last.games.filter((g) => g.stage === 'oitavas').map((g) => `${g.homeTeamId} ${g.awayTeamId}`);
  // Terceiros dos grupos A, C, D e F: 1D x 3F, 1B x 3D, 1C x 3A e 1A x 3C.
  assert.deepEqual(pairs, ['KUW SYR', 'AUS THA', 'UZB IRQ', 'JPN UAE', 'IRN OMA', 'KOR TJK', 'KSA KGZ', 'BHR QAT']);
  assert.equal(NATION_DATES[ASIA_CUP.name]!['grupo_a']![0], '2027-12-23');
  const bad = (thirds: Record<string, string>): Regulation => ({ ...ASIA_CUP, stages: ASIA_CUP.stages.map((s) => (s.kind === 'knockout' && s.slots ? { ...s, slots: { ...s.slots, thirds } } : s)) });
  assert.throws(() => stageSizes(bad({ ABCD: 'AACD' })), /chave inválida em oitavas/);
  assert.throws(() => progress(bad({ ABCD: 'BDAC' }), entrants, 7n, play(groups)), /terceiros de ACDF/);
});

test('eliminatórias: 46 seleções na Ásia, 35 na Concacaf e 54 na África, o ranking monta os confrontos e passam 18, 12 e 24', () => {
  for (const [r, total, groups, out] of [[ASIA_WORLD, 46, 9, 18], [CONCACAF_WORLD, 35, 6, 12], [AFRICA_NEXT, 54, 12, 24]] as const) {
    const w = WORLD_ENTRIES[r.name]!, list = [...w.segunda, ...w.primeira], entrants: Entrant[] = list.map((teamId, i) => ({ teamId, pool: w.segunda.includes(teamId) ? 'segunda' : 'primeira', seed: i + 1, country: teamId }));
    assert.equal(new Set(list).size, total);
    // Sempre ganha quem vem antes no ranking.
    const win = (p: Progress): StageResult[] => p.games.map((g) => { const home = list.indexOf(g.homeTeamId) < list.indexOf(g.awayTeamId); return { round: g.round, slot: g.slot, leg: g.leg, homeScore: home ? 1 : 0, awayScore: home ? 0 : 1 }; });
    const one = progress(r, entrants, 7n, []), two = progress(r, entrants, 7n, win(one)), end = progress(r, entrants, 7n, win(two));
    if (r === CONCACAF_WORLD) assert.ok(one.games.some((g) => [g.homeTeamId, g.awayTeamId].sort().join(' ') === [list[13]!, list[34]!].sort().join(' ')));
    assert.ok(one.stages[0]!.ties.every((t) => [t.homeTeamId, t.awayTeamId].filter((x) => list.indexOf(x) < w.segunda.length + w.primeira.length / 2).length === 1));
    assert.equal(two.stages[1]!.groups.length, groups);
    assert.deepEqual([end.finished, Object.values(end.awards)[0]!.length], [true, out]);
  }
});
