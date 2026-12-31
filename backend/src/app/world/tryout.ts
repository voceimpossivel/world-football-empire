import type { Tx } from '../../platform/db.ts';
import { publish } from '../../platform/events.ts';
import { createGrowthProfiles, investmentAt, investmentsOn, markSigned, movePlayer, rating, recordTryout, tryoutNames, USUAL_LEVEL, type TryoutCandidate, type TryoutDraft, type TryoutFocus, type TryoutReach } from '../../modules/academy/contract.ts';
import { signContract } from '../../modules/contracts/contract.ts';
import { balance, lockAccounts, openAccounts, postTransaction } from '../../modules/finance/contract.ts';
import { academyBonus, clubLevel, draftPlayer, STIPEND, WAGE_FLOOR, type Category, type Position } from '../universe/generate.ts';
import { plain, type NamePool } from '../universe/names.ts';
import { insert, reserve } from '../universe/save.ts';
import { academyCosts } from './finance.ts';
import { marketClubs, marketPlayers, payrollCeiling } from './market.ts';
import { usualWage, type MarketClub, type MarketPlayer } from './market-rules.ts';
import { compareText, levelOf, MAX_AGE, PRODIGY, rngOf, rookieLevel, seedOf, SQUAD } from './season-plan.ts';
import { tally } from './season.ts';

/** Peneira da base: quem aparece e como entra. Serve ao clube de uma pessoa (../academy.ts) e aos da IA, aqui. */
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
/** Rede de observadores: quantos garotos ela traz, quanto o erro de observação encolhe ou cresce, e o preço em relação à regional. */
export const REACH: Record<TryoutReach, { group: number; error: number; cost: bigint }> = {
  local: { group: 8, error: 1.25, cost: 60n }, regional: { group: TRYOUT.group, error: 1, cost: 100n }, national: { group: 16, error: .75, cost: 200n },
};
const FOCUS: Record<TryoutFocus, readonly Position[]> = {
  any: ['GK', 'CB', 'ST', 'CM', 'RB', 'LW', 'DM', 'LB', 'AM', 'RW', 'ST', 'CB'], goalkeeper: ['GK'], defence: ['CB', 'RB', 'LB', 'CB'], midfield: ['CM', 'DM', 'AM'], attack: ['ST', 'RW', 'LW', 'ST'],
};
/** Equipe em que entra um garoto da peneira: o sub-15, se o clube o tem e a idade cabe; senão, o sub-17; no clube que só tem o sub-20, nele. */
export const homeOf = (club: { teams: ReadonlyMap<Category, string> }, age: number): Category =>
  (age <= MAX_AGE.men_u15 && club.teams.has('men_u15') ? 'men_u15' : club.teams.has('men_u17') ? 'men_u17' : 'men_u20');

/** Nomes do país, para os garotos novos, e os já usados no universo. */
export async function localNames(tx: Tx, universeId: string, country: string): Promise<{ names: NamePool; used: Set<string> }> {
  const all = await people(tx, universeId);
  return { names: poolOf(all, country), used: await usedNames(tx, universeId, all) };
}
type Person = { name: string; country: string };
const people = async (tx: Tx, universeId: string): Promise<Person[]> => (await tx.query<Person>('SELECT full_name name, country_id country FROM players.player WHERE universe_id = $1 ORDER BY id', [universeId])).rows;
const poolOf = (all: readonly Person[], country: string): NamePool => {
  const local = tally(all.filter((p) => p.country === country).map((p) => p.name));
  return local.given.length >= 20 && local.family.length >= 20 ? local : tally(all.map((p) => p.name));
};
const usedNames = async (tx: Tx, universeId: string, all: readonly Person[]): Promise<Set<string>> => new Set([...all.map((p) => p.name), ...await tryoutNames(tx, universeId)].map(plain));

const shown = (a: Parameters<typeof rating>[0], position: Position): number => rating(a, position === 'GK');
const middle = (l: readonly number[]): number => (l.length ? [...l].sort((a, b) => a - b)[Math.floor(l.length / 2)]! : 100);

type Drawn = Omit<TryoutCandidate, 'playerId'>;
/** Quem aparece na peneira de um clube hoje. Mesma semente, dia, clube e foco: os mesmos garotos. */
export function drawCandidates(a: { seed: string; day: string; club: MarketClub; squad: readonly MarketPlayer[]; investment: number; focus: TryoutFocus; reach?: TryoutReach; names: NamePool; used: Set<string> }): Drawn[] {
  const { seed, day, club, squad, names, used } = a, { scoutError, intake } = investmentAt(a.investment), reach = REACH[a.reach ?? 'regional'], error = scoutError * reach.error;
  const year = yearOf(day), r = rngOf(seed, `tryout-${day}`, `${club.name}:${a.focus}`), bonus = academyBonus(club.profile), aim = clubLevel(club.reputation, club.profile);
  // Abaixo de 16 anos é bolsa de formação, não salário de profissional: um achado não custa muito mais do que os colegas.
  const pay = (home: Category, level: number, age: number, minor: boolean): number => {
    const usual = usualWage(squad, home, Math.max(1, level), age), mates = squad.filter((x) => x.category === home).map((x) => x.wage);
    return minor && mates.length ? Math.min(usual, Math.max(WAGE_FLOOR[home] * 100, STIPEND * middle(mates))) : usual;
  };
  return Array.from({ length: reach.group }, (_, i) => {
    const position = FOCUS[a.focus][i % FOCUS[a.focus].length]!, age = r.weighted([[14, 3], [15, 4], [16, 3]] as const);
    const truth = walkIn(aim, age) + bonus + intake + 5.5 * r.gauss() + (r.chance(OPEN_DOOR.prodigy) ? PRODIGY.from + PRODIGY.extra * r.unit() : 0);
    const { fullName, birthDate: drawn, foot, heightCm, secondary, attributes, estimate } = draftPlayer(r, { country: 0, club: 0, category: 'men_u17', position, age, level: truth, academy: bonus }, year, names, used);
    const birthDate = grown(drawn, day);
    // O observador erra o nível de hoje, e o erro passa inteiro para o palpite de futuro.
    const miss = error * r.gauss(), seen = levelOf(attributes, position) + miss, scale = shown(attributes, position) - levelOf(attributes, position), clamp = (n: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, Math.round(n)));
    const levelLow = clamp(seen + scale - 1.5 * error, 1, 98), potentialLow = clamp(estimate!.low + scale + miss, 1, 97);
    return {
      number: i + 1, draft: { fullName, birthDate, foot, heightCm, position, secondary, attributes } satisfies TryoutDraft, levelLow, levelHigh: clamp(seen + scale + 1.5 * error, levelLow + 1, 99),
      potentialLow, potentialHigh: clamp(estimate!.high + scale + miss, potentialLow + 1, 99), confidence: estimate!.confidence, wageCentsMonth: String(Math.round(pay(homeOf(club, year - yearOf(birthDate)), seen, age, birthDate > `${year - 16}${day.slice(4)}`))),
    };
  });
}

/** O garoto passa a existir: atleta, atributos, estimativa, evolução, contrato e vaga na base a partir de amanhã. */
export async function enrol(tx: Tx, a: { universeId: string; seed: string; day: string; club: MarketClub; home: Category; candidate: Drawn; until: string }): Promise<string> {
  const { universeId, seed, day, club, home, candidate: c, until } = a, [playerId] = await reserve(tx, 'players.player', 1), d = c.draft, startsOn = shift(day, 1);
  await insert(tx, 'players.player', [{
    id: playerId, universe_id: universeId, country_id: club.country, full_name: d.fullName, birth_date: d.birthDate, gender: 'men', preferred_foot: d.foot, height_cm: d.heightCm, content_origin: 'procedural', position: d.position, secondary_positions: d.secondary,
  }]);
  await insert(tx, 'players.attribute_history', [{ player_id: playerId, effective_on: day, ...d.attributes }]);
  await insert(tx, 'academy.potential_estimate', [{ player_id: playerId, club_id: club.id, estimated_on: day, low: c.potentialLow, high: c.potentialHigh, confidence: c.confidence }]);
  await createGrowthProfiles(tx, universeId, startsOn, [{ playerId: playerId!, seed: seedOf(seed, 'growth', `${d.fullName}|${d.birthDate}`), goalkeeper: d.position === 'GK' }]);
  await signContract(tx, { universeId, clubId: club.id, playerId: playerId!, on: startsOn, until, wageCentsMonth: c.wageCentsMonth });
  await movePlayer(tx, { universeId, playerId: playerId!, teamId: club.teams.get(home)!, on: startsOn });
  await publish(tx, { type: 'players.player_created', version: 1, source: 'players', universeId, data: { playerId, clubId: club.id, reason: 'tryout' }, dedupeKey: `player-created:${playerId}` });
  return playerId!;
}

/** month: mês em que os clubes da IA começam a fazer peneira; weeks: segundas em que se espalham; cushion: quantas vezes o preço o caixa precisa ter; signs: quantos cada um leva por ano. */
export const AI_TRYOUT = { month: 3, weeks: 13, cushion: 4, signs: 1 } as const;
/**
 * Cada clube da IA faz uma peneira por ano, numa segunda entre março e maio. Leva no máximo o garoto que os observadores dele acham mais promissor,
 * e só se o nível visto não fica abaixo do meio da categoria em que ele entraria. Quem entra ocupa a vaga que a nova geração daria a outro na virada.
 */
export async function tryoutDay(tx: Tx, u: { id: string; seed: string; day: string }): Promise<number> {
  const date = new Date(`${u.day}T00:00:00Z`), week = Math.floor((date.getTime() - Date.UTC(yearOf(u.day), AI_TRYOUT.month - 1, 1)) / (7 * DAY));
  if (date.getUTCDay() !== 1 || week < 0 || week >= AI_TRYOUT.weeks) return 0;
  const clubs = [...(await marketClubs(tx, u.id, false)).values()]
    .filter((c) => c.control === 'ai' && !c.recovering && c.teams.has('men_u17') && seedOf(u.seed, 'tryout-week', c.name) % AI_TRYOUT.weeks === week)
    .sort((a, b) => compareText(a.name, b.name));
  if (!clubs.length) return 0;
  const squads = new Map(clubs.map((c) => [c.id, [] as MarketPlayer[]]));
  for (const p of await marketPlayers(tx, u.id, u.day, null, clubs.map((c) => c.id))) squads.get(p.clubId)!.push(p);
  const invested = await investmentsOn(tx, u.id, u.day), all = await people(tx, u.id), used = await usedNames(tx, u.id, all), pools = new Map<string, NamePool>();
  let signed = 0;
  for (const club of clubs) {
    const squad = squads.get(club.id)!, cost = (await academyCosts(tx, u.id, club.id, u.day))[USUAL_LEVEL - 1]! / 2n;
    await openAccounts(tx, [club.id]);
    if ((await balance(tx, club.id, 'cash')) < cost * BigInt(AI_TRYOUT.cushion)) continue;
    let names = pools.get(club.country);
    if (!names) pools.set(club.country, (names = poolOf(all, club.country)));
    const candidates = drawCandidates({ seed: u.seed, day: u.day, club, squad, investment: invested.get(club.id) ?? USUAL_LEVEL, focus: 'any', names, used });
    await lockAccounts(tx, [club.id]);
    const paid = await postTransaction(tx, { clubId: club.id, worldDay: u.day, description: 'Peneira da base', idempotencyKey: `tryout:${u.day}`, entries: [{ account: 'academy', cents: cost }, { account: 'cash', cents: -cost }] });
    if (paid.replayed) continue;
    const best = [...candidates].sort((a, b) => b.potentialLow + b.potentialHigh - a.potentialLow - a.potentialHigh || a.number - b.number)[0]!;
    const year = yearOf(u.day), home = homeOf(club, year - yearOf(best.draft.birthDate)), mates = squad.filter((x) => x.category === home);
    const level = levelOf(best.draft.attributes as never, best.draft.position as Position);
    // Quem não melhora a equipe, não cabe nela ou não cabe na folha fica de fora; a peneira já foi paga.
    if (mates.length >= SQUAD[home].max || (mates.length && level < middle(mates.map((x) => x.level)))) continue;
    if (squad.reduce((n, x) => n + BigInt(x.wage), BigInt(best.wageCentsMonth)) > (await payrollCeiling(tx, club.id))) continue;
    const tryout = await recordTryout(tx, u.id, club.id, { heldOn: u.day, closesOn: u.day, focus: 'any', reach: 'regional', costCents: String(cost) }, [best]);
    const playerId = await enrol(tx, { universeId: u.id, seed: u.seed, day: u.day, club, home, candidate: best, until: `${year + 3}-01-01` });
    await markSigned(tx, tryout, best.number, playerId, u.day);
    signed++;
  }
  return signed;
}
