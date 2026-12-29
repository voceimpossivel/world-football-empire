import type { Db, Tx } from '../../platform/db.ts';

export interface ClubHead { id: string; name: string; shortName: string; universeId: string; currentDay: string }
export interface ClubDetail extends ClubHead {
  control: string; country: { id: string; code: string; name: string }; teams: { id: string; category: string }[];
}
export interface TeamHead { id: string; clubId: string; category: string; currentDay: string }

const HEAD = `c.id, c.name, c.short_name "shortName", c.universe_id "universeId", u.current_day::text "currentDay"`;

/** Em ordem de id. Clube inexistente simplesmente não aparece. */
export async function clubHeads(db: Db | Tx, ids: string[]): Promise<ClubHead[]> {
  const { rows } = await db.query<ClubHead>(
    `SELECT ${HEAD} FROM clubs.club c JOIN world.universe u ON u.id = c.universe_id WHERE c.id = ANY($1) ORDER BY c.id`, [ids]);
  return rows;
}

export async function clubDetail(db: Db | Tx, id: string): Promise<ClubDetail | null> {
  const { rows } = await db.query<ClubDetail>(
    `SELECT ${HEAD}, c.control, json_build_object('id', k.id::text, 'code', k.code, 'name', k.name) country,
       (SELECT coalesce(json_agg(json_build_object('id', t.id::text, 'category', t.category) ORDER BY t.id), '[]') FROM clubs.team t WHERE t.club_id = c.id) teams
     FROM clubs.club c JOIN world.universe u ON u.id = c.universe_id JOIN world.country k ON k.id = c.country_id WHERE c.id = $1`, [id]);
  return rows[0] ?? null;
}

export async function teamHead(db: Db | Tx, id: string): Promise<TeamHead | null> {
  const { rows } = await db.query<TeamHead>(
    `SELECT t.id, t.club_id "clubId", t.category, u.current_day::text "currentDay"
     FROM clubs.team t JOIN world.universe u ON u.id = t.universe_id WHERE t.id = $1`, [id]);
  return rows[0] ?? null;
}
