import type { Db, Tx } from '../../platform/db.ts';
import { conductOf, periodOf, type Regulation } from '../competitions/contract.ts';

/** Quem está fora do próximo jogo de cada edição. */
export async function suspendedIn(db: Db | Tx, editionIds: readonly string[]): Promise<Map<string, Set<string>>> {
  const { rows } = await db.query<{ e: string; p: string }>('SELECT DISTINCT edition_id e, player_id p FROM discipline.suspension WHERE edition_id = ANY($1) AND served_match_id IS NULL', [editionIds]);
  const out = new Map<string, Set<string>>();
  for (const { e, p } of rows) out.set(e, (out.get(e) ?? new Set()).add(p));
  return out;
}

/** Quem não pode jogar a próxima partida de cada equipe, a de hoje inclusive. A suspensão vale só no campeonato dela. */
export async function suspendedNext(db: Db | Tx, teamIds: readonly string[], day: string): Promise<Map<string, Set<string>>> {
  const { rows } = await db.query<{ t: string; e: string | null }>(
    `SELECT t.id t, n.edition_id e FROM unnest($1::bigint[]) t(id) JOIN LATERAL (
       SELECT f.edition_id FROM calendar.fixture f WHERE (f.home_team_id = t.id OR f.away_team_id = t.id) AND f.world_day >= $2::date ORDER BY f.world_day, f.id LIMIT 1) n ON true`, [teamIds, day]);
  const out = await suspendedIn(db, rows.flatMap((r) => r.e ?? []));
  return new Map(rows.map(({ t, e }) => [t, (e && out.get(e)) || new Set<string>()]));
}

/** Situação do atleta em um campeonato em andamento. */
export interface Cards {
  competition: { id: string; name: string };
  /** Amarelos na série atual e quantos completam a suspensão. */
  yellows: number; limit: number;
  /** Jogos que ainda vai ficar fora, um por causa. */
  suspended: ('yellows' | 'red')[];
}
/** Só campeonatos em andamento em que o atleta tem amarelo na série ou suspensão por cumprir. */
export async function cardsOn(db: Db | Tx, playerIds: readonly string[]): Promise<Map<string, Cards[]>> {
  const { rows } = await db.query<{ player: string; id: string; name: string; regulation: Regulation | null; counts: Record<string, number> | null; stage: string | null; suspended: ('yellows' | 'red')[] }>(
    `SELECT p.id player, c.id, c.name, g.body regulation,
       (SELECT json_object_agg(x.period, x.n) FROM (SELECT b.period, count(*)::int n FROM discipline.booking b WHERE b.edition_id = e.id AND b.player_id = p.id AND b.yellow GROUP BY 1) x) counts,
       (SELECT f.stage FROM calendar.fixture f JOIN matches.match m ON m.fixture_id = f.id WHERE f.edition_id = e.id ORDER BY f.round DESC LIMIT 1) stage,
       ARRAY(SELECT s.cause FROM discipline.suspension s WHERE s.edition_id = e.id AND s.player_id = p.id AND s.served_match_id IS NULL ORDER BY s.id) suspended
     FROM (SELECT DISTINCT player_id id, edition_id FROM discipline.booking WHERE player_id = ANY($1)) p
     JOIN competitions.edition e ON e.id = p.edition_id AND e.state <> 'finished' JOIN competitions.competition c ON c.id = e.competition_id
     LEFT JOIN competitions.regulation g ON g.id = e.regulation_id ORDER BY p.id, c.id`, [playerIds]);
  const out = new Map<string, Cards[]>();
  for (const r of rows) {
    const limit = conductOf(r.regulation).yellows, yellows = (r.counts?.[periodOf(r.regulation, r.stage)] ?? 0) % limit;
    if (yellows || r.suspended.length) out.set(r.player, [...(out.get(r.player) ?? []), { competition: { id: r.id, name: r.name }, yellows, limit, suspended: r.suspended }]);
  }
  return out;
}
