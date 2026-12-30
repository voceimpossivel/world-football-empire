import type { Db, Tx } from '../platform/db.ts';
import { audit } from '../platform/audit.ts';
import { AppError } from '../platform/errors.ts';
import { clubHeads } from '../modules/clubs/contract.ts';
import { balance, recoveries } from '../modules/finance/contract.ts';
import { clubStaff, permissionsOf } from '../modules/permissions/contract.ts';
import { CREW_EFFECT, crewOf, endCrew, hireCrew, JOBS, type CrewTerm, type Job } from '../modules/staff/contract.ts';
import { manage } from './posts.ts';
import { mustSee, snapshot } from './reads.ts';
import { crewCandidates } from './world/crew.ts';
import { crewWages } from './world/finance.ts';

/** Comissão técnica: gente inventada, contratada por mês. Quem trabalha no clube vê; quem gere cargos contrata e encerra. */
const next = (day: string): string => new Date(Date.parse(`${day}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
const view = ({ clubId: _, ...t }: CrewTerm) => t;
async function market(tx: Tx, universeId: string, clubId: string, day: string) {
  const u = (await tx.query<{ id: string; seed: string }>('SELECT id, seed::text FROM world.universe WHERE id = $1', [universeId])).rows[0]!;
  return { people: await crewCandidates(tx, u, clubId, day), wages: await crewWages(tx, universeId, clubId, day) };
}

export const clubCrew = (db: Db, userId: string, clubId: string) => snapshot(db, async (tx) => {
  const c = (await clubHeads(tx, [clubId]))[0];
  if (!c) throw new AppError('club_not_found');
  await mustSee(tx, userId, c.universeId, 'club_not_found');
  if (!(await clubStaff(tx, clubId)).some((m) => m.userId === userId)) throw new AppError('forbidden');
  const terms = await crewOf(tx, clubId, c.currentDay), { people, wages } = await market(tx, c.universeId, clubId, c.currentDay);
  return {
    canManage: (await permissionsOf(tx, userId, clubId)).includes('roles.manage'),
    jobs: JOBS.map((job) => ({
      job, terms: terms.filter((t) => t.job === job).map((t) => ({ ...view(t), effect: CREW_EFFECT[job](t.level) })),
      candidates: people[job].map((p) => ({ ...p, effect: CREW_EFFECT[job](p.level), wageCentsMonth: String(wages[p.level]) })),
    })),
  };
});

/** Começa amanhã ou, se alguém já tem data para sair, no dia seguinte a ela. Repetir devolve o mesmo. wageCentsMonth é o salário que a pessoa leu. */
export const hireMember = (db: Db, userId: string, clubId: string, p: { job: Job; name: string; wageCentsMonth: string }) => manage(db, userId, clubId, async (tx, universeId, day) => {
  const terms = (await crewOf(tx, clubId, day)).filter((t) => t.job === p.job), open = terms.find((t) => t.endsOn === null);
  if (open?.name === p.name) return { term: view(open), replayed: true };
  if (open) throw new AppError('post_taken');
  const { people, wages } = await market(tx, universeId, clubId, day), who = people[p.job].find((x) => x.name === p.name);
  if (!who) throw new AppError('candidate_gone');
  const wage = wages[who.level];
  if (wage !== BigInt(p.wageCentsMonth)) throw new AppError('version_conflict', [`wage:${wage}`]);
  if ((await recoveries(tx, [clubId], { open: true })).length) throw new AppError('insufficient_funds', ['debt_agreement']);
  if ((await balance(tx, clubId, 'cash')) < wage) throw new AppError('insufficient_funds');
  const startsOn = next(terms.at(-1)?.endsOn ?? day);
  const term = await hireCrew(tx, { universeId, clubId, job: p.job, name: who.name, level: who.level, startsOn, wageCentsMonth: wage });
  await audit(tx, userId, 'staff.hire', `club:${clubId}`, { job: p.job, name: who.name, level: who.level, startsOn, wageCentsMonth: String(wage) });
  return { term: view(term), replayed: false };
});

/** Sai no fim do mês, já pago por inteiro. Repetir devolve o mesmo fim. */
export const endMember = (db: Db, userId: string, clubId: string, termId: string) => manage(db, userId, clubId, async (tx, _, day) => {
  const ended = await endCrew(tx, clubId, day, termId), term = (await crewOf(tx, clubId, day)).find((t) => t.id === termId);
  if (!term) throw new AppError('post_not_found');
  if (ended) await audit(tx, userId, 'staff.end_hire', `club:${clubId}`, { job: term.job, name: term.name, endsOn: term.endsOn });
  return { term: view(term), replayed: !ended };
});
