import type { Tx } from '../../platform/db.ts';
import { seedOf } from '../../platform/seed.ts';
import { regulations, type Opening } from '../../modules/competitions/contract.ts';
import { openCupSeason } from './divisions.ts';

const { EUROPE, EUROPE_CUPS, EUROPE_SINGLE, UEFA, WORLD_CALENDAR } = regulations;
interface Season { universeId: string; season: string; seed: string }

/** Um torneio da Uefa, com os 36 clubes do mais forte ao mais fraco. opening: só na temporada que o mundo pega no meio. */
export const openUefaSeason = async (tx: Tx, s: Season & { regulation: regulations.Published; clubs: readonly string[]; opening?: Opening }): Promise<number> => Number((await openCupSeason(tx, {
  universeId: s.universeId, countryId: null, name: s.regulation.name, season: s.season, regulation: s.regulation, pools: { clubes: s.clubs },
  drawSeed: BigInt(seedOf(s.seed, 'competitions', `UEFA:${s.regulation.name}:${s.season}`)), ...(s.opening ? { opening: s.opening } : {}),
})).created);

/** Quem fica com as vagas de um país. order: da melhor à pior colocação na liga. Puro. */
export function placesOf(order: readonly string[], n: readonly [number, number, number], won: { /** Campeões da Liga dos Campeões e da Liga Europa que são do país. */ top: readonly string[]; /** Campeão da copa nacional, e o da Liga Conferência se for do país. */ second: readonly string[] }): [string[], string[], string[]] {
  // Campeão europeu fora da zona ocupa a última vaga do país, e não uma a mais.
  const holders = won.top.slice(0, n[0]), first = [...order.filter((t) => !holders.includes(t)).slice(0, n[0] - holders.length), ...holders];
  const unique = (l: readonly string[], out: readonly string[]): string[] => [...new Set(l)].filter((t) => !out.includes(t));
  const second = unique([...won.second, ...order], first).slice(0, n[1]), third = unique([...won.second, ...order], [...first, ...second]).slice(0, n[2]);
  return [first, second, third];
}

/**
 * Os três torneios da temporada seguinte, quando os desta acabaram e todas as ligas de onde saem as vagas já reabriram. Cada país mantém o número de
 * vagas que tinha. País sem liga no jogo não tem como classificar outro clube: os que estavam seguem, do mais forte ao mais fraco. Repetir não cria nada.
 */
export async function openNextUefa(tx: Tx, n: { universeId: string; season: string; nextSeason: string; seed: string }): Promise<number> {
  const { rows } = await tx.query<{ name: string; champion: string | null; next: boolean; teams: { team: string; country: string }[] }>(
    `SELECT c.name, e.champion_team_id::text champion, EXISTS (SELECT 1 FROM competitions.edition f WHERE f.competition_id = c.id AND f.season = $3) "next",
       (SELECT json_agg(json_build_object('team', x.team_id::text, 'country', x.country) ORDER BY x.seed) FROM competitions.entry x WHERE x.edition_id = e.id) teams
     FROM competitions.competition c JOIN competitions.edition e ON e.competition_id = c.id AND e.season = $2 WHERE c.universe_id = $1 AND c.country_id IS NULL AND c.name = ANY($4)`,
    [n.universeId, n.season, n.nextSeason, UEFA.map((r) => r.name)]);
  const now = UEFA.map((r) => rows.find((x) => x.name === r.name));
  if (now.some((x) => !x?.champion || x.next)) return 0;
  const past = now as { champion: string; teams: { team: string; country: string }[] }[];
  // A copa que dá vaga na Liga Europa é a principal de cada país, a primeira da lista dele.
  const main = [...EUROPE, ...EUROPE_SINGLE].flatMap((e) => EUROPE_CUPS.filter((c) => c.code === e.code).slice(0, 1));
  const leagues = (await tx.query<{ code: string; open: boolean; order: string[]; extra: string | null; cup: string | null }>(
    // Liga de ano civil: as vagas saem da temporada que acabou em dezembro, e não há o que esperar.
    `SELECT k.code, k.code = ANY($7) OR EXISTS (SELECT 1 FROM competitions.edition f WHERE f.competition_id = c.id AND f.season = $3) open,
       ARRAY(SELECT s.team_id::text FROM competitions.final_standing s WHERE s.edition_id = e.id ORDER BY s.position) "order",
       (SELECT a.team_id::text FROM competitions.award a WHERE a.edition_id = e.id AND a.award = 'vaga_europeia') extra,
       (SELECT f.champion_team_id::text FROM competitions.edition f JOIN competitions.competition d ON d.id = f.competition_id JOIN unnest($4::text[], $5::text[]) u(code, name) ON u.code = k.code AND u.name = d.name
        WHERE d.universe_id = $1 AND d.country_id = k.id AND f.season = $2) cup
     FROM competitions.competition c JOIN world.country k ON k.id = c.country_id JOIN competitions.edition e ON e.competition_id = c.id AND e.season = CASE WHEN k.code = ANY($7) THEN $8 ELSE $2 END
     WHERE c.universe_id = $1 AND c.category = 'men_first' AND c.tier = 1 AND e.regulation_id IS NOT NULL AND (k.code = ANY($6) OR k.code = ANY($7)) ORDER BY k.code`,
    [n.universeId, n.season, n.nextSeason, main.map((c) => c.code), main.map((c) => c.next.name), [...EUROPE, ...EUROPE_SINGLE].map((e) => e.code), WORLD_CALENDAR.map((e) => e.code), String(Number(n.season) - 1)])).rows;
  if (leagues.some((l) => !l.open)) return 0;
  // Quem ganhou o jogo extra pela vaga passa à colocação que ela vale.
  for (const l of leagues) { const place = EUROPE_SINGLE.find((x) => x.code === l.code)?.extra?.place; if (place && l.extra) { l.order = l.order.filter((t) => t !== l.extra); l.order.splice(place - 1, 0, l.extra); } }
  const strength = new Map((await tx.query<{ id: string; country: string }>(
    `SELECT t.id::text, k.code country FROM clubs.team t JOIN clubs.club c ON c.id = t.club_id JOIN world.country k ON k.id = c.country_id WHERE c.universe_id = $1 AND t.category = 'men_first' ORDER BY c.reputation DESC, c.name`, [n.universeId])).rows.map((r, i) => [r.id, { at: i, country: r.country }]));
  const byStrength = (a: string, b: string): number => strength.get(a)!.at - strength.get(b)!.at, next: [string[], string[], string[]] = [[], [], []];
  for (const code of [...new Set(past.flatMap((p) => p.teams.map((t) => t.country)))].sort()) {
    const l = leagues.find((x) => x.code === code), had = past.map((p) => p.teams.filter((t) => t.country === code).map((t) => t.team)), here = (team: string | null): string[] => (team !== null && strength.get(team)?.country === code ? [team] : []);
    const top = [...new Set([...here(past[0]!.champion), ...here(past[1]!.champion)])];
    const places = placesOf(l?.order ?? had.flat().sort(byStrength), had.map((x) => x.length) as [number, number, number], { top, second: [...(l?.cup ? [l.cup] : []), ...here(past[2]!.champion)] });
    for (const [i, teams] of places.entries()) next[i]!.push(...teams);
  }
  let made = 0;
  for (const [i, regulation] of UEFA.entries()) made += await openUefaSeason(tx, { universeId: n.universeId, season: n.nextSeason, seed: n.seed, regulation, clubs: next[i]!.sort(byStrength) });
  return made;
}
