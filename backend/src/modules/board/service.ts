import type { Db, Tx } from '../../platform/db.ts';
import type { Goal, Verdict } from './rules.ts';

export interface Spell { id: string; universeId: string; userId: string; clubId: string; fromDay: string; toDay: string | null; ended: 'left' | 'moved' | 'dismissed' | null }
export interface Review { spellId: string; day: string; goal: Goal; target: number; teams: number; position: number | null; confidence: number; verdict: Verdict }
export interface Offer { id: string; universeId: string; userId: string; clubId: string; reason: 'dismissed' | 'performance'; madeOn: string; expiresOn: string; state: 'open' | 'accepted' | 'declined' }

const SPELL = `id, universe_id "universeId", user_id "userId", club_id "clubId", from_day::text "fromDay", to_day::text "toDay", ended`;
const REVIEW = `spell_id "spellId", day::text, goal, target, teams, position, confidence, verdict`;
const OFFER = `id, universe_id "universeId", user_id "userId", club_id "clubId", reason, made_on::text "madeOn", expires_on::text "expiresOn", state`;

export async function openSpells(db: Db | Tx, universeId: string): Promise<Spell[]> {
  return (await db.query<Spell>(`SELECT ${SPELL} FROM board.spell WHERE universe_id = $1 AND to_day IS NULL ORDER BY club_id`, [universeId])).rows;
}
export async function spellsOf(db: Db | Tx, userId: string): Promise<Spell[]> {
  return (await db.query<Spell>(`SELECT ${SPELL} FROM board.spell WHERE user_id = $1 ORDER BY universe_id, from_day DESC, id DESC`, [userId])).rows;
}
export async function openSpell(tx: Tx, s: { universeId: string; userId: string; clubId: string; fromDay: string }): Promise<void> {
  await tx.query('INSERT INTO board.spell (universe_id, user_id, club_id, from_day) VALUES ($1,$2,$3,$4) ON CONFLICT (club_id) WHERE to_day IS NULL DO NOTHING', [s.universeId, s.userId, s.clubId, s.fromDay]);
}
export async function endSpell(tx: Tx, clubId: string, day: string, ended: 'left' | 'moved' | 'dismissed'): Promise<void> {
  await tx.query('UPDATE board.spell SET to_day = greatest(from_day, $2::date), ended = $3 WHERE club_id = $1 AND to_day IS NULL', [clubId, day, ended]);
}
/** A pessoa foi demitida deste clube há menos de um ano do mundo. */
export async function sackedFrom(db: Db | Tx, userId: string, clubId: string): Promise<boolean> {
  return (await db.query(`SELECT 1 FROM board.spell s JOIN world.universe u ON u.id = s.universe_id
    WHERE s.user_id = $1 AND s.club_id = $2 AND s.ended = 'dismissed' AND s.to_day > u.current_day - 365 LIMIT 1`, [userId, clubId])).rowCount === 1;
}
export async function reviewsOf(db: Db | Tx, spellIds: readonly string[]): Promise<Review[]> {
  return (await db.query<Review>(`SELECT ${REVIEW} FROM board.review WHERE spell_id = ANY($1::bigint[]) ORDER BY spell_id, day`, [spellIds])).rows;
}
export async function recordReview(tx: Tx, r: Review): Promise<void> {
  await tx.query(`INSERT INTO board.review (spell_id, day, goal, target, teams, position, confidence, verdict) VALUES ($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT (spell_id, day) DO NOTHING`,
    [r.spellId, r.day, r.goal, r.target, r.teams, r.position, r.confidence, r.verdict]);
}
export async function makeOffer(tx: Tx, o: { universeId: string; userId: string; clubId: string; reason: Offer['reason']; madeOn: string; expiresOn: string }): Promise<void> {
  await tx.query('INSERT INTO board.offer (universe_id, user_id, club_id, reason, made_on, expires_on) VALUES ($1,$2,$3,$4,$5,$6)', [o.universeId, o.userId, o.clubId, o.reason, o.madeOn, o.expiresOn]);
}
/** Os convites que ainda valem no dia do mundo de cada um. */
export async function offersOf(db: Db | Tx, userId: string): Promise<Offer[]> {
  return (await db.query<Offer>(`SELECT ${OFFER.replace(/(^|, )(\w)/g, '$1o.$2')} FROM board.offer o JOIN world.universe u ON u.id = o.universe_id
    WHERE o.user_id = $1 AND o.state = 'open' AND o.expires_on >= u.current_day ORDER BY o.id`, [userId])).rows;
}
export async function answerOffer(tx: Tx, offerId: string, state: 'accepted' | 'declined'): Promise<void> {
  await tx.query(`UPDATE board.offer SET state = $2 WHERE id = $1 AND state = 'open'`, [offerId, state]);
}
/** Conta apagada: o currículo e os convites vão junto. */
export async function forgetManager(tx: Tx, userId: string): Promise<void> {
  await tx.query('DELETE FROM board.offer WHERE user_id = $1', [userId]);
  await tx.query('DELETE FROM board.spell WHERE user_id = $1', [userId]);
}
