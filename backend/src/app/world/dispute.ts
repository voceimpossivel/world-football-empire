import type { Tx } from '../../platform/db.ts';
import { editionHeads, stagedProgress, tableOf, tableZones, zonesOf, type TableRow, type Zone } from '../../modules/competitions/contract.ts';
import { LAST_YEAR, lastYear, patience, type Campaign, type LastYear } from './ambition.ts';
import { candidates } from './lineup.ts';
import { moraleOn } from './morale.ts';
import { usualWage, type MarketClub, type MarketPlayer } from './market-rules.ts';
import { compareText } from './season-plan.ts';

/** A tabela em que o clube está e a zona de queda dela. Liga em fases guarda a tabela por grupo, e às vezes a queda se decide na soma do ano. */
async function leagueOf(tx: Tx, editionId: string, teamId: string): Promise<{ table: readonly TableRow[]; down: Zone | undefined }> {
  const [head] = await editionHeads(tx, [editionId]), fallen = (l: readonly Zone[] | undefined): Zone | undefined => l?.find((z) => z.key === 'relegated');
  if (head!.competition.format === 'league') return { table: await tableOf(tx, head!), down: fallen(await tableZones(tx, editionId)) };
  if (head!.competition.format !== 'staged') return { table: [], down: undefined };
  const p = await stagedProgress(tx, editionId), zones = zonesOf(p.regulation), whole = fallen(zones.annual);
  if (whole && p.annual) return { table: p.annual, down: whole };
  const at = p.stages.flatMap((s) => s.groups.map((g) => ({ key: s.key, g }))).filter((x) => x.g.some((r) => r.teamId === teamId)).at(-1);
  return { table: at?.g ?? [], down: at && fallen(zones.stages[at.key]) };
}

/** A temporada do clube hoje: lugares abaixo do que a reputação prometia, título ou queda à vista, e competição continental. */
export async function standingOf(tx: Tx, clubId: string, day: string, clubs: ReadonlyMap<string, MarketClub>): Promise<Campaign & { behind: number }> {
  const year = Number(day.slice(0, 4));
  // Competição sem país é do continente ou do mundo. A temporada europeia começa no ano anterior.
  const continental = (await tx.query(
    `SELECT 1 FROM clubs.team t JOIN competitions.entry n ON n.team_id = t.id JOIN competitions.edition e ON e.id = n.edition_id JOIN competitions.competition c ON c.id = e.competition_id
     WHERE t.club_id = $1 AND t.category = 'men_first' AND c.country_id IS NULL AND left(e.season, 4)::int = $2 LIMIT 1`, [clubId, day.slice(5) < '07-01' && clubs.get(clubId)!.confederation === 'UEFA' ? year - 1 : year])).rows.length > 0;
  const none = { behind: 0, title: false, falling: false, continental };
  const row = (await tx.query<{ edition: string; team: string }>(
    `SELECT e.id edition, t.id team FROM clubs.team t JOIN competitions.entry n ON n.team_id = t.id JOIN competitions.edition e ON e.id = n.edition_id JOIN competitions.competition c ON c.id = e.competition_id
     WHERE t.club_id = $1 AND t.category = 'men_first' AND c.tier IS NOT NULL AND left(e.season, 4)::int <= $2 ORDER BY e.id DESC LIMIT 1`, [clubId, year])).rows[0];
  if (!row) return none;
  const { table, down } = await leagueOf(tx, row.edition, row.team), mine = table.find((r) => r.teamId === row.team);
  // Com poucos jogos a tabela ainda não diz nada.
  if (!mine?.position || mine.played < LAST_YEAR.games) return none;
  const owners = new Map((await tx.query<{ id: string; club: string }>('SELECT id, club_id club FROM clubs.team WHERE id = ANY($1) AND club_id IS NOT NULL', [table.map((r) => r.teamId)])).rows.map((r) => [r.id, r.club]));
  const own = clubs.get(clubId)!.reputation, expected = 1 + table.filter((r) => (clubs.get(owners.get(r.teamId) ?? '')?.reputation ?? 0) > own).length;
  return { behind: mine.position - expected, title: mine.position <= LAST_YEAR.title, falling: !!down && mine.position >= down.from - 2, continental };
}

/**
 * Quem, entre os bons do profissional em último ano num clube de pessoa, cobra algo para ficar ou já não quer. Os fatos são os de hoje: escalar quem
 * reclama do banco, melhorar na tabela ou levantar a moral muda a resposta.
 */
export async function lastYearOf(tx: Tx, u: { day: string; seed: string }, club: MarketClub, squad: readonly MarketPlayer[], clubs: ReadonlyMap<string, MarketClub>): Promise<Map<string, LastYear>> {
  const out = new Map<string, LastYear>(), next = `${Number(u.day.slice(0, 4)) + 1}-01-01`, team = club.teams.get('men_first');
  const men = squad.filter((p) => p.category === 'men_first').sort((a, b) => b.level - a.level || compareText(a.key, b.key));
  if (club.control !== 'human' || !team || !men.some((p) => p.until === next)) return out;
  const morale = await moraleOn(tx, await candidates(tx, [team], u.day), u.day), { behind, ...campaign } = await standingOf(tx, club.id, u.day, clubs);
  for (const [i, p] of men.entries()) {
    if (p.until !== next) continue;
    const m = morale.mood(team, p.id);
    out.set(p.id, lastYear({
      seasonAge: p.seasonAge, level: p.level, reputation: club.reputation, rank: i + 1, share: m && m.games >= 4 ? m.share : null,
      wageRatio: p.wage / Math.max(1, usualWage(squad, p.category, p.level, p.seasonAge)), morale: morale.of(team, p.id), behind, campaign,
      calm: patience(u.seed, Number(u.day.slice(0, 4)), p.key),
    }, u.day.slice(5) >= LAST_YEAR.from));
  }
  return out;
}
