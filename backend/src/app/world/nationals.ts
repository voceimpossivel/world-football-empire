import type { Tx } from '../../platform/db.ts';
import { createGrowthProfiles } from '../../modules/academy/contract.ts';
import { regulations } from '../../modules/competitions/contract.ts';
import { draftPlayer, type Position } from '../universe/generate.ts';
import { plain } from '../universe/names.ts';
import { nationNames } from '../universe/real-guests.ts';
import { insert, reserve } from '../universe/save.ts';
import { tally } from './season.ts';
import { rngOf, seedOf } from './season-plan.ts';
import type { UniverseClock } from '../../modules/world/contract.ts';
import { rating, SKILL_COLUMNS, type Candidate } from './lineup.ts';

const DAY = 86_400_000;
const time = (day: string): number => Date.parse(`${day}T00:00:00Z`), iso = (t: number): string => new Date(t).toISOString().slice(0, 10);
/** Datas FIFA de 2027: a segunda-feira em que começam e os dias de jogo, contados dela. Nos outros anos valem as mesmas semanas. */
const WINDOWS = [{ from: '2027-03-22', games: [4, 8] }, { from: '2027-06-07', games: [4, 8] }, { from: '2027-09-20', games: [4, 8, 11, 15] }, { from: '2027-11-08', games: [4, 8] }] as const;
/** A lista sai tantos dias antes da data. */
const NOTICE = 7;
/** Quem vai: goleiros, defensores, meias e atacantes. least: o mínimo de cada posição, que vem antes; o resto do setor é dos melhores que sobraram. */
const SQUAD: readonly (readonly [string, number, Readonly<Record<string, number>>])[] = [['GK', 3, {}], ['DEF', 9, { RB: 2, CB: 4, LB: 2 }], ['MID', 8, { DM: 2, CM: 2, AM: 1 }], ['ATT', 6, { RW: 1, LW: 1, ST: 2 }]];
/** País com menos profissionais aptos do que isto não forma seleção: seria um time de quem sobrou. */
export const POOL = 60;
/** O elenco mínimo de uma seleção com jogo oficial: quem falta em cada posição é inventado. */
const DEPTH: readonly (readonly [Position, number])[] = [['GK', 4], ['RB', 3], ['CB', 6], ['LB', 3], ['DM', 3], ['CM', 6], ['AM', 3], ['RW', 2], ['LW', 2], ['ST', 4]];
const LINE: Record<string, string> = { GK: 'GK', RB: 'DEF', CB: 'DEF', LB: 'DEF', DM: 'MID', CM: 'MID', AM: 'MID', RW: 'ATT', LW: 'ATT', ST: 'ATT' };
const level = (c: Candidate): number => rating({ ...c, condition: 1 }, c.position === 'DM' || c.position === 'AM' ? 'CM' : c.position);

/** A data FIFA cuja lista sai neste dia, com os dias dos jogos. */
export function windowCalledOn(day: string): { from: string; games: string[] } | null {
  const year = Number(day.slice(0, 4)), weeks = Math.round((Date.UTC(year, 0, 1) - Date.UTC(2027, 0, 1)) / DAY / 7) * 7;
  for (const w of WINDOWS) {
    const from = time(w.from) + weeks * DAY;
    if (iso(from - NOTICE * DAY) === day) return { from: iso(from), games: w.games.map((g) => iso(from + g * DAY)) };
  }
  return null;
}

/** Torneio de seleções fora das datas FIFA: a apresentação e a final. Quem o disputa fica com a seleção até cair. */
export interface NationalCup { name: string; from: string; to: string; /** As fases de grupos: até a última acabar, ninguém sabe ao certo quem segue. */ groups: string[] }
export const NATIONAL_CUPS: readonly NationalCup[] = ([[regulations.AFRICA_CUP, '2027-06-16'], [regulations.GOLD_CUP, '2027-06-16'], [regulations.ASIA_CUP, '2027-12-17'], [regulations.EURO, '2028-06-02']] as const).map(([c, from]) => ({ name: c.name, from, groups: c.stages.filter((s) => s.kind === 'groups').map((s) => s.key), to: Object.values(regulations.NATION_DATES[c.name]!).flat().sort().at(-1)! }));

/** A próxima data FIFA depois da convocação que já saiu: o dia da lista e o primeiro e o último dia. */
export function nextWindow(day: string, calledFrom: string | null, cups: readonly NationalCup[] = []): { calledOn: string; from: string; to: string } {
  for (let at = time(day); ; at += DAY) {
    const cup = cups.find((c) => c.from !== calledFrom && time(c.from) - NOTICE * DAY === at);
    if (cup) return { calledOn: iso(at), from: cup.from, to: cup.to };
    const w = windowCalledOn(iso(at));
    if (w && w.from !== calledFrom) return { calledOn: iso(at), from: w.from, to: w.games.at(-1)! };
  }
}

/** Os 26, do melhor ao pior em cada setor. Faltando gente num setor, completa com os melhores que sobraram. Nulo sem três goleiros ou sem 26. */
export function callUp(pool: readonly Candidate[]): Candidate[] | null {
  const best = [...pool].sort((a, b) => level(b) - level(a) || (BigInt(a.playerId) < BigInt(b.playerId) ? -1 : 1)), size = SQUAD.reduce((n, [, x]) => n + x, 0);
  const out = SQUAD.flatMap(([line, n, least]) => {
    const all = best.filter((c) => LINE[c.position] === line), sure = new Set(Object.entries(least).flatMap(([p, k]) => all.filter((c) => c.position === p).slice(0, k)));
    for (const c of all) if (sure.size < n) sure.add(c);
    return [...sure];
  });
  for (const c of best) if (out.length < size && c.position !== 'GK' && !out.includes(c)) out.push(c);
  return out.length === size && out.filter((c) => c.position === 'GK').length === 3 ? out : null;
}

/** Amistosos entre seleções de força parecida, sem repetir adversário na mesma data FIFA enquanto der. Pares por rodada; quem sobra descansa. */
export function friendlies(teams: readonly string[], rounds: number): [string, string][][] {
  const out: [string, string][][] = Array.from({ length: rounds }, () => []), full = teams.length - teams.length % 2;
  for (let from = 0; from < full;) {
    // Grupos de seis; os que sobram se juntam ao último, para ninguém ficar com um rival só.
    const size = full - from < 10 ? full - from : 6, group = teams.slice(from, from + size), rest = group.slice(1);
    for (let r = 0; r < rounds; r++) {
      const turn = r % rest.length, circle = [group[0]!, ...rest.slice(turn), ...rest.slice(0, turn)];
      for (let i = 0; i < size / 2; i++) { const a = circle[i]!, b = circle[size - 1 - i]!; out[r]!.push((r + i) % 2 ? [b, a] : [a, b]); }
    }
    from += size;
  }
  return out;
}

/** Sete dias antes de cada data FIFA ou torneio: convoca, e marca os amistosos das seleções que não têm outro jogo na data. Repetir no mesmo dia não faz nada. */
export async function nationalDay(tx: Tx, u: UniverseClock): Promise<number> {
  await sendHome(tx, u);
  const w = windowCalledOn(u.day);
  let games = w ? await call(tx, u, w, null) : 0;
  for (const c of NATIONAL_CUPS) if (iso(time(c.from) - NOTICE * DAY) === u.day) games += await call(tx, u, { from: c.from, games: [c.to] }, c.name);
  return games;
}

/** Quem caiu, ou já jogou tudo, volta ao clube: no torneio, a convocação acaba no dia seguinte ao último jogo da seleção, ou ao da fase de grupos. */
async function sendHome(tx: Tx, u: UniverseClock): Promise<void> {
  const cup = NATIONAL_CUPS.filter((c) => c.from < u.day && c.to >= u.day);
  if (!cup.length) return;
  await tx.query(`UPDATE academy.call_up c SET period = daterange(lower(c.period), $2::date) WHERE c.universe_id = $1 AND c.period @> $2::date AND lower(c.period) = ANY($3::date[]) AND lower(c.period) < $2::date
    AND NOT EXISTS (SELECT 1 FROM calendar.fixture f WHERE c.team_id IN (f.home_team_id, f.away_team_id) AND f.world_day >= $2::date AND f.world_day < upper(c.period))
    AND NOT EXISTS (SELECT 1 FROM competitions.entry n JOIN calendar.fixture f ON f.edition_id = n.edition_id JOIN competitions.edition e ON e.id = n.edition_id JOIN competitions.competition k ON k.id = e.competition_id
      WHERE n.team_id = c.team_id AND k.name = ANY($4) AND f.world_day >= $2::date AND f.world_day < upper(c.period) AND f.stage = ANY($5))`, [u.id, u.day, [...new Set(cup.map((c) => c.from))], cup.map((c) => c.name), [...new Set(cup.flatMap((c) => c.groups))]]);
}

/** cup: só as seleções deste torneio, sem amistosos. Nulo: todas, na data FIFA. */
async function call(tx: Tx, u: UniverseClock, w: { from: string; games: string[] }, cup: string | null): Promise<number> {
  const last = w.games.at(-1)!, teams = (await tx.query<{ id: string; code: string; country: string; games: number }>(
    `SELECT t.id, k.code, k.id country, (SELECT count(*)::int FROM calendar.fixture f WHERE t.id IN (f.home_team_id, f.away_team_id) AND f.world_day BETWEEN $2 AND $3)
       -- Inscrita num campeonato em que só estreia nesta data, com o sorteio à espera da fase anterior: também tem jogo.
       + (SELECT count(*)::int FROM competitions.entry n JOIN competitions.edition e ON e.id = n.edition_id AND e.state <> 'finished' JOIN calendar.stage_days s ON s.edition_id = e.id
          WHERE n.team_id = t.id AND s.stage = n.pool AND s.days && ARRAY(SELECT d::date FROM generate_series($2::date, $3::date, '1 day') d) AND NOT EXISTS (SELECT 1 FROM calendar.fixture f WHERE f.edition_id = e.id AND t.id IN (f.home_team_id, f.away_team_id))) games
     FROM clubs.team t JOIN world.country k ON k.id = t.country_id WHERE t.universe_id = $1 AND t.category = 'men_first'
       AND ($4::text IS NULL OR EXISTS (SELECT 1 FROM competitions.entry n JOIN competitions.edition e ON e.id = n.edition_id JOIN competitions.competition c ON c.id = e.competition_id
         WHERE n.team_id = t.id AND c.universe_id = $1 AND c.name = $4 AND e.season = left($2::text, 4)))
       AND NOT EXISTS (SELECT 1 FROM academy.call_up c WHERE c.team_id = t.id AND c.period && daterange($2::date, $3::date, '[]')) ORDER BY k.code`, [u.id, w.from, last, cup])).rows;
  if (!teams.length) return 0;
  // Seleção com jogo oficial conta também com quem está sem clube ou joga fora do jogo.
  const official = teams.filter((t) => t.games).map((t) => t.country);
  const fetch = async (countries: readonly string[]) => (await tx.query<Candidate & { country: string }>(
    `SELECT p.country_id country, p.id "playerId", p.position, p.secondary_positions secondary, p.height_cm "heightCm", false "foreign", coalesce(1 - c.fatigue / 10000.0, 1)::float8 condition, h.skills
     FROM players.player p LEFT JOIN academy.condition c ON c.player_id = p.id
     JOIN LATERAL (SELECT ${SKILL_COLUMNS} skills FROM players.attribute_history a WHERE a.player_id = p.id AND a.effective_on <= $2::date ORDER BY a.effective_on DESC LIMIT 1) h ON true
     WHERE p.universe_id = $1 AND p.country_id = ANY($3) AND (EXISTS (
         SELECT 1 FROM academy.squad_member s JOIN clubs.team t ON t.id = s.team_id AND t.category = 'men_first' AND t.club_id IS NOT NULL
         JOIN contracts.contract x ON x.player_id = s.player_id AND x.club_id = t.club_id AND x.period @> $2::date WHERE s.player_id = p.id AND s.period @> $2::date)
       OR (p.country_id = ANY($4) AND p.gender = 'men' AND p.birth_date <= $2::date - interval '18 years' AND (p.retired_on IS NULL OR p.retired_on > $2::date)
         AND NOT EXISTS (SELECT 1 FROM contracts.contract x WHERE x.player_id = p.id AND x.period @> $2::date))) AND NOT EXISTS (SELECT 1 FROM medical.injury i WHERE i.player_id = p.id AND (i.returned_on IS NULL OR i.returned_on > $2::date)) ORDER BY p.id`,
    [u.id, u.day, countries, official])).rows;
  const rows = await fetch(teams.map((t) => t.country));
  const pools = new Map<string, Candidate[]>(teams.map((t) => [t.country, []]));
  for (const { country, ...c } of rows) pools.get(country)!.push(c);
  // Quem tem jogo precisa de uma convocação montada: com o elenco de 60 e com as posições da lista. Falta de posição ou de gente completa-se com inventados.
  const short = teams.filter((t) => t.games && (pools.get(t.country)!.length < POOL || !callUp(pools.get(t.country)!))).map((t) => {
    const have = pools.get(t.country)!, byPosition = DEPTH.flatMap(([p, n]) => Array<Position>(Math.max(0, n - have.filter((c) => c.position === p).length)).fill(p));
    const more = Math.max(0, POOL - have.length - byPosition.length), cycle = DEPTH.flatMap(([p, n]) => Array<Position>(n).fill(p));
    return { ...t, missing: [...byPosition, ...Array.from({ length: more }, (_, i) => cycle[i % cycle.length]!)] };
  }).filter((t) => t.missing.length);
  if (short.length) {
    await complete(tx, u, short);
    for (const t of short) pools.set(t.country, []);
    for (const { country, ...c } of await fetch(short.map((t) => t.country))) pools.get(country)!.push(c);
  }
  const rng = rngOf(u.seed, 'nationals', cup ? `${w.from}:${cup}` : w.from), called: { team: string; players: Candidate[] }[] = [], free: { team: string; power: number }[] = [];
  for (const t of teams) {
    const pool = pools.get(t.country)!, squad = t.games || pool.length >= POOL ? callUp(pool) : null, luck = rng.u32() / 2 ** 32;
    if (!squad) { if (t.games) console.error(`alerta: a seleção ${t.code} segue sem convocação em ${u.day}; o jogo segue sem ela`); continue; }
    called.push({ team: t.id, players: squad });
    // Um pouco de sorte na ordem, para os rivais variarem de uma data para outra.
    if (!t.games && !cup) free.push({ team: t.id, power: squad.reduce((n, c) => n + level(c), 0) / squad.length + 6 * luck });
  }
  const pairs = friendlies(free.sort((a, b) => b.power - a.power).map((t) => t.team), w.games.length), playing = new Set([...teams.filter((t) => t.games).map((t) => t.id), ...pairs.flat(2)]), list = called.filter((c) => playing.has(c.team));
  await tx.query(`INSERT INTO academy.call_up (universe_id, team_id, player_id, period) SELECT $1, x.team, x.player, daterange($2::date, $3::date, '[]') FROM unnest($4::bigint[], $5::bigint[]) x (team, player)`,
    [u.id, w.from, last, list.flatMap((c) => c.players.map(() => c.team)), list.flatMap((c) => c.players.map((p) => p.playerId))]);
  const games = pairs.flatMap((r, i) => r.map(([home, away]) => ({ home, away, day: w.games[i]! })));
  await tx.query(`INSERT INTO calendar.fixture (universe_id, home_team_id, away_team_id, world_day) SELECT $1, x.home, x.away, x.day FROM unnest($2::bigint[], $3::bigint[], $4::date[]) x (home, away, day)`,
    [u.id, games.map((g) => g.home), games.map((g) => g.away), games.map((g) => g.day)]);
  return games.length;
}

/** Nível de um convocado inventado: na Europa, 66 no 20º do sorteio da Euro e 47 no último. Estimativa nossa. */
const levelOf = (code: string): number => {
  const i = regulations.EURO_RANKING.indexOf(code);
  if (i >= 0) return 66 - Math.max(0, i - 19) * 19 / 34;
  // Nos outros continentes, de 66 na mais forte a 44 na mais fraca.
  for (const all of [regulations.AFRICA_RANKING, regulations.CONCACAF_RANKING, regulations.ASIA_RANKING]) if (all.includes(code)) return 66 - all.indexOf(code) * 22 / (all.length - 1);
  return 55;
};
/** País com poucos atletas no jogo e jogo oficial marcado: inventa quem falta, para a seleção existir. Joga num clube que não está no jogo: fora do mercado e da virada de quem ficou sem clube. */
async function complete(tx: Tx, u: UniverseClock, teams: readonly { code: string; country: string; missing: readonly Position[] }[]): Promise<void> {
  const people = (await tx.query<{ name: string; country: string }>('SELECT full_name name, country_id country FROM players.player WHERE universe_id = $1', [u.id])).rows, used = new Set(people.map((p) => plain(p.name)));
  const drafts = teams.flatMap((t) => {
    const r = rngOf(u.seed, 'nationals-fill', `${u.day}:${t.code}`), local = tally(people.filter((p) => p.country === t.country).map((p) => p.name));
    const names = nationNames(t.code) ?? (local.given.length >= 20 && local.family.length >= 20 ? local : tally(people.map((p) => p.name)));
    return t.missing.map((position) => ({ country: t.country, d: draftPlayer(r, { country: 0, club: 0, category: 'men_first', position, age: 20 + r.u32() % 12, academy: 0, level: levelOf(t.code) + 3 * r.gauss() }, Number(u.day.slice(0, 4)), names, used) }));
  });
  const ids = await reserve(tx, 'players.player', drafts.length);
  await insert(tx, 'players.player', drafts.map(({ country, d }, i) => ({
    id: ids[i], universe_id: u.id, country_id: country, full_name: d.fullName, birth_date: d.birthDate, gender: 'men', preferred_foot: d.foot, height_cm: d.heightCm, content_origin: 'procedural', position: d.position, secondary_positions: d.secondary, outside: true,
  })));
  await insert(tx, 'players.attribute_history', drafts.map(({ d }, i) => ({ player_id: ids[i], effective_on: u.day, ...d.attributes })));
  await createGrowthProfiles(tx, u.id, u.day, drafts.map(({ d }, i) => ({ playerId: ids[i]!, seed: seedOf(u.seed, 'growth', `${d.fullName}|${d.birthDate}`), goalkeeper: d.position === 'GK' })));
}

/** Uma seleção principal por país do universo. */
export const createNationalTeams = async (tx: Tx, universeId: string): Promise<number> =>
  (await tx.query(`INSERT INTO clubs.team (universe_id, country_id, category) SELECT universe_id, id, 'men_first' FROM world.country WHERE universe_id = $1 ORDER BY id`, [universeId])).rowCount!;
