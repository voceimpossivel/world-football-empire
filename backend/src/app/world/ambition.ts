import { Rng } from '../universe/rng.ts';
import type { Position } from '../universe/generate.ts';

/**
 * O que o atleta quer da carreira. Puro e só com + - * /, como as outras regras do mercado; os sorteios saem do nome e do nascimento dele.
 * Os números são suposições nossas, calibradas nos elencos do primeiro dia do mundo real (bench/window-lab.ts), e não medidas de um estudo.
 */
export const AMBITION = {
  /** Reputação do clube em que um atleta de cada nível é o terceiro melhor do elenco, medida no mundo real: o tamanho de clube que ele merece. */
  merit: [[51, 20], [59, 50], [64, 60], [71.5, 75], [75, 80], [78, 85], [82, 90], [87, 95]],
  /** Fora destas idades ele aceita jogar em qualquer lugar: o garoto quer jogar, e o veterano pensa no salário. Goleiros duram três anos a mais. */
  youngest: 18, prime: 31,
  /** Pontos de reputação abaixo do que merece a partir dos quais não vai a um clube por salário nenhum, e a folga de quem volta ao próprio país. */
  reach: 12, homecoming: 10,
  /** Trocar por um clube quase do mesmo tamanho não é descer. */
  step: 4,
  /** Quanto o próprio clube pode ficar abaixo do que ele merece antes de ele se negar a renovar: do mais ambicioso ao mais paciente. */
  patience: [4, 16], moods: 8,
  /** Moral a partir da qual os menos pacientes não querem mais ficar. */
  unhappy: -.45,
  /** Até quanto antes do limite ele já se mostra em dúvida. */
  doubt: 4,
} as const;

const inPrime = (age: number, position: Position): boolean => age >= AMBITION.youngest && age <= AMBITION.prime + (position === 'GK' ? 3 : 0);
export function merit(level: number): number {
  const c = AMBITION.merit;
  if (level <= c[0]![0]) return c[0]![1];
  for (let i = 1; i < c.length; i++) { const [a, x] = c[i - 1]!, [b, y] = c[i]!; if (level <= b) return x + (y - x) * (level - a) / (b - a); }
  return c.at(-1)![1];
}
/** De 0, o mais ambicioso, a 1, o mais apegado ao clube. Muda de um ano para o outro, como a cabeça de qualquer um. */
export const patience = (seed: string, year: number, key: string): number => new Rng(`${seed}/patience/${year}/${key}`).unit();

interface Person { key: string; level: number; seasonAge: number; position: Position }
interface Place { reputation: number; country: string }
/** O craque no auge não desce para um clube bem menor do que merece, por salário nenhum. */
export function snubs(p: Person & { country: string }, from: Place, to: Place): boolean {
  if (!inPrime(p.seasonAge, p.position) || from.reputation - to.reputation <= AMBITION.step) return false;
  return merit(p.level) - to.reputation > AMBITION.reach + (p.country === to.country && from.country !== to.country ? AMBITION.homecoming : 0);
}

export type Stance = { will: 'stays' | 'hesitant' | 'refuses'; reason: 'ambition' | 'unhappy' | null };
/** O que ele responde hoje a uma renovação, antes de falar em salário. morale vai de -1 a 1. */
export function stance(seed: string, year: number, p: Person, club: Pick<Place, 'reputation'>, morale = 0): Stance {
  if (p.seasonAge < AMBITION.youngest) return { will: 'stays', reason: null };
  const calm = patience(seed, year, p.key), [least, most] = AMBITION.patience;
  if (morale <= AMBITION.unhappy) return { will: calm < .6 ? 'refuses' : 'hesitant', reason: 'unhappy' };
  if (!inPrime(p.seasonAge, p.position)) return { will: 'stays', reason: null };
  const left = least + (most - least) * calm + AMBITION.moods * morale - (merit(p.level) - club.reputation);
  return left < 0 ? { will: 'refuses', reason: 'ambition' } : left < AMBITION.doubt ? { will: 'hesitant', reason: 'ambition' } : { will: 'stays', reason: null };
}

/** Quem está no auge e é do tamanho do clube para cima pode preferir chegar ao fim do contrato e ouvir o mercado antes de renovar. */
export const WAITS = .5;
export const waits = (seed: string, year: number, p: Person, club: Pick<Place, 'reputation'>): boolean => inPrime(p.seasonAge, p.position) && merit(p.level) >= club.reputation && patience(seed, year, p.key) < WAITS;

/**
 * A disputa do último ano de quem é de uma pessoa: o bom jogador, e quem quase não joga, em fim de contrato cobra o que o clube não entrega. Antes de julho só recusa quem acumulou
 * muita queixa; de julho em diante, com outros clubes podendo oferecer pré-contrato, basta menos. Suposições nossas, calibradas em temporadas jogadas.
 */
export const LAST_YEAR = {
  from: '07-01', ages: [20, 34],
  /** Só os melhores do elenco se acham grandes demais; os cinco primeiros se sentem estrelas, e os onze primeiros esperam ser titulares. */
  core: 18, star: 5, starters: 11,
  /** Folga, em pontos de reputação, entre o que ele merece e o clube: acima de big ele já se vê maior. */
  big: 3, size: -6,
  /** Parte dos minutos abaixo da qual se sente encostado quem devia ser titular (bench) e qualquer um (idle); salário abaixo desta parte do usual; */
  bench: .45, idle: .1, under: .88, sour: -.12, sourer: -.45,
  /** Pontos de queixa que viram pedido ou recusa: de julho em diante, e antes. */
  demands: 3, leaves: 4, early: 7,
  /**
   * A campanha pesa nos titulares: brigar pelo título (posição até esta) ou jogar competição continental segura; cair empurra, e as estrelas mais.
   * Quem está no meio não ganha nem perde nada.
   */
  title: 3, settled: 2, falling: 2, fallingStar: 3, games: 6,
  /** Quanto pede a mais, sobre o usual, quem cobra para ficar. */
  raise: 1.3,
} as const;
export type Gripe = 'bigger' | 'bench' | 'results' | 'wage' | 'unhappy' | 'promise';
/** Como vai a temporada do clube: brigando pelo título, na zona de queda ou perto dela, e se joga competição continental. */
export interface Campaign { title: boolean; falling: boolean; continental: boolean }
export interface LastYearFacts {
  seasonAge: number; level: number; reputation: number; /** Posição dele no elenco por nível, de 1. */ rank: number;
  /** Parte dos minutos jogada; null sem jogos que bastem. */ share: number | null; wageRatio: number; morale: number; calm: number; campaign: Campaign;
  /** Reforço prometido a ele; e se o dono acabou de lhe prometer lugar no time. */
  reinforcement?: 'waiting' | 'done' | 'broken' | null; placePromised?: boolean; /** A vaga prometida foi quebrada: o titular prometido não jogou o que combinou. */ placeBroken?: boolean;
}
export interface LastYear { state: 'calm' | 'demands' | 'leaves'; gripes: Gripe[]; /** O que uma promessa faria baixar o tom dele: reforço, ou lugar no time. */ eases?: ('signing' | 'place')[] }
export function lastYear(f: LastYearFacts, late: boolean): LastYear {
  const c = LAST_YEAR, gripes: Gripe[] = [];
  if (f.seasonAge < c.ages[0] || f.seasonAge > c.ages[1]) return { state: 'calm', gripes };
  const gap = merit(f.level) - f.reputation;
  let score = f.rank <= c.star ? 1 : 0;
  // A promessa segura a cobrança por time melhor; o lugar prometido, a do banco. O que foi prometido continua dito na tela.
  const held = f.reinforcement === 'waiting' || f.reinforcement === 'done';
  if (f.rank <= c.core && gap >= c.size) { gripes.push('bigger'); score += held ? 0 : gap >= c.big ? 2 : 1; }
  if (f.share !== null && f.share < (f.rank <= c.starters ? c.bench : c.idle)) { gripes.push('bench'); score += f.placePromised ? 0 : 3; }
  const starter = f.rank <= c.starters;
  if (starter && f.campaign.falling) { gripes.push('results'); score += held ? 0 : f.rank <= c.star ? c.fallingStar : c.falling; }
  if (f.reinforcement === 'broken' || f.placeBroken) { gripes.push('promise'); score += 3; }
  if (f.wageRatio < c.under) { gripes.push('wage'); score += 1; }
  if (f.morale <= c.sour) { gripes.push('unhappy'); score += f.morale <= c.sourer ? 2 : 1; }
  score += f.calm < .3 ? 1 : f.calm > .7 ? -1 : 0;
  // Quem é titular num time que briga por título ou joga o continente releva parte das queixas.
  if (starter && !f.campaign.falling && (f.campaign.title || f.campaign.continental)) score -= c.settled;
  // Sem queixa nenhuma, só o temperamento e a fama não bastam.
  if (!gripes.length) return { state: 'calm', gripes };
  if (!late) return { state: score >= c.early ? 'leaves' : 'calm', gripes };
  return { state: score >= c.leaves ? 'leaves' : score >= c.demands ? 'demands' : 'calm', gripes };
}

/** Pré-contrato: quem está nos últimos seis meses de contrato pode assinar com outro clube, sem taxa, para começar quando o atual acabar. */
export const PRE_CONTRACT = {
  /** Quantos dos melhores do mundo são procurados mesmo sem serem o alvo número um de ninguém. */
  coveted: 200,
  /** Todo contrato acaba na virada: os seis meses começam em julho. Depois de closes ninguém procura mais. */
  opens: '07-01', closes: '12-10',
  /** Dias que ele leva para decidir, no mínimo; a resposta sai na segunda-feira seguinte. É o tempo que o clube atual tem para renovar. */
  thinks: 14,
  /** Quanto o salário de uma renovação precisa passar a maior proposta de fora para ele voltar a conversar. */
  match: 1.1,
  /** Idade que completa no ano: mais novo que isso, na virada ainda seria da base. */
  youngest: 20,
  /** Clubes da IA: chance por semana, sobre o ímpeto de cada perfil, e o máximo por ano de quem chega e de quem sai. */
  weekly: .5, arrivals: 2, departures: 3,
  /** Ganho de nível que justifica trocar quem já está no elenco. */
  gain: 4,
  /** O que segura o atleta onde está, em pontos de reputação; e quanto pesam o salário, o banco, a moral e o temperamento. */
  roots: 7, wage: 12, bench: 6, morale: 8, temper: 6,
  /** De graça, o comprador paga luvas no salário: oferece até este múltiplo do que o atleta ganha, se couber na folha. */
  freeRaise: 1.3,
  /** Proposta que o atrai mais do que isto: nem senta para renovar. */
  tempting: 6,
} as const;
/** Quanto uma proposta de fora o puxa: positivo, ele vai. down: o tamanho da descida aos olhos dele. calm: null para quem não o conhece por dentro. */
export function pull(p: { wage: number }, down: number, wage: number, spare: boolean, calm: number | null, morale = 0, free = false): number {
  const more = Math.min(1, Math.max(-.5, wage / Math.max(1, p.wage) - 1)), c = PRE_CONTRACT;
  // Quem deixou o contrato correr para ouvir o mercado já não tem raiz que o segure.
  return c.wage * more - down - (free ? 0 : c.roots) + (spare ? c.bench : 0) - c.morale * morale - (calm === null ? 0 : c.temper * (2 * calm - 1));
}
