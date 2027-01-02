// O que merece tocar o celular de quem está fora do jogo: algo que espera uma resposta só dessa pessoa.
import type { Db } from '../platform/db.ts';
import { statusOf } from '../modules/multiplayer/contract.ts';
import { subscribedUsers, tell, type Post } from '../modules/notifications/contract.ts';

export async function notifyAway(db: Db, send?: Post): Promise<number> {
  const users = await subscribedUsers(db);
  if (!users.length) return 0;
  const on = await statusOf(db, users);
  const { rows } = await db.query<{ user: string; key: string }>(
    `WITH c AS (SELECT DISTINCT user_id, universe_id, club_id FROM permissions.club_role WHERE user_id = ANY($1::bigint[]) AND role = 'owner')
     SELECT c.user_id "user", 'offer:' || n.id || ':' || n.version key FROM c JOIN transfers.negotiation n ON n.universe_id = c.universe_id AND n.state = 'open'
       AND (n.awaiting = 'seller' AND n.seller_club_id = c.club_id OR n.awaiting = 'buyer' AND n.buyer_club_id = c.club_id)
     -- Resposta do computador que saiu depois e encerrou a conversa; a contraproposta já entra acima.
     UNION ALL SELECT c.user_id, 'answer:' || n.id || ':' || n.version FROM c JOIN transfers.negotiation n ON n.universe_id = c.universe_id AND n.buyer_club_id = c.club_id AND n.state IN ('completed', 'rejected', 'cancelled')
       JOIN transfers.pending_reply p ON p.negotiation_id = n.id AND p.version < n.version JOIN world.universe u ON u.id = c.universe_id WHERE n.closed_on >= u.current_day - 1
     UNION ALL SELECT c.user_id, 'loan:' || r.id FROM c JOIN transfers.loan_request r ON r.universe_id = c.universe_id AND r.owner_club_id = c.club_id
       JOIN world.universe u ON u.id = c.universe_id WHERE r.declined_on IS NULL AND r.valid_until >= u.current_day AND r.asked_on >= u.current_day - 14
     UNION ALL SELECT c.user_id, 'rent:' || d.club_id || ':' || d.offer_permille || ':' || d.answer_by FROM c JOIN infrastructure.rent_deal d ON d.universe_id = c.universe_id AND d.accepted IS NULL AND d.offer_by <> c.club_id
       JOIN infrastructure.home h ON h.club_id = d.club_id AND h.stadium_id = d.stadium_id AND h.tenure = 'tenant' JOIN world.universe u ON u.id = c.universe_id
       WHERE d.answer_by >= u.current_day AND (d.club_id = c.club_id OR EXISTS (SELECT 1 FROM infrastructure.home k WHERE k.stadium_id = d.stadium_id AND k.club_id = c.club_id AND k.tenure <> 'tenant'))
     UNION ALL SELECT c.user_id, 'watch:' || w.id FROM c JOIN transfers.watch_change w ON w.universe_id = c.universe_id AND w.club_id = c.club_id
       JOIN world.universe u ON u.id = c.universe_id WHERE w.day >= u.current_day - 1
     -- Quem voltou hoje e encontra dias andados sem ela: um aviso por dia, sem conteúdo.
     UNION ALL SELECT m.user_id, 'missed:' || m.universe_id || ':' || u.current_day FROM permissions.world_member m
       JOIN permissions.private_world w ON w.universe_id = m.universe_id AND w.closed_at IS NULL JOIN world.universe u ON u.id = m.universe_id
       WHERE m.user_id = ANY($1::bigint[]) AND NOT m.absent AND m.missed_from IS NOT NULL AND m.missed_from < u.current_day AND m.answered_at > now() - interval '1 day'
     -- Mundo à mão em que um amigo já pediu para andar e só falta a pessoa.
     UNION ALL SELECT m.user_id, 'turn:' || m.universe_id || ':' || u.current_day FROM permissions.world_member m
       JOIN permissions.private_world w ON w.universe_id = m.universe_id AND w.closed_at IS NULL JOIN world.universe u ON u.id = m.universe_id
       WHERE m.user_id = ANY($1::bigint[]) AND NOT m.absent AND coalesce(m.ready_until <= u.current_day, true)
         AND EXISTS (SELECT 1 FROM c WHERE c.user_id = m.user_id AND c.universe_id = m.universe_id)
         AND NOT EXISTS (SELECT 1 FROM world.pace p WHERE p.universe_id = m.universe_id AND NOT p.by_hand)
         AND EXISTS (SELECT 1 FROM permissions.world_member o WHERE o.universe_id = m.universe_id AND o.user_id <> m.user_id AND o.ready_until > u.current_day)`, [users]);
  const pending = new Map<string, string[]>();
  for (const r of rows) if (!on.has(r.user)) pending.set(r.user, [...(pending.get(r.user) ?? []), r.key]);
  let sent = 0;
  for (const [user, keys] of pending) if (await tell(db, user, keys, send)) sent++;
  return sent;
}
