// O que aparece para um clube e pede a atenção de quem manda nele. O avanço à mão para quando surge algo novo, e a volta conta o que surgiu.
import { inTx, type Db, type Tx } from '../platform/db.ts';
import { haltWorld, lockWorld, setWatch, watchOf } from '../modules/permissions/contract.ts';
import { paceOf, universesNamed, type UniverseClock } from '../modules/world/contract.ts';

export const HAPPENINGS = ['offer', 'counter', 'stake', 'loan', 'approach', 'raise', 'wants_out', 'quarrel', 'injury', 'contract', 'window', 'result'] as const;
export interface Happening { key: string; kind: (typeof HAPPENINGS)[number]; day: string; clubId: string; playerId: string | null }

/** Quanto para trás se olha: o bastante para a mesma coisa ter a mesma chave na saída e na chegada. */
const BACK = 14;
/** Contrato que acaba em tantos dias, e janela que fecha em tantos, já pedem decisão. */
const CONTRACT_DAYS = 30, WINDOW_DAYS = 3;

export async function happenings(db: Db | Tx, universeId: string, clubIds: string[], from: string, halting = false): Promise<Happening[]> {
  return (await db.query<Happening>(
    `WITH u AS (SELECT current_day today, $3::date - ${BACK} since FROM world.universe WHERE id = $1), c AS (SELECT unnest($2::bigint[]) club_id)
     SELECT key, kind, day::text "day", club_id "clubId", player_id "playerId" FROM (
       SELECT 'offer:' || n.id key, 'offer' kind, n.opened_on "day", n.seller_club_id club_id, n.player_id FROM transfers.negotiation n JOIN c ON c.club_id = n.seller_club_id, u WHERE n.universe_id = $1 AND n.opened_on >= u.since
       UNION ALL SELECT 'counter:' || n.id || ':' || n.version, 'counter', u.today, n.buyer_club_id, n.player_id FROM transfers.negotiation n JOIN c ON c.club_id = n.buyer_club_id, u WHERE n.universe_id = $1 AND n.state = 'open' AND n.awaiting = 'buyer'
       UNION ALL SELECT 'stake:' || s.id, 'stake', s.made_on, s.to_club_id, s.player_id FROM transfers.stake_offer s JOIN c ON c.club_id = s.to_club_id, u WHERE s.universe_id = $1 AND s.state = 'open' AND s.made_on >= u.since
       UNION ALL SELECT 'loan:' || r.id, 'loan', r.asked_on, r.owner_club_id, r.player_id FROM transfers.loan_request r JOIN c ON c.club_id = r.owner_club_id, u WHERE r.universe_id = $1 AND r.asked_on >= u.since
       UNION ALL SELECT 'approach:' || a.id, 'approach', a.made_on, a.from_club_id, a.player_id FROM transfers.approach a JOIN c ON c.club_id = a.from_club_id, u WHERE a.universe_id = $1 AND a.outcome = 'listening' AND a.made_on >= u.since
       UNION ALL SELECT 'raise:' || r.id, 'raise', r.made_on, r.club_id, r.player_id FROM squad.raise_request r JOIN c ON c.club_id = r.club_id, u WHERE r.universe_id = $1 AND r.made_on >= u.since
       UNION ALL SELECT 'out:' || s.player_id, 'wants_out', min(s.week), s.club_id, s.player_id FROM squad.unrest s JOIN c ON c.club_id = s.club_id, u WHERE s.universe_id = $1 AND s.stage = 'wants_out' AND s.week >= u.since GROUP BY s.club_id, s.player_id
       UNION ALL SELECT 'quarrel:' || q.id, 'quarrel', q.happened_on, q.club_id, q.player_id FROM squad.quarrel q JOIN c ON c.club_id = q.club_id, u WHERE q.universe_id = $1 AND q.happened_on >= u.since
       UNION ALL SELECT 'injury:' || i.id, 'injury', i.injured_on, k.club_id, i.player_id FROM medical.injury i JOIN contracts.contract k ON k.player_id = i.player_id AND k.period @> i.injured_on JOIN c ON c.club_id = k.club_id, u WHERE i.universe_id = $1 AND i.severity <> 'mild' AND i.injured_on >= u.since
         AND NOT ($4 AND EXISTS (SELECT 1 FROM academy.squad_member sm JOIN clubs.team t ON t.id = sm.team_id WHERE sm.player_id = i.player_id AND t.club_id = k.club_id AND sm.period @> i.injured_on AND t.category LIKE 'men\\_u%'))
       UNION ALL SELECT 'contract:' || k.id, 'contract', upper(k.period) - 1, k.club_id, k.player_id FROM contracts.contract k JOIN c ON c.club_id = k.club_id, u
         WHERE k.universe_id = $1 AND k.period @> u.today AND upper(k.period) - u.today <= ${CONTRACT_DAYS}
           AND NOT EXISTS (SELECT 1 FROM contracts.contract n WHERE n.player_id = k.player_id AND lower(n.period) >= upper(k.period))
       UNION ALL SELECT 'window:' || w.code || ':' || extract(year FROM u.today) || ':' || c.club_id, 'window', w.day, c.club_id, NULL FROM c, u,
         -- A janela do país do clube, se ele tem a sua; senão, a do universo. Como currentWindow.
         LATERAL (SELECT code, make_date(extract(year FROM u.today)::int, left(closes, 2)::int, right(closes, 2)::int) "day" FROM (
           SELECT cw.code, cw.closes FROM transfers.country_window cw JOIN clubs.club cl ON cl.country_id = cw.country_id WHERE cw.universe_id = $1 AND cl.id = c.club_id
           UNION ALL SELECT s.code, s.closes FROM transfers.season_window s WHERE s.universe_id = $1
             AND NOT EXISTS (SELECT 1 FROM transfers.country_window cw JOIN clubs.club cl ON cl.country_id = cw.country_id WHERE cw.universe_id = $1 AND cl.id = c.club_id)) x) w WHERE w.day - u.today BETWEEN 0 AND ${WINDOW_DAYS}
     ) x ORDER BY day, key`, [universeId, clubIds, from, halting])).rows;
}

/**
 * O que já se resolveu entre surgir e a pessoa olhar: a proposta aceita vira venda (com o preço), e o que foi recusado, respondido, venceu ou espera o outro lado sai.
 * Devolve, por chave, o preço da venda, ou nulo para o que sai. O que não está no mapa segue como surgiu.
 */
export async function settled(db: Db | Tx, items: Happening[], today: string): Promise<Map<string, string | null>> {
  const ids = (kind: string) => items.filter((h) => h.kind === kind).map((h) => h.key.split(':')[1]!);
  const { rows } = await db.query<{ key: string; fee: string | null }>(
    `SELECT 'offer:' || id key, CASE WHEN state = 'completed' THEN fee_cents::text END fee FROM transfers.negotiation WHERE id = ANY($1::bigint[]) AND (state <> 'open' OR awaiting <> 'seller')
     UNION ALL SELECT 'stake:' || id, NULL FROM transfers.stake_offer WHERE id = ANY($6::bigint[]) AND state <> 'open'
     UNION ALL SELECT 'loan:' || id, NULL FROM transfers.loan_request WHERE id = ANY($2::bigint[]) AND (declined_on IS NOT NULL OR valid_until < $3)
     UNION ALL SELECT 'raise:' || request_id, NULL FROM squad.raise_answer WHERE request_id = ANY($4::bigint[])
     UNION ALL SELECT 'quarrel:' || quarrel_id, NULL FROM squad.quarrel_ruling WHERE quarrel_id = ANY($5::bigint[])`, [ids('offer'), ids('loan'), today, ids('raise'), ids('quarrel'), ids('stake')]);
  return new Map(rows.map((r) => [r.key, r.fee]));
}

/** Das lesões que surgiram, as de quem ainda não voltou; back é a previsão de volta, nula se o dia já passou dela. */
export async function stillOut(db: Db | Tx, items: Happening[], today: string): Promise<Map<string, { back: { from: string; to: string } | null }>> {
  const ids = items.filter((h) => h.kind === 'injury').map((h) => h.key.split(':')[1]!);
  const { rows } = await db.query<{ key: string; from: string; to: string }>(`SELECT 'injury:' || id key, expected_from::text "from", expected_to::text "to" FROM medical.injury WHERE id = ANY($1::bigint[]) AND returned_on IS NULL`, [ids]);
  return new Map(rows.map((r) => [r.key, { back: r.to < today ? null : { from: r.from, to: r.to } }]));
}

/** Placares da equipe principal do clube de `from` em diante. Não param o avanço: servem para quem ficou fora. */
export async function resultsSince(db: Db | Tx, universeId: string, clubId: string, from: string) {
  return (await db.query<{ id: string; day: string; home: string; away: string; homeScore: number; awayScore: number; outcome: 'won' | 'drew' | 'lost'; competition: string | null }>(
    `SELECT m.id, f.world_day::text "day", h.name home, a.name away, m.home_score "homeScore", m.away_score "awayScore", p.name competition,
       CASE WHEN m.home_score = m.away_score THEN 'drew' WHEN (th.club_id = $2) = (m.home_score > m.away_score) THEN 'won' ELSE 'lost' END outcome
     FROM calendar.fixture f JOIN matches.match m ON m.fixture_id = f.id JOIN clubs.team th ON th.id = f.home_team_id JOIN clubs.club h ON h.id = th.club_id JOIN clubs.team ta ON ta.id = f.away_team_id JOIN clubs.club a ON a.id = ta.club_id
       LEFT JOIN competitions.edition e ON e.id = f.edition_id LEFT JOIN competitions.competition p ON p.id = e.competition_id
     WHERE f.universe_id = $1 AND f.world_day >= $3 AND m.home_score IS NOT NULL AND (th.club_id = $2 AND th.category = 'men_first' OR ta.club_id = $2 AND ta.category = 'men_first') ORDER BY f.world_day, m.id`, [universeId, clubId, from])).rows;
}

/** Quem do elenco voltou de lesão de `from` em diante. */
export async function returnedSince(db: Db | Tx, universeId: string, clubId: string, from: string, today: string): Promise<string[]> {
  return (await db.query<{ id: string }>(
    `SELECT DISTINCT i.player_id id FROM medical.injury i JOIN contracts.contract k ON k.player_id = i.player_id AND k.period @> $4::date AND k.club_id = $2
     WHERE i.universe_id = $1 AND i.returned_on >= $3::date AND i.severity <> 'mild' ORDER BY 1`, [universeId, clubId, from, today])).rows.map((r) => r.id);
}

export const OUTGOINGS = ['wages', 'maintenance', 'operations', 'academy', 'interest', 'player_purchases', 'rent', 'stadium', 'loans', 'payables', 'settlement'] as const;
/** Quanto o caixa do clube mudou de `from` em diante e para onde foi a maior parte do que saiu. */
/** Entradas que o cartão explica: cota, patrocínio, bilheteria, premiação, venda de atleta, eventos e aluguel. Fora disso (alívio de dívida, saldo de abertura) não entra. */
export const INFLOWS = ['tickets', 'broadcasting', 'sponsorship', 'prizes', 'player_sales', 'events', 'stadium_rental'] as const;
export async function cashSince(db: Db | Tx, clubId: string, from: string): Promise<{ netCents: string; top: { account: (typeof OUTGOINGS)[number]; cents: string } | null; inTop: { account: (typeof INFLOWS)[number]; cents: string } | null }> {
  const moved = `FROM finance.entry e JOIN finance.account a ON a.id = e.account_id AND a.code = 'cash' JOIN finance.transaction t ON t.id = e.transaction_id WHERE e.club_id = $1 AND t.world_day >= $2::date AND t.idempotency_key IS DISTINCT FROM 'opening-balance'`;
  const net = (await db.query<{ v: string }>(`SELECT coalesce(sum(e.amount_cents), 0)::text v ${moved}`, [clubId, from])).rows[0]!.v;
  const top = (await db.query<{ account: (typeof OUTGOINGS)[number]; cents: string }>(
    `SELECT b.code account, sum(least(o.amount_cents, -e.amount_cents))::text cents
     FROM finance.entry e JOIN finance.account a ON a.id = e.account_id AND a.code = 'cash' JOIN finance.transaction t ON t.id = e.transaction_id
       JOIN finance.entry o ON o.transaction_id = t.id AND o.amount_cents > 0 JOIN finance.account b ON b.id = o.account_id AND b.code = ANY($3::text[])
     WHERE e.club_id = $1 AND t.world_day >= $2::date AND t.idempotency_key IS DISTINCT FROM 'opening-balance' AND e.amount_cents < 0 GROUP BY b.code ORDER BY sum(least(o.amount_cents, -e.amount_cents)) DESC, b.code LIMIT 1`, [clubId, from, OUTGOINGS])).rows[0];
  const inTop = (await db.query<{ account: (typeof INFLOWS)[number]; cents: string }>(
    `SELECT b.code account, sum(least(-o.amount_cents, e.amount_cents))::text cents
     FROM finance.entry e JOIN finance.account a ON a.id = e.account_id AND a.code = 'cash' JOIN finance.transaction t ON t.id = e.transaction_id
       JOIN finance.entry o ON o.transaction_id = t.id AND o.amount_cents < 0 JOIN finance.account b ON b.id = o.account_id AND b.code = ANY($3::text[])
     WHERE e.club_id = $1 AND t.world_day >= $2::date AND t.idempotency_key IS DISTINCT FROM 'opening-balance' AND e.amount_cents > 0 GROUP BY b.code ORDER BY sum(least(-o.amount_cents, e.amount_cents)) DESC, b.code LIMIT 1`, [clubId, from, INFLOWS])).rows[0];
  return { netCents: net, top: top ?? null, inTop: inTop ?? null };
}

/** O jogo da equipe principal que está no ar, ou o último acabado: é por ele que um membro do mundo vê o amigo jogar. */
export async function clubGames(db: Db | Tx, universeId: string, clubIds: string[]) {
  const { rows } = await db.query<{ clubId: string; id: string; live: boolean; home: string; away: string; homeScore: number | null; awayScore: number | null; minutesLeft: number | null }>(
    `SELECT DISTINCT ON (t.club_id) t.club_id "clubId", m.id, m.status = 'live' live, h.name home, a.name away, m.home_score "homeScore", m.away_score "awayScore",
       -- Estimativa: os 90 minutos na velocidade de agora, sem contar acréscimos nem prorrogação. Nunca menos de um.
       CASE WHEN m.status = 'live' THEN greatest(1, ceil((2 * m.half_seconds / coalesce(l.speed, k.speed)::numeric - extract(epoch FROM clock_timestamp() - k.kickoff_at)) / 60))::int END "minutesLeft"
     FROM clubs.team t JOIN calendar.fixture f ON t.id IN (f.home_team_id, f.away_team_id) JOIN matches.match m ON m.fixture_id = f.id LEFT JOIN matches.kickoff k ON k.match_id = m.id
     LEFT JOIN matches.live l ON l.match_id = m.id
     JOIN clubs.team th ON th.id = f.home_team_id JOIN clubs.club h ON h.id = th.club_id JOIN clubs.team ta ON ta.id = f.away_team_id JOIN clubs.club a ON a.id = ta.club_id
     WHERE f.universe_id = $1 AND t.club_id = ANY($2::bigint[]) AND t.category = 'men_first' AND (m.status = 'completed' AND m.home_score IS NOT NULL OR m.status = 'live' AND k.kickoff_at <= clock_timestamp())
     ORDER BY t.club_id, (m.status = 'live') DESC, f.world_day DESC, m.id DESC`, [universeId, clubIds]);
  return new Map(rows.map(({ clubId, ...game }) => [clubId, game]));
}

/** Jogo marcado durante o avanço (o mata-mata sorteado no meio dele) pode cair antes do dia pedido: o mundo não passa por cima. */
const playingToday = async (db: Db | Tx, universeId: string, clubIds: string[]): Promise<string[]> =>
  (await db.query<{ club: string }>(
    `SELECT DISTINCT t.club_id club FROM world.universe u JOIN calendar.fixture f ON f.universe_id = u.id AND f.world_day = u.current_day JOIN clubs.team t ON t.id IN (f.home_team_id, f.away_team_id) AND t.category = 'men_first'
     LEFT JOIN matches.match m ON m.fixture_id = f.id WHERE u.id = $1 AND t.club_id = ANY($2::bigint[]) AND m.status IS DISTINCT FROM 'completed'`, [universeId, clubIds])).rows.map((r) => r.club);

const owned = async (db: Db | Tx, universeId: string, waitedFor = false): Promise<string[]> =>
  (await db.query<{ club: string }>(`SELECT r.club_id club FROM permissions.club_role r WHERE r.universe_id = $1 AND r.role = 'owner'
     AND NOT ($2 AND EXISTS (SELECT 1 FROM permissions.world_member m WHERE m.universe_id = r.universe_id AND m.user_id = r.user_id AND m.absent))`, [universeId, waitedFor])).rows.map((r) => r.club);

const ownersOf = async (tx: Tx, universeId: string, clubIds: string[]): Promise<string[]> =>
  (await tx.query<{ user: string }>(`SELECT DISTINCT user_id "user" FROM permissions.club_role WHERE universe_id = $1 AND role = 'owner' AND club_id = ANY($2::bigint[])`, [universeId, clubIds])).rows.map((r) => r.user);

/** Sem jogo marcado em tantos dias, o clube está parado. */
const NEAR = 14;
async function withMatchAhead(tx: Tx, universeId: string, clubIds: string[]): Promise<Set<string>> {
  return new Set((await tx.query<{ club: string }>(
    `SELECT DISTINCT t.club_id club FROM world.universe u, clubs.team t JOIN calendar.team_day d ON d.team_id = t.id
     WHERE u.id = $1 AND t.club_id = ANY($2::bigint[]) AND t.category = 'men_first' AND d.world_day BETWEEN u.current_day AND u.current_day + ${NEAR}`, [universeId, clubIds])).rows.map((r) => r.club));
}

/** Antes de abrir um dia de um mundo que está andando à mão: guarda o que já pedia decisão, se ainda não guardou. */
export async function watchAdvance(db: Db, universeId: string): Promise<void> {
  await inTx(db, async (tx) => {
    if (!(await lockWorld(tx, universeId)) || !(await paceOf(tx, [universeId])).get(universeId)?.goingTo) return;
    if ((await watchOf(tx, universeId))?.wentFrom !== null) return;
    const today = (await universesNamed(tx, [universeId]))[0]!.currentDay;
    await setWatch(tx, universeId, today, (await happenings(tx, universeId, await owned(tx, universeId), today)).map((h) => h.key));
  });
}

/** Lesão de atleta da base aparece no resumo mas não para o avanço. Fechado o dia: se surgiu algo novo para alguma pessoa e o mundo ainda ia adiante, ele para aqui. */
export async function haltOnNews(db: Db, u: Pick<UniverseClock, 'id'>): Promise<void> {
  await inTx(db, async (tx) => {
    if (!(await lockWorld(tx, u.id)) || !(await paceOf(tx, [u.id])).get(u.id)?.goingTo) return;
    const w = await watchOf(tx, u.id);
    if (!w?.wentFrom) return;
    // Quem o mundo já não espera não o para.
    const clubs = await owned(tx, u.id, true), seen = new Set(w.seen), fresh = (await happenings(tx, u.id, clubs, w.wentFrom, true)).filter((h) => !seen.has(h.key));
    // Nas férias não há escalação a refazer: a lesão de clube sem jogo por perto espera o resumo da chegada.
    const playing = fresh.some((h) => h.kind === 'injury') ? await withMatchAhead(tx, u.id, fresh.map((h) => h.clubId)) : null;
    const stops = [...fresh.filter((h) => h.kind !== 'injury' || playing!.has(h.clubId)).map((h) => h.clubId), ...await playingToday(tx, u.id, clubs)];
    if (stops.length) await haltWorld(tx, u.id, await ownersOf(tx, u.id, stops));
  });
}
