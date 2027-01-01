import type { Db, Tx } from '../../platform/db.ts';
import type { Rain, ShowKind, Tenure, VenueReason, Weather } from './service.ts';

export type OwnerKind = 'club' | 'public' | 'private';
/** Formato para o desenho em 3D. Nulo: a fonte não diz, e quem desenha usa o comum para o tamanho. left e right são os fundos, vistos do lado dos bancos (main). */
export interface Stand { tiers: number | null; roof: 'none' | 'partial' | 'full' | null }
export interface Plan {
  outline: 'oval' | 'rounded' | 'straight' | null; track: boolean | null; corners: 'closed' | 'open' | null;
  stands: Record<'main' | 'opposite' | 'left' | 'right', Stand> | null;
  seats?: string[]; sideGap?: number; endGap?: number;
}
/** Milésimos dos lugares em cada setor; o resto são cadeiras comuns. */
export interface Sectors { popular: number; premium: number; box: number }
export interface Stadium {
  id: string; key: string; countryId: string; country: string; name: string; city: string | null; region: string | null; capacity: number; openedYear: number | null;
  ownerKind: OwnerKind | null; ownerName: string | null; cityPeople: number | null; plan: Plan | null; surface: 'grass' | 'synthetic'; /** Nulo: a divisão de costume. */ sectors: Sectors | null; /** De 0 a 3. */ services: number; /** De 1 a 3. */ drainage: number; /** Lugares que as obras acrescentaram. */ addedSeats: number; source: string | null; origin: string;
}
const STADIUM = `s.id, s.key, s.country_id "countryId", (SELECT k.code FROM world.country k WHERE k.id = s.country_id) country, s.name, s.city, s.region, s.capacity, s.opened_year "openedYear", s.owner_kind "ownerKind", s.owner_name "ownerName", s.city_people "cityPeople", s.plan, s.surface, s.sectors, s.services, s.drainage, s.added_seats "addedSeats", s.source, s.content_origin origin`;

/** Todos os estádios do universo, na ordem do identificador estável. */
export async function stadiumsOf(db: Db | Tx, universeId: string): Promise<Stadium[]> {
  return (await db.query<Stadium>(`SELECT ${STADIUM} FROM infrastructure.stadium s WHERE s.universe_id = $1 ORDER BY s.key COLLATE "C"`, [universeId])).rows;
}
export interface Home { clubId: string; club: string; control: 'human' | 'ai'; stadiumId: string; tenure: Tenure; /** Aluguel combinado, em milésimos da bilheteria; nulo: o de costume. */ rentPermille: number | null }
export async function homesOf(db: Db | Tx, universeId: string): Promise<Home[]> {
  return (await db.query<Home>(`SELECT h.club_id "clubId", c.name club, c.control, h.stadium_id "stadiumId", h.tenure, d.permille "rentPermille" FROM infrastructure.home h JOIN clubs.club c ON c.id = h.club_id LEFT JOIN infrastructure.rent_deal d ON d.club_id = h.club_id AND d.stadium_id = h.stadium_id WHERE h.universe_id = $1 ORDER BY c.name COLLATE "C"`, [universeId])).rows;
}

/** Clubes cuja casa tem gramado sintético. */
export async function syntheticHomes(db: Db | Tx, universeId: string): Promise<Set<string>> {
  return new Set((await db.query<{ club: string }>(`SELECT h.club_id club FROM infrastructure.home h JOIN infrastructure.stadium s ON s.id = h.stadium_id WHERE h.universe_id = $1 AND s.surface = 'synthetic'`, [universeId])).rows.map((r) => r.club));
}

export interface Show { id: string; stadiumId: string; kind: ShowKind; startsOn: string; nights: number; offeredOn: string; answerBy: string; feeCents: string; clubId: string | null; answer: 'accepted' | 'declined' | null }
const SHOW = `x.id, x.stadium_id "stadiumId", x.kind, x.starts_on::text "startsOn", x.nights, x.offered_on::text "offeredOn", x.answer_by::text "answerBy", x.fee_cents::text "feeCents", x.club_id "clubId", x.answer`;
/** Shows com alguma noite entre os dois dias. */
export async function showsBetween(db: Db | Tx, universeId: string, from: string, to: string): Promise<Show[]> {
  return (await db.query<Show>(`SELECT ${SHOW} FROM infrastructure.show x JOIN infrastructure.stadium s ON s.id = x.stadium_id
    WHERE x.universe_id = $1 AND x.starts_on BETWEEN $2::date - 2 AND $3::date AND x.starts_on + x.nights - 1 >= $2::date ORDER BY x.starts_on, s.key COLLATE "C"`, [universeId, from, to])).rows;
}

export interface VenueView {
  fixtureId: string; reason: VenueReason; rentPermille: number; capacity: number; weather: Weather;
  stadium: Pick<Stadium, 'id' | 'name' | 'city' | 'capacity' | 'plan'>;
}
export async function venuesOf(db: Db | Tx, fixtureIds: readonly string[]): Promise<Map<string, VenueView>> {
  const { rows } = await db.query<Omit<VenueView, 'weather'> & { rain: Rain; pitch: Weather['pitch']; at: number | null; minutes: number | null }>(`SELECT v.rain, v.pitch, v.stopped_at at, v.stopped_minutes minutes, v.fixture_id "fixtureId", v.reason, v.rent_permille "rentPermille", s.capacity, json_build_object('id', s.id::text, 'name', s.name, 'city', s.city, 'capacity', s.capacity, 'plan', s.plan) stadium
    FROM infrastructure.venue v JOIN infrastructure.stadium s ON s.id = v.stadium_id WHERE v.fixture_id = ANY($1)`, [fixtureIds]);
  return new Map(rows.map(({ rain, pitch, at, minutes, ...r }) => [r.fixtureId, { ...r, weather: { rain, pitch, stop: at === null ? null : { at, minutes: minutes! } } }]));
}
/** Piso de cada jogo, já com a chuva; jogo sem estádio registrado fica de fora. Sintético molhado continua sintético: o motor não distingue. */
export async function surfacesOf(db: Db | Tx, fixtureIds: readonly string[]): Promise<Map<string, 'dry_grass' | 'wet_grass' | 'synthetic'>> {
  return new Map((await db.query<{ f: string; s: 'dry_grass' | 'wet_grass' | 'synthetic' }>(`SELECT v.fixture_id f, CASE WHEN s.surface = 'synthetic' THEN 'synthetic' WHEN v.pitch = 'dry' THEN 'dry_grass' ELSE 'wet_grass' END s FROM infrastructure.venue v JOIN infrastructure.stadium s ON s.id = v.stadium_id WHERE v.fixture_id = ANY($1)`, [fixtureIds])).rows.map((r) => [r.f, r.s]));
}
/** Partidas do dia em campo alagado. */
export const floodedMatches = async (db: Db | Tx, universeId: string, day: string): Promise<string[]> => (await db.query<{ id: string }>(
  `SELECT m.id FROM infrastructure.venue v JOIN matches.match m ON m.fixture_id = v.fixture_id JOIN calendar.fixture f ON f.id = v.fixture_id WHERE f.universe_id = $1 AND f.world_day = $2 AND v.pitch = 'flooded' ORDER BY m.id`, [universeId, day])).rows.map((r) => r.id);
/** Dias em que o gramado natural segue gasto depois do último dia de um show. */
export const WORN_DAYS = 10;
/** Partidas do dia em piso que machuca mais: grama sintética, ou grama natural gasta por um show nos últimos dias. */
export const hardPitchMatches = async (db: Db | Tx, universeId: string, day: string): Promise<string[]> => (await db.query<{ id: string }>(
  `SELECT m.id FROM infrastructure.venue v JOIN infrastructure.stadium s ON s.id = v.stadium_id JOIN matches.match m ON m.fixture_id = v.fixture_id JOIN calendar.fixture f ON f.id = v.fixture_id
   WHERE f.universe_id = $1 AND f.world_day = $2 AND (s.surface = 'synthetic' OR EXISTS (SELECT 1 FROM infrastructure.show x WHERE x.universe_id = f.universe_id AND x.stadium_id = s.id AND x.answer = 'accepted'
     AND f.world_day > x.starts_on + (x.nights - 1) AND f.world_day <= x.starts_on + (x.nights - 1) + $3::int)) ORDER BY m.id`, [universeId, day, WORN_DAYS])).rows.map((r) => r.id);
/** Saídas de inquilinos deste estádio ainda por acontecer. */
export const tenancyEnds = async (db: Db | Tx, stadiumId: string): Promise<Map<string, { endsOn: string; toStadiumId: string }>> => new Map((await db.query<{ clubId: string; endsOn: string; toStadiumId: string }>(
  `SELECT club_id "clubId", ends_on::text "endsOn", to_stadium_id "toStadiumId" FROM infrastructure.tenancy_end WHERE stadium_id = $1 AND done_on IS NULL`, [stadiumId])).rows.map((r) => [r.clubId, r]));
/** Uma proposta ou show pelo id. */
export const showById = async (db: Db | Tx, universeId: string, id: string): Promise<Show | null> => (await db.query<Show>(`SELECT ${SHOW} FROM infrastructure.show x WHERE x.universe_id = $1 AND x.id = $2`, [universeId, id])).rows[0] ?? null;
/** Pedidos de pessoas para jogar fora da casa: partida → estádio. */
export async function venueRequests(db: Db | Tx, fixtureIds: readonly string[]): Promise<Map<string, string>> {
  return new Map((await db.query<{ f: string; s: string }>('SELECT fixture_id f, stadium_id s FROM infrastructure.venue_request WHERE fixture_id = ANY($1)', [fixtureIds])).rows.map((r) => [r.f, r.s]));
}
/** Propostas de aluguel que ainda esperam resposta, por inquilino. */
export const rentOffers = async (db: Db | Tx, stadiumId: string, day: string): Promise<Map<string, { permille: number; by: string; answerBy: string }>> => new Map((await db.query<{ clubId: string; permille: number; by: string; answerBy: string }>(
  `SELECT club_id "clubId", offer_permille permille, offer_by "by", answer_by::text "answerBy" FROM infrastructure.rent_deal WHERE stadium_id = $1 AND answer_by >= $2 AND accepted IS NULL`, [stadiumId, day])).rows.map((r) => [r.clubId, r]));

/** Dias em que o resultado, ou o prazo vencido, ainda é novidade para quem propôs. */
const RENT_NEWS_DAYS = 7;
export interface RentNews { tenantId: string; other: string | null; state: 'asked' | 'waiting' | 'agreed' | 'refused' | 'expired'; permille: number; day: string }
/** Conversas de aluguel deste clube, dos dois lados de um contrato que ainda vale. */
export const rentNews = async (db: Db | Tx, clubId: string, day: string): Promise<RentNews[]> => (await db.query<RentNews>(
  `SELECT d.club_id "tenantId", o.name other, d.offer_permille permille,
     CASE WHEN d.accepted THEN 'agreed' WHEN NOT d.accepted THEN 'refused' WHEN d.answer_by < $2 THEN 'expired' WHEN d.offer_by = $1 THEN 'waiting' ELSE 'asked' END state,
     coalesce(d.answered_on, d.answer_by)::text "day"
   FROM infrastructure.rent_deal d JOIN infrastructure.home h ON h.club_id = d.club_id AND h.stadium_id = d.stadium_id AND h.tenure = 'tenant'
   LEFT JOIN infrastructure.home k ON k.stadium_id = d.stadium_id AND k.tenure <> 'tenant'
   LEFT JOIN clubs.club o ON o.id = CASE WHEN d.club_id = $1 THEN k.club_id ELSE d.club_id END
   WHERE d.offer_permille IS NOT NULL AND (d.club_id = $1 OR k.club_id = $1)
     AND (d.accepted IS NULL AND d.answer_by >= $2 OR d.offer_by = $1 AND coalesce(d.answered_on, d.answer_by) >= $2::date - $3::int)
   ORDER BY d.answer_by, d.club_id`, [clubId, day, RENT_NEWS_DAYS])).rows;
