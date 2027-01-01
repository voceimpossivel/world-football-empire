import { inTx, type Db, type Tx } from '../platform/db.ts';
import { audit } from '../platform/audit.ts';
import { AppError } from '../platform/errors.ts';
import { BOARD } from '../modules/board/contract.ts';
import { answerOffer, offersOf, reviewsOf, spellsOf, openSpells } from '../modules/board/contract.ts';
import { clubControl, clubHeads } from '../modules/clubs/contract.ts';
import { lockUser } from '../modules/identity/contract.ts';
import { lockClubRoles, permissionsOf, rolesInUniverse, seesUniverse } from '../modules/permissions/contract.ts';
import { release, take } from './claims.ts';
import { mustSee, snapshot } from './reads.ts';
import { standingOf } from './world/board.ts';

const today = async (tx: Tx, universeId: string): Promise<string> => (await tx.query<{ d: string }>('SELECT current_day::text d FROM world.universe WHERE id = $1', [universeId])).rows[0]!.d;

/** A diretoria de um clube de pessoa: a meta, a confiança de hoje e as reuniões. Só para quem tem cargo nele. */
export const clubBoard = (db: Db, userId: string, clubId: string) => snapshot(db, async (tx) => {
  const c = (await clubHeads(tx, [clubId]))[0];
  if (!c) throw new AppError('club_not_found');
  await mustSee(tx, userId, c.universeId, 'club_not_found');
  if (!(await permissionsOf(tx, userId, clubId)).includes('squad.view')) throw new AppError('forbidden');
  const day = await today(tx, c.universeId), spell = (await openSpells(tx, c.universeId)).find((s) => s.clubId === clubId);
  const reviews = spell ? (await reviewsOf(tx, [spell.id])).map(({ spellId: _, ...r }) => r).reverse() : [];
  return { clubId, currentDay: day, canLose: BOARD.dismissals, verdict: reviews[0]?.verdict ?? 'ok', standing: await standingOf(tx, clubId, day), reviews: reviews.slice(0, 12) };
});

/** O currículo e os convites da própria pessoa, em todos os mundos que ela ainda vê. */
export const career = (db: Db, userId: string) => snapshot(db, async (tx) => {
  const seen = new Map<string, boolean>();
  const visible = async (u: string): Promise<boolean> => seen.get(u) ?? seen.set(u, await seesUniverse(tx, userId, u)).get(u)!;
  const spells = [], offers = [];
  const mine = await spellsOf(tx, userId), asked = await offersOf(tx, userId);
  const heads = new Map((await clubHeads(tx, [...new Set([...mine, ...asked].map((x) => x.clubId))])).map((c) => [c.id, c]));
  const strength = new Map((await tx.query<{ id: string; reputation: number }>('SELECT id, reputation FROM clubs.club WHERE id = ANY($1::bigint[])', [[...heads.keys()]])).rows.map((r) => [r.id, r.reputation]));
  const club = (id: string) => ({ id, name: heads.get(id)!.name, reputation: strength.get(id)! });
  for (const s of mine) {
    if (!(await visible(s.universeId))) continue;
    const record = (await tx.query<{ won: number; drawn: number; lost: number }>(
      `SELECT count(*) FILTER (WHERE g > 0)::int won, count(*) FILTER (WHERE g = 0)::int drawn, count(*) FILTER (WHERE g < 0)::int lost FROM (
         SELECT CASE f.home_team_id WHEN t.id THEN m.home_score - m.away_score ELSE m.away_score - m.home_score END g
         FROM clubs.team t JOIN calendar.team_day d ON d.team_id = t.id JOIN calendar.fixture f ON f.id = d.fixture_id
         JOIN matches.match m ON m.fixture_id = f.id AND m.status = 'completed' AND m.home_score IS NOT NULL
         WHERE t.club_id = $1 AND t.category = 'men_first' AND d.world_day >= $2 AND ($3::date IS NULL OR d.world_day <= $3)) x`, [s.clubId, s.fromDay, s.toDay])).rows[0]!;
    // A taça é de quem estava no cargo no dia do último jogo da edição.
    const titles = (await tx.query<{ editionId: string; name: string; season: string }>(
      `SELECT e.id::text "editionId", k.name, e.season FROM clubs.team t JOIN competitions.edition e ON e.champion_team_id = t.id AND e.state = 'finished' JOIN competitions.competition k ON k.id = e.competition_id
       CROSS JOIN LATERAL (SELECT max(f.world_day) AS last FROM calendar.fixture f WHERE f.edition_id = e.id) x
       WHERE t.club_id = $1 AND t.category = 'men_first' AND x.last >= $2 AND ($3::date IS NULL OR x.last <= $3) ORDER BY x.last, e.id`, [s.clubId, s.fromDay, s.toDay])).rows;
    spells.push({ universeId: s.universeId, club: club(s.clubId), from: s.fromDay, to: s.toDay, ended: s.ended, ...record, titles });
  }
  for (const o of asked) {
    if (!(await visible(o.universeId))) continue;
    offers.push({ id: o.id, universeId: o.universeId, club: club(o.clubId), reason: o.reason, madeOn: o.madeOn, expiresOn: o.expiresOn });
  }
  return { spells, offers };
});

/** Aceitar troca de clube na hora, sem a espera de quem larga por conta própria. Recusar só apaga o convite. */
export function answerJob(db: Db, userId: string, offerId: string, accept: boolean): Promise<{ accepted: boolean; clubId: string | null }> {
  return inTx(db, async (tx) => {
    await lockUser(tx, userId);
    const offer = (await offersOf(tx, userId)).find((o) => o.id === offerId);
    if (!offer || !(await seesUniverse(tx, userId, offer.universeId))) throw new AppError('job_offer_not_found');
    if (!accept) { await answerOffer(tx, offer.id, 'declined'); return { accepted: false, clubId: null }; }
    const current = (await rolesInUniverse(tx, userId, offer.universeId)).filter((r) => r.role === 'owner').map((r) => r.clubId);
    // Sempre na mesma ordem: dois pedidos cruzados não se travam.
    for (const id of [...current, offer.clubId].sort((a, b) => Number(a) - Number(b))) await lockClubRoles(tx, id, 'change');
    if ((await clubControl(tx, offer.clubId))?.control !== 'ai') throw new AppError('club_taken');
    for (const id of current) await release(tx, userId, id, 'moved');
    if ((await rolesInUniverse(tx, userId, offer.universeId)).length) throw new AppError('already_has_club');
    await take(tx, userId, offer.universeId, offer.clubId);
    await answerOffer(tx, offer.id, 'accepted');
    // Os outros convites daquele mundo perdem o sentido.
    for (const o of await offersOf(tx, userId)) if (o.universeId === offer.universeId) await answerOffer(tx, o.id, 'declined');
    await audit(tx, userId, 'board.accept_offer', `club:${offer.clubId}`, { universeId: offer.universeId });
    return { accepted: true, clubId: offer.clubId };
  });
}
