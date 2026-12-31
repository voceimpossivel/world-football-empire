import type { Tx } from '../../platform/db.ts';
import { editionHeads, tableOf } from '../../modules/competitions/contract.ts';
import { LAST_YEAR, lastYear, patience, type LastYear } from './ambition.ts';
import { candidates } from './lineup.ts';
import { moraleOn } from './morale.ts';
import { usualWage, type MarketClub, type MarketPlayer } from './market-rules.ts';
import { compareText } from './season-plan.ts';

/** Quantos lugares o clube está abaixo do que a reputação dele prometia, na liga de hoje. 0 sem tabela. */
async function behindOf(tx: Tx, clubId: string, clubs: ReadonlyMap<string, MarketClub>): Promise<number> {
  const row = (await tx.query<{ edition: string; team: string }>(
    `SELECT e.id edition, t.id team FROM clubs.team t JOIN competitions.entry n ON n.team_id = t.id JOIN competitions.edition e ON e.id = n.edition_id JOIN competitions.competition c ON c.id = e.competition_id
     WHERE t.club_id = $1 AND t.category = 'men_first' AND c.tier IS NOT NULL ORDER BY e.id DESC LIMIT 1`, [clubId])).rows[0];
  if (!row) return 0;
  const [head] = await editionHeads(tx, [row.edition]), table = await tableOf(tx, head!), mine = table.find((r) => r.teamId === row.team);
  if (!mine?.position) return 0;
  const owners = new Map((await tx.query<{ id: string; club: string }>('SELECT id, club_id club FROM clubs.team WHERE id = ANY($1) AND club_id IS NOT NULL', [table.map((r) => r.teamId)])).rows.map((r) => [r.id, r.club]));
  const own = clubs.get(clubId)!.reputation, expected = 1 + table.filter((r) => (clubs.get(owners.get(r.teamId) ?? '')?.reputation ?? 0) > own).length;
  return mine.position - expected;
}

/**
 * Quem, entre os bons do profissional em último ano num clube de pessoa, cobra algo para ficar ou já não quer. Os fatos são os de hoje: escalar quem
 * reclama do banco, melhorar na tabela ou levantar a moral muda a resposta.
 */
export async function lastYearOf(tx: Tx, u: { day: string; seed: string }, club: MarketClub, squad: readonly MarketPlayer[], clubs: ReadonlyMap<string, MarketClub>): Promise<Map<string, LastYear>> {
  const out = new Map<string, LastYear>(), next = `${Number(u.day.slice(0, 4)) + 1}-01-01`, team = club.teams.get('men_first');
  const men = squad.filter((p) => p.category === 'men_first').sort((a, b) => b.level - a.level || compareText(a.key, b.key));
  if (club.control !== 'human' || !team || !men.some((p) => p.until === next)) return out;
  const morale = await moraleOn(tx, await candidates(tx, [team], u.day), u.day), behind = await behindOf(tx, club.id, clubs);
  for (const [i, p] of men.entries()) {
    if (p.until !== next) continue;
    const m = morale.mood(team, p.id);
    out.set(p.id, lastYear({
      seasonAge: p.seasonAge, level: p.level, reputation: club.reputation, rank: i + 1, share: m && m.games >= 4 ? m.share : null,
      wageRatio: p.wage / Math.max(1, usualWage(squad, p.category, p.level, p.seasonAge)), morale: morale.of(team, p.id), behind,
      calm: patience(u.seed, Number(u.day.slice(0, 4)), p.key),
    }, u.day.slice(5) >= LAST_YEAR.from));
  }
  return out;
}
