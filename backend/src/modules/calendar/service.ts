import { inTx, type Db, type Tx } from '../../platform/db.ts';
import { AppError } from '../../platform/errors.ts';
import type { StoredEvent } from '../../platform/events.ts';
import { createNextSeason, datesOf, drawEdition, lockCalendar, recordResult, stageSizes, stagedProgress, type Game, type NextSeason } from '../competitions/contract.ts';
import { nearestFree, placeRounds, toDay, toIso } from './dates.ts';
import { PENDING_FRIENDLY, yieldFriendlies } from './friendlies.ts';

export interface Window {
  /** Dias do mundo, AAAA-MM-DD, inclusive. */
  from: string; to: string;
  /** Diferença mínima, em dias, entre dois jogos da mesma equipe. Padrão 3. */
  minRestDays?: number;
  /** Obrigatório em torneio com fases: o dia ideal de cada data de cada fase, em ordem. */
  stages?: Readonly<Record<string, readonly string[]>>;
}

/**
 * Fecha as inscrições, sorteia e marca os jogos na janela: a liga inteira, ou a primeira fase da copa.
 * Tudo na transação do chamador. Repetir não tem efeito.
 */
export async function scheduleEdition(tx: Tx, editionId: string, w: Window): Promise<{ scheduled: number }> {
  const rest = w.minRestDays ?? 3;
  const e = (await tx.query<{ universe_id: string }>('SELECT universe_id FROM competitions.edition WHERE id = $1', [editionId])).rows[0];
  if (!e) throw new AppError('invalid_request', ['editionId']);
  await lockCalendar(tx, e.universe_id);
  if ((await tx.query('SELECT 1 FROM calendar.edition_window WHERE edition_id = $1', [editionId])).rowCount) return { scheduled: 0 };
  const [first, last] = [toDay(w.from), toDay(w.to)];
  if (!(first <= last) || first < await today(tx, e.universe_id)) throw new AppError('invalid_request', ['from', 'to']);
  if (!Number.isInteger(rest) || rest < 1 || rest > 30) throw new AppError('invalid_request', ['minRestDays']);

  const draw = await drawEdition(tx, editionId);
  await tx.query('INSERT INTO calendar.edition_window VALUES ($1,$2,$3,$4,$5)', [editionId, w.from, w.to, rest, draw.rounds]);
  if (draw.format === 'staged') { await saveStageDays(tx, editionId, w, last); return { scheduled: await placeStaged(tx, e.universe_id, editionId, draw.games, first) }; }
  // Liga usa a janela de ponta a ponta. Copa deixa um intervalo depois de cada fase, inclusive da final, para desempates.
  const step = (last - first) / (draw.format === 'league' ? Math.max(draw.rounds - 1, 1) : draw.rounds);
  await place(tx, e.universe_id, editionId, draw.format === 'league' ? 'league' : 'knockout', draw.games, { first, last, rest, target: (r) => first + Math.floor((r - 1) * step) });
  return { scheduled: draw.games.length };
}

const today = async (tx: Tx, universeId: string): Promise<number> =>
  toDay((await tx.query<{ d: string }>('SELECT current_day::text d FROM world.universe WHERE id = $1', [universeId])).rows[0]!.d);

async function saveStageDays(tx: Tx, editionId: string, w: Window, last: number): Promise<void> {
  const { regulation, opening } = await stagedProgress(tx, editionId), sizes = stageSizes(regulation), given = w.stages ?? {};
  let before = toDay(w.from) - 1;
  if (Object.keys(given).length !== regulation.stages.length) throw new AppError('invalid_request', ['stages']);
  for (const [i, s] of regulation.stages.entries()) {
    const days = given[s.key]?.map(toDay);
    // Datas em ordem crescente dentro da fase, e cada fase depois da anterior de que ela depende.
    if (days?.length !== datesOf(s, sizes.get(s.key)!, i ? null : opening) || days.some((d, j) => !(d > (j ? days[j - 1]! : before - 1)) || d > last)) throw new AppError('invalid_request', ['stages']);
    if (!s.beside && days.length) before = days[0]!;
    // Fase já toda disputada quando o mundo começa não tem data nenhuma a marcar.
    if (days.length) await tx.query('INSERT INTO calendar.stage_days VALUES ($1,$2,$3)', [editionId, s.key, given[s.key]]);
  }
}

/** Marca jogos de torneio com fases perto do dia previsto no regulamento da edição; nunca antes de `earliest`. */
async function placeStaged(tx: Tx, universeId: string, editionId: string, games: readonly Game[], earliest: number): Promise<number> {
  const { rows } = await tx.query<{ stage: string; days: string[]; rest: number }>(
    'SELECT s.stage, s.days::text[] days, w.min_rest_days rest FROM calendar.stage_days s JOIN calendar.edition_window w USING (edition_id) WHERE edition_id = $1', [editionId]);
  for (const stage of new Set(games.map((g) => g.stage!))) {
    const list = games.filter((g) => g.stage === stage), { days: iso, rest } = rows.find((r) => r.stage === stage)!, days = iso.map(toDay);
    const start = Math.min(...list.map((g) => g.round)), knockout = list.every((g) => g.round === start);
    const target = (r: number, attempt: number): number => days[knockout ? attempt - 1 : r - start]!;
    await postponeLeague(tx, universeId, editionId, knockout, list.map((g) => ({ teams: [g.homeTeamId, g.awayTeamId], day: Math.max(earliest, target(g.round, g.attempt)) })), rest);
    await place(tx, universeId, editionId, knockout && days.length <= 2 ? 'knockout' : 'league', list, {
      first: earliest, last: Math.max(earliest, days.at(-1)!) + 6, rest, mayOverflow: true, drift: 1, postpone: !knockout, target,
    });
  }
  return games.length;
}

interface Placing { first: number; last: number; rest: number; target: (round: number, attempt: number) => number; mayOverflow?: boolean; drift?: number; postpone?: boolean }

/**
 * Copa nacional e torneio continental têm preferência: o jogo da liga ou da primeira fase do estadual que cairia junto é adiado, como fazem as
 * federações. O mata-mata do estadual só tem preferência sobre a liga. Só muda jogo depois de hoje (a partida só é criada no próprio dia).
 * O jogo vai para o primeiro dia livre depois do seu; sem nenhum até o fim da liga, ou até três dias depois da última data da fase do estadual, é antecipado.
 * Sem data livre, fica onde está, e a copa procura outro dia.
 */
async function postponeLeague(tx: Tx, universeId: string, editionId: string, knockout: boolean, games: readonly { teams: readonly string[]; day: number }[], rest: number): Promise<void> {
  const c = (await tx.query<{ tier: number | null; region: string | null }>(
    'SELECT c.tier, c.region FROM competitions.edition e JOIN competitions.competition c ON c.id = e.competition_id WHERE e.id = $1', [editionId])).rows[0]!;
  if (c.tier !== null || (c.region !== null && !knockout)) return;
  const now = await today(tx, universeId);
  interface Booked { id: string; day: number; last: number | null; rest: number; national: boolean; teams: string[] }
  const agenda = async (teams: readonly string[]): Promise<Booked[]> => (await tx.query<{ id: string; day: string; last: string | null; rest: number | null; national: boolean; teams: string[] }>(
    `SELECT f.id, f.world_day::text "day", w.min_rest_days rest, coalesce(c.tier IS NOT NULL, false) "national", ARRAY[f.home_team_id, f.away_team_id]::text[] teams,
       (CASE WHEN f.phase <> 'league' OR f.world_day <= $2::date THEN NULL WHEN c.tier IS NOT NULL THEN w.last_day WHEN c.region IS NOT NULL AND $3 THEN d.days[cardinality(d.days)] + 3 END)::text "last"
     FROM calendar.fixture f LEFT JOIN calendar.edition_window w ON w.edition_id = f.edition_id LEFT JOIN calendar.stage_days d ON d.edition_id = f.edition_id AND d.stage = f.stage
     LEFT JOIN competitions.edition e ON e.id = f.edition_id LEFT JOIN competitions.competition c ON c.id = e.competition_id
     WHERE f.id IN (SELECT fixture_id FROM calendar.team_day WHERE team_id = ANY($1::bigint[]) AND world_day > $2::date - 30) AND NOT (${PENDING_FRIENDLY}) ORDER BY f.world_day, f.id`, [teams, toIso(now), c.region === null])).rows
    .map((f) => ({ ...f, day: toDay(f.day), last: f.last === null ? null : toDay(f.last), rest: f.rest ?? rest }));
  // O dia de cada jogo da copa contando só com o que não pode mudar.
  const wanted = new Map<string, number[]>(), far = (d: number, days: readonly number[], gap: number): boolean => days.every((b) => Math.abs(b - d) >= gap);
  for (const g of [...games].sort((a, b) => a.day - b.day)) {
    const fixed = [...(await agenda(g.teams)).filter((f) => f.last === null).map((f) => f.day), ...g.teams.flatMap((t) => wanted.get(t) ?? [])];
    let day = g.day;
    while (!far(day, fixed, rest)) day++;
    for (const t of g.teams) wanted.set(t, [...(wanted.get(t) ?? []), day]);
  }
  for (const [team, days] of wanted) for (const f of await agenda([team])) {
    if (f.last === null || far(f.day, days, rest)) continue;
    const taken = [...(await agenda(f.teams)).filter((o) => o.id !== f.id).map((o) => o.day), ...f.teams.flatMap((t) => wanted.get(t) ?? [])];
    const to = nearestFree(f.day, now + 1, f.last, (d) => far(d, taken, Math.max(rest, f.rest)));
    if (to === null) continue;
    await yieldFriendlies(tx, [{ teams: f.teams, day: toIso(to) }], rest);
    await tx.query('UPDATE calendar.fixture SET world_day = $2 WHERE id = $1', [f.id, toIso(to)]);
  }
}

async function place(tx: Tx, universeId: string, editionId: string, phase: 'league' | 'knockout', games: Game[], p: Placing): Promise<void> {
  // Ida e volta são duas datas da mesma rodada.
  const dates = [...new Set(games.map((g) => g.round * 2 + g.attempt - 1))].sort((a, b) => a - b);
  const byRound = dates.map((d) => games.filter((g) => g.round * 2 + g.attempt - 1 === d));
  const teams = [...new Set(games.flatMap((g) => [g.homeTeamId, g.awayTeamId]))];
  const { rows } = await tx.query<{ team_id: string; d: string }>(`SELECT d.team_id, d.world_day::text d FROM calendar.team_day d JOIN calendar.fixture f ON f.id = d.fixture_id WHERE d.team_id = ANY($1) AND NOT (${PENDING_FRIENDLY}) ORDER BY d.team_id, d.world_day`, [teams]);
  const busy = new Map<string, number[]>();
  for (const r of rows) busy.set(r.team_id, [...(busy.get(r.team_id) ?? []), toDay(r.d)]);
  const slate = { rounds: byRound.map((g) => g.map((x) => [x.homeTeamId, x.awayTeamId] as const)), busy, first: p.first, rest: p.rest, targets: dates.map((d) => p.target(d >> 1, (d & 1) + 1)), ...(p.drift === undefined ? {} : { drift: p.drift }), ...(p.postpone ? { postpone: true } : {}) };
  let days = placeRounds({ ...slate, last: p.last });
  // Fase seguinte ou desempate de uma copa em andamento não pode ficar sem data: passa do fim da janela se preciso.
  if (!days && p.mayOverflow) days = placeRounds({ ...slate, last: Math.max(p.first, p.last) + 400 });
  if (!days) throw new AppError('invalid_request', ['from', 'to', 'minRestDays']);
  const flat = byRound.flat(), dayOf = days.flat().map(toIso);
  // Amistoso marcado por clube que ficou perto de jogo oficial novo é desmarcado.
  await yieldFriendlies(tx, flat.map((g, i) => ({ teams: [g.homeTeamId, g.awayTeamId], day: dayOf[i]! })), p.rest);
  await tx.query(
    `INSERT INTO calendar.fixture (universe_id, edition_id, category, phase, round, slot, attempt, home_team_id, away_team_id, world_day, stage)
     SELECT $1, $2, e.category, $3, x.* FROM competitions.edition e, unnest($4::int[], $5::int[], $6::int[], $7::bigint[], $8::bigint[], $9::date[], $10::text[]) x WHERE e.id = $2`,
    [universeId, editionId, phase, flat.map((g) => g.round), flat.map((g) => g.slot), flat.map((g) => g.attempt), flat.map((g) => g.homeTeamId), flat.map((g) => g.awayTeamId), dayOf, flat.map((g) => g.stage ?? null)]);
}

/**
 * Consumidor de matches.match_completed. Só o calendário sabe de que jogo é a partida, e ele pode chamar competitions;
 * o contrário criaria um ciclo. Resultado, avanço e novos jogos ficam na mesma transação do evento.
 */
export async function onMatchCompleted(tx: Tx, e: StoredEvent): Promise<void> {
  const score = e.data['score'] as [number, number] | null | undefined;
  const penalties = e.data['penalties'] as [number, number] | undefined;
  if (!score) return; // o motor não produziu placar: a partida não conta
  const f = (await tx.query<{ universe_id: string; edition_id: string } & Game>(
    `SELECT universe_id, edition_id, round, slot, attempt, home_team_id "homeTeamId", away_team_id "awayTeamId", stage
     FROM calendar.fixture WHERE id = $1 AND edition_id IS NOT NULL`, [e.data['fixtureId']])).rows[0];
  if (!f) return; // amistoso
  await lockCalendar(tx, f.universe_id);
  const { round, slot, attempt, homeTeamId, awayTeamId } = f;
  const opened = await recordResult(tx, { editionId: f.edition_id, round, slot, attempt, homeTeamId, awayTeamId, homeScore: score[0], awayScore: score[1], ...(penalties ? { penalties } : {}) });
  if (f.stage !== null) {
    for (const o of opened) {
      // Depois de hoje e do último jogo já disputado; a vaga que veio de outro torneio pode estar esperando há meses.
      const day = Math.max(await today(tx, f.universe_id), toDay((await tx.query<{ d: string }>('SELECT world_day::text d FROM calendar.fixture WHERE id = $1', [e.data['fixtureId']])).rows[0]!.d));
      await placeStaged(tx, f.universe_id, o.editionId, o.games, day + 1);
    }
    return;
  }
  const games = opened[0]?.games;
  if (!games) return;
  const replay = games[0]!.attempt === 2;

  const w = (await tx.query<{ first: string; last: string; rest: number; rounds: number; played: string }>(
    `SELECT first_day::text "first", last_day::text "last", min_rest_days rest, rounds, (SELECT max(world_day)::text FROM calendar.fixture WHERE edition_id = $1 AND round = $2 AND ($3::int IS NULL OR slot = $3)) played
     FROM calendar.edition_window WHERE edition_id = $1`, [f.edition_id, round, replay ? slot : null])).rows[0]!;
  const [first, last] = [toDay(w.first), toDay(w.last)];
  // Nunca no passado nem no dia já em curso; desempate só depois do jogo original, e fase nova só depois da anterior.
  const earliest = Math.max(await today(tx, f.universe_id), toDay(w.played)) + 1;
  await place(tx, f.universe_id, f.edition_id, 'knockout', games, {
    first: earliest, last, rest: w.rest, mayOverflow: true,
    target: (r) => (replay ? earliest : first + Math.floor((r - 1) * (last - first) / w.rounds)),
  });
}

/** Cria e marca a temporada seguinte de um país e categoria, na transação do chamador. Repetir não tem efeito. */
export async function openNextSeason(tx: Tx, n: NextSeason & Window): Promise<{ editionId: string; created: boolean }[]> {
  const editions = await createNextSeason(tx, n);
  for (const e of editions) await scheduleEdition(tx, e.editionId, n);
  return editions;
}
export const startNextSeason = (db: Db, n: NextSeason & Window): Promise<{ editionId: string; created: boolean }[]> => inTx(db, (tx) => openNextSeason(tx, n));
