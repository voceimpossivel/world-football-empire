import type { Db } from '../platform/db.ts';
import { AppError } from '../platform/errors.ts';
import { conditionOf, nextFatigue, recoveryOf } from '../modules/academy/contract.ts';
import { injuriesOn } from '../modules/medical/contract.ts';
import { playersOn } from '../modules/players/contract.ts';
import { readable } from './management.ts';
import { snapshot } from './reads.ts';
import { squadState } from './world/day-note.ts';

/**
 * O que um jogo passado deixou em cada atleta da equipe: quem se machucou, condição e ânimo antes e depois, e em quantos dias o cansado
 * volta a estar bem. Os retratos diários só duram um mês: de jogo mais antigo, antes e depois vêm nulos.
 */
const shift = (day: string, n: number): string => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const two = (n: number | null | undefined): number | null => (n == null ? null : Math.round(100 * n) / 100 || 0);
/** "Bem" é condição a partir disto; a estimativa supõe o treino padrão e nenhum jogo no meio. */
export const FIT = .9;
const USUAL_INTENSITY = 50, HORIZON = 30;

export const matchReport = (db: Db, userId: string, teamId: string, fixtureId: string) => snapshot(db, async (tx) => {
  const { team } = await readable(tx, userId, teamId, 'lineup.edit');
  const match = (await tx.query<{ matchId: string; day: string; side: number }>(
    `SELECT m.id "matchId", f.world_day::text "day", (f.away_team_id = $1)::int side FROM calendar.fixture f JOIN matches.match m ON m.fixture_id = f.id AND m.status = 'completed'
     WHERE f.id = $2 AND $1 IN (f.home_team_id, f.away_team_id)`, [team.id, fixtureId])).rows[0];
  if (!match) throw new AppError('match_not_found');
  const line = (await tx.query<{ player: string; minutes: number; stamina: number }>(
    `SELECT l.player_id player, coalesce(s.minutes, 0) minutes, l.stamina::float8 stamina FROM matches.lineup l
     LEFT JOIN matches.player_stats s ON s.match_id = l.match_id AND s.player_id = l.player_id WHERE l.match_id = $1 AND l.side = $2 ORDER BY l.roster_index`, [match.matchId, match.side])).rows;
  const ids = line.map((l) => l.player), after = shift(match.day, 1);
  const notes = (await tx.query<{ player: string; day: string; condition: number | null; morale: number | null }>(
    'SELECT player_id player, day::text "day", condition, morale FROM squad.day_note WHERE team_id = $1 AND player_id = ANY($2::bigint[]) AND day >= $3::date ORDER BY day', [team.id, ids, match.day])).rows;
  const note = (player: string, day: string) => notes.find((n) => n.player === player && n.day === day);
  // No dia seguinte ao jogo o retrato pode ainda não existir: vale o estado de agora.
  const live = team.currentDay === after ? new Map((await squadState(tx, [team.id], after)).get(team.id)!.map((s) => [s.playerId, s])) : new Map<string, { condition: number | null; morale: number | null }>();
  const hurt = await injuriesOn(tx, ids, after);
  const struck = new Set((await tx.query<{ p: string }>('SELECT player_id p FROM medical.injury WHERE match_id = $1', [match.matchId])).rows.map((r) => r.p));
  const people = new Map((await playersOn(tx, ids, match.day)).map((p) => [p.id, p]));
  const players = line.map((l) => {
    const was = note(l.player, match.day), now = note(l.player, after) ?? live.get(l.player), person = people.get(l.player)!;
    const injury = struck.has(l.player) ? hurt.get(l.player) : undefined;
    let daysToFit: number | null = null;
    if (!struck.has(l.player) && now?.condition != null && now.condition < FIT) {
      const known = notes.find((n) => n.player === l.player && n.day > after && n.condition !== null && n.condition >= FIT);
      if (known) daysToFit = (Date.parse(known.day) - Date.parse(match.day)) / 86_400_000;
      else {
        // O fôlego da súmula é o do atributo, de 0 a 1.
        const recovery = recoveryOf((Date.parse(match.day) - Date.parse(person.birthDate)) / 86_400_000, Math.round(l.stamina * 100));
        let fatigue = Math.round((1 - now.condition) * 10_000), days = 1;
        while (conditionOf(fatigue) < FIT && days < HORIZON) { fatigue = nextFatigue(fatigue, 0, USUAL_INTENSITY, recovery); days++; }
        daysToFit = days;
      }
    }
    return {
      playerId: l.player, name: person.name, position: person.position, minutes: l.minutes,
      condition: { before: two(was?.condition), after: two(now?.condition) }, morale: { before: two(was?.morale), after: two(now?.morale) },
      hurt: injury ? { type: injury.type, severity: injury.severity, expectedFrom: injury.expectedFrom, expectedTo: injury.expectedTo } : null,
      daysToFit,
    };
  });
  return { teamId: team.id, fixtureId, day: match.day, players };
});
export type MatchReport = Awaited<ReturnType<typeof matchReport>>;
