import type { Tx } from '../../platform/db.ts';
import { AppError } from '../../platform/errors.ts';
import { publish } from '../../platform/events.ts';
import { clubOf, edition, finish, lockCalendar, saveStandings, type EditionRow } from './edition.ts';
import type { Draw, Game, GameResult } from './service.ts';
import { circles, finalTable, progress, roundsOf, shootout, sourceSize, stageSizes, type Entrant, type Opening, type Progress, type Regulation, type StageResult } from './tournament.ts';

/** Quem ocupa uma vaga. Região: estado, no Brasil; confederação, entre seleções. */
export interface Place { teamId: string; country: string; region?: string | null }
export interface NewStagedEdition {
  competitionId: string; season: string; ruleSetId: string; regulationId: string; drawSeed: bigint;
  /** Inscritos de cada caminho, do mais forte ao mais fraco. Caminho ausente é preenchido depois, por linkAward. */
  pools: Readonly<Record<string, readonly Place[]>>;
  /** Campeonato já em andamento quando o mundo nasce. */
  opening?: Opening;
}
export interface OpenedGames { editionId: string; games: Game[] }

/**
 * Mesmo nome e conteúdo devolve o regulamento existente. Conteúdo novo com uma versão já usada vira a próxima versão livre:
 * as edições antigas ficam com a regra delas, e um mundo criado antes de uma correção continua abrindo temporadas.
 */
export async function createRegulation(tx: Tx, reg: Regulation): Promise<string> {
  stageSizes(reg);
  const body = JSON.stringify(reg);
  for (;;) {
    const { rows } = await tx.query<{ id: string }>('SELECT id FROM competitions.regulation WHERE name = $1 AND body::text = $2 ORDER BY version LIMIT 1', [reg.name, body]);
    if (rows[0]) return rows[0].id;
    await tx.query(
      `INSERT INTO competitions.regulation (name, version, body)
       SELECT $1, v, $3 FROM generate_series($2::int, $2::int + (SELECT count(*)::int FROM competitions.regulation WHERE name = $1)) v
       WHERE NOT EXISTS (SELECT 1 FROM competitions.regulation WHERE name = $1 AND version = v) ORDER BY v LIMIT 1 ON CONFLICT (name, version) DO NOTHING`, [reg.name, reg.version, body]);
  }
}

const regulationOf = async (tx: Tx, id: string): Promise<Regulation> => (await tx.query<{ body: Regulation }>('SELECT body FROM competitions.regulation WHERE id = $1', [id])).rows[0]!.body;

/** Inscreve um caminho inteiro. A força vem da posição do caminho no regulamento e da ordem dentro dele. */
async function enter(tx: Tx, e: { id: string; universe_id: string; category: string }, reg: Regulation, pool: string, places: readonly Place[]): Promise<void> {
  const size = reg.pools[pool], known = await tx.query('SELECT 1 FROM clubs.team WHERE universe_id = $1 AND category = $2 AND id = ANY($3)', [e.universe_id, e.category, places.map((p) => p.teamId)]);
  if (size !== places.length || known.rowCount !== size) throw new AppError('invalid_request', [`pools.${pool}`]);
  let first = 0;
  for (const [k, n] of Object.entries(reg.pools)) { if (k === pool) break; first += n; }
  await tx.query(`INSERT INTO competitions.entry (edition_id, universe_id, category, pool, team_id, country, region, seed)
    SELECT $1, $2, $3, $4, x.t, x.c, x.r, $8::int + x.n FROM unnest($5::bigint[], $6::text[], $7::text[]) WITH ORDINALITY x(t, c, r, n)`,
    [e.id, e.universe_id, e.category, pool, places.map((p) => p.teamId), places.map((p) => p.country), places.map((p) => p.region ?? null), first]);
}

/** Cria a edição com os inscritos já conhecidos. Repetir com os mesmos dados devolve a edição existente. */
export async function createStagedEdition(tx: Tx, n: NewStagedEdition): Promise<{ editionId: string; created: boolean }> {
  const c = (await tx.query<{ universe_id: string; category: string; format: string }>('SELECT universe_id, category, format FROM competitions.competition WHERE id = $1', [n.competitionId])).rows[0];
  if (c?.format !== 'staged') throw new AppError('invalid_request', ['competitionId']);
  await lockCalendar(tx, c.universe_id);
  const reg = await regulationOf(tx, n.regulationId);
  const old = (await tx.query<{ id: string; same: boolean }>(
    `SELECT id, (rule_set_id, regulation_id, draw_seed) = ($3::bigint, $4::bigint, $5::bigint) same FROM competitions.edition WHERE competition_id = $1 AND season = $2`,
    [n.competitionId, n.season, n.ruleSetId, n.regulationId, String(n.drawSeed)])).rows[0];
  // Edição só anunciada, como em createEdition: recebe agora o regulamento, a semente e as inscrições.
  const blank = old && !old.same && (await tx.query('SELECT 1 FROM competitions.edition WHERE id = $1 AND regulation_id IS NULL AND draw_seed IS NULL AND rule_set_id = $2', [old.id, n.ruleSetId])).rowCount ? old.id : null;
  if (old && !blank) {
    const now = await entrants(tx, old.id);
    if (!old.same || Object.entries(n.pools).some(([p, l]) => now.filter((x) => x.pool === p).map((x) => x.teamId).join() !== l.map((x) => x.teamId).join())) throw new AppError('invalid_request', ['season']);
    return { editionId: old.id, created: false };
  }
  const { rows } = blank ? await tx.query<{ id: string }>('UPDATE competitions.edition SET regulation_id = $2, draw_seed = $3 WHERE id = $1 RETURNING id', [blank, n.regulationId, String(n.drawSeed)]) : await tx.query<{ id: string }>(
    `INSERT INTO competitions.edition (universe_id, competition_id, category, season, rule_set_id, regulation_id, draw_seed) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id`,
    [c.universe_id, n.competitionId, c.category, n.season, n.ruleSetId, n.regulationId, String(n.drawSeed)]);
  const editionId = rows[0]!.id;
  for (const [pool, places] of Object.entries(n.pools)) await enter(tx, { id: editionId, ...c }, reg, pool, places);
  if (n.opening) { checkOpening(reg, n.opening); await tx.query('UPDATE competitions.edition SET opening = $2 WHERE id = $1', [editionId, JSON.stringify(n.opening)]); }
  return { editionId, created: true };
}

/** O que já foi jogado e o que falta têm de somar todos os turnos, com cada par se enfrentando o número certo de vezes e o mando dividido; na fase com potes, as rodadas dela para cada clube, sem rival repetido. Sem placares anteriores, vale também um turno só. */
function checkOpening(reg: Regulation, o: Opening): void {
  const first = reg.stages[0]!, n = stageSizes(reg).get(first.key)!, pots = first.kind === 'groups' && first.meet === 'pots', all = [...o.played.map(([h, a]) => `${h}/${a}`), ...o.rounds.flat().map(([h, a]) => `${h}/${a}`)];
  const inside = [...o.played.flatMap(([h, a]) => [h, a]), ...o.rounds.flat(2)].every((s) => Number.isInteger(s) && s >= 1 && s <= n);
  const pairs = new Set([...(pots ? o.played : []), ...o.rounds.flat()].map(([h, a]) => `${Math.min(h, a)}/${Math.max(h, a)}`)).size, each = pots ? roundsOf(first, n) : 0, count = new Map<number, number>();
  for (const s of [...o.played.flatMap(([h, a]) => [h, a]), ...o.rounds.flat(2)]) count.set(s, (count.get(s) ?? 0) + 1);
  const groups = first.kind === 'groups' ? first.groups : 1, size = n / groups, turn = groups * size * (size - 1) / 2, met = circles([...o.played, ...o.rounds.flat()]), sized = met.length === groups && met.every((l) => l.length === size);
  const legs = first.kind === 'groups' ? first.legs : 0, hosted = new Map<string, number>(), meetings = new Map<string, number>();
  for (const g of all) { const [h, a] = g.split('/').map(Number) as [number, number], k = `${Math.min(h, a)}/${Math.max(h, a)}`; hosted.set(g, (hosted.get(g) ?? 0) + 1); meetings.set(k, (meetings.get(k) ?? 0) + 1); }
  const whole = pots ? pairs === all.length && count.size === n && [...count.values()].every((c) => c === each) : (sized && all.length === turn * legs && [...meetings.values()].every((c) => c === legs) && [...hosted.values()].every((c) => c <= Math.ceil(legs / 2))) || (!o.played.length && sized && all.length === turn && pairs === all.length);
  if (first.kind !== 'groups' || (!pots && (legs < 1 || first.meet)) || first.rounds || !inside || !whole || (pots && new Set(all).size !== all.length)
    || o.rounds.some((r) => !r.length || new Set(r.flat()).size !== r.length * 2)) throw new AppError('invalid_request', ['opening']);
}

/** A vaga decidida em uma edição preenche um caminho de outra. Precisa ser ligada antes de ser decidida. */
export async function linkAward(tx: Tx, fromEditionId: string, award: string, toEditionId: string, pool: string): Promise<void> {
  const [from, to] = [await edition(tx, fromEditionId, true), await edition(tx, toEditionId, true)];
  if (from.regulation_id === null || to.regulation_id === null || from.universe_id !== to.universe_id || from.category !== to.category) throw new AppError('invalid_request', ['editionId']);
  const [a, b] = [await regulationOf(tx, from.regulation_id), await regulationOf(tx, to.regulation_id)];
  const sizes = stageSizes(a), given = a.awards?.[award];
  const count = given?.reduce((t, x) => t + sourceSize(a, sizes, x), 0);
  const decided = (await tx.query('SELECT 1 FROM competitions.award WHERE (edition_id, award) = ($1,$2)', [from.id, award])).rowCount;
  if (count === undefined || count !== b.pools[pool] || decided) throw new AppError('invalid_request', ['award', 'pool']);
  await tx.query('INSERT INTO competitions.feed VALUES ($1,$2,$3,$4)', [from.id, award, to.id, pool]);
}

const entrants = async (tx: Tx, editionId: string): Promise<Entrant[]> =>
  (await tx.query<Entrant>('SELECT team_id "teamId", pool, seed, country, region FROM competitions.entry WHERE edition_id = $1 ORDER BY seed', [editionId])).rows;

interface State { regulation: Regulation; entrants: Entrant[]; results: StageResult[]; seed: bigint; opening: Opening | null }
async function load(tx: Tx, e: EditionRow): Promise<State> {
  if (e.regulation_id === null) throw new AppError('invalid_request', ['editionId']);
  const { rows } = await tx.query<Omit<StageResult, 'penalties'> & { hp: number | null; ap: number | null }>(
    `SELECT round, slot, attempt leg, home_score "homeScore", away_score "awayScore", home_penalties hp, away_penalties ap FROM competitions.result WHERE edition_id = $1 ORDER BY round, slot, attempt`, [e.id]);
  return {
    regulation: await regulationOf(tx, e.regulation_id), entrants: await entrants(tx, e.id), seed: BigInt(e.draw_seed!),
    opening: (await tx.query<{ o: Opening | null }>('SELECT opening o FROM competitions.edition WHERE id = $1', [e.id])).rows[0]!.o,
    results: rows.map(({ hp, ap, ...r }) => (hp === null ? r : { ...r, penalties: [hp, ap!] as const })),
  };
}
const run = (s: State): Progress => progress(s.regulation, s.entrants, s.seed, s.results, s.opening);

/** Rodadas da primeira fase que já tinham passado quando o mundo começou, em campeonato pego no meio. Zero nos outros. */
export async function roundsBefore(tx: Tx, editionId: string): Promise<number> {
  const { rows: [e] } = await tx.query<{ regulation: string; opening: Opening; clubs: number }>(
    'SELECT regulation_id regulation, opening, (SELECT count(*)::int FROM competitions.entry n WHERE n.edition_id = e.id) clubs FROM competitions.edition e WHERE id = $1 AND opening IS NOT NULL AND regulation_id IS NOT NULL', [editionId]);
  if (!e) return 0;
  const first = (await regulationOf(tx, e.regulation)).stages[0]!;
  return Math.max(0, roundsOf(first, e.clubs) - e.opening.rounds.length);
}

/** Grupos, confrontos e vagas até agora, refeitos a partir dos resultados. */
export async function stagedProgress(tx: Tx, editionId: string): Promise<Progress & { regulation: Regulation; opening: Opening | null }> {
  const s = await load(tx, await edition(tx, editionId));
  return { ...run(s), regulation: s.regulation, opening: s.opening };
}

/** Torneio que já vinha sendo disputado quando o mundo começou e entra nas fases que faltavam: está em andamento antes do primeiro jogo aqui. */
export async function markUnderway(tx: Tx, editionId: string): Promise<void> {
  await tx.query(`UPDATE competitions.edition SET state = 'running' WHERE id = $1 AND state = 'scheduled'`, [editionId]);
}

/** Os jogos que o torneio tem agora e não tinha antes. Fase paralela que abre depois entra no meio da lista. */
const toGames = (p: Progress, before: Progress | null): Game[] => {
  const known = new Set(before?.games.map((g) => `${g.round}/${g.slot}/${g.leg}`));
  return p.games.filter((g) => !known.has(`${g.round}/${g.slot}/${g.leg}`)).map((g) => ({ round: g.round, slot: g.slot, attempt: g.leg, homeTeamId: g.homeTeamId, awayTeamId: g.awayTeamId, stage: g.stage }));
};

/** Sorteia o que já dá para sortear. Fases que esperam vaga de outro torneio ficam para depois. */
export async function openStaged(tx: Tx, e: EditionRow): Promise<Draw> {
  const s = await load(tx, e), sizes = stageSizes(s.regulation);
  // Campeonato que entra com jogos já disputados está em andamento desde o primeiro dia.
  await tx.query(`UPDATE competitions.edition SET entrants = $2, state = CASE WHEN $3 THEN 'running' ELSE state END WHERE id = $1`, [e.id, Object.values(s.regulation.pools).reduce((a, b) => a + b, 0), !!s.opening?.played.length]);
  const p = run(s);
  await saveTies(tx, e.id, p);
  return { format: 'staged', rounds: s.regulation.stages.reduce((t, x, i) => t + roundsOf(x, sizes.get(x.key)!, i ? null : s.opening), 0), games: toGames(p, null) };
}

/** Grava um resultado e tudo o que ele decide: confronto, fase seguinte, vagas em outros torneios e campeão. */
export async function recordStaged(tx: Tx, e: EditionRow, r: GameResult): Promise<OpenedGames[]> {
  const s = await load(tx, e), before = run(s);
  const game = before.games.find((g) => g.round === r.round && g.slot === r.slot && g.leg === r.attempt);
  // Jogo posto à mão, que o torneio não sorteou: não conta.
  if (!game || game.homeTeamId !== r.homeTeamId || game.awayTeamId !== r.awayTeamId) return [];
  const result: StageResult = { round: r.round, slot: r.slot, leg: r.attempt, homeScore: r.homeScore, awayScore: r.awayScore };
  let after = run({ ...s, results: [...s.results, result] });
  // Empate que o regulamento leva aos pênaltis: vale a disputa que o motor jogou; sem ela, um sorteio.
  const tied = after.shootouts.find((x) => x.round === r.round && x.slot === r.slot);
  if (tied) {
    // O jogo decisivo pode chegar antes da ida, se ela foi adiada: a disputa pertence sempre ao último jogo do confronto.
    if (tied.leg !== r.attempt) throw new Error(`edition ${e.id}: second leg ${r.round}/${r.slot} completed before the first`);
    result.penalties = r.penalties ?? shootout(s.seed, r.round, r.slot);
    after = run({ ...s, results: [...s.results, result] });
  }
  await tx.query(`INSERT INTO competitions.result (edition_id, round, slot, attempt, home_team_id, away_team_id, home_score, away_score, stage, home_penalties, away_penalties)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`, [e.id, r.round, r.slot, r.attempt, r.homeTeamId, r.awayTeamId, r.homeScore, r.awayScore, game.stage, result.penalties?.[0] ?? null, result.penalties?.[1] ?? null]);
  return settle(tx, e, before, after);
}

/** Leva ao banco a diferença entre dois momentos do torneio. */
async function settle(tx: Tx, e: EditionRow, before: Progress, after: Progress): Promise<OpenedGames[]> {
  await saveTies(tx, e.id, after);
  const games = toGames(after, before), out: OpenedGames[] = games.length ? [{ editionId: e.id, games }] : [];
  for (const [award, teams] of Object.entries(after.awards)) if (!(award in before.awards)) {
    await tx.query('INSERT INTO competitions.award (edition_id, award, place, team_id) SELECT $1, $2, n, t FROM unnest($3::bigint[]) WITH ORDINALITY x(t, n)', [e.id, award, teams]);
    for (const teamId of teams) await publish(tx, {
      type: 'competitions.place_awarded', version: 1, source: 'competitions', universeId: e.universe_id, dedupeKey: `place-awarded:${e.id}:${award}:${teamId}`,
      data: { editionId: e.id, competitionId: e.competition_id, season: e.season, award, teamId, clubId: await clubOf(tx, teamId) },
    });
    const to = (await tx.query<{ id: string; pool: string }>('SELECT to_edition_id id, pool FROM competitions.feed WHERE (edition_id, award) = ($1,$2)', [e.id, award])).rows[0];
    if (to) out.push(...(await receive(tx, to.id, to.pool, teams, e.id)));
  }
  if (after.finished) {
    if (e.tier !== null) await saveStandings(tx, e, finalTable(after, (await load(tx, e)).regulation));
    await finish(tx, e, after.championTeamId);
  }
  return out;
}

async function receive(tx: Tx, editionId: string, pool: string, teams: readonly string[], from: string): Promise<OpenedGames[]> {
  const e = await edition(tx, editionId, true), places = new Map((await entrants(tx, from)).map((x) => [x.teamId, x]));
  const old = await load(tx, e), before = e.entrants === null ? null : run(old);
  await enter(tx, e, old.regulation, pool, teams.map((t) => places.get(t)!));
  // Ainda não sorteada: os inscritos entram no sorteio normalmente.
  return before ? settle(tx, e, before, run(await load(tx, e))) : [];
}

async function saveTies(tx: Tx, editionId: string, p: Progress): Promise<void> {
  const { rows } = await tx.query<{ round: number; slot: number; w: string | null }>('SELECT round, slot, winner_team_id w FROM competitions.tie WHERE edition_id = $1', [editionId]);
  const known = new Map(rows.map((r) => [`${r.round}/${r.slot}`, r.w]));
  for (const s of p.stages) for (const t of s.ties) {
    const k = `${s.firstRound}/${t.slot}`;
    if (!known.has(k)) await tx.query('INSERT INTO competitions.tie VALUES ($1,$2,$3,$4,$5,$6,$7)', [editionId, s.firstRound, t.slot, t.homeTeamId, t.awayTeamId, t.winnerTeamId, t.decidedBy]);
    else if (known.get(k) === null && t.winnerTeamId) await tx.query('UPDATE competitions.tie SET winner_team_id = $4, decided_by = $5 WHERE (edition_id, round, slot) = ($1,$2,$3)', [editionId, s.firstRound, t.slot, t.winnerTeamId, t.decidedBy]);
  }
}
