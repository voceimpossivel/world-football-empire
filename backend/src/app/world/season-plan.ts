import { createHash } from 'node:crypto';
import {
  academyBonus, CATEGORIES, clubLevel, draftPlayer, POSITIONS, SHAPE, squadPositions, STIPEND, TRAINEE, WAGE_FLOOR, wageWeight, type Attributes, type Category, type Draft, type PerCategory, type Position, type Profile,
} from '../universe/generate.ts';
import type { NamePool } from '../universe/names.ts';
import { Rng } from '../universe/rng.ts';
import { stance } from './ambition.ts';

/**
 * Decisões da virada de temporada. Puro: a mesma fotografia do mundo dá o mesmo plano, sem depender de ids nem da ordem das linhas.
 * Os clubes só usam o que veem: nível de hoje, idade e a própria estimativa de potencial. O perfil de crescimento não entra aqui.
 */
export type Kind = 'renewed' | 'not_renewed' | 'released' | 'promoted' | 'signed' | 'recruited' | 'retired';
export type Reason = 'level' | 'potential' | 'position_need' | 'payroll' | 'squad_full' | 'squad_limit' | 'age_limit' | 'minimum_squad' | 'no_human_decision' | 'player_choice' | 'new_generation' | 'career_end';
/** Contrato novo, sempre a partir do primeiro dia da temporada; wage em centavos por mês. */
export interface Deal { until: string; wage: number }

export interface Club {
  id: string; name: string; control: 'human' | 'ai'; reputation: number; profile: Profile;
  country: string; confederation: string | null; categories: ReadonlySet<Category>;
  /** Folha mensal de referência de cada categoria, em centavos. */
  budget: Readonly<PerCategory<number>>;
  /** Pontos de nível que o investimento do ano na base soma à nova geração. Ausente: nenhum. */
  intake?: number;
}
export interface Athlete {
  id: string;
  /** Chave natural, única no universo: origem dos sorteios. */
  key: string;
  /** Idade que completa na temporada que começa. */
  age: number;
  position: Position; country: string; confederation: string | null;
  level: number;
  /** Pontos perdidos no último ano; negativo é evolução. */
  drop: number;
  /** Meio da faixa estimada pelo próprio clube. */
  potential: number | null;
  club: Club | null; category: Category | null;
  /** Fim (exclusivo) do contrato que já cobre a temporada nova; nulo se o vínculo termina na virada. */
  until: string | null;
  wage: number;
  /** Já estava sem clube no último dia da temporada. */
  idle: boolean;
}
export interface World {
  /** Só o elenco com quem o jogo já conta: sem sortear aposentadorias, contratar livres nem criar atletas. */
  preview?: boolean;
  seed: string; nextYear: number; clubs: readonly Club[]; athletes: readonly Athlete[]; names: ReadonlyMap<string, NamePool>; usedNames: Set<string>;
}

export interface Outcome { athlete: Athlete; retired: boolean; club: Club | null; category: Category | null; deal: Deal | null; decisions: Decision[] }
export interface Decision { club: Club; kind: Kind; reason: Reason; from: Category | null; to: Category | null; deal: Deal | null; cut: string | null }
/** Quase sempre do sub-17: só entra em outra categoria quem o clube criou por não haver ninguém para completar a equipe. */
export interface Newborn { club: Club; draft: Draft; deal: Deal; growthSeed: number }
export interface SeasonPlan { outcomes: Outcome[]; newborns: Newborn[] }

/** Limites de elenco e mínimo de goleiros de cada categoria. */
export const SQUAD: Record<Category, { min: number; max: number; keepers: number }> = {
  men_first: { min: 20, max: 28, keepers: 2 }, men_u20: { min: 16, max: 24, keepers: 2 }, men_u17: { min: 16, max: 24, keepers: 2 }, men_u15: { min: 16, max: 24, keepers: 2 },
};
/** Clube de pessoa pode ter mais no profissional: há clube real que começa com 37, e sem isso só contrataria depois de cortar. A inscrição de cada campeonato continua limitando quem joga. */
export const HUMAN_ROOM = 40;
export const squadMax = (c: Category, control: string): number => (c === 'men_first' && control === 'human' ? HUMAN_ROOM : SQUAD[c].max);
export const MAX_AGE: Record<Category, number> = { men_first: 99, men_u20: 20, men_u17: 17, men_u15: 15 };
/** Idade do primeiro contrato profissional: antes dela ninguém entra no elenco principal (Lei Geral do Esporte, art. 99). */
export const PRO_AGE = 16;
const BELOW: Partial<Record<Category, Category>> = { men_first: 'men_u20', men_u20: 'men_u17', men_u17: 'men_u15' };

/**
 * Personalidade. size e base: tamanho desejado do profissional e do sub-17; youth: peso do potencial estimado;
 * veteran: pontos descontados por ano acima dos 30 ao comprar; payroll: folha que aceita, sobre a de referência.
 */
export const TASTE: Record<Profile, { size: number; base: number; youth: number; veteran: number; payroll: number }> = {
  developer: { size: 24, base: 21, youth: .5, veteran: 1.7, payroll: 1 }, buyer: { size: 26, base: 19, youth: .25, veteran: 1.1, payroll: 1.1 },
  seller: { size: 24, base: 21, youth: .45, veteran: 1.9, payroll: 1 }, indebted: { size: 22, base: 19, youth: .35, veteran: 1.3, payroll: .92 },
  investor: { size: 26, base: 20, youth: .3, veteran: 1.2, payroll: 1.12 }, traditional: { size: 25, base: 20, youth: .3, veteran: .6, payroll: 1.04 },
  rebuilding: { size: 24, base: 20, youth: .5, veteran: 2, payroll: .98 }, conservative: { size: 23, base: 20, youth: .3, veteran: .9, payroll: .96 },
};
/** Parte desse desconto que vale para renovar ou assinar com um livre: não há taxa a recuperar, e a evolução já baixa o nível com a idade. */
const KEEPING = .2;
/** Menor e maior duração, em temporadas, de um contrato assinado nesta categoria e idade. */
export const contractYears = (c: Category, age: number): readonly [number, number] =>
  (c !== 'men_first' ? [1, 3] : age <= 17 ? [3, 3] : age <= 22 ? [3, 5] : age <= 28 ? [2, 4] : age <= 31 ? [1, 3] : age <= 33 ? [1, 2] : [1, 1]);
/** Idade, na temporada, a partir da qual o atleta pode parar. */
export const mayRetire = (age: number, position: Position): boolean => age - (position === 'GK' ? 3 : 0) >= 32;
const YOUTH_SIZE = 20;
/** Quanto abaixo do nível do clube um profissional ainda interessa, e quanto a mais se pede quando a posição já está coberta. */
const TOLERANCE = 7, SURPLUS = 4;
/** Aposta: uma vaga além do elenco pretendido para um livre do país de até 22 anos, quase sempre recém-saído do sub-20, ainda que esteja mais abaixo do clube. */
const BET = { age: 22, below: 10, extra: 1 };
/** Quanto o salário novo pode se afastar do usual do clube para a folha chegar à pretendida, e a menor parte do elenco que se supõe em aberto. */
const CATCH_UP = { min: .7, max: 1.35, share: .2 };
/**
 * Chance de parar aos 32, 33... 42 anos; aos 43 ninguém segue. Goleiros param três anos depois. Junto com KEEPING e com quem fica sem clube, decide
 * quantos veteranos há nos elencos: medido em bench/ages-lab.ts contra as idades reais das Séries A e B.
 */
const RETIREMENT = [.02, .03, .05, .08, .12, .18, .25, .33, .43, .55, .7];

/**
 * Nível médio de um jovem de 14 a 17 anos que chega a um clube. O ganho da evolução diminui perto de 100: com a mesma distância do profissional
 * em todo clube, os jovens dos fortes paravam até 10 pontos abaixo dele, e em 20 temporadas os clubes ficavam parecidos. Por isso a distância
 * encurta acima de 60. Medido em bench/generations-lab.ts.
 */
export const rookieLevel = (aim: number, age: number): number => aim - 18 - (17 - age) * 3 + (aim > 60 ? .6 : .3) * (aim - 60);
/** Um em cada doze jovens nasce bem acima da safra, em qualquer clube. Sem eles, as novas gerações não repunham os craques do começo. */
export const PRODIGY = { chance: .08, from: 8, extra: 12 };
/** Cauda na entrada: 0,2% dos jovens ganham de 15 a 30 de nível a mais. */
export const TAIL = { chance: .003, from: 15, extra: 10 };
// Goleiro entra com 0,75 ponto a menos de nível (medido: 1,5 cortou demais, zero dava 16% do 85+).
export const KEEPER_INTAKE_DROP = .75;
/** Gênio à parte: 1 em 12.000 jovens (com 1.200 por ano, média de um por década), com salto de 50 de nível: só ele chega a 85 de entrada. */
export const GENIUS = { chance: 1 / 20000, boost: 50 };

const digest = (seed: string, topic: string, key: string): Buffer => createHash('sha256').update(`${seed}:${topic}:${key}`).digest();
export const rngOf = (seed: string, topic: string, key: string): Rng => new Rng(digest(seed, topic, key).toString('hex'));
/**
 * O atleta livre também escolhe. below: até quantos pontos de nível acima do que o clube tem ele aceita ir, ou quanto o clube pode ser menor que o
 * anterior dele; pay: a menor parte do salário anterior; cut: quanto do salário usual, no mínimo, ele aceita de um clube que não pode pagar tudo;
 * extra: vagas além do elenco pretendido. Se ninguém o quis assim, quem está acima da média do mundo baixa a exigência uma vez (LATE).
 * Quem já passou uma temporada parado aceita qualquer clube e qualquer salário. ABROAD: pontos de reputação que pesa mudar de país.
 */
interface Terms { below: number; pay: number; cut: number; extra: number }
const CHOICE: Terms = { below: 4, pay: .2, cut: .6, extra: 0 }, LATE: Terms = { below: 8, pay: .2, cut: .3, extra: 2 }, ABROAD = 12;
/** Parte dos que se negaram a renovar, e não acharam outro clube, que acaba aceitando ficar. */
const SECOND_THOUGHTS = .7;
/** Inteiro de 0 a 2^53 - 1. */
export const seedOf = (seed: string, topic: string, key: string): number => Number(digest(seed, topic, key).readBigUInt64BE() >> 11n);
/** Ordem fixa em qualquer máquina: nada de collation do banco nem de localeCompare. */
export const compareText = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

const FIELD = ['pace', 'acceleration', 'stamina', 'strength', 'passing', 'dribbling', 'finishing', 'tackling', 'positioning', 'composure'] as const;
/** Nível geral, descontado o que é próprio da posição: a mesma escala do gerador do universo. */
export function levelOf(a: Attributes, position: Position): number {
  const s = SHAPE[position];
  if (position === 'GK') return (4 * (a.goalkeeping - s[9]!) + a.positioning - s[8]! + a.composure - s[10]! + a.strength - s[3]! + a.acceleration - s[1]!) / 8;
  return FIELD.reduce((n, k, i) => n + a[k] - s[i === 9 ? 10 : i]!, 0) / 10;
}

type Member = Athlete & { at: Club | null; in: Category | null; deal: Deal | null; joined: Reason; left: Reason; retired: boolean; mood: number };
interface Squads { club: Club; aim: number; rate: Record<Category, number>; roster: Record<Category, Member[]> }

export function planSeason(w: World): SeasonPlan {
  const { seed, nextYear } = w, categories: readonly Category[] = CATEGORIES;
  const members: Member[] = [...w.athletes].sort((a, b) => compareText(a.key, b.key)).map((a) => ({
    ...a, at: a.club, in: a.category, deal: null, joined: 'level' as Reason, left: 'level' as Reason, retired: false, mood: rngOf(seed, `season-${nextYear}`, a.key).gauss(),
  }));
  const squads = [...w.clubs].sort((a, b) => compareText(a.name, b.name)).map((club): Squads =>
    ({ club, aim: clubLevel(club.reputation, club.profile), rate: { men_first: 0, men_u20: 0, men_u17: 0, men_u15: 0 }, roster: { men_first: [], men_u20: [], men_u17: [], men_u15: [] } }));
  const byClub = new Map(squads.map((s) => [s.club, s]));
  for (const m of members) if (m.at && m.in) byClub.get(m.at)!.roster[m.in].push(m);
  const size = (s: Squads, c: Category): number => (c === 'men_first' ? TASTE[s.club.profile].size : YOUTH_SIZE);
  // Cada clube paga por qualidade o que sua folha permite: a referência dividida por um elenco completo do nível que ele tem hoje.
  for (const s of squads) for (const c of categories) {
    const l = s.roster[c], mean = l.length ? l.reduce((n, m) => n + wageWeight(m.level, m.age), 0) / l.length : wageWeight(s.aim, 25), full = mean * size(s, c), budget = s.club.budget[c] ?? 0, usual = budget / full;
    // Só os contratos novos mudam a folha: eles recebem o que sobra depois dos que seguem em vigor. Sem isso, a folha levava anos para chegar à
    // pretendida. O limite impede que o elenco inteiro mude de preço de uma vez. Por uma pessoa, o jogo oferece só o de sempre.
    const kept = l.filter((m) => m.until !== null), open = full - kept.reduce((n, m) => n + wageWeight(m.level, m.age), 0);
    const left = budget - kept.reduce((n, m) => n + m.wage, 0);
    s.rate[c] = s.club.control === 'human' ? usual : usual * Math.min(CATCH_UP.max, Math.max(CATCH_UP.min, left / (usual * Math.max(open, full * CATCH_UP.share)) || 0));
  }

  const worth = (s: Squads, m: Member): number => {
    const t = TASTE[s.club.profile], future = m.potential ?? m.level + (21 - m.age) * 3;
    return m.level + (m.age < 24 ? t.youth * Math.max(0, future - m.level) : 0) - KEEPING * t.veteran * Math.max(0, m.age - (m.position === 'GK' ? 33 : 30)) + 1.5 * m.mood;
  };
  const best = (s: Squads, l: readonly Member[]): Member[] => l.map((m) => [m, worth(s, m)] as const).sort((a, b) => b[1] - a[1] || compareText(a[0].key, b[0].key)).map(([m]) => m);
  const count = (l: readonly Member[], p: Position): number => l.reduce((n, m) => n + (m.position === p ? 1 : 0), 0);
  const demand = new Map<string, Map<Position, number>>();
  const need = (c: Category, n: number, p: Position): number => {
    const k = `${c}/${n}`;
    let d = demand.get(k);
    if (!d) { d = new Map(); for (const x of squadPositions(n, c)) d.set(x, (d.get(x) ?? 0) + 1); demand.set(k, d); }
    return d.get(p) ?? 0;
  };
  const wageOf = (s: Squads, c: Category, m: { level: number; age: number; mood: number }): number => {
    const weight = wageWeight(m.level, m.age) * (1 + .05 * m.mood), usual = m.age <= TRAINEE ? Math.min(weight, STIPEND * wageWeight(rookieLevel(s.aim, m.age), m.age)) : weight;
    return Math.min(1e10, Math.max(WAGE_FLOOR[c] * 100, Math.round(s.rate[c] * usual / 1000) * 1000)); // o teto de cima é o do banco
  };
  const affordable = (s: Squads, wage: number): boolean =>
    s.roster.men_first.reduce((n, m) => n + (m.deal?.wage ?? m.wage), wage) <= s.club.budget.men_first * TASTE[s.club.profile].payroll;
  const offer = (s: Squads, c: Category, m: Member): Deal => {
    const r = rngOf(seed, `deal-${nextYear}`, `${s.club.name}:${m.key}`), short = s.club.profile === 'conservative' || s.club.profile === 'indebted' ? 1 : 0;
    // No lugar da pessoa, o jogo assume o menor compromisso possível. Contrato de base acaba quando a idade da base acaba.
    const drawn = r.int(...contractYears(c, m.age)), years = s.club.control === 'human' ? 1 : c !== 'men_first' ? Math.min(drawn, Math.max(1, 21 - m.age)) : Math.max(1, drawn - short);
    return { until: `${nextYear + years}-01-01`, wage: wageOf(s, c, m) };
  };
  const leave = (m: Member, why: Reason): void => {
    if (m.at && m.in) { const l = byClub.get(m.at)!.roster[m.in]; l.splice(l.indexOf(m), 1); }
    if (m.at === null || m.at === m.club) m.left = why; // só o motivo do clube de origem interessa
    m.at = null; m.in = null; m.deal = null;
  };
  /** Põe o atleta na categoria. Contrato em vigor continua, a não ser na subida de um clube de IA ao profissional, que vale um contrato novo. */
  const join = (s: Squads, c: Category, m: Member, why: Reason): void => {
    const stays = m.club === s.club && m.until !== null && (c !== 'men_first' || m.category === 'men_first' || s.club.control === 'human');
    if (m.at) leave(m, why);
    m.joined = why;
    m.at = s.club; m.in = c; m.deal = stays ? null : offer(s, c, m);
    s.roster[c].push(m);
  };
  // Garoto da base com contrato em vigor: se o nível subiu, o salário acompanha. Só clube da IA; o de pessoa pede pelo vestiário.
  const revisionOf = (m: Member): Deal | null => {
    if (!m.at || !m.in || m.in === 'men_first' || m.until === null || m.deal !== null || m.retired || m.age < 17) return null;
    const s = byClub.get(m.at)!;
    if (s.club.control !== 'ai') return null;
    const target = wageOf(s, m.in, m);
    return target > m.wage ? { until: m.until, wage: target } : null;
  };
  // Revisão entra como renovação: contrato novo a partir do próximo dia, com a decisão registrada, como qualquer outro.
  const outcomes = (): Outcome[] => members.map((m) => {
    const revision = revisionOf(m), decisions = decide(m);
    if (!revision || !m.at) return { athlete: m, retired: m.retired, club: m.at, category: m.in, deal: m.deal, decisions };
    // Uma decisão por clube e temporada: a que já existe leva o contrato novo; se não há, a revisão é a decisão.
    const has = decisions.some((d) => d.club === m.at);
    const merged = has ? decisions.map((d) => (d.club === m.at ? { ...d, deal: revision } : d)) : [...decisions, { club: m.at, kind: 'renewed' as Kind, reason: 'level' as Reason, from: m.in, to: m.in, deal: revision, cut: null }];
    return { athlete: m, retired: m.retired, club: m.at, category: m.in, deal: revision, decisions: merged };
  });
  const promising = (m: Member): boolean => m.age < 24 && (m.potential ?? 0) > m.level + 6;

  // 1. Aposentadoria: idade, posição, nível diante do mundo e queda no último ano.
  const pros = members.filter((m) => m.in === 'men_first'), world = pros.reduce((n, m) => n + m.level, 0) / Math.max(1, pros.length);
  if (!w.preview) for (const m of members) {
    const age = m.age - (m.position === 'GK' ? 3 : 0);
    if (!mayRetire(m.age, m.position)) continue;
    const p = (RETIREMENT[age - 32] ?? 1) * Math.min(1.8, Math.max(.4, 1 - (m.level - world) * .03)) * (1 + .15 * Math.max(0, m.drop));
    if (age >= 32 + RETIREMENT.length || rngOf(seed, `retirement-${nextYear}`, m.key).chance(Math.min(p, 1))) { leave(m, 'career_end'); m.retired = true; }
  }

  // 2. Cada clube resolve o próprio elenco, do profissional para baixo: quem renova, quem sobe, quem sai.
  const has = (s: Squads, c: Category): boolean => s.club.categories.has(c);
  /** Por que recusar, ou nulo para aceitar. */
  const refusal = (s: Squads, c: Category, m: Member, limit: number): Reason | null => {
    const l = s.roster[c], full = need(c, size(s, c), m.position), depth = count(l, m.position);
    if (l.length >= limit || depth >= full + (m.position === 'GK' ? 0 : 1)) return 'squad_full';
    if (c !== 'men_first') return null;
    if (worth(s, m) < s.aim - TOLERANCE + (depth >= full ? SURPLUS : 0)) return 'level';
    return affordable(s, wageOf(s, c, m)) ? null : 'payroll';
  };
  const praise = (s: Squads, c: Category, m: Member): Reason => (promising(m) ? 'potential' : count(s.roster[c], m.position) < need(c, size(s, c), m.position) ? 'position_need' : 'level');
  // Quem ficou grande demais para o clube não renova com ele e vai ver quem o quer. Só com a IA: na equipe de uma pessoa, ela ouve a recusa antes.
  const restless = new Map<Member, Squads>();
  const refuses = (s: Squads, m: Member): boolean => !w.preview && s.club.control === 'ai' && stance(seed, nextYear - 1, { key: m.key, level: m.level, seasonAge: m.age - 1, position: m.position }, s.club).will === 'refuses';
  for (const s of squads) for (const c of categories) {
    const own = [...s.roster[c]], lower = BELOW[c] && has(s, c) ? [...s.roster[BELOW[c]]] : [];
    const over = own.filter((m) => m.age > MAX_AGE[c]); // só se a categoria de cima não existe
    for (const m of over) leave(m, 'age_limit');
    if (c === 'men_first') for (const m of own) if (m.until === null && refuses(s, m)) { leave(m, 'player_choice'); restless.set(m, s); }
    const ending = own.filter((m) => m.until === null && m.at !== null && !over.includes(m)), graduates = lower.filter((m) => m.age > MAX_AGE[BELOW[c]!]);
    for (const m of ending) leave(m, 'squad_full');
    if (s.club.control === 'human') {
      // Provisório: a pessoa não é substituída em silêncio. Contrato em vigor é respeitado; os que vencem só são renovados até o mínimo para jogar.
      const { min, keepers } = SQUAD[c], max = squadMax(c, 'human');
      for (const m of best(s, graduates.filter((g) => g.until !== null))) if (s.roster[c].length < max) join(s, c, m, 'age_limit'); else leave(m, 'squad_limit');
      for (const m of graduates) if (m.until === null) leave(m, 'no_human_decision');
      const waiting = [...best(s, ending), ...best(s, graduates.filter((g) => g.until === null))];
      for (const m of [...waiting.filter((x) => x.position === 'GK').slice(0, Math.max(0, keepers - count(s.roster[c], 'GK'))), ...waiting.filter((x) => x.position !== 'GK')])
        if (s.roster[c].length < min || m.position === 'GK') join(s, c, m, 'minimum_squad');
      for (const m of waiting) if (m.at === null) m.left = 'no_human_decision';
    } else if (c === 'men_u17' || c === 'men_u15') {
      for (const m of best(s, [...ending, ...graduates])) if (m.level >= rookieLevel(s.aim, m.age) - 12 && s.roster[c].length < SQUAD[c].max) join(s, c, m, praise(s, c, m)); else if (m.at) leave(m, 'level'); else m.left = 'level';
    } else {
      const talents = lower.filter((m) => m.age <= MAX_AGE[BELOW[c]!] && (c === 'men_u20' || (m.age >= PRO_AGE && worth(s, m) >= s.aim - 3)));
      if (c === 'men_u20') {
        // Sobe antes da hora quem já está acima do meio do sub-20; no máximo dois por ano.
        const middle = best(s, [...s.roster[c], ...ending])[Math.floor((s.roster[c].length + ending.length) / 2)];
        talents.splice(0, talents.length, ...best(s, talents.filter((m) => middle && worth(s, m) > worth(s, middle))).slice(0, 2));
      }
      for (const m of best(s, [...ending, ...graduates, ...talents])) {
        const no = refusal(s, c, m, size(s, c));
        if (!no) join(s, c, m, praise(s, c, m));
        else if (!talents.includes(m)) leave(m, no);
      }
    }
    // Só acontece com elencos inchados à mão: sai o que menos faz falta, nunca o último par de goleiros.
    for (const m of best(s, s.roster[c]).reverse()) if (s.roster[c].length > squadMax(c, s.club.control) && (m.position !== 'GK' || count(s.roster[c], 'GK') > SQUAD[c].keepers)) leave(m, 'squad_limit');
  }

  if (w.preview) return { newborns: [], outcomes: outcomes() };

  // 3. Livres.
  const free = new Map<Position, Set<Member>>(POSITIONS.map((p) => [p, new Set()]));
  for (const m of members) if (!m.at && !m.retired) free.get(m.position)!.add(m);
  const sign = (s: Squads, c: Category, m: Member, why: Reason): void => { free.get(m.position)!.delete(m); join(s, c, m, why); };
  /** Clube prefere quem não precisa se mudar; menor de 18 não muda de país nem de clube nesta rodada. */
  const appeal = (s: Squads, m: Member): number => worth(s, m) - (m.country === s.club.country ? 0 : m.confederation === s.club.confederation ? 2 : 4);
  const top = (s: Squads, l: Iterable<Member>, score: (m: Member) => number): Member | null => {
    let pick: Member | null = null, high = -Infinity;
    for (const m of l) { const v = score(m); if (v > high || (v === high && pick && compareText(m.key, pick.key) < 0)) { pick = m; high = v; } }
    return pick;
  };
  const accepts = (s: Squads, m: Member, wage: number, t = CHOICE): boolean => m.idle
    || ((m.level <= s.aim + t.below || (m.club !== null && s.aim >= byClub.get(m.club)!.aim - t.below)) && (!m.club || wage >= t.pay * m.wage));
  // Primeiro escolhem os atletas, do melhor ao pior: cada um vai para o maior clube que ele melhora, ainda que por menos do que ganharia em um elenco com vaga.
  const room = (s: Squads): number => s.club.budget.men_first * TASTE[s.club.profile].payroll - s.roster.men_first.reduce((n, m) => n + (m.deal?.wage ?? m.wage), 0);
  const buyers = squads.filter((s) => s.club.control === 'ai' && has(s, 'men_first'));
  const choose = (t: Terms, least: number): void => { for (const m of [...free.values()].flatMap((l) => [...l]).filter((x) => x.age >= 18 && x.level >= least).sort((a, b) => b.level - a.level || compareText(a.key, b.key))) {
    let pick: Squads | null = null, high = -Infinity, pay = 0;
    for (const s of buyers) {
      const l = s.roster.men_first, v = s.club.reputation - (m.country === s.club.country ? 0 : ABROAD), full = need('men_first', size(s, 'men_first'), m.position);
      if (v < high || (v === high && pick && compareText(s.club.name, pick.club.name) > 0) || s.club === m.club || l.length >= Math.min(SQUAD.men_first.max, size(s, 'men_first') + t.extra)) continue;
      const mine = best(s, l.filter((x) => x.position === m.position)), last = mine[full - 1];
      if (mine.length > full || appeal(s, m) < (last ? worth(s, last) + SURPLUS : s.aim - TOLERANCE)) continue;
      const usual = wageOf(s, 'men_first', m), wage = Math.min(usual, Math.floor(room(s) / 1000) * 1000);
      if ((!m.idle && wage < t.cut * usual) || wage < WAGE_FLOOR.men_first * 100 || !accepts(s, m, wage, t)) continue;
      pick = s; high = v; pay = wage;
    }
    if (!pick) continue;
    sign(pick, 'men_first', m, 'position_need');
    m.deal!.wage = Math.min(m.deal!.wage, pay);
  } };
  choose(CHOICE, -Infinity);
  // Depois os clubes, dos mais fortes aos mais fracos, por posição que falta e sem estourar a folha.
  const strongest = [...squads].sort((a, b) => b.club.reputation - a.club.reputation || compareText(a.club.name, b.club.name));
  for (const s of strongest) if (s.club.control === 'ai') for (const c of ['men_first', 'men_u20'] as const) if (has(s, c)) {
    const l = s.roster[c], full = size(s, c);
    const gap = (p: Position): number => need(c, full, p) - count(l, p);
    const middle = c === 'men_u20' ? best(s, l)[Math.floor(l.length / 2)] : undefined, floor = middle ? worth(s, middle) : s.aim - TOLERANCE;
    for (const p of [...POSITIONS].sort((a, b) => gap(b) - gap(a))) while (gap(p) > 0 && l.length < full) {
      const m = top(s, free.get(p)!, (x) => {
        if (x.club === s.club || x.age < 18 || x.age > MAX_AGE[c] || (c === 'men_u20' && x.country !== s.club.country)) return -Infinity;
        const v = appeal(s, x);
        const wage = wageOf(s, c, x);
        return v >= floor && (c === 'men_u20' || (affordable(s, wage) && accepts(s, x, wage))) ? v : -Infinity;
      });
      if (!m) break;
      sign(s, c, m, 'position_need');
    }
  }
  choose(LATE, world);
  // Sem proposta melhor, a maioria volta atrás e renova; os outros começam o ano sem clube, à espera da janela.
  for (const [m, s] of restless) if (!m.at && !refusal(s, 'men_first', m, SQUAD.men_first.max) && rngOf(seed, `second-thoughts-${nextYear}`, m.key).chance(SECOND_THOUGHTS)) sign(s, 'men_first', m, 'level');
  // Uma aposta por clube, dos fortes aos fracos: quem deixa o sub-20 ainda acha um elenco menor, e dali pode ser emprestado para jogar.
  for (const s of strongest) if (s.club.control === 'ai' && has(s, 'men_first') && s.roster.men_first.length < Math.min(SQUAD.men_first.max, size(s, 'men_first') + BET.extra)) {
    const m = top(s, [...free].flatMap(([p, set]) => (p === 'GK' ? [] : [...set])), (x) => {
      const v = worth(s, x), wage = wageOf(s, 'men_first', x);
      return x.age >= 18 && x.age <= BET.age && x.country === s.club.country && v >= s.aim - BET.below && affordable(s, wage) && accepts(s, x, wage) ? v : -Infinity;
    });
    if (m) sign(s, 'men_first', m, 'potential');
  }

  // 4. Mínimo para jogar. Vale para todos os clubes, na mesma ordem: livres de qualquer nível ou o melhor da categoria de baixo.
  const fill = (s: Squads, c: Category, position: 'GK' | 'field'): boolean => {
    const l = s.roster[c], below = BELOW[c], full = Math.max(size(s, c), SQUAD[c].min);
    if (l.length >= squadMax(c, s.club.control)) { const out = best(s, l.filter((m) => m.position !== 'GK')).at(-1); if (out) { leave(out, 'squad_limit'); free.get(out.position)!.add(out); } }
    const pool = [
      ...(position === 'GK' ? free.get('GK')! : [...free].flatMap(([p, set]) => (p === 'GK' ? [] : [...set]))).values(),
    ].filter((m) => m.age <= MAX_AGE[c] && m.age >= (c === 'men_first' ? 18 : 16) && (c === 'men_first' || m.club === s.club || (m.age >= 18 && m.country === s.club.country)));
    if (below) pool.push(...s.roster[below].filter((m) => (m.position === 'GK') === (position === 'GK')));
    // Só sem mais ninguém o clube fica com quem não queria ir para lá.
    const willing = c === 'men_first' ? pool.filter((x) => x.at || accepts(s, x, wageOf(s, c, x))) : pool;
    const m = top(s, willing.length ? willing : pool, (x) => appeal(s, x) + (count(l, x.position) < need(c, full, x.position) ? 8 : 0) - (x.age < 16 ? 50 : 0));
    if (!m) return false;
    if (m.at) join(s, c, m, 'minimum_squad'); else sign(s, c, m, 'minimum_squad');
    return true;
  };
  for (const c of ['men_first', 'men_u20'] as const) for (const s of strongest) if (has(s, c)) {
    while (count(s.roster[c], 'GK') < SQUAD[c].keepers && fill(s, c, 'GK'));
    while (s.roster[c].length < SQUAD[c].min && fill(s, c, 'field'));
    // O terceiro goleiro do profissional, quando existe: um livre, ou o que sobra no sub-20.
    if (c === 'men_first' && s.club.control === 'ai' && count(s.roster[c], 'GK') < 3 && s.roster[c].length < SQUAD[c].max
      && (free.get('GK')!.size > 0 || count(s.roster.men_u20, 'GK') > SQUAD.men_u20.keepers)) fill(s, c, 'GK');
  }

  // O mundo inteiro pode não ter mais ninguém que sirva: o clube completa a equipe com gente criada na própria base, da idade mais velha que ela aceita. Sem isto, a falta de um goleiro pararia o universo.
  const newborns: Newborn[] = [];
  const poolOf = (club: Club): NamePool => {
    const names = w.names.get(club.country);
    if (!names) throw new Error(`sem nomes para gerar atletas do país do clube ${club.name}`);
    return names;
  };
  const born = (s: Squads, c: Category, r: Rng, draft: Draft, years: number): Newborn => ({
    club: s.club, draft, growthSeed: seedOf(seed, 'growth', `${draft.fullName}|${draft.birthDate}`),
    deal: { until: `${nextYear + years}-01-01`, wage: wageOf(s, c, { level: draft.level, age: draft.age, mood: r.gauss() }) },
  });
  for (const c of ['men_first', 'men_u20'] as const) for (const s of squads) if (has(s, c)) {
    const l = s.roster[c], { min, max, keepers } = SQUAD[c], goalkeepers = Math.max(0, keepers - count(l, 'GK')), missing = Math.max(goalkeepers, min - l.length);
    if (!missing) continue;
    while (l.length + missing > max) leave(best(s, l.filter((m) => m.position !== 'GK')).at(-1)!, 'squad_limit');
    const r = rngOf(seed, `emergency-${nextYear}`, `${s.club.name}:${c}`), age = c === 'men_first' ? 19 : 18, made: Position[] = [];
    const lack = (p: Position): number => need(c, min, p) - count(l, p) - made.filter((x) => x === p).length;
    while (made.length < missing) {
      const position = made.length < goalkeepers ? 'GK' : POSITIONS.filter((p) => p !== 'GK').sort((a, b) => lack(b) - lack(a))[0]!;
      made.push(position);
      const level = rookieLevel(s.aim, 17) + (age - 17) * 3 + 3 * r.gauss();
      newborns.push(born(s, c, r, draftPlayer(r, { country: 0, club: 0, category: c, position, age, level, academy: academyBonus(s.club.profile) }, nextYear, poolOf(s.club), w.usedNames), 1));
    }
  }

  // 5. Nova geração: 14 ou 15 anos completos, do país do clube; onde há sub-15, ela entra nele, e o sub-17 só completa as vagas com quem tem 16. A safra de cada clube varia de um ano para o outro.
  for (const s of squads) for (const c of ['men_u17', 'men_u15'] as const) if (has(s, c)) {
    const r = rngOf(seed, `intake-${nextYear}`, c === 'men_u17' ? s.club.name : `${s.club.name}:${c}`), l = s.roster[c], { min, max, keepers } = SQUAD[c];
    const target = Math.min(max, Math.max(min, TASTE[s.club.profile].base + r.int(-1, 1))), crop = 1.5 * r.gauss(), academy = academyBonus(s.club.profile), invested = s.club.intake ?? 0;
    const mine: Newborn[] = [], have = (p: Position): number => count(l, p) + mine.reduce((n, x) => n + (x.draft.position === p ? 1 : 0), 0);
    for (;;) {
      const goalkeepers = have('GK');
      if (l.length + mine.length >= target && goalkeepers >= keepers) break;
      if (l.length + mine.length >= max) leave(best(s, l.filter((m) => m.position !== 'GK')).at(-1)!, 'squad_limit');
      const position = goalkeepers < keepers ? 'GK' : [...POSITIONS].sort((a, b) => need(c, target, b) - have(b) - (need(c, target, a) - have(a)))[0]!;
      const age = c === 'men_u15' ? 15 : has(s, 'men_u15') ? 16 : r.weighted([[15, 6], [16, 4]] as const);
      const level = rookieLevel(s.aim, age) - (position === 'GK' ? KEEPER_INTAKE_DROP : 0) + academy + invested + crop + 5.5 * r.gauss() + (r.chance(PRODIGY.chance) ? PRODIGY.from + PRODIGY.extra * r.unit() : 0)
        + (r.chance(TAIL.chance) ? TAIL.from + TAIL.extra * r.unit() : 0) + (r.chance(GENIUS.chance) ? GENIUS.boost : 0);
      const draft = draftPlayer(r, { country: 0, club: 0, category: c, position, age, level, academy }, nextYear, poolOf(s.club), w.usedNames);
      mine.push(born(s, c, r, draft, r.int(2, 3)));
    }
    newborns.push(...mine);
  }

  // 6. Quem ficou sem clube tenta mais um ano ou para. Uma temporada inteira parado pesa muito; a maioria dos jovens dispensados deixa o futebol.
  for (const m of members) if (!m.at && !m.retired) {
    const late = m.age - (m.position === 'GK' ? 36 : 33); // depois dos 32, cada ano pesa mais, e quem joga melhor insiste mais
    const p = m.idle ? .7 : m.age > 32 ? Math.min(.9, Math.max(.15, .15 + .13 * late - .02 * (m.level - world))) : m.level >= world ? .1 : m.age < 21 ? .6 : m.age <= BET.age ? .8 : .35; // quem ainda está acima da média espera uma proposta
    if (rngOf(seed, `no-club-${nextYear}`, m.key).chance(p)) m.retired = true;
  }
  return { newborns, outcomes: outcomes() };
}

/** Compara o começo e o fim: no máximo uma decisão por clube e atleta. */
function decide(m: Member): Decision[] {
  const out: Decision[] = [];
  if (m.club && !(m.at === m.club)) out.push({
    club: m.club, kind: m.left === 'career_end' ? 'retired' : m.until === null ? 'not_renewed' : 'released', reason: m.left, from: m.category, to: null, deal: null, cut: m.until,
  });
  if (m.at && (m.at !== m.club || m.in !== m.category || m.deal)) out.push({
    club: m.at, kind: m.at !== m.club ? 'signed' : m.in !== m.category ? 'promoted' : 'renewed', reason: m.joined,
    from: m.at === m.club ? m.category : null, to: m.in, deal: m.deal, cut: m.at === m.club && m.deal ? m.until : null,
  });
  return out;
}
