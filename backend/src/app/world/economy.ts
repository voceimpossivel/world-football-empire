// Regras econômicas dos clubes. Funções puras, usadas pelo relógio do mundo e pelo laboratório.
// Só + - * / sobre números: o mesmo resultado em qualquer máquina. Preços constantes: ainda não há inflação.
import { createHash } from 'node:crypto';
import type { Sectors } from '../../modules/infrastructure/contract.ts';
import type { Profile } from '../universe/generate.ts';

/** Tudo que se calibra está aqui. Valores em reais ou frações. */
export const RULES = {
  /** Fontes, como fração da receita de referência (a da liga inteira para TV e prêmios, a do próprio clube para patrocínio). */
  tv: .30, tvEqualShare: .5, prizes: .04, sponsorship: .45,
  /** Premiação da copa nacional, como fração da receita de referência de todos os inscritos. Saiu da dos prêmios de liga: o total é o mesmo de antes dela. */
  cupPrizes: .01,
  /** Estádio: por lugar e por ano, crescendo com a reputação. Base: fração da receita de referência. */
  seatUpkeep: 60, seatUpkeepPerReputation: 2.2, academy: .06,
  /**
   * Funcionamento: viagens, administração e comissão técnica, enquanto esses módulos não existem. Fração da receita de referência.
   * Era .10 antes da copa: a diferença compensa a bilheteria que ela acrescentou, medida no laboratório (economy-lab, com e sem --no-cup).
   */
  operations: .115,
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
  /** Em quantos anos a folha sugerida abre espaço para quitar as contas em atraso. */
  arrearsYears: 3n,
  /** Na virada, a folha de um clube com contas em atraso ou em acordo não desce disto, em fração da receita: abaixo não se monta um elenco. */
  payrollFloor: .3,
  /** O clube da IA que gasta mais do que sustenta corta antes de atrasar: em quantos meses o caixa pode cobrir a diferença, e o mínimo que resta da folha usual numa virada. */
  carefulMonths: 12, carefulCut: .8,
  /** Caixa, em receitas anuais, acima do qual o clube aumenta a folha, e até quantas vezes a de referência. */
  ambitionReserve: .25, ambitionCap: 2,
  /** O teto acima cede a quem ficou rico demais para o próprio porte: pode gastar em salários, a cada ano, esta parte do excedente. */
  windfall: .125,
  /** Quem está em dia não persegue folha menor que esta parte da receita: a cota igual da TV sustenta clube pequeno mais do que o nome dele. */
  payrollShare: .5,
};

/** Acordo de dívida: regras fixas e iguais para todos os clubes, de pessoa ou não. */
export const RECOVERY = {
  /** Começa no fechamento em que as contas em atraso completam estes meses sem parar e passam de um mês de receita. */
  afterMonths: 6,
  /** Avisa o clube quando faltam estes meses. */
  warnMonths: 3,
  /** Depois de romper um, o próximo só depois destes meses. */
  waitMonths: 12,
  /** Juros ao ano da dívida renegociada, em pontos-base. */
  interestBp: 500n,
  /** Meses iniciais só com juros: a folha leva tempo para encolher, porque contrato em vigor é respeitado. */
  graceMonths: 12,
  /** O prazo, depois da carência, é o menor número de anos em que parcela e juros do primeiro ano cabem nesta fração da receita; no máximo, o maior. */
  service: .15, minYears: 3, maxYears: 15,
  /**
   * Desconto, só se não houve outro nestes anos: os juros cobrados durante o aperto e, se nem assim a dívida cabe no maior prazo, o que
   * passa disso. Fora esse caso extremo, ninguém deixa de pagar o que gastou.
   */
  discountEveryYears: 10,
  /** Parcelas que podem ficar para trás; na seguinte, o acordo se rompe e o que falta volta a ser conta em atraso. */
  tolerance: 3,
} as const;

export interface ClubEconomy {
  /** Gente na cidade do estádio e preço de cada setor, em por cento. */ city?: number | null; sectorPrices?: SectorPrices | undefined;
  reputation: number; profile: Profile;
  /** Divisão na liga nacional; nulo para quem não disputa nenhuma. */
  tier: number | null;
  /** Disputa um campeonato nacional que o jogo não mostra: recebe por ele uma estimativa. Só para quem tem tier nulo. */
  unseenLeague?: boolean;
  /** Nulo: estádio desconhecido, sem bilheteria nem manutenção. */
  capacity: number | null;
  /** 1 é o país padrão. */
  market: number;
  /** Parte da manutenção do estádio que é do clube: metade de um dividido por dois, nada de um alugado. Ausente é 1. */
  upkeep?: number;
  /** Parte da bilheteria que paga de aluguel em casa. Ausente é 0. */
  rent?: number;
  /** Receita anual esperada de shows no estádio, em reais. Ausente é 0. */
  shows?: number;
  /** Divisão dos lugares, serviços e piso do estádio. Ausentes: a divisão de costume, nenhum serviço além do básico e grama. */
  sectors?: Sectors | null; services?: number; /** Lugares que obras acrescentaram à casa. */ added?: number; synthetic?: boolean;
  /** Quanto o clube gasta na base, sobre o usual do porte dele. Ausente: 1, como em todo clube da IA. */
  academy?: number;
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

/**
 * Tamanho do mercado de um país: a folha anual dos clubes sobre a usual para o porte deles. Cada clube conta até o dobro da relação mediana,
 * e pelo menos metade dela: nenhum, sozinho, move o país. Na fundação ninguém chega perto disso.
 */
export function marketSize(clubs: readonly { paid: number; usual: number }[]): number {
  const known = clubs.filter((c) => c.usual > 0), ratios = known.map((c) => c.paid / c.usual).sort((a, b) => a - b), middle = ratios[Math.floor((ratios.length - 1) / 2)];
  if (!middle) return 1;
  const paid = known.reduce((n, c) => n + clamp(c.paid, c.usual * middle / 2, c.usual * middle * 2), 0);
  return clamp(paid / known.reduce((n, c) => n + c.usual, 0), .3, 3);
}

export const leagueContext = (clubs: ClubEconomy[]): LeagueContext => ({ clubs: clubs.length, pot: clubs.reduce((n, c) => n + referenceRevenue(c), 0) });

// ===== bilheteria =====
const PRICE: Record<Profile, number> = { developer: .95, buyer: 1.05, seller: .95, indebted: 1.05, investor: 1.1, traditional: 1, rebuilding: .9, conservative: 1 };

/** Preço médio do ingresso, em reais inteiros. */
export const ticketPrice = (c: ClubEconomy, friendly = false): number =>
  Math.max(5, Math.round((8 + c.reputation * .55) * (c.tier === 1 ? 1 : .8) * c.market * PRICE[c.profile] * (friendly ? .5 : 1)));

/** Lugares que o tamanho do clube pede, a mesma conta com que o gerador dá estádio a quem não tem. */
export const fanBase = (reputation: number): number => 2500 + reputation * reputation * 7.5;
/** Até quantas vezes esse tanto o clube mantém aberto, e até onde uma obra pode levar a casa. */
export const SEATS_NEEDED = 1.3;
/** Lugares que o clube mantém abertos: quem encolheu fecha setores, em vez de pagar para sempre pelo estádio de quando era grande. */
const openSeats = (c: ClubEconomy): number => Math.min(c.capacity ?? 0, SEATS_NEEDED * fanBase(c.reputation));

/**
 * Setores. space: quanto da arquibancada cada lugar ocupa; price: preço sobre a cadeira comum; fill: procura sobre a dela; demand: compradores, sobre a torcida do clube.
 * O popular cabe mais gente e enche antes, mas rende menos com a casa cheia; premium e camarote rendem muito até acabar quem compra. Estimativas; fontes em docs/ESTADIOS_REAIS.md.
 */
export const SECTORS = {
  popular: { space: .75, price: .6, fill: 1.3, demand: Infinity, weight: 1.1, form: .5, big: .4, city: false }, standard: { space: 1, price: 1, fill: 1, demand: Infinity, weight: .8, form: 0, big: 0, city: false },
  premium: { space: 1.4, price: 2.2, fill: 1, demand: .12, weight: .65, form: 0, big: .9, city: true }, box: { space: 2.5, price: 6, fill: 1, demand: .03, weight: .55, form: 0, big: 1.2, city: true },
} as const;
/** Quanto o tamanho da cidade pesa na procura por premium e camarote: 1 numa cidade de 1,5 milhão, e também quando não se sabe. */
export const cityDemand = (people: number | null | undefined): number => (people ? clamp((people / 1_500_000) ** .15, .8, 1.25) : 1);
export type Sector = keyof typeof SECTORS;
export const SECTOR_NAMES = Object.keys(SECTORS) as Sector[];
/** A divisão de costume. Com ela a bilheteria é exatamente a que o preço médio do clube dá. */
export const USUAL_SECTORS: Sectors = { popular: 200, premium: 80, box: 20 };
export const permille = (s: Sectors): Record<Sector, number> => ({ popular: s.popular, standard: 1000 - s.popular - s.premium - s.box, premium: s.premium, box: s.box });
/** O que pesa na procura de cada setor neste jogo. */
export interface Taste { /** Aproveitamento do mandante além do comum. */ hot: number; /** Atração do jogo além da de um comum. */ big: number; appeal: number; price: number; city: number; sectorPrices?: SectorPrices | undefined }
export type SectorPrices = Record<Sector, number>;
const PLAIN: Taste = { hot: 0, big: 0, appeal: 1, price: 1, city: 1 };
/** Gente e dinheiro (em ingressos comuns) por lugar da casa, com a procura dada; cada setor responde à sua maneira. */
function filled(s: Sectors, capacity: number, demand: number, reputation: number, t: Taste = PLAIN): { people: number; money: number; by: Record<Sector, number> } {
  const share = permille(s);
  let people = 0, money = 0;
  const by = {} as Record<Sector, number>;
  for (const k of SECTOR_NAMES) {
    const r = SECTORS[k], own = (t.sectorPrices?.[k] ?? 100) / 100, city = r.city ? t.city : 1;
    const wanted = demand * r.fill * Math.max(.2, 1 + r.form * t.hot + r.big * t.big) * city * priced(t.price * own, t.appeal, r.weight);
    const n = Math.min(share[k] / 1000, r.demand * city * fanBase(reputation) / Math.max(1, capacity)) * Math.min(1, wanted);
    by[k] = n; people += n; money += n * r.price * own;
  }
  return { people, money, by };
}
/** Cada nível de serviços (bares, lojas, estacionamento) rende esta parte a mais da bilheteria, já descontado o que custa manter. */
export const SERVICE_GAIN = .1;
/** Manutenção do estádio com gramado sintético, sobre a comum. */
const SYNTHETIC_UPKEEP = .85;
/** O gramado sintético: preço da instalação e anos até trocar o tapete. A troca é guardada todo ano na manutenção. */
export const SYNTHETIC_PITCH = { fixed: 3_000_000, seat: 80, days: 60, life: 8 } as const;

export interface Gate {
  home: ClubEconomy; awayReputation: number;
  /** Aproveitamento do mandante e do visitante, de 0 a 1; nulo sem jogos na temporada. */
  homeForm: number | null; awayForm: number | null;
  friendly: boolean;
  /** Sorteio em [0, 1). */
  luck: number;
  /** Multiplicador do embaixador; ausente é 1. Não passa da lotação. */
  crowd?: number;
  /** Quanto o jogo atrai, sobre um de liga comum: campeonato e fase (appealOf). Ausente é 1. */
  appeal?: number;
  /** O que a chuva deixa do público. Ausente é 1. */
  weather?: number;
  /** Preço que o clube cobra, sobre o de costume. Ausente é 1. */
  price?: number;
}
/**
 * Quanto cada jogo atrai, e quanto o preço pesa. A média de um ano comum fica perto de 1. Estimativas; o que se achou publicado está em docs/ESTADIOS_REAIS.md.
 * priceWeight: com preço p num jogo de atração a, a procura cai como 1 + w(1 - p/a): o mesmo aumento espanta menos gente numa final do que no estadual.
 */
export const DEMAND = {
  kind: { regional: .85, league: 1, cup: .95, continental: 1.1 },
  stage: { oitavas: 1.05, quartas: 1.12, semifinal: 1.25, acesso: 1.25, final: 1.4 },
  /** A liga atrai mais perto do fim: da primeira à última rodada. */
  round: [.95, 1.05],
  rain: { none: 1, light: .97, heavy: .88, storm: .75 },
  priceWeight: .8,
} as const;
export interface Occasion { kind: keyof typeof DEMAND.kind; stage: string | null; /** De 0 a 1, na liga. */ progress: number }
const stageOf = (stage: string | null): keyof typeof DEMAND.stage | null => (['oitavas', 'quartas', 'semifinal', 'acesso', 'final'] as const).find((s) => stage !== null && new RegExp(`(^|_)${s}(_|$)`).test(stage)) ?? null;
/** De quartas de final em diante. */
export const decisive = (o: Occasion): boolean => ![null, 'oitavas'].includes(stageOf(o.stage));
/** Preço que o clube da IA cobra, em porcento do de costume: só sobe quando a procura aguenta. */
export const aiPercent = (appeal: number): number => (appeal >= 1.2 ? 130 : 100);
export function appealOf(o: Occasion): number {
  const s = stageOf(o.stage);
  return DEMAND.kind[o.kind] * (s ? DEMAND.stage[s] : 1) * (o.kind === 'league' && !s ? DEMAND.round[0] + (DEMAND.round[1] - DEMAND.round[0]) * o.progress : 1);
}
/** Procura com o preço cobrado, sobre a do preço de costume. */
function priced(price: number, appeal: number, w: number): number {
  return Math.max(.05, 1 + w * (1 - price / appeal)) / (1 + w * (1 - 1 / appeal));
}
/** Preço médio cobrado no jogo, em reais inteiros. */
export const gatePrice = (g: Gate): number => (g.price === undefined ? ticketPrice(g.home, g.friendly) : Math.max(1, Math.round(ticketPrice(g.home, g.friendly) * g.price)));
/** Clube de massa enche a casa mais que o comum: a cada ponto de reputação acima do piso, esta parte da lotação, até o teto. Conferido com a ocupação do Brasileirão de 2025. */
export const MASS = { from: 65, perPoint: .008, most: .14 } as const;
/** A procura pela casa antes do preço; pode passar de 1, e a sobra segura quem acharia caro. */
/** Procura sem teto: pode passar de 1 (a casa não chega) em jogo que atrai mais gente. */
export function rawDemandOf({ home, awayReputation, homeForm, awayForm, luck, crowd = 1, appeal = 1, weather = 1 }: Gate): number {
  const occupancy = .27 + home.reputation * .0035 + awayReputation * .0015 + ((homeForm ?? .45) - .45) * .35 + ((awayForm ?? .45) - .45) * .08 + (luck - .5) * .16
    + Math.min(MASS.most, Math.max(0, home.reputation - MASS.from) * MASS.perPoint);
  return Math.max(0, occupancy) * crowd * appeal * weather;
}
export function demandOf(g: Gate): number {
  return clamp(rawDemandOf(g) * 1, .05, 1);
}
/**
 * Lugar que veio de obra enche conforme a procura: com a torcida bem maior que a casa, mais que os de sempre; com a casa já do
 * tamanho da torcida, quase nada. É o que separa a obra que se paga da que não se paga.
 */
export const NEW_SEATS = { least: .25, most: 1.8, from: 1, to: 2, full: .95, /** Arquibancada nova pede menos manutenção que o estádio antigo, por lugar. */ upkeep: .4 } as const;
function withNewSeats(c: ClubEconomy, capacity: number, x: number): number {
  const added = Math.min(c.added ?? 0, capacity);
  if (!added) return x;
  // A metade dos lugares novos já conta como casa: quanto maior a obra, menos procura sobra para cada lugar.
  const pressure = fanBase(c.reputation) / (capacity - added / 2), n = NEW_SEATS;
  const times = clamp(n.least + (n.most - n.least) * (pressure - n.from) / (n.to - n.from), n.least, n.most);
  return (x * (capacity - added) + Math.min(n.full, x * times) * added) / capacity;
}
/** A casa neste jogo: lugares cheios no comum, e o que a divisão, a procura de cada setor e os preços mudam sobre isso. */
function house(g: Gate) {
  const c = g.home, capacity = c.capacity ?? 0, demand = demandOf(g), full = withNewSeats(c, capacity, Math.min(1, demand)), over = Math.max(1, demand);
  const taste: Taste = { hot: Math.max(0, (g.homeForm ?? .45) - .45), big: (g.appeal ?? 1) - 1, appeal: g.appeal ?? 1, price: g.price ?? 1, city: cityDemand(c.city), sectorPrices: c.sectorPrices };
  return { c, capacity, full, taste, mine: filled(c.sectors ?? USUAL_SECTORS, capacity, full * over, c.reputation, taste), usual: filled(USUAL_SECTORS, capacity, full, c.reputation) };
}
export function attendance(g: Gate): number {
  const { capacity, full, mine, usual } = house(g), half = g.friendly ? .5 : 1;
  return Math.floor(capacity * Math.min(1, usual.people > 0 ? full * (mine.people / usual.people) : 0) * half);
}
/** Bilheteria do jogo na casa, em reais inteiros: os lugares de um jogo comum ao preço médio, vezes o que os setores e os serviços mudam. */
export function gateMoney(g: Gate): number {
  const { c, capacity, full, mine, usual } = house(g), seats = Math.floor(capacity * full * (g.friendly ? .5 : 1));
  return Math.round(seats * gatePrice(g) * (1 + SERVICE_GAIN * (c.services ?? 0)) * (usual.money > 0 ? mine.money / usual.money : 0));
}
/**
 * Lugares e pagantes de cada setor no jogo em casa; a arquibancada comum fica com o resto da divisão inteira.
 * Setor não vende mais do que tem: o excedente vai para onde ainda há lugar, a começar pelas cadeiras.
 */
export function crowdBySector(g: Gate, spectators: number): Record<Sector, { seats: number; sold: number }> {
  const c = g.home, capacity = c.capacity ?? 0, s = c.sectors ?? USUAL_SECTORS, { by, people } = house(g).mine;
  const share = permille(s), seats = {} as Record<Sector, number>, sold = {} as Record<Sector, number>;
  for (const k of SECTOR_NAMES) seats[k] = Math.floor(capacity * share[k] / 1000);
  seats.standard += capacity - SECTOR_NAMES.reduce((n, k) => n + seats[k], 0);
  for (const k of SECTOR_NAMES) sold[k] = Math.min(seats[k], people > 0 ? Math.floor(spectators * by[k] / people) : 0);
  let left = spectators - SECTOR_NAMES.reduce((n, k) => n + sold[k], 0);
  for (const k of ['standard', 'popular', 'premium', 'box'] as const) { const more = Math.min(left, seats[k] - sold[k]); sold[k] += more; left -= more; }
  return { popular: { seats: seats.popular, sold: sold.popular }, standard: { seats: seats.standard, sold: sold.standard }, premium: { seats: seats.premium, sold: sold.premium }, box: { seats: seats.box, sold: sold.box } };
}
/** Preço em reais do lugar de cada setor: o ingresso do jogo pelo peso do setor, acertado para a média da casa continuar sendo o ingresso, vezes o que o clube escolheu. */
export function sectorPriceOf(g: Gate, sector: Sector): number {
  const { c, usual } = house(g);
  return Math.max(1, Math.round(gatePrice(g) * SECTORS[sector].price * ((c.sectorPrices?.[sector] ?? 100) / 100) * (usual.money > 0 ? usual.people / usual.money : 1)));
}
/** O que cada setor rende neste jogo: a fatia dele na bilheteria. */
export function sectorTakings(g: Gate, sector: Sector): number {
  const { mine } = house(g), own = (g.home.sectorPrices?.[sector] ?? 100) / 100;
  return mine.money > 0 ? Math.round(gateMoney(g) * mine.by[sector] * SECTORS[sector].price * own / mine.money) : 0;
}
/** O que o clube da IA cobra por setor: em jogo grande, mais de quem sente menos. */
export const aiSectorPrices = (appeal: number): SectorPrices | undefined => (appeal >= 1.2 ? { popular: 100, standard: 100, premium: 120, box: 130 } : undefined);
/** Os últimos cinco jogos pesam mais que a temporada. */
export const form = (season: { points: number; played: number }, recent: { points: number; played: number }): number | null =>
  season.played ? .4 * season.points / (3 * season.played) + .6 * recent.points / (3 * recent.played) : null;

/**
 * Salário mensal, em reais, de quem ocupa um cargo do clube. O embaixador custa mais do que rende em bilheteria a um clube em campanha normal:
 * só compensa a quem enche o estádio. O coordenador da base custa uma fatia do que o clube já gasta nela. Nunca menos de R$ 2.000.
 */
export function postWage(post: 'youth_coordinator' | 'ambassador', c: ClubEconomy, homeGames: number, crowd: number): number {
  const gate = { home: c, awayReputation: c.reputation, homeForm: null, awayForm: null, friendly: false, luck: .5 };
  const year = post === 'ambassador' ? (attendance({ ...gate, crowd }) - attendance(gate)) * ticketPrice(c) * homeGames * 1.1 : academyCost(c) * .1;
  return Math.max(2000, Math.ceil(year / 12));
}

/** Salário mensal, em reais, de alguém da comissão técnica: do nível 1 ao 5, de 0,3% a 3,4% da folha usual do porte do clube, e nunca menos de R$ 1.500 por nível. */
export const crewWage = (level: number, c: ClubEconomy): number => Math.ceil(Math.max(1500 * level, referenceRevenue(c) * RULES.openingPayroll * .003 * level * Math.sqrt(level) / 12));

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
/**
 * Prêmio de copa por alcançar uma fase; a do campeão é rounds + 1. A primeira não paga. Cada fase paga o dobro da anterior a metade
 * dos clubes, então todas custam o mesmo, e a soma do ano é a fração inteira.
 */
export function cupPrize(pot: number, rounds: number, reached: number): number {
  return reached < 2 ? 0 : pot * RULES.cupPrizes * 2 ** (reached - 2) / (rounds * 2 ** (rounds - 1));
}
/** Jogos em casa por ano no campeonato que o jogo não mostra. */
const UNSEEN_HOME_GAMES = 17;
/**
 * Renda anual, em reais, do campeonato nacional que o jogo não mostra: a cota e o prêmio de um clube médio do mesmo porte, e a bilheteria
 * contra times iguais a ele. Zero para quem joga uma liga do jogo e para quem não joga nenhuma.
 */
export function unseenLeague(c: ClubEconomy): { tv: number; tickets: number } {
  if (!c.unseenLeague || c.tier !== null) return { tv: 0, tickets: 0 };
  const gate = gateMoney({ home: c, awayReputation: c.reputation, homeForm: null, awayForm: null, friendly: false, luck: .5 });
  return { tv: referenceRevenue(c) * (RULES.tv + RULES.prizes), tickets: gate * (1 - (c.rent ?? 0)) * UNSEEN_HOME_GAMES };
}
const SPONSOR: Record<Profile, number> = { developer: 1, buyer: 1.05, seller: 1, indebted: 1, investor: 1.15, traditional: 1.05, rebuilding: .95, conservative: 1 };
export const sponsorship = (c: ClubEconomy): number => referenceRevenue(c) * RULES.sponsorship * SPONSOR[c.profile];
/** A reserva para trocar o tapete não passa desta fatia da receita: um gramado não estrangula o clube pequeno. */
const CARPET_CAP = .03;
export const stadiumUpkeep = (c: ClubEconomy): number => {
  const scale = (c.upkeep ?? 1) * c.market;
  const care = (c.synthetic ? SYNTHETIC_UPKEEP : 1) * (openSeats(c) - (1 - NEW_SEATS.upkeep) * Math.min(c.added ?? 0, openSeats(c))) * (RULES.seatUpkeep + c.reputation * RULES.seatUpkeepPerReputation);
  const carpet = c.synthetic ? Math.min(scale * (SYNTHETIC_PITCH.fixed + openSeats(c) * SYNTHETIC_PITCH.seat) / SYNTHETIC_PITCH.life, referenceRevenue(c) * CARPET_CAP) : 0;
  return scale * care + carpet;
};
const ACADEMY: Record<Profile, number> = { developer: 1.4, buyer: .85, seller: 1.2, indebted: .75, investor: 1, traditional: 1, rebuilding: 1, conservative: 1 };
export const academyCost = (c: ClubEconomy): number => referenceRevenue(c) * RULES.academy * ACADEMY[c.profile] * (c.academy ?? 1);

export const operatingCost = (c: ClubEconomy): number => referenceRevenue(c) * RULES.operations;

/** Receita de um ano típico na divisão atual, terminando na posição que a reputação sugere. */
export function projectedRevenue(c: ClubEconomy, league: LeagueContext | null, expectedPosition: number): number {
  if (!league) { const u = unseenLeague(c); return sponsorship(c) + u.tv + u.tickets + (c.shows ?? 0); }
  const gate = gateMoney({ home: c, awayReputation: 50, homeForm: null, awayForm: null, friendly: false, luck: .5 });
  // Líquida de aluguel: quem joga em estádio alheio não tem manutenção, e o que paga por partida não sustenta folha.
  return sponsorship(c) + tvShare(league, expectedPosition) + prize(league, expectedPosition) + gate * (1 - (c.rent ?? 0)) * (league.clubs - 1) + (c.shows ?? 0);
}

/** Receita que ampara crédito e folha: com um ano de história, a menor entre a realizada e a projetada; quem acabou de subir ou cair não se compromete. */
export const revenueBase = (last12Cents: bigint, fullYear: boolean, projectedCents: bigint): bigint => (fullYear && last12Cents < projectedCents ? last12Cents : projectedCents);

export interface Books {
  cash: bigint; /** Dívidas em valor positivo. */ loans: bigint; payables: bigint;
  /** O que falta de uma dívida em acordo, e os termos dele. */
  settlement?: bigint; deal?: Terms | null;
}
/** Termos de um acordo em curso. Valem os do dia em que foi fechado, mesmo que RECOVERY mude depois. */
export interface Terms { total: bigint; months: number; graceMonths: number; interestBp: bigint }
const yearlyInterest = (b: Books): bigint => (b.loans * RULES.interestBp + b.payables * RULES.arrearsBp + (b.settlement ?? 0n) * (b.deal?.interestBp ?? 0n)) / 10_000n;

/** Folha mensal que o clube sustenta pagando as demais despesas, juros e a amortização mínima. Quem tem caixa sobrando pode gastar um pouco dele. */
export function suggestedPayroll(c: ClubEconomy, base: bigint, b: Books): bigint {
  const pct = (v: bigint, f: number): bigint => v * BigInt(Math.round(f * 1000)) / 1000n;
  const running = cents(stadiumUpkeep(c) + academyCost(c) + operatingCost(c));
  const fixed = running + yearlyInterest(b) + b.loans * 12n / RULES.amortizationMonths + b.payables / RULES.arrearsYears + (b.deal ? b.deal.total * 12n / BigInt(b.deal.months) : 0n);
  const left = pct(base, RULES.payrollMargin) - fixed, cap = pct(base, RULES.payrollCap);
  const reserve = (running + cap) * RULES.reserveMonths / 12n;
  const year = min(left, cap) + pct(max0(b.cash - reserve), RULES.payrollFromReserve);
  return year > 0n ? year / 12n : 0n;
}
/**
 * Folha mensal que a virada persegue: a de referência acompanha o porte do clube (reputação e divisão), para cima e para baixo.
 * Só quem tem contas em atraso ou acordo é obrigado a caber no que sustenta; os outros ainda podem gastar demais,
 * e quem tem caixa parado aumenta a folha conforme o temperamento.
 * careful: o clube da IA não espera as contas atrasarem. Se gasta mais do que sustenta, a folha só passa disso pelo que o caixa cobre em um ano.
 */
export function payrollTarget(reference: number, opening: Size, now: Size & { profile: Profile }, money: { suggested: number; base: number; cash: number; troubled: boolean; careful?: boolean }): number {
  const usual = reference * size(now) / size(opening);
  if (money.troubled) return Math.min(usual, Math.max(money.suggested, money.base * RULES.payrollFloor / 12));
  const held = Math.max(money.suggested + Math.max(0, money.cash - 2 * usual) / RULES.carefulMonths, money.base * RULES.payrollFloor / 12, usual * RULES.carefulCut);
  const target = Math.max(money.careful ? Math.min(usual, held) : usual, Math.min(money.suggested, money.base * RULES.payrollShare / 12)), spare = Math.max(0, money.cash - money.base * RULES.ambitionReserve) / 12;
  return Math.min(Math.max(target * RULES.ambitionCap, target + spare * RULES.windfall), target + AMBITION[now.profile] * spare);
}
type Size = Pick<ClubEconomy, 'reputation' | 'tier'>;
const size = (c: Size): number => referenceRevenue({ reputation: c.reputation, tier: c.tier, profile: 'conservative', capacity: null, market: 1 });
/** Parte do caixa parado que o clube põe em salários a cada ano. Contrato dura mais que o caixa: é assim que clube rico também se complica. */
const AMBITION: Record<Profile, number> = { developer: .36, buyer: .9, seller: .36, indebted: .9, investor: 1, traditional: .6, rebuilding: .45, conservative: .24 };
/** Anos de gasto a mais na base que o clube quer ter guardados antes de subir o investimento: quem vive de formar sobe mais cedo. */
const ACADEMY_YEARS: Record<Profile, number> = { developer: 2, seller: 3, investor: 4, traditional: 4, rebuilding: 4, conservative: 4, buyer: 6, indebted: 6 };
/**
 * Nível de investimento na base que um clube da IA escolhe para o ano: o maior que o caixa acima da reserva sustenta por esses anos. costs é o custo
 * mensal de cada nível e usual, o índice do nível de quem não decide nada. Em aperto, ou sem sobra, fica no usual.
 */
export function academyChoice(profile: Profile, costs: readonly number[], usual: number, money: { base: number; cash: number; troubled: boolean }): number {
  const spare = money.troubled ? 0 : Math.max(0, money.cash - money.base * RULES.ambitionReserve) / ACADEMY_YEARS[profile];
  let best = usual;
  for (let i = usual + 1; i < costs.length; i++) if ((costs[i]! - costs[usual]!) * 12 <= spare) best = i;
  return best;
}
/** Comissão que um clube da IA contrata no ano: só quem tem dinheiro em caixa e nada atrasado, e melhor quanto maior o nome. */
export function aiCrewLevel(reputation: number, money: { base: number; cash: number; troubled: boolean }): 0 | 1 | 2 | 3 {
  if (money.troubled || money.cash < money.base * RULES.ambitionReserve) return 0;
  return reputation >= 70 ? 3 : reputation >= 45 ? 2 : 1;
}
export const creditLimit = (base: bigint): bigint => base * BigInt(Math.round(RULES.creditLimit * 1000)) / 1000n;

// ===== acordo de dívida =====
export interface Deal extends Terms { loans: bigint; arrears: bigint; discount: bigint }
/** interest: juros lançados desde que as contas começaram a atrasar. */
export function newDeal(b: Books, base: bigint, interest: bigint, repeated: boolean): Deal {
  const debt = b.loans + b.payables, room = base * BigInt(Math.round(RECOVERY.service * 1000)) / 1000n;
  // O maior principal que cabe: total/anos + total*juros = room.
  const payable = room * 10_000n * BigInt(RECOVERY.maxYears) / (10_000n + RECOVERY.interestBp * BigInt(RECOVERY.maxYears));
  const discount = repeated ? 0n : min(b.payables, interest + max0(debt - interest - payable)), total = debt - discount;
  let years = RECOVERY.minYears;
  while (years < RECOVERY.maxYears && total / BigInt(years) + total * RECOVERY.interestBp / 10_000n > room) years++;
  return { loans: b.loans, arrears: b.payables, discount, total, months: years * 12, graceMonths: RECOVERY.graceMonths, interestBp: RECOVERY.interestBp };
}
/** Quanto ainda pode faltar n meses depois do início. */
export const scheduled = (d: Terms, n: number): bigint => d.total * BigInt(Math.min(d.months, Math.max(0, d.months + d.graceMonths - n))) / BigInt(d.months);
/** Como o acordo está depois de fechado o mês n. */
export function dealState(d: Terms, n: number, settlement: bigint): 'running' | 'completed' | 'broken' {
  if (settlement === 0n) return 'completed';
  return settlement > scheduled(d, n - RECOVERY.tolerance) ? 'broken' : 'running';
}

// ===== fechamento do mês =====
export interface Month {
  /** AAAA-MM */
  label: string;
  tv: bigint; /** Parte do mês do campeonato que o jogo não mostra. */ unseen?: { tv: bigint; tickets: bigint }; sponsorship: bigint; wages: bigint; stadium: bigint; academy: bigint; operations: bigint;
  prizes: Prize[];
  /** Ídolos em cargos do clube. */
  posts?: bigint;
  /** Comissão técnica contratada. */
  crew?: bigint;
  /** Dívida total até a qual o clube ainda consegue empréstimo. */
  creditLimit: bigint;
  /** Parcela do acordo que vence neste mês, com as que ficaram para trás. */
  installment?: bigint;
}
/** description: padrão, a classificação final da liga. */
export interface Prize { key: string; cents: bigint; description?: string }
export interface Draft { key: string; description: string; entries: { account: string; cents: bigint }[] }

/**
 * Lançamentos do mês de um clube. Primeiro entra a receita. Faltando dinheiro para o mês e os atrasados, toma emprestado até o limite;
 * o que ainda faltar fica devido em payables, começando pelos juros, depois base, funcionamento e estádio, e por último salários.
 * Sobrando, quita atrasos, paga a parcela do acordo e amortiza a dívida sem descer de um mês de despesa em caixa.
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
  earn(key('unseen-broadcasting'), 'Cota do campeonato nacional, fora do jogo', 'broadcasting', m.unseen?.tv ?? 0n);
  earn(key('unseen-tickets'), 'Bilheteria do campeonato nacional, fora do jogo', 'tickets', m.unseen?.tickets ?? 0n);
  earn(key('sponsorship'), 'Patrocínio', 'sponsorship', m.sponsorship);
  for (const p of m.prizes) earn(p.key, p.description ?? 'Premiação pela classificação final', 'prizes', p.cents);

  const costs = [['wages', 'Folha salarial', m.wages], ['wages', 'Ídolos em cargos do clube', m.posts ?? 0n, 'posts'], ['wages', 'Comissão técnica', m.crew ?? 0n, 'crew'], ['maintenance', 'Manutenção do estádio', m.stadium], ['operations', 'Funcionamento do clube', m.operations], ['academy', 'Categorias de base', m.academy],
    ['interest', 'Juros da dívida', yearlyInterest(b) / 12n]] as [account: string, description: string, cents: bigint, key?: string][];
  const due = costs.reduce((n, [, , v]) => n + v, 0n);
  const loan = min(max0(due + b.payables - cash), max0(m.creditLimit - b.loans));
  add(key('loan'), 'Empréstimo para cobrir despesas do mês', ['cash', loan], ['loans', -loan]);
  cash += loan;
  for (const [account, description, v, name = account] of costs) {
    const paid = min(v, cash);
    add(key(name), paid < v ? `${description} (parte em atraso)` : description, [account, v], ['cash', -paid], ['payables', paid - v]);
    cash -= paid;
  }
  const settled = min(b.payables, cash);
  add(key('arrears'), 'Quitação de contas em atraso', ['payables', settled], ['cash', -settled]);
  cash -= settled;
  // Quem já adiantou parcelas está à frente do prazo: a diferença é negativa e não é dinheiro a receber de volta.
  const owed = b.settlement ?? 0n, installment = min(max0(m.installment ?? 0n), owed, cash);
  add(key('installment'), 'Parcela do acordo de dívida', ['settlement', installment], ['cash', -installment]);
  cash -= installment;
  // Quem tomou empréstimo neste mês está sem caixa, e o limite abaixo já dá zero.
  const spare = max0(cash - due * RULES.reserveMonths) / 4n, early = min(owed - installment, spare);
  add(key('early-installment'), 'Parcelas adiantadas do acordo de dívida', ['settlement', early], ['cash', -early]);
  cash -= early;
  const wanted = b.loans / RULES.amortizationMonths + spare - early;
  const repaid = min(b.loans, wanted, max0(cash - due));
  add(key('repayment'), 'Amortização de empréstimo', ['loans', repaid], ['cash', -repaid]);
  return out;
}
