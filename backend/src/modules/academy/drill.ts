import type { Db, Tx } from '../../platform/db.ts';
import { ATTRIBUTES, type Attribute, type AttributeValues } from '../players/contract.ts';

/**
 * Treino individual: um atributo, falta ou pênalti. Um atributo sobe e os outros cedem a mesma soma, então o nível geral (e o teto) não muda.
 * Falta e pênalti somam à parte e custam um pouco de cada atributo. Números escolhidos por nós, sem estudo.
 */
export const SET_PIECES = ['freeKick', 'penalty'] as const;
export type SetPiece = (typeof SET_PIECES)[number];
export type Drill = Attribute | SetPiece;
export const DRILLS = [...ATTRIBUTES, ...SET_PIECES] as const;
/** rate: pontos por semana no atributo treinado, com o treino no máximo. piece: o mesmo para a bola parada. cap: quanto a bola parada ganha acima do natural. cost: fração de piece que os atributos pagam, somados. */
export const DRILL = { rate: .22, piece: .3, cap: 15, cost: .5 } as const;
const KEEPER: readonly Drill[] = ['goalkeeping', 'positioning', 'composure', 'strength', 'acceleration', 'passing'];
const OUTFIELD: readonly Drill[] = DRILLS.filter((d) => d !== 'goalkeeping');
export const drillsFor = (goalkeeper: boolean): readonly Drill[] => (goalkeeper ? KEEPER : OUTFIELD);
export const isSetPiece = (d: Drill): d is SetPiece => d === 'freeKick' || d === 'penalty';

const NATURAL: Record<SetPiece, readonly Attribute[]> = { freeKick: ['passing', 'finishing'], penalty: ['finishing', 'composure'] };
/** Quanto o atleta vale na bola parada, de 1 a 100. bonus em milionésimos. */
export const setPieceRaw = (d: SetPiece, v: AttributeValues, bonus: number): number => NATURAL[d].reduce((t, a) => t + v[a], 0) / NATURAL[d].length + bonus / 1_000_000;
export const setPieceValue = (d: SetPiece, v: AttributeValues, bonus: number): number => Math.min(100, Math.round(setPieceRaw(d, v, bonus)));

/** O que os treinadores do computador mandam cada posição aprimorar: o ponto mais fraco do que a posição pede. */
const KEY: Record<string, readonly Attribute[]> = {
  GK: ['goalkeeping', 'positioning', 'composure'], CB: ['tackling', 'positioning', 'strength'], RB: ['tackling', 'pace', 'stamina'], LB: ['tackling', 'pace', 'stamina'],
  DM: ['tackling', 'positioning', 'passing'], CM: ['passing', 'stamina', 'composure'], AM: ['passing', 'dribbling', 'composure'],
  RW: ['pace', 'dribbling', 'finishing'], LW: ['pace', 'dribbling', 'finishing'], ST: ['finishing', 'composure', 'positioning'],
};
export const coachDrill = (position: string, v: AttributeValues): Attribute | null => KEY[position]?.reduce((a, b) => (v[b] < v[a] ? b : a)) ?? null;

export async function drillsOn(db: Db | Tx, teamId: string, day: string): Promise<Map<string, { drill: Drill; since: string; startValue: number }>> {
  const { rows } = await db.query<{ id: string; drill: Drill | null; since: string; startValue: number }>(
    'SELECT DISTINCT ON (player_id) player_id id, drill, starts_on::text since, start_value "startValue" FROM academy.drill WHERE team_id = $1 AND starts_on <= $2::date ORDER BY player_id, starts_on DESC', [teamId, day]);
  return new Map(rows.flatMap((r) => (r.drill ? [[r.id, { drill: r.drill, since: r.since, startValue: r.startValue }]] : [])));
}
export const setDrill = (tx: Tx, p: { universeId: string; teamId: string; playerId: string; on: string; drill: Drill | null; startValue: number | null }) => tx.query(
  `INSERT INTO academy.drill (universe_id, team_id, player_id, starts_on, drill, start_value) VALUES ($1,$2,$3,$4,$5,$6)
   ON CONFLICT (team_id, player_id, starts_on) DO UPDATE SET drill = excluded.drill, start_value = excluded.start_value`, [p.universeId, p.teamId, p.playerId, p.on, p.drill, p.startValue]);

/** O valor de hoje de cada um em cada treino possível: o atributo, ou a bola parada. */
export async function drillValues(db: Db | Tx, playerIds: readonly string[], day: string): Promise<Map<string, Record<Drill, number>>> {
  const { rows } = await db.query<AttributeValues & { id: string; free: number; spot: number }>(
    `SELECT p.id, coalesce(s.free_kick, 0) free, coalesce(s.penalty, 0) spot, h.* FROM players.player p
     JOIN LATERAL (SELECT ${ATTRIBUTES.join(', ')} FROM players.attribute_history WHERE player_id = p.id AND effective_on <= $2::date ORDER BY effective_on DESC LIMIT 1) h ON true
     LEFT JOIN academy.set_piece s ON s.player_id = p.id WHERE p.id = ANY($1::bigint[])`, [playerIds, day]);
  return new Map(rows.map(({ id, free, spot, ...v }) => [id, { ...(Object.fromEntries(ATTRIBUTES.map((a) => [a, v[a]])) as AttributeValues), freeKick: setPieceValue('freeKick', v, free), penalty: setPieceValue('penalty', v, spot) }]));
}
