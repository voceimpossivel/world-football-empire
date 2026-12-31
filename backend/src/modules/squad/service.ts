import type { Db, Tx } from '../../platform/db.ts';
import { LIFE, type OwnRole, type SquadRole, type TalkReason, type Tone, type Topic } from './rules.ts';

export interface RolePromise { teamId: string; playerId: string; role: SquadRole; ownRole: OwnRole; madeOn: string; days: number }
export interface Talk { playerId: string; talkedOn: string; topic: Topic; reaction: 'good' | 'neutral' | 'bad'; reason: TalkReason; effect: number; days: number }
export interface Captain { teamId: string; playerId: string; namedOn: string; days: number }

/** Uma decisão de cada vez por equipe: a segunda pessoa já vê o que a primeira fez. */
export const lockSquad = (tx: Tx, teamId: string) => tx.query('SELECT 1 FROM clubs.team WHERE id = $1 FOR NO KEY UPDATE', [teamId]);

/** O papel combinado neste ano com os atletas do clube de cada equipe: só o mais novo. */
export async function promisesOf(db: Db | Tx, teamIds: readonly string[], day: string): Promise<RolePromise[]> {
  return (await db.query<RolePromise>(
    `SELECT DISTINCT ON (t.id, r.player_id) t.id "teamId", r.player_id "playerId", r.role, r.own_role "ownRole", r.made_on::text "madeOn", $2::date - r.made_on days
     FROM clubs.team t JOIN squad.role_promise r ON r.club_id = t.club_id WHERE t.id = ANY($1::bigint[]) AND r.made_on <= $2::date AND r.made_on >= date_trunc('year', $2::date)
     ORDER BY t.id, r.player_id, r.made_on DESC`, [teamIds, day])).rows;
}
/** Outra escolha no mesmo dia troca a primeira. */
export const promiseRole = (tx: Tx, p: { universeId: string; clubId: string; playerId: string; on: string; role: SquadRole; ownRole: OwnRole }) => tx.query(
  `INSERT INTO squad.role_promise (universe_id, club_id, player_id, made_on, role, own_role) VALUES ($1,$2,$3,$4,$5,$6)
   ON CONFLICT (club_id, player_id, made_on) DO UPDATE SET role = excluded.role, own_role = excluded.own_role`, [p.universeId, p.clubId, p.playerId, p.on, p.role, p.ownRole]);

/** Conversas da equipe nos últimos dias, da mais nova para a mais antiga. */
export async function talksOf(db: Db | Tx, teamIds: readonly string[], day: string, back: number): Promise<(Talk & { teamId: string })[]> {
  return (await db.query<Talk & { teamId: string }>(
    `SELECT team_id "teamId", player_id "playerId", talked_on::text "talkedOn", topic, reaction, reason, effect, $2::date - talked_on days FROM squad.talk
     WHERE team_id = ANY($1::bigint[]) AND talked_on <= $2::date AND talked_on > $2::date - $3::int ORDER BY talked_on DESC, player_id`, [teamIds, day, back])).rows;
}
export const recordTalk = (tx: Tx, t: { universeId: string; teamId: string; playerId: string; on: string } & Pick<Talk, 'topic' | 'reaction' | 'reason' | 'effect'>) => tx.query(
  'INSERT INTO squad.talk (universe_id, team_id, player_id, talked_on, topic, reaction, reason, effect) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)',
  [t.universeId, t.teamId, t.playerId, t.on, t.topic, t.reaction, t.reason, t.effect]);

/** Os dois últimos capitães escolhidos por uma pessoa em cada equipe, do atual para o anterior. */
export async function captainsOf(db: Db | Tx, teamIds: readonly string[], day: string): Promise<Captain[]> {
  return (await db.query<Captain>(
    `SELECT t.id "teamId", c.player_id "playerId", c.named_on::text "namedOn", $2::date - c.named_on days FROM unnest($1::bigint[]) t(id)
     CROSS JOIN LATERAL (SELECT * FROM squad.captain WHERE team_id = t.id AND named_on <= $2::date ORDER BY named_on DESC LIMIT 2) c ORDER BY t.id, c.named_on DESC`, [teamIds, day])).rows;
}
export const nameCaptain = (tx: Tx, c: { universeId: string; teamId: string; playerId: string; on: string }) => tx.query(
  `INSERT INTO squad.captain (universe_id, team_id, player_id, named_on) VALUES ($1,$2,$3,$4) ON CONFLICT (team_id, named_on) DO UPDATE SET player_id = excluded.player_id`,
  [c.universeId, c.teamId, c.playerId, c.on]);

export interface Mentor { teamId: string; playerId: string; mentorId: string; since: string; days: number }
/** Quem cuida de quem hoje: a última escolha de cada garoto, enquanto os dois estão na equipe e ele não passou da idade. */
export async function mentorsOf(db: Db | Tx, teamIds: readonly string[], day: string): Promise<Mentor[]> {
  return (await db.query<Mentor>(
    `SELECT x.team_id "teamId", x.player_id "playerId", x.mentor_id "mentorId", x.chosen_on::text since, $2::date - x.chosen_on days
     FROM (SELECT DISTINCT ON (team_id, player_id) * FROM squad.mentor WHERE team_id = ANY($1::bigint[]) AND chosen_on <= $2::date ORDER BY team_id, player_id, chosen_on DESC) x JOIN players.player p ON p.id = x.player_id
     WHERE extract(year FROM $2::date) - extract(year FROM p.birth_date) <= $3
       AND EXISTS (SELECT 1 FROM academy.squad_member s WHERE s.team_id = x.team_id AND s.player_id = x.player_id AND s.period @> daterange(x.chosen_on, $2::date, '[]'))
       AND EXISTS (SELECT 1 FROM academy.squad_member s WHERE s.team_id = x.team_id AND s.player_id = x.mentor_id AND s.period @> daterange(x.chosen_on, $2::date, '[]')) ORDER BY 1, 2`, [teamIds, day, LIFE.mentor.pupilAge])).rows;
}
/** Desde quando vale o último mentor de cada garoto, mesmo já encerrado, por atleta: encerrar não libera a troca. Se o mentor deixou a equipe, a escolha é livre. */
export async function lastMentors(db: Db | Tx, teamId: string, day: string): Promise<Map<string, { since: string; days: number }>> {
  const { rows } = await db.query<{ playerId: string; since: string; days: number }>(
    `SELECT x.player_id "playerId", x.chosen_on::text since, $2::date - x.chosen_on days
     FROM (SELECT DISTINCT ON (player_id) * FROM squad.mentor WHERE team_id = $1 AND chosen_on <= $2::date AND mentor_id IS NOT NULL ORDER BY player_id, chosen_on DESC) x
     WHERE EXISTS (SELECT 1 FROM academy.squad_member s WHERE s.team_id = x.team_id AND s.player_id = x.mentor_id AND s.period @> $2::date)`, [teamId, day]);
  return new Map(rows.map((x) => [x.playerId, x]));
}
/** mentorId nulo: fica sem. Outra escolha no mesmo dia troca a primeira. */
export const chooseMentor = (tx: Tx, m: { universeId: string; teamId: string; playerId: string; mentorId: string | null; on: string }) => tx.query(
  `INSERT INTO squad.mentor (universe_id, team_id, player_id, mentor_id, chosen_on) VALUES ($1,$2,$3,$4,$5) ON CONFLICT (team_id, player_id, chosen_on) DO UPDATE SET mentor_id = excluded.mentor_id`,
  [m.universeId, m.teamId, m.playerId, m.mentorId, m.on]);

export interface Meeting { teamId: string; heldOn: string; tone: Tone; reaction: 'good' | 'neutral' | 'bad'; effect: number; days: number }
/** Da mais nova à mais antiga. */
export async function meetingsOf(db: Db | Tx, teamIds: readonly string[], day: string, back: number): Promise<Meeting[]> {
  return (await db.query<Meeting>(
    `SELECT team_id "teamId", held_on::text "heldOn", tone, reaction, effect, $2::date - held_on days FROM squad.meeting
     WHERE team_id = ANY($1::bigint[]) AND held_on <= $2::date AND held_on > $2::date - $3::int ORDER BY held_on DESC, team_id`, [teamIds, day, back])).rows;
}
export const recordMeeting = (tx: Tx, m: { universeId: string; teamId: string; on: string } & Pick<Meeting, 'tone' | 'reaction' | 'effect'>) => tx.query(
  'INSERT INTO squad.meeting (universe_id, team_id, held_on, tone, reaction, effect) VALUES ($1,$2,$3,$4,$5,$6)', [m.universeId, m.teamId, m.on, m.tone, m.reaction, m.effect]);
