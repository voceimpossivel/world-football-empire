import type { Db, Tx } from '../../platform/db.ts';

/** As duas cores principais, em #RRGGBB. */
export interface Colours { main: string; second: string }
export interface ClubHead { id: string; name: string; shortName: string; colours: Colours; universeId: string; currentDay: string }
export interface ClubDetail extends ClubHead {
  control: string; country: { id: string; code: string; name: string }; teams: { id: string; category: string }[];
}
export interface TeamHead {
  id: string; clubId: string; universeId: string; category: string; currentDay: string; gender: 'men' | 'women';
  /** Nulo: categoria sem limite. Com limite, é equipe de base. */
  maxAge: number | null;
}

const COLOURS_OF = `json_build_object('main', c.primary_color, 'second', c.secondary_color)`, COLOURS = `${COLOURS_OF} colours`;
/** As cores de cada seleção ainda não estão no jogo: todas usam as mesmas. */
const NATION_COLOURS = `json_build_object('main', '#24415F', 'second', '#FFFFFF')`;
const HEAD = `c.id, c.name, c.short_name "shortName", ${COLOURS}, c.universe_id "universeId", u.current_day::text "currentDay"`;

/** Em ordem de id. Clube inexistente simplesmente não aparece. */
export async function clubHeads(db: Db | Tx, ids: string[]): Promise<ClubHead[]> {
  const { rows } = await db.query<ClubHead>(
    `SELECT ${HEAD} FROM clubs.club c JOIN world.universe u ON u.id = c.universe_id WHERE c.id = ANY($1) ORDER BY c.id`, [ids]);
  return rows;
}

/** Ids dos clubes do universo com esses nomes, pela chave "país|nome". Nome repetido no mesmo país fica de fora: não se sabe qual é. */
export async function clubsNamed(db: Db | Tx, universeId: string, of: { name: string; country: string }[]): Promise<Map<string, string>> {
  const { rows } = await db.query<{ key: string; id: string }>(
    `SELECT k.code || '|' || c.name key, min(c.id)::text id FROM clubs.club c JOIN world.country k ON k.id = c.country_id
     WHERE c.universe_id = $1 AND c.name = ANY($2) AND k.code = ANY($3) GROUP BY 1 HAVING count(*) = 1`, [universeId, of.map((x) => x.name), of.map((x) => x.country)]);
  return new Map(rows.map((r) => [r.key, r.id]));
}

export async function clubDetail(db: Db | Tx, id: string): Promise<ClubDetail | null> {
  const { rows } = await db.query<ClubDetail>(
    `SELECT ${HEAD}, c.control, json_build_object('id', k.id::text, 'code', k.code, 'name', k.name) country,
       (SELECT coalesce(json_agg(json_build_object('id', t.id::text, 'category', t.category) ORDER BY t.id), '[]') FROM clubs.team t WHERE t.club_id = c.id AND t.closed_on IS NULL) teams
     FROM clubs.club c JOIN world.universe u ON u.id = c.universe_id JOIN world.country k ON k.id = c.country_id WHERE c.id = $1`, [id]);
  return rows[0] ?? null;
}

export interface ClubProfile { city: string | null; region: string | null; foundedYear: number | null; foundedOn: string | null; stadium: { name: string; capacity: number } | null; history: { text: string; source: string } | null }
/** O que qualquer um sabe do clube fora de campo. */
export async function clubProfile(db: Db | Tx, id: string): Promise<ClubProfile | null> {
  const { rows } = await db.query<ClubProfile>(
    `SELECT city, region, founded_year "foundedYear", founded_on::text "foundedOn",
       CASE WHEN stadium_name IS NOT NULL THEN json_build_object('name', stadium_name, 'capacity', stadium_capacity) END stadium,
       CASE WHEN history IS NOT NULL THEN json_build_object('text', history, 'source', history_source) END history
     FROM clubs.club WHERE id = $1`, [id]);
  return rows[0] ?? null;
}

/** Em ordem de id. */
export async function teamHeads(db: Db | Tx, ids: readonly string[]): Promise<TeamHead[]> {
  const { rows } = await db.query<TeamHead>(
    `SELECT t.id, t.club_id "clubId", t.universe_id "universeId", t.category, u.current_day::text "currentDay", k.gender, k.max_age "maxAge"
     FROM clubs.team t JOIN world.universe u ON u.id = t.universe_id JOIN clubs.team_category k ON k.code = t.category WHERE t.id = ANY($1) ORDER BY t.id`, [ids]);
  return rows;
}
export const teamHead = async (db: Db | Tx, id: string): Promise<TeamHead | null> => (await teamHeads(db, [id]))[0] ?? null;

/** Seleção: clubId nulo, com o nome e o código do país. */
export interface TeamLabel { teamId: string; clubId: string | null; name: string; shortName: string; colours: Colours }
export async function teamLabels(db: Db | Tx, teamIds: readonly string[]): Promise<Map<string, TeamLabel>> {
  const { rows } = await db.query<TeamLabel>(
    `SELECT t.id "teamId", c.id "clubId", coalesce(c.name, k.name) name, coalesce(c.short_name, k.code) "shortName", CASE WHEN c.id IS NULL THEN ${NATION_COLOURS} ELSE ${COLOURS_OF} END colours
     FROM clubs.team t LEFT JOIN clubs.club c ON c.id = t.club_id LEFT JOIN world.country k ON k.id = t.country_id WHERE t.id = ANY($1) ORDER BY t.id`, [teamIds]);
  return new Map(rows.map((r) => [r.teamId, r]));
}

export type Control = 'human' | 'ai';
export interface ClubCard { id: string; name: string; shortName: string; colours: Colours; country: { id: string; code: string; name: string }; reputation: number; control: Control }
/** Clubes do universo em ordem de id, depois de `after`. */
export async function clubCards(db: Db | Tx, universeId: string, p: { country?: string | undefined; ids?: readonly string[] | undefined; after?: string | undefined; limit: number }): Promise<ClubCard[]> {
  const { rows } = await db.query<ClubCard>(
    `SELECT c.id, c.name, c.short_name "shortName", ${COLOURS}, json_build_object('id', k.id::text, 'code', k.code, 'name', k.name) country, c.reputation, c.control
     FROM clubs.club c JOIN world.country k ON k.id = c.country_id
     WHERE c.universe_id = $1 AND c.id > $2 AND ($3::bigint IS NULL OR c.country_id = $3)
       AND ($5::bigint[] IS NULL OR c.id = ANY($5)) ORDER BY c.id LIMIT $4`, [universeId, p.after ?? '0', p.country ?? null, p.limit, p.ids ?? null]);
  return rows;
}

/** Quantos clubes cada país tem, pelo id do país. País que não aparece não tem nenhum. */
export async function clubsPerCountry(db: Db | Tx, universeIds: readonly string[]): Promise<Map<string, number>> {
  const { rows } = await db.query<{ id: string; n: number }>(`SELECT country_id id, count(*)::int n FROM clubs.club WHERE universe_id = ANY($1) GROUP BY country_id`, [universeIds]);
  return new Map(rows.map((r) => [r.id, r.n]));
}

export async function clubControl(tx: Tx, clubId: string): Promise<{ universeId: string; universeKind: string; control: Control } | null> {
  const { rows } = await tx.query<{ universeId: string; universeKind: string; control: Control }>(
    `SELECT u.id "universeId", u.kind "universeKind", c.control FROM clubs.club c JOIN world.universe u ON u.id = c.universe_id WHERE c.id = $1`, [clubId]);
  return rows[0] ?? null;
}
export async function setControl(tx: Tx, clubId: string, control: Control): Promise<void> {
  await tx.query('UPDATE clubs.club SET control = $2 WHERE id = $1', [clubId, control]);
}
