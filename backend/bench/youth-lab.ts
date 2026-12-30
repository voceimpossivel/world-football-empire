// Uso: WFE_TEST_DATABASE_URL=... node bench/youth-lab.ts. Com LAB_U15=1, os clubes têm sub-15. Um ano de um país de duas divisões: jogos e minutos por atleta da base, por divisão, e tempo por dia do servidor.
// O motor é o de teste: mede calendário e carga, não futebol.
import test from 'node:test';
import { smallUniverse } from '../src/app/universe/generate.ts';
import { foundUniverse } from '../src/app/world/found.ts';
import { freshDb } from '../test/support.ts';
import { fakeEngine, runTo } from '../test/world-support.ts';

test('um ano da base', async (t) => {
  fakeEngine(t);
  const db = await freshDb(t), { universeId: u } = await foundUniverse(db, { ...smallUniverse, countries: 1, confederations: 1, clubsPerDivision: 8, ...(process.env['LAB_U15'] ? { squads: { ...smallUniverse.squads, men_u15: 16 } } : {}) }, 7), start = performance.now();
  await runTo(db, u, '2027-12-15');
  console.log('segundos', ((performance.now() - start) / 1000).toFixed(1), 'jogos', (await db.query(`SELECT category, count(*)::int n FROM calendar.fixture GROUP BY 1 ORDER BY 1`)).rows);
  console.log((await db.query(
    `WITH pro AS (SELECT t.club_id, c.tier FROM competitions.entry n JOIN competitions.edition e ON e.id = n.edition_id JOIN competitions.competition c ON c.id = e.competition_id JOIN clubs.team t ON t.id = n.team_id WHERE c.category = 'men_first' AND c.tier IS NOT NULL AND e.season = '2027')
     SELECT pro.tier, t.category, count(DISTINCT s.player_id)::int atletas, round((SELECT count(*) FROM calendar.fixture f JOIN clubs.team y ON y.id IN (f.home_team_id, f.away_team_id) JOIN pro p ON p.club_id = y.club_id WHERE y.category = t.category AND p.tier = pro.tier)::numeric / count(DISTINCT t.id), 1) "jogos por equipe",
       round(sum(m.minutes)::numeric / count(DISTINCT s.player_id)) "minutos por atleta"
     FROM academy.squad_member s JOIN clubs.team t ON t.id = s.team_id JOIN pro ON pro.club_id = t.club_id LEFT JOIN LATERAL (SELECT coalesce(sum(minutes), 0) minutes FROM academy.match_minutes x WHERE x.player_id = s.player_id) m ON true
     WHERE s.period @> date '2027-12-01' AND t.category <> 'men_first' GROUP BY 1, 2 ORDER BY 1, 2`)).rows);
});
