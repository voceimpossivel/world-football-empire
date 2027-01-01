// Uso: node --test bench/return-lab.ts (LAB_SEED, LAB_SEASONS, LAB_MODE=forced|natural). Ano a ano: o que o investimento na base devolve ao clube e como fica o mundo.
// forced: clubes vizinhos em reputação alternam investimento 5 e 1. natural: os clubes da IA decidem sozinhos. Partida resumida (pesa a escalação), sem o motor.
import test from 'node:test';
import { defaultUniverse } from '../src/app/universe/generate.ts';
import { foundUniverse } from '../src/app/world/found.ts';
import { freshDb } from '../test/support.ts';
import { marketPlayers } from '../src/app/world/market.ts';
import { value, wageRate } from '../src/app/world/market-rules.ts';
import { inTx } from '../src/platform/db.ts';
import { fakeEngine, runTo } from '../test/world-support.ts';

const SEED = Number(process.env['LAB_SEED'] ?? 7), SEASONS = Number(process.env['LAB_SEASONS'] ?? 10), MODE = process.env['LAB_MODE'] ?? 'forced';
test('retorno da base', async (t) => {
  fakeEngine(t);
  const db = await freshDb(t), { universeId: u } = await foundUniverse(db, { ...defaultUniverse, countries: 1, confederations: 1 }, SEED);
  await db.query('UPDATE world.universe SET summary_matches = true WHERE id = $1', [u]);
  const { rows: clubs } = await db.query<{ id: string }>('SELECT id FROM clubs.club WHERE universe_id = $1 ORDER BY reputation DESC, id', [u]);
  const high = clubs.filter((_, i) => i % 4 === 0 || i % 4 === 3).map((c) => c.id), ids = clubs.map((c) => c.id);
  const group = (club: string): string => (high.includes(club) ? 'high' : 'low');
  const starters = new Set<string>();
  for (let year = 2027; year < 2027 + SEASONS; year++) {
    await runTo(db, u, `${year}-01-12`);
    if (MODE === 'forced') await db.query(`INSERT INTO academy.investment (universe_id, club_id, starts_on, level)
      SELECT $1, c, $2::date, CASE WHEN c = ANY($3::bigint[]) THEN 5 ELSE 1 END FROM unnest($4::bigint[]) c
      ON CONFLICT (club_id, starts_on) DO UPDATE SET level = excluded.level`, [u, `${year}-02-01`, high, ids]);
    await runTo(db, u, `${year}-12-30`);
    const day = `${year}-12-30`, all = await inTx(db, (tx) => marketPlayers(tx, u, day)), rate = wageRate(all);
    const men = all.filter((p) => p.category === 'men_first'), levels = men.map((p) => p.level).sort((a, b) => b - a);
    const price = (p: (typeof all)[number]): number => value(rate, p.level, p.age, p.position) / 100;
    const stars = [...men].sort((a, b) => b.level - a.level || a.id.localeCompare(b.id)).slice(0, 20);
    const avg = (l: number[]): number => l.reduce((n, x) => n + x, 0) / l.length, m = avg(levels);
    console.log('WORLD', SEED, year, men.length, m.toFixed(2), Math.sqrt(avg(levels.map((x) => (x - m) ** 2))).toFixed(2), levels.filter((x) => x >= 70).length, levels.filter((x) => x >= 75).length, levels.filter((x) => x >= 80).length, avg(stars.map((p) => p.level)).toFixed(1), Math.round(avg(stars.map(price))), Math.round(men.reduce((n, p) => n + price(p), 0)));
    if (MODE !== 'forced') continue;
    const first = new Map((await db.query<{ player: string; club: string }>(
      `SELECT DISTINCT ON (s.player_id) s.player_id player, t.club_id club FROM academy.squad_member s JOIN clubs.team t ON t.id = s.team_id
       WHERE t.universe_id = $1 AND t.category <> 'men_first' ORDER BY s.player_id, lower(s.period) NULLS FIRST`, [u])).rows.map((r) => [r.player, r.club]));
    // Titular da casa: começou pelo menos metade dos jogos do ano no clube que o formou.
    const reg = (await db.query<{ player: string; club: string }>(
      `WITH game AS (
         SELECT g.id match, s.club_id club, CASE WHEN f.home_team_id = s.id THEN 0 ELSE 1 END side FROM calendar.fixture f JOIN matches.match g ON g.fixture_id = f.id AND g.status = 'completed'
         JOIN clubs.team s ON s.id IN (f.home_team_id, f.away_team_id) AND s.category = 'men_first' WHERE f.universe_id = $1 AND extract(year FROM f.world_day) = $2),
       games AS (SELECT club, count(*) n FROM game GROUP BY club),
       started AS (SELECT g.club, l.player_id player, count(*) n FROM game g JOIN matches.lineup l ON l.match_id = g.match AND l.side = g.side AND l.roster_index < 11 GROUP BY 1, 2)
       SELECT started.player, started.club FROM started JOIN games USING (club) WHERE started.n * 2 >= games.n`, [u, year])).rows.filter((r) => first.get(r.player) === r.club);
    const points = (await db.query<{ club: string; points: number }>(
      `SELECT s.club_id club, sum(CASE WHEN (CASE WHEN f.home_team_id = s.id THEN g.home_score - g.away_score ELSE g.away_score - g.home_score END) > 0 THEN 3 WHEN g.home_score = g.away_score THEN 1 ELSE 0 END)::int points
       FROM calendar.fixture f JOIN matches.match g ON g.fixture_id = f.id AND g.status = 'completed' JOIN clubs.team s ON s.id IN (f.home_team_id, f.away_team_id) AND s.category = 'men_first'
       WHERE f.universe_id = $1 AND extract(year FROM f.world_day) = $2 AND f.phase = 'league' GROUP BY 1`, [u, year])).rows;
    const sales = (await db.query<{ player: string; club: string; cents: string }>('SELECT player_id player, from_club_id club, fee_cents::text cents FROM transfers.transfer WHERE universe_id = $1 AND completed_on <= $2::date', [u, day])).rows
      .filter((r) => first.get(r.player) === r.club);
    const cost = (await db.query<{ club: string; cents: string }>(
      `SELECT e.club_id club, sum(e.amount_cents)::text cents FROM finance.entry e JOIN finance.account a ON a.id = e.account_id JOIN finance.transaction x ON x.id = e.transaction_id
       WHERE a.code = 'academy' AND x.description NOT LIKE 'Novo campo%' AND e.club_id = ANY($1::bigint[]) GROUP BY 1`, [ids])).rows;
    for (const r of reg) starters.add(r.player);
    // O caixa inteiro, conta por conta: salários e compras poupados aparecem aqui.
    const flows = (await db.query<{ club: string; code: string; cents: string }>(
      `SELECT e.club_id club, a.code, sum(e.amount_cents)::text cents FROM finance.entry e JOIN finance.account a ON a.id = e.account_id JOIN finance.transaction x ON x.id = e.transaction_id
       WHERE e.club_id = ANY($1::bigint[]) AND x.world_day >= '2027-01-01' GROUP BY 1, 2`, [ids])).rows;
    for (const g of ['high', 'low']) for (const code of new Set(flows.map((r) => r.code)))
      console.log('FLOW', SEED, year, g, code, Math.round(flows.filter((r) => r.code === code && group(r.club) === g).reduce((n, r) => n + Number(r.cents) / 100, 0)));
    // O que aconteceu com quem o clube formou e passou dos 20 anos: ainda na casa, vendido, ou foi embora sem pagar nada.
    const sold = new Set(sales.map((r) => r.player)), here = new Set(all.filter((p) => first.get(p.id) === p.clubId).map((p) => p.id));
    const grown = (await db.query<{ id: string; level: number }>(`SELECT id, 0 level FROM players.player WHERE universe_id = $1 AND birth_date <= make_date($2::int - 20, 12, 31)`, [u, year])).rows.filter((p) => first.has(p.id));
    for (const g of ['high', 'low']) {
      const mine = grown.filter((p) => group(first.get(p.id)!) === g);
      console.log('FATE', SEED, year, g, mine.filter((p) => here.has(p.id)).length, mine.filter((p) => sold.has(p.id)).length, mine.filter((p) => !here.has(p.id) && !sold.has(p.id)).length);
    }
    for (const g of ['high', 'low']) {
      const home = all.filter((p) => first.get(p.id) === p.clubId && group(p.clubId) === g);
      console.log('CLUB', SEED, year, g, reg.filter((r) => group(r.club) === g).length, Math.round(home.reduce((n, p) => n + price(p), 0)), Math.round(sales.filter((r) => group(r.club) === g).reduce((n, r) => n + Number(r.cents) / 100, 0)),
        Math.round(cost.filter((r) => group(r.club) === g).reduce((n, r) => n + Math.abs(Number(r.cents)) / 100, 0)), points.filter((r) => group(r.club) === g).reduce((n, r) => n + r.points, 0));
    }
  }
});
