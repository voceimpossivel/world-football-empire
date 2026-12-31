import type { Db, Tx } from '../../platform/db.ts';
import { registrationOf, type Regulation } from '../../modules/competitions/contract.ts';

/**
 * Quem não pode jogar um campeonato por causa da inscrição. O clube inscreve sozinho todo atleta que tem contrato; não há lista para preencher.
 * Fica de fora quem chegou ao clube quando o prazo já tinha fechado e quem já jogou a mesma edição por clubes demais.
 * Nada é gravado: sai dos contratos, do calendário e dos minutos jogados.
 */
export type Unregistered = 'deadline' | 'clubs';

/** Por equipe, os atletas do clube que não podem jogar aquela edição no dia, e por quê. Equipe sem edição (amistoso) aceita todos. */
export async function unregisteredIn(db: Db | Tx, games: readonly { teamId: string; editionId: string | null }[], day: string): Promise<Map<string, Map<string, Unregistered>>> {
  const out = new Map<string, Map<string, Unregistered>>(games.map((g) => [g.teamId, new Map()])), list = games.filter((g) => g.editionId !== null);
  if (!list.length) return out;
  const ids = [...new Set(list.map((g) => g.editionId!))];
  const editions = (await db.query<{ id: string; format: string; rounds: number | null; regulation: Regulation | null }>(
    `SELECT e.id, k.format, w.rounds, g.body regulation FROM competitions.edition e JOIN competitions.competition k ON k.id = e.competition_id
     LEFT JOIN competitions.regulation g ON g.id = e.regulation_id LEFT JOIN calendar.edition_window w ON w.edition_id = e.id WHERE e.id = ANY($1::bigint[]) ORDER BY e.id`, [ids])).rows
    .map((e) => ({ id: e.id, ...registrationOf(e.regulation, e.format, e.rounds) }));
  // O primeiro jogo da rodada do prazo. Fase que ainda não foi marcada não fecha nada. rounds conta dentro da fase.
  const closed = editions.filter((e) => e.round !== null);
  const days = closed.length ? (await db.query<{ id: string; closes: string }>(
    `SELECT id, min(world_day)::text closes FROM (
       SELECT x.id, x.round want, f.world_day, dense_rank() OVER (PARTITION BY x.id ORDER BY f.round) n
       FROM unnest($1::bigint[], $2::text[], $3::int[]) x (id, stage, round) JOIN calendar.fixture f ON f.edition_id = x.id AND f.stage IS NOT DISTINCT FROM x.stage) r
     WHERE n >= want GROUP BY id`, [closed.map((e) => e.id), closed.map((e) => e.stage), closed.map((e) => e.round)])).rows : [];
  const closes = new Map(days.filter((d) => d.closes <= day).map((d) => [d.id, d.closes])), most = new Map(editions.map((e) => [e.id, e.maxClubs]));
  const { rows } = await db.query<{ team: string; player: string; late: boolean }>(
    // Renovar não é chegar: vale ter contrato com o clube na véspera do prazo.
    `WITH x AS (SELECT * FROM unnest($1::bigint[], $2::bigint[], $4::date[], $5::int[]) x (team, edition, closes, most)),
       -- LATERAL com OFFSET 0: os contratos saem pelo índice do clube. Sem isto o banco cruzava cada equipe com todos os contratos do mundo.
       own AS (SELECT x.*, t.club_id club, c.player_id player FROM x JOIN clubs.team t ON t.id = x.team
         CROSS JOIN LATERAL (SELECT k.player_id FROM contracts.contract k WHERE k.club_id = t.club_id AND k.period @> $3::date OFFSET 0) c)
     SELECT team, player, late FROM (
       SELECT o.team, o.player, o.closes IS NOT NULL AND NOT EXISTS (SELECT 1 FROM contracts.contract b WHERE b.player_id = o.player AND b.club_id = o.club AND b.period @> o.closes - 1) late,
         o.most IS NOT NULL AND o.most <= (SELECT count(DISTINCT t.club_id) FROM academy.match_minutes n JOIN matches.match m ON m.id = n.match_id JOIN calendar.fixture f ON f.id = m.fixture_id AND f.edition_id = o.edition
           JOIN matches.lineup l ON l.match_id = m.id AND l.player_id = n.player_id JOIN clubs.team t ON t.id = CASE l.side WHEN 0 THEN f.home_team_id ELSE f.away_team_id END
           WHERE n.player_id = o.player AND n.minutes > 0 AND n.world_day < $3::date AND t.club_id <> o.club) many
       FROM own o) r WHERE late OR many ORDER BY team, player`,
    [list.map((g) => g.teamId), list.map((g) => g.editionId), day, list.map((g) => closes.get(g.editionId!) ?? null), list.map((g) => most.get(g.editionId!) ?? null)]);
  for (const r of rows) out.get(r.team)!.set(r.player, r.late ? 'deadline' : 'clubs');
  return out;
}

/** O mesmo para o próximo jogo de cada equipe, o de hoje inclusive. */
export async function unregisteredNext(db: Db | Tx, teamIds: readonly string[], day: string): Promise<Map<string, Map<string, Unregistered>>> {
  const { rows } = await db.query<{ teamId: string; editionId: string | null }>(
    `SELECT t.id "teamId", n.edition_id "editionId" FROM unnest($1::bigint[]) t(id) LEFT JOIN LATERAL (
       SELECT f.edition_id FROM calendar.fixture f WHERE (f.home_team_id = t.id OR f.away_team_id = t.id) AND f.world_day >= $2::date ORDER BY f.world_day, f.id LIMIT 1) n ON true`, [teamIds, day]);
  return unregisteredIn(db, rows, day);
}

/** Campeonatos em andamento da equipe em que cada atleta não pode jogar. */
export async function registrationIssues(db: Db | Tx, teamId: string, day: string): Promise<Map<string, { competition: { id: string; name: string }; reason: Unregistered }[]>> {
  const { rows } = await db.query<{ edition: string; id: string; name: string }>(
    `SELECT e.id edition, c.id, c.name FROM competitions.entry n JOIN competitions.edition e ON e.id = n.edition_id AND e.state = 'running' JOIN competitions.competition c ON c.id = e.competition_id
     WHERE n.team_id = $1 ORDER BY c.id`, [teamId]);
  const out = new Map<string, { competition: { id: string; name: string }; reason: Unregistered }[]>();
  for (const { edition, ...competition } of rows)
    for (const [player, reason] of (await unregisteredIn(db, [{ teamId, editionId: edition }], day)).get(teamId)!) out.set(player, [...(out.get(player) ?? []), { competition, reason }]);
  return out;
}
