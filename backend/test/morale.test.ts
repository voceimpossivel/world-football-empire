import { freshness } from '../src/app/world/morale.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import { smallUniverse } from '../src/app/universe/generate.ts';
import { foundUniverse } from '../src/app/world/found.ts';
import { ownMorale, teamMorale, type PlayedGame } from '../src/app/world/morale.ts';
import { SHARE } from '../src/modules/squad/contract.ts';
import { claimClub } from '../src/app/claims.ts';
import { squad } from '../src/app/reads.ts';
import { Squad } from '../src/api/v1.ts';
import { hasVar, isNeutral, regulations, type Regulation } from '../src/modules/competitions/contract.ts';
import { freshDb, seed } from './support.ts';
import { fakeEngine, runTo } from './world-support.ts';

const games = (n: number, diff: number, gap: number): PlayedGame[] => Array.from({ length: n }, () => ({ diff, gap, home: 0, weight: 1 }));

test('moral da equipe: vale a surpresa, não o ponto ganho', () => {
  const up = (n: number, gap: number) => teamMorale(games(n, 1, gap)), down = (n: number, gap: number) => teamMorale(games(n, -1, gap));
  assert.equal(teamMorale([]), 0);
  assert.equal(teamMorale(games(6, 0, 0)), 0);
  assert.ok(up(6, -20) > 1.6 * up(6, 20) && up(6, 20) > 0, 'vencer sendo pior anima mais do que cumprir o papel');
  assert.ok(down(6, 20) < 1.6 * down(6, -20) && down(6, -20) < 0, 'perder sendo melhor abate mais');
  assert.ok(up(1, 0) < up(6, 0) / 3, 'um jogo só muda pouco');
  assert.ok(teamMorale([...games(1, -1, 0), ...games(1, 1, 0)]) < 0, 'o último jogo pesa mais');
  assert.ok(teamMorale([{ diff: 1, gap: 0, home: 0, weight: 1.5 }]) > up(1, 0));
  assert.ok(teamMorale(games(6, -3, 0)) < down(6, 0) && teamMorale(games(6, 3, 0)) > up(6, 0), 'a goleada pesa mais');
  // O caso que uma pessoa estranhou: três vitórias e um empate do favorito não somem com uma derrota por um gol na decisão.
  const spell: PlayedGame[] = [[-1, 5, 0, 1.5], [1, 9, -1, 1], [0, 13, 1, 1], [4, 35, 1, 1], [4, 40, -1, 1]].map(([diff, gap, home, weight]) => ({ diff: diff!, gap: gap!, home: home as 0, weight: weight! }));
  assert.ok(teamMorale(spell) > -.15, `na tela ainda é o normal: ${teamMorale(spell)}`);
});

test('moral do atleta: titular parado se frustra, reserva que joga se anima, novato não muda', () => {
  assert.equal(ownMorale(SHARE.regular, 0, 2), 0);
  assert.ok(ownMorale(SHARE.regular, 0, 6) <= -.3 && ownMorale(SHARE.rotation, 1, 6) > .1);
  assert.ok(Math.abs(ownMorale(SHARE.backup, 0, 6)) < .05, 'quem é o último do elenco não espera jogar');
});

test('vídeo e campo neutro seguem o regulamento, fase a fase', () => {
  const on = (r: Regulation) => r.stages.filter((s) => hasVar(r, s.key, { category: 'men_first', format: 'staged', tier: null })).map((s) => s.key);
  assert.deepEqual(on(regulations.SERIE_A), ['liga']);
  assert.deepEqual(on(regulations.SERIE_C), ['quadrangular', 'final']);
  assert.deepEqual(on(regulations.SERIE_D), ['quartas', 'acesso', 'semifinal', 'final']);
  assert.deepEqual(on(regulations.COPA_DO_BRASIL), ['fase5', 'oitavas', 'quartas', 'semifinal', 'final']);
  assert.equal(on(regulations.LIBERTADORES).length, regulations.LIBERTADORES.stages.length);
  const league = (category: string, tier: number) => hasVar(null, null, { category, format: 'league', tier });
  assert.deepEqual([league('men_first', 1), league('men_first', 2), league('men_u20', 1), hasVar(null, null, null)], [true, false, false, false]);
  assert.ok(regulations.WORLD_CUP.stages.every((s) => isNeutral(regulations.WORLD_CUP, s.key)));
  assert.deepEqual([isNeutral(regulations.LIBERTADORES, 'semifinal'), isNeutral(regulations.LIBERTADORES, 'final'), isNeutral(null, null)], [false, true, false]);
});

test('no mundo: a moral entra congelada na escalação, varia entre atletas e não infla', async (t) => {
  fakeEngine(t);
  const db = await freshDb(t), u = await foundUniverse(db, { ...smallUniverse, countries: 1, confederations: 1, clubsPerDivision: 8 }, 5);
  await runTo(db, u.universeId, '2027-07-05');
  const { rows: [m] } = await db.query<{ n: number; empty: number; mean: number; sd: number; low: number; high: number; first: number }>(
    `SELECT count(*)::int n, count(*) FILTER (WHERE l.morale IS NULL)::int empty, avg(l.morale) mean, stddev(l.morale) sd, min(l.morale) low, max(l.morale) high,
       max(abs(l.morale)) FILTER (WHERE f.world_day = (SELECT min(world_day) FROM calendar.fixture)) "first"
     FROM matches.lineup l JOIN matches.match x ON x.id = l.match_id JOIN calendar.fixture f ON f.id = x.fixture_id`);
  assert.ok(m!.n > 500 && m!.empty === 0 && m!.first === 0, 'sem jogos anteriores, todos começam no normal');
  assert.ok(Math.abs(m!.mean) < .1 && m!.sd < .45 && m!.low < -.15 && m!.high > .15, JSON.stringify(m));
  // O quanto varia muda muito de um mundo para outro (0,055 a 0,075 por semente): o piso vale para a média de quatro.
  const sds = [m!.sd];
  for (const seed of [6, 7, 8]) {
    const other = await freshDb(t), o = await foundUniverse(other, { ...smallUniverse, countries: 1, confederations: 1, clubsPerDivision: 8 }, seed);
    await runTo(other, o.universeId, '2027-07-05');
    sds.push((await other.query<{ sd: number }>('SELECT stddev(morale) sd FROM matches.lineup')).rows[0]!.sd);
  }
  assert.ok(sds.reduce((a, b) => a + b, 0) / sds.length > .058, sds.join(' '));
  const flags = (await db.query<{ adult: boolean; league: boolean; top: boolean; var: boolean }>(
    `SELECT DISTINCT k.category = 'men_first' adult, k.format = 'league' league, coalesce(k.tier, 1) = 1 top, m.var FROM matches.match m JOIN calendar.fixture f ON f.id = m.fixture_id
     JOIN competitions.edition e ON e.id = f.edition_id JOIN competitions.competition k ON k.id = e.competition_id`)).rows;
  assert.ok(flags.some((f) => f.var) && flags.every((f) => f.var === (f.adult && (!f.league || f.top))));

  // A tela mostra a mesma conta, para quem pode jogar.
  const s = await seed(db), { rows: [c] } = await db.query<{ club: string; team: string }>(`SELECT t.club_id club, t.id team FROM calendar.team_day d JOIN clubs.team t ON t.id = d.team_id AND t.category = 'men_first' WHERE t.universe_id = $1 AND d.world_day < '2027-07-05' GROUP BY t.id ORDER BY max(d.world_day) DESC, count(*) DESC, t.id LIMIT 1`, [u.universeId]);
  await claimClub(db, s.users[0]!, c!.club);
  const page = Squad.parse(await squad(db, s.users[0]!, c!.team));
  // Em julho não há jogo há semanas: a fase já foi esquecida, e o número pode ser 0.
  assert.ok(page.players.some((p) => p.morale !== null) && page.players.every((p) => p.morale !== null || p.injury !== null || p.contract === null));
});

test('nas férias a fase do time é esquecida aos poucos', () => {
  assert.deepEqual([3, 15, 25, 35, 60].map(freshness), [1, 1, .5, 0, 0]);
});
