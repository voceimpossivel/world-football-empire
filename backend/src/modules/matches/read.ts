import { FORMATIONS } from './preferred.ts';
import type { Db, Tx } from '../../platform/db.ts';
import { AppError } from '../../platform/errors.ts';
import { isWorldMember, rolesOf, seesUniverse } from '../permissions/contract.ts';

export type Score = { home: number; away: number } | null;
export interface MatchSummary { fixtureId: string; id: string; status: 'live' | 'completed' | 'void'; score: Score; /** Gols na disputa de pênaltis; nulo se não houve. */ penalties: Score; /** Só de partida com hora marcada para ser jogada ao vivo. */ kickoffAt: string | null }
type Side = 'home' | 'away';
interface ViewSide { teamId: string; clubId: string; name: string; shortName: string; colours: { main: string; second: string }; category: string; lineup: { rosterIndex: number; playerId: string; name: string; heightCm: number; /** Nota da súmula; nula antes do fim e para quem quase não jogou. */ rating: number | null }[]; /** Ordens com que a equipe começou; só do próprio lado, nulo quando valeu o padrão. */ orders: StartingOrders | null; /** Ordens que passaram a valer com o jogo andando; só do próprio lado. */ changes: ({ tick: number } & StartingOrders)[] }
export interface StartingOrders { formation: (typeof FORMATIONS)[number] | null; line: number | null; width: number | null; intensity: number | null }
export interface MatchView {
  id: string; fixtureId: string; day: string; status: MatchSummary['status']; score: Score; penalties: Score; kickoffAt: string | null; halfSeconds: number;
  /** Nulo em amistoso. */ editionId: string | null; finalTick: number | null; completedAt: string | null; home: ViewSide; away: ViewSide;
  events: { tick: number; type: string; side: Side | null; commandSeq: number | null; detail: string }[];
  /** Trocas que o motor aceitou, dos dois lados (são públicas): o motivo vem da ordem. tiredness: cansaço; score: placar aos 75; manager: a pessoa. */
  substitutions: { side: Side; tick: number; out: string | null; in: string | null; reason: 'tiredness' | 'score' | 'manager' }[];
}

const SCORE = `CASE WHEN m.home_score IS NOT NULL THEN json_build_object('home', m.home_score, 'away', m.away_score) END score,
  CASE WHEN m.home_penalties IS NOT NULL THEN json_build_object('home', m.home_penalties, 'away', m.away_penalties) END penalties`;

export async function matchesOfFixtures(db: Db | Tx, fixtureIds: string[]): Promise<MatchSummary[]> {
  const { rows } = await db.query<Omit<MatchSummary, 'kickoffAt'> & { kick: Date | null }>(
    `SELECT m.fixture_id "fixtureId", m.id, m.status, ${SCORE}, k.kickoff_at kick FROM matches.match m LEFT JOIN matches.kickoff k ON k.match_id = m.id WHERE m.fixture_id = ANY($1) ORDER BY m.fixture_id`, [fixtureIds]);
  return rows.map(({ kick, ...r }) => ({ ...r, kickoffAt: kick?.toISOString() ?? null }));
}

/** Para quem administra um dos dois clubes, e para os amigos do mesmo mundo, que veem só o que o estádio vê. */
export async function matchView(db: Db | Tx, matchId: string, viewerId: string): Promise<MatchView> {
  const side = (t: string, c: string) => `json_build_object('teamId', ${t}.id::text, 'clubId', ${c}.id::text, 'name', ${c}.name, 'shortName', ${c}.short_name, 'colours', json_build_object('main', ${c}.primary_color, 'second', ${c}.secondary_color), 'category', ${t}.category)`;
  const m = (await db.query<Omit<MatchView, 'events' | 'completedAt' | 'kickoffAt'> & { at: Date | null; kick: Date | null; universe: string }>(
    `SELECT m.id, m.fixture_id "fixtureId", f.edition_id "editionId", f.universe_id universe, f.world_day::text "day", m.status, ${SCORE}, m.half_seconds "halfSeconds", m.final_tick::int "finalTick", m.completed_at "at", k.kickoff_at kick,
       ${side('ht', 'hc')} home, ${side('at', 'ac')} away
     FROM matches.match m JOIN calendar.fixture f ON f.id = m.fixture_id LEFT JOIN matches.kickoff k ON k.match_id = m.id
     JOIN clubs.team ht ON ht.id = f.home_team_id JOIN clubs.club hc ON hc.id = ht.club_id
     JOIN clubs.team at ON at.id = f.away_team_id JOIN clubs.club ac ON ac.id = at.club_id WHERE m.id = $1`, [matchId])).rows[0];
  if (!m || !(await seesUniverse(db, viewerId, m.universe))) throw new AppError('match_not_found');
  const mine = new Set((await rolesOf(db, viewerId)).map((r) => r.clubId));
  const own = [m.home, m.away].flatMap((s, i) => (mine.has(s.clubId) ? [i] : []));
  if (!own.length && !(await isWorldMember(db, viewerId, m.universe))) throw new AppError('forbidden');
  const line = await db.query<{ side: 0 | 1; rosterIndex: number; playerId: string; name: string; heightCm: number; rating: number | null }>(
    `SELECT l.side, l.roster_index "rosterIndex", l.player_id "playerId", p.full_name name, p.height_cm "heightCm", s.rating::float8 rating
     FROM matches.lineup l JOIN players.player p ON p.id = l.player_id LEFT JOIN matches.player_stats s ON s.match_id = l.match_id AND s.player_id = l.player_id WHERE l.match_id = $1 ORDER BY l.side, l.roster_index`, [matchId]);
  // Ordem tática do adversário é segredo dele, mesmo depois do apito. O ordinal não sai daqui: os buracos contariam quantas houve.
  const events = await db.query<MatchView['events'][number]>(
    `SELECT tick::int, type, CASE side WHEN 0 THEN 'home' WHEN 1 THEN 'away' END side, nullif(command_seq, 0) "commandSeq", detail
     FROM matches.match_event WHERE match_id = $1
       AND type <> 'command_skipped' AND (side = ANY($2::smallint[]) OR (type NOT LIKE 'command\\_%' AND coalesce(command_seq, 0) = 0)) ORDER BY ordinal`, [matchId, own]);
  const { at, kick, universe: _, ...rest } = m;
  // Ordem anterior ao apito, sem condição: os tipos 0 a 3 são formação, linha, largura e intensidade, e a última de cada um vale.
  const opening = (await db.query<{ side: 0 | 1; type: number; a: number }>(
    `SELECT DISTINCT ON (c.side, c.type) c.side, c.type, c.a FROM matches.command c WHERE c.match_id = $1 AND c.side = ANY($2::smallint[]) AND c.received_tick = 0 AND c.only_when = 0 AND c.type < 4
       AND NOT EXISTS (SELECT 1 FROM matches.command_void v WHERE v.match_id = c.match_id AND v.side = c.side AND v.seq = c.seq) ORDER BY c.side, c.type, c.seq DESC`, [matchId, own])).rows;
  const orders = (s: 0 | 1): StartingOrders | null => {
    const of = new Map(opening.filter((o) => o.side === s).map((o) => [o.type, o.a]));
    return of.size ? { formation: of.has(0) ? FORMATIONS[of.get(0)!]! : null, line: of.get(1) ?? null, width: of.get(2) ?? null, intensity: of.get(3) ?? null } : null;
  };
  // As que o motor aceitou depois disso, inclusive as condicionais do treinador. Substituições já saem na súmula.
  const later = (await db.query<{ side: 0 | 1; tick: number; type: number; a: number }>(
    `SELECT e.side, e.tick::int tick, c.type, c.a FROM matches.match_event e JOIN matches.command c ON c.match_id = e.match_id AND c.side = e.side AND c.seq = e.command_seq
     WHERE e.match_id = $1 AND e.type = 'command_applied' AND e.side = ANY($2::smallint[]) AND c.type < 4 AND (c.received_tick > 0 OR c.only_when > 0) ORDER BY e.ordinal`, [matchId, own])).rows;
  const changes = (s: 0 | 1) => later.filter((o) => o.side === s).map((o) => ({ tick: o.tick, formation: o.type === 0 ? FORMATIONS[o.a]! : null, line: o.type === 1 ? o.a : null, width: o.type === 2 ? o.a : null, intensity: o.type === 3 ? o.a : null }));
  const lineup = (s: 0 | 1) => line.rows.filter((l) => l.side === s).map(({ side: _, ...l }) => l);
  const who = (s: 0 | 1, roster: number) => line.rows.find((l) => l.side === s && l.rosterIndex === roster)?.name ?? null;
  // Quem comanda a ordem: a pessoa (user_id), o treinador da IA (sem usuário) ou a comissão do clube de pessoa (helper). O placar é o que tem condição.
  const subs = (await db.query<{ side: 0 | 1; tick: number; out: number; in: number; reason: 'tiredness' | 'score' | 'manager' }>(
    `SELECT e.side, e.tick::int tick, c.a "out", c.b "in", CASE WHEN c.user_id IS NOT NULL AND NOT c.helper THEN 'manager' WHEN c.only_when > 0 THEN 'score' ELSE 'tiredness' END reason
     FROM matches.match_event e JOIN matches.command c ON c.match_id = e.match_id AND c.side = e.side AND c.seq = e.command_seq
     WHERE e.match_id = $1 AND e.type = 'command_applied' AND c.type = 4 ORDER BY e.ordinal`, [matchId])).rows;
  return { ...rest, completedAt: at?.toISOString() ?? null, kickoffAt: kick?.toISOString() ?? null, home: { ...m.home, lineup: lineup(0), orders: orders(0), changes: changes(0) }, away: { ...m.away, lineup: lineup(1), orders: orders(1), changes: changes(1) }, events: events.rows, substitutions: subs.map((r) => ({ side: r.side === 0 ? 'home' : 'away', tick: r.tick, out: who(r.side, r.out), in: who(r.side, r.in), reason: r.reason })) };
}

/** Partidas concluídas sem placar, por edição: existem enquanto o motor em uso não produz gols. */
export async function scorelessByEdition(db: Db | Tx, editionIds: readonly string[]): Promise<Map<string, number>> {
  const { rows } = await db.query<{ e: string; n: number }>(
    `SELECT f.edition_id e, count(*)::int n FROM calendar.fixture f JOIN matches.match m ON m.fixture_id = f.id
     WHERE f.edition_id = ANY($1) AND m.status = 'completed' AND m.home_score IS NULL GROUP BY 1`, [editionIds]);
  return new Map(rows.map((r) => [r.e, r.n]));
}
