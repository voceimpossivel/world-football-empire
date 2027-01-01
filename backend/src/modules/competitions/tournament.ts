import { doubleRoundRobin, hash64, shuffle } from './draw.ts';
import { drawPots, POTS } from './pots.ts';
import { rank, type Score, type Standing, type TableRule } from './standings.ts';

/**
 * Torneio em fases, descrito por um regulamento: grupos e mata-mata encadeados, com clubes entrando em fases diferentes.
 * Puro: o regulamento, os inscritos, a semente e os resultados dizem tudo o que já aconteceu e o que falta jogar.
 */
export type Source =
  /** Inscritos por este caminho. A fase espera até o grupo de inscritos estar completo. */
  | { pool: string }
  | { stage: string; take: 'winners' | 'losers' }
  /** Colocações de todos os grupos, inclusive. best: só os n melhores entre os grupos. after: pula os primeiros desses, que entram em outra fase. */
  | { stage: string; from: number; to: number; best?: number; after?: number; /** Quem entrou por este caminho não conta na colocação: a equipe B não sobe, e a vaga passa ao seguinte. */ except?: string }
  /** Os n de pior campanha entre essas colocações, qualquer que seja o grupo. */
  | { stage: string; from: number; to: number; worst: number }
  /** Os n melhores entre os que ficaram nesta colocação em cada uma destas fases de um grupo só. against: só contam os jogos contra os primeiros do grupo, para igualar grupos de tamanhos diferentes. */
  | { stages: readonly string[]; place: number; best: number; against?: number }
  /** Colocações da tabela anual, que soma os turnos em `Regulation.annual`. */
  | { annual: true; from: number; to: number }
  /** Os n melhores da tabela anual sem contar quem já vem desta colocação, ou quem venceu este mata-mata. */
  | { annual: true; best: number; besides: { stage: string; from: number; to: number } | { stage: string; take: 'winners' } };

/** O que decide um confronto empatado, em ordem. merit: passa quem tem a melhor campanha. */
export type TieBreak = 'away_goals' | 'merit' | 'penalties';
export interface GroupStage {
  key: string; kind: 'groups'; from: readonly Source[]; groups: number; /** Quantas vezes cada par se enfrenta. */ legs: 1 | 2 | 3 | 4; table: TableRule;
  /** Continua a classificação destas fases, com todos os jogos delas. half: os pontos trazidos caem pela metade, arredondados para cima ('down': para baixo). among: só contam os jogos entre os clubes deste grupo. */
  carry?: { stages: readonly string[]; half?: true | 'down'; among?: true };
  /** Quem não pode cair no mesmo grupo, enquanto houver como evitar. */
  avoid?: 'country' | 'region';
  /** Quantos do mesmo país ou região cabem num grupo; 1 quando não dito. */
  most?: Readonly<Record<string, number>>;
  /** Grupos regionais, sem potes: vizinhos nesta ordem de regiões ficam juntos. */
  near?: readonly string[];
  /**
   * Quem enfrenta quem. Sem o campo, todos dentro do grupo. outside: só contra os outros grupos, uma vez cada um; pode vir com `near`.
   * extra: os grupos são potes de força; cada clube enfrenta o próprio pote e mais n dos outros.
   * pots: potes de força também, mas com poucos jogos contra cada um, como na fase de liga da Uefa (pots.ts).
   */
  meet?: 'outside' | 'pots' | { extra: number };
  /** Uma classificação só para todos os grupos. */
  overall?: true;
  /** Só estas rodadas da tabela de todos contra todos, inclusive. */
  rounds?: readonly [number, number];
  /** Continua a tabela de jogos desta fase, com os mesmos clubes: o segundo turno, com o mando trocado. */
  like?: string;
  /** A tabela publicada: os jogos de cada rodada, mandante e visitante, pelo número da equipe na ordem de inscrição, a partir de 1. Com mais de um grupo, eles são blocos seguidos dessa ordem. */
  fixtures?: readonly (readonly (readonly [number, number])[])[];
  /** Com `fixtures`, que fica vazia se a fase já acabou: o que já foi jogado antes de o mundo começar, com a mesma numeração: mandante, visitante e os gols de cada um. Conta na tabela. */
  played?: readonly (readonly [number, number, number, number])[];
  /** Corre ao lado da fase seguinte, que não espera por esta. Só espera quem sai dela. */
  beside?: true;
  /** Sem mandante de verdade: ninguém tem a torcida a favor. */
  neutral?: true;
}
export interface KnockoutStage {
  key: string; kind: 'knockout'; from: readonly Source[]; legs: 1 | 2; tie: readonly TieBreak[]; beside?: true;
  /**
   * open: sorteio livre. seeded: a metade de melhor campanha contra a outra, por sorteio. ranked: melhor contra pior, segundo contra penúltimo. fixed: o mesmo, na ordem da chave: com `bracket` nas fases seguintes, os dois melhores só se encontram na final.
   * duos: na ordem de chegada, os dois primeiros contra os dois últimos, os dois seguintes contra os dois anteriores, e assim por diante, com sorteio dentro de cada par.
   * published: a chave publicada do torneio, em `slots`. numbered: a chave publicada quando ninguém vem de grupos, em `seats`.
   * zones: quem vem de um grupo contra quem vem do outro, por sorteio, com o melhor de cada lado em metades opostas da chave.
   * bracket: vencedores vizinhos da fase anterior. national: só entre clubes do mesmo país. inside: dentro do grupo de origem, melhor contra pior.
   */
  pairing: 'open' | 'seeded' | 'ranked' | 'fixed' | 'bracket' | 'duos' | 'national' | 'inside' | 'published' | 'numbered' | 'zones' | 'crossed';
  /**
   * Com `crossed`: a mesma faixa de dois grupos, o melhor de um contra o pior do outro, e assim por diante.
   * Com `published`: cada confronto pela colocação e pela letra do grupo, na ordem de `from` ('1A', '2C'). '3' é um dos melhores terceiros: a letra dele
   * sai de `thirds`, que diz, para cada conjunto de grupos com terceiro classificado, de que grupo vem o adversário de cada '3', na ordem dos confrontos.
   */
  slots?: { pairs: readonly (readonly [string, string])[]; thirds?: Readonly<Record<string, string>> };
  /** Com `numbered`: cada confronto pela ordem de chegada em `from`, a partir de 1. Vencedor do confronto n da fase anterior, se ela vem primeiro em `from`, é o n. */
  seats?: readonly (readonly [number, number])[];
  avoid?: 'country' | 'region' | 'group';
  /** Empate no último jogo leva à prorrogação antes dos pênaltis. */
  extraTime?: true;
  /** Inscritos por este caminho não se enfrentam. */
  apart?: string;
  /** Decisão de duas vagas que o mesmo clube pode ganhar: se ganha as duas, passa sem jogar. */
  once?: true;
  /** Mando do jogo único, ou do jogo de volta. draw: sorteado. first: de quem vem antes na ordem de `from`, ou no confronto publicado. pool: de quem entrou por este caminho; entre os outros, sorteado.
   * record: de quem somou mais pontos nos jogos destas fases de mata-mata; depois saldo, gols, gols fora, vitórias, vitórias fora e a ordem de inscrição. */
  host: 'merit' | 'draw' | 'first' | { pool: string } | { record: readonly string[] };
  /** Campo neutro: o mando só decide quem aparece primeiro. */
  neutral?: true;
}
export type Stage = GroupStage | KnockoutStage;
/** O que vale para os atletas em cada jogo do campeonato. */
export interface Conduct {
  /** Amarelos em jogos diferentes que tiram do jogo seguinte. */
  yellows: number;
  /** Fases antes das quais a contagem de amarelos recomeça. Suspensão já aplicada continua valendo. */
  clearBefore?: readonly string[];
  /** Reservas relacionados por partida. */
  bench: number;
  /** Estrangeiros relacionados por partida; sem o campo, não há limite. */
  foreigners?: number;
  /** Primeira fase com árbitro de vídeo; vale dela em diante. Sem o campo, não há. */
  varFrom?: string;
}
export interface Regulation {
  name: string; version: number;
  /** Quantos entram por cada caminho, do caminho mais forte ao mais fraco. */
  pools: Readonly<Record<string, number>>;
  stages: readonly Stage[];
  /** Turnos somados na tabela anual, que também dá a ordem final do campeonato. */
  annual?: readonly string[];
  /** Ordem final de todos os clubes de uma divisão que se divide em grupos por colocação. Sem ela, vale a primeira fase ou a tabela anual. */
  order?: readonly Source[];
  /** Nulo: o torneio só distribui vagas, e acaba quando todas as fases acabam. */
  champion: Source | null;
  /** Vagas, acessos e quedas que o torneio decide. */
  awards?: Readonly<Record<string, readonly Source[]>>;
  /** Vagas que dependem também de outros torneios. Só indicam a zona na tabela: quem decide é o mundo, no fim do ano. */
  outlook?: Readonly<Record<string, readonly Source[]>>;
  /** Sem o campo, vale DEFAULT_CONDUCT. */
  conduct?: Conduct;
  /** Sem o campo, qualquer atleta do clube joga a qualquer momento. */
  registration?: Registration;
}
export interface Registration {
  /** Depois da véspera desta rodada da fase (1, sem o campo), ninguém novo entra. Sem o campo, não há prazo. */
  until?: { stage: string; round?: number };
  /** Por quantos clubes o atleta pode jogar a mesma edição. Sem o campo, não há limite. */
  maxClubs?: number;
}
/** Prazo e limite de uma edição. Liga sem regulamento fecha perto de três quartos do turno e aceita dois clubes por atleta; copa, só um, sem prazo. */
export function registrationOf(r: Regulation | null, format: string, rounds: number | null): { stage: string | null; round: number | null; maxClubs: number | null } {
  if (r) return { stage: r.registration?.until?.stage ?? null, round: r.registration?.until ? r.registration.until.round ?? 1 : null, maxClubs: r.registration?.maxClubs ?? null };
  return format === 'cup' ? { stage: null, round: null, maxClubs: 1 } : { stage: null, round: rounds === null ? null : Math.ceil(rounds * .78), maxClubs: 2 };
}
/** Regra das ligas e copas sem regulamento próprio. */
export const DEFAULT_CONDUCT: Conduct = { yellows: 3, bench: 7 };
export const conductOf = (r: Regulation | null): Conduct => r?.conduct ?? DEFAULT_CONDUCT;
/** Trecho da contagem de amarelos em que a fase está, a partir de 0. */
export function periodOf(r: Regulation | null, stage: string | null): number {
  const last = r?.stages.findIndex((s) => s.key === stage) ?? -1;
  return r?.stages.filter((s, i) => i <= last && r.conduct?.clearBefore?.includes(s.key)).length ?? 0;
}
/** Sem regulamento próprio, só o futebol adulto da primeira divisão e das copas tem árbitro de vídeo. Amistoso não tem. */
export function hasVar(r: Regulation | null, stage: string | null, c: { category: string; format: string; tier: number | null } | null): boolean {
  if (!c) return false;
  if (!r) return c.category.endsWith('_first') && (c.format === 'cup' || (c.tier ?? 1) === 1);
  const at = (k: string | null | undefined): number => r.stages.findIndex((s) => s.key === k), from = at(r.conduct?.varFrom);
  return from >= 0 && at(stage) >= from;
}
/** O que o motor joga se o confronto acabar empatado neste jogo. Só no último jogo dele, e só onde o regulamento manda aos pênaltis sem outro critério antes. */
export function deciderOf(r: Regulation | null, stage: string | null, leg: number, format: string | null): { extraTime: boolean; shootout: boolean } {
  // Copa sem regulamento próprio: jogo único, direto aos pênaltis.
  if (!r) return { extraTime: false, shootout: format === 'cup' };
  const s = r.stages.find((x) => x.key === stage), last = s?.kind === 'knockout' && leg === s.legs && s.tie[0] === 'penalties';
  return { extraTime: last && s.extraTime === true, shootout: last };
}
export const isNeutral = (r: Regulation | null, stage: string | null): boolean => r?.stages.find((s) => s.key === stage)?.neutral === true;
/** seed: força dentro do torneio, 1 é a maior. */
export interface Entrant { teamId: string; pool: string; seed: number; country: string; region?: string | null }
/**
 * Campeonato que o mundo pega no meio: o que já foi jogado antes da fundação e a tabela do que falta. Clubes pela força (seed) no torneio.
 * Só vale para a primeira fase. Com mais de um grupo, cada grupo são os clubes ligados entre si pelos jogos.
 */
export interface Opening {
  /** Mandante, visitante e gols de cada um. */
  played: readonly (readonly [number, number, number, number])[];
  /** Mandante e visitante de cada jogo que falta, por rodada. */
  rounds: readonly (readonly (readonly [number, number])[])[];
  /** Pontos perdidos por punição. */
  deductions?: readonly (readonly [number, number])[];
}
/** Os clubes que se enfrentam entre si, direta ou indiretamente: os grupos de um campeonato pego no meio. Cada grupo da maior força à menor, e os grupos pela maior delas. */
export function circles(games: readonly (readonly [number, number, ...number[]])[]): number[][] {
  const circle = new Map<number, number[]>();
  for (const [h, a] of games) {
    const x = circle.get(h) ?? [h], y = circle.get(a) ?? [a], all = x === y ? x : [...x, ...y];
    for (const t of all) circle.set(t, all);
  }
  return [...new Set(circle.values())].map((l) => l.sort((a, b) => a - b)).sort((a, b) => a[0]! - b[0]!);
}
/** round conta ao longo do torneio inteiro; leg é 2 só no jogo de volta. */
export interface StageGame { stage: string; round: number; slot: number; leg: 1 | 2; homeTeamId: string; awayTeamId: string }
export interface StageResult { round: number; slot: number; leg: 1 | 2; homeScore: number; awayScore: number; /** Gols de mandante e visitante na disputa. */ penalties?: readonly [number, number] }
export interface StageTie {
  slot: number; /** Mandante do primeiro jogo. */ homeTeamId: string; awayTeamId: string; winnerTeamId: string | null; decidedBy: 'match' | 'aggregate' | TieBreak | null;
}
export interface StageState { key: string; kind: Stage['kind']; firstRound: number; rounds: number; done: boolean; groups: Standing[][]; ties: StageTie[]; /** Quem passou sem jogar, por ter ganhado as duas vagas. */ walkover?: string }
export interface Progress {
  stages: StageState[];
  /** Soma dos turnos até agora; nula se o regulamento não tem tabela anual. */
  annual: Standing[] | null;
  /** Todos os jogos já definidos, jogados ou não. */
  games: StageGame[];
  /** Confronto empatado à espera da disputa de pênaltis do último jogo. */
  shootouts: { round: number; slot: number; leg: 1 | 2; homeTeamId: string; awayTeamId: string }[];
  /** Fase seguinte que ainda espera inscritos de outro torneio. */
  waiting: string | null;
  championTeamId: string | null;
  /** Todas as fases acabaram. */
  finished: boolean;
  /** Vagas já decididas, mesmo com o torneio em andamento. */
  awards: Record<string, string[]>;
}

const LABEL = { groups: 11, order: 12, pairs: 13, host: 14 };
const key = (r: { round: number; slot: number; leg: number }): string => `${r.round}/${r.slot}/${r.leg}`;

/** Quantos passam por uma origem, dadas as fases já medidas. */
export function sourceSize(reg: Regulation, size: ReadonlyMap<string, number>, s: Source): number {
  const fail = (why: string): never => { throw new RangeError(`${reg.name}: ${why}`); };
  if ('pool' in s) return reg.pools[s.pool] ?? fail(`caminho ${s.pool} não existe`);
  if ('annual' in s) {
    const teams = reg.annual?.map((k) => size.get(k));
    if ('besides' in s) return teams?.length && teams.every((n) => n !== undefined && s.best >= 1 && s.best + sourceSize(reg, size, s.besides) <= n) ? s.best : fail('vagas inválidas na tabela anual');
    return teams?.length && teams.every((n) => n !== undefined && s.from >= 1 && s.to >= s.from && s.to <= n) ? s.to - s.from + 1 : fail('colocação inválida na tabela anual');
  }
  if ('stages' in s) {
    for (const k of s.stages) { const x = reg.stages.find((y) => y.key === k); if (x?.kind !== 'groups' || x.groups !== 1 || !size.has(k) || !(s.place >= 1 && s.place <= size.get(k)!) || (s.against ?? 1) < 1) return fail(`colocação inválida em ${k}`); }
    return s.best >= 1 && s.best <= s.stages.length ? s.best : fail('vagas demais entre os grupos');
  }
  const from = reg.stages.find((x) => x.key === s.stage), n = size.get(s.stage);
  if (!from || n === undefined) return fail(`fase ${s.stage} não vem antes`);
  if ('take' in s) return from.kind === 'knockout' && !(from.once && s.take === 'losers') ? n / 2 : fail(`${s.stage} não é mata-mata`);
  if (from.kind !== 'groups' || s.from < 1 || s.to < s.from || s.to > n / tablesOf(from)) return fail(`colocação inválida em ${s.stage}`);
  if ('except' in s && s.except !== undefined && !(s.except in reg.pools && s.to <= n / tablesOf(from) - reg.pools[s.except]!)) return fail(`caminho ${s.except} não pode ficar de fora em ${s.stage}`);
  const all = (s.to - s.from + 1) * tablesOf(from), cut = 'worst' in s ? s.worst : s.best;
  return cut === undefined ? all : cut + ('after' in s ? s.after ?? 0 : 0) <= all ? cut : fail(`vagas demais em ${s.stage}`);
}

/** O que uma faixa de colocações dá, inclusive. */
export interface Zone {
  from: number; to: number;
  /** champion: título. stage: a fase `key` do mesmo torneio. award: a vaga `key`. */
  leads: 'champion' | 'stage' | 'award'; key: string | null;
  /** Só tantos, os de melhor ou os de pior campanha entre os grupos; nulo se a faixa inteira. */
  best: number | null; worst: number | null;
  /** Falso: a vaga também depende de outros torneios. */
  certain: boolean;
}
/** Zonas da tabela de cada fase de grupos, pela chave dela, e da tabela anual. */
export function zonesOf(reg: Regulation): { stages: Record<string, Zone[]>; annual: Zone[] } {
  const out = { stages: {} as Record<string, Zone[]>, annual: [] as Zone[] };
  const add = (sources: readonly Source[], leads: Zone['leads'], k: string | null, certain = true): void => {
    for (const s of sources) if ('stages' in s) { for (const x of s.stages) (out.stages[x] ??= []).push({ from: s.place, to: s.place, leads, key: k, best: s.best, worst: null, certain }); } else if ('from' in s) ('annual' in s ? out.annual : (out.stages[s.stage] ??= [])).push({ from: s.from, to: s.to, leads, key: k, best: 'best' in s ? s.best ?? null : null, worst: 'worst' in s ? s.worst : null, certain });
  };
  if (reg.champion) add([reg.champion], 'champion', null);
  for (const s of reg.stages) add(s.from, 'stage', s.key);
  for (const [k, l] of Object.entries(reg.awards ?? {})) add(l, 'award', k);
  for (const [k, l] of Object.entries(reg.outlook ?? {})) add(l, 'award', k, false);
  // Faixa que pega a tabela inteira não separa ninguém: é só a fase seguinte com os mesmos clubes.
  const sizes = stageSizes(reg);
  for (const s of reg.stages) if (s.kind === 'groups' && out.stages[s.key]) out.stages[s.key] = out.stages[s.key]!.filter((z) => z.to - z.from + 1 < sizes.get(s.key)! / tablesOf(s) || z.best !== null || z.worst !== null);
  for (const l of [...Object.values(out.stages), out.annual]) l.sort((a, b) => a.from - b.from || a.to - b.to);
  return out;
}

/** Quantos participantes cada fase recebe. Lança se o regulamento não fecha: é erro de quem o escreveu. */
/** Todo lugar uma vez só, e a tabela dos terceiros com uma letra diferente para cada um, sempre de um grupo classificado. */
function checkSlots(slots: NonNullable<KnockoutStage['slots']>, teams: number, fail: () => never): void {
  const all = slots.pairs.flat(), fixed = all.filter((x) => x !== '3'), open = all.length - fixed.length, thirds = Object.entries(slots.thirds ?? {});
  if (all.length !== teams || new Set(fixed).size !== fixed.length || fixed.some((x) => !/^[1-9][A-Z]$/.test(x)) || (open > 0) !== thirds.length > 0) fail();
  for (const [groups, order] of thirds) if (groups.length !== open || [...groups].sort().join('') !== groups || [...order].sort().join('') !== groups || new Set(groups).size !== open) fail();
}
/** A chave publicada. As letras são os grupos na ordem em que aparecem em `from`. */
function published(stage: KnockoutStage, teams: readonly string[], state: ReadonlyMap<string, StageState>, name: string): [string, string][] {
  const keys = [...new Set(stage.from.flatMap((s) => ('stages' in s ? s.stages : 'stage' in s ? [s.stage] : [])))], tables = keys.flatMap((k) => state.get(k)!.groups), place = new Map<string, string>();
  for (const [g, table] of tables.entries()) for (const [i, r] of table.entries()) if (teams.includes(r.teamId)) place.set(`${i + 1}${String.fromCharCode(65 + g)}`, r.teamId);
  const taken = new Set(stage.slots!.pairs.flat()), left = [...place.keys()].filter((p) => !taken.has(p)).map((p) => p[1]!).sort().join(''), order = left ? stage.slots!.thirds?.[left] : '';
  let n = 0;
  return stage.slots!.pairs.map((pair) => pair.map((p) => {
    const team = place.get(p === '3' ? `3${order?.[n++]}` : p);
    if (!team) throw new RangeError(`${name}: ninguém em ${p} de ${stage.key}, com terceiros de ${left}`);
    return team;
  }) as [string, string]);
}
export function stageSizes(reg: Regulation): Map<string, number> {
  const size = new Map<string, number>(), fail = (why: string): never => { throw new RangeError(`${reg.name}: ${why}`); };
  const count = (x: Source): number => sourceSize(reg, size, x);
  const c = reg.conduct;
  if (c && (![c.yellows, c.bench].every((n) => Number.isInteger(n) && n > 0) || !Number.isInteger(c.foreigners ?? 0) || (c.foreigners ?? 0) < 0)) fail('conduta inválida');
  for (const k of [...(c?.clearBefore ?? []), ...(c?.varFrom === undefined ? [] : [c.varFrom])]) if (!reg.stages.some((s) => s.key === k)) fail(`fase ${k} não existe`);
  const g = reg.registration, last = g?.until && reg.stages.find((s) => s.key === g.until!.stage);
  if (g && (!Number.isInteger(g.maxClubs ?? 1) || (g.maxClubs ?? 1) < 1 || (g.until && (!last || !Number.isInteger(g.until.round ?? 1) || (g.until.round ?? 1) < 1)))) fail('inscrição inválida');
  const used = new Set<string>();
  for (const s of reg.stages) {
    if (size.has(s.key)) fail(`fase ${s.key} repetida`);
    const n = s.from.reduce((t, x) => t + count(x), 0);
    for (const x of s.from) if ('pool' in x) used.has(x.pool) ? fail(`caminho ${x.pool} usado duas vezes`) : used.add(x.pool);
    if (s.kind === 'groups' ? n % s.groups !== 0 || n / s.groups < 2 : n < 2 || n % 2 !== 0) fail(`${n} equipes não servem em ${s.key}`);
    if (s.kind === 'groups' && (s.rounds || s.like)) {
      const base = s.like ? reg.stages.find((x) => x.key === s.like) : s, [a, b] = s.rounds ?? [1, roundRobin(n / s.groups) * s.legs];
      if (base?.kind !== 'groups' || !(base === s || size.get(base.key) === n) || base.groups !== s.groups || base.meet || base.like || s.meet || a < 1 || b < a || b > roundRobin(n / s.groups) * s.legs) fail(`rodadas inválidas em ${s.key}`);
    }
    if (s.kind === 'knockout' && s.pairing === 'duos' && n !== 2 && n % 4) fail(`${n} equipes não formam pares em ${s.key}`);
    if (s.kind === 'knockout' && (s.pairing === 'published') !== (s.slots !== undefined)) fail(`chave inválida em ${s.key}`);
    if (s.kind === 'knockout' && s.slots) checkSlots(s.slots, n, () => fail(`chave inválida em ${s.key}`));
    if (s.kind === 'knockout' && ((s.pairing === 'numbered') !== (s.seats !== undefined) || s.seats && [...s.seats.flat()].sort((a, b) => a - b).join() !== Array.from({ length: n }, (_, i) => i + 1).join())) fail(`chave inválida em ${s.key}`);
    if (s.kind === 'knockout' && typeof s.host === 'object' && 'record' in s.host && (!s.host.record.length || s.host.record.some((k) => !size.has(k) || reg.stages.find((x) => x.key === k)?.kind !== 'knockout'))) fail(`mando inválido em ${s.key}`);
    if (s.kind === 'knockout' && s.once && n !== 2) fail(`${s.key} não decide só duas vagas`);
    if (s.kind === 'groups' && s.meet && ((s.legs !== 1 && !(s.legs === 2 && s.meet === 'outside')) || (s.near && s.meet !== 'outside') || !tableOf(s, n))) fail(`não há tabela para ${s.key}`);
    if (s.kind === 'groups' && s.carry && (!s.carry.stages.length || s.meet || s.carry.stages.some((k) => reg.stages.find((x) => x.key === k)?.kind !== 'groups' || !size.has(k)))) fail(`${s.key} não pode trazer pontos`);
    if (s.kind === 'groups' && s.fixtures && (s.meet || s.like || s.rounds || s.near || (!s.fixtures.length && !s.played?.length)
      || s.fixtures.some((r) => !r.length || new Set(r.flat()).size !== r.length * 2 || r.flat().some((t) => !Number.isInteger(t) || t < 1 || t > n) || r.some(([h, a]) => blockOf(h, n / s.groups) !== blockOf(a, n / s.groups))))) fail(`tabela inválida em ${s.key}`);
    if (s.kind === 'groups' && s.played && (!s.fixtures || new Set([...s.played.map(([h, a]) => `${h}/${a}`), ...s.fixtures.flat().map(([h, a]) => `${h}/${a}`)]).size !== s.played.length + s.fixtures.flat().length
      || s.played.some(([h, a, x, y]) => h === a || blockOf(h, n / s.groups) !== blockOf(a, n / s.groups) || [h, a].some((t) => !Number.isInteger(t) || t < 1 || t > n) || [x, y].some((g) => !Number.isInteger(g) || g < 0)))) fail(`placares inválidos em ${s.key}`);
    if (s.kind === 'groups' && s.legs > 2 && (s.meet || s.like || s.rounds)) fail(`turnos demais em ${s.key}`);
    if (s.kind === 'knockout' && s.pairing === 'inside' && !(s.from.length === 1 && 'stage' in s.from[0]! && 'from' in s.from[0] && (s.from[0].to - s.from[0].from) % 2 === 1)) fail(`${s.key} não vem de grupos inteiros`);
    if (s.kind === 'knockout' && s.pairing === 'crossed') { const [x] = s.from, g = x && 'from' in x && 'stage' in x && !('best' in x) && !('worst' in x) ? reg.stages.find((y) => y.key === x.stage) : undefined; if (s.from.length !== 1 || g?.kind !== 'groups' || g.groups !== 2) fail(`${s.key} não vem de dois grupos`); }
    if (s.kind === 'knockout' && !['merit', 'penalties'].includes(s.tie.at(-1) ?? '')) fail(`${s.key} pode terminar empatada`);
    if (g?.until?.stage === s.key && (g.until.round ?? 1) > datesOf(s, n)) fail('o prazo de inscrição passa do fim da fase');
    size.set(s.key, n);
  }
  for (const p of Object.keys(reg.pools)) if (!used.has(p)) fail(`caminho ${p} não leva a nenhuma fase`);
  for (const s of reg.stages) if (s.kind === 'knockout') for (const p of [s.apart, typeof s.host === 'object' && 'pool' in s.host ? s.host.pool : undefined]) if (p !== undefined && !(p in reg.pools)) fail(`caminho ${p} não existe`);
  for (const k of reg.annual ?? []) { const s = reg.stages.find((x) => x.key === k); if (s?.kind !== 'groups' || s.beside || size.get(k) !== size.get(reg.annual![0]!)) fail(`${k} não soma na tabela anual`); }
  if (reg.champion && count(reg.champion) !== 1) fail('o campeão não é um só');
  for (const list of [...Object.values(reg.awards ?? {}), ...Object.values(reg.outlook ?? {})]) list.forEach(count);
  if (reg.order && reg.order.reduce((t, x) => t + count(x), 0) !== size.get(reg.stages[0]!.key)) fail('a ordem final não tem todos os clubes');
  return size;
}

/** Datas de que a fase precisa: as rodadas do grupo, ou a ida e a volta. */
export const datesOf = (s: Stage, teams: number, opening: Opening | null = null): number => (s.kind === 'knockout' ? s.legs : roundsOf(s, teams, opening));
/** opening: só na primeira fase de um campeonato pego no meio, que tem as rodadas que faltam. */
export const roundsOf = (s: Stage, teams: number, opening: Opening | null = null): number => (s.kind === 'knockout' ? 1 : opening ? opening.rounds.length : s.fixtures ? s.fixtures.length : s.meet ? tableOf(s, teams)!.length * (s.meet === 'outside' ? s.legs : 1) : s.rounds ? s.rounds[1] - s.rounds[0] + 1 : roundRobin(teams / s.groups) * s.legs);
/** Primeira rodada de cada fase do caminho do título, na conta do torneio inteiro. Fases paralelas ficam de fora. */
export function titlePath(reg: Regulation): number[] {
  const sizes = stageSizes(reg), out: number[] = [];
  let round = 1;
  for (const s of reg.stages) { if (!s.beside) out.push(round); round += roundsOf(s, sizes.get(s.key)!); }
  return out;
}
/** Grupo de uma equipe pelo número dela, a partir de 1, quando os grupos são blocos seguidos. */
const blockOf = (t: number, size: number): number => Math.floor((t - 1) / size);
const blocks = <T>(list: readonly T[], size: number): T[][] => Array.from({ length: list.length / size }, (_, g) => list.slice(g * size, (g + 1) * size));
const tablesOf = (s: GroupStage): number => (s.overall ? 1 : s.groups);
const roundRobin = (n: number): number => (n % 2 ? n : n - 1);
/** Todos contra todos, em até quatro turnos. O terceiro e o quarto têm ordem própria, e o mesmo confronto não se repete na virada. */
function turns(members: readonly string[], legs: number, seed: bigint): { home: string; away: string }[][] {
  const first = doubleRoundRobin(shuffle(members, seed));
  if (legs <= 2) return first;
  const met = new Set(first.at(-1)!.flatMap((g) => [`${g.home}/${g.away}`, `${g.away}/${g.home}`]));
  for (let i = 1; ; i++) {
    const more = doubleRoundRobin(shuffle(members, hash64(seed, LABEL.order, i)));
    if (i === 50 || !more[0]!.some((g) => met.has(`${g.home}/${g.away}`))) return [...first, ...more];
  }
}

// Três grupos de quatro: as oito rodadas em que cada um enfrenta os oito de fora. Achadas por busca; o teste confere que nenhum jogo falta ou se repete.
const THREE_OF_FOUR = ['07 1a 26 38 49 5b', '05 16 2b 39 48 7a', '08 14 2a 35 69 7b', '06 1b 24 3a 58 79', '0a 18 27 34 59 6b', '04 15 29 3b 6a 78', '0b 19 25 37 4a 68', '09 17 28 36 4b 5a']
  .map((r) => r.split(' ').map((g) => [parseInt(g[0]!, 16), parseInt(g[1]!, 16)] as const));
// Cinco grupos de seis: as 24 rodadas em que cada um enfrenta uma vez os 24 de fora. Achadas por busca; o teste confere.
const FIVE_OF_SIX = (  '061h283a4q5b7s9pckdielfrgnjtmo 0m1g2c3e4p5a6f7i8t9obrdjhklqns 0s1q2l3j4a5c6t7e8n9gbfdohikrmp 0j1i2b3f4o5s6k7c8q9nagdterhmlp'
    + ' 0t1j2a3q4i5n6p7f8k9lbhcrdseogm 091n2f3o4m567g8saibdcqejhpktlr 0d192r3t4j586q7lafbmcnesgkhoip 071m2h3i4s5q6r8l9kadbcenfogtjp'
    + ' 0q172s3r4h5t6e8j9iambncpdlfkgo 0o1826394c5f7panbidqetglhjksmr 0f1k273h465o8c9eapbqdmgjisltnr 0h1r2e3n47596m8datbkcifqgpjols'
    + ' 0i1o293l4k5p6d7r8eaqbgcjfnhtms 0r1l2d3s4e5g6i7k8h9cajbofpmtnq 081c2p3m4r5d6g7o9falbjekhsiqnt 0e162i3c4b5m7n8p9jardkftgshqlo'
    + ' 0g1b2j384t5l6c7h9daoemfsirkqnp 0a1p2k3b485j6s7m9tcodreiflgqhn 0p1e2q3k49576l8oahbsctdnfmgijr 0b1t2g374d5e6h8r9masclfijqkpno'
    + ' 0l1a2n3d4f5k6o7j8i9hbtcsepgrmq 0c1d2m3g4n5r6j7q8f9saebphlitko 0k1f2t3p4g5h6n7d8m9racbleqiojs 0n1s2o364l5i7t8g9qakbecmdpfjhr')
  .split(' ').map((r) => r.match(/../g)!.map((g) => [parseInt(g[0]!, 36), parseInt(g[1]!, 36)] as const));
/** Rodadas de uma fase com `meet`, por posição: o clube i do grupo g é g * tamanho + i. Nulo quando não há tabela para esse tamanho. */
function tableOf(s: GroupStage, teams: number): readonly (readonly (readonly [number, number])[])[] | null {
  const size = teams / s.groups, across = (g: number, h: number, shift: number) => Array.from({ length: size }, (_, i) => [g * size + i, h * size + (i + shift) % size] as const);
  if (s.meet === 'pots') return s.overall ? POTS[`${s.groups}x${size}`] ?? null : null;
  if (s.meet === 'outside') return s.groups === 2 ? Array.from({ length: size }, (_, k) => across(0, 1, k)) : s.groups === 3 && size === 4 ? THREE_OF_FOUR : s.groups === 5 && size === 6 ? FIVE_OF_SIX : null;
  const extra = typeof s.meet === 'object' ? s.meet.extra : 0, pairings = doubleRoundRobin(Array.from({ length: s.groups }, (_, g) => g)).slice(0, s.groups - 1);
  if (s.groups % 2 || size % 2 || !Number.isInteger(extra) || extra < 1 || extra > size * (s.groups - 1)) return null;
  return [
    ...doubleRoundRobin(Array.from({ length: size }, (_, i) => i)).slice(0, size - 1).map((r) => Array.from({ length: s.groups }, (_, g) => r.map((x) => [g * size + x.home, g * size + x.away] as const)).flat()),
    ...Array.from({ length: extra }, (_, k) => pairings[k % pairings.length]!.flatMap((x) => across(x.home, x.away, Math.floor(k / pairings.length)))),
  ];
}
/** Sorteia clubes e rodadas de uma tabela e dá os mandos: a cada duas rodadas, um jogo em casa e um fora para todos. */
function drawTable(s: GroupStage, groups: readonly (readonly string[])[], seed: bigint): { home: string; away: string }[][] {
  const teams = groups.flatMap((g, i) => shuffle(g, hash64(seed, LABEL.order, i))), rounds = shuffle(tableOf(s, teams.length)!, hash64(seed, LABEL.order, 100));
  const out: { home: string; away: string }[][] = [];
  for (let r = 0; r < rounds.length; r += 2) {
    // Duas rodadas juntas formam ciclos: percorridos num sentido só, cada clube sai de casa uma vez.
    const pair = rounds.slice(r, r + 2), rival = pair.map((g) => new Map(g.flatMap(([a, b]) => [[a, b], [b, a]] as const))), home = pair.map(() => new Set<number>());
    for (const start of teams.keys()) {
      if (home.some((h) => h.has(start) || h.has(rival[0]!.get(start)!))) continue;
      const first = (hash64(seed, LABEL.host, r, start) & 1n) === 1n || pair.length === 1 && start % 2 === 1 ? rival[0]!.get(start)! : start;
      let t = first;
      do {
        home[0]!.add(t);
        if (!rival[1]) break;
        const guest = rival[0]!.get(t)!;
        home[1]!.add(guest);
        t = rival[1].get(guest)!;
      } while (t !== first);
    }
    for (const [k, games] of pair.entries()) out.push(games.map(([a, b]) => (home[k]!.has(a) ? { home: teams[a]!, away: teams[b]! } : { home: teams[b]!, away: teams[a]! })));
  }
  // Turno e returno entre grupos: a volta repete a ida com o mando trocado.
  if (s.legs === 2 && s.meet === 'outside') return [...out, ...out.map((r) => r.map(({ home, away }) => ({ home: away, away: home })))];
  return out;
}

/** Separa em grupos por potes, um de cada pote por grupo. Recua quando a restrição não fecha; se nada fecha, o sorteio a ignora. */
function drawGroups(teams: readonly string[], groups: number, seed: bigint, room: (group: readonly string[], t: string) => boolean): string[][] {
  const pots = Array.from({ length: teams.length / groups }, (_, p) => shuffle(teams.slice(p * groups, (p + 1) * groups), hash64(seed, LABEL.groups, p)));
  const order = pots.flat(), out: string[][] = Array.from({ length: groups }, () => []);
  let budget = 200_000;
  const put = (i: number, strict: boolean): boolean => {
    if (i === order.length) return true;
    if (strict && --budget < 0) return false;
    const pot = Math.floor(i / groups), t = order[i]!;
    for (const g of out) {
      if (g.length !== pot || (strict && !room(g, t))) continue;
      g.push(t);
      if (put(i + 1, strict)) return true;
      g.pop();
    }
    return false;
  };
  if (!put(0, true)) { for (const g of out) g.length = 0; put(0, false); }
  return out;
}

/** Casa a com b, um a um, evitando os choques enquanto houver como. */
function match(a: readonly string[], b: readonly string[], clash: (x: string, y: string) => boolean): [string, string][] {
  const owner = new Map<string, string>();
  const seat = (x: string, seen: Set<string>): boolean => {
    for (const y of b) if (!seen.has(y) && !clash(x, y)) {
      seen.add(y);
      const o = owner.get(y);
      if (o === undefined || seat(o, seen)) { owner.set(y, x); return true; }
    }
    return false;
  };
  const left = a.filter((x) => !seat(x, new Set())), free = b.filter((y) => !owner.has(y));
  const pair = new Map([...owner].map(([y, x]) => [x, y]));
  left.forEach((x, i) => pair.set(x, free[i]!));
  return a.map((x) => [x, pair.get(x)!]);
}

/** Os dois primeiros contra os dois últimos, e assim até o meio. Com um confronto só, um contra o outro. */
function duos(teams: readonly string[], swap: (i: number) => boolean): [string, string][] {
  const n = teams.length;
  if (n === 2) return [[teams[0]!, teams[1]!]];
  return Array.from({ length: n / 4 }, (_, i): [string, string][] => {
    const [a, b, last, before] = [teams[2 * i]!, teams[2 * i + 1]!, teams[n - 1 - 2 * i]!, teams[n - 2 - 2 * i]!];
    return swap(i) ? [[a, before], [b, last]] : [[a, last], [b, before]];
  }).flat();
}

/** Sorteio livre com restrição: quem tem menos rivais possíveis escolhe antes, com recuo. */
function drawOpen(teams: readonly string[], clash: (x: string, y: string) => boolean): [string, string][] {
  let budget = 20_000;
  const go = (left: readonly string[]): [string, string][] | null => {
    if (!left.length) return [];
    if (--budget < 0) return null;
    const options = left.map((x) => [x, left.filter((y) => y !== x && !clash(x, y))] as const);
    const [x, rivals] = options.reduce((m, o) => (o[1].length < m[1].length ? o : m));
    for (const y of rivals) { const rest = go(left.filter((z) => z !== x && z !== y)); if (rest) return [[x, y], ...rest]; }
    return null;
  };
  return go(teams) ?? Array.from({ length: teams.length / 2 }, (_, i) => [teams[2 * i]!, teams[2 * i + 1]!]);
}

export function progress(reg: Regulation, entrants: readonly Entrant[], drawSeed: bigint, results: readonly StageResult[], opening: Opening | null = null): Progress {
  const sizes = stageSizes(reg), who = new Map(entrants.map((e) => [e.teamId, e])), score = new Map(results.map((r) => [key(r), r]));
  if (who.size !== entrants.length || new Set(entrants.map((e) => e.seed)).size !== entrants.length) throw new RangeError(`${reg.name}: inscrição repetida`);
  const out: Progress = { annual: null, stages: [], games: [], shootouts: [], waiting: null, championTeamId: null, finished: false, awards: {} };
  const state = new Map<string, StageState>(), groupOf = new Map<string, string>();
  const tables = new Map<string, { home: string; away: string }[][][]>(), yearly: Score[] = [], scoresOf = new Map<string, readonly Score[]>(), docked = new Map<string, number>(opening?.deductions?.map(([s, points]) => [entrants.find((e) => e.seed === s)!.teamId, points]));
  // Campanha: menor é melhor. Começa na força de inscrição e passa a ser a da última fase de grupos disputada.
  const merit = new Map<string, readonly number[]>(entrants.map((e) => [e.teamId, [1, e.seed]]));
  const better = (a: string, b: string): number => { const [x, y] = [merit.get(a)!, merit.get(b)!]; for (let i = 0; i < Math.max(x.length, y.length); i++) { const d = (x[i] ?? 0) - (y[i] ?? 0); if (d) return d; } return 0; };

  /** Campanha no mata-mata, sem os pênaltis. Negativo: a fez mais. */
  const record = (a: string, b: string, stages: readonly string[]): number => {
    const of = (t: string): number[] => out.games.filter((g) => stages.includes(g.stage) && (g.homeTeamId === t || g.awayTeamId === t)).reduce((s, g) => {
      const r = score.get(key(g))!, away = g.awayTeamId === t, [us, them] = away ? [r.awayScore, r.homeScore] : [r.homeScore, r.awayScore], won = Number(us > them);
      return [won ? 3 : Number(us === them), us - them, us, away ? us : 0, won, away ? won : 0].map((x, i) => s[i]! + x);
    }, [0, 0, 0, 0, 0, 0]);
    const [x, y] = [of(a), of(b)];
    return x.map((n, i) => y[i]! - n).find((d) => d !== 0) ?? who.get(a)!.seed - who.get(b)!.seed;
  };

  const meritOf = (r: Standing): readonly number[] => [0, r.position, -r.points, r.goalsAgainst - r.goalsFor, -r.goalsFor, who.get(r.teamId)!.seed];

  const take = (s: Source): string[] => {
    if ('pool' in s) return entrants.filter((e) => e.pool === s.pool).sort((a, b) => a.seed - b.seed).map((e) => e.teamId);
    if ('annual' in s && 'besides' in s) { const has = new Set(take(s.besides)); return out.annual!.filter((r) => !has.has(r.teamId)).slice(0, s.best).map((r) => r.teamId); }
    if ('annual' in s) return out.annual!.slice(s.from - 1, s.to).map((r) => r.teamId);
    if ('stages' in s) {
      const rows = s.stages.map((k) => {
        const table = state.get(k)!.groups[0]!, me = table[s.place - 1]!, top = table.slice(0, s.against ?? table.length).map((r) => r.teamId), stage = reg.stages.find((x) => x.key === k) as GroupStage;
        const games = [...(stage.carry?.stages ?? []), k].flatMap((x) => scoresOf.get(x)!).filter((g) => (g.homeTeamId === me.teamId && top.includes(g.awayTeamId)) || (g.awayTeamId === me.teamId && top.includes(g.homeTeamId)));
        return { me, games, table: stage.table };
      });
      return rank(rows.map((r) => ({ teamId: r.me.teamId, seed: who.get(r.me.teamId)!.seed })), rows.flatMap((r) => r.games), { ...rows[0]!.table, tiebreakers: ['goal_difference', 'goals_for', 'away_goals', 'wins', 'away_wins'] }, hash64(drawSeed, 0)).slice(0, s.best).map((r) => r.teamId);
    }
    const st = state.get(s.stage)!;
    if (st.walkover) return [st.walkover];
    if ('take' in s) return st.ties.map((t) => (s.take === 'winners' ? t.winnerTeamId! : t.winnerTeamId === t.homeTeamId ? t.awayTeamId : t.homeTeamId));
    const skip = 'except' in s ? s.except : undefined;
    const rows = st.groups.flatMap((g) => (skip === undefined ? g : g.filter((r) => who.get(r.teamId)!.pool !== skip)).slice(s.from - 1, s.to).map((r) => r.teamId));
    // O pior no geral não olha a colocação: um quinto lugar pode ter campanha pior que o sexto do outro grupo.
    if ('worst' in s) return rows.sort((a, b) => { const [x, y] = [merit.get(a)!, merit.get(b)!]; for (let i = 2; i < x.length; i++) if (x[i] !== y[i]) return y[i]! - x[i]!; return 0; }).slice(0, s.worst);
    return s.best === undefined ? rows : rows.sort(better).slice(s.after ?? 0, (s.after ?? 0) + s.best);
  };

  const decide = (): void => {
    const ready = (l: readonly Source[]): boolean => l.every((x) => ('annual' in x ? reg.annual!.every((k) => state.get(k)?.done) : 'stages' in x ? x.stages.every((k) => state.get(k)?.done) : !('pool' in x) && state.get(x.stage)?.done));
    for (const [k, l] of Object.entries(reg.awards ?? {})) if (!(k in out.awards) && ready(l)) out.awards[k] = l.flatMap(take);
  };
  let round = 1, pending = false;
  for (const [n, stage] of reg.stages.entries()) {
    // Quem sai de uma fase paralela espera por ela.
    const early = stage.from.some((s) => ('stage' in s && !state.get(s.stage)?.done) || ('stages' in s && s.stages.some((k) => !state.get(k)?.done)));
    const missing = !early && stage.from.some((s) => 'pool' in s && take(s).length !== reg.pools[s.pool]);
    if (missing) out.waiting ??= stage.key;
    if (early || missing) {
      // Fase paralela que ainda não pode começar não segura as outras; o número das rodadas é o mesmo de qualquer jeito.
      if (!stage.beside) return out;
      pending = true; round += roundsOf(stage, sizes.get(stage.key)!, n === 0 ? opening : null);
      continue;
    }
    if (stage.from.some((s) => 'annual' in s)) for (const r of out.annual!) merit.set(r.teamId, meritOf(r));
    const seed = hash64(drawSeed, n + 1), teams = stage.from.flatMap(take), same = stage.kind === 'knockout' && stage.once === true && teams[0] === teams[1], ranked = [...teams].sort(better);
    if (teams.length !== sizes.get(stage.key) || !same && new Set(teams).size !== teams.length) throw new RangeError(`${reg.name}: ${teams.length} equipes em ${stage.key}`);
    const clash = (a: string, b: string): boolean => {
      if (stage.kind === 'knockout' && stage.apart && [a, b].every((t) => who.get(t)!.pool === stage.apart)) return true;
      if (!stage.avoid) return false;
      const of = (t: string): string | null | undefined => (stage.avoid === 'group' ? groupOf.get(t) : who.get(t)![stage.avoid as 'country' | 'region']);
      return of(a) != null && of(a) === of(b);
    };
    const st: StageState = { key: stage.key, kind: stage.kind, firstRound: round, rounds: roundsOf(stage, teams.length, n === 0 ? opening : null), done: true, groups: [], ties: [] };
    out.stages.push(st); state.set(stage.key, st);

    if (stage.kind === 'groups') {
      const size = teams.length / stage.groups, { near, most, avoid } = stage;
      const place = (t: string): number => { const i = near!.indexOf(who.get(t)!.region ?? ''); if (i < 0) throw new RangeError(`${reg.name}: região desconhecida em ${stage.key}`); return i; };
      const room = (g: readonly string[], t: string): boolean => !avoid || g.filter((x) => clash(x, t)).length < (most?.[who.get(t)![avoid] ?? ''] ?? 1);
      const byPlace = near ? shuffle(ranked, hash64(seed, LABEL.groups)).sort((a, b) => place(a) - place(b)) : [];
      const base = stage.like ? tables.get(stage.like)! : null;
      const groups = base ? base.map((all) => [...new Set(all.slice(0, 2).flat().flatMap((g) => [g.home, g.away]))]) : stage.fixtures ? blocks([...teams].sort((a, b) => who.get(a)!.seed - who.get(b)!.seed), size) : near ? Array.from({ length: stage.groups }, (_, g) => byPlace.slice(g * size, (g + 1) * size)) : drawGroups(ranked, stage.groups, seed, room);
      if (base && teams.some((t) => !groups.some((g) => g.includes(t)))) throw new RangeError(`${reg.name}: ${stage.key} não tem os clubes de ${stage.like}`);
      if (n === 0 && opening) {
        const by = new Map(entrants.map((e) => [e.seed, e.teamId])), team = (s: number): string => by.get(s)!;
        const scores: Score[] = opening.played.map(([h, a, x, y]) => ({ homeTeamId: team(h), awayTeamId: team(a), homeScore: x, awayScore: y }));
        for (const [r, games] of opening.rounds.entries()) for (const [i, [h, a]] of games.entries()) {
          const game: StageGame = { stage: stage.key, round: round + r, slot: i + 1, leg: 1, homeTeamId: team(h), awayTeamId: team(a) }, x = score.get(key(game));
          out.games.push(game);
          if (x) scores.push({ homeTeamId: game.homeTeamId, awayTeamId: game.awayTeamId, homeScore: x.homeScore, awayScore: x.awayScore }); else st.done = false;
        }
        for (const members of stage.groups === 1 ? [teams] : circles([...opening.played, ...opening.rounds.flat()]).map((l) => l.map(team))) {
          const own = new Set(members);
          st.groups.push(rank(members.map((teamId) => ({ teamId, seed: who.get(teamId)!.seed })), scores.filter((x) => own.has(x.homeTeamId)), stage.table, seed, new Map([...docked].filter(([t]) => own.has(t)))));
        }
        scoresOf.set(stage.key, scores);
      } else if (stage.meet) {
        const scores: Score[] = [];
        for (const [r, games] of (stage.meet === 'pots' ? drawPots(tableOf(stage, teams.length)!, ranked, stage.groups, (t) => who.get(t)!.country, seed) : drawTable(stage, stage.meet === 'outside' ? groups : Array.from({ length: stage.groups }, (_, g) => ranked.slice(g * size, (g + 1) * size)), seed)).entries()) for (const [i, p] of games.entries()) {
          const game: StageGame = { stage: stage.key, round: round + r, slot: i + 1, leg: 1, homeTeamId: p.home, awayTeamId: p.away }, x = score.get(key(game));
          out.games.push(game);
          if (x) scores.push({ homeTeamId: p.home, awayTeamId: p.away, homeScore: x.homeScore, awayScore: x.awayScore }); else st.done = false;
        }
        if (reg.annual?.includes(stage.key)) yearly.push(...scores);
        for (const members of stage.overall ? [ranked] : groups) st.groups.push(rank(members.map((teamId) => ({ teamId, seed: who.get(teamId)!.seed })), scores, stage.table, seed));
      } else for (const [g, members] of groups.entries()) {
        const all = stage.fixtures?.map((r) => r.filter(([h]) => blockOf(h, size) === g).map(([h, a]) => ({ home: members[h - 1 - g * size]!, away: members[a - 1 - g * size]! }))) ?? base?.[g] ?? turns(members, stage.legs, hash64(seed, LABEL.order, g)), [first, last] = stage.fixtures ? [1, stage.fixtures.length] : stage.rounds ?? [1, roundRobin(size) * stage.legs],
          scores: Score[] = (stage.played ?? []).filter(([h]) => blockOf(h, size) === g).map(([h, a, x, y]) => ({ homeTeamId: members[h - 1 - g * size]!, awayTeamId: members[a - 1 - g * size]!, homeScore: x, awayScore: y }));
        if (!base) tables.set(stage.key, [...(tables.get(stage.key) ?? []), all]);
        for (const [r, games] of all.slice(first - 1, last).entries()) for (const [i, p] of games.entries()) {
          const game: StageGame = { stage: stage.key, round: round + r, slot: g * Math.floor(size / 2) + i + 1, leg: 1, homeTeamId: p.home, awayTeamId: p.away }, x = score.get(key(game));
          out.games.push(game);
          if (x) scores.push({ homeTeamId: p.home, awayTeamId: p.away, homeScore: x.homeScore, awayScore: x.awayScore }); else st.done = false;
        }
        const { carry } = stage, prior = new Map<string, number>(), less = new Map<string, number>();
        const entries = members.map((teamId) => ({ teamId, seed: who.get(teamId)!.seed })), inside = new Set(members);
        const carried = (carry?.stages.flatMap((k) => scoresOf.get(k)!) ?? []).filter((g) => !carry?.among || (inside.has(g.homeTeamId) && inside.has(g.awayTeamId)));
        const old = carry?.half ? new Map(rank(entries, carried, stage.table, seed).map((r) => [r.teamId, r])) : null;
        if (carry) for (const t of members) {
          const had = carry.among ? old!.get(t)!.points : carry.stages.reduce((sum, k) => sum + (state.get(k)!.groups.flat().find((r) => r.teamId === t)?.points ?? 0), 0);
          prior.set(t, had);
          less.set(t, (docked.get(t) ?? 0) + (carry.half === 'down' ? Math.ceil(had / 2) : carry.half ? Math.floor(had / 2) : 0));
        }
        const ranked = rank(entries, [...carried, ...scores], stage.table, seed, less, prior);
        st.groups.push(old ? ranked.map((r) => { const { played, won, drawn, lost, goalsFor, goalsAgainst } = old.get(r.teamId)!; return { ...r, before: { played, won, drawn, lost, goalsFor, goalsAgainst } }; }) : ranked);
        scoresOf.set(stage.key, [...(scoresOf.get(stage.key) ?? []), ...scores]);
        if (reg.annual?.includes(stage.key)) yearly.push(...scores);
      }
      if (reg.annual?.includes(stage.key)) out.annual = rank(teams.map((teamId) => ({ teamId, seed: who.get(teamId)!.seed })), yearly, stage.table, hash64(drawSeed, 0));
      if (st.done) for (const [g, table] of st.groups.entries()) for (const r of table) {
        merit.set(r.teamId, meritOf(r));
        groupOf.set(r.teamId, `${stage.key}/${g}`);
      }
    } else if (same) st.walkover = teams[0]!;
    else {
      const half = ranked.length / 2, drawn = shuffle(ranked, hash64(seed, LABEL.pairs));
      const pairs: [string, string][] = stage.pairing === 'fixed' ? bracket(half).map((i) => [ranked[i]!, ranked[ranked.length - 1 - i]!])
        : stage.pairing === 'ranked' ? ranked.slice(0, half).map((t, i) => [t, ranked[ranked.length - 1 - i]!])
        : stage.pairing === 'published' ? published(stage, teams, state, reg.name)
        : stage.pairing === 'zones' ? zones(ranked, (t) => groupOf.get(t), (l, k) => shuffle(l, hash64(seed, LABEL.pairs, k)), `${reg.name}: ${stage.key}`)
        : stage.pairing === 'crossed' ? teams.slice(0, half).map((t, i) => [t, teams[teams.length - 1 - i]!])
        : stage.pairing === 'numbered' ? stage.seats!.map(([a, b]) => [teams[a - 1]!, teams[b - 1]!])
        : stage.pairing === 'inside' ? inside(teams, state.get((stage.from[0] as { stage: string }).stage)!)
        : stage.pairing === 'bracket' ? Array.from({ length: half }, (_, i) => [teams[2 * i]!, teams[2 * i + 1]!])
        : stage.pairing === 'duos' ? duos(teams, (i) => (hash64(seed, LABEL.pairs, i) & 1n) === 1n)
        : stage.pairing === 'seeded' ? match(shuffle(ranked.slice(0, half), hash64(seed, LABEL.order)), shuffle(ranked.slice(half), hash64(seed, LABEL.pairs)), clash)
        : stage.pairing === 'national' ? national(drawn, (t) => who.get(t)!.country, reg.name)
        : drawOpen(drawn, clash);
      for (const [i, [a, b]] of pairs.entries()) {
        // last recebe o jogo decisivo: o único, ou o de volta.
        const own = typeof stage.host === 'object' && 'pool' in stage.host ? stage.host.pool : null, isOwn = (t: string): boolean => own !== null && who.get(t)!.pool === own;
        const flip = stage.host === 'merit' ? better(b, a) < 0 : typeof stage.host === 'object' && 'record' in stage.host ? record(b, a, stage.host.record) < 0 : stage.host === 'first' ? stage.pairing !== 'published' && stage.pairing !== 'numbered' && teams.indexOf(b) < teams.indexOf(a) : isOwn(a) !== isOwn(b) ? isOwn(b) : (hash64(seed, LABEL.host, i) & 1n) === 1n, [last, first] = flip ? [b, a] : [a, b];
        const [home, away] = stage.legs === 1 ? [last, first] : [first, last], slot = i + 1;
        const legs: StageGame[] = [{ stage: stage.key, round, slot, leg: 1, homeTeamId: home, awayTeamId: away }];
        if (stage.legs === 2) legs.push({ stage: stage.key, round, slot, leg: 2, homeTeamId: away, awayTeamId: home });
        out.games.push(...legs);
        const played = legs.map((g) => score.get(key(g))), tie: StageTie = { slot, homeTeamId: home, awayTeamId: away, winnerTeamId: null, decidedBy: null };
        st.ties.push(tie);
        if (played.some((x) => !x)) { st.done = false; continue; }
        const [one, two] = played as [StageResult, StageResult | undefined];
        const diff = one.homeScore + (two?.awayScore ?? 0) - one.awayScore - (two?.homeScore ?? 0);
        const settle = (d: number, by: StageTie['decidedBy']): boolean => { if (d) { tie.winnerTeamId = d > 0 ? home : away; tie.decidedBy = by; } return d !== 0; };
        if (settle(diff, two ? 'aggregate' : 'match')) continue;
        for (const rule of stage.tie) {
          if (rule === 'away_goals' && settle(two ? two.awayScore - one.awayScore : 0, rule)) break;
          if (rule === 'merit' && settle(better(away, home), rule)) break;
          if (rule === 'penalties') {
            const g = legs.at(-1)!, p = (two ?? one).penalties;
            if (p) settle(two ? p[1] - p[0] : p[0] - p[1], rule);
            else out.shootouts.push({ round, slot, leg: g.leg, homeTeamId: g.homeTeamId, awayTeamId: g.awayTeamId });
            break;
          }
        }
        if (!tie.winnerTeamId) st.done = false;
      }
    }
    round += st.rounds;
    if (!st.done && !stage.beside) return out;
    pending ||= !st.done;
    decide();
  }
  if (pending) return out;
  out.finished = true;
  if (reg.champion) out.championTeamId = take(reg.champion)[0]!;
  return out;
}

/**
 * Ordem final de uma divisão disputada em fases: campeão, quem sobe, os demais e quem cai. Dentro de cada bloco vale a campanha na primeira
 * fase, ou na tabela anual, de onde também saem os números; o regulamento não diz uma ordem geral. Exige o torneio encerrado e a primeira fase com todos.
 * Com `order` no regulamento, vale a ordem dele, com os números da última tabela de cada clube.
 */
export function finalTable(p: Progress, reg?: Regulation): (Standing & { outcome: 'promoted' | 'relegated' | null })[] {
  const up = new Set(p.awards['promoted']), down = new Set(p.awards['relegated']), block = (t: string): number => (t === p.championTeamId ? 0 : up.has(t) ? 1 : down.has(t) ? 3 : 2);
  if (reg?.order) {
    const last = new Map(p.stages.flatMap((s) => s.groups.flat()).map((r) => [r.teamId, r]));
    return reg.order.flatMap((x) => ('from' in x && 'stage' in x ? p.stages.find((s) => s.key === x.stage)!.groups.flatMap((g) => g.slice(x.from - 1, x.to)) : []))
      .map((r, i) => ({ ...last.get(r.teamId)!, position: i + 1, outcome: up.has(r.teamId) ? 'promoted' : down.has(r.teamId) ? 'relegated' : null }));
  }
  return (p.annual ?? p.stages[0]!.groups.flat())
    .sort((a, b) => block(a.teamId) - block(b.teamId) || a.position - b.position || b.points - a.points || b.won - a.won
      || b.goalsFor - b.goalsAgainst - a.goalsFor + a.goalsAgainst || b.goalsFor - a.goalsFor) // no fim, a ordem dos grupos, que é a do sorteio
    .map((s, i) => ({ ...s, position: i + 1, outcome: up.has(s.teamId) ? 'promoted' : down.has(s.teamId) ? 'relegated' : null }));
}

/** ranked: da melhor à pior campanha. O melhor de cada lado abre uma metade da chave; o resto é sorteado, sempre um lado contra o outro. */
function zones(ranked: readonly string[], groupOf: (t: string) => string | undefined, draw: (l: readonly string[], k: number) => string[], where: string): [string, string][] {
  const sides = [ranked.filter((t) => groupOf(t) === groupOf(ranked[0]!)), ranked.filter((t) => groupOf(t) !== groupOf(ranked[0]!))] as const, half = ranked.length / 2;
  if (sides[0].length !== half || new Set(sides[1].map(groupOf)).size !== 1) throw new RangeError(`${where} não junta dois lados iguais`);
  const [a, b] = [draw(sides[0].slice(1), 0), draw(sides[1].slice(1), 1)], pairs: [string, string][] = [];
  for (let i = 0; i < half; i++) pairs.push(i === 0 ? [sides[0][0]!, b.shift()!] : i === half / 2 ? [sides[1][0]!, a.shift()!] : [a.shift()!, b.shift()!]);
  return pairs;
}

/** Ordem dos n confrontos na chave, pelo lugar do mais forte: com oito, 1, 8, 4, 5, 2, 7, 3 e 6. Fora das potências de dois, a ordem natural. */
function bracket(n: number): number[] {
  let out = [0];
  while (out.length < n) { const size = out.length * 2; out = out.flatMap((i) => [i, size - 1 - i]); }
  return out.length === n ? out : Array.from({ length: n }, (_, i) => i);
}

/** Primeiro contra último e segundo contra penúltimo de cada grupo, na ordem da chave; os confrontos de um grupo ficam juntos. */
function inside(teams: readonly string[], from: StageState): [string, string][] {
  const through = new Set(teams);
  return from.groups.flatMap((g) => { const l = g.filter((r) => through.has(r.teamId)).map((r) => r.teamId); return bracket(l.length / 2).map((i): [string, string] => [l[i]!, l[l.length - 1 - i]!]); });
}

function national(teams: readonly string[], country: (t: string) => string, name: string): [string, string][] {
  const by = new Map<string, string[]>();
  for (const t of teams) by.set(country(t), [...(by.get(country(t)) ?? []), t]);
  return [...by].sort(([a], [b]) => (a < b ? -1 : 1)).flatMap(([c, l]) => {
    if (l.length % 2) throw new RangeError(`${name}: ${c} tem ${l.length} clubes para confrontos nacionais`);
    return Array.from({ length: l.length / 2 }, (_, i): [string, string] => [l[2 * i]!, l[2 * i + 1]!]);
  });
}

/**
 * Disputa de pênaltis sorteada, só para a partida que o motor não decidiu (regras antigas, ou ida que ainda não tinha placar): cinco cobranças e depois alternadas, com a mesma chance para os dois lados.
 * Não usa atributos dos atletas e não deve ser mostrada como se usasse.
 */
export function shootout(seed: bigint, round: number, slot: number): [number, number] {
  const goals: [number, number] = [0, 0];
  for (let kick = 0; ; kick++) {
    for (const side of [0, 1] as const) {
      if (hash64(seed, 15, round, slot, kick, side) % 100n < 75n) goals[side]++;
      const left = (s: number): number => Math.max(0, 5 - kick - (s <= side ? 1 : 0));
      if (kick < 5 && (goals[0] > goals[1] + left(1) || goals[1] > goals[0] + left(0))) return goals;
    }
    if (kick >= 4 && goals[0] !== goals[1]) return goals;
  }
}
