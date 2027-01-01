import type { Tx } from '../../platform/db.ts';

/** Na ordem dos códigos do motor. */
export const FORMATIONS = ['4-4-2', '4-3-3', '3-5-2'] as const;
/** Nulo: sem ordem, vale o padrão do motor. */
export interface LineupOrders { formation: (typeof FORMATIONS)[number] | null; line: number | null; width: number | null; intensity: number | null }
export interface PreferredLineup {
  teamId: string; version: number;
  /** 0 a 10: titulares. Dali em diante: reservas. */
  playerIds: string[];
  orders: LineupOrders; updatedBy: string; updatedAt: string;
}

/** As ordens como comandos do motor, na ordem em que devem entrar. */
export function openingOrders(o: LineupOrders): { type: number; a: number; b: number }[] {
  const values = [o.formation && FORMATIONS.indexOf(o.formation), o.line, o.width, o.intensity];
  return values.flatMap((a, type) => (a === null ? [] : [{ type, a, b: 0 }]));
}

export async function preferredLineups(tx: Tx, teamIds: readonly string[]): Promise<PreferredLineup[]> {
  const { rows } = await tx.query<{ team_id: string; version: number; formation: number | null; line: number | null; width: number | null; intensity: number | null; updated_by: string; updated_at: Date; players: string[] }>(
    `SELECT l.*, (SELECT array_agg(p.player_id::text ORDER BY p.slot) FROM matches.preferred_player p WHERE p.team_id = l.team_id) players
     FROM matches.preferred_lineup l WHERE l.team_id = ANY($1) ORDER BY l.team_id`, [teamIds]);
  return rows.map((r) => ({
    teamId: r.team_id, version: r.version, playerIds: r.players, updatedBy: r.updated_by, updatedAt: r.updated_at.toISOString(),
    orders: { formation: r.formation === null ? null : FORMATIONS[r.formation]!, line: r.line, width: r.width, intensity: r.intensity },
  }));
}

/** version é a que o autor leu; 0 se ainda não havia nenhuma. false: alguém gravou antes. Quem pode gravar é decidido fora daqui. */
export async function savePreferred(tx: Tx, l: { teamId: string; universeId: string; version: number; playerIds: readonly string[]; orders: LineupOrders; userId: string }): Promise<boolean> {
  const o = l.orders, values = [l.teamId, l.universeId, o.formation && FORMATIONS.indexOf(o.formation), o.line, o.width, o.intensity, l.userId];
  const { rowCount } = l.version === 0
    ? await tx.query(`INSERT INTO matches.preferred_lineup (team_id, universe_id, version, formation, line, width, intensity, updated_by)
        VALUES ($1,$2,1,$3,$4,$5,$6,$7) ON CONFLICT DO NOTHING`, values)
    : await tx.query(`UPDATE matches.preferred_lineup SET version = version + 1, formation = $3, line = $4, width = $5, intensity = $6, updated_by = $7, updated_at = now()
        WHERE team_id = $1 AND universe_id = $2 AND version = $8`, [...values, l.version]);
  if (!rowCount) return false;
  await tx.query('DELETE FROM matches.preferred_player WHERE team_id = $1', [l.teamId]);
  await tx.query('INSERT INTO matches.preferred_player (team_id, universe_id, slot, player_id) SELECT $1, $2, n - 1, id FROM unnest($3::bigint[]) WITH ORDINALITY x (id, n)',
    [l.teamId, l.universeId, l.playerIds]);
  return true;
}

/** O clube mudou de mãos: a escolha de quem saiu não vale mais. */
export async function forgetLineups(tx: Tx, clubId: string): Promise<void> {
  for (const table of ['helper_off', 'kept_player'])
    await tx.query(`DELETE FROM matches.${table} WHERE team_id IN (SELECT id FROM clubs.team WHERE club_id = $1)`, [clubId]);
  await tx.query('DELETE FROM matches.preferred_lineup WHERE team_id IN (SELECT id FROM clubs.team WHERE club_id = $1)', [clubId]);
}

/** A comissão nas partidas de um clube de pessoa: se faz trocas e poupa (auto) e quem nunca sai (keep). Sem nada gravado: ligada e ninguém marcado. */
export interface Helper { auto: boolean; keep: ReadonlySet<string> }
export async function helpers(tx: Tx, teamIds: readonly string[]): Promise<(teamId: string) => Helper> {
  const off = new Set((await tx.query<{ t: string }>('SELECT team_id t FROM matches.helper_off WHERE team_id = ANY($1)', [teamIds])).rows.map((r) => r.t));
  const keep = new Map<string, Set<string>>();
  for (const r of (await tx.query<{ t: string; p: string }>('SELECT team_id t, player_id p FROM matches.kept_player WHERE team_id = ANY($1) ORDER BY player_id', [teamIds])).rows)
    keep.set(r.t, (keep.get(r.t) ?? new Set()).add(r.p));
  return (teamId) => ({ auto: !off.has(teamId), keep: keep.get(teamId) ?? new Set() });
}

export async function saveHelper(tx: Tx, h: { teamId: string; universeId: string; auto: boolean; keep: readonly string[] }): Promise<void> {
  await tx.query('DELETE FROM matches.helper_off WHERE team_id = $1', [h.teamId]);
  if (!h.auto) await tx.query('INSERT INTO matches.helper_off (universe_id, team_id) VALUES ($1, $2)', [h.universeId, h.teamId]);
  await tx.query('DELETE FROM matches.kept_player WHERE team_id = $1', [h.teamId]);
  await tx.query('INSERT INTO matches.kept_player (universe_id, team_id, player_id) SELECT $1, $2, x FROM unnest($3::bigint[]) x', [h.universeId, h.teamId, h.keep]);
}
