import type { Db, Tx } from '../../platform/db.ts';
import type { Sectors, Stadium } from './read.ts';

export const WORKS = ['expand', 'sectors', 'services', 'pitch', 'drainage'] as const;
export type WorkKind = (typeof WORKS)[number];
/** O que passa a valer na entrega: só o campo do próprio tipo vem preenchido. */
export interface Target { sectors: Sectors | null; surface: Stadium['surface'] | null; level: number | null }

/** seats: lugares a mais na entrega, negativo quando a nova divisão tem menos. closed: sem jogo nem show até lá. */
export interface Work extends Target { id: string; kind: WorkKind; closed: boolean; stadiumId: string; clubId: string; seats: number; closedSeats: number; costCents: string; startedOn: string; readyOn: string; finishedOn: string | null }
const WORK = `w.id, w.kind, w.closed, w.sectors, w.surface, w.level, w.stadium_id "stadiumId", w.club_id "clubId", w.seats, w.closed_seats "closedSeats", w.cost_cents::text "costCents", w.started_on::text "startedOn", w.ready_on::text "readyOn", w.finished_on::text "finishedOn"`;

/** Obras em andamento no universo; com estádio, também as que ele já teve, da mais nova à mais antiga. */
export async function worksOf(db: Db | Tx, universeId: string, stadiumId: string | null = null): Promise<Work[]> {
  return (await db.query<Work>(`SELECT ${WORK} FROM infrastructure.work w WHERE w.universe_id = $1 AND CASE WHEN $2::bigint IS NULL THEN w.finished_on IS NULL ELSE w.stadium_id = $2 END ORDER BY w.id DESC`, [universeId, stadiumId])).rows;
}

/** A ficha do clube mostra a capacidade aberta da casa. */
const resize = async (tx: Tx, stadiumIds: readonly string[], by: readonly number[]): Promise<void> => {
  await tx.query('UPDATE infrastructure.stadium s SET capacity = s.capacity + x.n FROM unnest($1::bigint[], $2::int[]) x(id, n) WHERE s.id = x.id', [stadiumIds, by]);
  await tx.query('UPDATE clubs.club c SET stadium_capacity = s.capacity FROM infrastructure.home h JOIN infrastructure.stadium s ON s.id = h.stadium_id WHERE h.club_id = c.id AND s.id = ANY($1)', [stadiumIds]);
};

export type NewWork = Pick<Work, 'stadiumId' | 'clubId' | 'seats' | 'closedSeats' | 'costCents' | 'readyOn' | 'kind' | 'closed' | keyof Target>;
/** Começa hoje e já fecha os lugares da obra. Quem chama cobrou o custo antes. */
export async function startWorks(tx: Tx, universeId: string, day: string, works: readonly NewWork[]): Promise<void> {
  if (!works.length) return;
  await tx.query(`INSERT INTO infrastructure.work (universe_id, stadium_id, club_id, seats, closed_seats, cost_cents, started_on, ready_on, kind, closed, sectors, surface, level)
    SELECT $1, s, c, n, z, v, $2, r, k, h, m, f, l FROM unnest($3::bigint[], $4::bigint[], $5::int[], $6::int[], $7::bigint[], $8::date[], $9::text[], $10::boolean[], $11::jsonb[], $12::text[], $13::int[]) WITH ORDINALITY x(s, c, n, z, v, r, k, h, m, f, l, o) ORDER BY o`,
  [universeId, day, works.map((w) => w.stadiumId), works.map((w) => w.clubId), works.map((w) => w.seats), works.map((w) => w.closedSeats), works.map((w) => w.costCents), works.map((w) => w.readyOn),
    works.map((w) => w.kind), works.map((w) => w.closed), works.map((w) => w.sectors && JSON.stringify(w.sectors)), works.map((w) => w.surface), works.map((w) => w.level)]);
  await resize(tx, works.map((w) => w.stadiumId), works.map((w) => -w.closedSeats));
}

/** Entrega o que ficou pronto até hoje: reabre os lugares fechados, soma os novos e passa a valer o que a obra trouxe. Repetir não tem efeito. */
export async function finishWorks(tx: Tx, universeId: string, day: string): Promise<number> {
  const { rows } = await tx.query<{ s: string; n: number } & Target & { kind: WorkKind }>('UPDATE infrastructure.work SET finished_on = $2 WHERE universe_id = $1 AND finished_on IS NULL AND ready_on <= $2 RETURNING stadium_id s, seats + closed_seats n, kind, sectors, surface, level', [universeId, day]);
  if (!rows.length) return 0;
  await resize(tx, rows.map((r) => r.s), rows.map((r) => r.n));
  for (const r of rows) if (r.kind === 'expand') await tx.query('UPDATE infrastructure.stadium SET added_seats = added_seats + $2 WHERE id = $1', [r.s, r.n]);
  for (const r of rows) if (r.kind !== 'expand') await tx.query(`UPDATE infrastructure.stadium SET sectors = coalesce($2::jsonb, sectors), surface = coalesce($3, surface),
    services = CASE WHEN $4 = 'services' THEN $5::int ELSE services END, drainage = CASE WHEN $4 = 'drainage' THEN $5::int ELSE drainage END WHERE id = $1`, [r.s, r.sectors && JSON.stringify(r.sectors), r.surface, r.kind, r.level]);
  return rows.length;
}
