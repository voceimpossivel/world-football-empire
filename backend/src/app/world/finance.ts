import { effectOfClub } from '../executives.ts';
import { scandalSponsorFactor } from '../scandal.ts';
import { boardSponsorFactor } from '../board-money.ts';
import type { Tx } from '../../platform/db.ts';
import { AppError } from '../../platform/errors.ts';
import { cupRounds, roundsOf, stagedProgress, stageSizes, standings, titlePath, type Regulation } from '../../modules/competitions/contract.ts';
import { GROUND, INVESTMENT, investmentAt, investmentsOn, orderPitch, pitchesOn, setInvestment, USUAL_LEVEL, usualPitches, worksOn } from '../../modules/academy/contract.ts';
import { monthlyWages, payroll } from '../../modules/contracts/contract.ts';
import { claimMonth, lockAccounts, markets, openAccounts, positions, postedKeys, postMany, recoveries, type Position, type Posting, type Recovery } from '../../modules/finance/contract.ts';
import { recordAttendance, recordGates, type Crowd, type GateReport } from '../../modules/matches/contract.ts';
import { aiCrewOf, aiCrewUndecided, clubsWithPost, decideAiCrew, JOBS, LEVELS, monthlyCrew, monthlyPosts, POST_EFFECT, POSTS, type Level, type Post } from '../../modules/staff/contract.ts';
import type { Profile } from '../universe/generate.ts';
import { monthsBetween, reviewDebts, type MonthEnd } from './debts.ts';
import { sectorPricesOf, ticketPricesOf, venuesOf } from '../../modules/infrastructure/contract.ts';
import { attendanceAway, distance } from './stadium-rules.ts';
import { groundOf, groundsOf, showIncome, type Grounds } from './stadiums.ts';
import { aiCrewLevel,
  unseenLeague, academyCost, attendance, cents, closeBooks, creditLimit, crewWage, cupPrize, draw, form, appealOf, decisive, DEMAND, aiPercent, aiSectorPrices, crowdBySector, gateMoney, gatePrice, type Occasion, leagueContext, marketSize, operatingCost, postWage, prize, projectedRevenue, referenceRevenue, revenueBase, RULES, scheduled,
  academyChoice, sponsorship, stadiumUpkeep, suggestedPayroll, ticketPrice, tvShare, type Books, type ClubEconomy, type Gate, type LeagueContext, type Prize,
} from './economy.ts';
import { settleSponsorDeal, sponsorDeals, SPONSOR_PLANS } from '../../modules/finance/contract.ts';
import { earnings, leagueShare, PRIZE_TABLES } from './prize-money.ts';

/** Um sub-20 sozinho custa um quarto da base de três equipes. */
export const LEAN_ACADEMY = .25;
/** Divisões nacionais de um país que o jogo mostra por inteiro. */
const PYRAMID = 4;
interface Club extends ClubEconomy { /** Quanto da despesa usual da base o clube tem: 0 sem base, LEAN_ACADEMY só com o sub-20, 1 com a base inteira. */ youth: number; id: string; name: string; countryId: string; teamId: string | null; editionId: string | null; seat: number }
interface League { context: LeagueContext; /** Do cabeça de chave 1 em diante. */ clubs: Club[] }

/** Clubes do universo com a divisão da temporada (ano civil do dia) e as ligas profissionais. */
export async function economy(tx: Tx, universeId: string, day: string, save: boolean): Promise<{ clubs: Map<string, Club>; leagues: Map<string, League>; grounds: Grounds }> {
  const { rows } = await tx.query<Club>(
    `SELECT c.id, c.name, c.country_id "countryId", c.reputation, c.profile, c.stadium_capacity capacity, t.id "teamId", CASE WHEN EXISTS (SELECT 1 FROM clubs.team y WHERE y.club_id = c.id AND y.category IN ('men_u17', 'men_u15') AND y.closed_on IS NULL) THEN 1 WHEN EXISTS (SELECT 1 FROM clubs.team y WHERE y.club_id = c.id AND y.category <> 'men_first' AND y.closed_on IS NULL) THEN $3::float8 ELSE 0 END::float8 youth, l.edition_id "editionId", l.tier, coalesce(l.seed, 0) seat
     FROM clubs.club c LEFT JOIN clubs.team t ON t.club_id = c.id AND t.category = 'men_first'
     LEFT JOIN LATERAL (SELECT e.edition_id, k.tier, e.seed FROM competitions.entry e JOIN competitions.edition d ON d.id = e.edition_id JOIN competitions.competition k ON k.id = d.competition_id
       WHERE e.team_id = t.id AND e.league_season = $2) l ON true
     WHERE c.universe_id = $1 ORDER BY c.id`, [universeId, day.slice(0, 4), LEAN_ACADEMY]);
  const invested = await investmentsOn(tx, universeId, day);
  const all = rows.map((c) => ({ ...c, market: 1, academy: investmentAt(invested.get(c.id) ?? USUAL_LEVEL).cost * c.youth }));
  // O gerador sorteia a riqueza de cada país, mas o banco só a mostra na folha dos clubes: é dela que sai o tamanho do mercado.
  const sizes = await markets(tx, universeId, [...new Set(all.map((c) => c.countryId))].sort(), async (missing) => {
    const wages = await monthlyWages(tx, all.map((c) => c.id), day);
    return new Map(missing.map((country) => {
      const own = all.filter((c) => c.countryId === country && wages.has(c.id));
      return [country, marketSize(own.map((c) => ({ paid: Number(wages.get(c.id)) * 12 / 100, usual: referenceRevenue(c) * RULES.openingPayroll })))];
    }));
  }, save);
  const grounds = await groundsOf(tx, universeId), sectorPrices = await sectorPricesOf(tx, universeId);
  // Abaixo da quarta divisão não há campeonato nacional: é o caso dos pequenos do Brasil. Nos outros países, quem está sem liga joga uma que o jogo não mostra.
  const depth = new Map<string, number>();
  for (const c of all) depth.set(c.countryId, Math.max(depth.get(c.countryId) ?? 0, c.tier ?? 0));
  for (const c of all) {
    if (c.tier === null && c.teamId !== null) c.unseenLeague = depth.get(c.countryId)! < PYRAMID;
    c.market = sizes.get(c.countryId)!;
    const { upkeep, rent } = groundOf(grounds, c.id);
    const at = grounds.stadiums.get(grounds.homes.get(c.id)?.stadiumId ?? '');
    Object.assign(c, { upkeep, rent, sectors: at?.sectors ?? null, city: at?.cityPeople ?? null, services: at?.services ?? 0, added: at?.addedSeats ?? 0, synthetic: at?.surface === 'synthetic', sectorPrices: sectorPrices.get(c.id), shows: showIncome(grounds, c.id, c.market) });
  }
  const groups = new Map<string, Club[]>();
  for (const c of all) if (c.editionId) groups.set(c.editionId, [...(groups.get(c.editionId) ?? []), c]);
  return {
    clubs: new Map(all.map((c) => [c.id, c])), grounds,
    leagues: new Map([...groups].map(([id, clubs]) => [id, { context: leagueContext(clubs), clubs: clubs.sort((a, b) => a.seat - b.seat) }])),
  };
}

/** Mede e grava o mercado dos países que ainda não têm medida. Em universo novo, na fundação; nos antigos, o primeiro fechamento de mês faz isto. */
export async function measureMarkets(tx: Tx, universeId: string, day: string): Promise<void> { await economy(tx, universeId, day, true); }

/** Receita anual projetada, em centavos, supondo que o clube termine na posição em que largou como cabeça de chave. */
function projected(c: Club, leagues: Map<string, League>): bigint {
  const l = c.editionId ? leagues.get(c.editionId)! : null;
  return cents(projectedRevenue(c, l?.context ?? null, l ? l.clubs.indexOf(c) + 1 : 1));
}

interface Fixture {
  format: string | null; region: string | null; tier: number | null; country: string | null; stage: string | null; round: number | null; rounds: number | null;
  matchId: string; fixtureId: string; home: string; away: string; friendly: boolean;
  hPoints: number; hPlayed: number; hRecent: number; hLast: number; aPoints: number; aPlayed: number; aRecent: number; aLast: number;
}

/**
 * Público e bilheteria das partidas profissionais concluídas no dia, para o mandante. A base não cobra ingresso.
 * Amistoso rende metade do público a metade do preço. Mandante sem estádio conhecido não tem público registrado. Repetir não tem efeito.
 */
export async function matchdayRevenue(tx: Tx, universeId: string, day: string): Promise<{ matches: number; spectators: number }> {
  const none = { matches: 0, spectators: 0 };
  // Forma: resultados de rodadas anteriores da mesma edição. Pela rodada, o resultado de hoje nunca entra, já consumido ou não.
  const side = (team: string, p: string): string => `CROSS JOIN LATERAL (
    SELECT coalesce(sum(pts), 0)::int "${p}Points", count(*)::int "${p}Played", coalesce(sum(pts) FILTER (WHERE n <= 5), 0)::int "${p}Recent", (count(*) FILTER (WHERE n <= 5))::int "${p}Last" FROM (
      SELECT CASE WHEN r.home_score = r.away_score THEN 1 WHEN (r.home_score > r.away_score) = (r.home_team_id = ${team}) THEN 3 ELSE 0 END pts, row_number() OVER (ORDER BY r.round DESC, r.attempt DESC) n
      FROM competitions.result r WHERE r.edition_id = f.edition_id AND r.round < f.round AND ${team} IN (r.home_team_id, r.away_team_id)) x) ${p}`;
  const { rows: games } = await tx.query<Fixture>(
    `SELECT m.id "matchId", f.id "fixtureId", th.club_id home, ta.club_id away, f.edition_id IS NULL friendly, f.stage, f.round, k.format, k.region, k.tier, k.country_id country, (SELECT max(x.round) FROM calendar.fixture x WHERE x.edition_id = f.edition_id) rounds, h.*, a.* FROM calendar.fixture f JOIN matches.match m ON m.fixture_id = f.id AND m.status = 'completed'
     JOIN clubs.team th ON th.id = f.home_team_id AND th.category = 'men_first' AND th.club_id IS NOT NULL JOIN clubs.team ta ON ta.id = f.away_team_id
     LEFT JOIN competitions.edition e ON e.id = f.edition_id LEFT JOIN competitions.competition k ON k.id = e.competition_id
     ${side('f.home_team_id', 'h')} ${side('f.away_team_id', 'a')}
     WHERE f.universe_id = $1 AND f.world_day = $2 AND NOT EXISTS (SELECT 1 FROM matches.attendance x WHERE x.match_id = m.id) ORDER BY m.id`, [universeId, day]);
  if (!games.length) return none;
  const seed = await seedOf(tx, universeId), { clubs, grounds } = await economy(tx, universeId, day, true), venues = await venuesOf(tx, games.map((g) => g.fixtureId)), ambassadors = await clubsWithPost(tx, universeId, 'ambassador', day, day), prices = await ticketPricesOf(tx, games.map((g) => g.home));
  const crowds: Crowd[] = [], reports: GateReport[] = [], postings: Posting[] = [];
  for (const g of games) {
    const home = clubs.get(g.home)!, away = clubs.get(g.away)!;
    if (!home.capacity) continue;
    // Onde foi jogado ficou decidido na abertura do dia. Sem registro, a casa.
    const own = grounds.homes.get(home.id), venue = venues.get(g.fixtureId), moved = venue && own && venue.stadium.id !== own.stadiumId ? grounds.stadiums.get(venue.stadium.id)! : null;
    const what = occasionOf(g), charged = what && (prices.get(home.id)?.[decisive(what) ? 'decisive' : what.kind] ?? (own?.control === 'ai' ? aiPercent(appealOf(what)) : 100));
    const sectorPrices = own?.control === 'ai' && what ? aiSectorPrices(appealOf(what)) : home.sectorPrices;
    const gateOf: Gate = {
      home: { ...home, sectorPrices }, awayReputation: away.reputation, friendly: g.friendly,
      homeForm: form({ points: g.hPoints, played: g.hPlayed }, { points: g.hRecent, played: g.hLast }),
      awayForm: form({ points: g.aPoints, played: g.aPlayed }, { points: g.aRecent, played: g.aLast }),
      // O nome do clube é único no universo e a equipe joga no máximo uma vez por dia.
      luck: draw(`${seed}:publico:${day}:${home.name}`),
      crowd: ambassadors.has(home.id) ? POST_EFFECT.ambassador : 1,
      ...(what ? { appeal: appealOf(what) } : {}), ...(venue ? { weather: DEMAND.rain[venue.weather.rain] } : {}), ...(charged && charged !== 100 ? { price: charged / 100 } : {}),
    };
    const spectators = moved ? attendanceAway(gateOf, moved.capacity, distance(grounds.stadiums.get(own!.stadiumId)!, moved)) : attendance(gateOf);
    crowds.push({ matchId: g.matchId, capacity: moved?.capacity ?? home.capacity, spectators });
    const gate = (moved ? BigInt(spectators) * BigInt(gatePrice(gateOf)) : BigInt(gateMoney(gateOf))) * 100n;
    if (gate > 0n) postings.push({
      clubId: home.id, worldDay: day, description: `Bilheteria: ${spectators.toLocaleString('pt-BR')} pagantes contra ${away.name}`, idempotencyKey: `gate:${g.matchId}`,
      entries: [{ account: 'cash', cents: gate }, { account: 'tickets', cents: -gate }],
    });
    // O aluguel sai da bilheteria do próprio jogo, e por isso o caixa sempre dá. O que vai para dono que não é clube deixa o jogo.
    const rent = gate * BigInt(venue?.rentPermille ?? 0) / 1000n;
    // O borderô compara com o mesmo jogo ao preço de costume.
    const { price: _, ...usual } = gateOf;
    const usualSpectators = moved ? attendanceAway(usual, moved.capacity, distance(grounds.stadiums.get(own!.stadiumId)!, moved)) : attendance(usual);
    reports.push({
      matchId: g.matchId, capacity: moved?.capacity ?? home.capacity, pricePercent: charged ?? 100, priceCents: String(gatePrice(gateOf) * 100), revenueCents: String(gate), rentCents: String(rent),
      usualSpectators, usualRevenueCents: String((moved ? BigInt(usualSpectators) * BigInt(gatePrice(usual)) : BigInt(gateMoney(usual))) * 100n),
      sectors: moved ? null : crowdBySector(gateOf, spectators),
    });
    if (rent > 0n) {
      const at = grounds.stadiums.get(venue!.stadium.id)!, keepers = grounds.keepers.get(at.id) ?? [];
      postings.push({ clubId: home.id, worldDay: day, description: `Aluguel de ${at.name} contra ${away.name}`, idempotencyKey: `rent:${g.matchId}`, entries: [{ account: 'rent', cents: rent }, { account: 'cash', cents: -rent }] });
      const share = keepers.length ? rent / BigInt(keepers.length) : 0n;
      if (share > 0n) for (const k of keepers) postings.push({ clubId: k.clubId, worldDay: day, description: `${home.name} alugou ${at.name}`, idempotencyKey: `rented:${g.matchId}`, entries: [{ account: 'cash', cents: share }, { account: 'stadium_rental', cents: -share }] });
    }
  }
  await openAccounts(tx, [...new Set(postings.map((p) => p.clubId))]);
  await recordAttendance(tx, crowds);
  await recordGates(tx, reports);
  await postMany(tx, postings);
  return { matches: crowds.length, spectators: crowds.reduce((n, c) => n + c.spectators, 0) };
}

/** Que jogo é este para a torcida; nulo no amistoso. Torneio sem país é continental ou mundial. */
export function occasionOf(f: { friendly: boolean; format: string | null; region: string | null; tier: number | null; country: string | null; stage: string | null; round: number | null; rounds: number | null }): Occasion | null {
  if (f.friendly) return null;
  return { kind: f.region !== null ? 'regional' : f.country === null ? 'continental' : f.tier !== null || f.format === 'league' ? 'league' : 'cup', stage: f.stage, progress: f.rounds && f.round && f.rounds > 1 ? (f.round - 1) / (f.rounds - 1) : .5 };
}

async function seedOf(tx: Tx, universeId: string): Promise<string> {
  const u = (await tx.query<{ seed: string | null }>('SELECT seed FROM world.universe WHERE id = $1', [universeId])).rows[0];
  if (!u) throw new AppError('invalid_request', ['universeId']);
  if (u.seed === null) throw new Error(`universe ${universeId} has no seed`);
  return u.seed;
}

/**
 * Fecha o mês de todos os clubes do universo: TV, patrocínio e prêmios de liga encerrada; folha, estádio, funcionamento, base e juros;
 * empréstimo, atraso, parcelas e amortização conforme o caixa; por fim, os acordos de dívida que começam ou acabam. lastDay precisa ser o último dia do mês. Mês já fechado: closed false, nada muda.
 */
export async function closeMonth(tx: Tx, universeId: string, lastDay: string): Promise<{ closed: boolean; postings: number }> {
  const date = new Date(`${lastDay}T00:00:00Z`);
  if (date.toJSON()?.slice(0, 10) !== lastDay || new Date(date.getTime() + 86_400_000).getUTCDate() !== 1) throw new RangeError(`${lastDay} não é o último dia de um mês`);
  const label = lastDay.slice(0, 7), firstDay = `${label}-01`;
  if (!(await claimMonth(tx, universeId, firstDay))) return { closed: false, postings: 0 };
  const { clubs, leagues } = await economy(tx, universeId, lastDay, true), ids = [...clubs.keys()];
  await openAccounts(tx, ids);
  await lockAccounts(tx, ids);

  const place = new Map<string, number>(), byTeam = new Map([...clubs.values()].map((c) => [c.teamId, c]));
  for (const [editionId, l] of leagues) {
    const table = (await currentOrder(tx, editionId))?.map((team) => byTeam.get(team)!) ?? l.clubs;
    for (const [i, c] of table.entries()) place.set(c.id, i + 1);
  }
  const prizes = await leaguePrizes(tx, universeId, Number(lastDay.slice(0, 4)), clubs, byTeam);
  for (const pay of [cupPrizes, realCupPrizes]) for (const [id, list] of await pay(tx, universeId, Number(lastDay.slice(0, 4)), clubs, byTeam)) prizes.set(id, [...(prizes.get(id) ?? []), ...list]);
  const wages = await payroll(tx, ids, firstDay, lastDay), books = await positions(tx, ids, lastDay), posts = await monthlyPosts(tx, universeId, firstDay, lastDay), crew = await monthlyCrew(tx, universeId, firstDay, lastDay);
  const year = Number(lastDay.slice(0, 4)), undecided = await aiCrewUndecided(tx, universeId, year);
  if (undecided.length) {
    const money = await financialHealth(tx, undecided);
    await decideAiCrew(tx, universeId, year, new Map(undecided.map((id) => { const h = money.get(id)!;
      return [id, aiCrewLevel(clubs.get(id)!.reputation, { base: Number(h.baseCents) / 100, cash: Number(h.cashCents) / 100, troubled: h.payablesCents > 0n || h.recovery !== null })] as const; })));
  }
  // Três funções, pelo mesmo preço que a pessoa paga.
  for (const [id, level] of await aiCrewOf(tx, universeId, year)) crew.set(id, (crew.get(id) ?? 0n) + cents(crewWage(level, clubs.get(id)!) * JOBS.length));
  const deals = new Map((await recoveries(tx, ids, { open: true })).map((r) => [r.clubId, r])), ends: MonthEnd[] = [];
  const sponsors = await sponsorMonth(tx, ids, Number(lastDay.slice(0, 4)));
  const postings = ids.flatMap((id): Posting[] => {
    const c = clubs.get(id)!, unseen = unseenLeague(clubs.get(id)!), b = books.get(id)!, league = c.editionId ? leagues.get(c.editionId)! : null;
    const deal = deals.get(id), base = revenueBase(b.revenueCents, fullYear(b.firstDay, lastDay), projected(c, leagues));
    const drafts = closeBooks(booksOf(b, deal), {
      label, wages: wages.get(id) ?? 0n, posts: posts.get(id) ?? 0n, crew: crew.get(id) ?? 0n, prizes: prizes.get(id) ?? [],
      tv: league ? cents(tvShare(league.context, place.get(id)!) / 12) : 0n, unseen: { tv: cents(unseen.tv / 12), tickets: cents(unseen.tickets / 12) }, sponsorship: cents(sponsorship(c) * (sponsors.share.get(id) ?? 1) / 12) + (sponsors.bonus.get(id) ?? 0n),
      stadium: cents(stadiumUpkeep(c) / 12), operations: cents(operatingCost(c) / 12), academy: cents(academyCost(c) / 12),
      creditLimit: deal ? 0n : creditLimit(base), ...(deal ? { installment: b.settlementCents - scheduled(deal, monthsBetween(deal.since, lastDay)) } : {}),
    });
    const owed = (account: string, before: bigint): bigint => drafts.reduce((n, d) => d.entries.reduce((m, e) => (e.account === account ? m - e.cents : m), n), before);
    ends.push({ clubId: id, base, before: b.distressSince, inDeal: !!deal, loans: owed('loans', b.loansCents), payables: owed('payables', b.payablesCents), settlement: owed('settlement', b.settlementCents) });
    return drafts.map((d) => ({ clubId: id, worldDay: lastDay, description: d.description, idempotencyKey: d.key, entries: d.entries }));
  });
  await postMany(tx, postings);
  await reviewDebts(tx, universeId, lastDay, ends);
  return { closed: true, postings: postings.length };
}

/** Patrocínio escolhido: a parte fixa do ano e, quando a liga do contrato acaba, o bônus de quem chegou onde prometeu. */
async function sponsorMonth(tx: Tx, clubIds: string[], year: number): Promise<{ share: Map<string, number>; bonus: Map<string, bigint> }> {
  const share = new Map((await sponsorDeals(tx, clubIds, { year })).map((d) => [d.clubId, SPONSOR_PLANS[d.plan].fixed as number])), bonus = new Map<string, bigint>();
  const open = await sponsorDeals(tx, clubIds, { open: true });
  if (!open.length) return { share, bonus };
  const done = (await tx.query<{ clubId: string; year: number; position: number }>(
    `SELECT t.club_id "clubId", e.league_season::int AS year, s.position FROM clubs.team t
     JOIN competitions.entry e ON e.team_id = t.id AND e.league_season IS NOT NULL JOIN competitions.edition d ON d.id = e.edition_id AND d.state = 'finished'
     JOIN competitions.final_standing s ON s.edition_id = d.id AND s.team_id = t.id
     WHERE t.club_id = ANY($1::bigint[]) AND t.category = 'men_first'`, [open.map((d) => d.clubId)])).rows;
  for (const d of open) {
    const end = done.find((x) => x.clubId === d.clubId && x.year === d.year);
    if (!end) continue;
    const won = end.position <= d.need;
    await settleSponsorDeal(tx, d.clubId, d.year, won);
    if (won) bonus.set(d.clubId, (bonus.get(d.clubId) ?? 0n) + d.bonusCents);
  }
  return { share, bonus };
}

/** Tamanho do mercado de cada país do universo. */
export const marketSizes = async (tx: Tx, universeId: string, day: string): Promise<Map<string, number>> =>
  new Map([...(await economy(tx, universeId, day, false)).clubs.values()].map((c) => [c.countryId, c.market]));

/** Quanto o patrocínio deste clube rende num ano inteiro, no contrato fixo, em centavos. */
export async function sponsorshipYear(tx: Tx, universeId: string, clubId: string, day: string): Promise<bigint> {
  const base = cents(sponsorship((await economy(tx, universeId, day, false)).clubs.get(clubId)!));
  // Diretor financeiro: até ±5% conforme as finanças dele (dirigentes contratáveis).
  const effect = await effectOfClub(tx, clubId, 'director', 'sponsor') * await scandalSponsorFactor(tx, clubId, day) * await boardSponsorFactor(tx, clubId, day); // escândalo corta por um ano; ultimato da diretoria corta a verba
  return (base * BigInt(Math.round(effect * 10_000))) / 10_000n;
}

/** O salário que cada cargo pede hoje neste clube, em centavos por mês. */
export async function postWages(tx: Tx, universeId: string, clubId: string, day: string): Promise<Record<Post, bigint>> {
  const { clubs, leagues } = await economy(tx, universeId, day, false), c = clubs.get(clubId)!;
  const homeGames = (c.editionId ? leagues.get(c.editionId)!.clubs.length - 1 : 0) + 3; // e uns três de copa
  return Object.fromEntries(POSTS.map((p) => [p, BigInt(postWage(p, c, homeGames, POST_EFFECT[p])) * 100n])) as Record<Post, bigint>;
}

/** O que cada nível de investimento na base custa hoje a este clube, em centavos por mês, do 1 ao 5. */
/** youth: para orçar uma base que o clube ainda não tem. */
export async function academyCosts(tx: Tx, universeId: string, clubId: string, day: string, youth?: number): Promise<bigint[]> {
  const c = (await economy(tx, universeId, day, false)).clubs.get(clubId)!;
  return INVESTMENT.map((i) => cents(academyCost({ ...c, academy: i.cost * (youth ?? c.youth) }) / 12));
}

/** Um campo de treino custa parte do gasto usual da base num ano, seja qual for o investimento. */
export const pitchPrice = (costs: readonly bigint[]): bigint => costs[USUAL_LEVEL - 1]! * 12n * BigInt(Math.round(GROUND.price * 100)) / 100n;
/** Quantos campos além dos usuais para o seu tamanho cada perfil quer. O limite impede que o mundo inteiro acabe com o centro cheio. */
const MORE_PITCHES: Record<Profile, number> = { developer: 2, investor: 2, seller: 1, buyer: 1, traditional: 1, conservative: 0, rebuilding: 0, indebted: 0 };

/** Em 31/12, cada clube da IA decide o investimento na base do ano que vem, e se constrói um campo. Só grava quando o nível muda. */
export async function turnAcademies(tx: Tx, universeId: string, day: string): Promise<void> {
  const { clubs } = await economy(tx, universeId, day, false), now = await investmentsOn(tx, universeId, day), startsOn = `${Number(day.slice(0, 4)) + 1}-01-01`;
  const ai = (await tx.query<{ id: string }>(`SELECT id FROM clubs.club WHERE universe_id = $1 AND control = 'ai' ORDER BY id`, [universeId])).rows.map((r) => r.id);
  const money = await financialHealth(tx, ai), pitches = await pitchesOn(tx, universeId, day), building = await worksOn(tx, universeId, day), works: { id: string; cost: bigint }[] = [];
  for (const id of ai) {
    if (!clubs.get(id)!.youth) continue;
    const c = clubs.get(id)!, h = money.get(id)!, costs = INVESTMENT.map((i) => academyCost({ ...c, academy: i.cost * c.youth }) / 12);
    const level = INVESTMENT[academyChoice(c.profile, costs, USUAL_LEVEL - 1, { base: Number(h.baseCents) / 100, cash: Number(h.cashCents) / 100, troubled: h.payablesCents > 0n || h.recovery !== null })]!.level;
    if (level !== (now.get(id) ?? USUAL_LEVEL)) await setInvestment(tx, { universeId, clubId: id, startsOn, level });
    const have = pitches.get(id), cost = pitchPrice(costs.map((x) => cents(x)));
    if (have === undefined || building.has(id) || have >= Math.min(GROUND.most, usualPitches(c.reputation) + MORE_PITCHES[c.profile]) || h.payablesCents > 0n || h.recovery !== null) continue;
    // Com a mesma folga que pede para investir mais na base.
    if (Number(h.cashCents - cost) / 100 >= Number(h.baseCents) / 100 * RULES.ambitionReserve) works.push({ id, cost });
  }
  if (!works.length) return;
  await openAccounts(tx, works.map((w) => w.id));
  await lockAccounts(tx, works.map((w) => w.id));
  const paid = await postMany(tx, works.map((w) => ({ clubId: w.id, worldDay: day, description: 'Novo campo no centro de treinamento da base', idempotencyKey: `pitch:${day}`, entries: [{ account: 'academy', cents: w.cost }, { account: 'cash', cents: -w.cost }] })));
  if (paid.some((p) => p.replayed)) throw new Error(`pitches of ${day} were already paid`);
  const readyOn = new Date(Date.parse(`${day}T00:00:00Z`) + GROUND.days * 86_400_000).toISOString().slice(0, 10);
  for (const w of works) await orderPitch(tx, { clubId: w.id, orderedOn: day, readyOn, costCents: String(w.cost) });
}

const booksOf = (b: Position, deal: Recovery | undefined): Books => ({ cash: b.cashCents, loans: b.loansCents, payables: b.payablesCents, settlement: b.settlementCents, deal: deal ?? null });
/** Equipes na ordem da tabela, se a divisão já começou e tem uma tabela só. Com vários grupos, não há ordem entre eles: nulo. */
async function currentOrder(tx: Tx, editionId: string): Promise<string[] | null> {
  const e = (await tx.query<{ staged: boolean }>(`SELECT regulation_id IS NOT NULL staged FROM competitions.edition WHERE id = $1 AND state <> 'scheduled' AND num_nonnulls(table_rule_id, regulation_id) = 1`, [editionId])).rows[0];
  if (!e) return null;
  if (!e.staged) return (await standings(tx, editionId)).map((s) => s.teamId);
  const { stages, annual } = await stagedProgress(tx, editionId), { groups } = stages[0]!;
  if (annual) return annual.map((s) => s.teamId);
  return groups.length === 1 ? groups[0]!.map((s) => s.teamId) : null;
}
/** Um ano inteiro de lançamentos até o dia. */
const fullYear = (first: string | null, day: string): boolean => first !== null && Date.parse(day) - Date.parse(first) >= 364 * 86_400_000;

/** Prêmios de ligas profissionais encerradas e ainda não pagos. A temporada anterior entra para o caso de uma liga que terminou atrasada. */
async function leaguePrizes(tx: Tx, universeId: string, year: number, clubs: Map<string, Club>, byTeam: Map<string | null, Club>): Promise<Map<string, Prize[]>> {
  const { rows } = await tx.query<{ e: string; team: string; tier: number; k: string; name: string }>(
    `SELECT e.id e, e.season || ':' || c.name k, c.name, s.team_id team, c.tier FROM competitions.edition e JOIN competitions.competition c ON c.id = e.competition_id JOIN competitions.final_standing s ON s.edition_id = e.id
     WHERE e.universe_id = $1 AND e.season = ANY($2) AND e.state = 'finished' AND e.category = 'men_first' AND c.tier IS NOT NULL ORDER BY e.id, s.position`, [universeId, [String(year - 1), String(year)]]);
  const key = (editionId: string): string => `prize:${rows.find((r) => r.e === editionId)!.k}`, editions = [...new Set(rows.map((r) => r.e))];
  const paid = await postedKeys(tx, [...clubs.keys()], editions.map(key));
  const out = new Map<string, Prize[]>();
  for (const e of editions.filter((x) => !paid.has(key(x)))) {
    const table = rows.filter((r) => r.e === e).map((r) => ({ ...byTeam.get(r.team)!, tier: r.tier })), context = leagueContext(table), name = rows.find((r) => r.e === e)!.name;
    for (const [i, c] of table.entries()) out.set(c.id, [...(out.get(c.id) ?? []), { key: key(e), cents: cents(leagueShare(name, i + 1, table.length) === null ? prize(context, i + 1) : context.pot * RULES.prizes * leagueShare(name, i + 1, table.length)!) }]);
  }
  return out;
}

/** Prêmios de copa das fases alcançadas e ainda não pagas. Uma fase abre inteira de uma vez, então a chave dela vale para todos os clubes. */
async function cupPrizes(tx: Tx, universeId: string, year: number, clubs: Map<string, Club>, byTeam: Map<string | null, Club>): Promise<Map<string, Prize[]>> {
  const { rows } = await tx.query<{ e: string; k: string; name: string; n: number; regulation: Regulation | null; reached: number; teams: string[] }>(
    `WITH cup AS (SELECT e.id, e.season || ':' || c.name k, c.name, e.entrants n, g.body regulation, e.champion_team_id champion FROM competitions.edition e JOIN competitions.competition c ON c.id = e.competition_id
       LEFT JOIN competitions.regulation g ON g.id = e.regulation_id
       WHERE e.universe_id = $1 AND e.season = ANY($2) AND e.category = 'men_first' AND c.tier IS NULL AND NOT c.decider AND c.format <> 'league' AND e.entrants IS NOT NULL AND c.name <> ALL($3))
     SELECT cup.id e, k, name, n, regulation::text::jsonb regulation, t.round reached, array_agg(x.team::text ORDER BY x.team) teams FROM cup JOIN competitions.tie t ON t.edition_id = cup.id CROSS JOIN LATERAL (VALUES (t.home_team_id), (t.away_team_id)) x(team)
       WHERE t.round > 1 GROUP BY 1, 2, 3, 4, 5, 6
     UNION ALL SELECT id, k, name, n, regulation::text::jsonb, 0, ARRAY[champion::text] FROM cup WHERE champion IS NOT NULL ORDER BY 1, 6`, [universeId, [String(year - 1), String(year)], Object.keys(PRIZE_TABLES)]);
  const key = (r: { k: string; reached: number }): string => `prize:${r.k}:${r.reached || 'champion'}`;
  const paid = await postedKeys(tx, [...clubs.keys()], rows.map(key)), out = new Map<string, Prize[]>();
  // Quem joga para não cair não recebe por isso.
  for (const r of rows.filter((x) => !paid.has(key(x)) && (!x.regulation || !x.reached || titlePath(x.regulation).includes(x.reached)))) {
    const path = r.regulation && titlePath(r.regulation);
    const entrants = (await tx.query<{ t: string }>('SELECT team_id t FROM competitions.entry WHERE edition_id = $1 ORDER BY seed', [r.e])).rows.flatMap((x) => byTeam.get(x.t) ?? []);
    if (!entrants.length) continue; // torneio de seleções: nenhum clube recebe
    const rounds = path?.length ?? cupRounds(r.n), { pot } = leagueContext(entrants);
    // Com entrada em fases diferentes, vale a mesma conta: cada fase custa igual, dividida por quem chegou a ela.
    const amount = cents(r.regulation === null ? cupPrize(pot, rounds, r.reached || rounds + 1) : pot * RULES.cupPrizes / rounds / r.teams.length);
    for (const t of r.teams) {
      const { id } = byTeam.get(t)!;
      out.set(id, [...(out.get(id) ?? []), { key: key(r), cents: amount, description: r.reached ? `${r.name}: fase ${path ? path.indexOf(r.reached) + 1 : r.reached} de ${rounds} alcançada` : `${r.name}: título` }]);
    }
  }
  return out;
}

/** Prêmios das competições com premiação real publicada: o que cada campanha rendeu e ainda não foi pago. */
async function realCupPrizes(tx: Tx, universeId: string, year: number, clubs: Map<string, Club>, byTeam: Map<string | null, Club>): Promise<Map<string, Prize[]>> {
  const { rows: editions } = await tx.query<{ e: string; season: string; name: string; regulation: Regulation }>(
    `SELECT e.id e, e.season, c.name, g.body::text::jsonb regulation FROM competitions.edition e JOIN competitions.competition c ON c.id = e.competition_id JOIN competitions.regulation g ON g.id = e.regulation_id
     WHERE e.universe_id = $1 AND e.season = ANY($2) AND e.category = 'men_first' AND c.name = ANY($3) ORDER BY e.id`, [universeId, [String(year - 1), String(year)], Object.keys(PRIZE_TABLES)]);
  const due: { club: string; prize: Prize }[] = [];
  for (const { e, season, name, regulation } of editions) {
    const table = PRIZE_TABLES[name]!, sizes = stageSizes(regulation), byRound = new Map<number, string>();
    let first = 1;
    for (const s of regulation.stages) { if (s.kind === 'knockout') byRound.set(first, s.key); first += roundsOf(s, sizes.get(s.key)!); }
    const campaigns = new Map<string, { reached: Set<string>; ties: Map<string, boolean>; wins: Map<string, number>; draws: Map<string, number>; place?: { position: number; clubs: number } }>();
    const of = (team: string) => campaigns.get(team) ?? campaigns.set(team, { reached: new Set(), ties: new Map(), wins: new Map(), draws: new Map() }).get(team)!;
    const ties = await tx.query<{ round: number; home: string; away: string | null; winner: string | null }>(
      'SELECT round, home_team_id home, away_team_id away, winner_team_id winner FROM competitions.tie WHERE edition_id = $1 ORDER BY round, slot', [e]);
    for (const t of ties.rows) {
      const stage = byRound.get(t.round);
      // Quem avança sem jogar não recebe pela fase que pulou.
      if (!stage || t.away === null) continue;
      for (const team of [t.home, t.away]) { of(team).reached.add(stage); if (t.winner) of(team).ties.set(stage, t.winner === team); }
    }
    const games = await tx.query<{ stage: string; home: string; away: string; h: number; a: number }>(
      `SELECT stage, home_team_id home, away_team_id away, home_score h, away_score a FROM competitions.result WHERE edition_id = $1 AND stage IS NOT NULL ORDER BY round, slot, attempt`, [e]);
    const groups = new Set(regulation.stages.filter((s) => s.kind === 'groups').map((s) => s.key));
    const count = (map: Map<string, number>, stage: string): void => { map.set(stage, (map.get(stage) ?? 0) + 1); };
    for (const g of games.rows.filter((x) => groups.has(x.stage))) {
      for (const team of [g.home, g.away]) of(team).reached.add(g.stage);
      if (g.h === g.a) { count(of(g.home).draws, g.stage); count(of(g.away).draws, g.stage); } else count(of(g.h > g.a ? g.home : g.away).wins, g.stage);
    }
    const league = table.table?.stage;
    // A classificação só vale depois que a fase seguinte é sorteada.
    if (league && ties.rows.length) {
      const order = (await stagedProgress(tx, e)).stages.find((s) => s.key === league)?.groups[0] ?? [];
      order.forEach((s, i) => { of(s.teamId).place = { position: i + 1, clubs: order.length }; });
    }
    for (const [team, c] of [...campaigns].sort(([a], [b]) => a.localeCompare(b))) {
      const club = byTeam.get(team);
      if (!club) continue; // torneio de seleções: nenhum clube recebe
      for (const x of earnings(table, { ...c, tier: club.tier })) due.push({ club: club.id, prize: { key: `prize:${season}:${name}:${x.what}:${team}`, cents: cents(x.amount), description: `${name}: ${x.label}` } });
    }
  }
  const paid = await postedKeys(tx, [...clubs.keys()], due.map((d) => d.prize.key)), out = new Map<string, Prize[]>();
  for (const { club, prize: p } of due) if (!paid.has(p.key)) out.set(club, [...(out.get(club) ?? []), p]);
  return out;
}

export interface FinancialHealth {
  cashCents: bigint;
  /** Dívidas em valor positivo: empréstimos, contas em atraso e o que falta de um acordo. debtCents soma as três. */
  loansCents: bigint; payablesCents: bigint; settlementCents: bigint; debtCents: bigint;
  /** Salários mensais cheios dos contratos vigentes hoje. */
  payrollCents: bigint;
  /** Receita realizada nos últimos doze meses; menor que um ano normal enquanto o clube não tem um ano de razão. */
  revenue12mCents: bigint;
  /** Receita de um ano típico na divisão atual. Estimativa das regras, não promessa. */
  projectedRevenueCents: bigint;
  /** A menor das duas, quando há um ano de história: a que ampara crédito e folha. */
  baseCents: bigint;
  /** Folha mensal que o clube sustenta com as demais despesas e a dívida. */
  suggestedPayrollCents: bigint;
  /** Dia em que começou o aperto atual (contas em atraso), ou nulo. */
  distressSince: string | null;
  /** Acordo de dívida em curso. */
  recovery: Recovery | null;
}

/** Situação financeira no dia atual do universo de cada clube. Só lê. Clube inexistente não aparece no resultado. */
export async function financialHealth(tx: Tx, clubIds: string[]): Promise<Map<string, FinancialHealth>> {
  const { rows } = await tx.query<{ u: string; day: string; ids: string[] }>(
    `SELECT u.id u, u.current_day::text "day", array_agg(c.id::text ORDER BY c.id) ids FROM clubs.club c JOIN world.universe u ON u.id = c.universe_id WHERE c.id = ANY($1) GROUP BY u.id ORDER BY u.id`, [clubIds]);
  const out = new Map<string, FinancialHealth>();
  for (const { u, day, ids } of rows) {
    const { clubs, leagues } = await economy(tx, u, day, false);
    const wages = await monthlyWages(tx, ids, day), books = await positions(tx, ids, day);
    const deals = new Map((await recoveries(tx, ids, { open: true })).map((r) => [r.clubId, r]));
    for (const id of ids) {
      const c = clubs.get(id)!, b = books.get(id)!, year = projected(c, leagues), base = revenueBase(b.revenueCents, fullYear(b.firstDay, day), year);
      out.set(id, {
        cashCents: b.cashCents, loansCents: b.loansCents, payablesCents: b.payablesCents, settlementCents: b.settlementCents, debtCents: b.loansCents + b.payablesCents + b.settlementCents, payrollCents: wages.get(id) ?? 0n,
        revenue12mCents: b.revenueCents, projectedRevenueCents: year, baseCents: base, distressSince: b.distressSince, recovery: deals.get(id) ?? null,
        suggestedPayrollCents: suggestedPayroll(c, base, booksOf(b, deals.get(id))),
      });
    }
  }
  return out;
}
/** O que alguém da comissão técnica pede hoje neste clube, por nível, em centavos por mês. */
export async function crewWages(tx: Tx, universeId: string, clubId: string, day: string): Promise<Record<Level, bigint>> {
  const c = (await economy(tx, universeId, day, false)).clubs.get(clubId)!;
  return Object.fromEntries(LEVELS.map((l) => [l, BigInt(crewWage(l, c)) * 100n])) as Record<Level, bigint>;
}
