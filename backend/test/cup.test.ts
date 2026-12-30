import test from 'node:test';
import assert from 'node:assert/strict';
import { smallUniverse } from '../src/app/universe/generate.ts';
import { foundUniverse } from '../src/app/world/found.ts';
import { advanceDay } from '../src/app/world/clock.ts';
import { cupPrize, RULES } from '../src/app/world/economy.ts';
import { runConsumers } from '../src/app/consumers.ts';
import { createRegulation, createStagedEdition, cupRounds, doubleRoundRobin, type Regulation } from '../src/modules/competitions/contract.ts';
import { scheduleEdition } from '../src/modules/calendar/contract.ts';
import { placeRounds, toDay } from '../src/modules/calendar/dates.ts';
import { claimClub } from '../src/app/claims.ts';
import { editionStandings, fixtures } from '../src/app/reads.ts';
import { Fixtures, Standings } from '../src/api/v1.ts';
import { inTx, type Db } from '../src/platform/db.ts';
import { publish } from '../src/platform/events.ts';
import { freshDb } from './support.ts';
import { fakeEngine, runTo, today } from './world-support.ts';

const count = async (db: Db, sql: string, args: unknown[] = []): Promise<number> => (await db.query(sql, args)).rowCount!;
const CUP = `competitions.edition e JOIN competitions.competition c ON c.id = e.competition_id AND c.category = 'men_first' AND c.format = 'cup'`;

test('todo país que o gerador permite cabe no ano, mesmo com jogo extra em todos os confrontos', () => {
  const [first, last] = [toDay('2027-02-01'), toDay('2027-11-30')], rest = 3;
  let latest = 0;
  for (let clubs = 2; clubs <= 24; clubs++) {
    const n = doubleRoundRobin(Array.from({ length: clubs }, (_, i) => i)).length, step = (last - first) / Math.max(n - 1, 1);
    const pair = [['a', 'b'] as const], place = (rounds: number, busy: number[], from: number, target: (i: number) => number) =>
      placeRounds({ rounds: Array.from({ length: rounds }, () => pair), busy: new Map([['a', busy], ['b', busy]]), first: from, last, rest, targets: Array.from({ length: rounds }, (_, i) => target(i)) });
    const league = place(n, [], first, (i) => first + Math.floor(i * step))!.flat();
    for (let divisions = 1; divisions <= 4; divisions++) {
      // O pior caso: uma equipe que joga todas as rodadas da liga e empata todos os jogos da copa. Quem folga na liga só tem mais espaço.
      const busy = [...league], rounds = cupRounds(clubs * divisions);
      let from = first;
      for (let r = 0; r < rounds; r++) for (const target of [first + Math.floor(r * (last - first) / rounds), 0]) {
        const day = place(1, busy, from, () => target || from)?.[0]![0];
        assert.ok(day, `${divisions}x${clubs}: a fase ${r + 1} não cabe`);
        busy.push(day); from = day + 1;
      }
      latest = Math.max(latest, from - 1);
    }
  }
  assert.ok(latest <= last);
});

test('o maior país, 96 clubes, com todos os confrontos decididos por sorteio: acaba na janela e respeita o descanso', async (t) => {
  const db = await freshDb(t), config = { ...smallUniverse, countries: 1, confederations: 1, divisions: 4, clubsPerDivision: 24, squads: { men_first: 16, men_u20: 16, men_u17: 16 } };
  const { universeId } = await foundUniverse(db, config, 7);
  const edition = (await db.query<{ id: string }>(`SELECT e.id FROM ${CUP}`)).rows[0]!.id;
  // Folgam na primeira fase os 32 primeiros: a divisão principal inteira e os oito mais fortes da segunda.
  assert.deepEqual((await db.query(`SELECT count(*)::int n, max(seed) seed FROM competitions.tie t JOIN competitions.entry n ON n.edition_id = t.edition_id AND n.team_id = t.home_team_id WHERE t.edition_id = $1 AND decided_by = 'bye'`, [edition])).rows, [{ n: 32, seed: 32 }]);
  // Só os avisos de resultado: o calendário da liga está todo marcado, e é ele que aperta.
  for (;;) {
    const { rows } = await db.query<{ id: string }>(`SELECT f.id FROM calendar.fixture f WHERE edition_id = $1 AND NOT EXISTS (SELECT 1 FROM competitions.result r WHERE (r.edition_id, r.round, r.slot, r.attempt) = (f.edition_id, f.round, f.slot, f.attempt)) ORDER BY id`, [edition]);
    if (!rows.length) break;
    await inTx(db, async (tx) => { for (const f of rows) await publish(tx, { type: 'matches.match_completed', version: 1, source: 'test', data: { matchId: f.id, fixtureId: f.id, hash: '0', score: [1, 1] }, dedupeKey: `match-completed:${f.id}` }); });
    await runConsumers(db);
  }
  assert.equal(await count(db, `SELECT 1 FROM competitions.edition WHERE id = $1 AND champion_team_id IS NOT NULL`, [edition]), 1);
  const end = (await db.query<{ games: number; last: string }>(`SELECT count(*)::int games, max(world_day)::text last FROM calendar.fixture WHERE edition_id = $1`, [edition])).rows[0]!;
  assert.equal(end.games, 2 * 95);
  assert.ok(end.last <= '2027-11-30', end.last);
  assert.deepEqual((await db.query(`SELECT min(x)::int d FROM (SELECT world_day - lag(world_day) OVER (PARTITION BY team_id ORDER BY world_day) x FROM calendar.team_day) y`)).rows, [{ d: 3 }]);
  t.diagnostic(`universo ${universeId}: último jogo em ${end.last}`);
});

test('copa que não acaba não segura a virada, e país sem copa ganha a sua no ano seguinte', async (t) => {
  fakeEngine(t);
  const db = await freshDb(t), { universeId: u, countryIds: [stuck, old] } = await foundUniverse(db, { ...smallUniverse, clubsPerDivision: 2 }, 5);
  // Um universo de antes da copa: nada dela existe neste país.
  await inTx(db, async (tx) => {
    await tx.query('SET LOCAL session_replication_role = replica');
    for (const e of (await tx.query<{ id: string; c: string }>(`SELECT e.id, c.id c FROM competitions.edition e JOIN competitions.competition c ON c.id = e.competition_id WHERE c.format = 'cup' AND c.country_id = $1`, [old])).rows) {
    await tx.query('DELETE FROM calendar.team_day WHERE fixture_id IN (SELECT id FROM calendar.fixture WHERE edition_id = $1)', [e.id]);
    for (const table of ['calendar.fixture', 'calendar.edition_window', 'competitions.tie', 'competitions.entry']) await tx.query(`DELETE FROM ${table} WHERE edition_id = $1`, [e.id]);
    await tx.query('DELETE FROM competitions.edition WHERE id = $1', [e.id]);
    await tx.query('DELETE FROM competitions.competition WHERE id = $1', [e.c]);
    }
  });
  // No outro, uma partida anulada deixa um confronto sem resultado para sempre.
  const day = (await db.query<{ d: string }>(`SELECT min(f.world_day)::text d FROM calendar.fixture f JOIN ${CUP} ON e.id = f.edition_id`)).rows[0]!.d;
  await runTo(db, u, day);
  await advanceDay(db, u, { checkpoint: async (p) => { if (p === 'created') await db.query(`UPDATE matches.match m SET status = 'void' FROM calendar.fixture f JOIN ${CUP} ON e.id = f.edition_id WHERE f.id = m.fixture_id AND f.slot = 1`); } });
  await runTo(db, u, '2028-02-10');
  assert.equal(await today(db, u), '2028-02-10');
  assert.equal(await count(db, `SELECT 1 FROM ${CUP} WHERE e.season = '2027' AND e.state = 'running' AND c.country_id = $1`, [stuck]), 1);
  assert.equal(await count(db, 'SELECT 1 FROM competitions.season_hold'), 0);
  assert.equal(await count(db, `SELECT 1 FROM competitions.edition e JOIN competitions.competition c ON c.id = e.competition_id AND c.format = 'league' WHERE e.season = '2028'`), 12);
  for (const country of [stuck, old]) assert.equal(await count(db, `SELECT 1 FROM ${CUP} JOIN competitions.entry n ON n.edition_id = e.id WHERE e.season = '2028' AND c.country_id = $1`, [country]), 4);
  // As copas de base voltam nos dois países, com a base das duas divisões, e a base da segunda divisão jogou.
  const youth = (await db.query(`SELECT c.country_id c, c.name, count(*)::int n FROM competitions.edition e JOIN competitions.competition c ON c.id = e.competition_id JOIN competitions.entry x ON x.edition_id = e.id WHERE e.season = '2028' AND c.format = 'cup' AND c.category <> 'men_first' GROUP BY 1, 2`)).rows;
  assert.equal(youth.length, 4);
  assert.ok(youth.every((y) => y.n === 4 && /^Copa Sub-(20|17) de /.test(y.name)));
  assert.ok(await count(db, `SELECT 1 FROM competitions.result r JOIN competitions.edition e ON e.id = r.edition_id JOIN competitions.competition c ON c.id = e.competition_id WHERE c.category = 'men_u20' AND c.tier = 2`) > 0);
  assert.equal(await count(db, `SELECT 1 FROM competitions.result r JOIN ${CUP} ON e.id = r.edition_id WHERE e.season = '2028' AND c.country_id = $1`, [old]) > 0, true, 'a copa nova já teve jogos');
  // A resposta pública de uma copa com jogos cabe no contrato: o servidor valida a saída e responderia 500.
  const user = (await db.query<{ id: string }>(`INSERT INTO identity.app_user (handle) VALUES ('torcedor') RETURNING id`)).rows[0]!.id;
  const cup = (await db.query<{ id: string }>(`SELECT e.id FROM ${CUP} WHERE e.season = '2028' AND c.country_id = $1`, [old])).rows[0]!.id;
  const shown = Standings.parse(await editionStandings(db, user, cup));
  assert.ok(shown.bracket!.some((x) => x.games.some((g) => g.match?.score)));
});

test('mata-mata jogado pelo relógio: a volta soma a ida, o empate vai à disputa da partida, e só a final tem prorrogação', async (t) => {
  fakeEngine(t);
  const db = await freshDb(t), { universeId: u } = await foundUniverse(db, smallUniverse, 5);
  const teams = (await db.query<{ id: string }>(`SELECT t.id FROM clubs.team t JOIN clubs.club k ON k.id = t.club_id WHERE t.universe_id = $1 AND t.category = 'men_first' ORDER BY k.name LIMIT 8`, [u])).rows.map((r) => r.id);
  const ko = { kind: 'knockout', legs: 2, tie: ['penalties'], pairing: 'open', host: 'draw' } as const, won = (stage: string) => [{ stage, take: 'winners' }] as const;
  const reg = (n: number): Regulation => ({ name: `Copa ${n}`, version: 1, pools: { todos: 8 }, champion: { stage: 'final', take: 'winners' },
    stages: [{ key: 'quartas', from: [{ pool: 'todos' }], ...ko }, { key: 'semifinal', from: won('quartas'), ...ko }, { key: 'final', from: won('semifinal'), ...ko, legs: 1, extraTime: true }] });
  const from = await today(db, u), day = (n: number): string => new Date(Date.parse(`${from}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
  await inTx(db, async (tx) => {
    const ruleSetId = (await tx.query<{ id: string }>('SELECT max(id) id FROM competitions.rule_set')).rows[0]!.id;
    for (const n of [1, 2]) {
      const competitionId = (await tx.query<{ id: string }>(`INSERT INTO competitions.competition (universe_id, name, category, format) VALUES ($1,$2,'men_first','staged') RETURNING id`, [u, `Copa ${n}`])).rows[0]!.id;
      const { editionId } = await createStagedEdition(tx, { competitionId, season: '2027', ruleSetId, regulationId: await createRegulation(tx, reg(n)), drawSeed: BigInt(n), pools: { todos: teams.map((teamId) => ({ teamId, country: 'AAA' })) } });
      const at = (...d: number[]): string[] => d.map((x) => day(x + 3 * n));
      await scheduleEdition(tx, editionId, { from: day(3), to: day(60), stages: { quartas: at(1, 8), semifinal: at(15, 22), final: at(29) } });
    }
  });
  await runTo(db, u, day(50));
  const { rows } = await db.query<{ stage: string; attempt: number; extra: boolean; kicks: boolean; sum: number[]; first: number[] | null; own: (number | null)[]; kept: (number | null)[]; level: boolean }>(
    `SELECT f.stage, f.attempt, m.extra_time extra, m.shootout kicks, ARRAY[m.aggregate_home, m.aggregate_away]::int[] sum, CASE WHEN o.round IS NOT NULL THEN ARRAY[o.away_score, o.home_score]::int[] END "first",
       ARRAY[m.home_penalties, m.away_penalties]::int[] own, ARRAY[r.home_penalties, r.away_penalties]::int[] kept, m.home_score + m.aggregate_home = m.away_score + m.aggregate_away level
     FROM calendar.fixture f JOIN matches.match m ON m.fixture_id = f.id JOIN competitions.result r ON (r.edition_id, r.round, r.slot, r.attempt) = (f.edition_id, f.round, f.slot, f.attempt)
     LEFT JOIN competitions.result o ON f.attempt = 2 AND (o.edition_id, o.round, o.slot, o.attempt) = (f.edition_id, f.round, f.slot, 1)
     WHERE f.universe_id = $1 AND f.stage IN ('quartas', 'semifinal', 'final')`, [u]);
  assert.equal(rows.length, 2 * 13);
  for (const r of rows) {
    const last = r.stage === 'final' || r.attempt === 2;
    assert.deepEqual([r.extra, r.kicks, r.sum], [r.stage === 'final', last, r.first ?? [0, 0]]);
    assert.deepEqual(r.kept, r.own, 'vale a disputa da partida');
    assert.equal(r.own[0] !== null, last && r.level);
  }
  assert.ok(rows.some((r) => r.own[0] !== null), 'a semente do teste precisa de uma disputa');
  assert.equal(await count(db, `SELECT 1 FROM competitions.edition e JOIN competitions.competition c ON c.id = e.competition_id AND c.format = 'staged' WHERE e.state = 'finished'`), 2);
  // A disputa aparece na chave e na agenda do clube, separada do placar.
  const { edition, club, own } = (await db.query<{ edition: string; club: string; own: number[] }>(
    `SELECT f.edition_id edition, t.club_id club, ARRAY[m.home_penalties, m.away_penalties]::int[] own FROM calendar.fixture f JOIN matches.match m ON m.fixture_id = f.id JOIN clubs.team t ON t.id = f.home_team_id
     WHERE m.home_penalties IS NOT NULL AND f.stage IN ('quartas', 'semifinal', 'final') ORDER BY f.id LIMIT 1`)).rows[0]!;
  const user = (await db.query<{ id: string }>(`INSERT INTO identity.app_user (handle) VALUES ('dona') RETURNING id`)).rows[0]!.id;
  await claimClub(db, user, club);
  const games = Standings.parse(await editionStandings(db, user, edition)).bracket!.flatMap((x) => x.games.flatMap((g) => g.match ?? []));
  assert.equal(games.filter((g) => g.penalties).length, await count(db, 'SELECT 1 FROM calendar.fixture f JOIN matches.match m ON m.fixture_id = f.id WHERE f.edition_id = $1 AND m.home_penalties IS NOT NULL', [edition]));
  assert.ok(games.some((g) => g.penalties?.home === own[0] && g.penalties?.away === own[1]));
  assert.ok(Fixtures.parse(await fixtures(db, user, club, { limit: 50 })).fixtures.some((f) => f.match?.penalties && f.match.score?.home !== undefined));
});

test('final de copa no fim da temporada: fica na data, e o jogo da liga já adiado para aquele dia é antecipado', async (t) => {
  const db = await freshDb(t), { universeId: u } = await foundUniverse(db, smallUniverse, 5);
  const league = (await db.query<{ id: string; day: string }>(`SELECT e.id, (w.last_day - 4)::text "day" FROM competitions.edition e JOIN competitions.competition c ON c.id = e.competition_id JOIN calendar.edition_window w ON w.edition_id = e.id
     WHERE c.universe_id = $1 AND c.tier = 1 AND c.category = 'men_first' ORDER BY e.id LIMIT 1`, [u])).rows[0]!;
  // O penúltimo jogo de um finalista já tinha sido adiado para o dia da final: depois dele só resta a última rodada.
  const late = (await db.query<{ id: string; team: string }>(`SELECT id, home_team_id team FROM calendar.fixture WHERE edition_id = $1 AND round = (SELECT max(round) - 1 FROM calendar.fixture WHERE edition_id = $1) ORDER BY id LIMIT 1`, [league.id])).rows[0]!;
  await db.query('UPDATE calendar.fixture SET world_day = $2 WHERE id = $1', [late.id, league.day]);
  const rival = (await db.query<{ id: string }>(`SELECT n.team_id id FROM competitions.entry n JOIN calendar.fixture f ON f.id = $2 WHERE n.edition_id = $1 AND n.team_id NOT IN (f.home_team_id, f.away_team_id) ORDER BY n.seed LIMIT 1`, [league.id, late.id])).rows[0]!.id;
  const cup = await inTx(db, async (tx) => {
    const ruleSetId = (await tx.query<{ id: string }>('SELECT max(id) id FROM competitions.rule_set')).rows[0]!.id;
    const competitionId = (await tx.query<{ id: string }>(`INSERT INTO competitions.competition (universe_id, name, category, format) VALUES ($1,'Final','men_first','staged') RETURNING id`, [u])).rows[0]!.id;
    const regulation: Regulation = { name: 'Final', version: 1, pools: { todos: 2 }, champion: { stage: 'final', take: 'winners' }, stages: [{ key: 'final', kind: 'knockout', from: [{ pool: 'todos' }], legs: 1, tie: ['penalties'], pairing: 'open', host: 'draw', neutral: true }] };
    const { editionId } = await createStagedEdition(tx, { competitionId, season: '2027', ruleSetId, regulationId: await createRegulation(tx, regulation), drawSeed: 1n, pools: { todos: [late.team, rival].map((teamId) => ({ teamId, country: 'AAA' })) } });
    await scheduleEdition(tx, editionId, { from: await today(db, u), to: league.day, stages: { final: [league.day] } });
    return editionId;
  });
  const dayOf = async (sql: string, id: string): Promise<string> => (await db.query<{ d: string }>(`SELECT world_day::text d FROM calendar.fixture WHERE ${sql} = $1`, [id])).rows[0]!.d;
  assert.equal(await dayOf('edition_id', cup), league.day);
  assert.ok(await dayOf('id', late.id) < league.day);
  assert.equal(await count(db, `SELECT 1 FROM (SELECT world_day - lag(world_day) OVER (PARTITION BY team_id ORDER BY world_day) gap FROM calendar.team_day WHERE team_id = ANY($1)) x WHERE gap < 3`, [[late.team, rival]]), 0);
});

test('prêmio de copa: as fases somam a fração inteira, e cada uma vale o dobro da anterior', () => {
  for (const rounds of [1, 2, 5, 7]) {
    const total = Array.from({ length: rounds }, (_, i) => i + 2).reduce((sum, r) => sum + cupPrize(1000, rounds, r) * 2 ** (rounds + 1 - r), 0);
    assert.ok(Math.abs(total - 1000 * RULES.cupPrizes) < 1e-9);
  }
  assert.deepEqual([cupPrize(1000, 5, 1), cupPrize(1000, 5, 4) / cupPrize(1000, 5, 3)], [0, 2]);
});
