import { promisesOf } from '../../modules/squad/contract.ts';
import { placeProgressOf } from '../../modules/squad/place.ts';
import { reinforcementsOf } from './reinforcement.ts';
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

/** A temporada do clube hoje: título ou queda à vista, e competição continental. */
export async function standingOf(tx: Tx, clubId: string, day: string, clubs: ReadonlyMap<string, MarketClub>): Promise<Campaign> {
  const year = Number(day.slice(0, 4));
  // Competição sem país é do continente ou do mundo. A temporada europeia começa no ano anterior.
  const continental = (await tx.query(
    `SELECT 1 FROM clubs.team t JOIN competitions.entry n ON n.team_id = t.id JOIN competitions.edition e ON e.id = n.edition_id JOIN competitions.competition c ON c.id = e.competition_id
     WHERE t.club_id = $1 AND t.category = 'men_first' AND c.country_id IS NULL AND left(e.season, 4)::int = $2 LIMIT 1`, [clubId, day.slice(5) < '07-01' && clubs.get(clubId)!.confederation === 'UEFA' ? year - 1 : year])).rows.length > 0;
  const none = { title: false, falling: false, continental };
  const row = (await tx.query<{ edition: string; team: string }>(
    `SELECT e.id edition, t.id team FROM clubs.team t JOIN competitions.entry n ON n.team_id = t.id JOIN competitions.edition e ON e.id = n.edition_id JOIN competitions.competition c ON c.id = e.competition_id
     WHERE t.club_id = $1 AND t.category = 'men_first' AND c.tier IS NOT NULL AND left(e.season, 4)::int <= $2 ORDER BY e.id DESC LIMIT 1`, [clubId, year])).rows[0];
  if (!row) return none;
  const { table, down } = await leagueOf(tx, row.edition, row.team), mine = table.find((r) => r.teamId === row.team);
  // Com poucos jogos a tabela ainda não diz nada.
  if (!mine?.position || mine.played < LAST_YEAR.games) return none;
  return { title: mine.position <= LAST_YEAR.title, falling: !!down && mine.position >= down.from - 2, continental };
}

/** Por quantos dias o lugar prometido segura a queixa do banco: depois, valem os minutos que ele jogou. */
export const PLACE_DAYS = 60;
const RANK = { calm: 0, demands: 1, leaves: 2 } as const;

/**
 * Quem, entre os bons do profissional em último ano num clube de pessoa, cobra algo para ficar ou já não quer. Os fatos são os de hoje: escalar quem
 * reclama do banco, melhorar na tabela ou levantar a moral muda a resposta.
 */
export async function lastYearOf(tx: Tx, u: { day: string; seed: string }, club: MarketClub, squad: readonly MarketPlayer[], clubs: ReadonlyMap<string, MarketClub>): Promise<Map<string, LastYear>> {
  const out = new Map<string, LastYear>(), next = `${Number(u.day.slice(0, 4)) + 1}-01-01`, team = club.teams.get('men_first');
  const men = squad.filter((p) => p.category === 'men_first').sort((a, b) => b.level - a.level || compareText(a.key, b.key));
  if (club.control !== 'human' || !team || !men.some((p) => p.until === next)) return out;
  const morale = await moraleOn(tx, await candidates(tx, [team], u.day), u.day), campaign = await standingOf(tx, club.id, u.day, clubs);
  const signings = await reinforcementsOf(tx, club.id, u.day, squad);
  const lineupPromises = (await promisesOf(tx, [team], u.day)).filter((x) => x.role === 'key' || x.role === 'regular');
  const placeBroken = new Set([...(await placeProgressOf(tx, lineupPromises, u.day))].filter(([, v]) => v.state === 'broken').map(([k]) => k.split(':')[1]!));
  const placed = new Set((await promisesOf(tx, [team], u.day)).filter((x) => (x.role === 'key' || x.role === 'regular') && x.days <= PLACE_DAYS).map((x) => x.playerId));
  for (const [i, p] of men.entries()) {
    if (p.until !== next) continue;
    const m = morale.mood(team, p.id);
    const facts = {
      seasonAge: p.seasonAge, level: p.level, reputation: club.reputation, rank: i + 1, share: m && m.games >= 4 ? m.share : null,
      wageRatio: p.wage / Math.max(1, usualWage(squad, p.category, p.level, p.seasonAge)), morale: morale.of(team, p.id), campaign, reinforcement: signings.get(p.id) ?? null, placePromised: placed.has(p.id), placeBroken: placeBroken.has(p.id),
      calm: patience(u.seed, Number(u.day.slice(0, 4)), p.key),
    }, late = u.day.slice(5) >= LAST_YEAR.from, now = lastYear(facts, late);
    const calmer = (with_: Partial<typeof facts>) => RANK[lastYear({ ...facts, ...with_ }, late).state] < RANK[now.state];
    out.set(p.id, { ...now, eases: [...calmer({ reinforcement: 'waiting' }) ? ['signing' as const] : [], ...calmer({ placePromised: true }) ? ['place' as const] : []] });
  }
  return out;
}
