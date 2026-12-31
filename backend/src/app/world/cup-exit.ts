import type { Tx } from '../../platform/db.ts';
import { bracket, stagedProgress } from '../../modules/competitions/contract.ts';
import { cupCalendar } from '../../modules/calendar/contract.ts';

/** Onde a equipe parou: a fase, a rodada de mata-mata (nula se caiu em grupo), quem a tirou (nulo se foi a tabela) e, caindo na tabela, o lugar no grupo. */
export interface CupExit { stage: string | null; round: number | null; byTeamId: string | null; position: number | null }

/** Em copa simples o nome da fase sai de quantas faltam até a final; antes das oitavas fica só o número. */
const LAST_STAGES = ['final', 'semifinal', 'quartas', 'oitavas'];

/**
 * Eliminação de uma copa ou torneio em fases. Nula enquanto a equipe segue viva, se foi campeã, ou em liga.
 * Perder um confronto ou ficar fora de um grupo só elimina quando não sobra jogo marcado para a equipe na edição.
 */
export async function cupExitOf(tx: Tx, e: { id: string; format: string; championTeamId: string | null; finished: boolean }, teamId: string): Promise<CupExit | null> {
  if (e.format === 'league' || e.championTeamId === teamId) return null;
  const pending = await tx.query(
    `SELECT 1 FROM calendar.fixture f WHERE f.edition_id = $1 AND $2 IN (f.home_team_id, f.away_team_id) AND NOT EXISTS (SELECT 1 FROM competitions.result r WHERE r.edition_id = f.edition_id AND r.home_team_id = f.home_team_id AND r.away_team_id = f.away_team_id AND r.attempt = f.attempt) LIMIT 1`, [e.id, teamId]);
  if (pending.rows.length) return null;
  const ties = await bracket(tx, e.id), mine = ties.filter((x) => x.homeTeamId === teamId || x.awayTeamId === teamId), last = mine.at(-1);
  const stages = e.format === 'staged' ? (await stagedProgress(tx, e.id)).stages : [];
  const stageOfRound = (round: number) => stages.findIndex((s) => s.kind === 'knockout' && round >= s.firstRound && round < s.firstRound + s.rounds);
  const lost = last && last.winnerTeamId !== null && last.winnerTeamId !== teamId;
  // A fase mais adiantada em que a equipe esteve, em grupo ou em confronto.
  const reached = Math.max(last ? stageOfRound(last.round) : -1, stages.findLastIndex((s) => s.groups.some((g) => g.some((r) => r.teamId === teamId))));
  const lostThere = lost && (reached < 0 || stageOfRound(last.round) === reached);
  if (lostThere) {
    const rounds = e.format === 'cup' ? (await cupCalendar(tx, e.id)).rounds : null;
    return { stage: stages[reached]?.key ?? (rounds === null ? null : LAST_STAGES[rounds - last.round] ?? null), round: last.round, byTeamId: last.winnerTeamId, position: null };
  }
  if (reached < 0) return null;
  // Caiu na tabela: a fase acabou e a seguinte já foi montada sem ela, ou o torneio terminou.
  const stage = stages[reached]!, drawn = stages.slice(reached + 1).some((s) => s.groups.some((g) => g.length) || ties.some((t) => t.round >= s.firstRound && t.round < s.firstRound + s.rounds));
  const position = stage.groups.flatMap((g) => g).find((r) => r.teamId === teamId)?.position ?? null;
  return stage.done && (drawn || e.finished) ? { stage: stage.key, round: null, byTeamId: null, position } : null;
}
