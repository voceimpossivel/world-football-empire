import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { smallUniverse } from '../src/app/universe/generate.ts';
import { foundUniverse } from '../src/app/world/found.ts';
import { advanceDay, type ClockOptions } from '../src/app/world/clock.ts';
import { SLOTS, candidates, pickLineup, rating, type Candidate } from '../src/app/world/lineup.ts';
import { savePreferred, verifyReplay } from '../src/modules/matches/contract.ts';
import { balanceDrift } from '../src/modules/finance/contract.ts';
import { inTx, type Db } from '../src/platform/db.ts';
import { freshDb, walkTo } from './support.ts';

const real = process.env['WFE_MATCH_RUNNER'];
const fake = (t: TestContext) => {
  t.after(() => { process.env['WFE_MATCH_RUNNER'] = real; });
  process.env['WFE_MATCH_RUNNER'] = new URL('./fake-engine.mjs', import.meta.url).pathname;
};
const count = async (db: Db, sql: string, args: unknown[] = []): Promise<number> => (await db.query(sql, args)).rowCount!;
const today = async (db: Db): Promise<string> => (await db.query<{ d: string }>('SELECT current_day::text d FROM world.universe')).rows[0]!.d;
async function runTo(db: Db, id: string, day: string, o: (n: number) => ClockOptions = () => ({})): Promise<void> {
  for (let n = 0; (await today(db)) < day; n++) await advanceDay(db, id, o(n)).catch((e: Error) => { if (e.message !== 'queda') throw e; });
}

/** A história contada por nomes, sem nenhum id: dois bancos diferentes podem ser comparados. */
async function story(db: Db): Promise<Record<string, string>> {
  const q: Record<string, string> = {
    jogos: `SELECT f.world_day, h.name, a.name, t.category, m.seed, m.home_score, m.away_score, m.final_hash,
        (SELECT string_agg(p.full_name, ',' ORDER BY l.side, l.roster_index) FROM matches.lineup l JOIN players.player p ON p.id = l.player_id WHERE l.match_id = m.id)
      FROM matches.match m JOIN calendar.fixture f ON f.id = m.fixture_id JOIN clubs.team t ON t.id = f.home_team_id JOIN clubs.club h ON h.id = t.club_id
      JOIN clubs.team s ON s.id = f.away_team_id JOIN clubs.club a ON a.id = s.club_id`,
    atletas: `SELECT p.full_name, p.birth_date, a.* FROM players.player p JOIN players.attribute_history a ON a.player_id = p.id`,
    condicao: `SELECT p.full_name, p.birth_date, c.fatigue FROM players.player p JOIN academy.condition c ON c.player_id = p.id`,
    minutos: `SELECT p.full_name, p.birth_date, m.world_day, m.counts_on, m.minutes FROM players.player p JOIN academy.match_minutes m ON m.player_id = p.id`,
    contratos: `SELECT p.full_name, p.birth_date, c.name, k.period, k.wage_cents_month FROM contracts.contract k JOIN players.player p ON p.id = k.player_id JOIN clubs.club c ON c.id = k.club_id`,
    razao: `SELECT c.name, x.world_day, x.description, a.code, e.amount_cents FROM finance.entry e JOIN finance.transaction x ON x.id = e.transaction_id JOIN finance.account a ON a.id = e.account_id JOIN clubs.club c ON c.id = e.club_id`,
    titulos: `SELECT c.name, e.season, s.position, b.name FROM competitions.final_standing s JOIN competitions.edition e ON e.id = s.edition_id JOIN competitions.competition c ON c.id = e.competition_id
      JOIN clubs.team t ON t.id = s.team_id JOIN clubs.club b ON b.id = t.club_id`,
  };
  const out: Record<string, string> = {};
  for (const [k, sql] of Object.entries(q)) {
    const { rows } = await db.query<Record<string, unknown>>({ text: sql, rowMode: 'array' } as never);
    // attribute_history traz player_id na terceira coluna; os demais não têm ids.
    const lines = (rows as unknown as unknown[][]).map((r) => JSON.stringify(k === 'atletas' ? [...r.slice(0, 2), ...r.slice(3)] : r)).sort();
    out[k] = `${lines.length}:${createHash('sha256').update(lines.join('\n')).digest('hex').slice(0, 16)}`;
  }
  return out;
}

test('um ano inteiro e a virada: com quedas em todas as fases, a história é a mesma', async (t) => {
  fake(t);
  const [a, b] = [await freshDb(t), await freshDb(t)];
  await b.query(`INSERT INTO world.universe (name, kind, current_day) VALUES ('desloca os ids','custom','2027-01-01')`);
  await b.query(`DELETE FROM world.universe`);
  const [ua, ub] = [await foundUniverse(a, smallUniverse, 11), await foundUniverse(b, smallUniverse, 11)];
  const phases = ['created', 'played', 'consumed', 'closing'] as const;
  let falls = 0;
  await Promise.all([
    runTo(a, ua.universeId, '2028-02-02'),
    // Quem cai repete o mesmo dia: de cada nove tentativas, quatro morrem, uma em cada fase.
    runTo(b, ub.universeId, '2028-02-02', (n) => ({ checkpoint: (p) => { if (p === phases[n % 9]) { falls++; throw new Error('queda'); } } })),
  ]);
  assert.ok(falls > 200, `${falls} quedas`);
  const s = await story(a);
  assert.deepEqual(await story(b), s);
  assert.match(s['jogos']!, /^112:/);

  // O ano aconteceu de verdade.
  assert.equal(await count(a, `SELECT 1 FROM matches.match WHERE status <> 'completed' OR home_score IS NULL`), 0);
  assert.equal(await count(a, `SELECT 1 FROM competitions.edition WHERE season = '2027' AND state = 'finished' AND champion_team_id IS NOT NULL`), 8);
  assert.equal(await count(a, `SELECT 1 FROM competitions.edition WHERE season = '2028'`), 8);
  assert.equal(await count(a, `SELECT 1 FROM calendar.fixture f JOIN matches.match m ON m.fixture_id = f.id WHERE f.world_day >= '2028-01-01'`) , 16, 'a temporada nova começou');
  assert.equal(await count(a, `SELECT 1 FROM competitions.entry n JOIN competitions.edition e ON e.id = n.edition_id JOIN competitions.competition c ON c.id = e.competition_id
    JOIN competitions.entry o ON o.team_id = n.team_id JOIN competitions.edition x ON x.id = o.edition_id AND x.season = '2027' JOIN competitions.competition d ON d.id = x.competition_id
    WHERE e.season = '2028' AND n.category = 'men_first' AND c.tier <> d.tier`), 4, 'um sobe e um desce em cada país');
  assert.equal(await count(a, `SELECT sum(amount_cents) FROM finance.entry GROUP BY transaction_id HAVING sum(amount_cents) <> 0`), 0);
  assert.deepEqual(await inTx(a, (tx) => balanceDrift(tx)), []);
  for (const m of (await a.query<{ id: string }>('SELECT id FROM matches.match ORDER BY id LIMIT 5')).rows) assert.equal((await verifyReplay(a, m.id)).ok, true);
});

test('dois processos no mesmo dia: o mundo anda um dia só', async (t) => {
  fake(t);
  const db = await freshDb(t), u = await foundUniverse(db, smallUniverse, 3);
  const r = await Promise.allSettled([1, 2, 3].map(() => advanceDay(db, u.universeId)));
  const ok = r.filter((x) => x.status === 'fulfilled').length;
  assert.ok(ok >= 1);
  assert.equal(await count(db, `SELECT 1 FROM platform.event WHERE type = 'world.day_advanced'`), ok);
  assert.equal(await today(db), `2027-01-${10 + ok}`);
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
  fake(t);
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
  assert.deepEqual((await db.query('SELECT type, a, received_tick::int t FROM matches.command')).rows, [{ type: 1, a: 70, t: 0 }]);
});

test('escolha dos onze: posições certas, cansaço pesa, elenco curto', () => {
  const POS = ['GK', 'GK', 'RB', 'CB', 'CB', 'CB', 'LB', 'RW', 'CM', 'CM', 'CM', 'LW', 'ST', 'ST', 'ST', 'RB', 'LB', 'LW'];
  const base = { pace: 60, acceleration: 60, stamina: 60, strength: 60, passing: 60, dribbling: 60, finishing: 60, tackling: 60, positioning: 60, goalkeeping: 60, composure: 60 };
  const squad: Candidate[] = POS.map((position, i) => ({ playerId: String(i + 1), position, secondary: [], heightCm: 180, condition: 1, skills: { ...base } }));
  const xi = pickLineup(squad, 7)!;
  assert.deepEqual(xi.slice(0, 11).map((c) => c.position), [...SLOTS]);
  assert.deepEqual([xi.length, xi[11]!.position], [18, 'GK']);
  assert.deepEqual(pickLineup([...squad].reverse(), 7), xi, 'a ordem de entrada não importa');
  const tired = squad.map((c) => (c.playerId === xi[0]!.playerId ? { ...c, condition: 0 } : c));
  assert.notEqual(pickLineup(tired, 7)![0]!.playerId, xi[0]!.playerId);
  assert.equal(pickLineup(squad.slice(0, 10), 7), null);
  assert.equal(pickLineup(squad.filter((c) => c.position !== 'GK').slice(0, 11), 7)!.length, 11, 'sem goleiro, alguém vai para o gol');
});
