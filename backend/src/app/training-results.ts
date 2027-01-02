import type { Db, Tx } from '../platform/db.ts';
import { conditionCost, drillsOn, exactOn, planDays, preparation, PREPARATION, rating, squadOn, type DayPlan, type Focus } from '../modules/academy/contract.ts';
import { ATTRIBUTES, playersOn, type Attribute } from '../modules/players/contract.ts';
import type { Outlook } from '../modules/medical/contract.ts';
import { readable } from './management.ts';
import { snapshot } from './reads.ts';
import { KEPT_DAYS, risks, squadState } from './world/day-note.ts';

/**
 * O resultado do treino na última semana e nas últimas quatro: o que cada atleta ganhou ou perdeu e como ficaram condição e risco.
 * A mudança nos atributos não vem só do treino: idade, minutos em campo e lesão pesam junto. Por isso vão os minutos ao lado.
 */
export const PERIODS = { week: 7, month: KEPT_DAYS - 1 } as const;
/** Os atributos que cada foco puxa. O equilibrado puxa todos. */
export const FOCUSED: Record<Focus, readonly Attribute[]> = {
  balanced: ATTRIBUTES,
  physical: ['pace', 'acceleration', 'stamina', 'strength'],
  technical: ['passing', 'dribbling', 'finishing', 'tackling'],
  tactical: ['positioning', 'composure'],
  goalkeeping: ['goalkeeping'],
};
/** Menos que um décimo de ponto no período não conta como efeito. */
export const NOTICED = .1;
/** Por que recuou, na ordem em que pesa: idade, o ponto cedido ao treino individual, jogar pouco, ou a oscilação normal de semana a semana. */
export const WHY = ['age', 'drill', 'bench', 'swing'] as const;
export const DECLINING_AGE = 30;
const shift = (day: string, n: number): string => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const monday = (day: string): string => shift(day, -((new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7));
const two = (n: number): number => Math.round(100 * n) / 100 || 0;
const tenth = (n: number): number => Math.round(10 * n) / 10;

type Row = Record<Attribute, number> & { player: string };
interface Note { player: string; day: string; condition: number | null; risk: Outlook['level'] | null; exact: number[] | null }

/** O registro de atributos que valia no dia; quem chegou depois é comparado com o primeiro que tem. */
async function valuesOn(tx: Tx, ids: readonly string[], day: string): Promise<Map<string, Row>> {
  const { rows } = await tx.query<Row>(
    `SELECT DISTINCT ON (player_id) player_id player, ${ATTRIBUTES.join(', ')} FROM players.attribute_history WHERE player_id = ANY($1::bigint[])
     ORDER BY player_id, (effective_on <= $2::date) DESC, CASE WHEN effective_on <= $2::date THEN effective_on END DESC, effective_on`, [ids, day]);
  return new Map(rows.map((r) => [r.player, r]));
}

export const trainingResults = (db: Db, userId: string, teamId: string) => snapshot(db, async (tx) => {
  const { team } = await readable(tx, userId, teamId, 'training.edit');
  const day = team.currentDay, ids = await squadOn(tx, team.id, day), people = await playersOn(tx, ids, day);
  const now = await valuesOn(tx, ids, day), state = (await squadState(tx, [team.id], day)).get(team.id)!;
  const condition = new Map(state.map((s) => [s.playerId, s.condition]));
  const risk = await risks(tx, state.filter((s) => !s.injured && s.condition !== null).map((s) => ({ player_id: s.playerId, condition: s.condition })), day);
  const notes = (await tx.query<Note>(
    'SELECT player_id player, day::text "day", condition, risk, exact::float8[] exact FROM squad.day_note WHERE team_id = $1 AND day >= $2::date - $3::int AND day < $2::date ORDER BY day', [team.id, day, PERIODS.month])).rows;
  const exact = await exactOn(tx, ids, day), drills = await drillsOn(tx, team.id, day);
  const plans = (await tx.query<{ weekStart: string; focus: Focus; intensity: number }>(
    'SELECT week_start::text "weekStart", focus, intensity FROM academy.training_plan WHERE team_id = $1 AND week_start <= $2::date ORDER BY week_start', [team.id, day])).rows;
  const usual = (await tx.query<{ player: string; day: string; minutes: number }>(
    'SELECT player_id player, counts_on::text "day", minutes FROM academy.match_minutes WHERE player_id = ANY($1::bigint[]) AND counts_on > $2::date - $3::int AND counts_on <= $2::date',
    [ids, day, PERIODS.month])).rows;

  // O que o treino levou para cada jogo: a conta usa os sete dias antes dele, os mesmos que o relógio do mundo usou.
  const trained = (await planDays(tx, [team.id], shift(day, -PERIODS.month - PREPARATION.days), day)).get(team.id) ?? [];
  const effect = (on: string) => {
    const week: DayPlan[] = trained.filter((d) => d.day >= shift(on, -PREPARATION.days) && d.day < on);
    return { ...preparation(week), condition: conditionCost(week) };
  };
  const games = (await tx.query<{ fixtureId: string; day: string; opponent: string }>(
    `SELECT f.id "fixtureId", d.world_day::text "day", c.name opponent FROM calendar.team_day d JOIN calendar.fixture f ON f.id = d.fixture_id
     JOIN matches.match m ON m.fixture_id = f.id AND m.status = 'completed' AND m.home_score IS NOT NULL
     JOIN clubs.team o ON o.id = CASE WHEN f.home_team_id = $1 THEN f.away_team_id ELSE f.home_team_id END JOIN clubs.club c ON c.id = o.club_id
     WHERE d.team_id = $1 AND d.world_day > $2::date - $3::int AND d.world_day < $2::date ORDER BY d.world_day`, [team.id, day, PERIODS.month])).rows;

  const period = async (days: number) => {
    const from = shift(day, -days), before = await valuesOn(tx, ids, from);
    // O retrato mais antigo de cada um dentro do período: num mundo novo há menos dias que o pedido.
    const first = new Map<string, Note>();
    for (const n of notes) if (n.day >= from && !first.has(n.player)) first.set(n.player, n);
    // O plano de cada semana que o período toca: o último marcado até a segunda-feira dela.
    const weeks: { weekStart: string; focus: Focus; intensity: number }[] = [];
    for (let week = monday(shift(from, 1)); week <= day; week = shift(week, 7)) {
      const set = plans.findLast((p) => p.weekStart <= week);
      weeks.push({ weekStart: week, focus: set?.focus ?? 'balanced', intensity: set?.intensity ?? 50 });
    }
    const players = people.map((p) => {
      const a = now.get(p.id), b = before.get(p.id), was = first.get(p.id), keeper = p.position === 'GK';
      const x = exact.get(p.id), y = was?.exact;
      // delta: pontos inteiros desde from. progress: quanto andou de fato desde o retrato mais antigo, em pontos, inclusive o que ainda não virou ponto.
      const changes = ATTRIBUTES.map((attribute, i) => ({ attribute, delta: a && b ? a[attribute] - b[attribute] : 0, progress: x && y ? two(x[i]! - y[i]!) : 0 }))
        .filter((c) => c.delta !== 0 || c.progress !== 0);
      const c = condition.get(p.id) ?? null, r = risk.get(p.id)?.level ?? null;
      return {
        playerId: p.id, name: p.name, position: p.position, age: p.age, changes,
        level: a && b ? { before: tenth(rating(b, keeper)), now: tenth(rating(a, keeper)) } : null,
        condition: was?.condition != null && c !== null ? { before: two(was.condition), now: two(c) } : null,
        risk: was?.risk && r ? { before: was.risk, now: r } : null,
        minutes: usual.reduce((sum, m) => sum + (m.player === p.id && m.day > from ? m.minutes : 0), 0),
        drill: (drills.get(p.id)?.drill && ATTRIBUTES.includes(drills.get(p.id)!.drill as Attribute) ? drills.get(p.id)!.drill as Attribute : null),
      };
    });
    const count = (test: (x: (typeof players)[number]) => boolean): number => players.filter(test).length;
    // O foco que mais semanas teve; no empate, o mais recente.
    const focus = weeks.map((w) => w.focus).reduceRight((best, f) => (weeks.filter((w) => w.focus === f).length > weeks.filter((w) => w.focus === best).length ? f : best), weeks.at(-1)!.focus);
    const moved = (x: (typeof players)[number], list: readonly Attribute[]): number => x.changes.reduce((sum, c) => sum + (list.includes(c.attribute) ? c.progress : 0), 0);
    const down = players.filter((x) => moved(x, FOCUSED[focus]) <= -NOTICED);
    const why = (x: (typeof players)[number]): (typeof WHY)[number] => x.age >= DECLINING_AGE ? 'age' : drills.has(x.playerId) ? 'drill' : x.minutes < (days > 7 ? 180 : 45) ? 'bench' : 'swing';
    return {
      from, since: notes.find((n) => n.day >= from)?.day ?? null, plans: weeks,
      matches: games.filter((g) => g.day >= from).map((g) => ({ ...g, ...effect(g.day) })),
      summary: {
        focus, players: players.length,
        improved: count((x) => !!x.level && x.level.now > x.level.before), declined: count((x) => !!x.level && x.level.now < x.level.before),
        focusImproved: count((x) => moved(x, FOCUSED[focus]) >= NOTICED), focusDeclined: down.length,
        // Treino individual: quantos têm um atributo escolhido e quantos o viram subir ou cair ao menos 0,1 no período. Falta e pênalti não são atributo.
        drilled: count((x) => !!x.drill), drillImproved: count((x) => !!x.drill && moved(x, [x.drill]) >= NOTICED), drillDeclined: count((x) => !!x.drill && moved(x, [x.drill]) <= -NOTICED),
        declinedWhy: Object.fromEntries(WHY.map((w) => [w, down.filter((x) => why(x) === w).length])) as Record<(typeof WHY)[number], number>,
        attributes: ATTRIBUTES.map((attribute) => ({
          attribute, up: count((x) => x.changes.some((c) => c.attribute === attribute && c.delta > 0)), down: count((x) => x.changes.some((c) => c.attribute === attribute && c.delta < 0)),
        })).filter((a) => a.up || a.down),
      },
      players: players.sort((x, y) => moved(y, FOCUSED[focus]) - moved(x, FOCUSED[focus]) || (x.name < y.name ? -1 : x.name > y.name ? 1 : 0)),
    };
  };
  return { teamId: team.id, currentDay: day, ready: effect(day), week: await period(PERIODS.week), month: await period(PERIODS.month) };
});
export type TrainingResults = Awaited<ReturnType<typeof trainingResults>>;
