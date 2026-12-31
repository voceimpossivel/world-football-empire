// Entre amigos, à mão, o dia espera a partida ao vivo acabar. Se quem a pediu saiu do jogo e ninguém a assiste, não há o que esperar.
import type { Db } from '../platform/db.ts';
import { seenWithin } from '../modules/multiplayer/contract.ts';
import { concludeNow } from '../modules/matches/contract.ts';

/** Depois do apito, o tempo de abrir a tela. */
const AFTER_KICKOFF = '30 seconds';
/** Fora há tanto tempo, saiu: uma tela apagada por um instante não perde o jogo. */
const GONE = '120 seconds';

export async function concludeUnwatched(db: Db, live: { running: ReadonlyMap<string, { watchers: number }> }): Promise<number> {
  const { rows } = await db.query<{ id: string; owners: string[] }>(
    `SELECT m.id, array_agg(r.user_id::text) owners FROM matches.match m
     JOIN matches.kickoff k ON k.match_id = m.id AND k.kickoff_at <= clock_timestamp() - $1::interval
     JOIN calendar.fixture f ON f.id = m.fixture_id
     JOIN permissions.private_world w ON w.universe_id = f.universe_id AND w.closed_at IS NULL AND w.mode = 'shared'
     JOIN clubs.team t ON t.id IN (f.home_team_id, f.away_team_id)
     JOIN permissions.club_role r ON r.club_id = t.club_id AND r.role = 'owner'
     WHERE m.status = 'live' AND NOT EXISTS (SELECT 1 FROM world.pace p WHERE p.universe_id = f.universe_id AND NOT p.by_hand)
     GROUP BY m.id ORDER BY m.id`, [AFTER_KICKOFF]);
  let done = 0;
  for (const m of rows) {
    if ((live.running.get(m.id)?.watchers ?? 0) > 0 || (await seenWithin(db, m.owners, GONE)).size) continue;
    await concludeNow(db, m.id);
    done++;
  }
  return done;
}
