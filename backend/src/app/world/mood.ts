/**
 * Humor da torcida, de 0 a 100 (50 é o de sempre). Lido do que já aconteceu, sem estado próprio. Quatro partes: resultados, preço do ingresso, venda de ídolo e obras.
 * No público entram só as três últimas: o momento do time já pesa em attendance (homeForm) e contá-lo aqui seria contar duas vezes. A diretoria lê o total.
 * Pontos e prazos são estimativas.
 */
import type { Db, Tx } from '../../platform/db.ts';

export const MOOD = {
  games: 15, usualPoints: 1.4, result: 20, // cada ponto por jogo acima ou abaixo do comum
  priceGames: 6, price: 60, priceMost: 15, // a fatia do público perdida para o preço
  memory: 180, idol: 8, idols: 2, work: 6,
} as const;

export interface Facts {
  points: number; played: number;
  /** Fatia média do público que o preço afastou nos últimos jogos em casa. */
  priceLost: number;
  /** Há quantos dias cada um saiu vendido, dos que estavam entre os três maiores salários. */
  soldDaysAgo: readonly number[];
  /** Há quantos dias a última obra ficou pronta; nulo sem obra recente. */
  workDaysAgo: number | null;
}
export interface Mood { total: number; results: number; price: number; idols: number; works: number; /** O que a forma do time já faz no público, em por cento: o jogo já conta isso, aqui só se mostra. */ formPercent: number }

const fade = (days: number): number => Math.max(0, 1 - days / MOOD.memory);
const clamp = (v: number, low: number, high: number): number => Math.min(high, Math.max(low, v));

export function moodOf(f: Facts): Mood {
  // Com poucos jogos o resultado pesa aos poucos.
  const results = f.played ? clamp(Math.round((f.points / f.played - MOOD.usualPoints) * MOOD.result * Math.min(1, f.played / 5)), -25, 30) : 0;
  const price = -Math.min(MOOD.priceMost, Math.round(Math.max(0, f.priceLost) * MOOD.price));
  const idols = -Math.round(f.soldDaysAgo.map((d) => MOOD.idol * fade(d)).sort((a, b) => b - a).slice(0, MOOD.idols).reduce((n, v) => n + v, 0));
  const works = f.workDaysAgo === null ? 0 : Math.round(MOOD.work * fade(f.workDaysAgo));
  // A forma entra no público como .35 de peso sobre uma ocupação típica de .6: conta estimada, igual à de attendance, e não soma no público de novo.
  const formPercent = f.played ? Math.round(((f.points / (3 * f.played)) - .45) * .35 / .6 * 100) : 0;
  return { total: clamp(50 + results + price + idols + works, 0, 100), results, price: price || 0, idols: idols || 0, works, formPercent };
}

/**
 * Quanto o humor multiplica o público. A forma vai inteira, como antes ia pela ocupação (ali ela podia mexer o público em cerca de 25% para baixo ou para
 * cima, com ocupação típica de .6). Preço, venda de destaque e obra (0,4% por ponto) ficam limitados a 10% para cima ou para baixo, e é a parte nova.
 * Quem usa isto não passa mais homeForm ao cálculo do público: senão a forma contaria duas vezes.
 */
export const moodNew = (m: Mood): number => clamp(Math.round(.4 * (m.price + m.idols + m.works)), -10, 10);
export const moodPercent = (m: Mood): number => m.formPercent + moodNew(m);
export const moodCrowd = (m: Mood): number => clamp(1 + moodPercent(m) / 100, .85, 1.15);

export async function moodsOf(db: Db | Tx, clubIds: readonly string[], day: string): Promise<Map<string, Mood>> {
  const { rows } = await db.query<{ club: string } & Facts>(
    `SELECT c.id club, coalesce(r.points, 0)::int points, coalesce(r.played, 0)::int played, coalesce(p.lost, 0)::float8 "priceLost", coalesce(i.days, '{}') "soldDaysAgo", w.days "workDaysAgo"
     FROM clubs.club c
     LEFT JOIN LATERAL (SELECT sum(CASE WHEN x.own = x.other THEN 1 WHEN x.own > x.other THEN 3 ELSE 0 END) points, count(*) played FROM (
         SELECT CASE WHEN r.home_team_id = t.id THEN r.home_score ELSE r.away_score END own, CASE WHEN r.home_team_id = t.id THEN r.away_score ELSE r.home_score END other
         FROM clubs.team t JOIN calendar.fixture f ON t.id IN (f.home_team_id, f.away_team_id) AND f.world_day < $2::date
         JOIN competitions.result r ON r.edition_id = f.edition_id AND r.round = f.round AND r.home_team_id = f.home_team_id AND r.away_team_id = f.away_team_id
         WHERE t.club_id = c.id AND t.category = 'men_first' ORDER BY f.world_day DESC, f.id DESC LIMIT $3) x) r ON true
     -- Só quem tem gente decidindo o preço: o ágio do computador em jogo grande já está na conta dele.
     LEFT JOIN LATERAL (SELECT avg(greatest(0, 1 - x.spectators::float8 / nullif(x.usual_spectators, 0))) lost FROM (
         SELECT a.spectators, g.usual_spectators FROM matches.gate_report g JOIN matches.attendance a ON a.match_id = g.match_id JOIN matches.match m ON m.id = g.match_id
         JOIN calendar.fixture f ON f.id = m.fixture_id JOIN clubs.team t ON t.id = f.home_team_id AND t.category = 'men_first'
         WHERE t.club_id = c.id AND c.control = 'human' AND f.world_day < $2::date ORDER BY f.world_day DESC, m.id DESC LIMIT $4) x) p ON true
     LEFT JOIN LATERAL (SELECT array_agg(($2::date - s.completed_on)::int) days FROM transfers.transfer s
       WHERE s.universe_id = c.universe_id AND s.from_club_id = c.id AND s.from_category = 'men_first' AND s.completed_on > $2::date - $5::int AND s.completed_on <= $2::date
         AND s.old_wage_cents_month >= (SELECT k.wage_cents_month FROM contracts.contract k WHERE k.universe_id = c.universe_id AND k.club_id = c.id AND k.period @> $2::date ORDER BY k.wage_cents_month DESC OFFSET 2 LIMIT 1)) i ON true
     LEFT JOIN LATERAL (SELECT ($2::date - max(w.finished_on))::int days FROM infrastructure.work w WHERE w.universe_id = c.universe_id AND w.club_id = c.id AND w.finished_on > $2::date - $5::int AND w.finished_on <= $2::date) w ON true
     WHERE c.id = ANY($1::bigint[])`, [clubIds, day, MOOD.games, MOOD.priceGames, MOOD.memory]);
  return new Map(rows.map(({ club, ...f }) => [club, moodOf(f)]));
}
