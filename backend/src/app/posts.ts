import { inShortTx, type Db, type Tx } from '../platform/db.ts';
import { audit } from '../platform/audit.ts';
import { AppError } from '../platform/errors.ts';
import { clubControl, clubHeads } from '../modules/clubs/contract.ts';
import { balance, recoveries } from '../modules/finance/contract.ts';
import { clubStaff, lockClubRoles, permissionsOf } from '../modules/permissions/contract.ts';
import { appointTerm, busyPeople, endTerms, idolsOf, POST_EFFECT, POSTS, termsOf, type Post, type Term } from '../modules/staff/contract.ts';
import { lockUniverse } from '../modules/world/contract.ts';
import { mustSee, snapshot } from './reads.ts';
import { postWages } from './world/finance.ts';

/** Ídolos em cargos do clube. É ficção do jogo: a tela que mostrar isto precisa dizer que a pessoa real não ocupa o cargo. */
const next = (day: string): string => new Date(Date.parse(`${day}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
const hasYouth = async (tx: Tx, clubId: string): Promise<boolean> => (await tx.query(`SELECT 1 FROM clubs.team WHERE club_id = $1 AND category <> 'men_first' AND closed_on IS NULL LIMIT 1`, [clubId])).rowCount! > 0;
const view = ({ clubId: _, ...t }: Term) => t;

/** Quem trabalha no clube vê; quem gere cargos também escolhe. */
export const clubPosts = (db: Db, userId: string, clubId: string) => snapshot(db, async (tx) => {
  const c = (await clubHeads(tx, [clubId]))[0];
  if (!c) throw new AppError('club_not_found');
  await mustSee(tx, userId, c.universeId, 'club_not_found');
  if (!(await clubStaff(tx, clubId)).some((m) => m.userId === userId)) throw new AppError('forbidden');
  const wages = await postWages(tx, c.universeId, clubId, c.currentDay), terms = await termsOf(tx, clubId, c.currentDay);
  const youth = await hasYouth(tx, clubId);
  const living = (await idolsOf(tx, clubId)).filter((i) => !i.deceased), busy = await busyPeople(tx, c.universeId, living.map((i) => i.name), c.currentDay);
  return {
    canManage: (await permissionsOf(tx, userId, clubId)).includes('roles.manage'),
    posts: POSTS.filter((post) => post !== 'youth_coordinator' || youth).map((post) => ({ post, effect: POST_EFFECT[post], wageCentsMonth: String(wages[post]), terms: terms.filter((t) => t.post === post).map(view) })),
    candidates: living.map((i) => ({ idolId: i.id, name: i.name, line: i.line, busy: busy.has(i.name), busyUntil: busy.get(i.name) ?? null })),
  };
});

export async function manage<T>(db: Db, userId: string, clubId: string, work: (tx: Tx, universeId: string, day: string) => Promise<T>): Promise<T> {
  return inShortTx(db, async (tx) => {
    // Como nos contratos: os cargos do clube e depois o universo, para decidir antes ou depois do fechamento do dia, nunca no meio.
    await lockClubRoles(tx, clubId, 'use');
    const c = await clubControl(tx, clubId);
    if (!c) throw new AppError('club_not_found');
    await mustSee(tx, userId, c.universeId, 'club_not_found');
    if (!(await permissionsOf(tx, userId, clubId)).includes('roles.manage')) throw new AppError('forbidden');
    return work(tx, c.universeId, (await lockUniverse(tx, c.universeId)).day);
  });
}

/** Começa amanhã ou, se o cargo já tem data para vagar, no dia seguinte a ela. Repetir devolve o mesmo. wageCentsMonth é o salário que a pessoa leu. */
export const appointIdol = (db: Db, userId: string, clubId: string, p: { post: Post; idolId: string; wageCentsMonth: string }) => manage(db, userId, clubId, async (tx, universeId, day) => {
  if (p.post === 'youth_coordinator' && !(await hasYouth(tx, clubId))) throw new AppError('team_not_found');
  const terms = (await termsOf(tx, clubId, day)).filter((t) => t.post === p.post), open = terms.find((t) => t.endsOn === null);
  if (open?.idolId === p.idolId) return { term: view(open), replayed: true };
  if (open) throw new AppError('post_taken');
  const idol = (await idolsOf(tx, clubId)).find((i) => i.id === p.idolId);
  if (!idol) throw new AppError('idol_not_found');
  if (idol.deceased) throw new AppError('idol_unavailable', ['deceased']);
  const freeOn = terms.at(-1)?.endsOn, startsOn = next(freeOn ?? day);
  if ((await busyPeople(tx, universeId, [idol.name], startsOn)).size) throw new AppError('idol_unavailable', ['other_post']);
  const wage = (await postWages(tx, universeId, clubId, day))[p.post];
  if (wage !== BigInt(p.wageCentsMonth)) throw new AppError('version_conflict', [`wage:${wage}`]);
  if ((await recoveries(tx, [clubId], { open: true })).length) throw new AppError('insufficient_funds', ['debt_agreement']);
  if ((await balance(tx, clubId, 'cash')) < wage) throw new AppError('insufficient_funds');
  const term = await appointTerm(tx, { universeId, clubId, idolId: idol.id, post: p.post, startsOn, wageCentsMonth: wage });
  await audit(tx, userId, 'staff.appoint', `club:${clubId}`, { post: p.post, idolId: idol.id, startsOn, wageCentsMonth: String(wage) });
  return { term: view(term), replayed: false };
});

/** O cargo acaba no fim do mês, já pago por inteiro. Repetir devolve o mesmo fim. */
export const endPost = (db: Db, userId: string, clubId: string, termId: string) => manage(db, userId, clubId, async (tx, _, day) => {
  const ended = await endTerms(tx, clubId, day, termId), term = (await termsOf(tx, clubId, day)).find((t) => t.id === termId);
  if (!term) throw new AppError('post_not_found');
  if (ended) await audit(tx, userId, 'staff.end_post', `club:${clubId}`, { post: term.post, idolId: term.idolId, endsOn: term.endsOn });
  return { term: view(term), replayed: !ended };
});
