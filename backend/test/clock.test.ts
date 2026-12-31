import test from 'node:test';
import assert from 'node:assert/strict';
import { smallUniverse } from '../src/app/universe/generate.ts';
import { foundUniverse } from '../src/app/world/found.ts';
import { advanceDay } from '../src/app/world/clock.ts';
import { injuryReport } from '../src/app/world/injury-lab.ts';
import { SLOTS, candidates, pickLineup, rating, type Candidate } from '../src/app/world/lineup.ts';
import { savePreferred, verifyReplay } from '../src/modules/matches/contract.ts';
import { balanceDrift } from '../src/modules/finance/contract.ts';
import { inTx, type Db } from '../src/platform/db.ts';
import { freshDb, walkTo } from './support.ts';
import { fakeEngine, runTo, story, today } from './world-support.ts';
import { seasonSummaryOf } from '../src/app/world/season-summary.ts';

const count = async (db: Db, sql: string, args: unknown[] = []): Promise<number> => (await db.query(sql, args)).rowCount!;

test('um ano inteiro e a virada: com quedas em todas as fases, a história é a mesma', async (t) => {
  fakeEngine(t);
  // Semente 13: com a chuva mudando o piso e as lesões, a 11 deixou de ter zebra na copa, e o teste precisa de ao menos uma.
  const [a, b] = [await freshDb(t), await freshDb(t)];
  const [ua, ub] = [await foundUniverse(a, smallUniverse, 13), (await foundUniverse(b, { ...smallUniverse, countries: 1, confederations: 1 }, 12, { name: 'desloca os ids' }), await foundUniverse(b, smallUniverse, 13))];
  const phases = ['created', 'played', 'consumed', 'closing'] as const;
  let falls = 0;
  await Promise.all([
    runTo(a, ua.universeId, '2028-02-02'),
    // E joga as partidas de cada dia de trás para a frente: quem acaba primeiro não pode mudar nada.
    // Quem cai repete o mesmo dia: de cada nove tentativas, quatro morrem, uma em cada fase.
    runTo(b, ub.universeId, '2028-02-02', (n) => ({ order: (m) => m.reverse(), checkpoint: (p) => { if (p === phases[n % 9]) { falls++; throw new Error('queda'); } } })),
  ]);
  assert.ok(falls > 200, `${falls} quedas`);
  const s = await story(a, ua.universeId);
  assert.deepEqual(await story(b, ub.universeId), s);
  // Empate na copa pede outro jogo: descontados esses, o total é sempre o mesmo.
  assert.equal(Number(s['jogos']!.split(':')[0]) - await count(a, 'SELECT 1 FROM calendar.fixture WHERE attempt = 2'), 210);
  assert.ok(await count(a, 'SELECT 1 FROM transfers.transfer') > 0, 'houve transferência com quedas no meio da janela');

  // O ano aconteceu de verdade.
  assert.equal(await count(a, `SELECT 1 FROM matches.match WHERE status <> 'completed' OR home_score IS NULL`), 0);
  assert.equal(await count(a, `SELECT 1 FROM competitions.edition WHERE season = '2027' AND state = 'finished' AND champion_team_id IS NOT NULL`), 18);
  assert.equal(await count(a, `SELECT 1 FROM competitions.edition WHERE season = '2028'`), 18);
  // A copa de cada país acabou em campo, e pagou uma vez cada fase alcançada: quatro na 2, dois na 3 e o campeão.
  const cup = `competitions.edition e JOIN competitions.competition c ON c.id = e.competition_id AND c.format = 'cup' AND c.category = 'men_first' AND e.season = '2027'`;
  assert.equal(await count(a, `SELECT 1 FROM competitions.tie t JOIN ${cup} ON e.id = t.edition_id WHERE t.winner_team_id IS NOT NULL`), 14);
  assert.equal(await count(a, `SELECT 1 FROM finance.transaction x JOIN ${cup} ON x.idempotency_key LIKE 'prize:2027:' || c.name || ':%'`), 14);
  assert.equal(await count(a, `SELECT 1 FROM finance.transaction x JOIN ${cup} ON x.idempotency_key = 'prize:2027:' || c.name || ':champion' JOIN clubs.team t ON t.id = e.champion_team_id AND t.club_id = x.club_id`), 2);
  assert.equal(await count(a, `SELECT 1 FROM press.news n JOIN ${cup} ON e.id = n.edition_id JOIN clubs.team t ON t.id = e.champion_team_id AND t.club_id = n.club_id WHERE n.code = 'title_cup'`), 2);
  assert.equal(await count(a, `SELECT 1 FROM clubs.reputation_change r JOIN ${cup} ON true JOIN clubs.team t ON t.id = e.champion_team_id AND t.club_id = r.club_id WHERE r.season = 2027 AND r.titles >= 60`), 2);
  // Zebras: a mesma conta, feita daqui, a partir dos confrontos.
  const tier = (team: string) => `(SELECT k.tier FROM competitions.entry n JOIN competitions.edition d ON d.id = n.edition_id JOIN competitions.competition k ON k.id = d.competition_id WHERE n.team_id = ${team} AND n.league_season = '2027')`;
  const upsets = await count(a, `SELECT 1 FROM competitions.tie t JOIN ${cup} ON e.id = t.edition_id WHERE t.round < 3 AND ${tier('t.winner_team_id')} = 2 AND 1 IN (${tier('t.home_team_id')}, ${tier('t.away_team_id')})`);
  assert.ok(upsets > 0);
  assert.equal(await count(a, `SELECT 1 FROM press.news WHERE code = 'cup_upset' AND world_day < '2028-01-01'`), upsets);
  assert.equal(await count(a, `SELECT 1 FROM calendar.fixture f JOIN matches.match m ON m.fixture_id = f.id WHERE f.world_day >= '2028-01-01'`) , 24, 'a temporada nova começou');
  assert.equal(await count(a, `SELECT 1 FROM competitions.entry n JOIN competitions.edition e ON e.id = n.edition_id JOIN competitions.competition c ON c.id = e.competition_id
    JOIN competitions.entry o ON o.team_id = n.team_id JOIN competitions.edition x ON x.id = o.edition_id AND x.season = '2027' JOIN competitions.competition d ON d.id = x.competition_id
    WHERE e.season = '2028' AND n.category = 'men_first' AND c.tier <> d.tier`), 4, 'um sobe e um desce em cada país');
  assert.equal(await count(a, `SELECT sum(amount_cents) FROM finance.entry GROUP BY transaction_id HAVING sum(amount_cents) <> 0`), 0);
  // O resumo da temporada conta a mesma história: o campeão da copa, o dinheiro que ela pagou e o ano seguinte.
  const { rows: [won] } = await a.query<{ club: string; edition: string }>(
    `SELECT t.club_id club, e.id edition FROM competitions.edition e JOIN competitions.competition c ON c.id = e.competition_id AND c.format = 'cup' AND c.category = 'men_first' AND e.season = '2027'
     JOIN clubs.team t ON t.id = e.champion_team_id ORDER BY e.id LIMIT 1`);
  const sum = await inTx(a, (tx) => seasonSummaryOf(tx, ua.universeId, won!.club, '2028-02-02', '2027', true));
  const cupLine = sum.competitions.find((c) => c.editionId === won!.edition)!, league = sum.competitions.find((c) => c.tier !== null)!;
  assert.deepEqual([sum.over, cupLine.champion, cupLine.won + cupLine.drawn + cupLine.lost, sum.next!.season], [true, true, cupLine.played, '2028']);
  assert.ok(league.position !== null && sum.expectation!.position === league.position && sum.expectation!.met === (league.position <= sum.expectation!.expected));
  // Mundo sem torneio continental: com o ano seguinte montado, a lista é vazia, não desconhecida.
  assert.deepEqual([sum.qualified, sum.movement], [[], league.outcome]);
  assert.ok(BigInt(sum.prizes!.totalCents) > 0n && sum.next!.competitions.length > 0 && sum.next!.startsOn! >= '2028-01-01');
  assert.equal((await inTx(a, (tx) => seasonSummaryOf(tx, ua.universeId, won!.club, '2028-02-02', null, false))).prizes, null);
  // A meta vista antes da virada é a mesma que fica gravada nela.
  const c = await freshDb(t), uc = await foundUniverse(c, smallUniverse, 13);
  await runTo(c, uc.universeId, '2027-12-20');
  const { rows: clubs } = await c.query<{ id: string }>('SELECT id FROM clubs.club WHERE universe_id = $1 ORDER BY id', [uc.universeId]);
  const goals = () => inTx(c, async (tx) => { const out: (number | undefined)[] = []; for (const k of clubs) out.push((await seasonSummaryOf(tx, uc.universeId, k.id, '2027-12-20', '2027', false)).expectation?.expected); return out; });
  const before = await goals();
  await runTo(c, uc.universeId, '2028-01-02');
  assert.deepEqual(await goals(), before);
  // Quem saiu e quem chegou: cada decisão da virada e cada venda do ano aparece uma vez no clube dela.
  const { rows: [busy] } = await a.query<{ club: string; gone: number; came: number }>(
    `WITH c AS (SELECT club_id club FROM contracts.season_decision WHERE kind IN ('not_renewed', 'released', 'retired') GROUP BY 1 ORDER BY count(*) DESC, 1 LIMIT 1)
     SELECT c.club, (SELECT count(*)::int FROM contracts.season_decision d WHERE d.club_id = c.club AND d.decided_on = '2027-12-31' AND d.kind IN ('not_renewed', 'released', 'retired'))
       + (SELECT count(*)::int FROM transfers.transfer t WHERE t.from_club_id = c.club AND t.completed_on >= '2027-01-01') gone,
       (SELECT count(*)::int FROM transfers.transfer t WHERE t.to_club_id = c.club AND t.completed_on >= '2027-01-01') came FROM c`);
  const moves = await inTx(a, (tx) => seasonSummaryOf(tx, ua.universeId, busy!.club, '2028-02-02', '2027', false));
  assert.ok(busy!.gone > 0);
  assert.deepEqual([moves.left.filter((m) => !['loaned', 'loan_end'].includes(m.reason)).length, moves.arrived.filter((m) => m.reason === 'bought').length], [busy!.gone, busy!.came]);
  assert.deepEqual(await inTx(a, (tx) => balanceDrift(tx)), []);

  // O ano também teve lesões, em quantidade plausível, e ninguém jogou lesionado.
  const med = await injuryReport(a, ua.universeId);
  assert.ok(med.perThousandHours.match > 8 && med.perThousandHours.match < 45 && med.perThousandHours.training > 1.3 && med.perThousandHours.training < 6, JSON.stringify(med));
  assert.ok(med.perPlayerYear > .6 && med.perPlayerYear < 2.5 && med.outPerTeam.percent > 1.5 && med.outPerTeam.percent < 14, JSON.stringify(med));
  assert.ok(med.severity['mild']! > med.severity['severe']! && med.severity['moderate']! > med.severity['severe']!, JSON.stringify(med));
  assert.equal(await count(a, `SELECT 1 FROM matches.lineup l JOIN matches.match m ON m.id = l.match_id JOIN calendar.fixture f ON f.id = m.fixture_id
    JOIN medical.injury i ON i.player_id = l.player_id AND i.injured_on < f.world_day AND coalesce(i.returned_on, 'infinity') > f.world_day`), 0);
  assert.equal(await count(a, `SELECT 1 FROM medical.injury i JOIN academy.match_minutes m ON m.player_id = i.player_id AND m.world_day = i.injured_on WHERE i.origin = 'match' AND m.match_id = i.match_id`), await count(a, `SELECT 1 FROM medical.injury WHERE origin = 'match'`));
  assert.equal(await count(a, `SELECT 1 FROM medical.injury WHERE returned_on IS NULL AND heals_on <= '2028-02-02'`), 0, 'ninguém fica fora além da hora');
  for (const m of (await a.query<{ id: string }>('SELECT id FROM matches.match ORDER BY id LIMIT 5')).rows) assert.equal((await verifyReplay(a, m.id)).ok, true);
});

test('dois processos no mesmo dia: o mundo anda um dia só', async (t) => {
  fakeEngine(t);
  const db = await freshDb(t), u = await foundUniverse(db, smallUniverse, 3);
  const r = await Promise.allSettled([1, 2, 3].map(() => advanceDay(db, u.universeId)));
  const ok = r.filter((x) => x.status === 'fulfilled').length;
  assert.ok(ok >= 1);
  assert.equal(await count(db, `SELECT 1 FROM platform.event WHERE type = 'world.day_advanced'`), ok);
  assert.equal(await today(db, u.universeId), `2027-01-${10 + ok}`);
});

test('motor sem gols: a partida acontece, o placar fica nulo e nenhuma tabela a conta', async (t) => {
  const db = await freshDb(t), u = await foundUniverse(db, smallUniverse, 5);
  if (await scores()) return t.skip('o motor instalado já produz placar');
  await runTo(db, u.universeId, '2027-02-02');
  assert.equal(await count(db, `SELECT 1 FROM matches.match WHERE status = 'completed' AND home_score IS NULL`), 16);
  assert.equal(await count(db, 'SELECT 1 FROM competitions.result'), 0);
  assert.equal(await count(db, `SELECT 1 FROM academy.match_minutes WHERE minutes > 0`), 16 * 22);
});
async function scores(): Promise<boolean> {
  const { simulate } = await import('../src/modules/engine/contract.ts');
  const p = { maxSpeed: 8, accel: 4, stamina: .6 }, team = Array.from({ length: 11 }, () => p);
  return (await simulate({ seed: '1', pitchLength: 105, pitchWidth: 68, halfSeconds: 1, maxSubs: 0, surface: 'dry_grass', rosters: [team, team], commands: [] })).score !== undefined;
}

test('a escalação da pessoa vale; o que falta é completado', async (t) => {
  fakeEngine(t);
  const db = await freshDb(t), u = await foundUniverse(db, smallUniverse, 8);
  // walkTo não processa a academia, então este teste só olha a criação das partidas.
  await walkTo(db, u.universeId, '2027-02-01');
  const team = (await db.query<{ t: string }>(`SELECT home_team_id t FROM calendar.fixture f WHERE world_day = '2027-02-01' AND category = 'men_first' ORDER BY id LIMIT 1`)).rows[0]!.t;
  const user = (await db.query<{ id: string }>(`INSERT INTO identity.app_user (handle) VALUES ('tecnico') RETURNING id`)).rows[0]!.id;
  const squad = (await candidates(db, [team], '2027-02-01')).get(team)!, best = pickLineup(squad, 7)!;
  // De propósito, o pior jogador de linha no ataque.
  const worst = squad.filter((c) => c.position !== 'GK' && !best.slice(0, 11).includes(c)).sort((a, b) => rating(a, 'ST') - rating(b, 'ST'))[0]!;
  const mine = [...best.slice(0, 10).map((c) => c.playerId), worst.playerId];
  await inTx(db, (tx) => savePreferred(tx, { teamId: team, universeId: u.universeId, version: 0, playerIds: mine, orders: { formation: null, line: 70, width: null, intensity: null }, userId: user } as never));
  await db.query(`UPDATE contracts.contract SET period = daterange(lower(period), '2027-01-20') WHERE player_id = $1`, [mine[5]]);
  await assert.rejects(advanceDay(db, u.universeId, { checkpoint: () => { throw new Error('queda'); } }), /queda/);
  const line = (await db.query<{ p: string }>(`SELECT l.player_id p FROM matches.lineup l JOIN matches.match m ON m.id = l.match_id JOIN calendar.fixture f ON f.id = m.fixture_id WHERE f.home_team_id = $1 AND l.side = 0 ORDER BY roster_index`, [team])).rows.map((r) => r.p);
  assert.deepEqual(line.slice(0, 11).filter((_, i) => i !== 5), mine.filter((_, i) => i !== 5));
  assert.ok(line[5] !== mine[5] && !mine.includes(line[5]!));
  assert.deepEqual((await db.query('SELECT type, a, received_tick::int t FROM matches.command WHERE user_id IS NOT NULL')).rows, [{ type: 1, a: 70, t: 0 }]);
});

test('escolha dos onze: posições certas, cansaço pesa, elenco curto', () => {
  const POS = ['GK', 'GK', 'RB', 'CB', 'CB', 'CB', 'LB', 'RW', 'CM', 'CM', 'CM', 'LW', 'ST', 'ST', 'ST', 'RB', 'LB', 'LW'];
  const base = { pace: 60, acceleration: 60, stamina: 60, strength: 60, passing: 60, dribbling: 60, finishing: 60, tackling: 60, positioning: 60, goalkeeping: 60, composure: 60 };
  const squad: Candidate[] = POS.map((position, i) => ({ playerId: String(i + 1), position, secondary: [], heightCm: 180, foreign: false, condition: 1, skills: { ...base } }));
  const xi = pickLineup(squad, 7)!;
  assert.deepEqual(xi.slice(0, 11).map((c) => c.position), [...SLOTS]);
  assert.deepEqual([xi.length, xi[11]!.position], [18, 'GK']);
  assert.deepEqual(pickLineup([...squad].reverse(), 7), xi, 'a ordem de entrada não importa');
  const tired = squad.map((c) => (c.playerId === xi[0]!.playerId ? { ...c, condition: 0 } : c));
  assert.notEqual(pickLineup(tired, 7)![0]!.playerId, xi[0]!.playerId);
  assert.equal(pickLineup(squad.slice(0, 10), 7), null);
  assert.equal(pickLineup(squad.filter((c) => c.position !== 'GK').slice(0, 11), 7)!.length, 11, 'sem goleiro, alguém vai para o gol');
});
