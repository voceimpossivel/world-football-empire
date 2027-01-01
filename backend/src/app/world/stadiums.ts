import type { Tx } from '../../platform/db.ts';
import { openAccounts, postMany, type Posting } from '../../modules/finance/contract.ts';
import { isNeutral, type Regulation } from '../../modules/competitions/contract.ts';
import { homesOf, offerShows, recordVenues, showsBetween, worksOf, stadiumsOf, venueRequests, type Home, type NewShow, type Show, type Stadium, type Tenure, type Venue, type VenueReason } from '../../modules/infrastructure/contract.ts';
import type { UniverseClock } from '../../modules/world/contract.ts';
import { insert, reserve } from '../universe/save.ts';
import { homeOf, REAL_STADIUMS, stadiumById } from '../universe/stadiums.ts';
import { attendance, draw, fanBase, ticketPrice, type ClubEconomy } from './economy.ts';
import { openingDrainage, weatherOf } from './weather.ts';
import { attendanceAway, distance, expectedShows, nightFee, nightsPerYear, showKind, STADIUM, type Distance } from './stadium-rules.ts';

export const shift = (day: string, n: number): string => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const weekday = (day: string): number => new Date(`${day}T00:00:00Z`).getUTCDay();

/**
 * Dá casa a cada clube com estádio conhecido: a do cadastro real ou, sem ela, o estádio da ficha do clube, que passa a ser dele.
 * Só faz algo em universo que ainda não tem estádios, novo ou de antes deste módulo.
 */
export async function settleStadiums(tx: Tx, universeId: string): Promise<void> {
  if ((await tx.query('SELECT 1 FROM infrastructure.home WHERE universe_id = $1 LIMIT 1', [universeId])).rowCount) return;
  const { rows: clubs } = await tx.query<{ id: string; name: string; countryId: string; code: string; real: boolean; stadium: string | null; capacity: number | null; city: string | null; region: string | null }>(
    `SELECT c.id, c.name, c.country_id "countryId", k.code, c.content_origin = 'public' real, c.stadium_name stadium, c.stadium_capacity capacity, c.city, c.region
     FROM clubs.club c JOIN world.country k ON k.id = c.country_id WHERE c.universe_id = $1 ORDER BY c.id`, [universeId]);
  const stadiums = new Map<string, Record<string, unknown>>(), homes: { club_id: string; key: string; tenure: Tenure }[] = [], countries = new Map(clubs.filter((c) => c.real).map((c) => [c.code, c.countryId]));
  const add = (id: string): string => {
    const s = stadiumById(id);
    if (!stadiums.has(id)) stadiums.set(id, {
      key: id, country_id: countries.get(s.country), name: s.name, city: s.city, region: s.region, capacity: s.capacity, opened_year: s.opened, owner_kind: s.owner?.kind ?? null, owner_name: s.owner?.name ?? null,
      city_people: s.people, plan: s.plan, surface: s.surface ?? 'grass', drainage: openingDrainage(s.capacity), source: s.source, content_origin: 'public',
    });
    return id;
  };
  for (const c of clubs) {
    const real = c.real ? homeOf(c.code, c.name) : null;
    if (real) { homes.push({ club_id: c.id, key: add(real.stadium), tenure: real.tenure }); continue; }
    if (c.stadium === null || c.capacity === null) continue;
    const key = `clube:${c.name}`;
    // De quem é um estádio real sem ficha ninguém sabe: fica sem dono, e o clube o administra.
    stadiums.set(key, { key, country_id: c.countryId, name: c.stadium, city: c.city, region: c.region, capacity: c.capacity, surface: 'grass', drainage: openingDrainage(c.capacity), owner_kind: c.real ? null : 'club', owner_name: c.real ? null : c.name, content_origin: c.real ? 'public' : 'procedural' });
    homes.push({ club_id: c.id, key, tenure: c.real ? 'concession' : 'owner' });
  }
  // Os outros do cadastro são alternativa para quem perde a casa por um dia.
  for (const s of REAL_STADIUMS.stadiums) if (countries.has(s.country)) add(s.id);
  const list = [...stadiums.values()], ids = await reserve(tx, 'infrastructure.stadium', list.length), at = new Map(list.map((s, i) => [s['key'] as string, ids[i]!]));
  await insert(tx, 'infrastructure.stadium', list.map((s, i) => ({ id: ids[i], universe_id: universeId, ...s })));
  await insert(tx, 'infrastructure.home', homes.map((h) => ({ club_id: h.club_id, universe_id: universeId, stadium_id: at.get(h.key), tenure: h.tenure })));
  // A ficha do clube mostra a casa verdadeira também em universo antigo.
  await tx.query(`UPDATE clubs.club c SET stadium_name = s.name, stadium_capacity = s.capacity FROM infrastructure.home h JOIN infrastructure.stadium s ON s.id = h.stadium_id
    WHERE h.club_id = c.id AND c.universe_id = $1 AND (c.stadium_name, c.stadium_capacity) IS DISTINCT FROM (s.name, s.capacity)`, [universeId]);
}

/** O que o estádio muda nas contas de um clube. */
export interface Ground { /** Parte da manutenção que é dele. */ upkeep: number; /** Parte da bilheteria que paga de aluguel em casa. */ rent: number; /** Noites de show que espera por ano. */ nights: number }
export interface Grounds { stadiums: Map<string, Stadium>; homes: Map<string, Home>; /** Clubes que administram cada estádio. */ keepers: Map<string, Home[]>; nights: Map<string, number> }
export async function groundsOf(tx: Tx, universeId: string): Promise<Grounds> {
  const list = await stadiumsOf(tx, universeId), homes = await homesOf(tx, universeId), keepers = new Map<string, Home[]>();
  for (const h of homes) if (h.tenure !== 'tenant') keepers.set(h.stadiumId, [...(keepers.get(h.stadiumId) ?? []), h]);
  return { stadiums: new Map(list.map((s) => [s.id, s])), homes: new Map(homes.map((h) => [h.clubId, h])), keepers, nights: nightsPerYear(list) };
}
/** Sem casa no cadastro, tudo como se o estádio fosse do clube. */
export function groundOf(g: Grounds, clubId: string): Ground {
  const h = g.homes.get(clubId);
  if (!h) return { upkeep: 1, rent: 0, nights: 0 };
  const n = g.keepers.get(h.stadiumId)?.length ?? 0;
  return h.tenure === 'tenant' ? { upkeep: 0, rent: (h.rentPermille ?? STADIUM.rentPermille) / 1000, nights: 0 } : { upkeep: 1 / n, rent: 0, nights: (g.nights.get(h.stadiumId) ?? 0) / n };
}
/** Receita anual de shows que o clube pode esperar, em reais. */
export const showIncome = (g: Grounds, clubId: string, market: number): number => {
  const h = g.homes.get(clubId);
  return h ? expectedShows(groundOf(g, clubId).nights, g.stadiums.get(h.stadiumId)!.capacity, market) : 0;
};

/** Dias em que o estádio está tomado por um show, da montagem à limpeza. */
export const blocked = (s: Pick<Show, 'startsOn' | 'nights'>): { from: string; to: string } => ({ from: shift(s.startsOn, -STADIUM.setupDays), to: shift(s.startsOn, s.nights - 1 + STADIUM.cleanupDays) });
export const takes = (s: Pick<Show, 'startsOn' | 'nights'>, day: string): boolean => { const b = blocked(s); return b.from <= day && day <= b.to; };
/** Shows confirmados que tomam algum estádio nestes dias. */
export const confirmed = async (tx: Tx, universeId: string, from: string, to: string): Promise<Show[]> =>
  (await showsBetween(tx, universeId, shift(from, -STADIUM.cleanupDays), shift(to, STADIUM.setupDays))).filter((s) => s.answer === 'accepted');

/** Estádios fechados por obra no campo, com o último dia da obra. */
export const closedGrounds = async (tx: Tx, universeId: string): Promise<Map<string, string>> => new Map((await worksOf(tx, universeId)).filter((w) => w.closed).map((w) => [w.stadiumId, w.readyOn]));

/** Estádios livres para quem perdeu ou deixou a casa, do melhor para o pior: na cidade, no estado, no país; em cada um, o menor em que a torcida cabe. */
export function substitutes(g: Grounds, clubId: string, reputation: number, taken: (stadiumId: string) => boolean): { stadium: Stadium; distance: Distance }[] {
  const h = g.homes.get(clubId);
  if (!h) return [];
  const home = g.stadiums.get(h.stadiumId)!, wanted = fanBase(reputation) * .7, order: Distance[] = ['city', 'region', 'country'];
  return [...g.stadiums.values()].filter((s) => s.id !== home.id && s.countryId === home.countryId && !taken(s.id)).map((stadium) => ({ stadium, distance: distance(home, stadium) }))
    // Estádio muito pequeno só serve quando não há outro, mesmo que seja ao lado.
    .sort((a, b) => Number(a.stadium.capacity < wanted / 3) - Number(b.stadium.capacity < wanted / 3) || order.indexOf(a.distance) - order.indexOf(b.distance)
      || Number(a.stadium.capacity < wanted) - Number(b.stadium.capacity < wanted) || (a.stadium.capacity < wanted ? b.stadium.capacity - a.stadium.capacity : a.stadium.capacity - b.stadium.capacity) || (a.stadium.key < b.stadium.key ? -1 : 1));
}
/** O que este clube paga por jogar ali, em milésimos da bilheteria. */
export const rentFor = (g: Grounds, clubId: string, stadiumId: string): number => {
  if (g.keepers.get(stadiumId)?.some((k) => k.clubId === clubId)) return 0;
  // O que foi combinado vale só na própria casa; jogo levado a outro estádio paga o de costume.
  const home = g.homes.get(clubId);
  return (home?.stadiumId === stadiumId ? home.rentPermille : null) ?? STADIUM.rentPermille;
};

interface Game { id: string; home: string; away: string; name: string; reputation: number; visitor: number; friendly: boolean; stage: string | null; regulation: Regulation | null }
/** Decide onde cada jogo profissional do dia é jogado. Chamar na abertura do dia; repetir não tem efeito. */
export async function placeMatches(tx: Tx, u: UniverseClock): Promise<void> {
  const { rows: games } = await tx.query<Game>(
    `SELECT f.id, h.id home, a.id away, h.name, h.reputation, a.reputation visitor, f.edition_id IS NULL friendly, f.stage, r.body regulation
     FROM calendar.fixture f JOIN clubs.team ht ON ht.id = f.home_team_id AND ht.category = 'men_first' JOIN clubs.club h ON h.id = ht.club_id JOIN clubs.team at ON at.id = f.away_team_id JOIN clubs.club a ON a.id = at.club_id
     LEFT JOIN competitions.edition e ON e.id = f.edition_id LEFT JOIN competitions.regulation r ON r.id = e.regulation_id
     WHERE f.universe_id = $1 AND f.world_day = $2 AND NOT EXISTS (SELECT 1 FROM infrastructure.venue v WHERE v.fixture_id = f.id)
     ORDER BY h.reputation DESC, h.name COLLATE "C", a.name COLLATE "C"`, [u.id, u.day]);
  if (!games.length) return;
  const g = await groundsOf(tx, u.id), asked = await venueRequests(tx, games.map((x) => x.id));
  const digging = await closedGrounds(tx, u.id), busy = new Set((await confirmed(tx, u.id, u.day, u.day)).filter((s) => takes(s, u.day)).map((s) => s.stadiumId)), used = new Set<string>(), out: Venue[] = [];
  const free = (id: string): boolean => !busy.has(id) && !digging.has(id) && !used.has(id);
  const put = (x: Game, stadiumId: string, reason: VenueReason): void => { used.add(stadiumId); out.push({ fixtureId: x.id, stadiumId, reason, rentPermille: rentFor(g, x.home, stadiumId), weather: weatherOf(u.seed, u.day, g.stadiums.get(stadiumId)!) }); };
  // Quem reservou outro estádio e quem joga em campo neutro escolhem antes; depois, quem está em casa; por fim, quem ficou sem ela.
  const later: Game[] = [];
  for (const x of games) {
    const wish = asked.get(x.id), home = g.homes.get(x.home);
    if (wish && free(wish)) { put(x, wish, 'chosen'); continue; }
    if (home && isNeutral(x.regulation, x.stage)) {
      const own = new Set([home.stadiumId, g.homes.get(x.away)?.stadiumId]), at = g.stadiums.get(home.stadiumId)!;
      const spot = [...g.stadiums.values()].filter((s) => s.countryId === at.countryId && !own.has(s.id) && free(s.id)).sort((a, b) => b.capacity - a.capacity || (a.key < b.key ? -1 : 1))[0];
      if (spot) { put(x, spot.id, 'neutral'); continue; }
    }
    later.push(x);
  }
  const homeless: { x: Game; reason: VenueReason }[] = [];
  for (const x of later) {
    const home = g.homes.get(x.home);
    if (!home) continue; // estádio desconhecido: sem público registrado, como antes
    if (free(home.stadiumId)) {
      const bigger = await demand(x, home, g, free, u);
      if (bigger) put(x, bigger, 'demand'); else put(x, home.stadiumId, 'home');
    } else homeless.push({ x, reason: busy.has(home.stadiumId) ? 'show' : digging.has(home.stadiumId) ? 'works' : 'shared' });
  }
  for (const { x, reason } of homeless) {
    const next = substitutes(g, x.home, x.reputation, (id) => !free(id))[0];
    // Sem nenhum estádio livre no país, a casa recebe o jogo assim mesmo: partida nunca deixa de acontecer por falta de campo.
    put(x, next?.stadium.id ?? g.homes.get(x.home)!.stadiumId, next ? reason : 'home');
  }
  await recordVenues(tx, out);
}
/** Clube da IA com casa pequena leva alguns jogos grandes a um estádio maior do mesmo estado, se ganhar com isso. */
async function demand(x: Game, home: Home, g: Grounds, free: (id: string) => boolean, u: UniverseClock): Promise<string | null> {
  const own = g.stadiums.get(home.stadiumId)!;
  if (home.control !== 'ai' || x.friendly || x.visitor < STADIUM.bigVisitor || own.capacity >= fanBase(x.reputation) * STADIUM.smallHome || draw(`${u.seed}:casa-maior:${u.day}:${x.name}`) >= STADIUM.demandChance) return null;
  const c: ClubEconomy = { reputation: x.reputation, profile: 'conservative', tier: 1, capacity: own.capacity, market: 1 }, gate = { home: c, awayReputation: x.visitor, homeForm: null, awayForm: null, friendly: false, luck: .5 };
  const kept = attendance(gate) * (1 - rentFor(g, x.home, own.id) / 1000);
  let best: { id: string; net: number } | null = null;
  for (const s of g.stadiums.values()) {
    if (s.id === own.id || !free(s.id)) continue;
    const d = distance(own, s);
    if (d === 'country') continue;
    const net = attendanceAway(gate, s.capacity, d) * (1 - rentFor(g, x.home, s.id) / 1000);
    if (net > kept * STADIUM.demandGain && (!best || net > best.net)) best = { id: s.id, net };
  }
  return best?.id ?? null;
}

/**
 * No último dia do mês, os produtores procuram estádio para o mês que começa dali a dois. Clube da IA responde na hora: aceita se o aluguel paga o que
 * perde levando os jogos marcados a outro lugar. Pessoa tem alguns dias; sem resposta, a proposta vence. markets: tamanho do mercado de cada país.
 */
export async function seekShows(tx: Tx, u: { id: string; seed: string }, day: string, markets: ReadonlyMap<string, number>): Promise<void> {
  const g = await groundsOf(tx, u.id);
  const first = shift(day, 1), at = new Date(`${first}T00:00:00Z`), from = new Date(Date.UTC(at.getUTCFullYear(), at.getUTCMonth() + 1, 1)).toISOString().slice(0, 10), to = new Date(Date.UTC(at.getUTCFullYear(), at.getUTCMonth() + 2, 0)).toISOString().slice(0, 10);
  const days = Array.from({ length: Number(to.slice(8)) }, (_, i) => shift(from, i)).filter((d) => [4, 5, 6].includes(weekday(d)));
  const games = (await tx.query<{ home: string; day: string; reputation: number; tier: number }>(
    `SELECT t.club_id home, f.world_day::text "day", c.reputation, 1 tier FROM calendar.fixture f JOIN clubs.team t ON t.id = f.home_team_id AND t.category = 'men_first' JOIN clubs.club c ON c.id = t.club_id
     WHERE f.universe_id = $1 AND f.world_day BETWEEN $2::date - 5 AND $3::date + 5`, [u.id, from, to])).rows;
  const byStadium = new Map<string, typeof games>();
  for (const x of games) { const s = g.homes.get(x.home)?.stadiumId; if (s) byStadium.set(s, [...(byStadium.get(s) ?? []), x]); }
  const booked = [...await showsBetween(tx, u.id, shift(from, -7), shift(to, 7))].filter((s) => s.answer !== 'declined'), digging = await closedGrounds(tx, u.id), offers: NewShow[] = [];
  for (const s of g.stadiums.values()) {
    const nights = g.nights.get(s.id) ?? 0, luck = (what: string): number => draw(`${u.seed}:show:${from}:${s.key}:${what}`);
    // Cada produção faz em média 1,3 noite.
    for (let n = Math.floor(nights / 12 / 1.3 + luck('quantos')); n > 0; n--) {
      const kind = showKind(luck(`tipo${n}`), s.capacity), length = luck(`noites${n}`) < .75 ? 1 : 2, startsOn = days[Math.floor(luck(`dia${n}`) * days.length)]!, show = { startsOn, nights: length }, b = blocked(show);
      if ([...booked, ...offers].some((o) => o.stadiumId === s.id && blocked(o).from <= b.to && b.from <= blocked(o).to)) continue;
      if ((digging.get(s.id) ?? '') >= b.from) continue;
      const market = markets.get(s.countryId) ?? 1, fee = nightFee(kind, s.capacity, market, luck(`valor${n}`)) * length, keepers = g.keepers.get(s.id) ?? [], keeper = keepers.length ? keepers[Math.floor(luck(`clube${n}`) * keepers.length)]! : null;
      const clash = (byStadium.get(s.id) ?? []).filter((x) => b.from <= x.day && x.day <= b.to);
      // O que o administrador deixa de ganhar: o aluguel do estádio alheio e a torcida que não viaja.
      const lost = clash.filter((x) => x.home === keeper?.clubId).reduce((sum, x) => {
        const c: ClubEconomy = { reputation: x.reputation, profile: 'conservative', tier: x.tier, capacity: s.capacity, market };
        return sum + attendance({ home: c, awayReputation: 60, homeForm: null, awayForm: null, friendly: false, luck: .5 }) * ticketPrice(c) * (STADIUM.rentPermille / 1000 + .15);
      }, 0);
      const answer = keeper?.control === 'human' ? null : fee > lost * 1.2 ? 'accepted' as const : 'declined' as const;
      offers.push({ stadiumId: s.id, kind, startsOn, nights: length, answerBy: shift(day, STADIUM.answerDays), feeCents: BigInt(Math.round(fee / 1000)) * 100_000n || 100_000n, clubId: keeper?.clubId ?? null, answer });
    }
  }
  await offerShows(tx, u.id, day, offers);
}

/** Aluguel dos shows que acabam hoje, para o clube que os aceitou. Repetir não tem efeito. */
export async function showRevenue(tx: Tx, universeId: string, day: string): Promise<void> {
  const done = (await showsBetween(tx, universeId, day, day)).filter((s) => s.answer === 'accepted' && s.clubId !== null && shift(s.startsOn, s.nights - 1) === day);
  if (!done.length) return;
  const postings = done.map((s): Posting => ({
    clubId: s.clubId!, worldDay: day, description: s.nights > 1 ? `Aluguel do estádio para show: ${s.nights} noites` : 'Aluguel do estádio para show', idempotencyKey: `show:${s.id}`,
    entries: [{ account: 'cash', cents: BigInt(s.feeCents) }, { account: 'events', cents: -BigInt(s.feeCents) }],
  }));
  await openAccounts(tx, [...new Set(postings.map((p) => p.clubId))]);
  await postMany(tx, postings);
}
