import { inShortTx, type Db, type Tx } from '../platform/db.ts';
import { audit } from '../platform/audit.ts';
import { AppError } from '../platform/errors.ts';
import { publish } from '../platform/events.ts';
import {
  conditionsOf, createGrowthProfiles, GROUND, groundGrowth, groundOf, orderPitch, INVESTMENT, CEILING_GAIN, ceilingGainAt, investmentAt, investmentOf, investmentHistory, scoutedOf, markSigned, movePlayer, TRYOUT_REACH, rating, recordTryout, setInvestment, tryoutNames, tryoutsOf, USUAL_LEVEL, type Tryout, type TryoutCandidate, type TryoutReach, type TryoutDraft, type TryoutFocus,
  seenPotential,
} from '../modules/academy/contract.ts';
import { clubControl, clubHeads } from '../modules/clubs/contract.ts';
import { signContract } from '../modules/contracts/contract.ts';
import { balance, lockAccounts, openAccounts, postTransaction, recoveries } from '../modules/finance/contract.ts';
import { injuriesOn } from '../modules/medical/contract.ts';
import { lockClubRoles, permissionsOf } from '../modules/permissions/contract.ts';
import { ATTRIBUTES } from '../modules/players/contract.ts';
import { lockUniverse } from '../modules/world/contract.ts';
import { monthAfter } from './claims.ts';
import { mustSee, snapshot } from './reads.ts';
import { academyBonus, CATEGORIES, clubLevel, draftPlayer, STIPEND, WAGE_FLOOR, type Attributes, type Category, type Position } from './universe/generate.ts';
import { plain, type NamePool } from './universe/names.ts';
import { insert, reserve } from './universe/save.ts';
import { academyCosts, pitchPrice } from './world/finance.ts';
import { academyState, closeAcademy, foundAcademy } from './world/academy-founding.ts';
import { marketClubs, marketPlayers, payrollCeiling } from './world/market.ts';
import { usualWage } from './world/market-rules.ts';
import { compareText, levelOf, MAX_AGE, SQUAD, squadMax } from './world/season-plan.ts';
import { drawCandidates, enrol, homeOf, localNames, REACH, TRYOUT } from './world/tryout.ts';

/** Gestão da base por uma pessoa: investimento, peneiras e o retrato de cada jovem. A peneira dos clubes da IA está em world/tryout.ts. */
export { grown, OPEN_DOOR, TRYOUT, walkIn } from './world/tryout.ts';
const DAY = 86_400_000;
export const shift = (day: string, n: number): string => new Date(Date.parse(`${day}T00:00:00Z`) + n * DAY).toISOString().slice(0, 10);
export const yearOf = (day: string): number => Number(day.slice(0, 4));

// ===== retrato da base =====
export const ADVICE = ['promote', 'move_up', 'renew', 'release', 'loan', 'play', 'keep'] as const;
export const ADVICE_REASONS = ['first_team_level', 'above_team', 'last_year', 'contract_ending', 'potential', 'below_team', 'low_potential', 'few_minutes', 'growing', 'injured'] as const;
export type Advice = (typeof ADVICE)[number];
export type AdviceReason = (typeof ADVICE_REASONS)[number];
export interface Prospect {
  category: Category; age: number; level: number; potential: number | null; growth: number | null;
  lastYear: boolean; contractEnding: boolean; injured: boolean;
  /** Minutos por partida que a equipe dele jogou no ano, ou nulo se ela jogou pouco para dizer. */
  share: number | null;
}
/** Réguas do clube: o terceiro melhor do profissional na posição, a mediana do profissional e as das equipes de base. */
export interface Yardstick { position: number; first: number; /** Mediana da equipe logo acima da dele. */ above: number; own: number }
/**
 * O que a comissão faria com o jovem, só com o que o clube vê. É opinião: usa a estimativa do clube, que erra, e não o perfil de crescimento.
 * A primeira regra que serve decide; os motivos vêm do mais para o menos importante.
 */
export function adviseOn(p: Prospect, y: Yardstick): { action: Advice; reasons: AdviceReason[] } {
  const hope = p.potential !== null && p.potential >= y.first - 2, extra: AdviceReason[] = [...(p.lastYear ? ['last_year' as const] : []), ...(p.injured ? ['injured' as const] : [])];
  if (p.age >= 16 && p.level >= y.position) return { action: 'promote', reasons: ['first_team_level', ...extra] };
  if (p.category !== 'men_u20' && p.age >= (p.category === 'men_u15' ? 15 : 16) && p.level >= y.above) return { action: 'move_up', reasons: ['above_team', ...extra] };
  if (p.contractEnding && hope) return { action: 'renew', reasons: ['contract_ending', 'potential', ...extra] };
  if ((p.contractEnding || p.lastYear) && p.potential !== null && p.potential < y.first - 8 && p.level < y.own)
    return { action: 'release', reasons: ['low_potential', 'below_team', ...(p.contractEnding ? ['contract_ending' as const] : []), ...extra] };
  // Bom demais para largar, ainda sem lugar no profissional e sem jogar: outro clube lhe dá minutos contra adultos.
  const idle = p.share !== null && p.share < 25;
  if (!p.injured && p.age >= 18 && hope && (idle || p.lastYear)) return { action: 'loan', reasons: [...(idle ? ['few_minutes' as const] : []), 'potential', ...extra] };
  if (!p.injured && idle && (hope || p.level >= y.own)) return { action: 'play', reasons: ['few_minutes', ...(hope ? ['potential' as const] : []), ...extra] };
  return { action: 'keep', reasons: [...(p.growth !== null && p.growth >= 1 ? ['growing' as const] : []), ...(hope ? ['potential' as const] : []), ...extra] };
}
/** O número que a pessoa lê, o mesmo da página do atleta e das estimativas. levelOf desconta o que é próprio da posição e só serve para comparar posições. */
const shown = (a: Attributes, position: Position): number => rating(a, position === 'GK');
const middle = (l: readonly number[]): number => (l.length ? [...l].sort((a, b) => a - b)[Math.floor(l.length / 2)]! : 100);
const tenth = (n: number): number => Math.round(n * 10) / 10;

interface Row extends Attributes {
  id: string; name: string; birthDate: string; age: number; position: Position; teamId: string; category: Category; endsOn: string | null; before: Attributes | null;
  low: number | null; high: number | null; confidence: number | null; estimatedOn: string | null;
  matches: number; minutes: number; firstMatches: number; firstMinutes: number;
}
export const academyOf = (db: Db, userId: string, clubId: string) => snapshot(db, async (tx) => {
  const c = (await clubHeads(tx, [clubId]))[0];
  if (!c) throw new AppError('club_not_found');
  await mustSee(tx, userId, c.universeId, 'club_not_found');
  const can = await permissionsOf(tx, userId, clubId), day = c.currentDay, year = yearOf(day);
  if (!can.includes('squad.view')) throw new AppError('forbidden');
  const values = (t: string): string => ATTRIBUTES.map((a) => `${t}.${a}`).join(', ');
  const { rows } = await tx.query<Row>(
    `WITH m AS (SELECT DISTINCT ON (s.player_id) s.player_id, t.id team_id, t.category FROM academy.squad_member s JOIN clubs.team t ON t.id = s.team_id
       WHERE t.club_id = $1 AND t.category = ANY($3) AND s.period @> $2::date ORDER BY s.player_id, array_position($3::text[], t.category))
     SELECT p.id, p.full_name name, p.birth_date::text "birthDate", extract(year FROM age($2::date, p.birth_date))::int age, p.position, m.team_id "teamId", m.category, ${values('h')},
       (SELECT to_jsonb(b) FROM players.attribute_history b WHERE b.player_id = p.id AND b.effective_on <= $2::date - 90 ORDER BY b.effective_on DESC LIMIT 1) "before",
       (SELECT max(upper(k.period) - 1)::text FROM contracts.contract k WHERE k.player_id = p.id AND k.club_id = $1 AND upper(k.period) > $2::date) "endsOn",
       e.low, e.high, e.confidence::float8 confidence, e.estimated_on::text "estimatedOn", n.*
     FROM m JOIN players.player p ON p.id = m.player_id
     JOIN LATERAL (SELECT * FROM players.attribute_history x WHERE x.player_id = p.id AND x.effective_on <= $2::date ORDER BY x.effective_on DESC LIMIT 1) h ON true
     LEFT JOIN LATERAL (SELECT * FROM academy.potential_estimate x WHERE x.player_id = p.id AND x.club_id = $1 AND x.estimated_on <= $2::date ORDER BY x.estimated_on DESC LIMIT 1) e ON true
     CROSS JOIN LATERAL (
       SELECT count(*)::int matches, coalesce(sum(a.minutes), 0)::int minutes, (count(*) FILTER (WHERE f.category = 'men_first'))::int "firstMatches", (coalesce(sum(a.minutes) FILTER (WHERE f.category = 'men_first'), 0))::int "firstMinutes"
       FROM academy.match_minutes a LEFT JOIN matches.match g ON g.id = a.match_id LEFT JOIN calendar.fixture f ON f.id = g.fixture_id
       WHERE a.player_id = p.id AND a.minutes > 0 AND a.world_day BETWEEN make_date($4, 1, 1) AND $2::date) n
     ORDER BY array_position($3::text[], m.category), p.full_name, p.id`, [clubId, day, CATEGORIES, year]);
  const teams = (await tx.query<{ id: string; category: Category; played: number }>(
    `SELECT t.id, t.category, (SELECT count(*)::int FROM calendar.fixture f JOIN matches.match g ON g.fixture_id = f.id AND g.status = 'completed'
         WHERE t.id IN (f.home_team_id, f.away_team_id) AND f.world_day BETWEEN make_date($3, 1, 1) AND $2::date) played
     FROM clubs.team t WHERE t.club_id = $1 AND t.closed_on IS NULL AND t.category = ANY($4) ORDER BY array_position($4::text[], t.category)`, [clubId, day, year, CATEGORIES])).rows;
  const friendlies = (await tx.query<{ day: string; home: boolean; opponent: string; score: number[] | null }>(
    `SELECT f.world_day::text "day", (f.home_team_id = t.id) home, c.name opponent,
       CASE WHEN m.home_score IS NULL THEN NULL WHEN f.home_team_id = t.id THEN ARRAY[m.home_score, m.away_score]::int[] ELSE ARRAY[m.away_score, m.home_score]::int[] END score
     FROM clubs.team t JOIN calendar.fixture f ON f.edition_id IS NULL AND t.id IN (f.home_team_id, f.away_team_id)
     JOIN clubs.team o ON o.id = CASE WHEN f.home_team_id = t.id THEN f.away_team_id ELSE f.home_team_id END JOIN clubs.club c ON c.id = o.club_id
     LEFT JOIN matches.match m ON m.fixture_id = f.id AND m.status = 'completed'
     WHERE t.club_id = $1 AND t.category = 'men_u20' AND t.closed_on IS NULL AND f.world_day BETWEEN make_date($2, 1, 1) AND make_date($2, 12, 31) ORDER BY f.world_day`, [clubId, year])).rows;
  const young = rows.filter((r) => r.category !== 'men_first' || year - yearOf(r.birthDate) <= 21), ids = young.map((r) => r.id);
  const condition = await conditionsOf(tx, ids), injured = await injuriesOn(tx, ids, day);
  const levels = (of: Category, position?: Position): number[] => rows.filter((r) => r.category === of && (!position || r.position === position)).map((r) => levelOf(r, r.position)).sort((a, b) => b - a);
  const typical = (of: Category): number => tenth(middle(rows.filter((r) => r.category === of).map((r) => shown(r, r.position))));
  const first = middle(levels('men_first')), u20 = middle(levels('men_u20')), { level, next } = await investmentOf(tx, clubId, day), costs = await academyCosts(tx, c.universeId, clubId, day), ground = await groundOf(tx, clubId, day);
  const academy = await academyState(tx, c.universeId, clubId, day), history = await investmentHistory(tx, clubId, day), scouted = await scoutedOf(tx, clubId);
  return {
    ...academy, friendlies, currentDay: day, canMove: can.includes('squad.move') || can.includes('squad.move_youth'), canManage: can.includes('contracts.manage'), canInvest: can.includes('academy.invest'), canScout: can.includes('academy.scout'),
    investment: { level, next, history, ceilingMost: CEILING_GAIN.most, options: INVESTMENT.map((i, n) => ({ level: i.level, costCentsMonth: String(costs[n]!), growth: i.growth, intake: i.intake, scoutError: i.scoutError, ceilingPerYear: ceilingGainAt(i.level) })) },
    ground: ground && { ...ground, growth: groundGrowth(ground.pitches), next: ground.pitches >= GROUND.most ? null : { growth: groundGrowth(ground.pitches + 1), costCents: String(pitchPrice(costs)), days: GROUND.days } },
    teams: teams.map((t) => ({ teamId: t.id, category: t.category, size: rows.filter((r) => r.teamId === t.id).length, minimum: SQUAD[t.category].min, maximum: squadMax(t.category, 'human'), level: typical(t.category), played: t.played })),
    players: young.map((r) => {
      const now = levelOf(r, r.position), seen = shown(r, r.position), growth = r.before && seen - shown(r.before, r.position), base = r.category !== 'men_first', until = base ? yearOf(r.birthDate) + MAX_AGE[r.category] : null;
      const played = teams.find((t) => t.id === r.teamId)?.played ?? 0, hurt = injured.has(r.id), same = levels('men_first', r.position);
      return {
        player: { id: r.id, name: r.name, position: r.position, age: r.age, birthDate: r.birthDate }, teamId: r.teamId, category: r.category, scoutedOn: scouted.get(r.id) ?? null, level: tenth(seen), growth: growth === null ? null : tenth(growth),
        estimate: r.low === null ? null : { ...seenPotential({ low: r.low, high: r.high! }, seen), confidence: Math.round(r.confidence! * 1000) / 1000, estimatedOn: r.estimatedOn! },
        season: { matches: r.matches, minutes: r.minutes, first: { matches: r.firstMatches, minutes: r.firstMinutes } },
        lastDayInCategory: until === null ? null : `${until}-12-31`, contractEndsOn: r.endsOn, condition: condition.get(r.id) ?? null, injured: hurt,
        // No profissional quem decide é outra tela; aqui o conselho é sobre a base.
        advice: !base ? null : adviseOn({
          category: r.category, age: r.age, level: now, potential: r.low === null ? null : (r.low + r.high!) / 2 + now - seen, growth, lastYear: until === year, contractEnding: r.endsOn !== null && yearOf(r.endsOn) === year,
          injured: hurt, share: played < 4 ? null : r.minutes / played,
        }, { position: same[Math.min(2, same.length - 1)] ?? first, first, above: r.category === 'men_u15' ? middle(levels('men_u17')) : u20, own: middle(levels(r.category)) }),
      };
    }),
  };
});

// ===== decisões =====
interface Desk { tx: Tx; universeId: string; seed: string; day: string }
export async function manage<T>(db: Db, userId: string, clubId: string, permission: string, work: (d: Desk) => Promise<T>): Promise<T> {
  return inShortTx(db, async (tx) => {
    // A mesma ordem de sempre: cargos do clube e depois o universo.
    await lockClubRoles(tx, clubId, 'use');
    const c = await clubControl(tx, clubId);
    if (!c) throw new AppError('club_not_found');
    await mustSee(tx, userId, c.universeId, 'club_not_found');
    if (!(await permissionsOf(tx, userId, clubId)).includes(permission)) throw new AppError('forbidden');
    const u = await lockUniverse(tx, c.universeId);
    return work({ tx, universeId: u.id, seed: u.seed, day: u.day });
  });
}

/** Clube só com o profissional não tem base para investir nem centro de treinamento dela. */
async function needsYouth(tx: Tx, clubId: string): Promise<void> {
  if (!(await tx.query(`SELECT 1 FROM clubs.team WHERE club_id = $1 AND category <> 'men_first' AND closed_on IS NULL LIMIT 1`, [clubId])).rowCount) throw new AppError('team_not_found');
}

/** Passa a ter base. costCentsYear é o custo que a pessoa leu; só abre se o caixa paga o primeiro mês. */
export const openAcademy = (db: Db, userId: string, clubId: string, p: { costCentsYear: string }) => manage(db, userId, clubId, 'academy.invest', async ({ tx, universeId, seed, day }) => {
  const state = await academyState(tx, universeId, clubId, day);
  if (state.closable) return { open: true, replayed: true };
  if (!state.offer) throw new AppError('version_conflict');
  if (state.offer.availableOn > day) throw new AppError('work_limit', [`retry_on:${state.offer.availableOn}`]);
  if (state.offer.costCentsYear !== p.costCentsYear) throw new AppError('version_conflict', [`cost:${state.offer.costCentsYear}`]);
  if ((await recoveries(tx, [clubId], { open: true })).length) throw new AppError('insufficient_funds', ['debt_agreement']);
  await openAccounts(tx, [clubId]);
  if ((await balance(tx, clubId, 'cash')) < BigInt(p.costCentsYear) / 12n) throw new AppError('insufficient_funds');
  await foundAcademy(tx, { id: universeId, seed, day }, clubId);
  await audit(tx, userId, 'academy.open', `club:${clubId}`, { costCentsYear: p.costCentsYear });
  return { open: true, replayed: false };
});

/** Fecha a base enxuta: os garotos saem e a despesa para. */
export const shutAcademy = (db: Db, userId: string, clubId: string) => manage(db, userId, clubId, 'academy.invest', async ({ tx, universeId, day }) => {
  const state = await academyState(tx, universeId, clubId, day);
  if (state.offer) return { open: false, replayed: true };
  if (!state.closable) throw new AppError('team_not_found');
  const wait = await closeAcademy(tx, { id: universeId, day }, clubId);
  if (wait) throw new AppError('work_limit', [`retry_on:${wait}`]);
  await audit(tx, userId, 'academy.close', `club:${clubId}`, {});
  return { open: false, replayed: false };
});

/** Encomenda mais um campo no centro de treinamento. pitches: quantos a pessoa viu prontos. Repetir no mesmo dia não cobra de novo. */
export const buildPitch = (db: Db, userId: string, clubId: string, p: { pitches: number; costCents: string }) => manage(db, userId, clubId, 'academy.invest', async ({ tx, universeId, day }) => {
  await needsYouth(tx, clubId);
  const ground = await groundOf(tx, clubId, day), readyOn = shift(day, GROUND.days);
  if (!ground) throw new AppError('version_conflict');
  if (ground.pitches !== p.pitches) throw new AppError('version_conflict', [`pitches:${ground.pitches}`]);
  if (ground.work?.readyOn === readyOn) return { ...ground.work, replayed: true };
  if (ground.work) throw new AppError('work_limit', [`retry_on:${ground.work.readyOn}`]);
  if (ground.pitches >= GROUND.most) throw new AppError('work_limit');
  const cost = pitchPrice(await academyCosts(tx, universeId, clubId, day));
  if (cost !== BigInt(p.costCents)) throw new AppError('version_conflict', [`cost:${cost}`]);
  if ((await recoveries(tx, [clubId], { open: true })).length) throw new AppError('insufficient_funds', ['debt_agreement']);
  await openAccounts(tx, [clubId]);
  await lockAccounts(tx, [clubId]);
  if ((await balance(tx, clubId, 'cash')) < cost) throw new AppError('insufficient_funds');
  const paid = await postTransaction(tx, { clubId, worldDay: day, description: 'Novo campo no centro de treinamento da base', idempotencyKey: `pitch:${day}`, entries: [{ account: 'academy', cents: cost }, { account: 'cash', cents: -cost }] });
  if (paid.replayed) throw new Error(`pitch of club ${clubId} on ${day} was already paid`);
  await orderPitch(tx, { clubId, orderedOn: day, readyOn, costCents: String(cost) });
  await audit(tx, userId, 'academy.build', `club:${clubId}`, { readyOn, costCents: String(cost) });
  return { readyOn, replayed: false };
});

/** Vale do primeiro dia do mês seguinte em diante. costCentsMonth é o custo que a pessoa leu. */
export const setAcademyInvestment = (db: Db, userId: string, clubId: string, p: { level: number; costCentsMonth: string }) => manage(db, userId, clubId, 'academy.invest', async ({ tx, universeId, day }) => {
  await needsYouth(tx, clubId);
  const now = await investmentOf(tx, clubId, day), startsOn = monthAfter(day);
  if ((now.next?.level ?? now.level) === p.level) return { ...now, replayed: true };
  const cost = (await academyCosts(tx, universeId, clubId, day))[p.level - 1]!;
  if (cost !== BigInt(p.costCentsMonth)) throw new AppError('version_conflict', [`cost:${cost}`]);
  if (p.level > Math.max(now.level, USUAL_LEVEL)) {
    if ((await recoveries(tx, [clubId], { open: true })).length) throw new AppError('insufficient_funds', ['debt_agreement']);
    if ((await balance(tx, clubId, 'cash')) < cost) throw new AppError('insufficient_funds');
  }
  await setInvestment(tx, { universeId, clubId, startsOn, level: p.level });
  await audit(tx, userId, 'academy.invest', `club:${clubId}`, { level: p.level, startsOn, costCentsMonth: String(cost) });
  return { ...(await investmentOf(tx, clubId, day)), replayed: false };
});

const person = (c: TryoutCandidate, day: string) => ({
  number: c.number, name: c.draft.fullName, birthDate: c.draft.birthDate, age: ageOn(c.draft.birthDate, day), position: c.draft.position as Position, secondaryPositions: c.draft.secondary, preferredFoot: c.draft.foot, heightCm: c.draft.heightCm,
  level: { low: c.levelLow, high: c.levelHigh }, potential: { ...seenPotential({ low: c.potentialLow, high: c.potentialHigh }, c.levelLow), confidence: Math.round(c.confidence * 1000) / 1000 }, wageCentsMonth: c.wageCentsMonth, playerId: c.playerId,
});
const ageOn = (birth: string, day: string): number => yearOf(day) - yearOf(birth) - (day.slice(5) < birth.slice(5) ? 1 : 0);
const tryoutView = ({ candidates, ...t }: Tryout, day: string) => ({ ...t, signsLeft: day > t.closesOn ? 0 : TRYOUT.signs - candidates.filter((c) => c.playerId).length, candidates: candidates.map((c) => person(c, t.heldOn)) });
/** Meio mês do gasto usual da base, seja qual for o investimento. */
const priceOf = async (tx: Tx, universeId: string, clubId: string, day: string): Promise<bigint> => (await academyCosts(tx, universeId, clubId, day))[USUAL_LEVEL - 1]! / 2n;
const reachPrice = (regional: bigint, reach: TryoutReach): bigint => regional * REACH[reach].cost / 100n;
/** Base enxuta, só com o sub-20: os observadores não vão além da cidade. */
const reachesFor = async (tx: Tx, clubId: string): Promise<readonly TryoutReach[]> =>
  ((await tx.query(`SELECT 1 FROM clubs.team WHERE club_id = $1 AND category = 'men_u17'`, [clubId])).rowCount ? TRYOUT_REACH : ['local']);
const reaches = async (tx: Tx, universeId: string, clubId: string, day: string) => {
  const regional = await priceOf(tx, universeId, clubId, day);
  return (await reachesFor(tx, clubId)).map((reach) => ({ reach, costCents: String(reachPrice(regional, reach)), group: REACH[reach].group }));
};
/** Peneira em dezembro teria de ser decidida antes da virada, que refaz os elencos. */
const nextOn = (last: string | undefined, day: string): string => {
  const free = last && shift(last, TRYOUT.every) > day ? shift(last, TRYOUT.every) : day;
  return free.slice(5) > '12-15' ? `${yearOf(free) + 1}-01-01` : free;
};

export const clubTryouts = (db: Db, userId: string, clubId: string) => snapshot(db, async (tx) => {
  const c = (await clubHeads(tx, [clubId]))[0];
  if (!c) throw new AppError('club_not_found');
  await mustSee(tx, userId, c.universeId, 'club_not_found');
  const can = await permissionsOf(tx, userId, clubId);
  if (!can.includes('squad.view')) throw new AppError('forbidden');
  const past = await tryoutsOf(tx, clubId, 4);
  return { currentDay: c.currentDay, canScout: can.includes('academy.scout'), costCents: String(await priceOf(tx, c.universeId, clubId, c.currentDay)), reaches: await reaches(tx, c.universeId, clubId, c.currentDay), nextOn: nextOn(past[0]?.heldOn, c.currentDay), tryouts: past.map((t) => tryoutView(t, c.currentDay)) };
});

/** Faz a peneira hoje e devolve quem apareceu. Repetir no mesmo dia devolve a mesma, sem cobrar de novo. */
export const holdTryout = (db: Db, userId: string, clubId: string, p: { focus: TryoutFocus; reach?: TryoutReach | undefined; costCents: string }) => manage(db, userId, clubId, 'academy.scout', async ({ tx, universeId, seed, day }) => {
  const last = (await tryoutsOf(tx, clubId, 1))[0], free = nextOn(last?.heldOn, day);
  const allowed = await reachesFor(tx, clubId), reach = p.reach ?? (allowed.includes('regional') ? 'regional' : 'local');
  if (!allowed.includes(reach)) throw new AppError('invalid_request', ['reach']);
  if (last?.heldOn === day && last.focus === p.focus && last.reach === reach) return { tryout: tryoutView(last, day), replayed: true };
  if (free > day) throw new AppError('tryout_limit', [`retry_on:${free}`]);
  const club = (await marketClubs(tx, universeId, false)).get(clubId)!;
  if (!club.teams.has('men_u17') && !club.teams.has('men_u20')) throw new AppError('team_not_found');
  const cost = reachPrice(await priceOf(tx, universeId, clubId, day), reach);
  if (cost !== BigInt(p.costCents)) throw new AppError('version_conflict', [`cost:${cost}`]);
  if (club.recovering) throw new AppError('insufficient_funds', ['debt_agreement']);
  await openAccounts(tx, [clubId]);
  await lockAccounts(tx, [clubId]);
  if ((await balance(tx, clubId, 'cash')) < cost) throw new AppError('insufficient_funds');
  const paid = await postTransaction(tx, { clubId, worldDay: day, description: 'Peneira da base', idempotencyKey: `tryout:${day}`, entries: [{ account: 'academy', cents: cost }, { account: 'cash', cents: -cost }] });
  if (paid.replayed) throw new Error(`tryout of club ${clubId} on ${day} was already paid`);

  const { level } = await investmentOf(tx, clubId, day), squad = await marketPlayers(tx, universeId, day, null, clubId);
  const candidates = drawCandidates({ seed, day, club, squad, investment: level, focus: p.focus, reach, ...await localNames(tx, universeId, club.country) });
  const closes = shift(day, TRYOUT.open), last30 = `${yearOf(day)}-12-30`;
  await recordTryout(tx, universeId, clubId, { heldOn: day, closesOn: closes < last30 ? closes : last30, focus: p.focus, reach, costCents: String(cost) }, candidates);
  await audit(tx, userId, 'academy.tryout', `club:${clubId}`, { focus: p.focus, costCents: String(cost) });
  return { tryout: tryoutView((await tryoutsOf(tx, clubId, 1))[0]!, day), replayed: false };
});

/** O garoto entra na base amanhã, com o primeiro contrato: três temporadas, contando a atual, pelo salário mostrado. */
export const signCandidate = (db: Db, userId: string, clubId: string, tryoutId: string, number: number) => manage(db, userId, clubId, 'academy.scout', async ({ tx, universeId, seed, day }) => {
  const t = (await tryoutsOf(tx, clubId, 4)).find((x) => x.id === tryoutId), c = t?.candidates.find((x) => x.number === number), until = `${yearOf(day) + 3}-01-01`;
  if (!t || !c) throw new AppError('tryout_not_found');
  const view = (playerId: string, replayed: boolean) => ({ playerId, startsOn: shift(day, 1), contractEndsOn: shift(until, -1), wageCentsMonth: c.wageCentsMonth, replayed });
  if (c.playerId) return view(c.playerId, true);
  if (day > t.closesOn) throw new AppError('tryout_closed', ['closed']);
  if (t.candidates.filter((x) => x.playerId).length >= TRYOUT.signs) throw new AppError('tryout_closed', ['signed_limit']);
  const club = (await marketClubs(tx, universeId, false)).get(clubId)!, squad = await marketPlayers(tx, universeId, day, null, clubId);
  if (club.recovering) throw new AppError('insufficient_funds', ['debt_agreement']);
  const home = homeOf(club, yearOf(day) - yearOf(c.draft.birthDate));
  if (squad.filter((x) => x.category === home).length >= squadMax(home, club.control)) throw new AppError('squad_limit', ['to.maximum']);
  if (squad.reduce((n, x) => n + BigInt(x.wage), BigInt(c.wageCentsMonth)) > (await payrollCeiling(tx, clubId))) throw new AppError('payroll_limit', ['wageCentsMonth']);
  const playerId = await enrol(tx, { universeId, seed, day, club, home, candidate: c, until });
  await markSigned(tx, tryoutId, number, playerId, day);
  await audit(tx, userId, 'academy.sign', `player:${playerId}`, { clubId, tryoutId, wageCentsMonth: c.wageCentsMonth });
  return view(playerId, false);
});
