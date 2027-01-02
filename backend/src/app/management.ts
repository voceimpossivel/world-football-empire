import { inShortTx, inTx, type Db, type Tx } from '../platform/db.ts';
import { AppError } from '../platform/errors.ts';
import { audit } from '../platform/audit.ts';
import { teamHead, teamHeads, type TeamHead } from '../modules/clubs/contract.ts';
import { lockClubRoles, permissionsOf } from '../modules/permissions/contract.ts';
import { conditionsOf, plansOn, setTrainingPlan, squadOn, squadsOn, type Focus } from '../modules/academy/contract.ts';
import { conductOf, type Regulation } from '../modules/competitions/contract.ts';
import { candidates, limitForeigners, pickLineup } from './world/lineup.ts';
import { benchedByClub } from './world/unrest.ts';
import { unregisteredNext } from './world/registration.ts';
import { suspendedNext } from '../modules/discipline/contract.ts';
import { injuriesOn } from '../modules/medical/contract.ts';
import { employersOn } from '../modules/contracts/contract.ts';
import { paceOf } from '../modules/world/contract.ts';
import { traitsOf, type PlayerTraits } from '../modules/players/contract.ts';
import { handlesOf } from '../modules/identity/contract.ts';
import { openingOrders, helpers, preferredLineups, saveHelper, savePreferred, type LineupOrders } from '../modules/matches/contract.ts';
import { mustSee, snapshot } from './reads.ts';

/** Vagas dos titulares no 4-4-2, na ordem em que o motor recebe o elenco. Em outra formação cada um fica do seu lado: no 4-3-3 o primeiro atacante joga de meia; no 3-5-2 o lateral-esquerdo fecha a zaga e o ponta-direita vai por dentro. */
export const SLOTS = ['GK', 'RB', 'CB', 'CB', 'LB', 'RW', 'CM', 'CM', 'LW', 'ST', 'ST'] as const;
export const PROBLEMS = ['retired', 'not_in_squad', 'no_contract', 'wrong_gender', 'over_age', 'injured', 'suspended', 'unregistered', 'not_goalkeeper', 'goalkeeper_outfield'] as const;
export type Problem = (typeof PROBLEMS)[number];

type Action = 'lineup.edit' | 'training.edit';
/** Vale para a equipe inteira ou, no papel de base, só para categorias com limite de idade. */
const mayEdit = (can: string[], team: TeamHead, action: Action): boolean =>
  can.includes(action) || (team.maxAge !== null && can.includes(`${action}_youth`));

export async function readable(tx: Tx, userId: string, teamId: string, action: Action): Promise<{ team: TeamHead; canEdit: boolean }> {
  const team = await teamHead(tx, teamId);
  if (!team) throw new AppError('team_not_found');
  await mustSee(tx, userId, team.universeId, 'team_not_found');
  const can = await permissionsOf(tx, userId, team.clubId);
  if (!can.includes('squad.view')) throw new AppError('forbidden');
  return { team, canEdit: mayEdit(can, team, action) };
}
export async function editable(tx: Tx, userId: string, teamId: string, action: Action): Promise<TeamHead> {
  const team = await teamHead(tx, teamId);
  if (!team) throw new AppError('team_not_found');
  await mustSee(tx, userId, team.universeId, 'team_not_found');
  await lockClubRoles(tx, team.clubId, 'use');
  if (!mayEdit(await permissionsOf(tx, userId, team.clubId), team, action)) throw new AppError('forbidden');
  return team;
}

/** Por que um atleta não pode ocupar a vaga no dia; nulo se pode. slot de 11 em diante é banco. */
type Check = (team: TeamHead, playerId: string, slot: number) => Problem | null;
async function checker(tx: Tx, teamIds: readonly string[], playerIds: readonly string[], day: string): Promise<{ check: Check; traits: Map<string, PlayerTraits> }> {
  const traits = await traitsOf(tx, playerIds), squads = await squadsOn(tx, teamIds, day), employers = await employersOn(tx, playerIds, day), injured = await injuriesOn(tx, playerIds, day), suspended = await suspendedNext(tx, teamIds, day), unregistered = await unregisteredNext(tx, teamIds, day);
  const year = Number(day.slice(0, 4));
  const check: Check = (team, id, slot) => {
    const p = traits.get(id);
    if (!p || !squads.get(team.id)?.has(id)) return p?.retiredOn && p.retiredOn <= day ? 'retired' : 'not_in_squad';
    if (p.retiredOn && p.retiredOn <= day) return 'retired';
    if (employers.get(id) !== team.clubId) return 'no_contract';
    if (p.gender !== team.gender) return 'wrong_gender';
    if (team.maxAge !== null && year - p.birthYear > team.maxAge) return 'over_age'; // pelo ano de nascimento, como em matches.check_lineup
    if (injured.has(id)) return 'injured';
    if (suspended.get(team.id)?.has(id)) return 'suspended'; // só no campeonato do próximo jogo da equipe
    if (unregistered.get(team.id)?.has(id)) return 'unregistered'; // idem
    if (slot === 0 && p.position !== 'GK') return 'not_goalkeeper';
    if (slot > 0 && slot < SLOTS.length && p.position === 'GK') return 'goalkeeper_outfield';
    return null;
  };
  return { check, traits };
}

const NO_ORDERS: LineupOrders = { formation: null, line: null, width: null, intensity: null };

async function lineupView(tx: Tx, team: TeamHead, canEdit: boolean) {
  const head = { teamId: team.id, clubId: team.clubId, category: team.category, currentDay: team.currentDay, canEdit, deadline: (await paceOf(tx, [team.universeId])).get(team.universeId)?.lineups ?? null, autoSubs: true, keep: [] as string[] };
  const saved = (await preferredLineups(tx, [team.id]))[0], help = (await helpers(tx, [team.id]))(team.id);
  head.autoSubs = help.auto; head.keep = [...help.keep];
  if (!saved) return { ...head, version: 0, starters: [], bench: [], orders: NO_ORDERS, updatedAt: null, updatedBy: null };
  const { check, traits } = await checker(tx, [team.id], saved.playerIds, team.currentDay);
  const all = saved.playerIds.map((playerId, i) => ({ playerId, name: traits.get(playerId)!.name, problem: check(team, playerId, i) }));
  return {
    ...head, version: saved.version, starters: SLOTS.map((position, i) => ({ position, ...all[i]! })), bench: all.slice(SLOTS.length), orders: saved.orders,
    updatedAt: saved.updatedAt, updatedBy: (await handlesOf(tx, [saved.updatedBy])).get(saved.updatedBy) ?? null,
  };
}

export const getLineup = (db: Db, userId: string, teamId: string) => snapshot(db, async (tx) => {
  const { team, canEdit } = await readable(tx, userId, teamId, 'lineup.edit');
  return lineupView(tx, team, canEdit);
});

/** Reservas que cabem na escalação salva (NewLineup). */
const SAVED_BENCH = 7;
/** A mesma conta do relógio do mundo para quem não salvou nada, no regulamento do próximo jogo. Não chama atletas de outras equipes do clube. */
export const suggestedLineup = (db: Db, userId: string, teamId: string) => snapshot(db, async (tx) => {
  const { team } = await readable(tx, userId, teamId, 'lineup.edit'), day = team.currentDay;
  const next = (await tx.query<{ body: Regulation | null }>(
    `SELECT g.body FROM calendar.fixture f LEFT JOIN competitions.edition e ON e.id = f.edition_id LEFT JOIN competitions.regulation g ON g.id = e.regulation_id
     WHERE (f.home_team_id = $1 OR f.away_team_id = $1) AND f.world_day >= $2 ORDER BY f.world_day, f.id LIMIT 1`, [teamId, day])).rows[0];
  const conduct = conductOf(next?.body ?? null), suspended = (await suspendedNext(tx, [teamId], day)).get(teamId), late = (await unregisteredNext(tx, [teamId], day)).get(teamId);
  const all = await candidates(tx, [teamId], day), aside = (await benchedByClub(tx, all, day)).get(teamId);
  const free = all.get(teamId)!.filter((c) => !aside?.has(c.playerId) && !suspended?.has(c.playerId) && !late?.has(c.playerId));
  const xi = pickLineup(conduct.foreigners === undefined ? free : limitForeigners(free, conduct.foreigners), Math.min(conduct.bench, SAVED_BENCH)) ?? [];
  const traits = await traitsOf(tx, xi.map((c) => c.playerId)), named = xi.map((c) => ({ playerId: c.playerId, name: traits.get(c.playerId)!.name }));
  return { teamId, currentDay: day, starters: named.slice(0, SLOTS.length).map((p, i) => ({ position: SLOTS[i]!, ...p })), bench: named.slice(SLOTS.length) };
});

export interface LineupInput { version: number; starters: string[]; bench: string[]; orders: LineupOrders }
/** Recusa com o lugar e o motivo em fields: starters.3.over_age. */
export function putLineup(db: Db, userId: string, teamId: string, l: LineupInput) {
  return inTx(db, async (tx) => {
    const team = await editable(tx, userId, teamId, 'lineup.edit');
    const playerIds = [...l.starters, ...l.bench];
    // Versão antes do elenco: quem está desatualizado precisa saber disso primeiro.
    if (((await preferredLineups(tx, [teamId]))[0]?.version ?? 0) !== l.version) throw new AppError('version_conflict');
    const { check } = await checker(tx, [teamId], playerIds, team.currentDay);
    const bad = playerIds.flatMap((id, i) => {
      const why = playerIds.indexOf(id) < i ? 'repeated' : check(team, id, i);
      return why ? [`${i < SLOTS.length ? `starters.${i}` : `bench.${i - SLOTS.length}`}.${why}`] : [];
    });
    if (bad.length) throw new AppError('invalid_request', bad);
    // A leitura acima não tranca: em corrida, quem decide é a versão dentro da gravação.
    if (!(await savePreferred(tx, { teamId, universeId: team.universeId, version: l.version, playerIds, orders: l.orders, userId }))) throw new AppError('version_conflict');
    return lineupView(tx, team, true);
  });
}

/** Liga ou desliga a comissão nas partidas e marca quem nunca sai. */
export function putMatchHelper(db: Db, userId: string, teamId: string, h: { auto: boolean; keep: string[] }) {
  return inTx(db, async (tx) => {
    const team = await editable(tx, userId, teamId, 'lineup.edit');
    const squad = new Set(await squadOn(tx, teamId, team.currentDay)), keep = [...new Set(h.keep)];
    if (keep.some((id) => !squad.has(id))) throw new AppError('player_not_found');
    await saveHelper(tx, { teamId, universeId: team.universeId, auto: h.auto, keep });
    await audit(tx, userId, 'lineup.helper', `team:${teamId}`, { auto: h.auto, keep });
    return lineupView(tx, team, true);
  });
}

export interface ChosenLineup {
  /** Onze vagas na ordem de SLOTS; nulo onde o escolhido não pode jogar no dia. */
  playerIds: (string | null)[];
  /** Só os disponíveis, na ordem de preferência. */
  bench: string[];
  /** Comandos do motor para o início da partida, e o autor deles. */
  orders: { type: number; a: number; b: number }[]; userId: string;
}
/** Para o relógio do mundo. Equipe sem escalação salva, ou sem nenhum titular disponível, fica fora do resultado. */
export async function chosenLineups(tx: Tx, teamIds: readonly string[], day: string): Promise<Map<string, ChosenLineup>> {
  const saved = await preferredLineups(tx, teamIds), out = new Map<string, ChosenLineup>();
  if (!saved.length) return out;
  const ids = saved.map((s) => s.teamId), teams = new Map((await teamHeads(tx, ids)).map((t) => [t.id, t]));
  const { check } = await checker(tx, ids, [...new Set(saved.flatMap((s) => s.playerIds))], day);
  for (const s of saved) {
    const all = s.playerIds.map((id, i) => (check(teams.get(s.teamId)!, id, i) ? null : id));
    const playerIds = all.slice(0, SLOTS.length);
    if (playerIds.some((id) => id !== null))
      out.set(s.teamId, { playerIds, bench: all.slice(SLOTS.length).filter((id) => id !== null), orders: openingOrders(s.orders), userId: s.updatedBy });
  }
  return out;
}

/** A última semana de treino já encerrada e a condição média do elenco antes dela e ao fim dela, em porcentagem. */
async function lastTrained(tx: Tx, team: TeamHead): Promise<{ trainedWeek: string | null; conditionBefore: number | null; conditionAfter: number | null }> {
  const week = (await tx.query<{ w: string | null }>(`SELECT max(week_start)::text w FROM academy.training_plan WHERE team_id = $1 AND week_start < date_trunc('week', $2::date)::date`, [team.id, team.currentDay])).rows[0]!.w;
  if (!week) return { trainedWeek: null, conditionBefore: null, conditionAfter: null };
  const mean = async (before: string): Promise<number | null> => {
    const r = await tx.query<{ m: number | null }>(`SELECT avg(condition)::float8 m FROM (SELECT DISTINCT ON (player_id) condition FROM squad.day_note WHERE team_id = $1 AND day < $2::date AND condition IS NOT NULL ORDER BY player_id, day DESC) x`, [team.id, before]);
    return r.rows[0]!.m === null ? null : Math.round(100 * r.rows[0]!.m);
  };
  const weekEnd = new Date(Date.parse(`${week}T00:00:00Z`) + 7 * 864e5).toISOString().slice(0, 10);
  return { trainedWeek: week, conditionBefore: await mean(week), conditionAfter: await mean(weekEnd) };
}

async function trainingView(tx: Tx, team: TeamHead, canEdit: boolean) {
  const ids = await squadOn(tx, team.id, team.currentDay), names = await traitsOf(tx, ids), condition = await conditionsOf(tx, ids);
  return {
    teamId: team.id, clubId: team.clubId, category: team.category, currentDay: team.currentDay, canEdit, ...(await plansOn(tx, team.id, team.currentDay)), ...(await lastTrained(tx, team)),
    players: ids.map((id) => ({ playerId: id, name: names.get(id)!.name, condition: condition.get(id) ?? null })),
  };
}
export const getTraining = (db: Db, userId: string, teamId: string) => snapshot(db, async (tx) => {
  const { team, canEdit } = await readable(tx, userId, teamId, 'training.edit');
  return trainingView(tx, team, canEdit);
});

/** Só a próxima semana: a atual já começou. */
export function putTraining(db: Db, userId: string, teamId: string, p: { weekStart: string; focus: Focus; intensity: number }) {
  return inShortTx(db, async (tx) => {
    const team = await editable(tx, userId, teamId, 'training.edit');
    // O mundo anda sozinho: sem a semana no pedido, um clique no domingo à noite cairia na semana errada.
    if (p.weekStart !== (await plansOn(tx, teamId, team.currentDay)).next.weekStart) throw new AppError('invalid_request', ['weekStart']);
    await setTrainingPlan(tx, { teamId, ...p });
    return trainingView(tx, team, true);
  });
}
