import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { foundUniverse } from '../src/app/world/found.ts';
import { recordResult, regulations, type GameResult } from '../src/modules/competitions/contract.ts';
import { cupExitOf } from '../src/app/world/cup-exit.ts';
import { conmebolPlacesOf, openNextContinental, openNextRecopa } from '../src/app/world/continental.ts';
import { openNextCups, openNextDivisions, windowOf } from '../src/app/world/divisions.ts';
import { closeMonth } from '../src/app/world/finance.ts';
import { editionStandings } from '../src/app/reads.ts';
import { Standings } from '../src/api/v1.ts';
import { inTx } from '../src/platform/db.ts';
import { turnSeason } from '../src/app/world/season.ts';
import { openEuropeanSeasons } from '../src/app/world/europe-season.ts';
import { freshDb } from './support.ts';

/** Os torneios de seleções têm os testes deles (nations.test.ts). */
const NATIONS_SQL = regulations.NATIONS.map((r) => `'${r.name}'`).join(', ');

test('datas das divisões: no ano, em ordem, fora das datas FIFA na Série A, e no mesmo dia da semana em outro ano', () => {
  const divisions = [regulations.SERIE_A, regulations.SERIE_B, regulations.SERIE_C, regulations.SERIE_C_28, regulations.SERIE_D, regulations.COPA_DO_BRASIL, regulations.SUPERCOPA, ...regulations.STATES,
    ...regulations.SOUTH_AMERICA.flatMap((x) => [x.league, ...x.cups]), ...regulations.WORLD_CALENDAR.map((x) => x.league), regulations.LIBERTADORES, regulations.SUDAMERICANA, regulations.RECOPA, regulations.CONCACAF_CHAMPIONS, ...Object.values(regulations.NATIONAL_CUPS)];
  for (const r of divisions) for (const y of [2027, 2028, 2033, 2040]) {
    const w = windowOf(r, String(y)), days = Object.values(w.stages!).flat();
    assert.ok(days.every((d) => d.startsWith(`${y}-`)), `${r.name} ${y}`);
    assert.deepEqual(Object.keys(w.stages!), r.stages.map((s) => s.key));
    const first = windowOf(r, '2027');
    assert.deepEqual(days.map((d) => new Date(d).getUTCDay()), Object.values(first.stages!).flat().map((d) => new Date(d).getUTCDay()));
    for (const list of Object.values(w.stages!)) for (const [i, d] of list.entries()) if (i) assert.ok(Date.parse(d) - Date.parse(list[i - 1]!) >= 3 * 86_400_000, `${r.name}: ${d}`);
  }
  const copa = Object.entries(windowOf(regulations.COPA_DO_BRASIL, '2027').stages!).flatMap(([k, days]) => (['fase5', 'oitavas', 'quartas', 'semifinal'].includes(k) ? days : []));
  for (const r of divisions.slice(0, 4)) for (const d of windowOf(r, '2027').stages!['liga']!) assert.ok(copa.every((c) => Math.abs(Date.parse(c) - Date.parse(d)) >= 3 * 86_400_000), `${r.name}: ${d} na data da Copa`);
  const fifa = [['2027-03-22', '2027-03-30'], ['2027-06-07', '2027-06-15'], ['2027-09-20', '2027-10-05'], ['2027-11-08', '2027-11-16']] as const;
  for (const d of windowOf(regulations.SERIE_A, '2027').stages!['liga']!) assert.ok(!fifa.some(([a, b]) => d >= a && d <= b), d);
});

test('as quatro divisões do Brasil: um ano de resultados, acesso e queda, e o ano seguinte com a Série C em 28 clubes', async (t) => {
  const db = await freshDb(t), u = await foundUniverse(db, 'real', 7, { name: 'Brasil', leagues: regulations.WORLD_CALENDAR.map((x) => x.code) });
  // Só os resultados, sem simular os dias: o que se confere aqui é o caminho das vagas de uma temporada à outra.
  await inTx(db, async (tx) => {
    const queue = (await tx.query<Omit<GameResult, 'homeScore' | 'awayScore'>>(
      `SELECT f.edition_id "editionId", f.round, f.slot, f.attempt, f.home_team_id "homeTeamId", f.away_team_id "awayTeamId" FROM calendar.fixture f
       JOIN competitions.edition e ON e.id = f.edition_id JOIN competitions.competition c ON c.id = e.competition_id LEFT JOIN world.country k ON k.id = c.country_id
       WHERE e.regulation_id IS NOT NULL AND (k.code IS NULL OR k.code <> ALL($1)) ORDER BY f.world_day, f.id`, [[...regulations.EUROPE, ...regulations.AUTUMN_SINGLE].map((e) => e.code)])).rows;
    for (const [i, g] of queue.entries()) for (const o of await recordResult(tx, { ...g, homeScore: (i + 1) * 7919 % 4, awayScore: ((i + 1) * 7919 >> 3) % 3 }))
      queue.push(...o.games.map((x) => ({ editionId: o.editionId, round: x.round, slot: x.slot, attempt: x.attempt, homeTeamId: x.homeTeamId, awayTeamId: x.awayTeamId })));
  });
  const { rows: ends } = await db.query<{ tier: number; state: string; teams: number; up: number; down: number }>(
    `SELECT c.tier, e.state, count(s.*)::int teams, count(*) FILTER (WHERE s.outcome = 'promoted')::int up, count(*) FILTER (WHERE s.outcome = 'relegated')::int down
     FROM competitions.edition e JOIN competitions.competition c ON c.id = e.competition_id LEFT JOIN competitions.final_standing s ON s.edition_id = e.id
     WHERE c.country_id = (SELECT id FROM world.country WHERE universe_id = c.universe_id AND code = 'BRA') AND c.category = 'men_first' AND c.tier IS NOT NULL AND e.season = '2027' AND e.regulation_id IS NOT NULL GROUP BY 1, 2 ORDER BY 1`);
  assert.deepEqual(ends, [[1, 20, 0, 4], [2, 20, 4, 4], [3, 24, 4, 2], [4, 96, 6, 0]].map(([tier, teams, up, down]) => ({ tier, state: 'finished', teams, up, down })));
  const country = u.leagues[0]!.countryId, ask = { universeId: u.universeId, countryId: country, code: 'BRA', season: '2027', nextSeason: '2028', seed: '7' };
  assert.deepEqual([await inTx(db, (tx) => openNextDivisions(tx, ask)), await inTx(db, (tx) => openNextDivisions(tx, ask))], [4, 0]);
  assert.deepEqual([await inTx(db, (tx) => openNextCups(tx, ask)), await inTx(db, (tx) => openNextCups(tx, ask))], [28, 0]);
  // Os vizinhos: cada liga acabou, com todos na classificação, e o ano seguinte tem os mesmos clubes. Dez deles têm a segunda divisão, três com o mata-mata: test/world-seconds.test.ts confere.
  const { rows: near } = await db.query<{ id: string; code: string; name: string; state: string; n: number }>(
    `SELECT k.id, k.code, c.name, e.state, (SELECT count(*)::int FROM competitions.final_standing s WHERE s.edition_id = e.id) n FROM competitions.competition c JOIN competitions.edition e ON e.competition_id = c.id JOIN world.country k ON k.id = c.country_id
     WHERE k.code = ANY($1) AND e.season = '2027' AND c.tier = 1 ORDER BY k.code`, [[...regulations.SOUTH_AMERICA, ...regulations.WORLD_CALENDAR].map((x) => x.code)]);
  assert.deepEqual(near.map((x) => [x.code, x.state, x.n]), [...regulations.SOUTH_AMERICA, ...regulations.WORLD_CALENDAR].sort((a, b) => (a.code < b.code ? -1 : 1)).map((x) => [x.code, 'finished', x.league.pools['clubes']]));
  for (const x of near) {
    const next = { ...ask, countryId: x.id, code: x.code };
    assert.deepEqual([await inTx(db, (tx) => openNextDivisions(tx, next)), await inTx(db, (tx) => openNextCups(tx, next))], [{ IRL: 3, FIN: 3, EST: 3, GEO: 4, ISL: 2, FRO: 2, MEX: 2, KOR: 3, NOR: 3, SWE: 3, ARG: 2, URU: 2, CHI: 2, COL: 2, ECU: 2, PER: 2, PAR: 2 }[x.code] ?? 1, x.code === 'BOL' || x.code === 'URU' ? 1 : 0], x.code);
  }
  // Libertadores e Sul-Americana: jogadas até o fim, com os caminhos de uma na outra, e reabertas com os classificados do ano.
  const cups = async (season: string) => (await db.query<{ name: string; state: string; pools: Record<string, number>; countries: Record<string, number>; feeds: number }>(
    `SELECT c.name, e.state, (SELECT count(*)::int FROM competitions.feed f WHERE f.to_edition_id = e.id) feeds, (SELECT json_object_agg(pool, n) FROM (SELECT pool, count(*) n FROM competitions.entry WHERE edition_id = e.id GROUP BY 1) x) pools,
       (SELECT json_object_agg(country, n) FROM (SELECT country, count(*) n FROM competitions.entry WHERE edition_id = e.id GROUP BY 1) x) countries
     FROM competitions.competition c JOIN competitions.edition e ON e.competition_id = c.id WHERE c.country_id IS NULL AND c.name NOT LIKE '%UEFA' AND c.name NOT IN (${NATIONS_SQL}) AND e.season = $1 ORDER BY c.name`, [season])).rows;
  assert.deepEqual((await cups('2027')).map((x) => [x.name, x.state, x.pools, x.feeds]), [
    ['Copa Libertadores', 'finished', { grupos: 28, fase2: 13, fase1: 6 }, 0], ['Copa Sul-Americana', 'finished', { grupos: 12, fase1: 32, libertadores_fase3: 4, libertadores_terceiros: 8 }, 2], ['Recopa Sul-Americana', 'finished', { campeoes: 2 }, 0]]);
  // Numa copa terminada todos menos o campeão foram eliminados, cada um numa fase do regulamento; quem perdeu confronto tem o nome de quem o tirou.
  const exits = await inTx(db, async (tx) => {
    const { rows } = await tx.query<{ id: string; format: string; champion: string; team: string; name: string }>(
      `SELECT e.id, c.format, e.champion_team_id champion, n.team_id team, c.name FROM competitions.edition e JOIN competitions.competition c ON c.id = e.competition_id JOIN competitions.entry n ON n.edition_id = e.id
       WHERE e.season = '2027' AND e.state = 'finished' AND c.format <> 'league' AND c.name IN ('Copa Libertadores', 'Copa do Brasil') ORDER BY c.name, n.team_id`);
    const out = [];
    for (const r of rows) out.push({ ...r, exit: await cupExitOf(tx, { id: r.id, format: r.format, championTeamId: r.champion, finished: true }, r.team) });
    return out;
  });
  assert.ok(exits.length > 100);
  assert.deepEqual(exits.filter((x) => (x.exit === null) !== (x.team === x.champion)).map((x) => [x.name, x.team]), []);
  const lib = exits.filter((x) => x.name === 'Copa Libertadores' && x.exit);
  assert.ok(lib.some((x) => x.exit!.round === null && x.exit!.stage === 'grupos') && lib.some((x) => x.exit!.byTeamId !== null && x.exit!.stage === 'final'), JSON.stringify(lib.map((x) => x.exit!.stage)));
  // Numa copa simples a fase tem nome pelo que faltava para a final: um vice, dois semifinalistas.
  const stagesOf = (name: string) => exits.filter((x) => x.name === name && x.exit).map((x) => x.exit!.stage);
  assert.deepEqual(['final', 'semifinal'].map((k) => stagesOf('Copa do Brasil').filter((s) => s === k).length), [1, 2]);
  assert.ok(lib.filter((x) => x.exit!.round === null).every((x) => x.exit!.position !== null));
  // O resumo da temporada promete a vaga antes de as copas serem montadas: tem de ser a mesma que sai depois.
  const { rows: top } = await db.query<{ team: string }>(
    `SELECT s.team_id team FROM competitions.final_standing s JOIN competitions.edition e ON e.id = s.edition_id AND e.season = '2027' JOIN competitions.competition c ON c.id = e.competition_id AND c.tier = 1 AND c.category = 'men_first'
     JOIN world.country k ON k.id = c.country_id WHERE k.code = 'BRA' ORDER BY s.position`);
  const promised = await inTx(db, async (tx) => { const out: string[][] = []; for (const x of top) out.push((await conmebolPlacesOf(tx, ask.universeId, '2027', x.team, 'BRA'))!); return out; });
  assert.deepEqual([await inTx(db, (tx) => openNextContinental(tx, ask)), await inTx(db, (tx) => openNextContinental(tx, ask))], [2, 0]);
  assert.deepEqual([await inTx(db, (tx) => openNextRecopa(tx, ask)), await inTx(db, (tx) => openNextRecopa(tx, ask))], [1, 0]);
  // Brasil, sem contar os campeões das duas copas: os primeiros da Série A vão aos grupos, e o vice da Copa do Brasil começa na fase 2, a não ser que a colocação na liga já o leve aos grupos.
  const { rows: brazil } = await db.query<{ pool: string; place: number; vice: boolean; cup: boolean; holder: boolean }>(
    `SELECT x.pool, s.position place, EXISTS (SELECT 1 FROM competitions.award a JOIN competitions.edition f ON f.id = a.edition_id JOIN competitions.competition d ON d.id = f.competition_id WHERE d.name = 'Copa do Brasil' AND a.award = 'libertadores_previa' AND a.team_id = x.team_id) vice,
       EXISTS (SELECT 1 FROM competitions.edition f JOIN competitions.competition d ON d.id = f.competition_id WHERE d.name = 'Copa do Brasil' AND f.season = '2027' AND f.champion_team_id = x.team_id) cup,
       EXISTS (SELECT 1 FROM competitions.edition f JOIN competitions.competition d ON d.id = f.competition_id WHERE d.country_id IS NULL AND d.name <> 'Recopa Sul-Americana' AND f.season = '2027' AND f.champion_team_id = x.team_id) holder
     FROM competitions.entry x JOIN competitions.edition e ON e.id = x.edition_id JOIN competitions.competition c ON c.id = e.competition_id
       LEFT JOIN (competitions.final_standing s JOIN competitions.edition g ON g.id = s.edition_id AND g.season = '2027' JOIN competitions.competition l ON l.id = g.competition_id AND l.tier = 1 AND l.category = 'men_first' JOIN world.country k ON k.id = l.country_id AND k.code = 'BRA') ON s.team_id = x.team_id
     WHERE c.name = 'Copa Libertadores' AND e.season = '2028' AND x.country = 'BRA' ORDER BY s.position`);
  const entered = await inTx(db, async (tx) => { const out: string[][] = []; for (const x of top) out.push((await tx.query<{ name: string }>(
    `SELECT c.name FROM competitions.entry n JOIN competitions.edition e ON e.id = n.edition_id AND e.season = '2028' JOIN competitions.competition c ON c.id = e.competition_id AND c.country_id IS NULL
     WHERE n.team_id = $1 AND c.name IN ('Copa Libertadores', 'Copa Sul-Americana') ORDER BY c.name`, [x.team])).rows.map((r) => r.name)); return out; });
  assert.deepEqual(promised, entered);
  assert.ok(promised.some((p) => p[0] === 'Copa Libertadores') && promised.some((p) => !p.length));
  assert.equal(brazil.filter((b) => b.cup).length, 1);
  t.diagnostic(JSON.stringify(brazil));
  const byPlace = brazil.filter((b) => !b.cup && !b.holder), direct = byPlace.filter((b) => b.pool === 'grupos'), early = byPlace.filter((b) => b.pool === 'fase2');
  // O campeão e o vice da copa podem vir de fora da Série A: aí não têm colocação nela, e entram nos grupos e na fase 2.
  assert.ok(brazil.every((b) => b.place !== null || (b.vice && b.pool === 'fase2') || (b.cup && b.pool === 'grupos')) && early.length === 2, JSON.stringify(brazil));
  // Quem vai direto terminou a liga à frente de quem começa antes, vice da copa ou não.
  assert.ok(Math.max(...direct.map((b) => b.place)) < Math.min(...early.map((b) => b.place ?? Infinity)), JSON.stringify(byPlace));
  assert.ok(byPlace.some((b) => b.vice) || brazil.some((b) => b.vice && b.holder), 'o vice da copa está na Libertadores');
  const after = await cups('2028'), sum = (o: Record<string, number>): number => Object.values(o).reduce((a, b) => a + b, 0);
  assert.deepEqual(after.map((x) => [x.state, x.pools, x.feeds]), [['scheduled', { grupos: 28, fase2: 13, fase1: 6 }, 0], ['scheduled', { grupos: 12, fase1: 32 }, 2], ['scheduled', { campeoes: 2 }, 0]]);
  // Recopa: o campeão da Libertadores, que decide em casa, contra o da Sul-Americana.
  const { rows: recopa } = await db.query<{ seed: number; won: string }>(`SELECT x.seed, d.name won FROM competitions.entry x JOIN competitions.edition e ON e.id = x.edition_id JOIN competitions.competition c ON c.id = e.competition_id
    JOIN competitions.edition f ON f.champion_team_id = x.team_id AND f.season = '2027' JOIN competitions.competition d ON d.id = f.competition_id AND d.country_id IS NULL AND d.name <> c.name WHERE c.name = 'Recopa Sul-Americana' AND e.season = '2028' ORDER BY x.seed`);
  assert.deepEqual(recopa.map((x) => x.won), ['Copa Libertadores', 'Copa Sul-Americana']);
  assert.deepEqual([sum(after[0]!.countries), Object.keys(after[0]!.countries).length, after[1]!.countries], [47, 10, { ARG: 6, BRA: 6, BOL: 4, CHI: 4, COL: 4, ECU: 4, PAR: 4, PER: 4, URU: 4, VEN: 4 }]);
  const one = async (sql: string) => (await db.query<{ n: number }>(sql)).rows[0]!.n;
  assert.equal(await one(`SELECT count(*)::int n FROM (SELECT x.team_id FROM competitions.entry x JOIN competitions.edition e ON e.id = x.edition_id JOIN competitions.competition c ON c.id = e.competition_id WHERE c.country_id IS NULL AND c.name <> 'Recopa Sul-Americana' AND e.season = '2028' GROUP BY 1 HAVING count(*) > 1) y`), 0, 'ninguém nas duas');
  // Campeões das ligas e das duas copas estão na Libertadores seguinte.
  assert.equal(await one(`SELECT count(*)::int n FROM competitions.edition e JOIN competitions.competition c ON c.id = e.competition_id WHERE e.season = '2027' AND c.category = 'men_first' AND (c.tier = 1 AND e.state = 'finished' AND NOT EXISTS (SELECT 1 FROM world.country k WHERE k.id = c.country_id AND k.code IN (${regulations.WORLD_CALENDAR.map((x) => `'${x.code}'`).join(', ')})) OR c.country_id IS NULL) AND c.name <> 'Recopa Sul-Americana' AND c.name NOT LIKE '%UEFA' AND c.name NOT IN (${NATIONS_SQL})
    AND NOT EXISTS (SELECT 1 FROM competitions.entry x JOIN competitions.edition f ON f.id = x.edition_id JOIN competitions.competition d ON d.id = f.competition_id WHERE d.name = 'Copa Libertadores' AND f.season = '2028' AND x.team_id = e.champion_team_id)`), 0);
  // Prêmios das duas copas: pagos no fechamento do mês, uma vez só, a quem chegou a cada fase, e o título ao campeão.
  const paid = async () => (await db.query<{ cup: string; posts: number; titles: number; clubs: number; champion: boolean }>(
    `SELECT split_part(t.idempotency_key, ':', 3) cup, count(*)::int posts, count(*) FILTER (WHERE t.idempotency_key LIKE '%:final:passou:%')::int titles, count(DISTINCT t.club_id)::int clubs,
       bool_or(t.idempotency_key LIKE '%:final:passou:%' AND t.club_id = (SELECT m.club_id FROM competitions.edition e JOIN competitions.competition c ON c.id = e.competition_id JOIN clubs.team m ON m.id = e.champion_team_id
         WHERE c.country_id IS NULL AND e.season = '2027' AND c.name = split_part(t.idempotency_key, ':', 3))) champion
     FROM finance.transaction t WHERE t.idempotency_key LIKE 'prize:2027:Copa Libertadores:%' OR t.idempotency_key LIKE 'prize:2027:Copa Sul-Americana:%' GROUP BY 1 ORDER BY 1`)).rows;
  await inTx(db, (tx) => closeMonth(tx, u.universeId, '2027-12-31'));
  const prizes = await paid();
  await inTx(db, (tx) => closeMonth(tx, u.universeId, '2028-01-31'));
  assert.deepEqual(prizes.map((x) => [x.cup, x.titles, x.champion]), [['Copa Libertadores', 1, true], ['Copa Sul-Americana', 1, true]]);
  assert.deepEqual(await paid(), prizes);
  // A tabela anual e as zonas chegam a quem lê a liga.
  const user = (await db.query<{ id: string }>(`INSERT INTO identity.app_user (handle) VALUES ('torcedor') RETURNING id`)).rows[0]!.id;
  const read = async (country: string) => Standings.parse(await editionStandings(db, user, (await db.query<{ id: string }>(
    `SELECT e.id FROM competitions.edition e JOIN competitions.competition c ON c.id = e.competition_id JOIN world.country k ON k.id = c.country_id WHERE k.code = $1 AND c.tier = 1 AND c.category = 'men_first' AND e.season = '2027'`, [country])).rows[0]!.id));
  const [brasileirao, argentina] = [await read('BRA'), await read('ARG')];
  assert.deepEqual([brasileirao.annual, brasileirao.zones, brasileirao.stages![0]!.zones.map((z) => z.key)], [null, null, [null, 'libertadores_grupos', 'libertadores_previa', 'sudamericana', 'relegated']]);
  assert.deepEqual([argentina.annual!.table.length, argentina.annual!.table[0]!.position, argentina.stages![0]!.zones.map((z) => z.key)], [30, 1, ['apertura_oitavas']]);
  // Nenhuma equipe joga duas vezes em menos de três dias.
  assert.equal(await one('SELECT count(*)::int n FROM (SELECT world_day - lag(world_day) OVER (PARTITION BY team_id ORDER BY world_day) gap FROM calendar.team_day) g WHERE gap < 3'), 0);
  // O torneio continental fica na data: quem dá lugar é a liga, que joga depois.
  const { rows: [late] } = await db.query<{ cup: number; league: number }>(`SELECT max(far) FILTER (WHERE name = 'Copa Libertadores' AND stage LIKE 'fase%')::int cup, count(*) FILTER (WHERE name = 'Série A do Brasil' AND far > 2)::int league FROM (
     SELECT c.name, f.stage, (SELECT min(abs(f.world_day - x)) FROM unnest(d.days) x) far FROM calendar.fixture f JOIN calendar.stage_days d ON d.edition_id = f.edition_id AND d.stage = f.stage
     JOIN competitions.edition e ON e.id = f.edition_id JOIN competitions.competition c ON c.id = e.competition_id WHERE e.season = '2027') x`);
  assert.ok(late!.cup <= 3, `fase prévia ${late!.cup} dias fora da data`);
  assert.ok(late!.league > 0 && late!.league < 60, `${late!.league} jogos da Série A remarcados`);
  // Estaduais: todos acabam; quem cai sai se há clube do estado de fora, e o número de clubes não muda.
  const { rows: states } = await db.query<{ name: string; region: string; season: string; state: string; n: number; down: number; stayed: number; other: number }>(
    `SELECT c.name, c.region, e.season, e.state, count(*)::int n, (SELECT count(*)::int FROM competitions.award a WHERE a.edition_id = e.id AND a.award = 'relegated') down, count(*) FILTER (WHERE k.region <> c.region)::int other,
       count(*) FILTER (WHERE EXISTS (SELECT 1 FROM competitions.award a JOIN competitions.edition f ON f.id = a.edition_id WHERE f.competition_id = c.id AND f.season = '2027' AND a.award = 'relegated' AND a.team_id = x.team_id))::int stayed
     FROM competitions.competition c JOIN competitions.edition e ON e.competition_id = c.id JOIN competitions.entry x ON x.edition_id = e.id JOIN clubs.team t ON t.id = x.team_id JOIN clubs.club k ON k.id = t.club_id
     WHERE c.region IS NOT NULL GROUP BY c.name, c.region, e.id ORDER BY e.season, c.name`);
  assert.deepEqual([states.length, new Set(states.map((x) => x.region)).size], [2 * regulations.STATES.length, regulations.STATES.filter((r) => !r.name.startsWith('Copa')).length]); // SC e SP têm também a copa do 2º semestre
  for (const x of states) {
    const r = regulations.STATES.find((y) => y.name === x.name)!;
    assert.deepEqual([x.n, x.other, x.state], [r.pools['clubes'], 0, x.season === '2027' ? 'finished' : 'scheduled'], x.name);
    if (x.season === '2027') assert.ok(x.name.startsWith('Copa') ? x.down === 0 : x.down >= 1, x.name); // as copas não rebaixam
  }
  assert.ok(states.some((x) => x.season === '2028' && x.stayed === 0), 'alguém subiu');
  const pools = async (name: string, season: string) => (await db.query<{ p: string }>(
    `SELECT x.pool || ' ' || count(*) || ' ' || coalesce(string_agg(DISTINCT d.tier::text, ',' ORDER BY d.tier::text), '-') p FROM competitions.entry x JOIN competitions.edition e ON e.id = x.edition_id JOIN competitions.competition c ON c.id = e.competition_id
     LEFT JOIN (competitions.entry y JOIN competitions.edition f ON f.id = y.edition_id JOIN competitions.competition d ON d.id = f.competition_id AND d.tier IS NOT NULL) ON y.team_id = x.team_id AND f.season = e.season
     WHERE c.name = $1 AND e.season = $2 GROUP BY x.pool ORDER BY min(x.seed)`, [name, season])).rows.map((r) => r.p);
  assert.deepEqual((await pools('Copa do Brasil', '2027')).map((p) => p.split(' ').slice(0, 2).join(' ')), ['serie_a 20', 'fase3 8', 'fase2 60', 'fase1 40']);
  assert.equal((await pools('Copa do Brasil', '2027'))[0], 'serie_a 20 1');
  assert.deepEqual(await pools('Copa do Brasil', '2028'), ['serie_a 20 1', 'fase3 8 2', 'fase2 60 2,3,4', 'fase1 40 4']);
  // A Supercopa de 2028 tem o campeão da Série A e o da Copa do Brasil, ou o vice da Série A se for o mesmo clube.
  const names = async (sql: string) => (await db.query<{ n: string }>(sql)).rows.map((r) => r.n);
  const [league, runnerUp] = await names(`SELECT s.team_id n FROM competitions.final_standing s JOIN competitions.edition e ON e.id = s.edition_id JOIN competitions.competition c ON c.id = e.competition_id WHERE c.name = 'Série A do Brasil' ORDER BY s.position LIMIT 2`);
  const [copa] = await names(`SELECT e.champion_team_id n FROM competitions.edition e JOIN competitions.competition c ON c.id = e.competition_id WHERE c.name = 'Copa do Brasil' AND e.season = '2027' AND e.state = 'finished'`);
  assert.ok(copa);
  assert.deepEqual(await names(`SELECT x.team_id n FROM competitions.entry x JOIN competitions.edition e ON e.id = x.edition_id JOIN competitions.competition c ON c.id = e.competition_id WHERE c.name = 'Supercopa Rei' AND e.season = '2028' ORDER BY x.seed`),
    [league, copa === league ? runnerUp : copa]);
  const { rows: next } = await db.query<{ tier: number; name: string; n: number }>(
    `SELECT c.tier, r.version || '/' || e.entrants name, count(*)::int n FROM competitions.edition e JOIN competitions.competition c ON c.id = e.competition_id JOIN competitions.regulation r ON r.id = e.regulation_id
     JOIN competitions.entry x ON x.edition_id = e.id WHERE c.country_id = $1 AND c.tier IS NOT NULL AND e.season = '2028' GROUP BY 1, 2 ORDER BY 1`, [country]);
  assert.deepEqual(next.map((r) => [r.tier, r.name, r.n]), [[1, '2027/20', 20], [2, '2027/20', 20], [3, '2028/28', 28], [4, '2027/96', 96]]);
  // Quem subiu ou caiu está mesmo na divisão vizinha, e ninguém está em duas. Quem foi ao mata-mata entre divisões é conferido em world-seconds.
  const { rows: wrong } = await db.query(`SELECT 1 FROM competitions.final_standing s JOIN competitions.edition e ON e.id = s.edition_id JOIN competitions.competition c ON c.id = e.competition_id
     LEFT JOIN (competitions.entry x JOIN competitions.edition f ON f.id = x.edition_id AND f.season = '2028' JOIN competitions.competition d ON d.id = f.competition_id AND d.tier IS NOT NULL AND d.category = 'men_first') ON x.team_id = s.team_id
     WHERE c.category = 'men_first' AND d.tier IS DISTINCT FROM c.tier + CASE s.outcome WHEN 'promoted' THEN -1 WHEN 'relegated' THEN 1 ELSE 0 END
       AND NOT EXISTS (SELECT 1 FROM competitions.entry m JOIN competitions.edition g ON g.id = m.edition_id JOIN competitions.competition o ON o.id = g.competition_id WHERE o.decider AND m.team_id = s.team_id)`);
  assert.equal(wrong.length, 0);
});

test('estaduais no calendário de 2027: cabem entre janeiro e março, e ninguém joga com menos de três dias de descanso', async (t) => {
  const db = await freshDb(t);
  await foundUniverse(db, 'real', 11, { name: 'Brasil' });
  const { rows: tight } = await db.query(`SELECT 1 FROM (SELECT world_day - lag(world_day) OVER (PARTITION BY team_id ORDER BY world_day) gap FROM calendar.team_day) x WHERE gap < 3`);
  assert.equal(tight.length, 0);
  // O estadual não tira a Copa do Brasil da data: só joga em outro dia quem está nos dois.
  const { rows: copa } = await db.query<{ share: number }>(`SELECT avg((f.world_day = d.days[f.round])::int)::float share FROM calendar.fixture f JOIN competitions.edition e ON e.id = f.edition_id JOIN competitions.competition c ON c.id = e.competition_id
     JOIN calendar.stage_days d ON d.edition_id = e.id AND d.stage = f.stage WHERE c.region IS NOT NULL`);
  assert.ok(copa[0]!.share > .7, `só ${copa[0]!.share} dos jogos de estadual na data-base`);
  const { rows } = await db.query<{ name: string; region: string | null; stage: string; far: number; exact: number; late: string }>(
    `SELECT c.name, c.region, f.stage, max(abs(f.world_day - d.days[f.round]))::int far, round(avg((f.world_day = d.days[f.round])::int) * 100)::int exact, max(f.world_day)::text late FROM calendar.fixture f JOIN competitions.edition e ON e.id = f.edition_id JOIN competitions.competition c ON c.id = e.competition_id
     JOIN calendar.stage_days d ON d.edition_id = e.id AND d.stage = f.stage WHERE c.region IS NOT NULL OR c.name = 'Série A do Brasil' GROUP BY 1, 2, 3 ORDER BY 1`);
  assert.equal(rows.length, regulations.STATES.length + 1);
  t.diagnostic(rows.map((r) => `${r.name}: ${r.exact}% na data-base, até ${r.far} dias dela, último em ${r.late}`).join('; '));
  // O Amapá só começa no fim de janeiro, como na tabela real, e por isso a primeira fase entra em março.
  // As copas do 2º semestre são de outra época: a última acaba em 5 de dezembro.
  for (const r of rows) if (r.region) assert.ok(r.late <= (r.name.startsWith('Copa') ? '2027-12-05' : r.region === 'AP' ? '2027-03-10' : '2027-02-28'), `${r.name}: ${r.late}`);
});

for (const [code, sizes, moved, what] of [['SEN', [16, 16], 2, 'país ligado um a um com duas divisões'], ['CIV', [16, 28], 2, 'segunda divisão em dois grupos, o vencedor de cada um sobe'], ['MDA', [8, 11], 2, 'primeira divisão de três turnos'], ['NIR', [12, 16], 1, 'tabela dividida em metade de cima e de baixo'], ['KUW', [12, 7], Number(/"KUW": \[[^\]]*?(\d+)\s*\]/.exec(readFileSync(new URL('../src/app/universe/second-divisions.json', import.meta.url), 'utf8'))![1]), 'país com copa de participantes listados'], ['AND', [10, 8], 1, 'copa com folgas e a segunda divisão junto'], ['QAT', [12, 12], 0, 'segunda divisão sem acesso, com a primeira de regulamento próprio'], ['HKG', [11, 14], Number(/"HKG": \[[^\]]*?(\d+)\s*\]/.exec(readFileSync(new URL('../src/app/universe/second-divisions.json', import.meta.url), 'utf8'))![1]), 'país com copa nacional']] as const) test(`${what}: sobe e cai o que a fonte diz, e a virada não inventa copa`, async (t) => {
  const db = await freshDb(t), u = await foundUniverse(db, 'real', 7, { name: code, leagues: [code] });
  const divisions = async (season: string): Promise<string[][]> => (await db.query<{ teams: string[] }>(
    `SELECT (SELECT array_agg(n.team_id::text ORDER BY n.team_id) FROM competitions.entry n WHERE n.edition_id = e.id) teams FROM competitions.edition e JOIN competitions.competition c ON c.id = e.competition_id
     JOIN world.country k ON k.id = c.country_id WHERE c.universe_id = $1 AND k.code = $3 AND c.category = 'men_first' AND c.tier IS NOT NULL AND e.season = $2 ORDER BY c.tier`, [u.universeId, season, code])).rows.map((r) => r.teams);
  await inTx(db, async (tx) => {
    const { rows } = await tx.query<Omit<GameResult, 'homeScore' | 'awayScore'>>(
      `SELECT f.edition_id "editionId", f.round, f.slot, f.attempt, f.home_team_id "homeTeamId", f.away_team_id "awayTeamId" FROM calendar.fixture f JOIN competitions.edition e ON e.id = f.edition_id
       JOIN competitions.competition c ON c.id = e.competition_id JOIN world.country k ON k.id = c.country_id WHERE c.universe_id = $1 AND k.code = $2 AND c.category = 'men_first' AND (c.tier IS NOT NULL OR $2 = 'QAT') ORDER BY f.world_day, f.id`, [u.universeId, code]);
    // A fase final em grupos só existe quando a regular acaba: os jogos que o resultado abre entram na fila.
    const queue: Omit<GameResult, 'homeScore' | 'awayScore'>[] = [...rows];
    for (const [i, g] of queue.entries()) {
      // Na copa do Catar não há empate: o teste não joga pênaltis.
      const away = ((i + 1) * 7919 >> 3) % 3, home = (i + 1) * 7919 % 4, drawn = code === 'QAT' && home === away;
      for (const o of await recordResult(tx, { ...g, homeScore: drawn ? home + 1 : home, awayScore: away })) queue.push(...o.games.map((x) => ({ ...x, editionId: o.editionId })));
    }
    // O Catar joga de agosto a maio: a temporada vira em junho.
    if (code === 'QAT') {
      const { rows: [w] } = await tx.query<{ seed: string }>('SELECT seed FROM world.universe WHERE id = $1', [u.universeId]);
      await openEuropeanSeasons(tx, { id: u.universeId, seed: w!.seed, day: '2027-06-30' });
      return;
    }
    // O relógio só anda um dia por vez; para a virada sozinha, pula-se o ano.
    await tx.query('SET LOCAL session_replication_role = replica');
    await tx.query(`UPDATE world.universe SET current_day = '2027-12-31' WHERE id = $1`, [u.universeId]);
    await tx.query('SET LOCAL session_replication_role = origin');
    await turnSeason(tx, u.universeId, '2027-12-31');
  });
  const [was, now] = [await divisions('2027'), await divisions('2028')];
  assert.deepEqual(now.map((d) => d.length), sizes);
  assert.deepEqual([now[0]!.filter((x) => was[1]!.includes(x)).length, now[1]!.filter((x) => was[0]!.includes(x)).length], [moved, moved]);
  assert.equal((await db.query(`SELECT 1 FROM competitions.competition c JOIN world.country k ON k.id = c.country_id WHERE c.universe_id = $1 AND k.code = $2 AND c.format = 'cup' AND c.category = 'men_first'`, [u.universeId, code])).rowCount, 0);
  // A copa de verdade é aberta nos dois anos, com os clubes da primeira divisão de cada um.
  const cups = (await db.query<{ teams: string[]; season: string }>(
    `SELECT e.season, (SELECT array_agg(n.team_id::text ORDER BY n.team_id) FROM competitions.entry n WHERE n.edition_id = e.id) teams FROM competitions.edition e JOIN competitions.competition c ON c.id = e.competition_id
     JOIN world.country k ON k.id = c.country_id WHERE c.universe_id = $1 AND k.code = $2 AND c.category = 'men_first' AND c.format = 'staged' AND c.tier IS NULL ORDER BY e.season`, [u.universeId, code])).rows;
  const listed = regulations.NATIONAL_CUP_ENTRANTS[code];
  if (listed) assert.deepEqual([cups.length, cups[0]!.teams.length, cups[1]!.teams], [2, listed.length, cups[0]!.teams]);
  else assert.deepEqual(cups.map((c) => c.teams), regulations.NATIONAL_CUPS[code] ? [was[0], now[0]] : []);
});

test('Conmebol: copas de 2028 abertas antes das primeiras divisões de 2028: o lugar das equipes ainda não se sabe, sem erro', { timeout: 600000 }, async (t) => {
  const db = await freshDb(t), u = (await foundUniverse(db, 'real', 1, { name: 'Conmebol sem 2028' })).universeId;
  assert.equal(await inTx(db, (tx) => openNextContinental(tx, { universeId: u, season: '2027', nextSeason: '2028', seed: '1' })), 2);
  const team = (await db.query<{ id: string }>(`SELECT t.id::text id FROM clubs.team t JOIN world.country k ON k.id = t.country_id WHERE t.universe_id = $1 AND t.category = 'men_first' AND k.code = 'BRA' LIMIT 1`, [u])).rows[0]!.id;
  assert.equal(await inTx(db, (tx) => conmebolPlacesOf(tx, u, '2028', team, 'BRA')), null);
  // As duas copas de 2028 existem, com os classificados de 2027; e quem chama de novo não abre outra vez.
  const cups = (await db.query<{ name: string; entries: number }>(`SELECT c.name, (SELECT count(*)::int FROM competitions.entry n WHERE n.edition_id = e.id) entries FROM competitions.edition e JOIN competitions.competition c ON c.id = e.competition_id
    WHERE c.universe_id = $1 AND c.country_id IS NULL AND e.season = '2028' AND c.name IN ('Copa Libertadores', 'Copa Sul-Americana') ORDER BY c.name`, [u])).rows;
  assert.equal(cups.length, 2);
  assert.ok(cups.every((c) => c.entries > 0), JSON.stringify(cups));
  assert.equal(await inTx(db, (tx) => openNextContinental(tx, { universeId: u, season: '2027', nextSeason: '2028', seed: '1' })), 0);
});
