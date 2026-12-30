import type { Db, Tx } from '../../platform/db.ts';

export interface Attributes {
  effectiveOn: string; pace: number; acceleration: number; stamina: number; strength: number; passing: number; dribbling: number;
  finishing: number; tackling: number; positioning: number; goalkeeping: number; composure: number;
}
export interface PlayerOn {
  id: string; name: string; birthDate: string; age: number; preferredFoot: string; heightCm: number;
  position: string; secondaryPositions: string[];
  /** Última linha do histórico até o dia; nulo se ainda não há nenhuma. */
  attributes: Attributes | null;
}

const ROW = `json_build_object('effectiveOn', a.effective_on, 'pace', a.pace, 'acceleration', a.acceleration, 'stamina', a.stamina,
  'strength', a.strength, 'passing', a.passing, 'dribbling', a.dribbling, 'finishing', a.finishing, 'tackling', a.tackling,
  'positioning', a.positioning, 'goalkeeping', a.goalkeeping, 'composure', a.composure)`;

/** Os atletas como estavam no dia. Linhas futuras do histórico não aparecem. */
export async function playersOn(db: Db | Tx, ids: string[], day: string): Promise<PlayerOn[]> {
  const { rows } = await db.query<PlayerOn>(
    `SELECT p.id, p.full_name name, p.birth_date::text "birthDate", extract(year FROM age($2::date, p.birth_date))::int age,
       p.preferred_foot "preferredFoot", p.height_cm "heightCm", p.position, p.secondary_positions "secondaryPositions", h.attributes
     FROM players.player p LEFT JOIN LATERAL (
       SELECT ${ROW} attributes
       FROM players.attribute_history a WHERE a.player_id = p.id AND a.effective_on <= $2::date ORDER BY a.effective_on DESC LIMIT 1) h ON true
     WHERE p.id = ANY($1) ORDER BY p.full_name, p.id`, [ids, day]);
  return rows;
}

/** O que decide se o atleta pode ser escalado. */
export interface PlayerTraits { id: string; name: string; position: string; gender: 'men' | 'women'; birthYear: number; retiredOn: string | null }
export async function traitsOf(db: Db | Tx, ids: readonly string[]): Promise<Map<string, PlayerTraits>> {
  const { rows } = await db.query<PlayerTraits>(
    `SELECT id, full_name name, position, gender, extract(year FROM birth_date)::int "birthYear", retired_on::text "retiredOn" FROM players.player WHERE id = ANY($1) ORDER BY id`, [ids]);
  return new Map(rows.map((r) => [r.id, r]));
}

export interface PlayerCard {
  id: string; name: string; position: string; secondaryPositions: string[]; birthDate: string; age: number; preferredFoot: string; heightCm: number;
  country: { id: string; code: string; name: string }; universeId: string; currentDay: string; retired: boolean;
  /** Atleta de verdade, dos arquivos reais; os demais são inventados. */ real: boolean;
}
/** Dados públicos do atleta no dia do universo dele. */
export async function playerCard(db: Db | Tx, id: string): Promise<PlayerCard | null> {
  const { rows } = await db.query<PlayerCard>(
    `SELECT p.id, p.full_name name, p.position, p.secondary_positions "secondaryPositions", p.birth_date::text "birthDate",
       extract(year FROM age(u.current_day, p.birth_date))::int age, p.preferred_foot "preferredFoot", p.height_cm "heightCm",
       json_build_object('id', k.id::text, 'code', k.code, 'name', k.name) country, u.id "universeId", u.current_day::text "currentDay",
       coalesce(p.retired_on <= u.current_day, false) retired, p.content_origin = 'public' real
     FROM players.player p JOIN world.universe u ON u.id = p.universe_id JOIN world.country k ON k.id = p.country_id WHERE p.id = $1`, [id]);
  return rows[0] ?? null;
}

/** Do mais novo para o mais antigo, até o dia. */
export async function attributeHistory(db: Db | Tx, playerId: string, day: string, limit: number): Promise<Attributes[]> {
  const { rows } = await db.query<{ x: Attributes }>(
    `SELECT ${ROW} x FROM players.attribute_history a WHERE a.player_id = $1 AND a.effective_on <= $2::date ORDER BY a.effective_on DESC LIMIT $3`, [playerId, day, limit]);
  return rows.map((r) => r.x);
}
