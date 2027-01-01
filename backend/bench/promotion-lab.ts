// Uso: node --test bench/promotion-lab.ts (LAB_SEED, LAB_SEASONS). Quantos garotos da base viram titulares no profissional, com que idade, e se quem investe mais colhe mais.
// Mundo padrão de um país. Os clubes são ordenados por reputação e alternam: investimento 5 na base num, 1 no vizinho, refeito a cada ano. O motor é o de teste:
// a escalação, o mercado, a evolução e as viradas são os do jogo; o futebol em campo, não.
import test from 'node:test';
import { defaultUniverse } from '../src/app/universe/generate.ts';
import { foundUniverse } from '../src/app/world/found.ts';
import { freshDb } from '../test/support.ts';
import { marketPlayers } from '../src/app/world/market.ts';
import { value, wageRate } from '../src/app/world/market-rules.ts';
import { inTx } from '../src/platform/db.ts';
import { fakeEngine, runTo } from '../test/world-support.ts';

const SEED = Number(process.env['LAB_SEED'] ?? 7), SEASONS = Number(process.env['LAB_SEASONS'] ?? 5);
test('da base ao profissional', async (t) => {
  fakeEngine(t);
  const db = await freshDb(t), { universeId: u } = await foundUniverse(db, { ...defaultUniverse, countries: 1, confederations: 1 }, SEED);
  const { rows: clubs } = await db.query<{ id: string }>('SELECT id FROM clubs.club WHERE universe_id = $1 ORDER BY reputation DESC, id', [u]);
  // Pares vizinhos em reputação, com a ordem dentro do par alternando, para nenhum grupo ficar sempre com o maior.
  const high = clubs.filter((_, i) => i % 4 === 0 || i % 4 === 3).map((c) => c.id), low = clubs.filter((c) => !high.includes(c.id)).map((c) => c.id);
  const invest = (month: string) => db.query(`INSERT INTO academy.investment (universe_id, club_id, starts_on, level)
    SELECT $1, c, $2::date, CASE WHEN c = ANY($3::bigint[]) THEN 5 ELSE 1 END FROM unnest($4::bigint[]) c
    ON CONFLICT (club_id, starts_on) DO UPDATE SET level = excluded.level`, [u, `${month}-01`, high, clubs.map((c) => c.id)]);
  // Quem estava em alguma base no começo ou passou por uma depois é cria do clube onde estava.
  const seen = new Set<string>();
  for (let year = 2027; year < 2027 + SEASONS; year++) {
    await runTo(db, u, `${year}-01-12`);
    await invest(`${year}-02`);
    await runTo(db, u, `${year}-12-30`);
    const { rows } = await db.query<{ id: string; club: string; age: number; starts: number; games: number }>(
      `WITH game AS (
         SELECT m.id match, s.club_id club, CASE WHEN f.home_team_id = s.id THEN 0 ELSE 1 END side FROM calendar.fixture f JOIN matches.match m ON m.fixture_id = f.id AND m.status = 'completed'
         JOIN clubs.team s ON s.id IN (f.home_team_id, f.away_team_id) AND s.category = 'men_first' WHERE f.universe_id = $1 AND extract(year FROM f.world_day) = $2),
       played AS (SELECT club, count(*)::int games FROM game GROUP BY club),
       started AS (SELECT g.club, l.player_id player, count(*)::int starts FROM game g JOIN matches.lineup l ON l.match_id = g.match AND l.side = g.side AND l.roster_index < 11 GROUP BY 1, 2)
       SELECT st.player id, st.club, extract(year FROM age(make_date($2::int, 12, 31), p.birth_date))::int age, st.starts, pl.games
       FROM started st JOIN played pl USING (club) JOIN players.player p ON p.id = st.player
       WHERE st.starts * 2 >= pl.games AND EXISTS (SELECT 1 FROM academy.squad_member b JOIN clubs.team y ON y.id = b.team_id
         WHERE b.player_id = st.player AND y.club_id = st.club AND y.category <> 'men_first' AND lower(b.period) <= make_date($2::int, 12, 30))`, [u, year]);
    for (const r of rows) {
      if (seen.has(r.id)) continue;
      seen.add(r.id);
      console.log('NEW', SEED, year, high.includes(r.club) ? 'high' : 'low', r.club, r.age, r.starts, r.games);
    }
    const q = await db.query<{ high: boolean; n: number; regulars: number }>(
      `SELECT t.club_id = ANY($2::bigint[]) high, count(*)::int n, 0 regulars FROM academy.squad_member m JOIN clubs.team t ON t.id = m.team_id AND t.category = 'men_u20'
       WHERE t.universe_id = $1 AND m.period @> make_date($3::int, 12, 30) GROUP BY 1`, [u, high, year]);
    console.log('YEAR', SEED, year, clubs.length, high.length, low.length, JSON.stringify(q.rows));
  }
  // No fim: nível, teto e valor de quem veio da base de cada clube, o que se vendeu e o que o investimento custou.
  const end = `${2027 + SEASONS - 1}-12-30`, all = await inTx(db, (tx) => marketPlayers(tx, u, end)), rate = wageRate(all);
  const first = new Map((await db.query<{ player: string; club: string }>(
    `SELECT DISTINCT ON (m.player_id) m.player_id player, t.club_id club FROM academy.squad_member m JOIN clubs.team t ON t.id = m.team_id
     WHERE t.universe_id = $1 AND t.category <> 'men_first' ORDER BY m.player_id, lower(m.period) NULLS FIRST`, [u])).rows.map((r) => [r.player, r.club]));
  const ceiling = new Map((await db.query<{ id: string; c: number }>('SELECT g.player_id id, least(100, g.ceiling + coalesce(u.points, 0))::float8 c FROM academy.growth_ceiling g LEFT JOIN academy.ceiling_gain u ON u.player_id = g.player_id')).rows.map((r) => [r.id, r.c]));
  const group = (club: string): string => (high.includes(club) ? 'high' : 'low');
  for (const p of all) {
    const club = first.get(p.id);
    // Só quem chegou a 20 anos ou virou titular: os meninos ainda na base não têm preço comparável.
    if (!club || (p.age < 20 && !seen.has(p.id))) continue;
    console.log('END', SEED, group(club), seen.has(p.id) ? 1 : 0, p.age, p.level.toFixed(1), (ceiling.get(p.id) ?? 0).toFixed(1), Math.round(value(rate, p.level, p.age, p.position) / 100), Math.round(value(rate, ceiling.get(p.id) ?? p.level, 26, p.position) / 100));
  }
  const cost = (await db.query<{ club: string; cents: string }>(
    `SELECT e.club_id club, sum(e.amount_cents)::text cents FROM finance.entry e JOIN finance.account a ON a.id = e.account_id JOIN finance.transaction x ON x.id = e.transaction_id
     WHERE a.code = 'academy' AND x.description NOT LIKE 'Novo campo%' AND e.club_id = ANY($1::bigint[]) GROUP BY 1`, [clubs.map((c) => c.id)])).rows;
  for (const r of cost) console.log('COST', SEED, group(r.club), Math.round(Number(r.cents) / 100));
  for (const r of (await db.query<{ player: string; cents: string }>('SELECT player_id player, fee_cents::text cents FROM transfers.transfer WHERE universe_id = $1', [u])).rows) {
    const club = first.get(r.player);
    if (club) console.log('SOLD', SEED, group(club), Math.round(Number(r.cents) / 100));
  }
});
