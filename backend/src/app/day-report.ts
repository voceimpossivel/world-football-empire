import type { Db } from '../platform/db.ts';
import { suspendedNext } from '../modules/discipline/contract.ts';
import { ATTRIBUTES, playersOn } from '../modules/players/contract.ts';
import { assistantPlansFrom, restsEnded } from '../modules/academy/contract.ts';
import { injuriesOn } from '../modules/medical/contract.ts';
import { readable } from './management.ts';
import { snapshot } from './reads.ts';
import { REASONS, squadState } from './world/day-note.ts';

/**
 * O boletim do elenco: o que mudou desde ontem e por quê. Só entra quem tem o que contar: cansou ou recuperou, mudou de ânimo, machucou ou voltou,
 * jogou, ou evoluiu. Sem retrato de ontem (primeiro dia, ou equipe recém-assumida) vêm só o jogo e a evolução.
 */
const shift = (day: string, n: number): string => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const two = (n: number): number => Math.round(100 * n) / 100 || 0;
/** Abaixo disto a mudança não aparece na tela. */
export const WORTH = { condition: .03, morale: .03 };
/** Jogo a até tantos dias: quem está abaixo desta condição entra no aviso. */
export const SOON = { days: 3, condition: .75 };

export const dayReport = (db: Db, userId: string, teamId: string) => snapshot(db, async (tx) => {
  const { team } = await readable(tx, userId, teamId, 'lineup.edit');
  const day = team.currentDay, since = shift(day, -1);
  const now = (await squadState(tx, [team.id], day)).get(team.id)!, ids = now.map((s) => s.playerId);
  const before = new Map((await tx.query<{ player: string; condition: number | null; morale: number | null; reasons: { code: string; effect: number }[]; injured: boolean }>(
    'SELECT player_id player, condition, morale, reasons, injured FROM squad.day_note WHERE team_id = $1 AND day = $2', [team.id, since])).rows.map((r) => [r.player, r]));
  const match = (await tx.query<{ fixtureId: string; matchId: string; opponent: string; home: boolean; goalsFor: number; goalsAgainst: number }>(
    `SELECT f.id "fixtureId", m.id "matchId", c.name opponent, f.home_team_id = $1 home,
       CASE WHEN f.home_team_id = $1 THEN m.home_score ELSE m.away_score END "goalsFor", CASE WHEN f.home_team_id = $1 THEN m.away_score ELSE m.home_score END "goalsAgainst"
     FROM calendar.team_day d JOIN calendar.fixture f ON f.id = d.fixture_id JOIN matches.match m ON m.fixture_id = f.id AND m.status = 'completed' AND m.home_score IS NOT NULL
     JOIN clubs.team o ON o.id = CASE WHEN f.home_team_id = $1 THEN f.away_team_id ELSE f.home_team_id END JOIN clubs.club c ON c.id = o.club_id
     WHERE d.team_id = $1 AND d.world_day = $2`, [team.id, since])).rows[0] ?? null;
  const played = new Map(match ? (await tx.query<{ player: string; starter: boolean; minutes: number; goals: number; assists: number; rating: number | null; condition: number | null; morale: number | null }>(
    `SELECT s.player_id player, s.starter, s.minutes, s.goals, s.assists, s.rating::float8 rating, l.condition, l.morale
     FROM matches.player_stats s JOIN matches.lineup l ON l.match_id = s.match_id AND l.player_id = s.player_id WHERE s.match_id = $1 AND s.minutes > 0`, [match.matchId])).rows.map((r) => [r.player, r]) : []);
  // Evolução gravada de ontem para hoje, contra o registro anterior do mesmo atleta.
  const gained = new Map((await tx.query<{ player: string; now: Record<string, number>; before: Record<string, number> }>(
    `SELECT h.player_id player, to_jsonb(h) now, to_jsonb(p) before FROM players.attribute_history h
     JOIN LATERAL (SELECT * FROM players.attribute_history x WHERE x.player_id = h.player_id AND x.effective_on < h.effective_on ORDER BY x.effective_on DESC LIMIT 1) p ON true
     WHERE h.player_id = ANY($1::bigint[]) AND h.effective_on BETWEEN $2::date AND $3::date ORDER BY h.effective_on`, [ids, since, day])).rows.map((r) => [r.player,
    ATTRIBUTES.map((attribute) => ({ attribute, delta: r.now[attribute]! - r.before[attribute]! })).filter((x) => x.delta !== 0)]));
  const next = (await tx.query<{ day: string; opponent: string }>(
    `SELECT d.world_day::text "day", c.name opponent FROM calendar.team_day d JOIN calendar.fixture f ON f.id = d.fixture_id
     JOIN clubs.team o ON o.id = CASE WHEN f.home_team_id = $1 THEN f.away_team_id ELSE f.home_team_id END JOIN clubs.club c ON c.id = o.club_id
     WHERE d.team_id = $1 AND d.world_day >= $2::date AND d.world_day <= $2::date + $3::int ORDER BY d.world_day LIMIT 1`, [team.id, day, SOON.days])).rows[0] ?? null;
  const injuries = await injuriesOn(tx, ids, day), people = new Map((await playersOn(tx, ids, day)).map((p) => [p.id, p]));

  const players = now.flatMap((s) => {
    const was = before.get(s.playerId), game = played.get(s.playerId), grew = gained.get(s.playerId) ?? [], person = people.get(s.playerId)!;
    const condition = was?.condition != null && s.condition !== null && Math.abs(s.condition - was.condition) >= WORTH.condition ? { before: two(was.condition), now: two(s.condition) } : null;
    const morale = was?.morale != null && s.morale !== null && Math.abs(s.morale - was.morale) >= WORTH.morale ? {
      before: two(was.morale), now: two(s.morale),
      // O que mais mexeu entre os motivos de ontem e os de hoje.
      why: REASONS.map((code) => ({ code, change: two((s.reasons.find((r) => r.code === code)?.effect ?? 0) - (was.reasons.find((r) => r.code === code)?.effect ?? 0)) }))
        .filter((r) => r.change !== 0).sort((a, b) => Math.abs(b.change) - Math.abs(a.change)),
    } : null;
    const injury = !was ? null : s.injured && !was.injured ? 'new' as const : !s.injured && was.injured ? 'back' as const : null;
    if (!condition && !morale && !injury && !game && !grew.length) return [];
    const out = injury === 'new' ? injuries.get(s.playerId) : undefined;
    return [{
      playerId: s.playerId, name: person.name, position: person.position, condition, morale, injury,
      hurt: out ? { type: out.type, severity: out.severity, expectedFrom: out.expectedFrom, expectedTo: out.expectedTo } : null,
      match: game ? { starter: game.starter, minutes: game.minutes, goals: game.goals, assists: game.assists, rating: game.rating,
        condition: game.condition === null ? null : two(game.condition), morale: game.morale === null ? null : two(game.morale) } : null,
      gained: grew,
    }];
  });
  // Primeiro o que pede decisão: lesão, depois quem perdeu ânimo ou condição.
  const loss = (p: (typeof players)[number]): number => (p.injury === 'new' ? 10 : 0) + Math.max(0, (p.morale?.before ?? 0) - (p.morale?.now ?? 0)) + Math.max(0, (p.condition?.before ?? 0) - (p.condition?.now ?? 0));
  players.sort((a, b) => loss(b) - loss(a) || (b.match?.minutes ?? 0) - (a.match?.minutes ?? 0) || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  const low = !next ? [] : now.filter((s) => !s.injured && s.condition !== null && s.condition < SOON.condition)
    .sort((a, b) => a.condition! - b.condition!).map((s) => ({ playerId: s.playerId, name: people.get(s.playerId)!.name, condition: two(s.condition!) }));
  const banned = next ? (await suspendedNext(tx, [team.id], day)).get(team.id) : undefined;
  const suspended = [...(banned ?? [])].flatMap((id) => (people.has(id) ? [{ playerId: id, name: people.get(id)!.name }] : []));
  // Quem o jogo tirou do descanso no fim de ontem.
  const back = await restsEnded(tx, team.id, day);
  // Há quantos dias descansava, e a condição quando começou (se o retrato ainda existe) e agora.
  const began = new Map((await tx.query<{ player: string; since: string; condition: number | null }>(
    `SELECT w.player_id player, w.starts_on::text since, n.condition FROM (
       SELECT DISTINCT ON (player_id) player_id, starts_on FROM academy.athlete_plan WHERE team_id = $1 AND player_id = ANY($2::bigint[]) AND load = 'rest' AND starts_on < $3::date ORDER BY player_id, starts_on DESC) w
     LEFT JOIN squad.day_note n ON n.team_id = $1 AND n.player_id = w.player_id AND n.day = w.starts_on`, [team.id, back, day])).rows.map((r) => [r.player, r]));
  const condition = new Map(now.map((s) => [s.playerId, s.condition]));
  const rested = back.flatMap((id) => {
    const from = began.get(id);
    return people.has(id) ? [{ playerId: id, name: people.get(id)!.name, days: from ? (Date.parse(day) - Date.parse(from.since)) / 86_400_000 : null,
      condition: { before: from?.condition == null ? null : two(from.condition), now: condition.get(id) == null ? null : two(condition.get(id)!) } }] : [];
  });
  const decided = await assistantPlansFrom(tx, team.id, day);
  const named = (load: string) => decided.flatMap((d) => (d.load === load && people.has(d.playerId) ? [{ playerId: d.playerId, name: people.get(d.playerId)!.name }] : []));
  const assistant = { on: (await tx.query('SELECT 1 FROM squad.assistant_care WHERE team_id = $1', [team.id])).rowCount! > 0, rest: named('rest'), light: named('light'), back: named('auto') };
  return { teamId: team.id, currentDay: day, next, low, suspended, rested, assistant, since, compared: before.size > 0, match: match && { fixtureId: match.fixtureId, opponent: match.opponent, home: match.home, goalsFor: match.goalsFor, goalsAgainst: match.goalsAgainst }, players };
});
export type DayReport = Awaited<ReturnType<typeof dayReport>>;
