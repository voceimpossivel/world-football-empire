// Laboratório econômico. Uso: node src/app/world/economy-lab.ts [--seed N] [--seasons N] [--worlds N] [--payroll adaptive|fixed|world] [--no-cup] [--set regra=valor ...]
// world: a folha da virada de verdade, reputação que muda e acordos de dívida; é o modo mais próximo do mundo. fixed é o mundo antes deles.
// Em memória, com as mesmas regras do relógio do mundo (economy.ts). NÃO simula partidas: os placares são sorteados pela diferença de reputação.
import { parseArgs } from 'node:util';
import { defaultUniverse, generateUniverse, PROFILES, type Profile, type UniverseConfig } from '../universe/generate.ts';
import { INVESTMENT, USUAL_LEVEL } from '../../modules/academy/contract.ts';
import { cupRounds, doubleRoundRobin } from '../../modules/competitions/contract.ts';
import { Rng } from '../universe/rng.ts';
import {
  academyChoice, academyCost, attendance, cents, closeBooks, creditLimit, cupPrize, dealState, form, leagueContext, newDeal, operatingCost, payrollTarget, prize, projectedRevenue, RECOVERY, referenceRevenue, revenueBase, RULES, scheduled,
  sponsorship, stadiumUpkeep, suggestedPayroll, ticketPrice, tvShare, type Books, type ClubEconomy, type Deal as DebtDeal, type Draft,
} from './economy.ts';
import { shape, turnReputations, type Baseline } from './reputation.ts';

export type Payroll = 'adaptive' | 'fixed' | 'world';
interface Deal { wage: bigint; until: number; /** Parte da folha inicial. */ weight: number }
interface Agreement extends DebtDeal { start: number; closed: number | null; outcome: 'completed' | 'broken' | null }
interface Club extends ClubEconomy {
  index: number; tier: number; books: Books; deals: Deal[];
  /** Receita por mês, do início ao fim. */
  revenue: bigint[]; seasonRevenue: bigint; seasonWages: bigint;
  agreements: Agreement[]; lateInterest: bigint; exact: number; opening: { reputation: number; tier: number; payroll: number };
  arrearsMonths: number; longestArrears: number; distressMonths: number; distressSeasons: Set<number>;
}
interface Row { teams: Club[]; points: Map<Club, number>; diff: Map<Club, number>; recent: Map<Club, number[]> }

export interface SeasonReport {
  season: number; cashMedian: number; cashP90: number; debtMedian: number; revenueMedian: number; payrollShare: number;
  cashTop10: number; cashGini: number; revenueGini: number; distressed: number; distressedTier1: number; distressedTier2: number;
  arrears: number; interest: number; revenue: number; wages: number; worstArrears: number; agreements: number; running: number; completed: number; broken: number; discount: number;
  reputation: { min: number; p25: number; median: number; p75: number; max: number; mean: number; spread: number };
}
export interface LabReport {
  seasons: SeasonReport[];
  byProfile: { profile: Profile; clubs: number; everDistressed: number; insolvent: number; cashInMonths: number }[];
  clubs: number; tiers: Map<number, number>; insolvent: number;
  /** Caixa final sobre receita anual: mediana e máximo. */
  cashToRevenue: { median: number; max: number };
  /** Soma de todas as contas de todos os clubes, em centavos. */
  ledgerSum: bigint;
}

const real = (v: bigint): number => Number(v) / 100;
const quantile = (l: number[], q: number): number => { const s = [...l].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.floor(q * s.length))] ?? 0; };
const total = (l: number[]): number => l.reduce((a, b) => a + b, 0);
const gini = (l: number[]): number => { const s = [...l].sort((a, b) => a - b), n = s.length, t = total(s); return t ? total(s.map((v, i) => (2 * (i + 1) - n - 1) * v)) / (n * t) : 0; };

const withPlan = (c: Club): Books => { const open = c.agreements.find((a) => a.closed === null); return { ...c.books, deal: open ?? null }; };

/** Placar sorteado: seis chances por lado, cada uma mais provável para quem tem mais reputação e para o mandante. */
function drawnScore(r: Rng, home: Club, away: Club): [number, number] {
  const edge = (home.reputation - away.reputation) * .004 + .025;
  const goals = (p: number): number => { let n = 0; for (let i = 0; i < 6; i++) if (r.chance(Math.min(.6, Math.max(.05, p)))) n++; return n; };
  return [goals(.21 + edge), goals(.21 - edge)];
}

export function runLab(config: UniverseConfig, seed: number | string, seasons: number, payroll: Payroll, cup = true): LabReport {
  const plan = generateUniverse(config, seed), root = new Rng(`wfe-economy-lab/${plan.seed}`), first = Number(plan.season);
  const opening = (i: number, account: string): bigint => plan.clubs[i]!.opening.find((e) => e.account === account)?.cents ?? 0n;
  let ledgerSum = 0n;
  const clubs = plan.clubs.map((c, index): Club => ({
    index, reputation: c.reputation, profile: c.profile, capacity: c.capacity, market: 1,
    tier: plan.leagues.find((l) => l.category === 'men_first' && l.clubs.includes(index))!.tier,
    books: { cash: opening(index, 'cash'), loans: -opening(index, 'loans'), payables: 0n, settlement: 0n }, deals: [], agreements: [], lateInterest: 0n, exact: c.reputation * 100, opening: { reputation: c.reputation, tier: 1, payroll: 0 },
    revenue: [], seasonRevenue: 0n, seasonWages: 0n, arrearsMonths: 0, longestArrears: 0, distressMonths: 0, distressSeasons: new Set(),
  }));
  for (const p of plan.players) clubs[p.club]!.deals.push({ wage: p.contract.wageCents, until: Number(p.contract.until.slice(0, 4)), weight: 0 });
  const wagesOf = (c: Club): bigint => c.deals.reduce((n, d) => n + d.wage, 0n);
  for (const [i] of plan.countries.entries()) {
    const own = clubs.filter((c) => plan.clubs[c.index]!.country === i);
    const market = total(own.map((c) => real(wagesOf(c)) * 12)) / (total(own.map(referenceRevenue)) * RULES.openingPayroll);
    for (const c of own) c.market = Math.round(market * 1000) / 1000;
  }

  for (const c of clubs) {
    c.opening = { reputation: c.reputation, tier: c.tier, payroll: real(wagesOf(c)) };
    for (const d of c.deals) d.weight = real(d.wage) / c.opening.payroll;
  }
  const baselines = new Map<string, Baseline>(plan.countries.map((_, i) => [String(i), shape(clubs.filter((c) => plan.clubs[c.index]!.country === i).map((c) => c.exact))]));

  const reports: SeasonReport[] = [];
  for (let s = 0; s < seasons; s++) {
    const year = first + s, inDistress = new Set<Club>(), count = { agreements: 0, completed: 0, broken: 0 };
    let interest = 0, discount = 0;
    const penalties = new Map<Club, { recoveries: number; broken: number }>();
    for (const c of clubs) { c.seasonRevenue = 0n; c.seasonWages = 0n; }
    const leagues = plan.countries.flatMap((_, i) => Array.from({ length: config.divisions }, (_, d): Row => {
      const teams = clubs.filter((c) => plan.clubs[c.index]!.country === i && c.tier === d + 1).sort((a, b) => b.reputation - a.reputation || a.index - b.index);
      return { teams, points: new Map(teams.map((c) => [c, 0])), diff: new Map(teams.map((c) => [c, 0])), recent: new Map(teams.map((c) => [c, []])) };
    }));
    if (s > 0) for (const l of leagues) for (const [i, c] of l.teams.entries()) {
      const ending = c.deals.filter((d) => d.until === year), staying = c.deals.filter((d) => d.until > year);
      let factor = 1;
      if (payroll === 'adaptive' && ending.length) {
        const base = revenueBase(c.revenue.slice(-12).reduce((a, b) => a + b, 0n), true, cents(projectedRevenue(c, leagueContext(l.teams), i + 1)));
        const room = real(suggestedPayroll(c, base, c.books) - staying.reduce((n, d) => n + d.wage, 0n));
        // Ninguém troca o elenco inteiro por atletas de outro patamar de uma vez.
        factor = Math.min(1.25, Math.max(.5, room / real(ending.reduce((n, d) => n + d.wage, 0n))));
      }
      const r = root.fork(`deals/${year}/${c.index}`);
      if (payroll === 'world') {
        const base = revenueBase(c.revenue.slice(-12).reduce((a, b) => a + b, 0n), true, cents(projectedRevenue(c, leagueContext(l.teams), i + 1))), open = c.agreements.find((a) => a.closed === null);
        const target = payrollTarget(c.opening.payroll, c.opening, c, { suggested: real(suggestedPayroll(c, base, withPlan(c))), base: real(base), cash: real(c.books.cash), troubled: c.books.payables > 0n || !!open });
        c.academy = INVESTMENT[academyChoice(c.profile, INVESTMENT.map((i) => academyCost({ ...c, academy: i.cost }) / 12), USUAL_LEVEL - 1, { base: real(base), cash: real(c.books.cash), troubled: c.books.payables > 0n || !!open })]!.cost;
        // Contratos em vigor acima da folha: a virada não renova e completa o elenco com quem custa menos.
        const kept = real(staying.reduce((n, d) => n + d.wage, 0n)), share = total(ending.map((d) => d.weight)), cheap = share && kept + share * target > target * 1.05 ? .6 : 1;
        c.deals = [...staying, ...ending.map((d) => ({ ...d, wage: cents(d.weight * target * cheap), until: year + r.int(1, 4) }))];
        continue;
      }
      c.deals = [...staying, ...ending.map((d) => ({ ...d, wage: BigInt(Math.round(Number(d.wage) * factor)), until: year + r.int(1, 4) }))];
    }
    const table = (l: Row): Club[] => [...l.teams].sort((a, b) => l.points.get(b)! - l.points.get(a)! || l.diff.get(b)! - l.diff.get(a)! || b.reputation - a.reputation || a.index - b.index);

    // Copa de cada país: os primeiros folgam na primeira fase, os outros confrontos são sorteados; empate leva a jogo extra e, depois, a sorteio.
    const cups = !cup ? [] : plan.countries.map((_, i) => {
      const all = clubs.filter((c) => plan.clubs[c.index]!.country === i).sort((a, b) => a.tier - b.tier || b.reputation - a.reputation || a.index - b.index), rounds = cupRounds(all.length);
      return { alive: all, rounds, pot: leagueContext(all).pot, r: root.fork(`cup/${year}/${i}`) };
    }), trophies = new Set<Club>();

    for (let month = 1; month <= 12; month++) {
      const income = new Map(clubs.map((c) => [c, 0n]));
      const post = (c: Club, entries: Draft['entries']): void => {
        for (const e of entries) {
          ledgerSum += e.cents;
          if (e.account === 'cash') c.books.cash += e.cents;
          else if (e.account === 'loans' || e.account === 'payables') c.books[e.account] -= e.cents;
          else if (e.account === 'settlement') c.books.settlement! -= e.cents;
          else if (e.account === 'interest') { interest += real(e.cents); c.lateInterest += e.cents; }
          else if (['tickets', 'broadcasting', 'sponsorship', 'prizes'].includes(e.account)) income.set(c, income.get(c)! - e.cents);
        }
      };
      const cupMoney = new Map<Club, bigint>();
      for (const k of cups) for (let round = 1; round <= k.rounds; round++) if (2 + Math.floor((round - 1) * 10 / k.rounds) === month) {
        const byes = 2 ** (k.rounds - round + 1) - k.alive.length, playing = k.r.shuffle(k.alive.slice(byes)), next = k.alive.slice(0, byes);
        const play = (home: Club, away: Club): number => {
          const spectators = attendance({ home, awayReputation: away.reputation, homeForm: null, awayForm: null, friendly: false, luck: k.r.unit() }), gate = BigInt(spectators) * BigInt(ticketPrice(home)) * 100n;
          post(home, [{ account: 'cash', cents: gate }, { account: 'tickets', cents: -gate }]);
          const [h, a] = drawnScore(k.r, home, away);
          return h - a;
        };
        for (let i = 0; i < playing.length; i += 2) {
          const [a, b] = [playing[i]!, playing[i + 1]!], d = play(a, b) || -play(b, a) || (k.r.chance(.5) ? 1 : -1);
          next.push(d > 0 ? a : b);
        }
        k.alive = next;
        for (const c of next) cupMoney.set(c, cents(cupPrize(k.pot, k.rounds, round + 1)));
        if (round === k.rounds) trophies.add(next[0]!);
      }
      for (const [k, l] of leagues.entries()) {
        const r = root.fork(`games/${year}/${month}/${k}`), ctx = leagueContext(l.teams);
        // Rodadas divididas por igual entre fevereiro e novembro.
        const rounds = doubleRoundRobin(l.teams);
        for (const [i, games] of rounds.entries()) if (2 + Math.floor(i * 10 / rounds.length) === month) {
          for (const { home, away } of games) {
            const rate = (c: Club): number | null => {
              const all = l.recent.get(c)!, last = all.slice(-5);
              return form({ points: l.points.get(c)!, played: all.length }, { points: total(last), played: last.length });
            };
            const spectators = attendance({ home, awayReputation: away.reputation, homeForm: rate(home), awayForm: rate(away), friendly: false, luck: r.unit() });
            const gate = BigInt(spectators) * BigInt(ticketPrice(home)) * 100n;
            post(home, [{ account: 'cash', cents: gate }, { account: 'tickets', cents: -gate }]);
            const [h, a] = drawnScore(r, home, away);
            for (const [c, d] of [[home, h - a], [away, a - h]] as const) {
              const p = d > 0 ? 3 : d === 0 ? 1 : 0;
              l.points.set(c, l.points.get(c)! + p); l.diff.set(c, l.diff.get(c)! + d); l.recent.get(c)!.push(p);
            }
          }
        }
        const order = table(l), done = month === 11;
        for (const [i, c] of order.entries()) {
          const seat = l.teams.indexOf(c) + 1, played = l.recent.get(c)!.length > 0;
          const wages = wagesOf(c);
          const base = revenueBase(c.revenue.slice(-12).reduce((a, b) => a + b, 0n), c.revenue.length >= 12, cents(projectedRevenue(c, ctx, seat)));
          const now = s * 12 + month, open = c.agreements.find((a) => a.closed === null);
          const drafts = closeBooks(withPlan(c), {
            label: `${year}-${month}`, tv: cents(tvShare(ctx, played ? i + 1 : seat) / 12), sponsorship: cents(sponsorship(c) / 12), wages,
            stadium: cents(stadiumUpkeep(c) / 12), academy: cents(academyCost(c) / 12), operations: cents(operatingCost(c) / 12), creditLimit: open ? 0n : creditLimit(base), installment: open ? c.books.settlement! - scheduled(open, now - open.start) : 0n,
            prizes: [...(done ? [{ key: 'prize', cents: cents(prize(ctx, i + 1)) }] : []), ...(cupMoney.has(c) ? [{ key: 'cup', cents: cupMoney.get(c)! }] : [])],
          });
          for (const d of drafts) post(c, d.entries);
          const earned = income.get(c)!;
          if (c.books.cash < 0n) throw new Error('caixa negativo');
          c.revenue.push(earned); c.seasonRevenue += earned; c.seasonWages += wages;
          if (c.books.payables > 0n) { c.arrearsMonths++; c.distressMonths++; c.distressSeasons.add(year); inDistress.add(c); } else c.arrearsMonths = 0;
          if (!c.books.payables) c.lateInterest = 0n;
          if (payroll === 'world') {
            const last = c.agreements.at(-1);
            const state = open ? dealState(open, now - open.start, c.books.settlement!) : null;
            const hurt = penalties.get(c) ?? { recoveries: 0, broken: 0 };
            if (state === 'completed') { open!.closed = now; open!.outcome = 'completed'; count.completed++; }
            if (state === 'broken') {
              open!.closed = now; open!.outcome = 'broken'; count.broken++; hurt.broken++;
              post(c, [{ account: 'settlement', cents: c.books.settlement! }, { account: 'payables', cents: -c.books.settlement! }]);
            }
            if (!open && c.arrearsMonths > RECOVERY.afterMonths && c.books.payables * 12n > base && (!last || now - last.closed! >= (last.outcome === 'broken' ? RECOVERY.waitMonths : 0))) {
              const d = newDeal(c.books, base, c.lateInterest, c.agreements.some((a) => a.discount > 0n && now - a.start < RECOVERY.discountEveryYears * 12));
              post(c, [{ account: 'payables', cents: d.arrears }, { account: 'loans', cents: d.loans }, { account: 'settlement', cents: -d.total }, { account: 'debt_relief', cents: -d.discount }]);
              c.agreements.push({ ...d, start: now, closed: null, outcome: null });
              c.arrearsMonths = 0; count.agreements++; hurt.recoveries++; discount += real(d.discount);
            }
            penalties.set(c, hurt);
          }
          c.longestArrears = Math.max(c.longestArrears, c.arrearsMonths);
        }
      }
    }
    const cash = clubs.map((c) => real(c.books.cash)), sorted = [...cash].sort((a, b) => b - a);
    const share = (tier: number): number => { const own = clubs.filter((c) => c.tier === tier); return own.length ? own.filter((c) => inDistress.has(c)).length / own.length : 0; };
    reports.push({
      season: year, cashMedian: quantile(cash, .5), cashP90: quantile(cash, .9), debtMedian: quantile(clubs.map((c) => real(c.books.loans)), .5),
      revenueMedian: quantile(clubs.map((c) => real(c.seasonRevenue)), .5), payrollShare: quantile(clubs.map((c) => Number(c.seasonWages) / Number(c.seasonRevenue)), .5),
      cashTop10: total(sorted.slice(0, Math.ceil(sorted.length / 10))) / total(sorted), cashGini: gini(cash), revenueGini: gini(clubs.map((c) => real(c.seasonRevenue))),
      distressed: inDistress.size, distressedTier1: share(1), distressedTier2: share(2),
      arrears: total(clubs.map((c) => real(c.books.payables))), interest, revenue: total(clubs.map((c) => real(c.seasonRevenue))), wages: total(clubs.map((c) => real(c.seasonWages))),
      worstArrears: Math.max(...clubs.map((c) => Number(c.books.payables) / Number(c.seasonRevenue))), ...count, running: clubs.filter((c) => c.agreements.some((a) => a.closed === null)).length, discount,
      reputation: { ...((l) => ({ min: quantile(l, 0), p25: quantile(l, .25), median: quantile(l, .5), p75: quantile(l, .75), max: quantile(l, 1) }))(clubs.map((c) => c.reputation)), mean: shape(clubs.map((c) => c.exact)).mean / 100, spread: shape(clubs.map((c) => c.exact)).spread / 100 },
    });
    const changes = payroll !== 'world' ? [] : turnReputations(leagues.flatMap((l, k) => table(l).map((c, i) => {
      const slots = Math.min(3, Math.floor(l.teams.length / 4)), d = k % config.divisions;
      return {
        key: plan.clubs[c.index]!.name, country: String(plan.clubs[c.index]!.country), before: c.exact, cups: Number(trophies.has(c)), ...(penalties.get(c) ?? { recoveries: 0, broken: 0 }),
        season: { league: String(k), tier: c.tier, clubs: l.teams.length, position: i + 1, outcome: d > 0 && i < slots ? 'promoted' : d < config.divisions - 1 && i >= l.teams.length - slots ? 'relegated' : null },
      };
    })), baselines);
    // Acesso e queda.
    for (const [k, l] of leagues.entries()) if ((k + 1) % config.divisions !== 0) {
      const below = leagues[k + 1]!, slots = Math.min(3, Math.floor(l.teams.length / 4));
      const down = table(l).slice(l.teams.length - slots), up = table(below).slice(0, slots);
      for (const c of down) c.tier++;
      for (const c of up) c.tier--;
    }
    for (const x of changes) { const c = clubs.find((y) => plan.clubs[y.index]!.name === x.key)!; c.exact = x.after; c.reputation = Math.round(x.after / 100); }
  }
  const insolvent = (c: Club): boolean => c.longestArrears >= 12;
  const ratio = clubs.map((c) => Number(c.books.cash) / Number(c.seasonRevenue));
  return {
    seasons: reports, clubs: clubs.length, tiers: new Map(Array.from({ length: config.divisions }, (_, d) => [d + 1, clubs.filter((c) => c.tier === d + 1 && insolvent(c)).length])),
    insolvent: clubs.filter(insolvent).length, cashToRevenue: { median: quantile(ratio, .5), max: Math.max(...ratio) }, ledgerSum,
    byProfile: PROFILES.map((profile) => {
      const own = clubs.filter((c) => c.profile === profile);
      return {
        profile, clubs: own.length, everDistressed: own.filter((c) => c.distressMonths > 0).length, insolvent: own.filter(insolvent).length,
        cashInMonths: quantile(own.map((c) => Number(c.books.cash) / Number(c.seasonRevenue) * 12), .5),
      };
    }),
  };
}

if (import.meta.main) {
  try {
    const s = { type: 'string' } as const;
    const { values: v } = parseArgs({ options: { seed: { ...s, default: '2027' }, seasons: { ...s, default: '10' }, worlds: { ...s, default: '1' }, payroll: { ...s, default: 'adaptive' }, 'no-cup': { type: 'boolean', default: false }, set: { ...s, multiple: true, default: [] } } });
    const [seasons, worlds] = [Number(v.seasons), Number(v.worlds)];
    if (!Number.isInteger(seasons) || seasons < 1 || seasons > 100 || !Number.isInteger(worlds) || worlds < 1 || worlds > 50) throw new Error('--seasons vai de 1 a 100 e --worlds de 1 a 50');
    if (v.payroll !== 'adaptive' && v.payroll !== 'fixed' && v.payroll !== 'world') throw new Error('--payroll é adaptive, fixed ou world');
    const rules = RULES as Record<string, number | bigint>;
    for (const pair of v.set) {
      const [k, value] = pair.split('=') as [string, string | undefined], old = rules[k];
      if (old === undefined || !value || !Number.isFinite(Number(value))) throw new Error(`regra desconhecida ou valor inválido: ${pair}. Existem: ${Object.keys(rules).join(', ')}`);
      rules[k] = typeof old === 'bigint' ? BigInt(value) : Number(value);
    }
    console.log('LABORATÓRIO ECONÔMICO. As partidas NÃO são simuladas: os placares são sorteados pela diferença de reputação.');
    console.log(`Hipóteses: ${v.payroll === 'world' ? '' : 'reputação, '}elencos e preços constantes (sem inflação), sem transferências; contrato que vence é renovado na hora, `
      + (v.payroll === 'world' ? 'como na virada do mundo, com reputação e acordos de dívida.' : v.payroll === 'fixed' ? 'pelo mesmo salário.' : 'com salário ajustado (de -50% a +25%) para o clube se aproximar do teto sugerido de folha.'));
    const mi = (n: number): number => Math.round(n / 1e5) / 10, pc = (n: number): string => `${(n * 100).toFixed(1)}%`;
    for (let w = 0; w < worlds; w++) {
      const seed = String(BigInt(v.seed) + BigInt(w)), r = runLab(defaultUniverse, seed, seasons, v.payroll, !v['no-cup']);
      console.log(`\nSemente ${seed}, ${r.clubs} clubes, ${seasons} temporadas. Dinheiro em milhões de reais fictícios.`);
      if (worlds === 1) {
        console.table(r.seasons.map((x) => ({
          temporada: x.season, 'caixa mediano': mi(x.cashMedian), 'caixa p90': mi(x.cashP90), 'dívida mediana': mi(x.debtMedian), 'receita mediana': mi(x.revenueMedian), 'folha/receita': pc(x.payrollShare),
          'caixa dos 10% mais ricos': pc(x.cashTop10), 'Gini caixa': x.cashGini.toFixed(2), 'Gini receita': x.revenueGini.toFixed(2), 'em aperto': x.distressed, 'aperto 1ª': pc(x.distressedTier1), 'aperto 2ª': pc(x.distressedTier2),
        })));
        console.table(r.seasons.map((x) => ({
          temporada: x.season, receita: mi(x.revenue), folha: mi(x.wages), juros: mi(x.interest), atrasos: mi(x.arrears), 'pior atraso/receita': x.worstArrears.toFixed(1), 'em aperto': x.distressed,
          acordos: x.agreements, 'em curso': x.running, cumpridos: x.completed, rompidos: x.broken, desconto: mi(x.discount), 'reputação': `${x.reputation.min} ${x.reputation.p25} ${x.reputation.median} ${x.reputation.p75} ${x.reputation.max}`, 'média': x.reputation.mean.toFixed(1), desvio: x.reputation.spread.toFixed(1),
        })));
        console.table(r.byProfile.map((x) => ({ perfil: x.profile, clubes: x.clubs, 'teve aperto': x.everDistressed, insolventes: x.insolvent, 'caixa (meses de receita)': x.cashInMonths.toFixed(1) })));
      }
      const z = r.seasons.at(-1)!;
      console.log(`fim: caixa mediano ${mi(z.cashMedian)}, dívida mediana ${mi(z.debtMedian)}, folha/receita ${pc(z.payrollShare)}, 10% mais ricos com ${pc(z.cashTop10)} do caixa, em aperto na última temporada ${z.distressed} (1ª ${pc(z.distressedTier1)}, 2ª ${pc(z.distressedTier2)})`);
      console.log(`insolventes (12 meses seguidos em atraso em algum momento): ${r.insolvent} de ${r.clubs}, hoje por divisão: ${[...r.tiers].map(([t, n]) => `${t}ª ${n}`).join(', ')}; caixa/receita anual: mediana ${r.cashToRevenue.median.toFixed(2)}, máximo ${r.cashToRevenue.max.toFixed(2)}; soma de todas as partidas: ${r.ledgerSum}`);
    }
  } catch (e) {
    console.error((e as Error).message);
    process.exitCode = 1;
  }
}
