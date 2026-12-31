import type { Db, Tx } from '../../platform/db.ts';

export const JOBS = ['fitness_coach', 'physio', 'assistant_coach'] as const;
export type Job = (typeof JOBS)[number];
export const LEVELS = [1, 2, 3, 4, 5] as const;
export type Level = (typeof LEVELS)[number];
/**
 * O que cada um muda, só no clube dele. Suposições de projeto. Cada nível custa mais e rende mais. Sem ninguém na função, como em todo clube da IA, nada muda.
 * Preparador físico: pontos a mais do cansaço que cada noite leva embora, em todas as equipes. Fisioterapeuta: fração a menos do tempo fora e do
 * risco de recaída. Auxiliar: multiplicador da evolução semanal na equipe principal.
 */
export const CREW_EFFECT = {
  fitness_coach: (l: Level): number => (l + 1) / 2,
  physio: (l: Level): number => .04 * l,
  assistant_coach: (l: Level): number => 1 + .01 * l,
} as const satisfies Record<Job, (l: Level) => number>;
/** O cansaço é contado em pontos inteiros: o meio ponto vira um ponto noite sim, noite não. */
export const recoveryPoints = (l: Level, day: string): number => { const e = CREW_EFFECT.fitness_coach(l); return (Date.parse(day) / 86_400_000) % 2 ? Math.ceil(e) : Math.floor(e); };

/** startsOn e endsOn são inclusivos. endsOn nulo: até alguém encerrar. */
export interface CrewTerm { id: string; clubId: string; job: Job; name: string; level: Level; startsOn: string; endsOn: string | null; wageCentsMonth: string }
const TERM = `id, club_id "clubId", job, name, level, lower(period)::text "startsOn", (upper(period) - 1)::text "endsOn", wage_cents_month::text "wageCentsMonth"`;

/** Os que valem no dia ou ainda vão começar. */
export async function crewOf(db: Db | Tx, clubId: string, day: string): Promise<CrewTerm[]> {
  return (await db.query<CrewTerm>(`SELECT ${TERM} FROM staff.crew_term WHERE club_id = $1 AND (upper(period) IS NULL OR upper(period) > $2) ORDER BY job, lower(period)`, [clubId, day])).rows;
}
/** Nomes já ocupados no universo no dia ou depois dele: na comissão de algum clube, como treinador ou em cargo de ídolo. */
export async function takenNames(db: Db | Tx, universeId: string, from: string): Promise<Set<string>> {
  const { rows } = await db.query<{ name: string }>(
    `SELECT name FROM staff.crew_term WHERE universe_id = $1 AND (upper(period) IS NULL OR upper(period) > $2) UNION SELECT name FROM staff.coach WHERE universe_id = $1 UNION SELECT name FROM staff.idol WHERE universe_id = $1`, [universeId, from]);
  return new Set(rows.map((r) => r.name));
}
export async function hireCrew(tx: Tx, t: { universeId: string; clubId: string; job: Job; name: string; level: Level; startsOn: string; wageCentsMonth: bigint }): Promise<CrewTerm> {
  return (await tx.query<CrewTerm>(`INSERT INTO staff.crew_term (universe_id, club_id, job, name, level, period, wage_cents_month) VALUES ($1,$2,$3,$4,$5,daterange($6,NULL),$7) RETURNING ${TERM}`,
    [t.universeId, t.clubId, t.job, t.name, t.level, t.startsOn, t.wageCentsMonth])).rows[0]!;
}
/** Encerra no fim do mês em curso, ou do mês em que começaria, quem não tem data para sair: um só ou a comissão inteira. */
export async function endCrew(tx: Tx, clubId: string, day: string, termId: string | null = null): Promise<number> {
  return (await tx.query(
    `UPDATE staff.crew_term SET period = daterange(lower(period), (date_trunc('month', greatest($2::date, lower(period))) + interval '1 month')::date)
     WHERE club_id = $1 AND upper(period) IS NULL AND ($3::bigint IS NULL OR id = $3)`, [clubId, day, termId])).rowCount!;
}
/** Nível de quem trabalhou na função todos os dias do intervalo, por clube. Trocar de pessoa no meio não conta. */
export async function crewLevels(tx: Tx, universeId: string, job: Job, from: string, to: string): Promise<Map<string, Level>> {
  const { rows } = await tx.query<{ id: string; level: Level }>(`SELECT club_id id, level FROM staff.crew_term WHERE universe_id = $1 AND job = $2 AND period @> daterange($3, $4, '[]') ORDER BY club_id`, [universeId, job, from, to]);
  const out = new Map(rows.map((r) => [r.id, r.level]));
  // Clube da IA tem a comissão inteira num nível só, a do último ano decidido. Assumido por uma pessoa, deixa de valer.
  const ai = await tx.query<{ id: string; level: Level | 0 }>(
    `SELECT DISTINCT ON (a.club_id) a.club_id id, a.level FROM staff.ai_crew a JOIN clubs.club c ON c.id = a.club_id AND c.control = 'ai'
     WHERE a.universe_id = $1 AND a.year <= extract(year FROM $2::date) ORDER BY a.club_id, a.year DESC`, [universeId, to]);
  for (const r of ai.rows) if (r.level) out.set(r.id, r.level);
  return out;
}
/** Clubes da IA que ainda não decidiram a comissão deste ano. */
export async function aiCrewUndecided(tx: Tx, universeId: string, year: number): Promise<string[]> {
  return (await tx.query<{ id: string }>(
    `SELECT c.id FROM clubs.club c WHERE c.universe_id = $1 AND c.control = 'ai' AND NOT EXISTS (SELECT 1 FROM staff.ai_crew a WHERE a.club_id = c.id AND a.year = $2) ORDER BY c.id`, [universeId, year])).rows.map((r) => r.id);
}
export async function decideAiCrew(tx: Tx, universeId: string, year: number, levels: ReadonlyMap<string, Level | 0>) {
  await tx.query('INSERT INTO staff.ai_crew (universe_id, club_id, year, level) SELECT $1, x.club, $2, x.level FROM unnest($3::bigint[], $4::smallint[]) x (club, level)',
    [universeId, year, [...levels.keys()], [...levels.values()]]);
}
/** Nível da comissão que cada clube da IA paga neste ano. */
export async function aiCrewOf(tx: Tx, universeId: string, year: number): Promise<Map<string, Level>> {
  const { rows } = await tx.query<{ id: string; level: Level }>(
    `SELECT a.club_id id, a.level FROM staff.ai_crew a JOIN clubs.club c ON c.id = a.club_id AND c.control = 'ai' WHERE a.universe_id = $1 AND a.year = $2 AND a.level > 0`, [universeId, year]);
  return new Map(rows.map((r) => [r.id, r.level]));
}
/** O que cada clube deve pela comissão do mês: inteiro para quem valeu ao menos um dia dele. */
export async function monthlyCrew(tx: Tx, universeId: string, firstDay: string, lastDay: string): Promise<Map<string, bigint>> {
  const { rows } = await tx.query<{ id: string; cents: string }>(
    `SELECT club_id id, sum(wage_cents_month)::text cents FROM staff.crew_term WHERE universe_id = $1 AND period && daterange($2, $3, '[]') GROUP BY club_id`, [universeId, firstDay, lastDay]);
  return new Map(rows.map((r) => [r.id, BigInt(r.cents)]));
}
