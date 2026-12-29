import type { Db, Tx } from '../../platform/db.ts';

export interface Attributes {
  effectiveOn: string; pace: number; acceleration: number; stamina: number; strength: number; passing: number; dribbling: number;
  finishing: number; tackling: number; positioning: number; goalkeeping: number; composure: number;
}
export interface PlayerOn {
  id: string; name: string; birthDate: string; age: number; preferredFoot: string; heightCm: number;
  /** Última linha do histórico até o dia; nulo se ainda não há nenhuma. */
  attributes: Attributes | null;
}

/** Os atletas como estavam no dia. Linhas futuras do histórico não aparecem. */
export async function playersOn(db: Db | Tx, ids: string[], day: string): Promise<PlayerOn[]> {
  const { rows } = await db.query<PlayerOn>(
    `SELECT p.id, p.full_name name, p.birth_date::text "birthDate", extract(year FROM age($2::date, p.birth_date))::int age,
       p.preferred_foot "preferredFoot", p.height_cm "heightCm", h.attributes
     FROM players.player p LEFT JOIN LATERAL (
       SELECT json_build_object('effectiveOn', a.effective_on, 'pace', a.pace, 'acceleration', a.acceleration, 'stamina', a.stamina,
         'strength', a.strength, 'passing', a.passing, 'dribbling', a.dribbling, 'finishing', a.finishing, 'tackling', a.tackling,
         'positioning', a.positioning, 'goalkeeping', a.goalkeeping, 'composure', a.composure) attributes
       FROM players.attribute_history a WHERE a.player_id = p.id AND a.effective_on <= $2::date ORDER BY a.effective_on DESC LIMIT 1) h ON true
     WHERE p.id = ANY($1) ORDER BY p.full_name, p.id`, [ids, day]);
  return rows;
}
