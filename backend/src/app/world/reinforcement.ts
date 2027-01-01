/**
 * A promessa de reforço. Vale até until: cumprida quando chega, de fora, alguém do nível dos titulares; quebrada quando o prazo vence sem ninguém.
 * Enquanto vale ou depois de cumprida, o atleta não cobra time melhor; quebrada, cobra por um tempo.
 */
import type { Tx } from '../../platform/db.ts';
import { UNREST } from '../../modules/squad/contract.ts';
import type { MarketPlayer } from './market-rules.ts';

export const REINFORCEMENT = { days: 240, open: 2, titulars: 11 } as const;
export type Reinforcement = 'waiting' | 'done' | 'broken';

/** O nível que o reforço precisa ter: o do último titular, sem contar quem pediu. */
export function reinforcementBar(squad: readonly MarketPlayer[], playerId: string): number {
  const levels = squad.filter((p) => p.category === 'men_first' && p.id !== playerId).map((p) => p.level).sort((a, b) => b - a);
  return levels[Math.min(levels.length, REINFORCEMENT.titulars) - 1] ?? 0;
}

export async function reinforcementsOf(tx: Tx, clubId: string, day: string, squad: readonly MarketPlayer[]): Promise<Map<string, Reinforcement>> {
  const out = new Map<string, Reinforcement>();
  const { rows } = await tx.query<{ playerId: string; madeOn: string; until: string; bar: number }>(
    `SELECT DISTINCT ON (player_id) player_id "playerId", made_on::text "madeOn", until::text "until", bar FROM squad.signing_promise
     WHERE club_id = $1 AND made_on <= $2::date ORDER BY player_id, made_on DESC`, [clubId, day]);
  for (const r of rows) {
    // Quem chegou de fora depois da promessa, e antes do prazo.
    const arrived = new Set((await tx.query<{ p: string }>(
      `SELECT c.player_id p FROM contracts.contract c WHERE c.club_id = $1 AND lower(c.period) > $2::date AND lower(c.period) <= LEAST($3::date, $4::date)
         AND NOT EXISTS (SELECT 1 FROM contracts.contract o WHERE o.club_id = $1 AND o.player_id = c.player_id AND lower(o.period) <= $2::date)`,
      [clubId, r.madeOn, r.until, day])).rows.map((x) => x.p));
    if (squad.some((p) => arrived.has(p.id) && p.level >= r.bar)) out.set(r.playerId, 'done');
    else if (r.until >= day) out.set(r.playerId, 'waiting');
    else if (Date.parse(day) - Date.parse(r.until) < UNREST.play.brokenDays * 86_400_000) out.set(r.playerId, 'broken');
  }
  return out;
}

export const promiseSigning = (tx: Tx, p: { universeId: string; clubId: string; playerId: string; on: string; until: string; bar: number }) => tx.query(
  'INSERT INTO squad.signing_promise (universe_id, club_id, player_id, made_on, until, bar) VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT DO NOTHING',
  [p.universeId, p.clubId, p.playerId, p.on, p.until, p.bar]);
