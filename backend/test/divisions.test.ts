import test from 'node:test';
import assert from 'node:assert/strict';
import { foundUniverse } from '../src/app/world/found.ts';
import { recordResult, regulations, type GameResult } from '../src/modules/competitions/contract.ts';
import { openNextCups, openNextDivisions, windowOf } from '../src/app/world/divisions.ts';
import { inTx } from '../src/platform/db.ts';
import { freshDb } from './support.ts';

test('datas das divisões: no ano, em ordem, fora das datas FIFA na Série A, e no mesmo dia da semana em outro ano', () => {
  const divisions = [regulations.SERIE_A, regulations.SERIE_B, regulations.SERIE_C, regulations.SERIE_C_28, regulations.SERIE_D, regulations.COPA_DO_BRASIL, regulations.SUPERCOPA, ...regulations.STATES];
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
  const db = await freshDb(t), u = await foundUniverse(db, 'real', 7, { name: 'Brasil' });
  // Só os resultados, sem simular os dias: o que se confere aqui é o caminho das vagas de uma temporada à outra.
  await inTx(db, async (tx) => {
    const queue = (await tx.query<Omit<GameResult, 'homeScore' | 'awayScore'>>(
      `SELECT f.edition_id "editionId", f.round, f.slot, f.attempt, f.home_team_id "homeTeamId", f.away_team_id "awayTeamId" FROM calendar.fixture f
       JOIN competitions.edition e ON e.id = f.edition_id WHERE e.regulation_id IS NOT NULL ORDER BY f.world_day, f.id`)).rows;
    for (const [i, g] of queue.entries()) for (const o of await recordResult(tx, { ...g, homeScore: (i + 1) * 7919 % 4, awayScore: ((i + 1) * 7919 >> 3) % 3 }))
      queue.push(...o.games.map((x) => ({ editionId: o.editionId, round: x.round, slot: x.slot, attempt: x.attempt, homeTeamId: x.homeTeamId, awayTeamId: x.awayTeamId })));
  });
  const { rows: ends } = await db.query<{ tier: number; state: string; teams: number; up: number; down: number }>(
    `SELECT c.tier, e.state, count(s.*)::int teams, count(*) FILTER (WHERE s.outcome = 'promoted')::int up, count(*) FILTER (WHERE s.outcome = 'relegated')::int down
     FROM competitions.edition e JOIN competitions.competition c ON c.id = e.competition_id LEFT JOIN competitions.final_standing s ON s.edition_id = e.id
     WHERE c.category = 'men_first' AND c.tier IS NOT NULL AND e.season = '2027' GROUP BY 1, 2 ORDER BY 1`);
  assert.deepEqual(ends, [[1, 20, 0, 4], [2, 20, 4, 4], [3, 24, 4, 2], [4, 96, 6, 0]].map(([tier, teams, up, down]) => ({ tier, state: 'finished', teams, up, down })));
  const country = u.leagues[0]!.countryId, ask = { universeId: u.universeId, countryId: country, code: 'BRA', season: '2027', nextSeason: '2028', seed: '7' };
  assert.deepEqual([await inTx(db, (tx) => openNextDivisions(tx, ask)), await inTx(db, (tx) => openNextDivisions(tx, ask))], [4, 0]);
  assert.deepEqual([await inTx(db, (tx) => openNextCups(tx, ask)), await inTx(db, (tx) => openNextCups(tx, ask))], [12, 0]);
  // Estaduais: todos acabam; quem cai sai se há clube do estado de fora, e o número de clubes não muda.
  const { rows: states } = await db.query<{ name: string; region: string; season: string; state: string; n: number; down: number; stayed: number; other: number }>(
    `SELECT c.name, c.region, e.season, e.state, count(*)::int n, (SELECT count(*)::int FROM competitions.award a WHERE a.edition_id = e.id AND a.award = 'relegated') down, count(*) FILTER (WHERE k.region <> c.region)::int other,
       count(*) FILTER (WHERE EXISTS (SELECT 1 FROM competitions.award a JOIN competitions.edition f ON f.id = a.edition_id WHERE f.competition_id = c.id AND f.season = '2027' AND a.award = 'relegated' AND a.team_id = x.team_id))::int stayed
     FROM competitions.competition c JOIN competitions.edition e ON e.competition_id = c.id JOIN competitions.entry x ON x.edition_id = e.id JOIN clubs.team t ON t.id = x.team_id JOIN clubs.club k ON k.id = t.club_id
     WHERE c.region IS NOT NULL GROUP BY c.name, c.region, e.id ORDER BY e.season, c.name`);
  assert.deepEqual([states.length, new Set(states.map((x) => x.region)).size], [20, 10]);
  for (const x of states) {
    const r = regulations.STATES.find((y) => y.name === x.name)!;
    assert.deepEqual([x.n, x.other, x.state], [r.pools['clubes'], 0, x.season === '2027' ? 'finished' : 'scheduled'], x.name);
    if (x.season === '2027') assert.ok(x.down >= 1, x.name);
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
     JOIN competitions.entry x ON x.edition_id = e.id WHERE c.tier IS NOT NULL AND e.season = '2028' GROUP BY 1, 2 ORDER BY 1`);
  assert.deepEqual(next.map((r) => [r.tier, r.name, r.n]), [[1, '2027/20', 20], [2, '2027/20', 20], [3, '2028/28', 28], [4, '2027/96', 96]]);
  // Quem subiu ou caiu está mesmo na divisão vizinha, e ninguém está em duas.
  const { rows: wrong } = await db.query(`SELECT 1 FROM competitions.final_standing s JOIN competitions.edition e ON e.id = s.edition_id JOIN competitions.competition c ON c.id = e.competition_id
     LEFT JOIN (competitions.entry x JOIN competitions.edition f ON f.id = x.edition_id AND f.season = '2028' JOIN competitions.competition d ON d.id = f.competition_id AND d.tier IS NOT NULL AND d.category = 'men_first') ON x.team_id = s.team_id
     WHERE c.category = 'men_first' AND d.tier IS DISTINCT FROM c.tier + CASE s.outcome WHEN 'promoted' THEN -1 WHEN 'relegated' THEN 1 ELSE 0 END`);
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
  assert.equal(rows.length, 11);
  t.diagnostic(rows.map((r) => `${r.name}: ${r.exact}% na data-base, até ${r.far} dias dela, último em ${r.late}`).join('; '));
  for (const r of rows) if (r.region) assert.ok(r.late <= '2027-02-28', `${r.name}: ${r.late}`);
});
