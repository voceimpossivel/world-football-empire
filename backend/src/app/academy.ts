import { inShortTx, type Db, type Tx } from '../platform/db.ts';
import { audit } from '../platform/audit.ts';
import { AppError } from '../platform/errors.ts';
import { publish } from '../platform/events.ts';
import {
  conditionsOf, createGrowthProfiles, GROUND, groundGrowth, groundOf, orderPitch, INVESTMENT, investmentAt, investmentOf, markSigned, movePlayer, rating, recordTryout, setInvestment, tryoutNames, tryoutsOf, USUAL_LEVEL, type Tryout, type TryoutCandidate, type TryoutDraft, type TryoutFocus,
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
import { academyCosts } from './world/finance.ts';
import { marketClubs, marketPlayers, payrollCeiling } from './world/market.ts';
import { usualWage } from './world/market-rules.ts';
import { compareText, levelOf, MAX_AGE, PRODIGY, rngOf, rookieLevel, seedOf, SQUAD } from './world/season-plan.ts';
import { tally } from './world/season.ts';

/** Gestão da base por uma pessoa: investimento, peneiras e o retrato de cada jovem. O clube da IA segue só as regras da virada. */
const DAY = 86_400_000;
const shift = (day: string, n: number): string => new Date(Date.parse(`${day}T00:00:00Z`) + n * DAY).toISOString().slice(0, 10);
const yearOf = (day: string): number => Number(day.slice(0, 4));

/** every: dias entre peneiras; open: dias para decidir; group: garotos vistos; signs: quantos o clube pode levar de cada uma. */
export const TRYOUT = { every: 90, open: 21, group: 12, signs: 3, } as const;
/** O vínculo de formação começa aos 14 anos completos: quem ainda não fez aniversário no ano nasceu no ano anterior. */
export const grown = (birthDate: string, day: string): string => (yearOf(day) - yearOf(birthDate) > 14 || birthDate.slice(5) <= day.slice(5) ? birthDate : `${yearOf(birthDate) - 1}${birthDate.slice(4).replace('-02-29', '-02-28')}`);
/** Quem aparece em uma peneira aberta é, em média, um pouco mais fraco do que a safra que o clube já acompanhava, e a chance de um achado é menor. */
export const OPEN_DOOR = { below: 4, prodigy: .05 };
/** Quem bate à porta não sabe do nível do clube: o que a safra dos fortes ganha a mais (rookieLevel) não vale aqui, ou uma peneira deles traria quase sempre alguém melhor do que o sub-20. */
export const walkIn = (aim: number, age: number): number => rookieLevel(aim, age) - OPEN_DOOR.below - .6 * Math.max(0, aim - 60);
const FOCUS: Record<TryoutFocus, readonly Position[]> = {
  any: ['GK', 'CB', 'ST', 'CM', 'RB', 'LW', 'DM', 'LB', 'AM', 'RW', 'ST', 'CB'], goalkeeper: ['GK'], defence: ['CB', 'RB', 'LB', 'CB'], midfield: ['CM', 'DM', 'AM'], attack: ['ST', 'RW', 'LW', 'ST'],
};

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
     FROM clubs.team t WHERE t.club_id = $1 AND t.category = ANY($4) ORDER BY array_position($4::text[], t.category)`, [clubId, day, year, CATEGORIES])).rows;
  const young = rows.filter((r) => r.category !== 'men_first' || year - yearOf(r.birthDate) <= 21), ids = young.map((r) => r.id);
  const condition = await conditionsOf(tx, ids), injured = await injuriesOn(tx, ids, day);
  const levels = (of: Category, position?: Position): number[] => rows.filter((r) => r.category === of && (!position || r.position === position)).map((r) => levelOf(r, r.position)).sort((a, b) => b - a);
  const typical = (of: Category): number => tenth(middle(rows.filter((r) => r.category === of).map((r) => shown(r, r.position))));
  const first = middle(levels('men_first')), u20 = middle(levels('men_u20')), { level, next } = await investmentOf(tx, clubId, day), costs = await academyCosts(tx, c.universeId, clubId, day), ground = await groundOf(tx, clubId, day);
  return {
    currentDay: day, canMove: can.includes('squad.move') || can.includes('squad.move_youth'), canManage: can.includes('contracts.manage'), canInvest: can.includes('academy.invest'), canScout: can.includes('academy.scout'),
    investment: { level, next, options: INVESTMENT.map((i, n) => ({ level: i.level, costCentsMonth: String(costs[n]!), growth: i.growth, intake: i.intake, scoutError: i.scoutError })) },
    ground: ground && { ...ground, growth: groundGrowth(ground.pitches), next: ground.pitches >= GROUND.most ? null : { growth: groundGrowth(ground.pitches + 1), costCents: String(pitchPrice(costs)), days: GROUND.days } },
    teams: teams.map((t) => ({ teamId: t.id, category: t.category, size: rows.filter((r) => r.teamId === t.id).length, minimum: SQUAD[t.category].min, maximum: SQUAD[t.category].max, level: typical(t.category), played: t.played })),
    players: young.map((r) => {
      const now = levelOf(r, r.position), seen = shown(r, r.position), growth = r.before && seen - shown(r.before, r.position), base = r.category !== 'men_first', until = base ? yearOf(r.birthDate) + MAX_AGE[r.category] : null;
      const played = teams.find((t) => t.id === r.teamId)?.played ?? 0, hurt = injured.has(r.id), same = levels('men_first', r.position);
      return {
        player: { id: r.id, name: r.name, position: r.position, age: r.age, birthDate: r.birthDate }, teamId: r.teamId, category: r.category, level: tenth(seen), growth: growth === null ? null : tenth(growth),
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
async function manage<T>(db: Db, userId: string, clubId: string, permission: string, work: (d: Desk) => Promise<T>): Promise<T> {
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

/** Um campo custa parte do gasto usual da base num ano, seja qual for o investimento. */
const pitchPrice = (costs: readonly bigint[]): bigint => costs[USUAL_LEVEL - 1]! * 12n * BigInt(Math.round(GROUND.price * 100)) / 100n;

/** Encomenda mais um campo no centro de treinamento. pitches: quantos a pessoa viu prontos. Repetir no mesmo dia não cobra de novo. */
export const buildPitch = (db: Db, userId: string, clubId: string, p: { pitches: number; costCents: string }) => manage(db, userId, clubId, 'academy.invest', async ({ tx, universeId, day }) => {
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
  return { currentDay: c.currentDay, canScout: can.includes('academy.scout'), costCents: String(await priceOf(tx, c.universeId, clubId, c.currentDay)), nextOn: nextOn(past[0]?.heldOn, c.currentDay), tryouts: past.map((t) => tryoutView(t, c.currentDay)) };
});

/** Faz a peneira hoje e devolve quem apareceu. Repetir no mesmo dia devolve a mesma, sem cobrar de novo. */
export const holdTryout = (db: Db, userId: string, clubId: string, p: { focus: TryoutFocus; costCents: string }) => manage(db, userId, clubId, 'academy.scout', async ({ tx, universeId, seed, day }) => {
  const last = (await tryoutsOf(tx, clubId, 1))[0], free = nextOn(last?.heldOn, day);
  if (last?.heldOn === day && last.focus === p.focus) return { tryout: tryoutView(last, day), replayed: true };
  if (free > day) throw new AppError('tryout_limit', [`retry_on:${free}`]);
  const club = (await marketClubs(tx, universeId, false)).get(clubId)!;
  if (!club.teams.has('men_u17')) throw new AppError('team_not_found');
  const cost = await priceOf(tx, universeId, clubId, day);
  if (cost !== BigInt(p.costCents)) throw new AppError('version_conflict', [`cost:${cost}`]);
  if (club.recovering) throw new AppError('insufficient_funds', ['debt_agreement']);
  await openAccounts(tx, [clubId]);
  await lockAccounts(tx, [clubId]);
  if ((await balance(tx, clubId, 'cash')) < cost) throw new AppError('insufficient_funds');
  const paid = await postTransaction(tx, { clubId, worldDay: day, description: 'Peneira da base', idempotencyKey: `tryout:${day}`, entries: [{ account: 'academy', cents: cost }, { account: 'cash', cents: -cost }] });
  if (paid.replayed) throw new Error(`tryout of club ${clubId} on ${day} was already paid`);

  const { level } = await investmentOf(tx, clubId, day), { scoutError: error, intake } = investmentAt(level), squad = await marketPlayers(tx, universeId, day, null, clubId);
  const { names, used } = await localNames(tx, universeId, club.country), year = yearOf(day), r = rngOf(seed, `tryout-${day}`, `${club.name}:${p.focus}`), bonus = academyBonus(club.profile), aim = clubLevel(club.reputation, club.profile);
  // Abaixo de 16 anos é bolsa de formação, não salário de profissional: um achado não custa muito mais do que os colegas.
  const pay = (home: Category, level: number, age: number, minor: boolean): number => {
    const usual = usualWage(squad, home, Math.max(1, level), age), mates = squad.filter((x) => x.category === home).map((x) => x.wage);
    return minor && mates.length ? Math.min(usual, Math.max(WAGE_FLOOR[home] * 100, STIPEND * middle(mates))) : usual;
  };
  const candidates = Array.from({ length: TRYOUT.group }, (_, i) => {
    const position = FOCUS[p.focus][i % FOCUS[p.focus].length]!, age = r.weighted([[14, 3], [15, 4], [16, 3]] as const);
    const truth = walkIn(aim, age) + bonus + intake + 5.5 * r.gauss() + (r.chance(OPEN_DOOR.prodigy) ? PRODIGY.from + PRODIGY.extra * r.unit() : 0);
    const { fullName, birthDate: drawn, foot, heightCm, secondary, attributes, estimate } = draftPlayer(r, { country: 0, club: 0, category: 'men_u17', position, age, level: truth, academy: bonus }, year, names, used);
    const birthDate = grown(drawn, day);
    // O observador erra o nível de hoje, e o erro passa inteiro para o palpite de futuro.
    const miss = error * r.gauss(), seen = levelOf(attributes, position) + miss, scale = shown(attributes, position) - levelOf(attributes, position), clamp = (n: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, Math.round(n)));
    const levelLow = clamp(seen + scale - 1.5 * error, 1, 98), potentialLow = clamp(estimate!.low + scale + miss, 1, 97);
    return {
      number: i + 1, draft: { fullName, birthDate, foot, heightCm, position, secondary, attributes } satisfies TryoutDraft, levelLow, levelHigh: clamp(seen + scale + 1.5 * error, levelLow + 1, 99),
      potentialLow, potentialHigh: clamp(estimate!.high + scale + miss, potentialLow + 1, 99), confidence: estimate!.confidence, wageCentsMonth: String(Math.round(pay(homeOf(club, year - yearOf(birthDate)), seen, age, birthDate > `${year - 16}${day.slice(4)}`) / 1000) * 1000),
    };
  });
  const closes = shift(day, TRYOUT.open), last30 = `${year}-12-30`;
  await recordTryout(tx, universeId, clubId, { heldOn: day, closesOn: closes < last30 ? closes : last30, focus: p.focus, costCents: String(cost) }, candidates);
  await audit(tx, userId, 'academy.tryout', `club:${clubId}`, { focus: p.focus, costCents: String(cost) });
  return { tryout: tryoutView((await tryoutsOf(tx, clubId, 1))[0]!, day), replayed: false };
});

async function localNames(tx: Tx, universeId: string, country: string): Promise<{ names: NamePool; used: Set<string> }> {
  const people = (await tx.query<{ name: string; country: string }>('SELECT full_name name, country_id country FROM players.player WHERE universe_id = $1 ORDER BY id', [universeId])).rows;
  const local = tally(people.filter((p) => p.country === country).map((p) => p.name));
  return { names: local.given.length >= 20 && local.family.length >= 20 ? local : tally(people.map((p) => p.name)), used: new Set([...people.map((p) => p.name), ...await tryoutNames(tx, universeId)].map(plain)) };
}

/** Equipe em que entra um garoto da peneira: o sub-15, se o clube o tem e a idade cabe; senão, o sub-17. */
const homeOf = (club: { teams: ReadonlyMap<Category, string> }, age: number): Category => (age <= MAX_AGE.men_u15 && club.teams.has('men_u15') ? 'men_u15' : 'men_u17');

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
  if (squad.filter((x) => x.category === home).length >= SQUAD[home].max) throw new AppError('squad_limit', ['to.maximum']);
  if (squad.reduce((n, x) => n + BigInt(x.wage), BigInt(c.wageCentsMonth)) > (await payrollCeiling(tx, clubId))) throw new AppError('payroll_limit', ['wageCentsMonth']);
  const [playerId] = await reserve(tx, 'players.player', 1), d = c.draft, startsOn = shift(day, 1);
  await insert(tx, 'players.player', [{
    id: playerId, universe_id: universeId, country_id: club.country, full_name: d.fullName, birth_date: d.birthDate, gender: 'men', preferred_foot: d.foot, height_cm: d.heightCm, content_origin: 'procedural', position: d.position, secondary_positions: d.secondary,
  }]);
  await insert(tx, 'players.attribute_history', [{ player_id: playerId, effective_on: day, ...d.attributes }]);
  await insert(tx, 'academy.potential_estimate', [{ player_id: playerId, club_id: clubId, estimated_on: day, low: c.potentialLow, high: c.potentialHigh, confidence: c.confidence }]);
  await createGrowthProfiles(tx, universeId, startsOn, [{ playerId: playerId!, seed: seedOf(seed, 'growth', `${d.fullName}|${d.birthDate}`), goalkeeper: d.position === 'GK' }]);
  await signContract(tx, { universeId, clubId, playerId: playerId!, on: startsOn, until, wageCentsMonth: c.wageCentsMonth });
  await movePlayer(tx, { universeId, playerId: playerId!, teamId: club.teams.get(home)!, on: startsOn });
  await markSigned(tx, tryoutId, number, playerId!, day);
  await publish(tx, { type: 'players.player_created', version: 1, source: 'players', universeId, data: { playerId, clubId, reason: 'tryout' }, dedupeKey: `player-created:${playerId}` });
  await audit(tx, userId, 'academy.sign', `player:${playerId}`, { clubId, tryoutId, wageCentsMonth: c.wageCentsMonth });
  return view(playerId!, false);
});
