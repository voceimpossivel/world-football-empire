import type { Db, Tx } from '../../platform/db.ts';

/**
 * Centro de treinamento da base. Cada campo soma um pouco à evolução semanal das equipes de base, até o oitavo; com cinco, a média do mundo, o efeito é neutro.
 * days: duração da obra de um campo; price: parte do gasto usual da base num ano. Valores supostos.
 */
export const GROUND = { most: 8, days: 120, price: .4 } as const;
export const groundGrowth = (pitches: number): number => .9625 + .0075 * Math.min(pitches, GROUND.most);
/** Quantos campos supor para um clube sem dado: acompanha os clubes reais em que a fonte diz o número. */
export const usualPitches = (reputation: number): number => Math.min(GROUND.most, Math.max(1, Math.round(.4 + reputation * .085)));

export interface Ground { name: string | null; city: string | null; openedYear: number | null; source: string | null; estimated: boolean; pitches: number; work: { readyOn: string } | null }
const PITCHES = 'g.pitches + (SELECT count(*)::int FROM academy.pitch_work w WHERE w.club_id = g.club_id AND w.ready_on <= $2::date)';

export async function groundOf(db: Db | Tx, clubId: string, day: string): Promise<Ground | null> {
  const { rows } = await db.query<Omit<Ground, 'work'> & { readyOn: string | null }>(
    `SELECT g.name, g.city, g.opened_year "openedYear", g.source, g.estimated, ${PITCHES} pitches, (SELECT ready_on::text FROM academy.pitch_work w WHERE w.club_id = g.club_id AND w.ready_on > $2::date) "readyOn"
     FROM academy.training_ground g WHERE g.club_id = $1`, [clubId, day]);
  if (!rows[0]) return null;
  const { readyOn, ...g } = rows[0];
  return { ...g, work: readyOn ? { readyOn } : null };
}
/** Campos prontos de cada clube no dia. */
export async function pitchesOn(tx: Tx, universeId: string, day: string): Promise<Map<string, number>> {
  const { rows } = await tx.query<{ id: string; pitches: number }>(`SELECT g.club_id id, ${PITCHES} pitches FROM academy.training_ground g WHERE g.universe_id = $1 ORDER BY g.club_id`, [universeId, day]);
  return new Map(rows.map((r) => [r.id, r.pitches]));
}
/** Clubes com um campo em obra. */
export async function worksOn(tx: Tx, universeId: string, day: string): Promise<Set<string>> {
  return new Set((await tx.query<{ id: string }>('SELECT w.club_id id FROM academy.pitch_work w JOIN academy.training_ground g USING (club_id) WHERE g.universe_id = $1 AND w.ready_on > $2::date', [universeId, day])).rows.map((r) => r.id));
}
export async function orderPitch(tx: Tx, p: { clubId: string; orderedOn: string; readyOn: string; costCents: string }): Promise<void> {
  await tx.query('INSERT INTO academy.pitch_work (club_id, ordered_on, ready_on, cost_cents) VALUES ($1,$2,$3,$4)', [p.clubId, p.orderedOn, p.readyOn, p.costCents]);
}
