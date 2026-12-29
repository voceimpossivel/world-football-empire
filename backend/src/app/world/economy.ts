// Regras econômicas dos clubes. Funções puras, usadas pelo relógio do mundo e pelo laboratório.
// Só + - * / sobre números: o mesmo resultado em qualquer máquina. Preços constantes: ainda não há inflação.
import { createHash } from 'node:crypto';
import type { Profile } from '../universe/generate.ts';

/** Tudo que se calibra está aqui. Valores em reais ou frações. */
export const RULES = {
  /** Fontes, como fração da receita de referência (a da liga inteira para TV e prêmios, a do próprio clube para patrocínio). */
  tv: .30, tvEqualShare: .5, prizes: .05, sponsorship: .45,
  /** Estádio: por lugar e por ano, crescendo com a reputação. Base: fração da receita de referência. */
  seatUpkeep: 60, seatUpkeepPerReputation: 2.2, academy: .06,
  /** Funcionamento: viagens, administração e comissão técnica, enquanto esses módulos não existem. Fração da receita de referência. */
  operations: .10,
  /** Juros ao ano, em pontos-base; atraso custa o dobro. */
  interestBp: 800n, arrearsBp: 1600n,
  /** Teto de endividamento para novo empréstimo, em receitas anuais. */
  creditLimit: .6,
  /** Amortização mensal mínima (1/n da dívida) e reserva, em meses de despesa, acima da qual um quarto do excedente abate dívida. */
  amortizationMonths: 60n, reserveMonths: 4n,
  /** Teto sugerido de folha: fração máxima da receita e folga exigida depois das demais despesas. */
  payrollCap: .7, payrollMargin: .97,
  /** Fração do caixa acima da reserva que o clube pode somar à folha de um ano. */
  payrollFromReserve: .4,
  /** Parte da receita que a folha inicial costuma consumir; serve para medir o mercado do país. */
  openingPayroll: .59,
};

export interface ClubEconomy {
  reputation: number; profile: Profile;
  /** Divisão na liga nacional; nulo para quem não disputa nenhuma. */
  tier: number | null;
  /** Nulo: estádio desconhecido, sem bilheteria nem manutenção. */
  capacity: number | null;
  /** 1 é o país padrão. */
  market: number;
}
export interface LeagueContext { clubs: number; /** Soma das receitas de referência dos participantes. */ pot: number }

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));
const min = (...v: bigint[]): bigint => v.reduce((a, b) => (b < a ? b : a));
const max0 = (v: bigint): bigint => (v > 0n ? v : 0n);
export const cents = (reais: number): bigint => BigInt(Math.round(reais * 100));

/** Número em [0, 1) para uma chave de texto. */
export const draw = (key: string): number => createHash('sha256').update(key).digest().readUInt32BE(0) / 0x1_0000_0000;

/** Porte anual esperado de um clube, em reais. A mesma curva que o gerador usa para dimensionar folhas. */
export const referenceRevenue = (c: ClubEconomy): number =>
  (2_000_000 + c.reputation * c.reputation * c.reputation * 330) * c.market * (c.tier === 1 ? 1 : .75);

export const leagueContext = (clubs: ClubEconomy[]): LeagueContext => ({ clubs: clubs.length, pot: clubs.reduce((n, c) => n + referenceRevenue(c), 0) });

// ===== bilheteria =====
const PRICE: Record<Profile, number> = { developer: .95, buyer: 1.05, seller: .95, indebted: 1.05, investor: 1.1, traditional: 1, rebuilding: .9, conservative: 1 };

/** Preço médio do ingresso, em reais inteiros. */
export const ticketPrice = (c: ClubEconomy, friendly = false): number =>
  Math.max(5, Math.round((8 + c.reputation * .55) * (c.tier === 1 ? 1 : .8) * c.market * PRICE[c.profile] * (friendly ? .5 : 1)));

export interface Gate {
  home: ClubEconomy; awayReputation: number;
  /** Aproveitamento do mandante e do visitante, de 0 a 1; nulo sem jogos na temporada. */
  homeForm: number | null; awayForm: number | null;
  friendly: boolean;
  /** Sorteio em [0, 1). */
  luck: number;
}
export function attendance({ home, awayReputation, homeForm, awayForm, friendly, luck }: Gate): number {
  const capacity = home.capacity ?? 0;
  const occupancy = .27 + home.reputation * .0035 + awayReputation * .0015 + ((homeForm ?? .45) - .45) * .35 + ((awayForm ?? .45) - .45) * .08 + (luck - .5) * .16;
  return Math.floor(capacity * clamp(occupancy, .05, 1) * (friendly ? .5 : 1));
}
/** Os últimos cinco jogos pesam mais que a temporada. */
export const form = (season: { points: number; played: number }, recent: { points: number; played: number }): number | null =>
  season.played ? .4 * season.points / (3 * season.played) + .6 * recent.points / (3 * recent.played) : null;

// ===== receitas e despesas anuais, em reais =====
/** Metade igual para todos, metade pela posição, da mais alta para a mais baixa. */
export function tvShare(l: LeagueContext, position: number): number {
  const n = l.clubs;
  return l.pot * RULES.tv * (RULES.tvEqualShare / n + (1 - RULES.tvEqualShare) * (n - position + 1) * 2 / (n * (n + 1)));
}
/** Prêmio pela classificação final: proporcional ao quadrado de quantos ficaram atrás, mais um. */
export function prize(l: LeagueContext, position: number): number {
  const n = l.clubs, w = n - position + 1;
  return l.pot * RULES.prizes * w * w * 6 / (n * (n + 1) * (2 * n + 1));
}
const SPONSOR: Record<Profile, number> = { developer: 1, buyer: 1.05, seller: 1, indebted: 1, investor: 1.15, traditional: 1.05, rebuilding: .95, conservative: 1 };
export const sponsorship = (c: ClubEconomy): number => referenceRevenue(c) * RULES.sponsorship * SPONSOR[c.profile];
export const stadiumUpkeep = (c: ClubEconomy): number => (c.capacity ?? 0) * (RULES.seatUpkeep + c.reputation * RULES.seatUpkeepPerReputation) * c.market;
const ACADEMY: Record<Profile, number> = { developer: 1.4, buyer: .85, seller: 1.2, indebted: .75, investor: 1, traditional: 1, rebuilding: 1, conservative: 1 };
export const academyCost = (c: ClubEconomy): number => referenceRevenue(c) * RULES.academy * ACADEMY[c.profile];

export const operatingCost = (c: ClubEconomy): number => referenceRevenue(c) * RULES.operations;

/** Receita de um ano típico na divisão atual, terminando na posição que a reputação sugere. */
export function projectedRevenue(c: ClubEconomy, league: LeagueContext | null, expectedPosition: number): number {
  if (!league) return sponsorship(c);
  const spectators = attendance({ home: c, awayReputation: 50, homeForm: null, awayForm: null, friendly: false, luck: .5 });
  return sponsorship(c) + tvShare(league, expectedPosition) + prize(league, expectedPosition) + spectators * ticketPrice(c) * (league.clubs - 1);
}

/** Receita que ampara crédito e folha: com um ano de história, a menor entre a realizada e a projetada; quem acabou de subir ou cair não se compromete. */
export const revenueBase = (last12Cents: bigint, fullYear: boolean, projectedCents: bigint): bigint => (fullYear && last12Cents < projectedCents ? last12Cents : projectedCents);

export interface Books { cash: bigint; /** Dívidas em valor positivo. */ loans: bigint; payables: bigint }
const yearlyInterest = (b: Books): bigint => (b.loans * RULES.interestBp + b.payables * RULES.arrearsBp) / 10_000n;

/** Folha mensal que o clube sustenta pagando as demais despesas, juros e a amortização mínima. Quem tem caixa sobrando pode gastar um pouco dele. */
export function suggestedPayroll(c: ClubEconomy, base: bigint, b: Books): bigint {
  const pct = (v: bigint, f: number): bigint => v * BigInt(Math.round(f * 1000)) / 1000n;
  const running = cents(stadiumUpkeep(c) + academyCost(c) + operatingCost(c));
  const fixed = running + yearlyInterest(b) + b.loans * 12n / RULES.amortizationMonths + b.payables;
  const left = pct(base, RULES.payrollMargin) - fixed, cap = pct(base, RULES.payrollCap);
  const reserve = (running + cap) * RULES.reserveMonths / 12n;
  const year = min(left, cap) + pct(max0(b.cash - reserve), RULES.payrollFromReserve);
  return year > 0n ? year / 12n : 0n;
}
export const creditLimit = (base: bigint): bigint => base * BigInt(Math.round(RULES.creditLimit * 1000)) / 1000n;

// ===== fechamento do mês =====
export interface Month {
  /** AAAA-MM */
  label: string;
  tv: bigint; sponsorship: bigint; wages: bigint; stadium: bigint; academy: bigint; operations: bigint;
  prizes: { key: string; cents: bigint }[];
  /** Dívida total até a qual o clube ainda consegue empréstimo. */
  creditLimit: bigint;
}
export interface Draft { key: string; description: string; entries: { account: string; cents: bigint }[] }

/**
 * Lançamentos do mês de um clube. Primeiro entra a receita. Faltando dinheiro para o mês e os atrasados, toma emprestado até o limite;
 * o que ainda faltar fica devido em payables, começando pelos juros, depois base, funcionamento e estádio, e por último salários.
 * Sobrando, quita atrasos e amortiza a dívida sem descer de um mês de despesa em caixa.
 */
export function closeBooks(b: Books, m: Month): Draft[] {
  const out: Draft[] = [];
  const add = (key: string, description: string, ...entries: [string, bigint][]): void => {
    const lines = entries.filter(([, v]) => v !== 0n).map(([account, v]) => ({ account, cents: v }));
    if (lines.length) out.push({ key, description, entries: lines });
  };
  const key = (what: string): string => `month:${m.label}:${what}`;
  let cash = b.cash;
  const earn = (k: string, description: string, account: string, v: bigint): void => { add(k, description, ['cash', v], [account, -v]); cash += v; };
  earn(key('broadcasting'), 'Cota de transmissão', 'broadcasting', m.tv);
  earn(key('sponsorship'), 'Patrocínio', 'sponsorship', m.sponsorship);
  for (const p of m.prizes) earn(p.key, 'Premiação pela classificação final', 'prizes', p.cents);

  const costs = [['wages', 'Folha salarial', m.wages], ['maintenance', 'Manutenção do estádio', m.stadium], ['operations', 'Funcionamento do clube', m.operations], ['academy', 'Categorias de base', m.academy],
    ['interest', 'Juros da dívida', yearlyInterest(b) / 12n]] as const;
  const due = costs.reduce((n, [, , v]) => n + v, 0n);
  const loan = min(max0(due + b.payables - cash), max0(m.creditLimit - b.loans));
  add(key('loan'), 'Empréstimo para cobrir despesas do mês', ['cash', loan], ['loans', -loan]);
  cash += loan;
  for (const [account, description, v] of costs) {
    const paid = min(v, cash);
    add(key(account), paid < v ? `${description} (parte em atraso)` : description, [account, v], ['cash', -paid], ['payables', paid - v]);
    cash -= paid;
  }
  const settled = min(b.payables, cash);
  add(key('arrears'), 'Quitação de contas em atraso', ['payables', settled], ['cash', -settled]);
  cash -= settled;
  // Quem tomou empréstimo neste mês está sem caixa, e o limite abaixo já dá zero.
  const wanted = b.loans / RULES.amortizationMonths + max0(cash - due * RULES.reserveMonths) / 4n;
  const repaid = min(b.loans, wanted, max0(cash - due));
  add(key('repayment'), 'Amortização de empréstimo', ['loans', repaid], ['cash', -repaid]);
  return out;
}
