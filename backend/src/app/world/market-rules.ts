import { clubLevel, POSITIONS, squadPositions, WAGE_FLOOR, wageWeight, type Category, type Position, type Profile } from '../universe/generate.ts';
import { MOST_GAUSS, Rng } from '../universe/rng.ts';
import type { Reason } from '../../modules/transfers/contract.ts';
import { patience, PRE_CONTRACT, pull, merit, snubs, stance, waits } from './ambition.ts';
import { compareText, contractYears, MAX_AGE, PRO_AGE, SQUAD, TASTE } from './season-plan.ts';

/**
 * Decisões do mercado. Puro e só com + - * /: a mesma fotografia dá as mesmas decisões em qualquer máquina, sem olhar ids nem a ordem das linhas.
 * O comprador só conhece uma estimativa do nível dos atletas dos outros; salário, contrato e potencial de quem é de outro clube ele não vê.
 */
export const MARKET = {
  /** Todo ano: uma antes da liga, que começa em fevereiro, e uma no meio. */
  windows: [{ code: 'preseason', opens: '01-05', closes: '01-31' }, { code: 'midseason', opens: '07-01', closes: '07-31' }],
  /** Dias para responder; o fim da janela vale mais. */
  answerDays: 7,
  /** Nos últimos dias os clubes da IA não abrem conversa nova: não haveria tempo de terminar. */
  quietDays: 3,
  /** Propostas da IA esperando resposta: por comprador e por clube humano. */
  openPerBuyer: 2, openPerHumanSeller: 3,
  /** Oferta abaixo desta parte do valor de referência, e do que o vendedor pede, ofende: o clube da IA não ouve mais o comprador por doorDays. */
  insult: .5, doorDays: 30,
  /** Anos civis de contrato, contando o atual. Menor de 18: no máximo três. */
  maxSeasons: 5, maxSeasonsMinor: 3,
  /** Preço que uma pessoa paga, sobre a avaliação do mercado: a outra pessoa e, só o máximo, à IA, que pede no máximo perto disso por um titular. */
  humanFee: { min: .4, max: 2.5, maxToAi: 6 },
  /** Folha até a qual uma pessoa ainda contrata, em % da receita de um ano típico; quem tem reserva pode mais, pela folha que ela sustenta. */
  humanPayrollPct: 85,
  /** Negócios entre os mesmos dois clubes de pessoas em cada janela, em qualquer sentido. O banco confere. */
  dealsPerPair: 3,
  /** Maior salário que uma pessoa oferece, em vezes o que separa os 10% mais bem pagos do profissional: cerca do triplo do maior que o mundo cria. */
  wageCeiling: 15,
  /** Quanto o salário de um atleta pesa na régua, no máximo, em vezes a relação mediana entre salário e nível. Na fundação ninguém passa disso. */
  wageOutlier: 5,
  /** Em folhas de um ano que o clube sustenta: o orçamento da primeira contratação da janela e o máximo por um atleta; e a parte do empréstimo a pagar no ano. */
  budget: .4, dearest: .4, loanDue: .12,
  /** Meses de folha em caixa a partir dos quais o primeiro reforço da janela pode passar da folha sugerida. */
  flush: 4, stretch: 1.15,
  /** Quanto menos interessa, por ano acima dos 28, quem não poderá ser vendido depois. */
  resale: 1.2,
  /** Quanto a mais os clubes procuram, em pontos de interesse, quem precisa vender por causa de um acordo de dívida. */
  recoveringAppeal: 4,
  /** O mesmo para quem está no último ano de contrato e não quer renovar: o clube dele o oferece, para não o perder de graça. */
  leavingAppeal: 4,
  /** Parte do empréstimo em aberto que o clube guarda em caixa antes de comprar: um ano de amortização mínima e folga para os juros. */
  loanSetAside: .3,
  /** Até quantas vezes o salário que ofereceu um clube da IA paga, na mesma conversa, a quem pede mais. */
  wageStretch: 1.3,
  /** Quantos pontos de reputação um atleta aceita descer sem um salário fora do comum: titular novo, e a folga de quem é reserva ou veterano. */
  descent: 30, descentSlack: 10,
  /** O mesmo para quem está no auge e sobraria no clube novo: craque de clube grande não vai para um médio. */
  proud: 8,
  /** Ir para um país que não é o dele pesa como descer mais: no mesmo continente e em outro. Voltar para casa não pesa. */
  abroad: 10, overseas: 20,
  /** Veterano de destaque não quer ir jogar no sintético: conta como descer estes pontos a mais. Estimativa. */
  synthetic: 10, syntheticAge: 30,
} as const;

/**
 * Temperamento no mercado. drive: chance de procurar alguém em cada dia de janela, que só vira compra se o caixa e a folha deixam; spend: parte do caixa livre que arrisca em um atleta;
 * reserve: meses de folha que não toca; pay e ask: quanto paga e pede sobre o valor de referência.
 */
export const STYLE: Record<Profile, { drive: number; spend: number; reserve: number; pay: number; ask: number }> = {
  developer: { drive: .15, spend: .3, reserve: 4, pay: .95, ask: .85 }, buyer: { drive: .25, spend: .7, reserve: 2, pay: 1.15, ask: 1.05 },
  seller: { drive: .15, spend: .35, reserve: 3, pay: .95, ask: .8 }, indebted: { drive: .12, spend: .2, reserve: 2, pay: .8, ask: .75 },
  investor: { drive: .3, spend: .8, reserve: 2, pay: 1.25, ask: 1.15 }, traditional: { drive: .2, spend: .5, reserve: 3, pay: 1.05, ask: 1.1 },
  rebuilding: { drive: .2, spend: .5, reserve: 3, pay: .95, ask: .95 }, conservative: { drive: .15, spend: .3, reserve: 6, pay: .85, ask: 1.1 },
};

export interface MarketClub {
  id: string; name: string; control: 'human' | 'ai'; reputation: number; profile: Profile; country: string; confederation: string | null;
  teams: ReadonlyMap<Category, string>;
  /** Em acordo de dívida: não compra, e vende quem interessar. É público. */
  recovering?: boolean;
  /** Caiu de divisão na última temporada encerrada. */
  relegated?: boolean;
  /** A casa dele tem gramado sintético. */
  synthetic?: boolean;
}
export interface MarketPlayer {
  id: string;
  /** Nome e nascimento: chave natural, única no universo. */
  key: string; name: string;
  /** Anos completos hoje, para a proteção de menores; seasonAge é a que completa no ano, usada em elenco e valor. */
  age: number; seasonAge: number;
  position: Position; country: string; confederation: string | null;
  /** Nível verdadeiro de hoje. Só o próprio clube o conhece; os outros veem observe(). */
  level: number;
  /** O mesmo nível na régua que a pessoa lê no próprio elenco. level serve só para comparar posições e para dinheiro. */
  shown?: number;
  /** Meio da estimativa de potencial do próprio clube, se há uma. */
  potential: number | null;
  clubId: string; category: Category; wage: number; until: string;
  /** Já mudou de clube nesta janela. */
  moved: boolean;
}
export interface Money { cash: number; loans: number; payables: number; payroll: number; suggested: number }

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));
/** Milhares de reais inteiros, em centavos. */
const round = (cents: number): number => Math.max(100_000, Math.round(cents / 100_000) * 100_000);

// ===== quanto se sabe e quanto vale =====
/** O maior erro de um observador, com um jovem de outro país. */
const MOST_ERROR = 4.5;
const observerError = (club: Pick<MarketClub, 'country'>, p: MarketPlayer): number => 2.5 + (p.seasonAge < 21 ? 1.5 : 0) + (p.country === club.country ? 0 : .5);
/** O que o clube acha do nível de um atleta alheio. O erro é do observador, dura o ano todo e não some por perguntar de novo. */
export function observe(seed: string, club: Pick<MarketClub, 'name' | 'country'>, p: MarketPlayer, year: number): { level: number; low: number; high: number } {
  const error = observerError(club, p), level = p.level + error * new Rng(`${seed}/observer/${year}/${club.name}/${p.key}`).gauss();
  const low = clamp(Math.round(level - 1.5 * error), 1, 98);
  return { level, low, high: clamp(Math.round(level + 1.5 * error), low + 1, 99) };
}
/** A faixa que a pessoa lê: o mesmo erro do observador, na régua do elenco dela. */
export const sighted = (seed: string, club: Pick<MarketClub, 'name' | 'country'>, p: MarketPlayer, year: number) => observe(seed, club, { ...p, level: p.shown ?? p.level }, year);
const future = (level: number, age: number, potential: number | null): number => potential ?? level + Math.max(0, 21 - age) * 3;

/** Quanto o atleta serve a um clube deste perfil, na escala de nível: a mesma régua da virada de temporada. */
export function worth(profile: Profile, level: number, age: number, position: Position, potential: number | null = null): number {
  const t = TASTE[profile];
  return level + (age < 24 ? t.youth * Math.max(0, future(level, age, potential) - level) : 0) - t.veteran * Math.max(0, age - (position === 'GK' ? 33 : 30));
}

/** Anos de folha que valem um atleta, pela idade. */
type Curve = readonly (readonly [number, number])[];
const CURVE: Curve = [[16, 2.8], [21, 2.6], [24, 2.4], [27, 2], [29, 1.5], [31, .7], [33, .18], [35, .08], [39, .03]];
/** Quem ainda é craque depois dos 30 perde preço mais devagar: a partir do nível de baixo a curva passa, aos poucos, para a de craque, inteira no de cima. */
const STAR_CURVE: Curve = [...CURVE.slice(0, 5), [31, 1.1], [33, .28], [35, .1], [39, .045]];
const STAR = [70, 78] as const;
function along(curve: Curve, age: number): number {
  if (age <= curve[0]![0]) return curve[0]![1];
  for (let i = 1; i < curve.length; i++) { const [a, x] = curve[i - 1]!, [b, y] = curve[i]!; if (age <= b) return x + (y - x) * (age - a) / (b - a); }
  return curve.at(-1)![1];
}
function horizon(age: number, level: number): number {
  const base = along(CURVE, age), star = Math.min(1, Math.max(0, (level - STAR[0]) / (STAR[1] - STAR[0])));
  return star ? base + star * (along(STAR_CURVE, age) - base) : base;
}
/**
 * Salário mensal médio pago na categoria por unidade de wageWeight: no profissional do universo, a régua de preços. Preço acompanha salário, não caixa.
 * Contrato fora de proporção conta só até wageOutlier: alguns combinados entre amigos não mudam o preço de todos.
 */
export function wageRate(players: readonly MarketPlayer[], category: Category = 'men_first'): number {
  const all = players.filter((p) => p.category === category).map((p) => ({ wage: p.wage, weight: wageWeight(p.level, p.seasonAge) }));
  if (!all.length) return 0;
  const most = MARKET.wageOutlier * all.map((p) => p.wage / p.weight).sort((a, b) => a - b)[all.length >> 1]!;
  let paid = 0, weight = 0;
  for (const p of all) { paid += Math.min(p.wage, most * p.weight); weight += p.weight; }
  return paid / weight;
}
/** O nível em que o preço é o que a régua de salários diz; acima sobe mais depressa que ela, abaixo desce. Sem isso, um craque custava um ano do próprio salário. */
const PIVOT = 60;
/** Valor de referência em centavos. */
export function value(rate: number, level: number, age: number, position: Position, potential: number | null = null): number {
  const promise = age < 24 ? .4 * Math.max(0, future(level, age, potential) - level) : 0;
  const q = Math.max(level + promise, 10) / PIVOT, q5 = q * q * q * q * q;
  return 12 * rate * wageWeight(level + promise, 25) * q5 * horizon(age - (position === 'GK' ? 3 : 0), level);
}
/**
 * Entre dois clubes de pessoas o preço fica numa faixa ao redor da avaliação do mercado: sem ela, dois amigos passariam todo o caixa de um clube
 * ao outro num atleta qualquer, ou um craque por um centavo. A avaliação é a de um observador que não é clube nenhum: do nível verdadeiro ou da
 * estimativa do comprador, os limites do erro contariam o que o outro lado não pode saber.
 * Com a IA vendendo só há máximo: ela já recusa o que é barato, mas aceitaria o caixa inteiro, e um amigo assumiria aquele clube depois.
 */
export function feeRange(rate: number, seed: string, p: MarketPlayer, year: number, seller: MarketClub['control']): { min: number; max: number } {
  const { low, high } = observe(seed, { name: '', country: p.country }, p, year), fair = value(rate, (low + high) / 2, p.seasonAge, p.position);
  return seller === 'human' ? { min: round(fair * MARKET.humanFee.min), max: round(fair * MARKET.humanFee.max) } : { min: 1, max: round(fair * MARKET.humanFee.maxToAi) };
}

/**
 * Quanto vale hoje, em parte do preço, ficar com 100% da próxima venda: quanto mais novo o atleta, maior a chance de ele ser revendido por bom dinheiro.
 * Ajustada pela medida de três temporadas do mundo padrão (docs/MERCADO.md); sem fonte de fora.
 */
export const resaleOdds = (age: number): number => (age <= 21 ? .4 : age <= 24 ? .25 : age <= 27 ? .15 : age <= 30 ? .06 : .02);
/** Uma proposta com percentual da próxima venda, como se fosse toda à vista: é assim que o clube do computador compara. */
export const sellOnWorth = (fee: number, pct: number, age: number, profit = false): number => fee * (1 + resaleOdds(age) * pct / 100 * (profit ? PROFIT_WORTH : 1));
/** A cláusula sobre o lucro rende menos que a sobre o valor todo: para o clube do computador, a metade. */
export const PROFIT_WORTH = .5;
/** O caminho de volta: o preço à vista que, somado ao percentual, vale `worth`. Sobe ao mil seguinte, para nunca faltar um centavo. */
export const cashFor = (worth: number, pct: number, age: number, profit = false): number => (pct ? Math.max(100_000, Math.ceil(worth / sellOnWorth(1, pct, age, profit) / 100_000) * 100_000) : worth);
/** Idade até a qual o clube do computador pensa na revenda, e quem costuma guardar parte dela ao vender. */
export const SELL_ON = { maxAge: 23, keeps: ['developer', 'seller', 'indebted', 'rebuilding'] as readonly Profile[], ask: 20, offers: [10, 20] as const, offerChance: .5 } as const;

// ===== elenco =====
const demand = new Map<number, Map<Position, number>>();
function need(size: number, p: Position): number {
  let d = demand.get(size);
  if (!d) { d = new Map(); for (const x of squadPositions(size, 'men_first')) d.set(x, (d.get(x) ?? 0) + 1); demand.set(size, d); }
  return d.get(p) ?? 0;
}
export const wantedSize = (c: MarketClub): number => TASTE[c.profile].size;
/** Do melhor para o pior aos olhos do clube, só o profissional e a posição pedida. */
const depth = (c: MarketClub, squad: readonly MarketPlayer[], position: Position): MarketPlayer[] =>
  squad.filter((p) => p.category === 'men_first' && p.position === position)
    .map((p) => [p, worth(c.profile, p.level, p.seasonAge, p.position, p.potential)] as const).sort((a, b) => b[1] - a[1] || compareText(a[0].key, b[0].key)).map(([p]) => p);

export type Unfit = 'under_16' | 'foreign_minor' | 'moved_this_window';
/** Menor de 16 não se negocia; com 16 ou 17, só entre clubes do mesmo país. */
export const unfit = (p: MarketPlayer, sellerCountry: string, buyerCountry: string): Unfit | null =>
  p.age < 16 ? 'under_16' : p.age < 18 && sellerCountry !== buyerCountry ? 'foreign_minor' : p.moved ? 'moved_this_window' : null;

export type Limit = 'seller.minimum' | 'seller.goalkeepers' | 'buyer.maximum' | 'buyer.over_age' | 'buyer.under_age';
/** O que a transferência estragaria nos elencos; nulo se cabe. */
export function limit(p: MarketPlayer, sellerSquad: readonly MarketPlayer[], buyerSquad: readonly MarketPlayer[], to: Category, room = SQUAD[to].max): Limit | null {
  const from = sellerSquad.filter((x) => x.category === p.category), rule = SQUAD[p.category];
  if (from.length <= rule.min) return 'seller.minimum';
  if (p.position === 'GK' && from.filter((x) => x.position === 'GK').length <= rule.keepers) return 'seller.goalkeepers';
  if (p.seasonAge > MAX_AGE[to]) return 'buyer.over_age';
  if (to === 'men_first' && p.age < PRO_AGE) return 'buyer.under_age';
  return buyerSquad.filter((x) => x.category === to).length >= room ? 'buyer.maximum' : null;
}

/** Está no último ano de contrato e não quer renovar: o clube prefere vendê-lo a perdê-lo de graça, e todos sabem. */
export const leaving = (seed: string, year: number, p: MarketPlayer, club: MarketClub): boolean =>
  p.category === 'men_first' && (p.until === `${year + 1}-01-01` && stance(seed, year, p, club).will === 'refuses'
    // Quem é do tamanho do clube rebaixado, ou maior, quer sair.
    || !!club.relegated && p.seasonAge >= 18 && p.seasonAge <= 31 && merit(p.level) >= club.reputation - 4);

// ===== comprador =====
export interface Buyer { club: MarketClub; squad: readonly MarketPlayer[]; money: Money; rate: number; seed: string; year: number }
export interface Interest { player: MarketPlayer; /** Até quanto paga, em centavos. */ max: number; wage: number; score: number }

/**
 * O que o clube arrisca em um atleta hoje. Quem tem acordo de dívida ou conta em atraso não compra. Empréstimo em dia não impede, como no futebol
 * de verdade: o clube separa parte dele e gasta do que sobra.
 */
export function purse({ club, squad, money }: Buyer): number {
  if (club.recovering || money.payables > 0) return 0;
  const s = STYLE[club.profile];
  const spare = Math.max(0, money.cash - MARKET.loanSetAside * money.loans - s.reserve * money.payroll) * s.spend, year = 12 * money.suggested;
  // A primeira contratação da janela sai do orçamento do ano, como na vida real, e não só do que sobra parado.
  const planned = squad.some((p) => p.moved) ? 0 : Math.min(MARKET.budget * year * s.spend, money.cash - MARKET.loanDue * money.loans - 2 * money.payroll);
  return Math.min(Math.max(spare, planned, 0), MARKET.dearest * year);
}
/**
 * Quanto a folha mensal ainda aguenta para um reforço desta posição. Quem chega toma a vaga de alguém, que sai por venda ou no fim do contrato:
 * pesa a diferença entre os dois. O primeiro reforço da janela pode esticar a folha; os seguintes, só com folga de verdade, ou os salários sobem todo ano.
 */
export function wageRoom({ club, squad, money }: Buyer, position: Position): number {
  const replaced = depth(club, squad, position)[need(wantedSize(club), position) - 1];
  const first = money.cash > MARKET.flush * money.payroll ? MARKET.stretch : .95;
  return (squad.some((p) => p.moved) ? .75 : first) * money.suggested - money.payroll + (replaced?.wage ?? 0);
}
export const lookingToday = (seed: string, club: MarketClub, day: string): boolean => club.control === 'ai' && new Rng(`${seed}/market/${day}/${club.name}`).chance(STYLE[club.profile].drive);

/** O que o clube exige em cada posição. Para interessar, o atleta supera quem hoje ocupa a última vaga dela; vaga aberta aceita alguém um pouco abaixo do nível do clube. */
function bars(b: Buyer): Map<Position, { floor: number; open: boolean; room: number }> {
  const { club, squad } = b, aim = clubLevel(club.reputation, club.profile), size = wantedSize(club);
  return new Map(POSITIONS.map((x) => {
    const last = depth(club, squad, x)[need(size, x) - 1];
    return [x, last ? { floor: worth(club.profile, last.level, last.seasonAge, x, last.potential), open: false, room: wageRoom(b, x) } : { floor: aim - 8, open: true, room: wageRoom(b, x) }] as const;
  }));
}

/** Quem um clube pode querer comprar, separado por posição e idade e do pior para o melhor. Vale por um dia: o nível não muda dentro dele. */
export type Shelves = readonly { position: Position; age: number; players: readonly MarketPlayer[] }[];
export function shelve(players: Iterable<MarketPlayer>): Shelves {
  const by = new Map<string, { position: Position; age: number; players: MarketPlayer[] }>();
  for (const p of players) {
    if (p.age < 18 || p.moved || p.category === 'men_u17') continue;
    const slot = `${p.position}${p.seasonAge}`, s = by.get(slot);
    if (s) s.players.push(p); else by.set(slot, { position: p.position, age: p.seasonAge, players: [p] });
  }
  for (const s of by.values()) s.players.sort((a, b) => a.level - b.level);
  return [...by.values()];
}

/** O avaliador de um comprador. within percorre só quem ainda pode interessar: todos os que ele não devolve receberiam nulo. */
export interface Appraiser { (p: MarketPlayer, seller: MarketClub): Interest | null; within(shelves: Shelves): Generator<MarketPlayer> }
/** Avalia atletas de outros clubes para o profissional do comprador; nulo quando não interessa ou não cabe no bolso. */
export function appraiser(b: Buyer): Appraiser {
  const { club, squad, rate, seed, year } = b, style = STYLE[club.profile], aim = clubLevel(club.reputation, club.profile);
  const cash = purse(b), pros = squad.filter((p) => p.category === 'men_first');
  // Quem paga abaixo da média do universo precisa chegar perto dela para tirar alguém de outro clube.
  const own = Math.max(wageRate(pros), rate);
  const bar = bars(b), observer = Rng.under(`${seed}/observer/${year}/${club.name}/`), taste = Rng.under(`${seed}/taste/${year}/${club.name}/`);
  const base = (level: number, age: number, position: Position, gain: number): number => value(rate, level, age, position) * style.pay * (1 + .04 * clamp(gain - 3, 0, 8));
  const pay = (level: number, age: number, mood: number): number => Math.max(WAGE_FLOOR.men_first * 100, Math.round(own * wageWeight(level, age) * mood / 1000) * 1000);
  // Entre que níveis percebidos alguém desta posição e idade ainda pode interessar e caber no bolso, com o humor mais favorável. Só poupa contas:
  // quem fica de fora seria recusado pelas regras de baixo. São centenas de clubes olhando dezenas de milhares de atletas por dia.
  const ranges = new Map<string, readonly [number, number]>();
  const range = (position: Position, age: number): readonly [number, number] => {
    const slot = `${position}${age}`;
    let r = ranges.get(slot);
    if (!r) ranges.set(slot, r = reach(position, age));
    return r;
  };
  const reach = (position: Position, age: number): readonly [number, number] => {
    const { floor, open, room } = bar.get(position)!, zero = worth(club.profile, 0, age, position), least = floor + (open ? 0 : 3) - zero;
    const fits = (level: number): boolean => .8 * .85 * base(level, age, position, zero + level - floor) <= cash && pay(level, age, .97) <= room;
    if (!fits(least)) return [Infinity, -Infinity];
    let yes = least, no = Math.max(least, 0) + 200;
    while (no - yes > .001) { const mid = (yes + no) / 2; if (fits(mid)) yes = mid; else no = mid; }
    return [least - .001, no + .001];
  };
  const judge = (p: MarketPlayer, seller: MarketClub): Interest | null => {
    if (cash <= 0 || p.age < 18 || p.moved || p.category === 'men_u17' || seller.id === club.id) return null;
    const error = observerError(club, p), off = error * MOST_GAUSS, down = descent(p, seller, club), [least, most] = range(p.position, p.seasonAge);
    if (p.level + off < least || p.level - off > most || (down > 25 && p.level - off > aim + 6)) return null;
    const { floor, open, room } = bar.get(p.position)!, seen = p.level + error * observer(p.key).gauss(), gain = worth(club.profile, seen, p.seasonAge, p.position) - floor;
    if (gain < (open ? 0 : 3)) return null;
    // Ninguém de um clube muito maior desce, e o clube sabe disso.
    if ((down > 25 && seen > aim + 6) || down > drop(seen, p.seasonAge, club) || snubs({ ...p, level: seen }, seller, club)) return null;
    if (seen > most) return null;
    const mood = taste(p.key);
    const fair = base(seen, p.seasonAge, p.position, gain) * mood.range(.85, 1.15), max = Math.min(cash, fair);
    if (max < .8 * fair) return null; // caro demais para o bolso: não adianta oferecer uma fração do que vale
    const wage = pay(seen, p.seasonAge, mood.range(.97, 1.12));
    if (wage > room) return null;
    const far = p.country === club.country ? 0 : p.confederation === club.confederation ? 1 : 2;
    return { player: p, max: round(max), wage, score: gain + (open ? 4 : 0) + (seller.recovering ? MARKET.recoveringAppeal : leaving(seed, year, p, seller) ? MARKET.leavingAppeal : 0) - far - MARKET.resale * Math.max(0, p.seasonAge - 28) - 6 * max / cash + 2 * mood.gauss() };
  };
  function* within(shelves: Shelves): Generator<MarketPlayer> {
    if (cash <= 0) return;
    for (const { position, age, players } of shelves) {
      const [least, most] = range(position, age), off = MOST_ERROR * MOST_GAUSS;
      let from = 0, to = players.length;
      while (from < to) { const mid = (from + to) >> 1; if (players[mid]!.level < least - off) from = mid + 1; else to = mid; }
      for (let i = from; i < players.length && players[i]!.level <= most + off; i++) yield players[i]!;
    }
  }
  return Object.assign(judge, { within });
}

/** Quanto um atleta aceita descer: menos quanto mais ele sobra no clube que o quer, enquanto ainda está no auge. */
const drop = (level: number, age: number, to: MarketClub): number =>
  clamp(MARKET.descent - (age > 31 ? 1.5 : 3) * Math.max(0, level - clubLevel(to.reputation, to.profile) - 2), age > 31 ? 2 * MARKET.proud : MARKET.proud, MARKET.descent);

/** O tamanho da descida aos olhos do atleta: a diferença entre os clubes, a mudança se ele deixa o país em que joga por outro que não é o seu, e o sintético para o veterano de destaque. */
export const descent = (p: MarketPlayer, from: MarketClub, to: MarketClub): number =>
  from.reputation - to.reputation + (p.country === to.country || from.country === to.country ? 0 : from.confederation === to.confederation ? MARKET.abroad : MARKET.overseas) +
  (to.synthetic && !from.synthetic && p.age >= MARKET.syntheticAge && p.level >= STAR[0] ? MARKET.synthetic : 0);

/**
 * O livre com nível de titular não aceita a régua de um clube pequeno: pede no mínimo share do salário mediano do nível dele. Sem último clube, ainda
 * pesa a distância até o clube que o nível merece: perPoint a mais por ponto de reputação abaixo, e recusa além de reach, que varia de um para outro.
 */
export const FREE = { level: 66, share: .8, perPoint: .0125, reach: [6, 20] } as const;
export type Scale = (level: number) => number;
/** Salário mediano dos profissionais contratados, por nível (um ponto para cada lado). */
export function wageScale(players: Iterable<Pick<MarketPlayer, 'level' | 'wage' | 'category'>>): Scale {
  const by = new Map<number, number[]>(), memo = new Map<number, number>();
  for (const p of players) if (p.category === 'men_first' && p.wage > 0) { const k = Math.round(p.level); (by.get(k) ?? by.set(k, []).get(k)!).push(p.wage); }
  return (level) => {
    const k = Math.round(level);
    let v = memo.get(k);
    if (v === undefined) { const all = [k - 1, k, k + 1].flatMap((i) => by.get(i) ?? []).sort((a, b) => a - b); memo.set(k, v = all[all.length >> 1] ?? 0); }
    return v;
  };
}
/** Quantos pontos de reputação o clube fica abaixo do que o nível dele merece; só conta para quem não tem último clube. */
const shortfall = (p: MarketPlayer, last: MarketClub | undefined, club: MarketClub): number => (last || p.level < FREE.level ? 0 : Math.max(0, merit(p.level) - club.reputation));
/** O piso vale o mesmo para todos: sai da estimativa de um observador neutro, para um clube que o subestima não o levar de graça nem o pedido contar o nível. */
export function freeFloor(scale: Scale, seed: string, year: number, p: MarketPlayer, last: MarketClub | undefined, club: MarketClub): number {
  const seen = observe(seed, { name: '', country: p.country }, p, year).level;
  return seen >= FREE.level ? Math.ceil((FREE.share + FREE.perPoint * shortfall(p, last, club)) * scale(seen) / 1000) * 1000 : 0;
}

/** A resposta de um atleta sem contrato. */
export function answerFree(seed: string, year: number, p: MarketPlayer, last: MarketClub | undefined, club: MarketClub, scale: Scale, usual: number, wage: number, years: number, cap: number = MARKET.maxSeasons): DealAnswer {
  const [least, most] = FREE.reach;
  if (shortfall(p, last, club) > least + (most - least) * patience(seed, year, p.key)) return { ok: false, reason: 'ambition', asks: null };
  const floor = freeFloor(scale, seed, year, p, last, club), a = answerDeal(seed, year, p, last ?? club, [], club, usual, wage, years, 0, cap);
  if (a.ok) return wage >= floor ? a : { ok: false, reason: 'wage', asks: { wage: floor, years } };
  return a.asks ? { ...a, asks: { ...a.asks, wage: Math.max(a.asks.wage, floor) } } : a;
}

export interface FreeDeal { player: MarketPlayer; wage: number; seasons: number; score: number }
/**
 * O livre que o clube contrata hoje, com o salário que ele aceita; nulo se ninguém serve. Sem preço, só a folha limita. O clube também enxerga só a
 * estimativa, e o atleta responde como responderia a uma pessoa: pelo salário usual do clube, pedindo mais se o clube é menor que o anterior dele.
 */
export function pickFree(b: Buyer, free: Iterable<MarketPlayer>, clubs: ReadonlyMap<string, MarketClub>, scale: Scale): FreeDeal | null {
  const { club, squad, money, seed, year } = b, aim = clubLevel(club.reputation, club.profile);
  if (club.recovering || money.payables > 0 || squad.filter((p) => p.category === 'men_first').length >= wantedSize(club) + 2) return null;
  const bar = bars(b);
  let best: FreeDeal | null = null;
  for (const p of free) {
    if (p.age < 18) continue;
    const { floor, open, room } = bar.get(p.position)!, last = clubs.get(p.clubId), seen = observe(seed, club, p, year).level, gain = worth(club.profile, seen, p.seasonAge, p.position) - floor;
    if (gain < (open ? 0 : 3) || (descent(p, last ?? club, club) > 25 && seen > aim + 6)) continue;
    const far = p.country === club.country ? 0 : p.confederation === club.confederation ? 1 : 2, score = gain + (open ? 4 : 0) - far;
    if (best && (score < best.score || (score === best.score && compareText(p.key, best.player.key) > 0))) continue;
    const usual = usualWage(squad, 'men_first', seen, p.seasonAge), seasons = contractYears('men_first', p.seasonAge)[0], offer = Math.round(usual / 1000) * 1000;
    const a = answerFree(seed, year, p, last, club, scale, usual, offer, seasons), wage = a.ok ? offer : a.asks?.wage ?? Infinity;
    if (wage > MARKET.wageStretch * offer || wage > room) continue;
    best = { player: p, wage, seasons, score };
  }
  return best;
}

export interface EndingDeal { player: MarketPlayer; wage: number; until: number; score: number }
/**
 * Quem está em fim de contrato e o clube quer para o ano que vem, sem taxa. Enxerga só a estimativa, e só procura quem teria motivo para vir.
 * Um clube com vaga de sobra não se apressa: disputar todos os que acabam contrato esvaziaria a renovação da virada.
 */
export const pickEnding = (b: Buyer, ending: Iterable<MarketPlayer>, clubs: ReadonlyMap<string, MarketClub>, squads: ReadonlyMap<string, readonly MarketPlayer[]>): EndingDeal | null => courting(b)(ending, clubs, squads);
/** O mesmo, para quem pergunta muitas vezes pelo mesmo clube: as contas do elenco se fazem uma vez. */
export function courting(b: Buyer): (ending: Iterable<MarketPlayer>, clubs: ReadonlyMap<string, MarketClub>, squads: ReadonlyMap<string, readonly MarketPlayer[]>) => EndingDeal | null {
  const { club, squad, money, seed, year } = b, aim = clubLevel(club.reputation, club.profile);
  if (club.recovering || money.payables > 0) return () => null;
  const bar = bars(b);
  return (ending, clubs, squads) => {
  let best: EndingDeal | null = null;
  for (const p of ending) {
    const from = clubs.get(p.clubId)!, { floor, open, room } = bar.get(p.position)!;
    if (from.id === club.id || p.level + MOST_ERROR * MOST_GAUSS < (open ? aim - 8 : floor)) continue;
    const seen = observe(seed, club, p, year).level, gain = worth(club.profile, seen, p.seasonAge, p.position) - floor;
    if (gain < PRE_CONTRACT.gain) continue;
    const far = p.country === club.country ? 0 : p.confederation === club.confederation ? 1 : 2, score = gain - far;
    if (best && (score < best.score || (score === best.score && compareText(p.key, best.player.key) > 0))) continue;
    const mates = squads.get(from.id)!, offer = Math.round(usualWage(squad, 'men_first', seen, p.seasonAge) / 1000) * 1000;
    const a = answerPlayer(seed, year, p, from, mates, club, offer), asked = a.ok ? offer : a.reason === 'wage' ? a.minimum : Infinity;
    if (asked > MARKET.wageStretch * offer || asked > room) continue;
    const wage = Math.max(asked, Math.min(Math.round(p.wage * PRE_CONTRACT.freeRaise / 1000) * 1000, Math.floor(room / 1000) * 1000, Math.floor(MARKET.wageStretch * offer / 1000) * 1000));
    if (pull(p, descent(p, from, club), wage, benched(p, from, mates), null, 0, waits(seed, year, p, from)) < -PRE_CONTRACT.temper) continue;
    best = { player: p, wage, until: year + 1 + contractYears('men_first', p.seasonAge + 1)[0], score };
  }
  return best;
  };
}
/** Com quem, entre os que estão em último ano, o clube da IA renova antes dos outros chegarem: o melhor que tem vaga no elenco, está à altura do clube e aceita ficar. */
export function earlyRenewal({ club, squad, seed, year }: Buyer, ending: readonly MarketPlayer[]): MarketPlayer | null {
  const aim = clubLevel(club.reputation, club.profile), of = (p: MarketPlayer): number => worth(club.profile, p.level, p.seasonAge, p.position, p.potential);
  return ending.filter((p) => p.age >= 18 && p.seasonAge <= 32 && of(p) >= aim - 4 && !benched(p, club, squad) && stance(seed, year, p, club).will !== 'refuses' && !waits(seed, year, p, club))
    .sort((a, b) => of(b) - of(a) || compareText(a.key, b.key))[0] ?? null;
}
/** Sobra no elenco: há gente bastante na posição à frente dele. */
export const benched = (p: MarketPlayer, club: MarketClub, squad: readonly MarketPlayer[]): boolean => depth(club, squad, p.position).indexOf(p) >= need(wantedSize(club), p.position);
/** O quanto a proposta de outro clube puxa um atleta em fim de contrato. morale: só se conhece a de quem é de uma pessoa. */
export const pullOf = (seed: string, year: number, p: MarketPlayer, from: MarketClub, squad: readonly MarketPlayer[], to: MarketClub, wage: number, morale = 0): number =>
  pull(p, descent(p, from, to), wage, benched(p, from, squad), patience(seed, year, p.key), morale, waits(seed, year, p, from));

export const compareInterest = (a: Interest, b: Interest): number => b.score - a.score || compareText(a.player.key, b.player.key);
/** Primeira oferta, com margem para negociar, e a duração do contrato oferecido. */
export function firstOffer(b: Buyer, i: Interest): { fee: number; seasons: number; sellOnPct: number } {
  const r = new Rng(`${b.seed}/offer/${b.year}/${b.club.name}/${i.player.key}`), age = i.player.seasonAge;
  const seasons = (age <= 22 ? r.int(3, 5) : age <= 28 ? r.int(3, 4) : age <= 31 ? r.int(2, 3) : age <= 33 ? r.int(1, 2) : 1) - (['conservative', 'indebted'].includes(b.club.profile) && age <= 31 ? 1 : 0);
  const fee = round(i.max * r.range(.8, 1));
  // Por um jovem, parte do preço pode ir em percentual da próxima venda: sai menos dinheiro hoje e o vendedor ganha se ele estourar.
  const sellOnPct = age <= SELL_ON.maxAge && r.chance(SELL_ON.offerChance) ? SELL_ON.offers[r.int(0, SELL_ON.offers.length - 1)]! : 0;
  return { fee: cashFor(fee, sellOnPct, age), seasons, sellOnPct };
}

// ===== vendedor =====
export interface Seller { club: MarketClub; squad: readonly MarketPlayer[]; money: Money; rate: number; seed: string; year: number; day: string }
/** O preço que o clube pede: contrato perto do fim, reserva e aperto financeiro baixam; titular e destaque sobem. */
export function askingPrice(s: Seller, p: MarketPlayer): number {
  const { club, money } = s, order = depth(club, s.squad, p.position).indexOf(p), n = need(wantedSize(club), p.position);
  const years = (Date.parse(p.until) - Date.parse(s.day)) / 31_557_600_000;
  const contract = clamp(.35 + .3 * years, .4, 1.1), role = order < 0 ? 1 : order < Math.ceil(n / 2) ? 1.2 : order < n ? .95 : .7;
  const star = p.level > clubLevel(club.reputation, club.profile) + 8 ? 1.25 : 1;
  const pressure = club.recovering || money.payables > 0 ? .65 : money.loans > 0 && money.cash < 2 * money.payroll ? .85 : 1;
  const mood = new Rng(`${s.seed}/ask/${s.year}/${club.name}/${p.key}`).range(.9, 1.1);
  // Quem não quer ficar sai mais barato, além do desconto do contrato curto.
  const goes = leaving(s.seed, s.year, p, club) ? .9 : 1;
  return round(value(s.rate, p.level, p.seasonAge, p.position, p.potential) * STYLE[club.profile].ask * contract * role * star * pressure * mood * goes);
}
export type SaleAnswer = { kind: 'accept' } | { kind: 'counter'; fee: number } | { kind: 'reject'; reason: Reason };
/** O valor de referência que a busca do mercado mostra a este clube, em centavos. rate: a régua de salários da posição do atleta. */
export function guideFee(rate: number, seed: string, club: Pick<MarketClub, 'name' | 'country'>, p: MarketPlayer, year: number): number {
  const { low, high } = observe(seed, club, p, year), worth = value(rate, (low + high) / 2, p.seasonAge, p.position);
  // Passos de 100 mil. Quem vale menos que isso vai em passos de 10 mil: régua zero deixaria a proposta sem poder ser enviada.
  return Math.round(worth / 1e7) * 1e7 || Math.max(1, Math.round(worth / 1e6)) * 1e6;
}
/** Multa rescisória: quatro anos de salário, e nunca menos que três vezes a régua que o dono faz do atleta. Em passos de 100 mil, para cima. */
/** Como o computador paga uma pessoa: em três vezes quando o preço passa desta parte do caixa; jovem leva bônus. */
export const AI_PLAN = { cashShare: .4, youngUnder: 22, bonusShare: .1, bonusGames: 20 } as const;
export const releaseClause = (wageCentsMonth: number, guideCents: number): number => Math.ceil(Math.max(48 * wageCentsMonth, 3 * guideCents) / 1e7) * 1e7;
/** Quanto do preço pedido o vendedor aceita depois de cada contraproposta que já fez: cede 6% na segunda, mais 4% na terceira, e acabou. */
export const PATIENCE = [1, .94, .9] as const;
/** Parte do último pedido abaixo da qual a paciência acaba, depois de 1, 2 e 3 contrapropostas do vendedor. */
const WALK = [0, .7, .8, .98] as const;
/** O que a próxima oferta precisa alcançar para o clube não encerrar a conversa: a tela diz antes. Sobe em passos de mil, sem passar do pedido. */
export function leastBid(countered: number, asked: number, previous: number): number {
  const least = Math.ceil(asked * WALK[Math.min(countered, 3)]! / 1e5) * 1e5;
  // Até a última palavra também é preciso subir o que já se ofereceu.
  return Math.min(asked, countered < 3 ? Math.max(least, previous + 1e5) : least);
}
/**
 * countered: quantas contrapropostas o vendedor já fez nesta conversa; asked: o valor da última; raised: o comprador subiu desde a oferta anterior.
 * A primeira pede o preço; cada uma das duas seguintes cede menos que a anterior, até a última palavra. A paciência acaba antes com quem não sobe a
 * oferta ou fica longe demais do que foi pedido.
 */
export function answerOffer(s: Seller, p: MarketPlayer, fee: number, countered = 0, asked = 0, raised = true): SaleAnswer {
  const ask = askingPrice(s, p), left = s.squad.filter((x) => x.category === p.category && x.position === p.position).length - 1;
  // Ficar sem cobertura na posição só por uma oferta fora do comum, para pagar um acordo de dívida, ou por quem sairia de graça no fim do ano.
  if (p.category === 'men_first' && !s.club.recovering && !leaving(s.seed, s.year, p, s.club) && left < need(wantedSize(s.club), p.position) - 1 && fee < 1.5 * ask) return { kind: 'reject', reason: 'key_player' };
  const no = { kind: 'reject', reason: 'fee_too_low' } as const;
  if (!countered) return fee >= ask ? { kind: 'accept' } : fee < .5 * ask ? no : { kind: 'counter', fee: ask };
  const floor = PATIENCE[countered];
  if (floor === undefined) return fee >= WALK[3] * asked ? { kind: 'accept' } : no;
  if (fee >= floor * ask) return { kind: 'accept' };
  return !raised || fee < WALK[countered]! * asked ? no : { kind: 'counter', fee: Math.min(asked, round(Math.max(floor * ask, (asked + fee) / 2))) };
}

// ===== atleta =====
/** O atleta decide por salário, tamanho do clube, mudança de país, espaço no elenco atual e idade. Em caso de não, minimum é o salário que o convenceria; em ambition, nenhum convence. */
export function answerPlayer(seed: string, year: number, p: MarketPlayer, seller: MarketClub, sellerSquad: readonly MarketPlayer[], buyer: MarketClub, wage: number): { ok: true } | { ok: false; reason: Reason; minimum: number } {
  const step = buyer.reputation - seller.reputation, order = depth(seller, sellerSquad, p.position).indexOf(p), spare = order >= need(wantedSize(seller), p.position);
  const far = p.country === buyer.country || buyer.country === seller.country ? 0 : p.confederation === buyer.confederation ? .05 : .1;
  const mood = new Rng(`${seed}/player/${year}/${buyer.name}/${p.key}`).range(-.06, .06);
  const factor = clamp(1 - .008 * step + far + mood - (spare ? .12 : 0) - (p.seasonAge > 31 ? .05 : 0), .8, 1.6);
  const minimum = Math.max(WAGE_FLOOR[p.category] * 100, Math.ceil(p.wage * factor / 1000) * 1000);
  if (!spare && snubs(p, seller, buyer)) return { ok: false, reason: 'ambition', minimum: Math.ceil(1.5 * minimum) };
  const limit = drop(p.level, p.seasonAge, buyer) + (spare || p.seasonAge > 31 ? MARKET.descentSlack : 0);
  // Clube menor fechado para quem tem 27 anos ou mais e fora da reserva: aceita só com salário bem acima do atual, por sorteio que cresce com a idade e com a oferta; menos quando a ambição dele é alta.
  if (!spare && p.seasonAge >= 27 && buyer.reputation < seller.reputation && (snubs(p, seller, buyer) || descent(p, seller, buyer) > limit)) {
    const need = p.seasonAge >= 30 ? 2 : 3, ratio = wage / p.wage, gap = merit(p.level) - buyer.reputation;
    const damp = clamp(1 - gap / 100, .3, 1);
    const chance = (p.seasonAge >= 30 ? clamp(.3 + .05 * (p.seasonAge - 30) + .15 * (ratio - 2), 0, .9) : clamp(.1 + .1 * (ratio - 3), 0, .3)) * damp;
    if (ratio < need || new Rng(`${seed}/player/${year}/${buyer.name}/${p.key}/pay`).range(0, 1) >= chance) return { ok: false, reason: 'ambition', minimum: Math.ceil(need * p.wage / 1000) * 1000 };
    return { ok: true };
  }
  // Se na grama ele iria, o motivo é o piso, e quem propôs precisa saber.
  if (descent(p, seller, buyer) > limit && wage < 1.5 * minimum) return { ok: false, reason: descent(p, seller, { ...buyer, synthetic: false }) > limit ? 'club_level' : 'synthetic_pitch', minimum: Math.ceil(1.5 * minimum) };
  return wage >= minimum ? { ok: true } : { ok: false, reason: 'wage', minimum };
}

/**
 * O que o atleta diria a uma sondagem do comprador, pelas contas de answerPlayer. ask: o salário pedido, arredondado para cima em dois algarismos, para que
 * oferecer isso baste. likely: viria por ele; unlikely: acha o clube pequeno demais e só viria por esse salário fora do comum; no: não desceria por salário nenhum, ou pede mais do que `most`, o teto do mundo.
 */
export function sound(seed: string, year: number, p: MarketPlayer, seller: MarketClub, sellerSquad: readonly MarketPlayer[], buyer: MarketClub, most: number): { ask: number; interest: 'likely' | 'unlikely' | 'no'; why: 'ambition' | 'club_level' | 'synthetic_pitch' | 'money' | null } {
  const a = answerPlayer(seed, year, p, seller, sellerSquad, buyer, 0), least = a.ok ? 0 : a.minimum, step = 10 ** Math.max(0, String(least).length - 2), ask = Math.ceil(least / step) * step;
  const why = !a.ok && a.reason === 'ambition' ? 'ambition' as const : least > most ? 'money' as const : !a.ok && (a.reason === 'club_level' || a.reason === 'synthetic_pitch') ? a.reason as 'club_level' | 'synthetic_pitch' : null;
  return { ask, why, interest: why === 'ambition' || why === 'money' ? 'no' : why ? 'unlikely' : 'likely' };
}

/** O que a pessoa pode fazer com os contratos do próprio clube. */
export const DEALS = {
  /** Propostas por atleta em cada mês. O banco confere. */
  offersPerMonth: 3,
  /** Quanto mais o atleta pede por ano que falte para a duração que é comum na idade dele. */
  shortPremium: .1,
  /** Quanto a moral muda o salário pedido na renovação, de ponta a ponta. */
  morale: .15,
  /** Dispensa: parte dos salários que faltam até o fim do contrato; lesionado recebe tudo. Nunca menos de um mês de salário. */
  severancePct: 50, injuredPct: 100,
} as const;

/** Quanto o clube paga hoje por um atleta deste nível e idade nesta categoria: a mesma conta de salário da virada. */
export const usualWage = (squad: readonly MarketPlayer[], category: Category, level: number, seasonAge: number): number =>
  Math.max(WAGE_FLOOR[category] * 100, wageRate(squad, category) * wageWeight(level, seasonAge));

export type DealReason = 'wage' | 'length' | 'club_level' | 'long_contract' | 'ambition' | 'unhappy' | 'outside_offer';
export type DealAnswer = { ok: true } | { ok: false; reason: DealReason; asks: { wage: number; years: number } | null };
/**
 * A resposta do atleta a um contrato novo. Salário: o que ele responderia no mercado (answerPlayer), partindo do salário usual para o nível dele.
 * Duração: a faixa que a virada usa na idade dele; menos do que ela, ele cobra; mais, não assina. years conta temporadas inteiras de compromisso novo.
 * held: quantas ele já tem garantidas. asks sempre seria aceito.
 */
export function answerDeal(seed: string, year: number, p: MarketPlayer, from: MarketClub, fromSquad: readonly MarketPlayer[], to: MarketClub, base: number, wage: number, years: number, held = 0, cap: number = MARKET.maxSeasons): DealAnswer {
  const [low, high] = contractYears(p.category, p.seasonAge), longest = Math.min(high, cap);
  if (held >= longest) return { ok: false, reason: 'long_contract', asks: null };
  const signed = Math.min(years, longest), a = answerPlayer(seed, year, { ...p, wage: base * (1 + DEALS.shortPremium * Math.max(0, Math.min(low, longest) - signed)) }, from, fromSquad, to, wage);
  if (!a.ok && a.reason === 'ambition') return { ok: false, reason: 'ambition', asks: null };
  if (years > longest) return { ok: false, reason: 'length', asks: { wage: a.ok ? wage : a.minimum, years: longest } };
  return a.ok ? a : { ok: false, reason: a.reason === 'club_level' ? 'club_level' : 'wage', asks: { wage: a.minimum, years } };
}

/** Multa da dispensa que vale a partir de amanhã. days: dias de contrato que faltam depois de hoje. */
export function severance(wageCentsMonth: bigint, days: number, injured: boolean): bigint {
  const due = wageCentsMonth * 12n * BigInt(days) / 365n * BigInt(injured ? DEALS.injuredPct : DEALS.severancePct) / 100n, least = wageCentsMonth > 0n ? wageCentsMonth : 1n;
  return due > least ? due : least;
}

// ===== conversa com o atleta e o empresário =====
/**
 * Depois que os clubes acertam o valor, uma pessoa ainda combina o contrato. O empresário pede margem sobre o salário que convenceria o atleta e luvas em
 * meses de salário, cede em até três rodadas e leva comissão sobre o contrato todo. Os números são escolha do jogo; a FIFA propôs um teto de 5% para a
 * comissão de quem representa o atleta, hoje suspenso.
 */
/** Dinheiro que vem depois vale menos para quem vende: 8% ao ano, e o bônus pela metade, porque pode não vir. */
export const DEFER = { yearly: .08, bonus: .5 } as const;
export const presentFactor = (installments: number): number => Array.from({ length: installments }, (_, i) => (1 + DEFER.yearly) ** -i).reduce((a, b) => a + b, 0) / installments;
export const TALKS = { margin: 1.1, size: { usual: 65, per: 200, least: -.05, most: .15 }, rival: { each: .05, most: .15, signingMonths: 3 }, agentPct: 5, rounds: 3, walk: .7, least: .9, shorter: .1 } as const;
const twoDigits = (value: number): number => { const cents = Math.round(value), step = 10 ** Math.max(0, String(cents).length - 2); return Math.ceil(cents / step) * step; };
/** Para baixo: arredondada para cima, uma diferença pequena nunca andaria. */
const threeDigitsDown = (value: number): number => { const cents = Math.round(value), step = 10 ** Math.max(0, String(cents).length - 3); return Math.floor(cents / step) * step; };
export interface Contract { wageCents: number; seasons: number; signingCents: number }
/** O salário que o empresário começa pedindo num clube comum. É o que a busca e as telas mostram: o mínimo do atleta não sai do servidor. */
/** Folga escondida do empresário para um atleta neste ano: de 5% a 40% acima do piso, sorteada pela semente do mundo. Quem compra não a conhece, então não dá para descobrir o piso dividindo o pedido. */
export const askMargin = (seed: string, year: number, key: string): number => clamp(1.22 + .1 * new Rng(`${seed}/ask-margin/${year}/${key}`).gauss(), 1.05, 1.4);
export const agentWage = (minimum: number, margin: number = TALKS.margin): number => twoDigits(minimum * margin);
/** Quanto acima do que o convence o empresário começa pedindo: clube maior paga mais, e atleta disputado pede mais. */
export const agentMargin = (buyerReputation: number, rivals: number, hidden: number = TALKS.margin): number =>
  hidden + clamp((buyerReputation - TALKS.size.usual) / TALKS.size.per, TALKS.size.least, TALKS.size.most) + Math.min(TALKS.rival.most, rivals * TALKS.rival.each);
/** minimum: o salário que convence o atleta. leaving: contrato no último ano. allowed: prazos possíveis para a idade. */
export function agentAsk(minimum: number, seasonAge: number, leaving: boolean, allowed: readonly [number, number], margin: number = TALKS.margin, rivals = 0): Contract {
  const wageCents = twoDigits(minimum * margin), months = (leaving ? 6 : seasonAge > 30 ? 4 : seasonAge < 24 ? 2 : 3) + Math.min(TALKS.rival.signingMonths, rivals); // disputado, pede também mais luvas
  return { wageCents, seasons: clamp(seasonAge < 24 ? 4 : seasonAge > 30 ? 2 : 3, allowed[0], allowed[1]), signingCents: twoDigits(wageCents * months) };
}
/**
 * A resposta à oferta da rodada `round` (1 a 3). Luvas acima de metade do pedido compensam salário, divididas pelos meses do contrato; contrato mais
 * curto que o pedido encarece. A contraproposta anda metade do caminho até o que foi oferecido (ou até o mínimo, se a oferta ficou abaixo dele)
 * e nunca pede menos salário do que o comprador já ofereceu.
 */
export function agentAnswer(round: number, minimum: number, ask: Contract, offer: Contract): { kind: 'accept' } | { kind: 'reject' } | { kind: 'counter'; ask: Contract } {
  if (offer.wageCents < TALKS.walk * minimum) return { kind: 'reject' };
  const shorter = 1 + TALKS.shorter * Math.max(0, ask.seasons - offer.seasons);
  const worth = offer.wageCents + (offer.signingCents - ask.signingCents / 2) / (12 * offer.seasons);
  if (offer.wageCents >= TALKS.least * minimum && worth >= ask.wageCents * shorter) return { kind: 'accept' };
  if (round >= TALKS.rounds) return { kind: 'reject' };
  return { kind: 'counter', ask: { ...ask, wageCents: Math.min(ask.wageCents, Math.max(offer.wageCents, threeDigitsDown((ask.wageCents + Math.max(minimum, worth)) / 2))) } };
}
export const agentFee = (c: Contract): number => Math.round((c.wageCents * 12 * c.seasons * TALKS.agentPct) / 100);
