import type { Db, Tx } from '../../platform/db.ts';
import { entries } from './edition.ts';
import { standings } from './service.ts';
import type { Standing } from './standings.ts';
import type { Zone } from './tournament.ts';
import { AFC_CHAMPIONS, AFC_TWO, CAF_CHAMPIONS, CAF_CUP, EUROPE, EUROPE_CUPS, AUTUMN_SINGLE, MLS_SPRINT, UEFA } from './regulations.ts';

/** Regulamentos de temporadas que atravessam o ano: a de 2027 começou em 2026. A temporada curta da MLS é a exceção: coube em 2027. */
const AUTUMN = [...EUROPE.flatMap((e) => [e.first, e.second, ...(e.lower ? [...e.lower.leagues, ...(e.lower.playoff ? [e.lower.playoff.regulation] : [])] : []), ...(e.playoff ? [e.playoff.regulation] : [])]), ...AUTUMN_SINGLE.flatMap((e) => [e.first, ...(e.second ? [e.second.league] : []), ...(e.playoffs ?? []).map((p) => p.regulation)]), ...EUROPE_CUPS.map((c) => c.now), ...UEFA, AFC_CHAMPIONS, AFC_TWO, CAF_CHAMPIONS, CAF_CUP].map((r) => r.name);
const startsYear = (names: string): string => `e.season::int - (SELECT count(*)::int FROM competitions.regulation r WHERE r.id = e.regulation_id AND r.name = ANY(${names}) AND NOT (r.name = '${MLS_SPRINT.name}' AND e.season = '${MLS_SPRINT.version}'))`;

export interface EditionHead {
  id: string; season: string; seasonStartsYear: number; state: 'scheduled' | 'running' | 'finished'; championTeamId: string | null;
  competition: { id: string; name: string; format: 'league' | 'cup' | 'staged'; category: string; tier: number | null };
  /** Tem regulamento e semente: dá para classificar. */
  ranked: boolean; universeId: string;
}
export async function editionHeads(db: Db | Tx, ids: readonly string[]): Promise<EditionHead[]> {
  const { rows } = await db.query<EditionHead>(
    `SELECT e.id, e.season, ${startsYear('$2')} "seasonStartsYear", e.state, e.champion_team_id "championTeamId", e.table_rule_id IS NOT NULL AND e.draw_seed IS NOT NULL ranked, e.universe_id "universeId",
       json_build_object('id', c.id::text, 'name', c.name, 'format', c.format, 'category', c.category, 'tier', c.tier) competition
     FROM competitions.edition e JOIN competitions.competition c ON c.id = e.competition_id WHERE e.id = ANY($1) ORDER BY e.id`, [ids, AUTUMN]);
  return rows;
}

/** Edições de cada equipe do clube na temporada pedida ou, sem ela, na mais recente em que a equipe foi inscrita. Ligas antes de copas. */
export async function currentEntries(db: Db | Tx, clubId: string, season: string | null = null): Promise<{ teamId: string; category: string; editionId: string }[]> {
  const { rows } = await db.query<{ teamId: string; category: string; editionId: string }>(
    `SELECT t.id "teamId", t.category, e.id "editionId" FROM clubs.team t
     CROSS JOIN LATERAL (SELECT d.season FROM competitions.entry n JOIN competitions.edition d ON d.id = n.edition_id WHERE n.team_id = t.id AND ($2::text IS NULL OR d.season = $2) ORDER BY d.id DESC LIMIT 1) last
     JOIN competitions.entry n ON n.team_id = t.id JOIN competitions.edition e ON e.id = n.edition_id AND e.season = last.season
     JOIN competitions.competition c ON c.id = e.competition_id WHERE t.club_id = $1 ORDER BY t.id, (c.tier IS NOT NULL) DESC, (c.format = 'league') DESC, e.id`, [clubId, season]);
  return rows;
}

/** Temporadas em que alguma equipe do clube foi inscrita, da mais nova à mais antiga. */
export async function seasonsOf(db: Db | Tx, clubId: string): Promise<string[]> {
  return (await db.query<{ s: string }>(
    `SELECT DISTINCT e.season s FROM clubs.team t JOIN competitions.entry n ON n.team_id = t.id JOIN competitions.edition e ON e.id = n.edition_id WHERE t.club_id = $1 ORDER BY 1 DESC`, [clubId])).rows.map((r) => r.s);
}

export interface WorldCompetition {
  id: string; name: string; country: { id: string; code: string; name: string } | null; region: string | null; category: string; tier: number | null; format: 'league' | 'cup' | 'staged'; decider: boolean;
  /** Em andamento; sem nenhuma, a próxima; sem próxima, a última. */
  editionId: string; lastChampionTeamId: string | null; lastSeason: string | null;
}
/** Campeonatos do universo com alguma edição: primeiro os continentais, depois país a país, com as divisões antes das copas. */
export async function competitionsOf(db: Db | Tx, universeId: string): Promise<WorldCompetition[]> {
  return (await db.query<WorldCompetition>(
    `SELECT c.id, c.name, CASE WHEN k.id IS NOT NULL THEN json_build_object('id', k.id::text, 'code', k.code, 'name', k.name) END country, c.region, c.category, c.tier, c.format, c.decider,
       now.id "editionId", past.team "lastChampionTeamId", past.season "lastSeason"
     FROM competitions.competition c LEFT JOIN world.country k ON k.id = c.country_id
     JOIN LATERAL (SELECT e.id FROM competitions.edition e WHERE e.competition_id = c.id ORDER BY array_position(ARRAY['running','scheduled','finished'], e.state), CASE WHEN e.state = 'scheduled' THEN e.id END, e.id DESC LIMIT 1) now ON true
     LEFT JOIN LATERAL (SELECT e.champion_team_id team, e.season FROM competitions.edition e WHERE e.competition_id = c.id AND e.state = 'finished' AND NOT c.decider ORDER BY e.id DESC LIMIT 1) past ON true
     WHERE c.universe_id = $1 ORDER BY k.name NULLS FIRST, c.category <> 'men_first', c.category, c.tier NULLS LAST, c.id`, [universeId])).rows;
}

export interface PastEdition {
  season: string; seasonStartsYear: number; editionId: string; category: string; competitionId: string; name: string; format: 'league' | 'cup' | 'staged'; tier: number | null; champion: boolean;
  /** Só liga: a classificação gravada no encerramento. */
  position: number | null; teams: number; points: number | null; outcome: 'promoted' | 'relegated' | null;
  /** Copa e torneio com fases: rodada do último confronto de mata-mata. */
  lastRound: number | null;
  /** A equipe que jogou a edição. */
  teamId: string;
}
/** Edições encerradas de todas as equipes do clube, da temporada mais nova à mais antiga. */
export async function pastEditions(db: Db | Tx, clubId: string): Promise<PastEdition[]> {
  return (await db.query<PastEdition>(
    `SELECT e.season, ${startsYear('$2')} "seasonStartsYear", t.id "teamId", e.id "editionId", e.category, c.id "competitionId", c.name, c.format, c.tier, NOT c.decider AND e.champion_team_id = t.id champion, s.position,
       (SELECT count(*)::int FROM competitions.entry x WHERE x.edition_id = e.id) teams, s.points, s.outcome,
       CASE WHEN c.format <> 'league' THEN (SELECT max(x.round) FROM competitions.tie x WHERE x.edition_id = e.id AND t.id IN (x.home_team_id, x.away_team_id)) END "lastRound"
     FROM clubs.team t JOIN competitions.entry n ON n.team_id = t.id JOIN competitions.edition e ON e.id = n.edition_id AND e.state = 'finished' JOIN competitions.competition c ON c.id = e.competition_id
     LEFT JOIN competitions.final_standing s ON s.edition_id = e.id AND s.team_id = t.id
     WHERE t.club_id = $1 ORDER BY e.season DESC, t.id, (c.tier IS NOT NULL) DESC, (c.format = 'league') DESC, e.id`, [clubId, AUTUMN])).rows;
}

export interface Division { competitionId: string; name: string; tier: number }
/** Divisão nacional mais recente da equipe principal de cada clube. */
export async function divisionsOf(db: Db | Tx, clubIds: readonly string[]): Promise<Map<string, Division>> {
  const { rows } = await db.query<Division & { clubId: string }>(
    `SELECT DISTINCT ON (t.club_id) t.club_id "clubId", c.id "competitionId", c.name, c.tier
     FROM clubs.team t JOIN competitions.entry n ON n.team_id = t.id JOIN competitions.edition e ON e.id = n.edition_id
     JOIN competitions.competition c ON c.id = e.competition_id
     WHERE t.club_id = ANY($1) AND t.category = 'men_first' AND c.tier IS NOT NULL ORDER BY t.club_id, e.id DESC`, [clubIds]);
  return new Map(rows.map(({ clubId, ...d }) => [clubId, d]));
}

/** Os clubes que hoje estão numa divisão, pela mesma inscrição que divisionsOf mostra. */
export async function clubsInTier(db: Db | Tx, universeId: string, tier: number): Promise<string[]> {
  const { rows } = await db.query<{ clubId: string }>(
    `SELECT club_id "clubId" FROM (
       SELECT DISTINCT ON (t.club_id) t.club_id, c.tier
       FROM clubs.team t JOIN competitions.entry n ON n.team_id = t.id JOIN competitions.edition e ON e.id = n.edition_id
       JOIN competitions.competition c ON c.id = e.competition_id
       WHERE c.universe_id = $1 AND t.category = 'men_first' AND c.tier IS NOT NULL ORDER BY t.club_id, e.id DESC) x
     WHERE tier = $2`, [universeId, tier]);
  return rows.map((r) => r.clubId);
}

export type TableRow = Omit<Standing, 'position'> & { position: number | null };
/** Tabela da liga. Sem nenhum resultado, ninguém tem posição: a ordem do sorteio não é classificação. */
export async function tableOf(tx: Tx, e: EditionHead): Promise<TableRow[]> {
  const table = e.ranked ? await standings(tx, e.id) : (await entries(tx, e.id)).map(({ teamId }) =>
    ({ position: 0, teamId, played: 0, won: 0, drawn: 0, lost: 0, goalsFor: 0, goalsAgainst: 0, points: 0, byLot: false }));
  return table.some((r) => r.played > 0) ? table : table.map((r) => ({ ...r, position: null, byLot: false }));
}

/** Acesso e queda da liga sem regulamento próprio, pelas vagas da regra dela. */
export async function tableZones(tx: Tx, editionId: string): Promise<Zone[]> {
  const { rows } = await tx.query<{ up: number; down: number; n: number; tier: number | null }>(
    `SELECT r.promotion_slots up, r.relegation_slots down, c.tier, (SELECT count(*)::int FROM competitions.entry x WHERE x.edition_id = e.id) n
     FROM competitions.edition e JOIN competitions.table_rule r ON r.id = e.table_rule_id JOIN competitions.competition c ON c.id = e.competition_id WHERE e.id = $1`, [editionId]);
  const r = rows[0], zone = (from: number, to: number, leads: Zone['leads'], key: string | null): Zone => ({ from, to, leads, key, best: null, worst: null, certain: true });
  if (!r) return [];
  return [zone(1, 1, 'champion', null), ...(r.up ? [zone(1, r.up, 'award', 'promoted')] : []), ...(r.down ? [zone(r.n - r.down + 1, r.n, 'award', 'relegated')] : [])];
}
