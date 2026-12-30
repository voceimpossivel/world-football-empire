import type { Tx } from '../../platform/db.ts';
import { seedOf } from '../../platform/seed.ts';
import { regulations } from '../../modules/competitions/contract.ts';
import { openCupSeason } from './divisions.ts';
import { rngOf } from './season-plan.ts';

const { CONCACAF_CHAMPIONS, CONCACAF_HEADS } = regulations;
interface Season { universeId: string; season: string; seed: string }
interface Pools { fase1: readonly string[]; oitavas: readonly string[] }

/** Os clubes já na ordem do sorteio. */
export const openConcacaf = async (tx: Tx, s: Season & { pools: Pools }): Promise<number> => Number((await openCupSeason(tx, {
  universeId: s.universeId, countryId: null, name: CONCACAF_CHAMPIONS.name, season: s.season, regulation: CONCACAF_CHAMPIONS, pools: { ...s.pools },
  drawSeed: BigInt(seedOf(s.seed, 'competitions', `CONCACAF:${CONCACAF_CHAMPIONS.name}:${s.season}`)),
})).created);

/** Regiões que dão, cada uma, uma vaga direta nas oitavas. */
const REGIONS = [['MEX'], ['USA', 'CAN'], ['CRC', 'HON'], ['JAM', 'HAI']];

/**
 * Sorteio de uma temporada. teams: do mais forte ao mais fraco. direct: os cinco das oitavas. Os onze mais fortes dos outros decidem em casa contra os
 * onze mais fracos, evitando o mesmo país enquanto der, e os três primeiros ficam nos lugares de cabeça. Puro.
 */
export function drawConcacaf(teams: readonly { id: string; country: string }[], direct: readonly string[], shuffle: <T>(list: readonly T[]) => T[]): Pools {
  const rest = teams.filter((t) => !direct.includes(t.id)), half = rest.length / 2, strong = rest.slice(0, half), weak = rest.slice(half);
  const heads = shuffle(strong.slice(0, CONCACAF_HEADS.length)), others = shuffle(strong.slice(CONCACAF_HEADS.length));
  const hosts = strong.map((_, i) => (CONCACAF_HEADS.includes(i + 1) ? heads : others).shift()!);
  let best = weak, clashes = Infinity;
  for (let tries = 0; tries < 500 && clashes > 0; tries++) {
    const guests = shuffle(weak), n = guests.filter((g, i) => g.country === hosts[i]!.country).length;
    if (n < clashes) [best, clashes] = [guests, n];
  }
  return { fase1: hosts.flatMap((h, i) => [h.id, best[i]!.id]), oitavas: shuffle(direct) };
}

/**
 * A temporada seguinte, num mundo que já tem o torneio. Cada país mantém o número de vagas. Onde há liga no jogo, entram os mais bem colocados do ano;
 * nos outros, os mesmos clubes. Direto às oitavas: o campeão e o melhor de cada região, e, se o torneio não acabou, mais um do México. Repetir não cria nada.
 */
export async function openNextConcacaf(tx: Tx, n: Season & { nextSeason: string }): Promise<number> {
  const { rows: [past] } = await tx.query<{ champion: string | null; next: boolean; teams: { team: string; country: string }[] }>(
    `SELECT e.champion_team_id::text champion, EXISTS (SELECT 1 FROM competitions.edition f WHERE f.competition_id = c.id AND f.season = $4) "next",
       (SELECT json_agg(json_build_object('team', x.team_id::text, 'country', x.country) ORDER BY x.country, x.seed) FROM competitions.entry x WHERE x.edition_id = e.id) teams
     FROM competitions.competition c JOIN competitions.edition e ON e.competition_id = c.id AND e.season = $3 WHERE c.universe_id = $1 AND c.country_id IS NULL AND c.name = $2`,
    [n.universeId, CONCACAF_CHAMPIONS.name, n.season, n.nextSeason]);
  if (!past || past.next) return 0;
  const orders = new Map((await tx.query<{ code: string; order: string[] }>(
    // Liga que atravessa o ano: a última temporada que acabou.
    `SELECT DISTINCT ON (k.code) k.code, ARRAY(SELECT s.team_id::text FROM competitions.final_standing s WHERE s.edition_id = e.id ORDER BY s.position) "order"
     FROM competitions.edition e JOIN competitions.competition c ON c.id = e.competition_id JOIN world.country k ON k.id = c.country_id
     WHERE c.universe_id = $1 AND c.category = 'men_first' AND c.tier = 1 AND k.code = ANY($2) AND e.state = 'finished' AND e.season <= $3 ORDER BY k.code, e.season DESC`,
    [n.universeId, [...new Set(past.teams.map((t) => t.country))], n.season])).rows.map((r) => [r.code, r.order]));
  const byCountry = new Map<string, string[]>();
  for (const code of new Set(past.teams.map((t) => t.country))) {
    const had = past.teams.filter((t) => t.country === code).map((t) => t.team), champion = had.filter((t) => t === past.champion);
    byCountry.set(code, [...new Set([...champion, ...(orders.get(code) ?? []), ...had])].slice(0, had.length));
  }
  const all = [...byCountry.values()].flat(), { rows } = await tx.query<{ id: string; country: string }>(
    `SELECT t.id::text, k.code country FROM clubs.team t JOIN clubs.club c ON c.id = t.club_id JOIN world.country k ON k.id = c.country_id WHERE t.id = ANY($1) ORDER BY c.reputation DESC, k.code, c.name`, [all]);
  const direct = new Set<string>(past.champion === null ? [] : [past.champion]);
  for (const region of REGIONS) {
    // Entre países, o mais forte dos que lideram cada um.
    const leaders = region.flatMap((code) => (byCountry.get(code) ?? []).filter((t) => t !== past.champion).slice(0, 1)), first = rows.find((r) => leaders.includes(r.id));
    if (first) direct.add(first.id);
  }
  for (const t of byCountry.get('MEX') ?? []) if (direct.size < CONCACAF_CHAMPIONS.pools['oitavas']!) direct.add(t);
  const rng = rngOf(n.seed, 'concacaf', n.nextSeason);
  return openConcacaf(tx, { universeId: n.universeId, season: n.nextSeason, seed: n.seed, pools: drawConcacaf(rows, [...direct], (l) => rng.shuffle(l)) });
}
