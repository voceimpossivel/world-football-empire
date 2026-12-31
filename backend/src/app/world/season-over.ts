import type { Tx } from '../../platform/db.ts';
import { autumnCountries } from './europe-season.ts';

export interface FinishedSeason {
  clubId: string; club: string; control: string;
  /** Calendário que vira no meio do ano. */
  cross: boolean;
  /** Ano da temporada que acabou e da próxima. */
  season: number; next: number;
  /** Dia em que fechou a fase do último jogo marcado. */
  over: string;
  /** Primeiro dia da próxima temporada: 1º de janeiro, ou 1º de julho onde o ano vira no meio. */
  resumesOn: string;
}

/**
 * Clubes sem jogo à frente: a fase do último jogo marcado já fechou. Se o clube seguisse adiante, o sorteio daquele dia já teria marcado o próximo.
 */
export async function finishedSeasons(tx: Tx, universeId: string, today: string, clubId: string | null = null): Promise<FinishedSeason[]> {
  const { rows } = await tx.query<{ clubId: string; countryId: string; club: string; control: string; last: string; over: string }>(
    `SELECT k.id "clubId", k.country_id "countryId", k.name club, k.control, x.world_day::text last, s.day::text "over" FROM clubs.club k JOIN clubs.team t ON t.club_id = k.id AND t.category = 'men_first'
     JOIN LATERAL (SELECT f.edition_id, f.stage, f.world_day FROM calendar.team_day d JOIN calendar.fixture f ON f.id = d.fixture_id WHERE d.team_id = t.id AND f.edition_id IS NOT NULL ORDER BY d.world_day DESC LIMIT 1) x ON true
     JOIN LATERAL (SELECT max(f.world_day) AS day FROM calendar.fixture f WHERE f.edition_id = x.edition_id AND f.stage IS NOT DISTINCT FROM x.stage) s ON true
     WHERE k.universe_id = $1 AND ($3::bigint IS NULL AND k.control = 'human' OR k.id = $3) AND x.world_day <= $2 AND s.day <= $2 ORDER BY k.name`, [universeId, today, clubId]);
  if (!rows.length) return [];
  const autumn = await autumnCountries(tx, universeId);
  return rows.map((r) => {
    const year = Number(r.last.slice(0, 4)), cross = autumn.has(r.countryId), season = cross && r.last.slice(5) > '07' ? year + 1 : year;
    // Calendário que vira no meio do ano: a temporada leva o ano em que termina, e a seguinte começa nele.
    const next = cross ? season : season + 1;
    return { clubId: r.clubId, club: r.club, control: r.control, cross, season, next, over: r.over, resumesOn: `${next}-${cross ? '07' : '01'}-01` };
  });
}

/** Para "ir até a pré-temporada": o primeiro dia a que o mundo deve pular, ou nulo se o clube ainda tem temporada em andamento. */
export async function seasonResumesOn(tx: Tx, universeId: string, clubId: string, today: string): Promise<string | null> {
  const [found] = await finishedSeasons(tx, universeId, today, clubId);
  return found && found.resumesOn > today ? found.resumesOn : null;
}
