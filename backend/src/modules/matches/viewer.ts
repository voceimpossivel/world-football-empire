import type { Tx } from '../../platform/db.ts';
import { AppError } from '../../platform/errors.ts';
import { isWorldMember, rolesOf, seesUniverse } from '../permissions/contract.ts';
import type { MatchRow } from './service.ts';

export const SIDES = ['home', 'away'] as const;
export type TeamSheets = Record<'home' | 'away', { clubId: string; teamId: string; players: string[] }>;
/** mine: em quais lados a pessoa tem cargo. A prancheta de cada lado só aparece para ele. */
export interface Viewer { m: MatchRow; clubs: [string, string]; teams: [string, string]; mine: [boolean, boolean] }

/**
 * Quem pode ver, ao vivo ou depois: partida de competição é de qualquer pessoa com sessão; amistoso é só de quem tem
 * cargo em um dos dois clubes. Quem não pode ver recebe a mesma resposta de partida inexistente. Não trava a linha.
 */
export async function viewer(tx: Tx, matchId: string, userId: string): Promise<Viewer> {
  const r = (await tx.query<MatchRow & { home_team_id: string; away_team_id: string; home_club: string; away_club: string }>(
    `SELECT m.*, f.universe_id, f.edition_id, f.home_team_id, f.away_team_id, h.club_id home_club, a.club_id away_club
     FROM matches.match m JOIN calendar.fixture f ON f.id = m.fixture_id JOIN clubs.team h ON h.id = f.home_team_id JOIN clubs.team a ON a.id = f.away_team_id WHERE m.id = $1`, [matchId])).rows[0];
  if (!r) throw new AppError('match_not_found');
  const roles = new Set((await rolesOf(tx, userId)).map((x) => x.clubId));
  const mine: [boolean, boolean] = [roles.has(r.home_club), roles.has(r.away_club)];
  // Em universo particular, só quem tem cargo nele. Amistoso, só quem joga nele e os amigos do mesmo mundo.
  if ((r.edition_id === null && !mine[0] && !mine[1] && !(await isWorldMember(tx, userId, r.universe_id))) || !(await seesUniverse(tx, userId, r.universe_id))) throw new AppError('match_not_found');
  return { m: r, clubs: [r.home_club, r.away_club], teams: [r.home_team_id, r.away_team_id], mine };
}

export async function teamSheets(tx: Tx, v: Viewer): Promise<TeamSheets> {
  const line = (await tx.query<{ side: 0 | 1; player_id: string }>('SELECT side, player_id FROM matches.lineup WHERE match_id = $1 ORDER BY side, roster_index', [v.m.id])).rows;
  const team = (s: 0 | 1) => ({ clubId: v.clubs[s], teamId: v.teams[s], players: line.filter((l) => l.side === s).map((l) => l.player_id) });
  return { home: team(0), away: team(1) };
}
