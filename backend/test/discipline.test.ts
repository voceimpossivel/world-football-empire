import test from 'node:test';
import assert from 'node:assert/strict';
import { smallUniverse } from '../src/app/universe/generate.ts';
import { foundUniverse } from '../src/app/world/found.ts';
import { limitForeigners, type Candidate } from '../src/app/world/lineup.ts';
import { chosenLineups, getLineup, suggestedLineup } from '../src/app/management.ts';
import { squad } from '../src/app/reads.ts';
import { Lineup, Squad, SuggestedLineup } from '../src/api/v1.ts';
import { claimClub } from '../src/app/claims.ts';
import { checkIntegrity } from '../src/app/integrity.ts';
import { cardsOn, processCards, suspendedNext } from '../src/modules/discipline/contract.ts';
import { savePreferred } from '../src/modules/matches/contract.ts';
import { conductOf, createRegulation, createStagedEdition, periodOf, regulations, stageSizes, type Regulation } from '../src/modules/competitions/contract.ts';
import { inTx, type Db } from '../src/platform/db.ts';
import { freshDb, seed } from './support.ts';
import { fakeEngine, runTo, today } from './world-support.ts';

const TINY = { ...smallUniverse, countries: 1, confederations: 1 };

test('regulamentos: cada campeonato zera os amarelos na fase certa', () => {
  const at = (r: Regulation, ...stages: string[]) => stages.map((s) => periodOf(r, s));
  assert.deepEqual(at(regulations.LIBERTADORES, 'fase1', 'quartas', 'semifinal', 'final'), [0, 0, 1, 1]);
  assert.deepEqual(at(regulations.COPA_DO_BRASIL, 'fase4', 'fase5', 'quartas', 'semifinal'), [0, 1, 1, 2]);
  assert.deepEqual(at(regulations.WORLD_CUP, 'grupos', 'fase32', 'quartas', 'semifinal', 'final'), [0, 1, 1, 2, 2]);
  assert.deepEqual([conductOf(regulations.WORLD_CUP).yellows, conductOf(regulations.SERIE_A).foreigners, conductOf(null).yellows, periodOf(null, null)], [2, 8, 3, 0]);
  for (const r of regulations.REGULATIONS) assert.ok(r.conduct && (r.conduct.clearBefore ?? []).every((k) => r.stages.some((s) => s.key === k)), r.name);
  assert.throws(() => stageSizes({ ...regulations.SUPERCOPA, conduct: { yellows: 3, bench: 7, clearBefore: ['nada'] } }));
  assert.throws(() => stageSizes({ ...regulations.SUPERCOPA, conduct: { yellows: 0, bench: 7 } }));
});

test('estrangeiros: fica quem a pessoa escolheu, depois os melhores, e nunca falta time nem goleiro', () => {
  const man = (id: number, position: string, foreign: boolean, skill: number): Candidate => ({ playerId: String(id), position, secondary: [], heightCm: 180, foreign, condition: 1,
    skills: { pace: skill, acceleration: skill, stamina: skill, strength: skill, passing: skill, dribbling: skill, finishing: skill, tackling: skill, positioning: skill, goalkeeping: skill, composure: skill } });
  const local = Array.from({ length: 12 }, (_, i) => man(i + 1, i ? 'CM' : 'GK', false, 50)), abroad = [90, 80, 70, 60].map((s, i) => man(20 + i, 'ST', true, s));
  const left = (l: Candidate[]) => l.filter((c) => c.foreign).map((c) => c.playerId);
  assert.deepEqual(left(limitForeigners([...local, ...abroad], 2)), ['20', '21']);
  assert.deepEqual(left(limitForeigners([...local, ...abroad], 2, { playerIds: ['23'], bench: ['22'] })), ['22', '23']);
  assert.equal(limitForeigners([...local, ...abroad], 9).length, 16);
  assert.equal(limitForeigners([...local.slice(0, 9), ...abroad], 0).length, 11);
  assert.ok(limitForeigners([...local.slice(1), man(30, 'GK', true, 40)], 0).some((c) => c.position === 'GK'));
});

const groupBy = <T,>(l: readonly T[], key: (x: T) => string): Map<string, T[]> => { const m = new Map<string, T[]>(); for (const x of l) m.set(key(x), [...(m.get(key(x)) ?? []), x]); return m; };
interface Row { edition: string; day: string; match: string; club: string }
test('meia temporada: quem devia estar fora ficou, e só pelo tempo certo', async (t) => {
  fakeEngine(t, { cards: true });
  const db = await freshDb(t), u = await foundUniverse(db, TINY, 3), id = u.universeId;
  await runTo(db, id, '2027-07-01');
  const games = (await db.query<Row>(`SELECT f.edition_id edition, f.world_day::text "day", m.id "match", t.club_id club FROM matches.match m JOIN calendar.fixture f ON f.id = m.fixture_id
    JOIN clubs.team t ON t.id IN (f.home_team_id, f.away_team_id) WHERE f.edition_id IS NOT NULL ORDER BY f.world_day, m.id`)).rows;
  const events = (await db.query<{ match: string; player: string; type: string; detail: string }>(`SELECT v.match_id "match", l.player_id player, v.type, v.detail FROM matches.match_event v
    JOIN matches.lineup l ON l.match_id = v.match_id AND l.side = v.side AND l.roster_index = split_part(split_part(v.detail, 'player=', 2), ' ', 1)::int WHERE v.type IN ('yellow_card','red_card')`)).rows;
  const lined = new Set((await db.query<{ k: string }>(`SELECT match_id || ':' || player_id k FROM matches.lineup`)).rows.map((r) => r.k));
  // Quem trocou de clube no meio fica fora desta conferência, que supõe um clube só.
  const clubs = new Map((await db.query<{ p: string; c: string }>('SELECT player_id p, min(club_id) c FROM contracts.contract GROUP BY 1 HAVING count(DISTINCT club_id) = 1')).rows.map((r) => [r.p, r.c]));
  // Refaz a conta por fora, jogo a jogo, só com a súmula.
  const byMatch = groupBy(events, (e) => e.match), state = new Map<string, { yellows: number; out: number }>();
  let missed = 0, open = 0;
  for (const g of games) {
    for (const [k, s] of state) {
      const [edition, player] = k.split(':') as [string, string];
      if (edition !== g.edition || clubs.get(player) !== g.club || !s.out) continue;
      assert.ok(!lined.has(`${g.match}:${player}`), `atleta ${player} suspenso em campo no dia ${g.day}`);
      s.out--; missed++;
    }
    for (const [player, cards] of groupBy(byMatch.get(g.match) ?? [], (e) => e.player)) {
      if (clubs.get(player) !== g.club) continue;
      const k = `${g.edition}:${player}`, s = state.get(k) ?? { yellows: 0, out: 0 }, red = cards.find((c) => c.type === 'red_card');
      if (red) s.out++;
      if (cards.some((c) => c.type === 'yellow_card') && !red?.detail.includes('second_yellow') && ++s.yellows % 3 === 0) s.out++;
      state.set(k, s);
    }
  }
  for (const s of state.values()) open += s.out;
  const real = (await db.query<{ served: number; open: number }>(`SELECT count(served_match_id)::int served, (count(*) - count(served_match_id))::int open FROM discipline.suspension WHERE player_id = ANY($1::bigint[])`, [[...clubs.keys()]])).rows[0]!;
  assert.deepEqual(real, { served: missed, open });
  assert.ok(missed > 8, `${missed}`); // só para a conferência não passar vazia: o número depende dos cartões sorteados
  const seen = (await db.query<{ cause: string; n: number }>('SELECT cause, count(*)::int n FROM discipline.suspension GROUP BY 1 ORDER BY 1')).rows;
  assert.deepEqual(seen.map((r) => r.cause), ['red', 'yellows']);
  assert.deepEqual((await checkIntegrity(db)).filter((c) => c.problems.length), []);

  // Repetir o dia não muda nada.
  const all = async () => (await db.query('SELECT * FROM discipline.suspension ORDER BY id')).rows, before = await all();
  await inTx(db, async (tx) => { for (const g of new Set(games.map((x) => x.day))) await processCards(tx, id, g); });
  assert.deepEqual(await all(), before);

  // O dono vê a suspensão no elenco e na escalação salva, e quem está fora não é escalado.
  const day = await today(db, id), next = await suspendedNext(db, (await db.query<{ id: string }>('SELECT id FROM clubs.team WHERE universe_id = $1', [id])).rows.map((r) => r.id), day);
  const { team, player } = (await db.query<{ team: string; player: string }>(`SELECT DISTINCT ON (x.t) x.t team, x.p player FROM unnest($1::bigint[], $2::bigint[]) x(t, p) JOIN academy.squad_member m ON m.team_id = x.t AND m.player_id = x.p AND m.period @> $3::date
    WHERE NOT EXISTS (SELECT 1 FROM medical.injury i WHERE i.player_id = x.p AND i.returned_on IS NULL) ORDER BY x.t, x.p LIMIT 1`,
    [[...next].flatMap(([t, s]) => [...s].map(() => t)), [...next].flatMap(([, s]) => [...s]), day])).rows[0]!;
  const owner = (await db.query<{ id: string }>(`INSERT INTO identity.app_user (handle) VALUES ('dona') RETURNING id`)).rows[0]!.id;
  await claimClub(db, owner, (await db.query<{ c: string }>('SELECT club_id c FROM clubs.team WHERE id = $1', [team])).rows[0]!.c);
  const view = Squad.parse(await squad(db, owner, team)), him = view.players.find((p) => p.id === player)!;
  assert.ok(him.cards.some((c) => c.suspended.length > 0));
  assert.ok((await cardsOn(db, [player])).get(player)!.some((c) => c.suspended.length > 0));
  const hint = SuggestedLineup.parse(await suggestedLineup(db, owner, team)), named = [...hint.starters, ...hint.bench].map((p) => p.playerId);
  assert.deepEqual([hint.starters.length, new Set(named).size, named.includes(player)], [11, named.length, false], 'a sugestão deixa o suspenso de fora');
  const rest = view.players.filter((p) => p.id !== player), keeper = him.position === 'GK' ? him : rest.find((p) => p.position === 'GK')!;
  const ids = [keeper, ...(keeper === him ? [] : [him]), ...rest.filter((p) => p.position !== 'GK')].slice(0, 11).map((p) => p.id), slot = ids.indexOf(player);
  await inTx(db, (tx) => savePreferred(tx, { teamId: team, universeId: id, version: 0, playerIds: ids, orders: { formation: null, line: null, width: null, intensity: null }, userId: owner }));
  assert.equal(Lineup.parse(await getLineup(db, owner, team)).starters[slot]!.problem, 'suspended');
  assert.equal((await inTx(db, (tx) => chosenLineups(tx, [team], day))).get(team)?.playerIds[slot] ?? null, null);
});

const STAGED: Regulation = {
  name: 'Zera na final', version: 1, pools: { todos: 12 }, champion: { stage: 'b', take: 'winners' }, conduct: { yellows: 2, bench: 7, clearBefore: ['b'] },
  stages: [
    { key: 'a', kind: 'groups', from: [{ pool: 'todos' }], groups: 1, legs: 2, table: { pointsWin: 3, pointsDraw: 1, tiebreakers: ['wins'] } },
    { key: 'b', kind: 'knockout', from: [{ stage: 'a', from: 1, to: 2 }], legs: 1, tie: ['penalties'], pairing: 'open', host: 'merit' }],
};
test('banco: conta por trecho, punição sobrevive ao zerar, e a escalação de suspenso é recusada', async (t) => {
  const db = await freshDb(t), s = await seed(db), [a, b] = s.squads[0] as [string, string];
  await db.query(`UPDATE matches.match SET status = 'void'`);
  const teams = [...s.teams, ...(await db.query<{ id: string }>(`WITH c AS (INSERT INTO clubs.club (universe_id, country_id, name, short_name, control, content_origin)
    SELECT $1, $2, 'Rival ' || n, 'R' || n, 'ai', 'procedural' FROM generate_series(1, 10) n RETURNING id) INSERT INTO clubs.team (universe_id, club_id, category) SELECT $1, id, 'men_first' FROM c RETURNING id`, [s.universe, s.country])).rows.map((r) => r.id)];
  const edition = async (): Promise<string> => inTx(db, async (tx) => {
    const c = (await tx.query<{ id: string }>(`INSERT INTO competitions.competition (universe_id, name, category, format) VALUES ($1,'Copa','men_first','staged') RETURNING id`, [s.universe])).rows[0]!.id;
    const rules = (await tx.query<{ id: string }>(`INSERT INTO competitions.rule_set (name, version, half_seconds, max_substitutions, pitch_length_m, pitch_width_m) VALUES ('padrão',1,60,5,105,68) RETURNING id`)).rows[0]!.id;
    return (await createStagedEdition(tx, { competitionId: c, season: '2027', ruleSetId: rules, regulationId: await createRegulation(tx, STAGED), drawSeed: 1n, pools: { todos: teams.map((teamId) => ({ teamId, country: 'AUR' })) } })).editionId;
  });
  const e = await edition();
  let slot = 0;
  /** Um jogo com os atletas em campo e os cartões pedidos, encerrado e processado. */
  const play = async (day: string, stage: string, players: string[], cards: [number, string, string][]): Promise<string> => {
    const f = (await db.query<{ id: string }>(`INSERT INTO calendar.fixture (universe_id, edition_id, category, phase, home_team_id, away_team_id, world_day, round, slot, attempt, stage) VALUES ($1,$2,'men_first','league',$3,$4,$5,$6,1,1,$7) RETURNING id`, [s.universe, e, teams[0], teams[++slot], day, slot, stage])).rows[0]!.id;
    const m = (await db.query<{ id: string }>(`INSERT INTO matches.match (fixture_id, engine_rules_version, seed, half_seconds, max_substitutions, pitch_length_m, pitch_width_m, surface) VALUES ($1,2,1,60,5,105,68,'dry_grass') RETURNING id`, [f])).rows[0]!.id;
    for (const [i, p] of players.entries()) await db.query('INSERT INTO matches.lineup VALUES ($1,0,$2,$3,7,4,0.5)', [m, i, p]);
    for (const [i, [player, type, why]] of cards.entries()) await db.query('INSERT INTO matches.match_event (match_id, ordinal, tick, type, side, detail) VALUES ($1,$2,$3,$4,0,$5)', [m, i, i, type, `player=${player}${why}`]);
    await db.query(`UPDATE matches.match SET status = 'completed', final_hash = '1', state_format = 3, engine_version = 'x', engine_build = 'x', final_tick = 12000, home_score = 0, away_score = 0, completed_at = now() WHERE id = $1`, [m]);
    await inTx(db, (tx) => processCards(tx, s.universe, day));
    return m;
  };
  const open = async () => (await db.query<{ p: string; c: string }>('SELECT player_id p, cause c FROM discipline.suspension WHERE served_match_id IS NULL ORDER BY id')).rows;
  await db.query(`INSERT INTO contracts.contract (universe_id, club_id, player_id, period, wage_cents_month) SELECT $1, $2, p, '[2027-01-01,2028-01-01)', 1 FROM unnest($3::bigint[]) p`, [s.universe, s.clubs[0], [a, b]]);
  const yellow = (i: number): [number, string, string] => [i, 'yellow_card', ''];
  await play('2027-01-20', 'a', [a, b], [yellow(0)]);
  assert.deepEqual(await open(), []);
  // Dois amarelos no mesmo jogo são um vermelho, e não completam a série.
  await play('2027-01-21', 'a', [a, b], [yellow(1), yellow(1), [1, 'red_card', ' reason=second_yellow']]);
  assert.deepEqual(await open(), [{ p: b, c: 'red' }]);
  await assert.rejects(play('2027-01-22', 'a', [a, b], []), /is suspended/);
  await play('2027-01-23', 'b', [a], [yellow(0)]);
  assert.deepEqual(await open(), [], 'b cumpriu, e o amarelo de a antes da fase b não conta mais');
  // Amarelo que completa a série e vermelho direto no mesmo jogo: dois jogos fora, um de cada vez.
  await play('2027-01-24', 'b', [a, b], [yellow(0), [0, 'red_card', ' reason=serious_foul']]);
  assert.deepEqual(await open(), [{ p: a, c: 'red' }, { p: a, c: 'yellows' }]);
  assert.deepEqual((await cardsOn(db, [a])).get(a)!.map(({ yellows, limit, suspended }) => ({ yellows, limit, suspended })), [{ yellows: 0, limit: 2, suspended: ['red', 'yellows'] }]);
  await play('2027-01-25', 'b', [b], []);
  assert.deepEqual(await open(), [{ p: a, c: 'yellows' }]);
  await assert.rejects(play('2027-01-26', 'b', [a], []), /is suspended/);
  await play('2027-01-27', 'b', [b], []);
  await play('2027-01-28', 'b', [a, b], []);
  await assert.rejects(db.query('DELETE FROM discipline.booking'), /history/);
  await assert.rejects(db.query('UPDATE discipline.suspension SET served_match_id = NULL'), /history|check/);
});
