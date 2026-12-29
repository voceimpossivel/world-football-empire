// Laboratório econômico. Uso: node src/app/world/economy-lab.ts [--seed N] [--seasons N] [--worlds N] [--payroll adaptive|fixed] [--set regra=valor ...]
// Em memória, com as mesmas regras do relógio do mundo (economy.ts). NÃO simula partidas: os placares são sorteados pela diferença de reputação.
import { parseArgs } from 'node:util';
import { defaultUniverse, generateUniverse, PROFILES, type Profile, type UniverseConfig } from '../universe/generate.ts';
import { doubleRoundRobin } from '../../modules/competitions/contract.ts';
import { Rng } from '../universe/rng.ts';
import {
  academyCost, attendance, cents, closeBooks, creditLimit, form, leagueContext, operatingCost, prize, projectedRevenue, referenceRevenue, revenueBase, RULES,
  sponsorship, stadiumUpkeep, suggestedPayroll, ticketPrice, tvShare, type Books, type ClubEconomy, type Draft,
} from './economy.ts';

export type Payroll = 'adaptive' | 'fixed';
interface Deal { wage: bigint; until: number }
interface Club extends ClubEconomy {
  index: number; tier: number; books: Books; deals: Deal[];
  /** Receita por mês, do início ao fim. */
  revenue: bigint[]; seasonRevenue: bigint; seasonWages: bigint;
  arrearsMonths: number; longestArrears: number; distressMonths: number; distressSeasons: Set<number>;
}
interface Row { teams: Club[]; points: Map<Club, number>; diff: Map<Club, number>; recent: Map<Club, number[]> }

export interface SeasonReport {
  season: number; cashMedian: number; cashP90: number; debtMedian: number; revenueMedian: number; payrollShare: number;
  cashTop10: number; cashGini: number; revenueGini: number; distressed: number; distressedTier1: number; distressedTier2: number;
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

/** Placar sorteado: seis chances por lado, cada uma mais provável para quem tem mais reputação e para o mandante. */
function drawnScore(r: Rng, home: Club, away: Club): [number, number] {
  const edge = (home.reputation - away.reputation) * .004 + .025;
  const goals = (p: number): number => { let n = 0; for (let i = 0; i < 6; i++) if (r.chance(Math.min(.6, Math.max(.05, p)))) n++; return n; };
  return [goals(.21 + edge), goals(.21 - edge)];
}

export function runLab(config: UniverseConfig, seed: number | string, seasons: number, payroll: Payroll): LabReport {
  const plan = generateUniverse(config, seed), root = new Rng(`wfe-economy-lab/${plan.seed}`), first = Number(plan.season);
  const opening = (i: number, account: string): bigint => plan.clubs[i]!.opening.find((e) => e.account === account)?.cents ?? 0n;
  let ledgerSum = 0n;
  const clubs = plan.clubs.map((c, index): Club => ({
    index, reputation: c.reputation, profile: c.profile, capacity: c.capacity, market: 1,
    tier: plan.leagues.find((l) => l.category === 'men_first' && l.clubs.includes(index))!.tier,
    books: { cash: opening(index, 'cash'), loans: -opening(index, 'loans'), payables: 0n }, deals: [],
    revenue: [], seasonRevenue: 0n, seasonWages: 0n, arrearsMonths: 0, longestArrears: 0, distressMonths: 0, distressSeasons: new Set(),
  }));
  for (const p of plan.players) clubs[p.club]!.deals.push({ wage: p.contract.wageCents, until: Number(p.contract.until.slice(0, 4)) });
  const wagesOf = (c: Club): bigint => c.deals.reduce((n, d) => n + d.wage, 0n);
  for (const [i] of plan.countries.entries()) {
    const own = clubs.filter((c) => plan.clubs[c.index]!.country === i);
    const market = total(own.map((c) => real(wagesOf(c)) * 12)) / (total(own.map(referenceRevenue)) * RULES.openingPayroll);
    for (const c of own) c.market = Math.round(market * 1000) / 1000;
  }

  const reports: SeasonReport[] = [];
  for (let s = 0; s < seasons; s++) {
    const year = first + s, inDistress = new Set<Club>();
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
      c.deals = [...staying, ...ending.map((d) => ({ wage: BigInt(Math.round(Number(d.wage) * factor)), until: year + r.int(1, 4) }))];
    }
    const table = (l: Row): Club[] => [...l.teams].sort((a, b) => l.points.get(b)! - l.points.get(a)! || l.diff.get(b)! - l.diff.get(a)! || b.reputation - a.reputation || a.index - b.index);

    for (let month = 1; month <= 12; month++) {
      const income = new Map(clubs.map((c) => [c, 0n]));
      const post = (c: Club, entries: Draft['entries']): void => {
        for (const e of entries) {
          ledgerSum += e.cents;
          if (e.account === 'cash') c.books.cash += e.cents;
          else if (e.account === 'loans' || e.account === 'payables') c.books[e.account] -= e.cents;
          else if (['tickets', 'broadcasting', 'sponsorship', 'prizes'].includes(e.account)) income.set(c, income.get(c)! - e.cents);
        }
      };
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
          const drafts = closeBooks(c.books, {
            label: `${year}-${month}`, tv: cents(tvShare(ctx, played ? i + 1 : seat) / 12), sponsorship: cents(sponsorship(c) / 12), wages,
            stadium: cents(stadiumUpkeep(c) / 12), academy: cents(academyCost(c) / 12), operations: cents(operatingCost(c) / 12), creditLimit: creditLimit(base),
            prizes: done ? [{ key: 'prize', cents: cents(prize(ctx, i + 1)) }] : [],
          });
          for (const d of drafts) post(c, d.entries);
          const earned = income.get(c)!;
          if (c.books.cash < 0n) throw new Error('caixa negativo');
          c.revenue.push(earned); c.seasonRevenue += earned; c.seasonWages += wages;
          if (c.books.payables > 0n) { c.arrearsMonths++; c.distressMonths++; c.distressSeasons.add(year); inDistress.add(c); } else c.arrearsMonths = 0;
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
    });
    // Acesso e queda.
    for (const [k, l] of leagues.entries()) if ((k + 1) % config.divisions !== 0) {
      const below = leagues[k + 1]!, slots = Math.min(3, Math.floor(l.teams.length / 4));
      const down = table(l).slice(l.teams.length - slots), up = table(below).slice(0, slots);
      for (const c of down) c.tier++;
      for (const c of up) c.tier--;
    }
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
    const { values: v } = parseArgs({ options: { seed: { ...s, default: '2027' }, seasons: { ...s, default: '10' }, worlds: { ...s, default: '1' }, payroll: { ...s, default: 'adaptive' }, set: { ...s, multiple: true, default: [] } } });
    const [seasons, worlds] = [Number(v.seasons), Number(v.worlds)];
    if (!Number.isInteger(seasons) || seasons < 1 || seasons > 100 || !Number.isInteger(worlds) || worlds < 1 || worlds > 50) throw new Error('--seasons vai de 1 a 100 e --worlds de 1 a 50');
    if (v.payroll !== 'adaptive' && v.payroll !== 'fixed') throw new Error('--payroll é adaptive ou fixed');
    const rules = RULES as Record<string, number | bigint>;
    for (const pair of v.set) {
      const [k, value] = pair.split('=') as [string, string | undefined], old = rules[k];
      if (old === undefined || !value || !Number.isFinite(Number(value))) throw new Error(`regra desconhecida ou valor inválido: ${pair}. Existem: ${Object.keys(rules).join(', ')}`);
      rules[k] = typeof old === 'bigint' ? BigInt(value) : Number(value);
    }
    console.log('LABORATÓRIO ECONÔMICO. As partidas NÃO são simuladas: os placares são sorteados pela diferença de reputação.');
    console.log('Hipóteses: reputação, elencos e preços constantes (sem inflação), sem transferências; contrato que vence é renovado na hora, '
      + (v.payroll === 'fixed' ? 'pelo mesmo salário.' : 'com salário ajustado (de -50% a +25%) para o clube se aproximar do teto sugerido de folha.'));
    const mi = (n: number): number => Math.round(n / 1e5) / 10, pc = (n: number): string => `${(n * 100).toFixed(1)}%`;
    for (let w = 0; w < worlds; w++) {
      const seed = String(BigInt(v.seed) + BigInt(w)), r = runLab(defaultUniverse, seed, seasons, v.payroll);
      console.log(`\nSemente ${seed}, ${r.clubs} clubes, ${seasons} temporadas. Dinheiro em milhões de reais fictícios.`);
      if (worlds === 1) {
        console.table(r.seasons.map((x) => ({
          temporada: x.season, 'caixa mediano': mi(x.cashMedian), 'caixa p90': mi(x.cashP90), 'dívida mediana': mi(x.debtMedian), 'receita mediana': mi(x.revenueMedian), 'folha/receita': pc(x.payrollShare),
          'caixa dos 10% mais ricos': pc(x.cashTop10), 'Gini caixa': x.cashGini.toFixed(2), 'Gini receita': x.revenueGini.toFixed(2), 'em aperto': x.distressed, 'aperto 1ª': pc(x.distressedTier1), 'aperto 2ª': pc(x.distressedTier2),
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
