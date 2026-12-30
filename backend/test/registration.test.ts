import test from 'node:test';
import assert from 'node:assert/strict';
import { smallUniverse } from '../src/app/universe/generate.ts';
import { foundUniverse } from '../src/app/world/found.ts';
import { registrationIssues, unregisteredIn } from '../src/app/world/registration.ts';
import { registrationOf, regulations, stageSizes } from '../src/modules/competitions/contract.ts';
import { inTx, type Db, type Tx } from '../src/platform/db.ts';
import { freshDb } from './support.ts';
import { fakeEngine, runTo, today } from './world-support.ts';

/** Escreve por cima da história, sem os gatilhos. Só para montar o caso. */
const rewrite = (db: Db, fn: (tx: Tx) => Promise<unknown>) => inTx(db, async (tx) => { await tx.query('SET LOCAL session_replication_role = replica'); await fn(tx); });

test('prazo e limite de cada campeonato', () => {
  assert.deepEqual(registrationOf(regulations.SERIE_A, 'staged', 38), { stage: 'liga', round: 30, maxClubs: 2 });
  assert.deepEqual(registrationOf(regulations.LIBERTADORES, 'staged', 20), { stage: 'semifinal', round: 1, maxClubs: null });
  assert.deepEqual(registrationOf(null, 'league', 38), { stage: null, round: 30, maxClubs: 2 });
  assert.deepEqual(registrationOf(null, 'cup', 5), { stage: null, round: null, maxClubs: 1 });
  for (const until of [{ stage: 'nada' }, { stage: 'liga', round: 39 }, { stage: 'liga', round: 0 }]) assert.throws(() => stageSizes({ ...regulations.SERIE_A, registration: { until } }), JSON.stringify(until));
  assert.throws(() => stageSizes({ ...regulations.SERIE_A, registration: { maxClubs: 0 } }));
});

test('no mundo: quem jogou a copa por um clube não a joga por outro, e quem chega depois do prazo não joga a liga', async (t) => {
  fakeEngine(t);
  const db = await freshDb(t), u = await foundUniverse(db, { ...smallUniverse, countries: 2, confederations: 1 }, 4);
  await runTo(db, u.universeId, '2027-06-15');
  // Uma troca feita à mão, porque o mercado pode não oferecer uma: o melhor atacante que já atuou na copa, para jogar também no clube novo, vai para outro que ainda está nela.
  const swap = (await db.query<{ player: string; to: string; club: string }>(
    `SELECT l.player_id player, o.id "to", o.club_id club FROM matches.lineup l JOIN academy.match_minutes n ON n.match_id = l.match_id AND n.player_id = l.player_id AND n.minutes > 0 JOIN matches.match m ON m.id = l.match_id
     JOIN calendar.fixture f ON f.id = m.fixture_id JOIN competitions.edition e ON e.id = f.edition_id AND e.state = 'running' JOIN competitions.competition k ON k.id = e.competition_id AND k.format = 'cup'
     JOIN players.player p ON p.id = l.player_id AND p.position = 'ST' JOIN clubs.team g ON g.id = CASE l.side WHEN 0 THEN f.home_team_id ELSE f.away_team_id END JOIN contracts.contract c ON c.player_id = p.id AND c.club_id = g.club_id
     JOIN calendar.fixture x ON x.edition_id = e.id AND x.world_day > '2027-06-15' JOIN clubs.team o ON o.id IN (x.home_team_id, x.away_team_id) AND o.id <> g.id
     ORDER BY (SELECT h.finishing FROM players.attribute_history h WHERE h.player_id = p.id ORDER BY h.effective_on DESC LIMIT 1) DESC, l.player_id, o.id LIMIT 1`)).rows[0];
  if (!swap) return assert.fail('nenhum atleta da copa para trocar');
  await rewrite(db, async (tx) => {
    await tx.query(`UPDATE contracts.contract SET club_id = $2, period = '[2027-06-15,2029-01-01)' WHERE player_id = $1`, [swap.player, swap.club]);
    await tx.query(`DELETE FROM academy.squad_member WHERE player_id = $1`, [swap.player]);
    await tx.query(`INSERT INTO academy.squad_member (universe_id, team_id, player_id, period) VALUES ($1,$2,$3,'[2027-06-15,)')`, [u.universeId, swap.to, swap.player]);
  });
  await runTo(db, u.universeId, '2027-11-15');
  const day = await today(db, u.universeId);
  // Conta feita só com escalações e minutos: todo atleta que atuou, com o clube, a edição e o dia.
  const { rows } = await db.query<{ edition: string; format: string; player: string; club: string; day: string }>(
    `SELECT f.edition_id edition, k.format, n.player_id player, t.club_id club, f.world_day::text "day" FROM academy.match_minutes n JOIN matches.match m ON m.id = n.match_id JOIN calendar.fixture f ON f.id = m.fixture_id
     JOIN competitions.edition e ON e.id = f.edition_id JOIN competitions.competition k ON k.id = e.competition_id JOIN matches.lineup l ON l.match_id = m.id AND l.player_id = n.player_id
     JOIN clubs.team t ON t.id = CASE l.side WHEN 0 THEN f.home_team_id ELSE f.away_team_id END WHERE n.minutes > 0 ORDER BY f.world_day`);
  const clubs = new Map<string, Set<string>>();
  for (const r of rows) { const k = `${r.format}:${r.edition}:${r.player}`; clubs.set(k, (clubs.get(k) ?? new Set()).add(r.club)); }
  assert.ok(rows.some((r) => r.format === 'cup'));
  for (const [k, c] of clubs) assert.ok(c.size <= (k.startsWith('cup') ? 1 : 2), `${k} por ${c.size} clubes`);

  // O trocado foi relacionado na liga pelo clube novo, e jogou a copa só pelo antigo. A de outro país não o barra.
  const his = rows.filter((r) => r.player === swap.player);
  // Vale a súmula: quem é relacionado estava inscrito, mesmo que não saia do banco.
  const named = (await db.query<{ format: string }>(
    `SELECT DISTINCT k.format FROM matches.lineup l JOIN matches.match m ON m.id = l.match_id JOIN calendar.fixture f ON f.id = m.fixture_id JOIN competitions.edition e ON e.id = f.edition_id JOIN competitions.competition k ON k.id = e.competition_id
     JOIN clubs.team t ON t.id = CASE l.side WHEN 0 THEN f.home_team_id ELSE f.away_team_id END WHERE l.player_id = $1 AND t.club_id = $2`, [swap.player, swap.club])).rows.map((r) => r.format);
  assert.deepEqual(named, ['league'], 'relacionado na liga pelo clube novo, e nunca na copa');
  assert.ok(his.some((r) => r.format === 'cup'));
  const own = his.find((r) => r.format === 'cup')!.edition, other = (await db.query<{ e: string }>(`SELECT e.id e FROM competitions.edition e JOIN competitions.competition c ON c.id = e.competition_id WHERE c.format = 'cup' AND e.id <> $1 LIMIT 1`, [own])).rows[0]!.e;
  const why = async (editionId: string) => (await unregisteredIn(db, [{ teamId: swap.to, editionId }], day)).get(swap.to)!.get(swap.player);
  assert.deepEqual([await why(own), await why(other)], ['clubs', undefined]);

  // O prazo da liga: o contrato começa na véspera, ainda vale; no próprio dia, não.
  const g = (await db.query<{ team: string; edition: string; player: string; contract: string }>(
    `SELECT t.id team, f.edition_id edition, c.player_id player, c.id contract FROM clubs.team t JOIN calendar.fixture f ON f.home_team_id = t.id JOIN competitions.edition e ON e.id = f.edition_id AND e.state = 'running'
     JOIN competitions.competition k ON k.id = e.competition_id AND k.format = 'league' JOIN contracts.contract c ON c.club_id = t.club_id AND c.period @> $1::date JOIN academy.squad_member s ON s.team_id = t.id AND s.player_id = c.player_id AND s.period @> $1::date
     WHERE t.category = 'men_first' ORDER BY t.id, c.player_id LIMIT 1`, [day])).rows[0];
  if (!g) return assert.fail('nenhuma liga em andamento');
  const rounds = (await db.query<{ n: number; day: string }>(`SELECT round n, min(world_day)::text "day" FROM calendar.fixture WHERE edition_id = $1 GROUP BY 1 ORDER BY 1`, [g.edition])).rows;
  const closes = rounds[Math.ceil(rounds.length * .78) - 1]!.day, before = new Date(Date.parse(closes) - 86_400_000).toISOString().slice(0, 10);
  const reason = async () => (await unregisteredIn(db, [{ teamId: g.team, editionId: g.edition }], day)).get(g.team)!.get(g.player);
  await rewrite(db, (tx) => tx.query(`UPDATE contracts.contract SET period = daterange($2::date, upper(period)) WHERE id = $1`, [g.contract, before]));
  assert.equal(await reason(), undefined);
  await rewrite(db, (tx) => tx.query(`UPDATE contracts.contract SET period = daterange($2::date, upper(period)) WHERE id = $1`, [g.contract, closes]));
  assert.equal(await reason(), 'deadline');
  assert.ok((await registrationIssues(db, g.team, day)).get(g.player)!.some((x) => x.reason === 'deadline'));
});
