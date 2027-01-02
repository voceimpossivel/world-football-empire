import type { Tx } from '../../platform/db.ts';

/**
 * Amistosos de pré-temporada: clube que passa mais de dez dias sem partida antes da estreia ganha amistosos
 * contra clubes do mesmo país e de reputação parecida, só em dias livres para os dois (calendar.team_day).
 * Não contam para nenhuma competição; a pessoa pode aceitar ou trocar (tela, em outro ramo).
 */
export const PRESEASON = { gap: 10, lead: 4, every: 7, max: 4, horizon: 30, opponents: 10 } as const;

const DAY = 86_400_000;
const ms = (day: string): number => Date.parse(`${day}T00:00:00Z`);
const dayOf = (t: number): string => new Date(t).toISOString().slice(0, 10);

export async function schedulePreseason(tx: Tx, universeId: string, start: string): Promise<number> {
  const teams = (await tx.query<{ id: string; country: string; reputation: number; name: string; first: string | null }>(
    `SELECT t.id::text id, c.country_id::text country, c.reputation, c.name,
       (SELECT min(d.world_day)::text FROM calendar.team_day d WHERE d.team_id = t.id) first
     FROM clubs.team t JOIN clubs.club c ON c.id = t.club_id
     WHERE t.universe_id = $1 AND t.category = 'men_first' AND t.closed_on IS NULL ORDER BY t.id`, [universeId])).rows;
  const end = dayOf(ms(start) + (PRESEASON.horizon + 120) * DAY);
  // Dias ocupados de cada clube no período (o gatilho de calendar.fixture também preenche team_day).
  const busy = new Map<string, Set<number>>();
  for (const r of (await tx.query<{ team: string; day: string }>(
    `SELECT team_id::text team, world_day::text "day" FROM calendar.team_day WHERE team_id = ANY($1::bigint[]) AND world_day BETWEEN $2::date AND $3::date`,
    [teams.map((t) => t.id), start, end])).rows) busy.set(r.team, new Set([...(busy.get(r.team) ?? []), ms(r.day) / DAY]));
  const free = (team: string, idx: number): boolean => [-2, -1, 0, 1, 2].every((k) => !busy.get(team)?.has(idx + k));
  const byCountry = new Map<string, typeof teams>();
  for (const t of teams) byCountry.set(t.country, [...(byCountry.get(t.country) ?? []), t]);
  const startIdx = ms(start) / DAY, games: { home: string; away: string; day: string }[] = [];
  for (const t of teams) {
    const firstIdx = t.first ? ms(t.first) / DAY : startIdx + PRESEASON.horizon;
    if (firstIdx - startIdx <= PRESEASON.gap) continue;
    const rivals = (byCountry.get(t.country) ?? []).filter((x) => x.id !== t.id)
      .sort((a, b) => Math.abs(a.reputation - t.reputation) - Math.abs(b.reputation - t.reputation) || a.name.localeCompare(b.name))
      .slice(0, PRESEASON.opponents).map((x) => x.id);
    if (!rivals.length) continue;
    let n = 0;
    for (let off = PRESEASON.lead; startIdx + off <= firstIdx - 3 && n < PRESEASON.max; off += PRESEASON.every) {
      const idx = startIdx + off;
      if (!free(t.id, idx)) continue;
      // Rodízio de adversários: cada amistoso começa no seguinte da lista.
      const rival = [...rivals.slice(n), ...rivals.slice(0, n)].find((r) => free(r, idx));
      if (!rival) continue;
      for (const c of [t.id, rival]) busy.set(c, new Set([...(busy.get(c) ?? []), idx]));
      games.push(n % 2 === 0 ? { home: t.id, away: rival, day: dayOf(idx * DAY) } : { home: rival, away: t.id, day: dayOf(idx * DAY) });
      n++;
    }
  }
  if (games.length) await tx.query(
    `INSERT INTO calendar.fixture (universe_id, home_team_id, away_team_id, world_day) SELECT $1, x.home, x.away, x.day FROM unnest($2::bigint[], $3::bigint[], $4::date[]) x (home, away, day)`,
    [universeId, games.map((g) => g.home), games.map((g) => g.away), games.map((g) => g.day)]);
  return games.length;
}
