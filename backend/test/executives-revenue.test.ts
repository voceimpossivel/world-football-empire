import test from 'node:test';
import { smallUniverse } from '../src/app/universe/generate.ts';
import { foundUniverse } from '../src/app/world/found.ts';
import { freshDb } from './support.ts';
import { fakeEngine, runTo } from './world-support.ts';

// Medida, não contrato: receita anual real por faixa no mundo de teste, para ligar o salário dos dirigentes à receita.
test('receita anual por faixa no mundo de teste (medida)', async (t) => {
  fakeEngine(t);
  const db = await freshDb(t), { universeId } = await foundUniverse(db, { ...smallUniverse, clubsPerDivision: 8 }, 13);
  await runTo(db, universeId, '2027-09-30');
  const rows = (await db.query<{ tier: number; clubs: string; median: string; mean: string }>(
    `WITH c AS (SELECT cl.id club_id, COALESCE((SELECT min(k.tier) FROM clubs.team t JOIN competitions.entry en ON en.team_id = t.id AND en.league_season IS NOT NULL
          JOIN competitions.edition d ON d.id = en.edition_id JOIN competitions.competition k ON k.id = d.competition_id WHERE t.club_id = cl.id AND t.category = 'men_first'), 4) tier
        FROM clubs.club cl WHERE cl.universe_id = $1),
     rev AS (SELECT e.club_id, -sum(e.amount_cents) cents FROM finance.entry e JOIN finance.account a ON a.id = e.account_id AND a.club_id = e.club_id
        JOIN finance.transaction tx ON tx.id = e.transaction_id AND tx.club_id = e.club_id
        WHERE a.code IN ('tickets','broadcasting','sponsorship','prizes','player_sales','debt_relief','events','stadium_rental') AND tx.world_day >= '2027-01-01' GROUP BY e.club_id)
     SELECT c.tier, count(*)::text clubs, percentile_cont(0.5) WITHIN GROUP (ORDER BY COALESCE(rev.cents,0))::text median, avg(COALESCE(rev.cents,0))::text mean
     FROM c LEFT JOIN rev ON rev.club_id = c.club_id GROUP BY c.tier ORDER BY c.tier`, [universeId])).rows;
  console.log('MEDIDA_RECEITA ' + JSON.stringify(rows.map((r) => ({ tier: r.tier, clubs: Number(r.clubs), medianMilReais: Math.round(Number(r.median) / 100000), meanMilReais: Math.round(Number(r.mean) / 100000) }))));
});
