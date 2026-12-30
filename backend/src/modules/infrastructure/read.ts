import type { Db, Tx } from '../../platform/db.ts';
import type { ShowKind, Tenure, VenueReason } from './service.ts';

export type OwnerKind = 'club' | 'public' | 'private';
/** Formato para o desenho em 3D. Nulo: a fonte não diz, e quem desenha usa o comum para o tamanho. left e right são os fundos, vistos do lado dos bancos (main). */
export interface Stand { tiers: number | null; roof: 'none' | 'partial' | 'full' | null }
export interface Plan {
  outline: 'oval' | 'rounded' | 'straight' | null; track: boolean | null; corners: 'closed' | 'open' | null;
  stands: Record<'main' | 'opposite' | 'left' | 'right', Stand> | null;
  seats?: string[]; sideGap?: number; endGap?: number;
}
export interface Stadium {
  id: string; key: string; countryId: string; name: string; city: string | null; region: string | null; capacity: number; openedYear: number | null;
  ownerKind: OwnerKind | null; ownerName: string | null; cityPeople: number | null; plan: Plan | null; surface: 'grass' | 'synthetic'; source: string | null; origin: string;
}
const STADIUM = `s.id, s.key, s.country_id "countryId", s.name, s.city, s.region, s.capacity, s.opened_year "openedYear", s.owner_kind "ownerKind", s.owner_name "ownerName", s.city_people "cityPeople", s.plan, s.surface, s.source, s.content_origin origin`;

/** Todos os estádios do universo, na ordem do identificador estável. */
export async function stadiumsOf(db: Db | Tx, universeId: string): Promise<Stadium[]> {
  return (await db.query<Stadium>(`SELECT ${STADIUM} FROM infrastructure.stadium s WHERE s.universe_id = $1 ORDER BY s.key COLLATE "C"`, [universeId])).rows;
}
export interface Home { clubId: string; club: string; control: 'human' | 'ai'; stadiumId: string; tenure: Tenure }
export async function homesOf(db: Db | Tx, universeId: string): Promise<Home[]> {
  return (await db.query<Home>(`SELECT h.club_id "clubId", c.name club, c.control, h.stadium_id "stadiumId", h.tenure FROM infrastructure.home h JOIN clubs.club c ON c.id = h.club_id WHERE h.universe_id = $1 ORDER BY c.name COLLATE "C"`, [universeId])).rows;
}

export interface Show { id: string; stadiumId: string; kind: ShowKind; startsOn: string; nights: number; offeredOn: string; answerBy: string; feeCents: string; clubId: string | null; answer: 'accepted' | 'declined' | null }
const SHOW = `x.id, x.stadium_id "stadiumId", x.kind, x.starts_on::text "startsOn", x.nights, x.offered_on::text "offeredOn", x.answer_by::text "answerBy", x.fee_cents::text "feeCents", x.club_id "clubId", x.answer`;
/** Shows com alguma noite entre os dois dias. */
export async function showsBetween(db: Db | Tx, universeId: string, from: string, to: string): Promise<Show[]> {
  return (await db.query<Show>(`SELECT ${SHOW} FROM infrastructure.show x JOIN infrastructure.stadium s ON s.id = x.stadium_id
    WHERE x.universe_id = $1 AND x.starts_on BETWEEN $2::date - 2 AND $3::date AND x.starts_on + x.nights - 1 >= $2::date ORDER BY x.starts_on, s.key COLLATE "C"`, [universeId, from, to])).rows;
}

export interface VenueView {
  fixtureId: string; reason: VenueReason; rentPermille: number; capacity: number;
  stadium: Pick<Stadium, 'id' | 'name' | 'city' | 'capacity' | 'plan'>;
}
export async function venuesOf(db: Db | Tx, fixtureIds: readonly string[]): Promise<Map<string, VenueView>> {
  const { rows } = await db.query<VenueView>(`SELECT v.fixture_id "fixtureId", v.reason, v.rent_permille "rentPermille", s.capacity, json_build_object('id', s.id::text, 'name', s.name, 'city', s.city, 'capacity', s.capacity, 'plan', s.plan) stadium
    FROM infrastructure.venue v JOIN infrastructure.stadium s ON s.id = v.stadium_id WHERE v.fixture_id = ANY($1)`, [fixtureIds]);
  return new Map(rows.map((r) => [r.fixtureId, r]));
}
/** Piso do estádio de cada jogo; jogo sem estádio registrado fica de fora. */
export async function surfacesOf(db: Db | Tx, fixtureIds: readonly string[]): Promise<Map<string, Stadium['surface']>> {
  return new Map((await db.query<{ f: string; s: Stadium['surface'] }>('SELECT v.fixture_id f, s.surface s FROM infrastructure.venue v JOIN infrastructure.stadium s ON s.id = v.stadium_id WHERE v.fixture_id = ANY($1)', [fixtureIds])).rows.map((r) => [r.f, r.s]));
}
/** Uma proposta ou show pelo id. */
export const showById = async (db: Db | Tx, universeId: string, id: string): Promise<Show | null> => (await db.query<Show>(`SELECT ${SHOW} FROM infrastructure.show x WHERE x.universe_id = $1 AND x.id = $2`, [universeId, id])).rows[0] ?? null;
/** Pedidos de pessoas para jogar fora da casa: partida → estádio. */
export async function venueRequests(db: Db | Tx, fixtureIds: readonly string[]): Promise<Map<string, string>> {
  return new Map((await db.query<{ f: string; s: string }>('SELECT fixture_id f, stadium_id s FROM infrastructure.venue_request WHERE fixture_id = ANY($1)', [fixtureIds])).rows.map((r) => [r.f, r.s]));
}
