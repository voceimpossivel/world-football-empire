import type { Tx } from '../../platform/db.ts';
import { seedOf } from '../../platform/seed.ts';
import { markUnderway, regulations } from '../../modules/competitions/contract.ts';
import { openCupSeason } from './divisions.ts';
import { rngOf } from './season-plan.ts';

const { AFC_2027, AFC_CHAMPIONS } = regulations;
interface Season { universeId: string; season: string; seed: string }
interface Pools { oeste: readonly string[]; leste: readonly string[] }

const open = async (tx: Tx, s: Season & { pools: Pools; regulation: regulations.Published }): Promise<{ editionId: string; created: boolean }> => openCupSeason(tx, {
  universeId: s.universeId, countryId: null, name: s.regulation.name, season: s.season, regulation: s.regulation, pools: { ...s.pools },
  drawSeed: BigInt(seedOf(s.seed, 'competitions', `AFC:${s.regulation.name}:${s.season}`)),
});
/** A de 2026–27, com seis rodadas já jogadas. Os clubes na ordem da tabela de cada região. */
export async function openAfc(tx: Tx, s: Season & { pools: Pools }): Promise<void> {
  await markUnderway(tx, (await open(tx, { ...s, regulation: AFC_2027 })).editionId);
}

/**
 * Sorteio de uma região. teams: do mais forte ao mais fraco. Devolve as quatro colunas em sequência, cada uma com um clube de cada pote. Quem é do mesmo
 * país não fica em colunas vizinhas, para não se enfrentar; se não houver como, com o mínimo de encontros. Puro.
 */
export function drawAfc(teams: readonly { id: string; country: string }[], shuffle: <T>(list: readonly T[]) => T[]): string[] {
  // Os potes seguem primeiro a ordem dentro do país: assim nenhum pote é de um país só.
  const rank = teams.map((t, i) => teams.slice(0, i).filter((x) => x.country === t.country).length);
  const line = teams.map((t, i) => ({ t, i })).sort((a, b) => rank[a.i]! - rank[b.i]! || a.i - b.i).map((x) => x.t), pots = [0, 4, 8, 12].map((i) => line.slice(i, i + 4));
  const orders = shuffle(permutations(4)), clash = (columns: readonly (readonly { country: string }[])[]): number =>
    columns.reduce((n, c, i) => n + c.reduce((m, t) => m + columns[(i + 1) % 4]!.filter((x) => x.country === t.country).length, 0), 0);
  let best: { id: string; country: string }[][] = [], least = Infinity;
  const go = (columns: { id: string; country: string }[][], pot: number): void => {
    const n = clash(columns);
    if (n >= least) return;
    if (pot === 4) { best = columns; least = n; return; }
    for (const o of orders) { go(columns.map((c, i) => [...c, pots[pot]![o[i]!]!]), pot + 1); if (least === 0) return; }
  };
  go([[], [], [], []], 0);
  return best.flatMap((c) => shuffle(c).map((t) => t.id));
}
const permutations = (n: number): number[][] => (n === 0 ? [[]] : permutations(n - 1).flatMap((p) => Array.from({ length: n }, (_, i) => [...p.slice(0, i), n - 1, ...p.slice(i)])));

/**
 * A temporada seguinte, num mundo que já tem o torneio. Espera o campeão e o fim das ligas do continente que atravessam o ano. Cada país mantém o número
 * de vagas: entram o campeão da Ásia e os mais bem colocados da última liga que acabou; sem liga encerrada no jogo, os mesmos clubes. Repetir não cria nada.
 * autumn: países cuja temporada vai de agosto a maio.
 */
export async function openNextAfc(tx: Tx, n: Season & { nextSeason: string; autumn: ReadonlySet<string> }): Promise<number> {
  const { rows: [past] } = await tx.query<{ champion: string | null; next: boolean; teams: { team: string; country: string; pool: string }[] }>(
    `SELECT e.champion_team_id::text champion, EXISTS (SELECT 1 FROM competitions.edition f WHERE f.competition_id = c.id AND f.season = $4) "next",
       (SELECT json_agg(json_build_object('team', x.team_id::text, 'country', x.country, 'pool', x.pool) ORDER BY x.seed) FROM competitions.entry x WHERE x.edition_id = e.id) teams
     FROM competitions.competition c JOIN competitions.edition e ON e.competition_id = c.id AND e.season = $3 WHERE c.universe_id = $1 AND c.country_id IS NULL AND c.name = $2`,
    [n.universeId, AFC_CHAMPIONS.name, n.season, n.nextSeason]);
  if (!past?.champion || past.next) return 0;
  const codes = [...new Set(past.teams.map((t) => t.country))];
  const waiting = await tx.query(
    `SELECT 1 FROM competitions.edition e JOIN competitions.competition c ON c.id = e.competition_id JOIN world.country k ON k.id = c.country_id
     WHERE c.universe_id = $1 AND c.category = 'men_first' AND c.tier = 1 AND k.code = ANY($2) AND k.id = ANY($3) AND e.season = $4 AND e.state <> 'finished' LIMIT 1`, [n.universeId, codes, [...n.autumn], n.season]);
  if (waiting.rowCount) return 0;
  const orders = new Map((await tx.query<{ code: string; order: string[] }>(
    `SELECT DISTINCT ON (k.code) k.code, ARRAY(SELECT s.team_id::text FROM competitions.final_standing s WHERE s.edition_id = e.id ORDER BY s.position) "order"
     FROM competitions.edition e JOIN competitions.competition c ON c.id = e.competition_id JOIN world.country k ON k.id = c.country_id
     WHERE c.universe_id = $1 AND c.category = 'men_first' AND c.tier = 1 AND k.code = ANY($2) AND e.state = 'finished' AND e.season <= $3 ORDER BY k.code, e.season DESC`, [n.universeId, codes, n.season])).rows.map((r) => [r.code, r.order]));
  const chosen = { oeste: [] as string[], leste: [] as string[] };
  for (const code of codes) {
    const had = past.teams.filter((t) => t.country === code), pool = had[0]!.pool as keyof Pools, champion = had.map((t) => t.team).filter((t) => t === past.champion);
    chosen[pool].push(...[...new Set([...champion, ...(orders.get(code) ?? []), ...had.map((t) => t.team)])].slice(0, had.length));
  }
  const { rows } = await tx.query<{ id: string; country: string }>(
    `SELECT t.id::text, k.code country FROM clubs.team t JOIN clubs.club c ON c.id = t.club_id JOIN world.country k ON k.id = c.country_id WHERE t.id = ANY($1) ORDER BY c.reputation DESC, k.code, c.name`, [[...chosen.oeste, ...chosen.leste]]);
  const rng = rngOf(n.seed, 'afc', n.nextSeason), draw = (l: readonly string[]): string[] => drawAfc(rows.filter((r) => l.includes(r.id)), (x) => rng.shuffle(x));
  return Number((await open(tx, { universeId: n.universeId, season: n.nextSeason, seed: n.seed, regulation: AFC_CHAMPIONS, pools: { oeste: draw(chosen.oeste), leste: draw(chosen.leste) } })).created);
}
