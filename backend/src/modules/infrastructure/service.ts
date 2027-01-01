import type { Tx } from '../../platform/db.ts';

export const TENURES = ['owner', 'concession', 'tenant'] as const;
/** owner: o estádio é do clube; concession: o clube administra o de outro; tenant: joga lá e paga aluguel por partida. */
export type Tenure = (typeof TENURES)[number];
export const SHOWS = ['national', 'international', 'festival'] as const;
export type ShowKind = (typeof SHOWS)[number];
export const REASONS = ['home', 'show', 'works', 'shared', 'chosen', 'demand', 'neutral'] as const;
/** Por que o jogo é ali: a casa; show na casa; obra no campo da casa; outro jogo na casa; escolha do clube; procura maior que a casa; campo neutro. */
export type VenueReason = (typeof REASONS)[number];

export type Rain = 'none' | 'light' | 'heavy' | 'storm';
/** Como estava o campo. Alagado: stop.at 0 é atraso no começo; depois disso, o minuto em que o jogo parou. */
export interface Weather { rain: Rain; pitch: 'dry' | 'wet' | 'flooded'; stop: { at: number; minutes: number } | null }

export interface Venue { fixtureId: string; stadiumId: string; reason: VenueReason; rentPermille: number; weather: Weather }
export async function recordVenues(tx: Tx, venues: readonly Venue[]): Promise<void> {
  if (!venues.length) return;
  await tx.query(`INSERT INTO infrastructure.venue (fixture_id, stadium_id, reason, rent_permille, rain, pitch, stopped_at, stopped_minutes)
    SELECT * FROM unnest($1::bigint[], $2::bigint[], $3::text[], $4::int[], $5::text[], $6::text[], $7::int[], $8::int[]) ON CONFLICT (fixture_id) DO NOTHING`,
    [venues.map((v) => v.fixtureId), venues.map((v) => v.stadiumId), venues.map((v) => v.reason), venues.map((v) => v.rentPermille),
      venues.map((v) => v.weather.rain), venues.map((v) => v.weather.pitch), venues.map((v) => v.weather.stop?.at ?? null), venues.map((v) => v.weather.stop?.minutes ?? null)]);
}

export const GAMES = ['regional', 'league', 'cup', 'continental', 'decisive'] as const;
/** Tipo de jogo para o preço do ingresso. decisive: de quartas de final em diante, em qualquer torneio. */
export type GameKind = (typeof GAMES)[number];
export type TicketPrices = Record<GameKind, number>;
/** Por cento do preço de costume, de cada clube que escolheu algum. */
export async function ticketPricesOf(tx: Tx, clubIds: readonly string[]): Promise<Map<string, TicketPrices>> {
  const { rows } = await tx.query<{ club: string; kind: GameKind; percent: number }>('SELECT club_id club, kind, percent FROM infrastructure.ticket_price WHERE club_id = ANY($1)', [clubIds]), out = new Map<string, TicketPrices>();
  for (const r of rows) out.set(r.club, { ...(out.get(r.club) ?? USUAL_PRICES), [r.kind]: r.percent });
  return out;
}
export const USUAL_PRICES: TicketPrices = { regional: 100, league: 100, cup: 100, continental: 100, decisive: 100 };
export async function setTicketPrices(tx: Tx, universeId: string, clubId: string, p: TicketPrices): Promise<void> {
  await tx.query(`INSERT INTO infrastructure.ticket_price (universe_id, club_id, kind, percent) SELECT $1, $2, k, p FROM unnest($3::text[], $4::int[]) x(k, p)
    ON CONFLICT (club_id, kind) DO UPDATE SET percent = excluded.percent`, [universeId, clubId, GAMES, GAMES.map((k) => p[k])]);
}

export type SectorPercents = Record<'popular' | 'standard' | 'premium' | 'box', number>;
export const USUAL_SECTOR_PRICES: SectorPercents = { popular: 100, standard: 100, premium: 100, box: 100 };
/** Sem lista de clubes: todos os do universo. */
export async function sectorPricesOf(tx: Tx, universeId: string): Promise<Map<string, SectorPercents>> {
  const { rows } = await tx.query<{ club: string; sector: keyof SectorPercents; percent: number }>('SELECT club_id club, sector, percent FROM infrastructure.sector_price WHERE universe_id = $1', [universeId]), out = new Map<string, SectorPercents>();
  for (const r of rows) out.set(r.club, { ...(out.get(r.club) ?? USUAL_SECTOR_PRICES), [r.sector]: r.percent });
  return out;
}
export async function setSectorPrices(tx: Tx, universeId: string, clubId: string, p: SectorPercents): Promise<void> {
  const names = Object.keys(USUAL_SECTOR_PRICES) as (keyof SectorPercents)[];
  await tx.query(`INSERT INTO infrastructure.sector_price (universe_id, club_id, sector, percent) SELECT $1, $2, k, p FROM unnest($3::text[], $4::int[]) x(k, p)
    ON CONFLICT (club_id, sector) DO UPDATE SET percent = excluded.percent`, [universeId, clubId, names, names.map((k) => p[k])]);
}

export interface NewShow {
  stadiumId: string; kind: ShowKind; startsOn: string; nights: number; answerBy: string; feeCents: bigint; clubId: string | null;
  /** Já respondida no ato; nulo espera uma pessoa. */
  answer: 'accepted' | 'declined' | null;
}
/** Repetir o mesmo estádio e dia não tem efeito. */
export async function offerShows(tx: Tx, universeId: string, day: string, shows: readonly NewShow[]): Promise<void> {
  if (!shows.length) return;
  await tx.query(`INSERT INTO infrastructure.show (universe_id, stadium_id, kind, starts_on, nights, offered_on, answer_by, fee_cents, club_id, answer, answered_on)
    SELECT $1, s, k, d, n, $2::date, b, f, c, a, CASE WHEN a IS NOT NULL THEN $2::date END FROM unnest($3::bigint[], $4::text[], $5::date[], $6::int[], $7::date[], $8::bigint[], $9::bigint[], $10::text[]) WITH ORDINALITY x(s, k, d, n, b, f, c, a, o) ORDER BY o
    ON CONFLICT (stadium_id, starts_on) DO NOTHING`,
  [universeId, day, shows.map((s) => s.stadiumId), shows.map((s) => s.kind), shows.map((s) => s.startsOn), shows.map((s) => s.nights), shows.map((s) => s.answerBy), shows.map((s) => String(s.feeCents)), shows.map((s) => s.clubId), shows.map((s) => s.answer)]);
}

/** Falso: já respondida, vencida ou de outro clube. */
export async function answerShow(tx: Tx, clubId: string, showId: string, accept: boolean, day: string): Promise<boolean> {
  return (await tx.query(`UPDATE infrastructure.show SET answer = $4, answered_on = $3 WHERE id = $1 AND club_id = $2 AND answer IS NULL AND answer_by >= $3::date`,
    [showId, clubId, day, accept ? 'accepted' : 'declined'])).rowCount === 1;
}

/** Nulo desfaz o pedido. */
export async function requestVenue(tx: Tx, fixtureId: string, stadiumId: string | null, day: string): Promise<void> {
  if (stadiumId === null) await tx.query('DELETE FROM infrastructure.venue_request WHERE fixture_id = $1', [fixtureId]);
  else await tx.query('INSERT INTO infrastructure.venue_request (fixture_id, stadium_id, requested_on) VALUES ($1,$2,$3) ON CONFLICT (fixture_id) DO UPDATE SET stadium_id = excluded.stadium_id, requested_on = excluded.requested_on', [fixtureId, stadiumId, day]);
}

/** Marca a saída de um inquilino. Quem já saiu uma vez e voltou pode sair de novo. Falso: já estava marcada. */
export async function orderTenancyEnd(tx: Tx, e: { universeId: string; clubId: string; stadiumId: string; toStadiumId: string; day: string; endsOn: string }): Promise<boolean> {
  return (await tx.query(`INSERT INTO infrastructure.tenancy_end (universe_id, club_id, stadium_id, to_stadium_id, ordered_on, ends_on) VALUES ($1,$2,$3,$4,$5,$6)
    ON CONFLICT (club_id, stadium_id) DO UPDATE SET to_stadium_id = excluded.to_stadium_id, ordered_on = excluded.ordered_on, ends_on = excluded.ends_on, done_on = NULL WHERE infrastructure.tenancy_end.done_on IS NOT NULL`,
  [e.universeId, e.clubId, e.stadiumId, e.toStadiumId, e.day, e.endsOn])).rowCount === 1;
}
/** Muda de casa quem tinha a saída marcada para até hoje. Repetir não tem efeito. */
export async function endTenancies(tx: Tx, universeId: string, day: string): Promise<void> {
  const { rows } = await tx.query<{ club: string }>(`UPDATE infrastructure.tenancy_end SET done_on = $2 WHERE universe_id = $1 AND done_on IS NULL AND ends_on <= $2 RETURNING club_id club`, [universeId, day]);
  if (!rows.length) return;
  const clubs = rows.map((r) => r.club);
  await tx.query(`UPDATE infrastructure.home h SET stadium_id = e.to_stadium_id FROM infrastructure.tenancy_end e WHERE e.club_id = h.club_id AND e.stadium_id = h.stadium_id AND h.tenure = 'tenant' AND e.done_on = $2 AND h.club_id = ANY($1)`, [clubs, day]);
  await tx.query('UPDATE clubs.club c SET stadium_name = s.name, stadium_capacity = s.capacity FROM infrastructure.home h JOIN infrastructure.stadium s ON s.id = h.stadium_id WHERE h.club_id = c.id AND c.id = ANY($1)', [clubs]);
}

/** Grava o aluguel combinado e encerra a proposta que houvesse. */
export async function agreeRent(tx: Tx, d: { universeId: string; clubId: string; stadiumId: string; permille: number }): Promise<void> {
  await tx.query(`INSERT INTO infrastructure.rent_deal (universe_id, club_id, stadium_id, permille) VALUES ($1,$2,$3,$4)
    ON CONFLICT (club_id, stadium_id) DO UPDATE SET permille = excluded.permille, offer_permille = NULL, offer_by = NULL, answer_by = NULL, accepted = NULL, answered_on = NULL`, [d.universeId, d.clubId, d.stadiumId, d.permille]);
}
/** Uma proposta por contrato: a nova substitui a que esperava. */
export async function offerRent(tx: Tx, d: { universeId: string; clubId: string; stadiumId: string; permille: number; by: string; answerBy: string }): Promise<void> {
  await tx.query(`INSERT INTO infrastructure.rent_deal (universe_id, club_id, stadium_id, offer_permille, offer_by, answer_by) VALUES ($1,$2,$3,$4,$5,$6)
    ON CONFLICT (club_id, stadium_id) DO UPDATE SET offer_permille = excluded.offer_permille, offer_by = excluded.offer_by, answer_by = excluded.answer_by, accepted = NULL, answered_on = NULL`, [d.universeId, d.clubId, d.stadiumId, d.permille, d.by, d.answerBy]);
}
/** Resposta de quem recebeu a proposta; aceita, ela passa a valer. */
export async function closeRentOffer(tx: Tx, clubId: string, stadiumId: string, accepted: boolean, day: string): Promise<void> {
  await tx.query(`UPDATE infrastructure.rent_deal SET accepted = $3, answered_on = $4, permille = CASE WHEN $3 THEN offer_permille ELSE permille END WHERE club_id = $1 AND stadium_id = $2`, [clubId, stadiumId, accepted, day]);
}
