import { inTxAgain, type Db, type Tx } from '../../platform/db.ts';
import { assistantDay } from './assistant.ts';
import { noteDay } from './day-note.ts';
import { openEuro } from './euro.ts';
import { openEuropeanSeasons } from './europe-season.ts';
import { AppError } from '../../platform/errors.ts';
import { decisions, part } from './aside.ts';
import { seedOf } from '../../platform/seed.ts';
import { lockUniverse, lockDayStart, nextDay, startNextDay, type UniverseClock } from '../../modules/world/contract.ts';
import { completeMatch, createMatches, FORMATIONS, helpers, hurtInMatches, minutesPlayed, type NewMatch, type Orders } from '../../modules/matches/contract.ts';
import { closeEdition, conductOf, deciderOf, hasVar, isNeutral, type Conduct, type Regulation } from '../../modules/competitions/contract.ts';
import { processCards, suspendedIn } from '../../modules/discipline/contract.ts';
import { daysOut, processInjuries } from '../../modules/medical/contract.ts';
import { planDays, preparation, PREPARATION, groundGrowth, investmentAt, ceilingGainAt, investmentsOn, pitchesOn, processDay, processWeek, recordMinutes, updateEstimates, USUAL_LEVEL } from '../../modules/academy/contract.ts';
import { clubsWithPost, POST_EFFECT, recordPlans, restCount, type SavedPlan } from '../../modules/staff/contract.ts';
import { runConsumers } from '../consumers.ts';
import { chosenLineups, type ChosenLineup } from '../management.ts';
import { appointCoaches, benches, coachSide, helperSwaps, rested } from './coaches.ts';
import { payDay } from './installments.ts';
import { renewWatches } from '../watch.ts';
import { closeMonth, marketSizes, matchdayRevenue, turnAcademies } from './finance.ts';
import { settleGrounds } from './training-grounds.ts';
import { placeMatches, seekShows, settleStadiums, showRevenue } from './stadiums.ts';
import { lendingDay, giveTurn, owedTurns } from './lending.ts';
import { familyDay } from './families.ts';
import { tryoutDay } from './tryout.ts';
import { marketDay } from './market.ts';
import { watchDay } from '../watchlist.ts';
import { renewalDay } from './early-renewals.ts';
import { preContractDay } from './pre-contracts.ts';
import { benchedByClub, unrestDay } from './unrest.ts';
import { aiListingDay } from './ai-listing.ts';
import { turnReputation } from './health.ts';
import { boardDay } from './board.ts';
import { pressDay } from './press.ts';
import { aiWorks } from './works.ts';
import { endTenancies, finishWorks, floodedMatches, hardPitchMatches, surfacesOf } from '../../modules/infrastructure/contract.ts';
import { turnSeason } from './season.ts';
import { assistantEnvironment, crewDay } from './crew.ts';
import { moraleOn, motivation } from './morale.ts';
import { settlingOn } from './settling.ts';
import { nationalDay } from './nationals.ts';
import { unregisteredIn } from './registration.ts';
import { candidates, limitForeigners, pickLineup, toEngine } from './lineup.ts';
import { reinforce } from './shortage.ts';

/** Amistoso não tem regulamento próprio. */
const FRIENDLY = { half: 2700, subs: 5, length: 105, width: 68 };

export interface DayReport { closedDay: string; day: string; played: number; withoutScore: number }
export interface ClockOptions {
  /** Partidas simultâneas. Cada uma é um processo do motor. */
  parallel?: number;
  /** Só para testes: a ordem em que as partidas do dia são jogadas, que nunca pode mudar a história. */
  order?: (matches: string[]) => string[];
  /** Só para testes de queda: chamado entre as fases. */
  checkpoint?: (phase: 'created' | 'played' | 'consumed' | 'closing') => void | Promise<void>;
  /** O dia já falhou várias vezes: a decisão da inteligência artificial que falhar é deixada de lado (aside.ts). */
  aside?: boolean;
  /** Só para testes de falha: chamado depois de cada decisão, dentro dela. */
  inject?: (decision: string) => void;
}

const weekday = (day: string): number => new Date(`${day}T00:00:00Z`).getUTCDay();
const shift = (day: string, n: number): string => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

/**
 * Processa o dia corrente do universo e passa ao seguinte. Cada fase pode ser repetida: depois de uma queda, chamar de novo
 * aproveita as partidas já jogadas e refaz só o que falta. O dia só vira na última transação, junto com seus efeitos.
 */
export async function advanceDay(db: Db, universeId: string, o: ClockOptions = {}): Promise<DayReport> {
  const u = await openDay(db, universeId);
  await o.checkpoint?.('created');
  await playDay(db, u, o.parallel, o.order);
  await o.checkpoint?.('played');
  return closeDay(db, u, o);
}

/** Primeira fase: cria as partidas do dia, com as escalações de agora. `also` roda na mesma transação. */
export function openDay(db: Db, universeId: string, also?: (tx: Tx, u: UniverseClock) => Promise<void>): Promise<UniverseClock> {
  return inTxAgain(db, async (tx) => {
    await lockDayStart(tx, universeId, 'start');
    const clock = await lockUniverse(tx, universeId);
    await appointCoaches(tx, clock.id, clock.seed); // só faz algo em universo de antes dos treinadores
    await nationalDay(tx, clock);
    await settleGrounds(tx, clock.id); // idem, de antes dos centros de treinamento
    await settleStadiums(tx, clock.id); // idem, de antes dos estádios
    await endTenancies(tx, clock.id, clock.day); // antes de decidir onde se joga hoje
    await placeMatches(tx, clock);
    await prepareMatches(tx, clock); // depois do lugar: o piso do estádio é o da partida
    await also?.(tx, clock);
    return clock;
  });
}

/**
 * Antes de abrir o dia: cria e joga os jogos de quem pediu só o resultado, para o placar não esperar a preparação nem os jogos dos outros.
 * Vai junto quem divide atleta com eles no dia (as equipes dos mesmos clubes e adversários), e o resto é aberto depois, do mesmo jeito. Com seleção
 * em campo, que usa atletas de vários clubes, não se adianta nada. Pode ser repetido; openDay completa o que faltar.
 */
export async function playResultsFirst(db: Db, universeId: string, asked: (tx: Tx, u: UniverseClock) => Promise<ReadonlySet<string>>): Promise<number> {
  const ids = await inTxAgain(db, async (tx) => {
    await lockDayStart(tx, universeId, 'start');
    const clock = await lockUniverse(tx, universeId), clubs = await asked(tx, clock);
    if (!clubs.size) return [];
    await appointCoaches(tx, clock.id, clock.seed);
    await nationalDay(tx, clock);
    await settleGrounds(tx, clock.id);
    await settleStadiums(tx, clock.id);
    await placeMatches(tx, clock);
    return prepareMatches(tx, clock, clubs);
  });
  for (const id of ids) await completeMatch(db, id);
  return ids.length;
}

/** Segunda fase: joga na hora o que não tem hora marcada para ser jogado ao vivo. */
export async function playDay(db: Db, u: UniverseClock, parallel = 4, order: NonNullable<ClockOptions['order']> = (m) => m): Promise<number> {
  const pending = (await db.query<{ id: string }>(
    `SELECT m.id FROM matches.match m JOIN calendar.fixture f ON f.id = m.fixture_id WHERE f.universe_id = $1 AND f.world_day = $2 AND m.status = 'live'
       AND NOT EXISTS (SELECT 1 FROM matches.kickoff k WHERE k.match_id = m.id)
     -- A de clube de pessoa primeiro: quem pediu só o resultado está esperando por ela.
     ORDER BY EXISTS (SELECT 1 FROM clubs.team t JOIN clubs.club c ON c.id = t.club_id WHERE t.id IN (f.home_team_id, f.away_team_id) AND c.control = 'human') DESC, m.id`, [u.id, u.day])).rows;
  const queue = order(pending.map((m) => m.id));
  await Promise.all(Array.from({ length: Math.min(parallel, queue.length) }, async () => {
    for (let m; (m = queue.shift());) await completeMatch(db, m);
  }));
  return pending.length;
}

/** Última fase: com todas as partidas encerradas, entrega os resultados e fecha o dia em uma só transação. */
export async function closeDay(db: Db, u: UniverseClock, o: ClockOptions = {}): Promise<DayReport> {
  // Fila de contas, de presença ou de outro universo não segura este dia. Se faltar resultado daqui, closeMatches percebe, e o erro mostrado é o de origem.
  const stuck = await runConsumers(db).then(() => null, (e: unknown) => e);
  await o.checkpoint?.('consumed');

  return inTxAgain(db, async (tx) => {
    if ((await lockUniverse(tx, u.id)).day !== u.day) throw new AppError('conflict');
    const decide = decisions(tx, u, o);
    await noteDay(tx, u); // antes de tudo: o boletim de amanhã compara com este retrato
    const { hurt, ...games } = await closeMatches(tx, u, stuck).catch((e: unknown) => part(tx, 'games', o, () => Promise.reject(e)) as never);
    await processCards(tx, u.id, u.day);
    // Antes do cansaço do dia: o risco de lesão usa a condição com que cada um entrou em campo ou no treino.
    const crew = await crewDay(tx, u.id, u.day), { absent } = await processInjuries(tx, u, hurt, crew.care, await floodedMatches(tx, u.id, u.day), await hardPitchMatches(tx, u.id, u.day), (await tx.query<{ id: string }>(`SELECT m.id::text id FROM matches.match m JOIN calendar.fixture f ON f.id = m.fixture_id WHERE f.universe_id = $1 AND f.world_day = $2 AND f.edition_id IS NULL`, [u.id, u.day])).rows.map((r) => r.id));
    await processDay(tx, u.id, u.day, absent, crew.recoveryByTeam);
    await assistantDay(tx, u.id, u.day); // com o cansaço do fim do dia, decide a carga de amanhã
    if (weekday(u.day) === 0) await processWeek(tx, u.id, shift(u.day, -6), { ceilingByTeam: await youthCeiling(tx, u), daysOutByPlayer: await daysOut(tx, u.id, shift(u.day, -6), u.day), environmentByTeam: new Map([...await youthEnvironment(tx, u), ...await assistantEnvironment(tx, u.id, shift(u.day, -6), u.day)]), motivationByPlayer: await motivation(tx, u.id, u.day) });
    if (shift(u.day, 1).endsWith('-01')) await updateEstimates(tx, u.id, u.day, seedOf(u.seed, 'estimates', 'observers')); // sem o dia: cada observador erra sempre para o mesmo lado, e a faixa não pula de um mês para o outro
    await closeLeagues(tx, u);
    await openEuropeanSeasons(tx, u);
    await openEuro(tx, u);
    await part(tx, 'money', o, async () => { await matchdayRevenue(tx, u.id, u.day); await showRevenue(tx, u.id, u.day); });
    await finishWorks(tx, u.id, u.day);
    if (shift(u.day, 1).endsWith('-01')) { await part(tx, 'money', o, () => closeMonth(tx, u.id, u.day)); await decide('shows', async () => seekShows(tx, u, u.day, await marketSizes(tx, u.id, u.day))); await decide('works', () => aiWorks(tx, u, u.day)); }
    await part(tx, 'money', o, () => payDay(tx, u.id, u.day)); // parcelas e bônus que venceram
    await part(tx, 'money', o, () => renewWatches(tx, u.id, u.day)); // observações de potencial que seguem até parar
    await marketDay(tx, u, decide); // depois do mês fechado: a folha sai do caixa antes de qualquer compra
    await decide('renewals', () => renewalDay(tx, u));
    await preContractDay(tx, u, decide); // depois do mercado: quem foi vendido hoje já não está em fim de contrato com o antigo clube
    await part(tx, 'unrest', o, () => unrestDay(tx, u)); // depois das propostas do dia: a de um clube maior, recusada hoje, já pesa
    await part(tx, 'unrest', o, () => aiListingDay(tx, u)); // mensal: atleta de clube da IA que quer sair aparece como à venda
    await decide('tryouts', () => tryoutDay(tx, u)); // antes dos empréstimos, e depois do mês fechado: a peneira sai do caixa
    await decide('families', () => familyDay(tx, u)); // depois do mercado: quem foi vendido hoje já não é procurado
    await part(tx, 'loans', o, () => lendingDay(tx, u)); // depois das vendas do dia: quem saiu hoje já não é emprestado
    if (u.day.endsWith('-12-31')) { await turnReputation(tx, u.id, u.day); await turnAcademies(tx, u.id, u.day); await turnSeason(tx, u.id, u.day); }
    await decide('board', () => boardDay(tx, u)); // com os jogos, o dinheiro e a virada já gravados
    await part(tx, 'news', o, () => watchDay(tx, u.id, u.day)); // o que mudou com os atletas acompanhados
    await part(tx, 'news', o, () => pressDay(tx, u)); // por último: conta o que o dia acabou de gravar
    await o.checkpoint?.('closing');
    const day = await nextDay(tx, u.id, u.day);
    await startNextDay(tx, u.id); // só marca a hora do próximo, e só em universo com ritmo
    return { closedDay: u.day, day, ...games };
  });
}

/** Quem joga em casa tem a casa cheia a favor. O público real do jogo só é contado depois dele e não chega ao motor. */
const HOME_CROWD = 1;

/** O que o clube dá às equipes de base: campos do centro de treinamento, investimento e coordenador durante a semana inteira. */
async function youthEnvironment(tx: Tx, u: UniverseClock): Promise<Map<string, number>> {
  const led = await clubsWithPost(tx, u.id, 'youth_coordinator', shift(u.day, -6), u.day), invested = await investmentsOn(tx, u.id, shift(u.day, -6)), pitches = await pitchesOn(tx, u.id, shift(u.day, -6)), clubs = [...new Set([...led, ...invested.keys(), ...pitches.keys()])];
  if (!clubs.length) return new Map();
  const { rows } = await tx.query<{ id: string; club: string }>('SELECT t.id, t.club_id club FROM clubs.team t JOIN clubs.team_category k ON k.code = t.category WHERE t.club_id = ANY($1) AND k.max_age IS NOT NULL', [clubs]);
  return new Map(rows.map((r) => [r.id, (led.has(r.club) ? POST_EFFECT.youth_coordinator : 1) * investmentAt(invested.get(r.club) ?? USUAL_LEVEL).growth * (pitches.has(r.club) ? groundGrowth(pitches.get(r.club)!) : 1)]));
}

/** Pontos de teto por ano que cada equipe de base ganha com o investimento do clube. */
async function youthCeiling(tx: Tx, u: UniverseClock): Promise<Map<string, number>> {
  const invested = await investmentsOn(tx, u.id, shift(u.day, -6));
  const { rows } = await tx.query<{ id: string; club: string }>('SELECT t.id, t.club_id club FROM clubs.team t JOIN clubs.team_category k ON k.code = t.category WHERE t.club_id = ANY($1) AND k.max_age IS NOT NULL', [[...invested.keys()]]);
  return new Map(rows.map((r) => [r.id, ceilingGainAt(invested.get(r.club)!)]));
}

const formationOf = (mine?: ChosenLineup) => FORMATIONS[mine?.orders.find((o) => o.type === 0)?.a ?? 0]!;
/** As ordens da pessoa, se houver, e depois as trocas da comissão. */
const withHelp = (mine: ChosenLineup | undefined, swaps: Orders['commands']): Orders | null => (mine || swaps.length
  ? { userId: mine?.userId ?? null, commands: [...(mine?.orders ?? []), ...swaps] } : null);

/** Devolve as partidas criadas. Com `only`, cria só as desses clubes e as que dividem atleta com elas. */
async function prepareMatches(tx: Tx, u: UniverseClock, only?: ReadonlySet<string>): Promise<string[]> {
  let { rows } = await tx.query<{ homeClub: string | null; awayClub: string | null; id: string; home: string; away: string; key: string[]; half: number | null; subs: number; length: number; width: number; edition: string | null; stage: string | null; leg: number; firstHome: number | null; firstAway: number | null; regulation: Regulation | null; category: string; format: string | null; tier: number | null; region: string | null }>(
    `SELECT ht.club_id "homeClub", at.club_id "awayClub", f.id, f.home_team_id home, f.away_team_id away, r.half_seconds half, r.max_substitutions subs, r.pitch_length_m length, r.pitch_width_m width, f.edition_id edition, f.stage, f.attempt leg, o.home_score "firstHome", o.away_score "firstAway", g.body regulation, ht.category, k.format, k.tier, k.region,
       ARRAY[f.world_day::text, coalesce(h.name, 'seleção ' || hk.code), ht.category, coalesce(a.name, 'seleção ' || ak.code), at.category] key
     FROM calendar.fixture f JOIN clubs.team ht ON ht.id = f.home_team_id LEFT JOIN clubs.club h ON h.id = ht.club_id LEFT JOIN world.country hk ON hk.id = ht.country_id
     JOIN clubs.team at ON at.id = f.away_team_id LEFT JOIN clubs.club a ON a.id = at.club_id LEFT JOIN world.country ak ON ak.id = at.country_id
     LEFT JOIN competitions.edition e ON e.id = f.edition_id LEFT JOIN competitions.rule_set r ON r.id = e.rule_set_id
     LEFT JOIN competitions.regulation g ON g.id = e.regulation_id LEFT JOIN competitions.competition k ON k.id = e.competition_id
     LEFT JOIN competitions.result o ON f.attempt = 2 AND (o.edition_id, o.round, o.slot, o.attempt) = (f.edition_id, f.round, f.slot, 1)
     WHERE f.universe_id = $1 AND f.world_day = $2 AND NOT EXISTS (SELECT 1 FROM matches.match m WHERE m.fixture_id = f.id)
     ORDER BY ht.category COLLATE "C", key, f.id -- não por id: a fase seguinte de duas copas é marcada na ordem em que os jogos acabam, e quem escala primeiro fica com o atleta que serve às duas equipes
     `, [u.id, u.day]);
  if (only) rows = together(rows, only);
  if (!rows.length) return [];
  const teams = rows.flatMap((f) => [f.home, f.away]);
  // Quem já está escalado hoje, num jogo adiantado, não joga de novo.
  const fielded = await tx.query<{ id: string }>('SELECT l.player_id id FROM matches.lineup l JOIN matches.match m ON m.id = l.match_id JOIN calendar.fixture f ON f.id = m.fixture_id WHERE f.universe_id = $1 AND f.world_day = $2', [u.id, u.day]);
  const squads = await candidates(tx, teams, u.day), chosen = await chosenLineups(tx, teams, u.day), busy = new Set<string>(fielded.rows.map((r) => r.id)), bench = await benches(tx, teams, u.day), morale = await moraleOn(tx, squads, u.day), settling = await settlingOn(tx, teams, u.day);
  const prep = new Map([...await planDays(tx, teams, shift(u.day, -PREPARATION.days), u.day)].map(([team, days]) => [team, preparation(days)] as const));
  const banned = await suspendedIn(tx, rows.flatMap((f) => f.edition ?? [])), editionOf = new Map(rows.flatMap((f) => [[f.home, f.edition], [f.away, f.edition]] as const));
  const late = await unregisteredIn(tx, teams.map((teamId) => ({ teamId, editionId: editionOf.get(teamId) ?? null })), u.day);
  const aside = await benchedByClub(tx, squads, u.day), turns = await owedTurns(tx, teams, u.day), helper = await helpers(tx, teams);
  const out = new Map(teams.map((t) => [t, new Set([...(banned.get(editionOf.get(t) ?? '') ?? []), ...late.get(t)!.keys(), ...(aside.get(t) ?? [])])]));
  const barred = (team: string): ReadonlySet<string> => out.get(team)!;
  const waiting = new Set(teams);
  const side = async (team: string, rival: string, home: boolean, rules: { halfSeconds: number; maxSubstitutions: number }, conduct: Conduct, easy: boolean, cup: boolean) => {
    waiting.delete(team);
    // Quem está inscrito em duas equipes joga uma vez por dia, e suspenso ou não inscrito não entra neste campeonato. Com desfalques demais, o clube completa a equipe.
    const free = (t: string) => squads.get(t)!.filter((c) => !busy.has(c.playerId) && !barred(t).has(c.playerId));
    // Seleção não tem clube: sem base para completar o time e, por enquanto, sem treinador próprio.
    const b = bench.get(team), rest = b ? null : free(team);
    const all = rest ?? await reinforce(tx, u, team, free(team), conduct.bench, new Set([...busy, ...barred(team)]), (t) => (waiting.has(t) ? free(t) : null)), mine = chosen.get(team);
    const squad = conduct.foreigners === undefined ? all : limitForeigners(all, conduct.foreigners, mine);
    // Clube de pessoa que não deixou nada salvo joga com a escalação padrão e sem ordens: o treinador da IA não fala por ela.
    const coached = b?.ai && b.coach && !mine ? coachSide(b.coach, squad, conduct.bench, { reputation: b.public.reputation, home }, bench.get(rival)!.public, rules, easy) : null;
    // No clube de pessoa a comissão faz as trocas e, sem escalação salva, também poupa em jogo fácil. Nada disso mexe na tática nem em quem ela marcou.
    const help = !coached && b && !b.ai && helper(team).auto ? helper(team) : null;
    const spared = help && !mine && easy ? rested(squad, restCount({ reputation: b!.public.reputation }, bench.get(rival)!.public)).filter((c) => !help.keep.has(c.playerId)) : [];
    const usual = coached ? coached.xi : pickLineup(spared.length ? squad.filter((c) => !spared.includes(c)) : squad, conduct.bench, mine), owed = mine || cup ? undefined : turns.get(team);
    const xi = usual && owed ? giveTurn(usual, squad, owed) : usual;
    if (!xi) throw new Error(`a equipe ${team} não tem onze atletas aptos em ${u.day}`);
    for (const c of xi) busy.add(c.playerId);
    return { lineup: xi.map((c) => toEngine(c, morale.of(team, c.playerId), settling.get(`${team}:${c.playerId}`)?.ready, prep.get(team))), coached, orders: coached ? { userId: null, commands: coached.commands } : help ? withHelp(mine, helperSwaps(xi, formationOf(mine), rules, help.keep)) : mine ? { userId: mine.userId, commands: mine.orders } : null };
  };
  const surfaces = await surfacesOf(tx, rows.map((f) => f.id));
  const matches: NewMatch[] = [], plans: (Omit<SavedPlan, 'matchId'> & { fixtureId: string })[] = [];
  for (const f of rows) {
    const r = f.half === null ? FRIENDLY : { half: f.half, subs: f.subs, length: f.length, width: f.width };
    const rules = { halfSeconds: r.half, maxSubstitutions: r.subs }, conduct = conductOf(f.regulation), easy = f.region !== null && f.category === 'men_first' && (f.stage === 'liga' || f.stage === 'grupos'); // estadual antes do mata-mata
    const sides = [await side(f.home, f.away, true, rules, conduct, easy, f.format === 'cup'), await side(f.away, f.home, false, rules, conduct, easy, f.format === 'cup')] as const;
    for (const [i, s] of sides.entries()) if (s.coached) plans.push({ fixtureId: f.id, side: i as 0 | 1, coachId: s.coached.coachId, ...s.coached.plan });
    // No jogo de volta, a soma começa com a ida, em que o mando era do outro. Copa sem regulamento não tem ida: o segundo jogo é desempate.
    const decider = deciderOf(f.regulation, f.stage, f.leg, f.format), second = f.regulation !== null && f.leg === 2;
    const knockout = !decider.shootout || (second && f.firstHome === null) ? {} : { ...decider, ...(second ? { aggregate: [f.firstAway!, f.firstHome!] as [number, number] } : {}) };
    // Pelos nomes, não pelos ids: a mesma semente conta a mesma história em qualquer banco.
    matches.push({ fixtureId: f.id, seed: String(seedOf(u.seed, 'match', ...f.key)), ...rules, pitchLength: r.length, pitchWidth: r.width, surface: surfaces.get(f.id) ?? 'dry_grass', crowd: isNeutral(f.regulation, f.stage) ? 0 : HOME_CROWD,
      var: hasVar(f.regulation, f.stage, f.format === null ? null : { category: f.category, format: f.format, tier: f.tier }), lineups: [sides[0].lineup, sides[1].lineup], orders: [sides[0].orders, sides[1].orders], ...knockout });
  }
  const ids = await createMatches(tx, matches);
  await recordPlans(tx, plans.map(({ fixtureId, ...p }) => ({ ...p, matchId: ids.get(fixtureId)! })));
  return [...ids.values()];
}

/** Os jogos dos clubes pedidos e, em cadeia, os de todo clube que aparece neles: nenhum outro escala os mesmos atletas. Vazio se há seleção no dia. */
function together<F extends { homeClub: string | null; awayClub: string | null }>(rows: F[], only: ReadonlySet<string>): F[] {
  if (rows.some((f) => f.homeClub === null || f.awayClub === null)) return [];
  const clubs = new Set(only), taken = new Set<F>();
  for (let grew = true; grew;) {
    grew = false;
    for (const f of rows) if (!taken.has(f) && (clubs.has(f.homeClub!) || clubs.has(f.awayClub!))) { taken.add(f); clubs.add(f.homeClub!).add(f.awayClub!); grew = true; }
  }
  return rows.filter((f) => taken.has(f));
}

/** Confere que o dia acabou mesmo e leva os minutos jogados à academia. */
async function closeMatches(tx: Tx, u: UniverseClock, stuck: unknown): Promise<{ played: number; withoutScore: number; hurt: string[] }> {
  const { rows } = await tx.query<{ id: string | null; status: string | null; scored: boolean; counted: boolean }>(
    `SELECT m.id, m.status, m.home_score IS NOT NULL scored, m.home_score IS NULL OR f.edition_id IS NULL
       OR e.entrants IS NULL OR e.state = 'finished' -- recordResult não conta estes jogos: esperar por eles prenderia o dia para sempre
       OR EXISTS (SELECT 1 FROM competitions.result r WHERE (r.edition_id, r.round, r.slot, r.attempt) = (f.edition_id, f.round, f.slot, f.attempt)) counted
     FROM calendar.fixture f LEFT JOIN matches.match m ON m.fixture_id = f.id LEFT JOIN competitions.edition e ON e.id = f.edition_id
     WHERE f.universe_id = $1 AND f.world_day = $2 ORDER BY m.id`, [u.id, u.day]);
  if (rows.some((r) => r.status === null || r.status === 'live' || !r.counted)) throw stuck ?? new AppError('conflict');
  const done = rows.filter((r) => r.status === 'completed');
  const minutes = await minutesPlayed(tx, done.map((r) => r.id!));
  for (const m of done) await recordMinutes(tx, m.id!, minutes.get(m.id!)!, u.day);
  return { played: done.length, withoutScore: done.filter((r) => !r.scored).length, hurt: await hurtInMatches(tx, done.map((r) => r.id!)) };
}

/** Liga sem jogo pendente encerra: campeão, acesso e queda. */
async function closeLeagues(tx: Tx, u: UniverseClock): Promise<void> {
  const { rows } = await tx.query<{ id: string }>(
    `SELECT e.id FROM competitions.edition e JOIN competitions.competition c ON c.id = e.competition_id
     WHERE e.universe_id = $1 AND e.state = 'running' AND c.format = 'league'
       AND EXISTS (SELECT 1 FROM calendar.fixture f WHERE f.edition_id = e.id AND f.world_day = $2)
       AND NOT EXISTS (SELECT 1 FROM calendar.fixture f WHERE f.edition_id = e.id AND f.world_day > $2) ORDER BY e.id`, [u.id, u.day]);
  for (const e of rows) await closeEdition(tx, e.id);
}
