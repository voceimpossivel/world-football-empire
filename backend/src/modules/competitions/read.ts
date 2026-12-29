import type { Db, Tx } from '../../platform/db.ts';
import { entries, standings } from './service.ts';
import type { Standing } from './standings.ts';

export interface EditionHead {
  id: string; season: string; state: 'scheduled' | 'running' | 'finished'; championTeamId: string | null;
  competition: { id: string; name: string; format: 'league' | 'cup'; category: string; tier: number | null };
  /** Tem regulamento e semente: dá para classificar. */
  ranked: boolean;
}
export async function editionHeads(db: Db | Tx, ids: readonly string[]): Promise<EditionHead[]> {
  const { rows } = await db.query<EditionHead>(
    `SELECT e.id, e.season, e.state, e.champion_team_id "championTeamId", e.table_rule_id IS NOT NULL AND e.draw_seed IS NOT NULL ranked,
       json_build_object('id', c.id::text, 'name', c.name, 'format', c.format, 'category', c.category, 'tier', c.tier) competition
     FROM competitions.edition e JOIN competitions.competition c ON c.id = e.competition_id WHERE e.id = ANY($1) ORDER BY e.id`, [ids]);
  return rows;
}

/** Edições de cada equipe do clube na temporada mais recente em que ela foi inscrita. Ligas antes de copas. */
export async function currentEntries(db: Db | Tx, clubId: string): Promise<{ teamId: string; category: string; editionId: string }[]> {
  const { rows } = await db.query<{ teamId: string; category: string; editionId: string }>(
    `SELECT t.id "teamId", t.category, e.id "editionId" FROM clubs.team t
     CROSS JOIN LATERAL (SELECT d.season FROM competitions.entry n JOIN competitions.edition d ON d.id = n.edition_id WHERE n.team_id = t.id ORDER BY d.id DESC LIMIT 1) last
     JOIN competitions.entry n ON n.team_id = t.id JOIN competitions.edition e ON e.id = n.edition_id AND e.season = last.season
     JOIN competitions.competition c ON c.id = e.competition_id WHERE t.club_id = $1 ORDER BY t.id, c.format DESC, e.id`, [clubId]);
  return rows;
}

export interface Division { competitionId: string; name: string; tier: number }
/** Divisão nacional mais recente da equipe principal de cada clube. */
export async function divisionsOf(db: Db | Tx, clubIds: readonly string[]): Promise<Map<string, Division>> {
  const { rows } = await db.query<Division & { clubId: string }>(
    `SELECT DISTINCT ON (t.club_id) t.club_id "clubId", c.id "competitionId", c.name, c.tier
     FROM clubs.team t JOIN competitions.entry n ON n.team_id = t.id JOIN competitions.edition e ON e.id = n.edition_id
     JOIN competitions.competition c ON c.id = e.competition_id
     WHERE t.club_id = ANY($1) AND t.category = 'men_first' AND c.format = 'league' AND c.tier IS NOT NULL ORDER BY t.club_id, e.id DESC`, [clubIds]);
  return new Map(rows.map(({ clubId, ...d }) => [clubId, d]));
}

export type TableRow = Omit<Standing, 'position'> & { position: number | null };
/** Tabela da liga. Sem nenhum resultado, ninguém tem posição: a ordem do sorteio não é classificação. */
export async function tableOf(tx: Tx, e: EditionHead): Promise<TableRow[]> {
  const table = e.ranked ? await standings(tx, e.id) : (await entries(tx, e.id)).map(({ teamId }) =>
    ({ position: 0, teamId, played: 0, won: 0, drawn: 0, lost: 0, goalsFor: 0, goalsAgainst: 0, points: 0, byLot: false }));
  return table.some((r) => r.played > 0) ? table : table.map((r) => ({ ...r, position: null, byLot: false }));
}
