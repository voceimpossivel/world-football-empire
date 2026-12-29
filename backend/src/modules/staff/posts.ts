import type { Db, Tx } from '../../platform/db.ts';

export const POSTS = ['youth_coordinator', 'ambassador'] as const;
export type Post = (typeof POSTS)[number];
/** Quanto cada cargo rende. Quem não tem ninguém no cargo fica em 1, como todo clube da IA. */
export const POST_EFFECT: Readonly<Record<Post, number>> = { youth_coordinator: 1.05, ambassador: 1.03 };

/** startsOn e endsOn são inclusivos. endsOn nulo: até alguém encerrar. */
export interface Term { id: string; clubId: string; idolId: string; name: string; post: Post; startsOn: string; endsOn: string | null; wageCentsMonth: string }
const TERM = `id, club_id "clubId", idol_id "idolId", idol_name name, post, lower(period)::text "startsOn", (upper(period) - 1)::text "endsOn", wage_cents_month::text "wageCentsMonth"`;

/** Os que valem no dia ou ainda vão começar. */
export async function termsOf(db: Db | Tx, clubId: string, day: string): Promise<Term[]> {
  return (await db.query<Term>(`SELECT ${TERM} FROM staff.post_term WHERE club_id = $1 AND (upper(period) IS NULL OR upper(period) > $2) ORDER BY post, lower(period)`, [clubId, day])).rows;
}
/** Dos nomes dados, quem tem cargo ou é treinador em algum clube do universo no dia ou depois dele, e até quando (nulo: sem data). */
export async function busyPeople(db: Db | Tx, universeId: string, names: readonly string[], from: string): Promise<Map<string, string | null>> {
  const { rows } = await db.query<{ name: string; until: string | null }>(
    `SELECT DISTINCT ON (name) name, (ends - 1)::text until FROM (
       SELECT idol_name name, upper(period) ends FROM staff.post_term WHERE universe_id = $1 AND (upper(period) IS NULL OR upper(period) > $3)
       UNION ALL SELECT name, NULL FROM staff.coach WHERE universe_id = $1 AND content_origin = 'public') x
     WHERE name = ANY($2) ORDER BY name, ends DESC NULLS FIRST`, [universeId, names, from]);
  return new Map(rows.map((r) => [r.name, r.until]));
}
export async function appointTerm(tx: Tx, t: { universeId: string; clubId: string; idolId: string; post: Post; startsOn: string; wageCentsMonth: bigint }): Promise<Term> {
  return (await tx.query<Term>(
    `INSERT INTO staff.post_term (universe_id, club_id, idol_id, idol_name, post, period, wage_cents_month, content_origin)
     SELECT universe_id, club_id, id, name, $4, daterange($5, NULL), $6, content_origin FROM staff.idol WHERE universe_id = $1 AND club_id = $2 AND id = $3 RETURNING ${TERM}`,
    [t.universeId, t.clubId, t.idolId, t.post, t.startsOn, t.wageCentsMonth])).rows[0]!;
}
/** Encerra, no fim do mês em curso (ou do mês em que começaria), os cargos sem data para acabar: um só ou todos os do clube. */
export async function endTerms(tx: Tx, clubId: string, day: string, termId: string | null = null): Promise<number> {
  return (await tx.query(
    `UPDATE staff.post_term SET period = daterange(lower(period), (date_trunc('month', greatest($2::date, lower(period))) + interval '1 month')::date)
     WHERE club_id = $1 AND upper(period) IS NULL AND ($3::bigint IS NULL OR id = $3)`, [clubId, day, termId])).rowCount!;
}
/** Clubes do universo com alguém no cargo em todos os dias do intervalo, inclusive as pontas. */
export async function clubsWithPost(tx: Tx, universeId: string, post: Post, from: string, to: string): Promise<Set<string>> {
  const { rows } = await tx.query<{ id: string }>(`SELECT DISTINCT club_id id FROM staff.post_term WHERE universe_id = $1 AND post = $2 AND period @> daterange($3, $4, '[]')`, [universeId, post, from, to]);
  return new Set(rows.map((r) => r.id));
}
/** O que cada clube deve pelos cargos do mês: inteiro para quem valeu ao menos um dia dele. */
export async function monthlyPosts(tx: Tx, universeId: string, firstDay: string, lastDay: string): Promise<Map<string, bigint>> {
  const { rows } = await tx.query<{ id: string; cents: string }>(
    `SELECT club_id id, sum(wage_cents_month)::text cents FROM staff.post_term WHERE universe_id = $1 AND period && daterange($2, $3, '[]') GROUP BY club_id`, [universeId, firstDay, lastDay]);
  return new Map(rows.map((r) => [r.id, BigInt(r.cents)]));
}
