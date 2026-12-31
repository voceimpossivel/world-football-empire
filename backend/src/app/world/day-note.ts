import type { Tx } from '../../platform/db.ts';
import { conditionsOf, squadOn } from '../../modules/academy/contract.ts';
import { injuriesOn } from '../../modules/medical/contract.ts';
import { candidates } from './lineup.ts';
import { moraleOn, type Mood } from './morale.ts';

/**
 * A foto do elenco de cada clube de pessoa antes de o dia fechar: com ela o boletim do dia seguinte diz o que o treino, o jogo e o descanso mudaram.
 */
const KEPT_DAYS = 7;
const two = (n: number): number => Math.round(100 * n) / 100 || 0;

export const REASONS = ['team', 'captain', 'minutes', 'role', 'talks', 'meeting', 'armband', 'unrest', 'row'] as const;
/** As partes da moral que aparecem de fato, da que mais pesa à que menos pesa. */
export const reasons = (m: Mood) => REASONS.map((code) => ({ code, effect: two(m[code]) })).filter((r) => r.effect !== 0).sort((a, b) => Math.abs(b.effect) - Math.abs(a.effect));

export interface DayState { playerId: string; condition: number | null; morale: number | null; reasons: ReturnType<typeof reasons>; injured: boolean }

export async function squadState(db: Tx, teamIds: readonly string[], day: string): Promise<Map<string, DayState[]>> {
  const squads = new Map<string, readonly string[]>();
  for (const t of teamIds) squads.set(t, await squadOn(db, t, day));
  const ids = [...squads.values()].flat();
  const condition = await conditionsOf(db, ids), injuries = await injuriesOn(db, ids, day), morale = await moraleOn(db, await candidates(db, [...teamIds], day), day);
  return new Map([...squads].map(([team, players]) => [team, players.map((playerId) => {
    const mood = morale.mood(team, playerId);
    return { playerId, condition: condition.get(playerId) ?? null, morale: mood?.total ?? null, reasons: mood ? reasons(mood) : [], injured: injuries.has(playerId) };
  })]));
}

export async function noteDay(tx: Tx, u: { id: string; day: string }): Promise<void> {
  const teams = (await tx.query<{ id: string }>(
    `SELECT t.id FROM clubs.team t JOIN clubs.club c ON c.id = t.club_id WHERE c.universe_id = $1 AND c.control = 'human' ORDER BY t.id`, [u.id])).rows.map((r) => r.id);
  await tx.query('DELETE FROM squad.day_note WHERE universe_id = $1 AND (day <= $2::date - $3::int OR day >= $2::date)', [u.id, u.day, KEPT_DAYS]);
  if (!teams.length) return;
  const rows = [...await squadState(tx, teams, u.day)].flatMap(([team, list]) => list.map((s) => (
    { universe_id: u.id, team_id: team, player_id: s.playerId, day: u.day, condition: s.condition, morale: s.morale, reasons: s.reasons, injured: s.injured })));
  await tx.query('INSERT INTO squad.day_note SELECT * FROM json_populate_recordset(NULL::squad.day_note, $1::json)', [JSON.stringify(rows)]);
}
