import type { Tx } from '../../platform/db.ts';
import { openingOrders, type NewMatch } from '../../modules/matches/contract.ts';
import { clubsWithoutCoach, coachesOf, hireCoaches, planMatch, planReactions, planSwaps, restCount, PLAN_RULES, STYLES, WHEN, type Coach, type Formation, type MatchPlan, type Reason, type Rival, type Style, type Swap } from '../../modules/staff/contract.ts';
import { geography } from '../universe/generate.ts';
import { namePool, personName, plain, type NamePool } from '../universe/names.ts';
import type { Rng } from '../universe/rng.ts';
import { FORMATION_SLOTS, pickLineup, rating, type Candidate } from './lineup.ts';

/**
 * Dá treinador a todo clube que ainda não tem. Vale para a fundação e para universo antigo ou importado: o sorteio só depende da semente
 * do universo, do nome do clube e da ordem do país; a reputação parte da que o clube tem agora. real: por clube, o nome de quem o treina de verdade.
 */
export async function appointCoaches(tx: Tx, universeId: string, seed: string, pool?: NamePool, real: ReadonlyMap<string, string> = new Map(), abroad: readonly { names: NamePool; countries: readonly number[] }[] = []): Promise<void> {
  const clubs = await clubsWithoutCoach(tx, universeId);
  if (!clubs.length) return;
  const countries = (await tx.query<{ id: string }>('SELECT id FROM world.country WHERE universe_id = $1 ORDER BY id', [universeId])).rows.map((c) => c.id);
  const { root, cultures } = geography(seed), used = new Set([...real.values()].map(plain));
  await hireCoaches(tx, universeId, clubs.map((c) => {
    const r = root.fork(`coach/${c.name}`), n = pool ? null : namePool(r, cultures[countries.indexOf(c.countryId) % cultures.length]!, 1, 1);
    const known = real.get(c.name);
    if (known) return { clubId: c.id, name: known, ...character(r, c.reputation), real: true };
    return { clubId: c.id, name: n ? `${n.given[0]} ${n.family[0]}` : personName(r, abroad.find((a) => a.countries.includes(countries.indexOf(c.countryId)))?.names ?? pool!, used), ...character(r, c.reputation) };
  }));
}

/** Estilo e reputação são sorteados sempre, também para pessoa real: não são opinião sobre ela. */
const character = (r: Rng, club: number) => ({ style: r.pick(STYLES), reputation: Math.min(100, Math.max(1, Math.round(club + 6 * r.gauss()))) });

export interface Bench { clubId: string; ai: boolean; coach: Coach | undefined; public: Rival }
/** O treinador de cada equipe e o que qualquer um sabe dela: a reputação do clube e os pontos dos cinco últimos jogos com placar. */
export async function benches(tx: Tx, teamIds: readonly string[], day: string): Promise<Map<string, Bench>> {
  const { rows } = await tx.query<{ team: string; club: string; ai: boolean; reputation: number; points: number; games: number }>(
    `SELECT t.id team, c.id club, c.control = 'ai' ai, c.reputation, coalesce(sum(g.points), 0)::int points, count(g.points)::int games
     FROM clubs.team t JOIN clubs.club c ON c.id = t.club_id LEFT JOIN LATERAL (
       SELECT CASE sign(CASE f.home_team_id WHEN t.id THEN m.home_score - m.away_score ELSE m.away_score - m.home_score END) WHEN 1 THEN 3 WHEN 0 THEN 1 ELSE 0 END points
       FROM calendar.team_day d JOIN calendar.fixture f ON f.id = d.fixture_id JOIN matches.match m ON m.fixture_id = f.id AND m.status = 'completed' AND m.home_score IS NOT NULL
       WHERE d.team_id = t.id AND d.world_day < $2::date ORDER BY d.world_day DESC LIMIT 5) g ON true
     WHERE t.id = ANY($1::bigint[]) GROUP BY t.id, c.id ORDER BY t.id`, [teamIds, day]);
  const coaches = await coachesOf(tx, rows.map((r) => r.club));
  return new Map(rows.map((r) => [r.team, { clubId: r.club, ai: r.ai, coach: coaches.get(r.club), public: { reputation: r.reputation, points: r.points, games: r.games } }]));
}

export interface CoachedSide { xi: Candidate[]; plan: MatchPlan; coachId: string; commands: NonNullable<NewMatch['orders'][0]>['commands'] }
const cents = (n: number): number => Math.round(n * 100);

const average = (xi: readonly Candidate[], slots: readonly string[]): number => slots.reduce((n, s, i) => n + rating(xi[i]!, s), 0) / slots.length;

/**
 * Quem o treinador poupa contra rival muito mais fraco: primeiro os mais cansados e, entre iguais, os melhores. O goleiro joga.
 * Poupado não vai nem para o banco. Se o time que sobra for fraco demais, poupa menos.
 */
export function rested(squad: Candidate[], count: number): Candidate[] {
  const slots = FORMATION_SLOTS['4-4-2'], usual = count > 0 ? pickLineup(squad, 0, undefined, slots) : null;
  if (!usual) return [];
  const full = average(usual, slots), order = usual.map((c, i) => ({ c, condition: Math.round(100 * c.condition), value: cents(rating(c, slots[i]!)), i })).slice(1)
    .sort((a, b) => a.condition - b.condition || b.value - a.value || a.i - b.i).map((x) => x.c);
  for (let n = count; n > 0; n--) {
    const out = order.slice(0, n), xi = pickLineup(squad.filter((c) => !out.includes(c)), 0, undefined, slots);
    if (xi && average(xi, slots) * 100 >= full * PLAN_RULES.rest.worth) return out;
  }
  return [];
}

const tickAt = (halfSeconds: number) => (minute: number): number => Math.floor(halfSeconds * 100 * minute / 90 / 5) * 5;

/** Cada par de quem pode sair por quem pode entrar, na vaga de quem sai. O goleiro não entra nem sai. */
function swapOptions(xi: readonly Candidate[], slots: readonly string[], keep: ReadonlySet<string> = new Set()): Swap[] {
  const options: Swap[] = [];
  for (let i = 1; i < slots.length; i++) for (let b = slots.length; b < xi.length; b++) if (xi[b]!.position !== 'GK' && !keep.has(xi[i]!.playerId))
    options.push({ out: i, in: b, stamina: Math.round(xi[i]!.skills.stamina * (.6 + .4 * xi[i]!.condition)), outRating: cents(rating(xi[i]!, slots[i]!)), inRating: cents(rating(xi[b]!, slots[i]!)) });
  return options;
}

const ATTACK = new Set(['ST', 'LW', 'RW']), DEFENCE = new Set(['CB', 'LB', 'RB']);
/**
 * Duas trocas que só saem conforme o placar aos 75: perdendo, entra o melhor reserva de ataque no lugar do atacante mais cansado;
 * vencendo, o melhor reserva de defesa no lugar do defensor mais cansado. Só uma das duas pode valer. Podem usar quem a terceira troca de
 * cansaço (aos 78) usaria: aí a do placar vale e o motor recusa a outra. As duas primeiras ficam intocadas.
 */
function scoreSwaps(xi: readonly Candidate[], slots: readonly string[], options: readonly Swap[], planned: readonly { [k: string]: unknown }[], tick: number): CoachedSide['commands'] {
  const first = planned.slice(0, 2), out = new Set(first.map((s) => s['out'])), used = new Set(first.map((s) => s['in']));
  return ([[ATTACK, WHEN.losing], [DEFENCE, WHEN.winning]] as const).flatMap(([group, when]) => {
    const fit = options.filter((o) => !out.has(o.out) && !used.has(o.in) && group.has(slots[o.out]!) && group.has(xi[o.in]!.position) && o.inRating * 100 >= o.outRating * PLAN_RULES.worth)
      .sort((a, b) => a.stamina - b.stamina || a.out - b.out || b.inRating - a.inRating || a.in - b.in);
    return fit.length ? [{ type: 4, a: fit[0]!.out, b: fit[0]!.in, tick, when }] : [];
  });
}

/**
 * As trocas de cansaço e as do placar aos 75. Sem conflito de reserva, é exatamente o plano de sempre. Só quando a troca do placar
 * usa um reserva, ou tira um titular, que uma troca de cansaço posterior ia usar, essa troca de cansaço é replanejada sem eles: a
 * ordem não nasce recusada e o resto do plano fica como estava.
 */
function planTrades(style: Style, xi: readonly Candidate[], slots: readonly string[], options: readonly Swap[], max: number, at: (minute: number) => number): { swaps: Reason[]; score: CoachedSide['commands'] } {
  const swaps = planSwaps(style, options, max), score = scoreSwaps(xi, slots, options, swaps, at(75));
  const outs = new Set(score.map((c) => c.a)), ins = new Set(score.map((c) => c.b));
  const later = swaps.slice(2), clash = later.some((s) => outs.has(Number(s['out'])) || ins.has(Number(s['in'])));
  if (!clash) return { swaps, score };
  const kept = swaps.slice(0, 2), gone = new Set([...kept.map((s) => Number(s['out'])), ...outs]), used = new Set([...kept.map((s) => Number(s['in'])), ...ins]);
  return { swaps: [...kept, ...planSwaps(style, options, max - kept.length, kept.length, { outs: gone, ins: used })], score };
}

/** As trocas que a comissão marca para o clube de pessoa: as mesmas do treinador da IA equilibrado, sem mexer na tática e sem tirar quem a pessoa marcou. */
export function helperSwaps(xi: readonly Candidate[], formation: Formation, rules: { halfSeconds: number; maxSubstitutions: number }, keep: ReadonlySet<string>): CoachedSide['commands'] {
  const at = tickAt(rules.halfSeconds);
  const slots = FORMATION_SLOTS[formation], options = swapOptions(xi, slots, keep), { swaps, score } = planTrades('balanced', xi, slots, options, rules.maxSubstitutions, at);
  return [
    ...swaps.map((s) => ({ type: 4, a: Number(s['out']), b: Number(s['in']), tick: at(Number(s['minute'])) })),
    ...score,
  ].map((c) => ({ ...c, coach: true }));
}

/** Escalação, instruções e trocas do treinador da IA, do elenco que ele tem hoje. Nulo se não há onze atletas. easy: jogo em que se pode poupar. */
export function coachSide(coach: Coach, all: Candidate[], benchSize: number, own: { reputation: number; home: boolean }, rival: Rival, rules: { halfSeconds: number; maxSubstitutions: number }, easy = false): CoachedSide | null {
  const spared = easy ? rested(all, restCount(own, rival)) : [], squad = all.filter((c) => !spared.includes(c));
  const picks = {} as Record<Formation, Candidate[]>, fit = {} as Record<Formation, number>;
  for (const [f, slots] of Object.entries(FORMATION_SLOTS) as [Formation, readonly string[]][]) {
    const xi = pickLineup(squad, benchSize, undefined, slots);
    if (!xi) return null;
    picks[f] = xi;
    fit[f] = cents(slots.reduce((n, s, i) => n + rating(xi[i]!, s), 0) / slots.length);
  }
  const usual = picks['4-4-2'].slice(0, 11), condition = Math.round(100 * usual.reduce((n, c) => n + c.condition, 0) / usual.length);
  const plan = planMatch(coach.style, { ...own, fit, condition }, rival), xi = picks[plan.formation], slots = FORMATION_SLOTS[plan.formation];
  const reactions = planReactions(plan), at = tickAt(rules.halfSeconds);
  const taken = swapOptions(xi, slots), { swaps, score } = planTrades(coach.style, xi, slots, taken, rules.maxSubstitutions, at);
  return {
    xi, coachId: coach.id, plan: { ...plan, reasons: [...plan.reasons, ...(spared.length ? [{ code: 'rest' as const, count: spared.length, own: own.reputation, rival: rival.reputation }] : []), ...reactions, ...swaps] },
    commands: [
      ...openingOrders(plan),
      ...swaps.map((s) => ({ type: 4, a: Number(s['out']), b: Number(s['in']), tick: at(Number(s['minute'])) })),
      ...score,
      ...reactions.flatMap((r) => ([[1, r.line], [3, r.intensity]] as const).flatMap(([type, a]) => (a === undefined ? [] : [{ type, a, b: 0, tick: at(r.minute), when: WHEN[r.when] }]))),
    ],
  };
}
