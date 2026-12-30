import type { Tx } from '../../platform/db.ts';
import { CREW_EFFECT, crewLevels, JOBS, recoveryPoints, takenNames, type Job, type Level } from '../../modules/staff/contract.ts';
import { Rng } from '../universe/rng.ts';

/** O que a comissão de cada clube muda no fechamento do dia. */
export async function crewDay(tx: Tx, universeId: string, day: string) {
  const fitness = await crewLevels(tx, universeId, 'fitness_coach', day, day), physio = await crewLevels(tx, universeId, 'physio', day, day);
  const teams = fitness.size ? (await tx.query<{ id: string; club: string }>('SELECT id, club_id club FROM clubs.team WHERE club_id = ANY($1)', [[...fitness.keys()]])).rows : [];
  return {
    recoveryByTeam: new Map(teams.map((t) => [t.id, recoveryPoints(fitness.get(t.club)!, day)])),
    /** Quem trata cada um é o clube em que ele está hoje. */
    care: async (playerIds: readonly string[]): Promise<Map<string, number>> => {
      if (!physio.size || !playerIds.length) return new Map();
      const { rows } = await tx.query<{ id: string; club: string }>(
        `SELECT s.player_id id, t.club_id club FROM academy.squad_member s JOIN clubs.team t ON t.id = s.team_id WHERE s.player_id = ANY($1::bigint[]) AND s.period @> $2::date AND t.club_id = ANY($3::bigint[])`, [playerIds, day, [...physio.keys()]]);
      return new Map(rows.map((r) => [r.id, CREW_EFFECT.physio(physio.get(r.club)!)]));
    },
  };
}
/** Evolução da equipe principal de quem teve o mesmo auxiliar a semana inteira. */
export async function assistantEnvironment(tx: Tx, universeId: string, from: string, to: string): Promise<Map<string, number>> {
  const levels = await crewLevels(tx, universeId, 'assistant_coach', from, to);
  if (!levels.size) return new Map();
  const { rows } = await tx.query<{ id: string; club: string }>(`SELECT id, club_id club FROM clubs.team WHERE category = 'men_first' AND club_id = ANY($1)`, [[...levels.keys()]]);
  return new Map(rows.map((r) => [r.id, CREW_EFFECT.assistant_coach(levels.get(r.club)!)]));
}

export interface CrewCandidate { name: string; level: Level }
/**
 * Três candidatos por função em cada mês. Clube de mais nome atrai gente melhor. Os nomes juntam prenome e sobrenome de atletas adultos do país
 * no começo do ano, para a lista não mudar durante o mês, e nunca repetem o nome de alguém do universo.
 */
export async function crewCandidates(tx: Tx, u: { id: string; seed: string }, clubId: string, day: string): Promise<Record<Job, CrewCandidate[]>> {
  const club = (await tx.query<{ name: string; reputation: number; country: string }>('SELECT name, reputation, country_id country FROM clubs.club WHERE id = $1', [clubId])).rows[0]!;
  const adults = (await tx.query<{ name: string; country: string }>(
    `SELECT full_name name, country_id country FROM players.player WHERE universe_id = $1 AND birth_date < make_date($2::int - 20, 1, 1) AND full_name LIKE '% %' ORDER BY full_name COLLATE "C", birth_date`, [u.id, day.slice(0, 4)])).rows;
  // País com pouca gente no universo: valem os nomes de todos.
  const local = adults.filter((p) => p.country === club.country), full = (local.length >= 40 ? local : adults).map((p) => p.name);
  const all = new Set((await tx.query<{ name: string }>('SELECT DISTINCT full_name name FROM players.player WHERE universe_id = $1', [u.id])).rows.map((r) => r.name)), taken = await takenNames(tx, u.id, day);
  const given = [...new Set(full.map((n) => n.split(' ')[0]!))], family = [...new Set(full.map((n) => n.split(' ').at(-1)!))];
  const out = {} as Record<Job, CrewCandidate[]>, used = new Set<string>();
  for (const job of JOBS) {
    const r = new Rng(`${u.seed}/crew/${day.slice(0, 7)}/${club.name}/${job}`);
    out[job] = [];
    for (let i = 0; i < 3 && given.length; i++) {
      const level = Math.min(5, Math.max(1, Math.round(1 + club.reputation / 30 + .9 * r.gauss()))) as Level;
      let name = '';
      for (let tries = 0; tries < 50 && (!name || all.has(name) || used.has(name)); tries++) name = `${r.pick(given)} ${r.pick(family)}`;
      if (!name || all.has(name) || used.has(name)) continue;
      used.add(name);
      if (!taken.has(name)) out[job].push({ name, level });
    }
    out[job].sort((a, b) => b.level - a.level);
  }
  return out;
}
