import type { Tx } from '../../platform/db.ts';
import { autumnCountries } from './europe-season.ts';

export type LeftReason = 'contract_end' | 'sold' | 'released' | 'retired' | 'loaned' | 'loan_end';
export type ArrivedReason = 'bought' | 'free' | 'loan' | 'loan_return' | 'promoted';
export interface Move<R> { playerId: string; name: string; position: string; category: string; reason: R; otherClub: { clubId: string; name: string } | null; day: string }

/**
 * Quem saiu e quem chegou, do começo da temporada até hoje, com o que a virada do ano decidiu.
 * Sair e voltar aparecem como dois fatos. A base conta: promovido é quem subiu de categoria, veio da peneira ou da nova geração.
 */
export async function seasonMoves(tx: Tx, universeId: string, clubId: string, season: string, today: string): Promise<{ left: Move<LeftReason>[]; arrived: Move<ArrivedReason>[] }> {
  const country = (await tx.query<{ id: string }>('SELECT country_id id FROM clubs.club WHERE id = $1', [clubId])).rows[0]!.id;
  const from = (await autumnCountries(tx, universeId)).has(country) ? `${Number(season) - 1}-07-01` : `${season}-01-01`;
  const { rows } = await tx.query<Move<string> & { way: 'left' | 'arrived'; otherId: string | null; otherName: string | null }>(
    `WITH moves (way, player_id, category, reason, other, day) AS (
       SELECT 'left', player_id, from_category, 'sold', to_club_id, completed_on FROM transfers.transfer WHERE from_club_id = $1
       UNION ALL SELECT 'arrived', player_id, to_category, 'bought', from_club_id, completed_on FROM transfers.transfer WHERE to_club_id = $1
       UNION ALL SELECT 'left', player_id, category, 'released', NULL, released_on FROM contracts.release WHERE club_id = $1
       UNION ALL SELECT 'left', player_id, from_category, CASE kind WHEN 'retired' THEN 'retired' WHEN 'released' THEN 'released' ELSE 'contract_end' END, NULL, decided_on
         FROM contracts.season_decision WHERE club_id = $1 AND kind IN ('not_renewed', 'released', 'retired')
       UNION ALL SELECT 'arrived', player_id, to_category, CASE kind WHEN 'signed' THEN 'free' ELSE 'promoted' END, NULL, decided_on
         FROM contracts.season_decision WHERE club_id = $1 AND kind IN ('signed', 'recruited', 'promoted')
       UNION ALL SELECT 'arrived', player_id, category, 'free', NULL, made_on FROM contracts.offer WHERE club_id = $1 AND kind = 'free_agent' AND outcome = 'accepted'
       UNION ALL SELECT 'arrived', n.player_id, s.category, 'promoted', NULL, n.signed_on FROM academy.tryout_candidate n JOIN academy.tryout t ON t.id = n.tryout_id AND t.club_id = $1
         JOIN LATERAL (SELECT y.category FROM academy.squad_member m JOIN clubs.team y ON y.id = m.team_id WHERE m.player_id = n.player_id AND y.club_id = t.club_id ORDER BY lower(m.period) LIMIT 1) s ON true
       UNION ALL SELECT 'left', player_id, owner_category, 'loaned', host_club_id, starts_on FROM transfers.loan WHERE owner_club_id = $1
       UNION ALL SELECT 'arrived', player_id, owner_category, 'loan_return', host_club_id, coalesce(recalled_on, ends_on) FROM transfers.loan WHERE owner_club_id = $1
       UNION ALL SELECT 'arrived', player_id, host_category, 'loan', owner_club_id, starts_on FROM transfers.loan WHERE host_club_id = $1
       UNION ALL SELECT 'left', player_id, host_category, 'loan_end', owner_club_id, coalesce(recalled_on, ends_on) FROM transfers.loan WHERE host_club_id = $1)
     SELECT x.way, p.id "playerId", p.full_name name, p.position, x.category, x.reason, k.id "otherId", k.name "otherName", x.day::text "day"
     FROM moves x JOIN players.player p ON p.id = x.player_id LEFT JOIN clubs.club k ON k.id = x.other
     WHERE x.day BETWEEN $2 AND $3 ORDER BY x.day, p.full_name, p.id`, [clubId, from, today]);
  const of = <R>(way: 'left' | 'arrived') => rows.filter((r) => r.way === way).map(({ way: _, otherId, otherName, reason, ...m }) => ({ ...m, reason: reason as R, otherClub: otherId === null ? null : { clubId: otherId, name: otherName! } }));
  return { left: of<LeftReason>('left'), arrived: of<ArrivedReason>('arrived') };
}
