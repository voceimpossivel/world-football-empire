import type { TestContext } from 'node:test';
import { createHash } from 'node:crypto';
import { advanceDay, type ClockOptions } from '../src/app/world/clock.ts';
import type { Db } from '../src/platform/db.ts';

const real = process.env['WFE_MATCH_RUNNER'];
/** Até o fim do teste, as partidas são do motor de mentira: placar derivado da semente, em milissegundos. */
/** cards: cartões de sobra, concentrados em poucos atletas, para haver suspensão em poucas rodadas. */
export function fakeEngine(t: TestContext, o: { cards?: boolean } = {}): void {
  t.after(() => { process.env['WFE_MATCH_RUNNER'] = real; delete process.env['WFE_FAKE_CARDS']; });
  if (o.cards) process.env['WFE_FAKE_CARDS'] = '1';
  process.env['WFE_MATCH_RUNNER'] = new URL('./fake-engine.mjs', import.meta.url).pathname;
}

export const today = async (db: Db, universeId: string): Promise<string> =>
  (await db.query<{ d: string }>('SELECT current_day::text d FROM world.universe WHERE id = $1', [universeId])).rows[0]!.d;
/** Anda até o dia pedido. Um erro 'queda' faz repetir o dia. */
export async function runTo(db: Db, id: string, day: string, o: (n: number) => ClockOptions = () => ({})): Promise<void> {
  for (let n = 0; (await today(db, id)) < day; n++) await advanceDay(db, id, o(n)).catch((e: Error) => { if (e.message !== 'queda') throw e; });
}

/** A história de um universo contada por nomes, sem nenhum id: bancos diferentes podem ser comparados. */
export async function story(db: Db, universeId: string): Promise<Record<string, string>> {
  const q: Record<string, string> = {
    jogos: `SELECT f.world_day, h.name, a.name, t.category, m.seed, m.home_score, m.away_score, m.final_hash,
        (SELECT string_agg(p.full_name, ',' ORDER BY l.side, l.roster_index) FROM matches.lineup l JOIN players.player p ON p.id = l.player_id WHERE l.match_id = m.id)
      FROM matches.match m JOIN calendar.fixture f ON f.id = m.fixture_id JOIN clubs.team t ON t.id = f.home_team_id JOIN clubs.club h ON h.id = t.club_id
      JOIN clubs.team s ON s.id = f.away_team_id JOIN clubs.club a ON a.id = s.club_id WHERE f.universe_id = $1`,
    treinadores: `SELECT c.name, s.name, s.style, s.reputation, s.content_origin FROM staff.coach s JOIN clubs.club c ON c.id = s.club_id WHERE s.universe_id = $1`,
    idolos: `SELECT c.name, c.region, c.founded_on, c.history, i.name, i.line, i.from_year, i.to_year, i.deceased, i.content_origin FROM staff.idol i JOIN clubs.club c ON c.id = i.club_id WHERE i.universe_id = $1`,
    cargos: `SELECT c.name club, p.idol_name, p.post, p.period::text, p.wage_cents_month, p.content_origin FROM staff.post_term p JOIN clubs.club c ON c.id = p.club_id WHERE p.universe_id = $1`,
    planos: `SELECT f.world_day, s.name, t.category, to_jsonb(p) - '{match_id,coach_id}'::text[] FROM staff.match_plan p JOIN staff.coach s ON s.id = p.coach_id JOIN matches.match m ON m.id = p.match_id JOIN calendar.fixture f ON f.id = m.fixture_id JOIN clubs.team t ON t.id = f.home_team_id WHERE s.universe_id = $1`,
    ordens: `SELECT f.world_day, c.name, t.category, x.side, x.seq, x.received_tick, x.type, x.a, x.b, x.only_when FROM matches.command x JOIN matches.match m ON m.id = x.match_id JOIN calendar.fixture f ON f.id = m.fixture_id JOIN clubs.team t ON t.id = f.home_team_id JOIN clubs.club c ON c.id = t.club_id WHERE f.universe_id = $1`,
    calendario: `SELECT f.world_day, h.name, a.name, t.category, f.round, f.slot, f.attempt FROM calendar.fixture f JOIN clubs.team t ON t.id = f.home_team_id JOIN clubs.club h ON h.id = t.club_id
      JOIN clubs.team s ON s.id = f.away_team_id JOIN clubs.club a ON a.id = s.club_id WHERE f.universe_id = $1`,
    atletas: `SELECT p.full_name, p.birth_date, to_jsonb(a) - 'player_id' FROM players.player p JOIN players.attribute_history a ON a.player_id = p.id WHERE p.universe_id = $1`,
    pessoas: `SELECT full_name, birth_date, height_cm, position, retired_on FROM players.player WHERE universe_id = $1`,
    condicao: `SELECT p.full_name, p.birth_date, c.fatigue, to_jsonb(g) - 'player_id' - 'universe_id' FROM players.player p JOIN academy.condition c ON c.player_id = p.id JOIN academy.progress g ON g.player_id = p.id WHERE p.universe_id = $1`,
    estimativas: `SELECT p.full_name, p.birth_date, c.name, e.estimated_on, e.low, e.high, e.confidence FROM academy.potential_estimate e JOIN players.player p ON p.id = e.player_id JOIN clubs.club c ON c.id = e.club_id WHERE p.universe_id = $1`,
    minutos: `SELECT p.full_name, p.birth_date, m.world_day, m.counts_on, m.minutes FROM players.player p JOIN academy.match_minutes m ON m.player_id = p.id WHERE p.universe_id = $1`,
    atuacoes: `SELECT p.full_name, p.birth_date, f.world_day, to_jsonb(s) - '{match_id,player_id}'::text[] FROM matches.player_stats s JOIN players.player p ON p.id = s.player_id JOIN matches.match m ON m.id = s.match_id JOIN calendar.fixture f ON f.id = m.fixture_id WHERE p.universe_id = $1`,
    lesoes: `SELECT p.full_name, p.birth_date, to_jsonb(i) - 'id' - 'universe_id' - 'player_id' - 'match_id', i.match_id IS NULL FROM medical.injury i JOIN players.player p ON p.id = i.player_id WHERE p.universe_id = $1`,
    elencos: `SELECT p.full_name, p.birth_date, c.name, t.category, s.period FROM academy.squad_member s JOIN players.player p ON p.id = s.player_id JOIN clubs.team t ON t.id = s.team_id JOIN clubs.club c ON c.id = t.club_id WHERE p.universe_id = $1`,
    contratos: `SELECT p.full_name, p.birth_date, c.name, k.period, k.wage_cents_month FROM contracts.contract k JOIN players.player p ON p.id = k.player_id JOIN clubs.club c ON c.id = k.club_id WHERE p.universe_id = $1`,
    decisoes: `SELECT p.full_name, p.birth_date, c.name, to_jsonb(d) - 'universe_id' - 'club_id' - 'player_id' FROM contracts.season_decision d JOIN players.player p ON p.id = d.player_id JOIN clubs.club c ON c.id = d.club_id WHERE d.universe_id = $1`,
    negociacoes: `SELECT p.full_name, p.birth_date, v.name, c.name, to_jsonb(n) - '{id,universe_id,player_id,seller_club_id,buyer_club_id}'::text[],
        (SELECT jsonb_agg(to_jsonb(m) - 'negotiation_id' ORDER BY seq) FROM transfers.move m WHERE m.negotiation_id = n.id),
        (SELECT to_jsonb(t) - '{negotiation_id,universe_id,player_id,from_club_id,to_club_id,sale_transaction_id,purchase_transaction_id}'::text[] FROM transfers.transfer t WHERE t.negotiation_id = n.id)
      FROM transfers.negotiation n JOIN players.player p ON p.id = n.player_id JOIN clubs.club v ON v.id = n.seller_club_id JOIN clubs.club c ON c.id = n.buyer_club_id WHERE n.universe_id = $1`,
    propostas: `SELECT p.full_name, p.birth_date, c.name, to_jsonb(o) - '{universe_id,club_id,player_id,contract_id}'::text[] FROM contracts.offer o JOIN players.player p ON p.id = o.player_id JOIN clubs.club c ON c.id = o.club_id WHERE o.universe_id = $1`,
    dispensas: `SELECT p.full_name, p.birth_date, c.name, to_jsonb(r) - '{universe_id,club_id,player_id,contract_id,transaction_id}'::text[] FROM contracts.release r JOIN players.player p ON p.id = r.player_id JOIN clubs.club c ON c.id = r.club_id WHERE r.universe_id = $1`,
    razao: `SELECT c.name, x.world_day, x.description, a.code, e.amount_cents FROM finance.entry e JOIN finance.transaction x ON x.id = e.transaction_id JOIN finance.account a ON a.id = e.account_id JOIN clubs.club c ON c.id = e.club_id WHERE c.universe_id = $1`,
    saldos: `SELECT c.name, a.code, a.balance_cents FROM finance.account a JOIN clubs.club c ON c.id = a.club_id WHERE c.universe_id = $1`,
    apertos: `SELECT c.name, d.since, d.until, d.peak_cents FROM finance.distress d JOIN clubs.club c ON c.id = d.club_id WHERE c.universe_id = $1`,
    acordos: `SELECT c.name, to_jsonb(r) - '{id,club_id,transaction_id}'::text[] FROM finance.recovery r JOIN clubs.club c ON c.id = r.club_id WHERE c.universe_id = $1`,
    reputacao: `SELECT c.name, c.reputation, to_jsonb(r) - '{universe_id,club_id}'::text[] FROM clubs.club c LEFT JOIN clubs.reputation_change r ON r.club_id = c.id WHERE c.universe_id = $1`,
    publico: `SELECT f.world_day, c.name, x.capacity, x.spectators FROM matches.attendance x JOIN matches.match m ON m.id = x.match_id JOIN calendar.fixture f ON f.id = m.fixture_id JOIN clubs.team t ON t.id = f.home_team_id JOIN clubs.club c ON c.id = t.club_id WHERE f.universe_id = $1`,
    estadios: `SELECT s.key, s.name, s.capacity, s.owner_name, s.city_people, s.plan, c.name, h.tenure FROM infrastructure.stadium s LEFT JOIN infrastructure.home h ON h.stadium_id = s.id LEFT JOIN clubs.club c ON c.id = h.club_id WHERE s.universe_id = $1`,
    mandos: `SELECT f.world_day, c.name, s.key, v.reason, v.rent_permille FROM infrastructure.venue v JOIN infrastructure.stadium s ON s.id = v.stadium_id JOIN calendar.fixture f ON f.id = v.fixture_id JOIN clubs.team t ON t.id = f.home_team_id JOIN clubs.club c ON c.id = t.club_id WHERE f.universe_id = $1`,
    shows: `SELECT s.key, x.kind, x.starts_on, x.nights, x.offered_on, x.fee_cents, x.answer, x.answered_on, c.name FROM infrastructure.show x JOIN infrastructure.stadium s ON s.id = x.stadium_id LEFT JOIN clubs.club c ON c.id = x.club_id WHERE x.universe_id = $1`,
    copas: `SELECT c.name, e.season, t.round, t.slot, h.name, a.name, w.name, t.decided_by FROM competitions.tie t JOIN competitions.edition e ON e.id = t.edition_id JOIN competitions.competition c ON c.id = e.competition_id
      JOIN clubs.team x ON x.id = t.home_team_id JOIN clubs.club h ON h.id = x.club_id LEFT JOIN clubs.team y ON y.id = t.away_team_id LEFT JOIN clubs.club a ON a.id = y.club_id
      LEFT JOIN clubs.team z ON z.id = t.winner_team_id LEFT JOIN clubs.club w ON w.id = z.club_id WHERE e.universe_id = $1`,
    inscritos: `SELECT c.name, e.season, e.state, e.draw_seed, n.seed, b.name FROM competitions.entry n JOIN competitions.edition e ON e.id = n.edition_id JOIN competitions.competition c ON c.id = e.competition_id JOIN clubs.team t ON t.id = n.team_id JOIN clubs.club b ON b.id = t.club_id WHERE e.universe_id = $1`,
    titulos: `SELECT c.name, e.season, s.position, s.points, s.outcome, b.name FROM competitions.final_standing s JOIN competitions.edition e ON e.id = s.edition_id JOIN competitions.competition c ON c.id = e.competition_id
      JOIN clubs.team t ON t.id = s.team_id JOIN clubs.club b ON b.id = t.club_id WHERE e.universe_id = $1`,
    noticias: `SELECT row_number() OVER (ORDER BY n.id), n.world_day, n.code, n.importance, n.category, n.params, c.name, o.name, p.full_name, p.birth_date, e.season, n.decision_season, f.world_day, n.negotiation_id IS NULL
      FROM press.news n JOIN clubs.club c ON c.id = n.club_id LEFT JOIN clubs.club o ON o.id = n.other_club_id LEFT JOIN players.player p ON p.id = n.player_id
      LEFT JOIN competitions.edition e ON e.id = n.edition_id LEFT JOIN matches.match m ON m.id = n.match_id LEFT JOIN calendar.fixture f ON f.id = m.fixture_id WHERE n.universe_id = $1`,
  };
  const out: Record<string, string> = {};
  for (const [k, sql] of Object.entries(q)) {
    const { rows } = await db.query<unknown[]>({ text: sql, values: [universeId], rowMode: 'array' } as never);
    const lines = rows.map((r) => JSON.stringify(r)).sort();
    out[k] = `${lines.length}:${createHash('sha256').update(lines.join('\n')).digest('hex').slice(0, 16)}`;
  }
  return out;
}
