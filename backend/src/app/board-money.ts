import type { Tx } from '../platform/db.ts';
import { sponsorFactorOf, type Verdict } from '../modules/board/rules.ts';

/** Fração do patrocínio do clube pela última reunião da diretoria de uma pessoa; clube sem pessoa fica em 1. */
export async function boardSponsorFactor(tx: Tx, clubId: string, day: string): Promise<number> {
  const last = await tx.query<{ verdict: Verdict }>(
    `SELECT r.verdict FROM board.review r JOIN board.spell s ON s.id = r.spell_id
     WHERE s.club_id = $1 AND s.to_day IS NULL AND r.day <= $2::date ORDER BY r.day DESC LIMIT 1`, [clubId, day]);
  return sponsorFactorOf(last.rows[0]?.verdict ?? null);
}
