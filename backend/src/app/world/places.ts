import type { Tx } from '../../platform/db.ts';

/**
 * Quem disputa a temporada seguinte de um torneio continental de clubes, do mais forte ao mais fraco, cada um no caminho de entrada do país dele.
 * Espera o campeão e o fim das ligas dos participantes que atravessam o ano (autumn); até lá, e se a temporada já existe, nulo.
 * Quem está em taken já tem vaga em torneio mais forte e fica de fora. Cada país mantém o número de vagas: entram o campeão do torneio e os mais bem colocados da última liga que acabou; sem liga encerrada no jogo, os mesmos clubes.
 */
export async function nextEntrants(tx: Tx, n: { universeId: string; name: string; season: string; nextSeason: string; autumn: ReadonlySet<string>; taken?: readonly string[] }): Promise<{ id: string; country: string; pool: string }[] | null> {
  const { rows: [past] } = await tx.query<{ champion: string | null; next: boolean; teams: { team: string; country: string; pool: string }[] }>(
    `SELECT e.champion_team_id::text champion, EXISTS (SELECT 1 FROM competitions.edition f WHERE f.competition_id = c.id AND f.season = $4) "next",
       (SELECT json_agg(json_build_object('team', x.team_id::text, 'country', x.country, 'pool', x.pool) ORDER BY x.seed) FROM competitions.entry x WHERE x.edition_id = e.id) teams
     FROM competitions.competition c JOIN competitions.edition e ON e.competition_id = c.id AND e.season = $3 WHERE c.universe_id = $1 AND c.country_id IS NULL AND c.name = $2`,
    [n.universeId, n.name, n.season, n.nextSeason]);
  if (!past?.champion || past.next) return null;
  const codes = [...new Set(past.teams.map((t) => t.country))];
  const waiting = await tx.query(
    `SELECT 1 FROM competitions.edition e JOIN competitions.competition c ON c.id = e.competition_id JOIN world.country k ON k.id = c.country_id
     WHERE c.universe_id = $1 AND c.category = 'men_first' AND c.tier = 1 AND k.code = ANY($2) AND k.id = ANY($3) AND e.season = $4 AND e.state <> 'finished' LIMIT 1`, [n.universeId, codes, [...n.autumn], n.season]);
  if (waiting.rowCount) return null;
  const orders = new Map((await tx.query<{ code: string; order: string[] }>(
    `SELECT DISTINCT ON (k.code) k.code, ARRAY(SELECT s.team_id::text FROM competitions.final_standing s WHERE s.edition_id = e.id ORDER BY s.position) "order"
     FROM competitions.edition e JOIN competitions.competition c ON c.id = e.competition_id JOIN world.country k ON k.id = c.country_id
     WHERE c.universe_id = $1 AND c.category = 'men_first' AND c.tier = 1 AND k.code = ANY($2) AND e.state = 'finished' AND e.season <= $3 ORDER BY k.code, e.season DESC`, [n.universeId, codes, n.season])).rows.map((r) => [r.code, r.order]));
  const chosen = new Map<string, string>();
  for (const code of codes) {
    const had = past.teams.filter((t) => t.country === code), champion = had.map((t) => t.team).filter((t) => t === past.champion);
    for (const t of [...new Set([...champion, ...(orders.get(code) ?? []), ...had.map((x) => x.team)])].filter((t) => !n.taken?.includes(t)).slice(0, had.length)) chosen.set(t, had[0]!.pool);
  }
  const { rows } = await tx.query<{ id: string; country: string }>(
    `SELECT t.id::text, k.code country FROM clubs.team t JOIN clubs.club c ON c.id = t.club_id JOIN world.country k ON k.id = c.country_id WHERE t.id = ANY($1) ORDER BY c.reputation DESC, k.code, c.name`, [[...chosen.keys()]]);
  return rows.map((r) => ({ ...r, pool: chosen.get(r.id)! }));
}
/** Quem está inscrito nessa temporada de um torneio continental de clubes. Vazio: ela não abriu. */
export const enteredIn = async (tx: Tx, n: { universeId: string; name: string; season: string }): Promise<string[]> => (await tx.query<{ t: string }>(
  `SELECT x.team_id::text t FROM competitions.entry x JOIN competitions.edition e ON e.id = x.edition_id JOIN competitions.competition c ON c.id = e.competition_id
   WHERE c.universe_id = $1 AND c.country_id IS NULL AND c.name = $2 AND e.season = $3`, [n.universeId, n.name, n.season])).rows.map((r) => r.t);
