import { placeProgressOf } from '../modules/squad/place.ts';
import type { Db, Tx } from '../platform/db.ts';
import { inShortTx } from '../platform/db.ts';
import { audit } from '../platform/audit.ts';
import { AppError } from '../platform/errors.ts';
import { seedOf } from '../platform/seed.ts';
import type { TeamHead } from '../modules/clubs/contract.ts';
import { drillForecasts, drillsFor, drillsOn, drillValues, setDrill, type Drill, athletePlansOn, conditionsOf, plansWithOwner, recentLoad, setAthletePlan, squadOn, type AthletePlan } from '../modules/academy/contract.ts';
import { contractsOn } from '../modules/contracts/contract.ts';
import { injuriesOn, outlooks } from '../modules/medical/contract.ts';
import { playersOn } from '../modules/players/contract.ts';
import { answerMeeting, answerTalk, meetingChance, captainsOf, meetingsOf, recordMeeting, chooseMentor, lastMentors, LIFE, lockSquad, mentorsOf, nameCaptain, promiseRole, promisesOf, recordTalk, talksOf, TOPICS, type Tone, type SquadRole, type Topic } from '../modules/squad/contract.ts';
import { lockUniverse } from '../modules/world/contract.ts';
import { editable, readable } from './management.ts';
import { snapshot } from './reads.ts';
import { candidates } from './world/lineup.ts';
import { reasons } from './world/day-note.ts';
import { moraleOn, type Morale } from './world/morale.ts';
import { settlingOn } from './world/settling.ts';

/**
 * O dia a dia de uma equipe: carga, risco, papel, moral com os motivos, conversas e capitão. Serve ao profissional e à base, com as permissões de
 * escalação (papel, conversa, capitão) e de treino (plano individual). O plano vale a partir de amanhã; o resto, da próxima escalação criada.
 */
const shift = (day: string, n: number): string => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const monday = (day: string): string => shift(day, -((new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7));
/** Meio ano: na vida real é quando o atleta já pode acertar com outro clube. */
const ENDING = 183;
const two = (n: number): number => Math.round(100 * n) / 100 || 0;
const AUTO: AthletePlan = { load: 'auto', focus: null };

const guides = (age: number, lead: number | null): boolean => age >= LIFE.mentor.age && lead !== null && lead >= LIFE.mentor.leadership;

async function lifeView(tx: Tx, team: TeamHead, canLead: boolean, canTrain: boolean) {
  const day = team.currentDay, ids = await squadOn(tx, team.id, day), week = monday(day);
  const people = await playersOn(tx, ids, day), condition = await conditionsOf(tx, ids), injuries = await injuriesOn(tx, ids, day), load = await recentLoad(tx, ids, day);
  const plans = await athletePlansOn(tx, team.id, day), tomorrow = await athletePlansOn(tx, team.id, shift(day, 1));
  const drills = await drillsOn(tx, team.id, shift(day, 1)), skills = await drillValues(tx, await squadOn(tx, team.id, day), day);
  const forecasts = await drillForecasts(tx, team.universeId, day, new Map([...drills].map(([id, d]) => [id, d.drill])));
  const morale = await moraleOn(tx, await candidates(tx, [team.id], day), day), settling = await settlingOn(tx, [team.id], day);
  const risk = await outlooks(tx, people.filter((p) => condition.has(p.id)).map((p) => ({ playerId: p.id, ageDays: (Date.parse(day) - Date.parse(p.birthDate)) / 86_400_000, fatigue: Math.round((1 - condition.get(p.id)!) * 10_000) })), day);
  const talks = await talksOf(tx, [team.id], day, 366), prefers = await favourites(tx, team, people);
  const promises = new Map((await promisesOf(tx, [team.id], day)).map((p) => [p.playerId, p])), thisWeek = talks.filter((t) => t.talkedOn >= week).length, named = (await captainsOf(tx, [team.id], day))[0];
  const placeOf = await placeProgressOf(tx, [...promises.values()].filter((p) => ['key', 'regular'].includes(p.role)).map((p) => ({ teamId: p.teamId, playerId: p.playerId, madeOn: p.madeOn })), day);
  const again = (since: string, days: number): string | null => { const on = shift(since, days); return since === day || on <= day ? null : on; };
  const captain = morale.captain(team.id), mentors = new Map((await mentorsOf(tx, [team.id], day)).map((m) => [m.playerId, m])), busy = new Set([...mentors.values()].map((m) => m.mentorId));
  // Quem renovou hoje já tem contrato amanhã com outro fim: vale o de amanhã.
  const ends = new Map((await contractsOn(tx, team.clubId, ids, shift(day, 1))).map((c) => [c.playerId, c.endsOn])), soon = shift(day, ENDING);
  const lastMentor = await lastMentors(tx, team.id, day);
  const year = Number(day.slice(0, 4)), names = new Map(people.map((p) => [p.id, p.name]));
  return {
    teamId: team.id, clubId: team.clubId, category: team.category, currentDay: day, canLead, canTrain,
    assistant: (await tx.query('SELECT 1 FROM squad.assistant_care WHERE team_id = $1', [team.id])).rowCount! > 0,
    talks: { left: Math.max(0, LIFE.talksPerWeek - thisWeek), renewOn: shift(week, 7) },
    meeting: await meetingView(tx, team.id, day, morale),
    captain: captain && { ...captain, nextChangeOn: named ? again(named.namedOn, LIFE.captainDays) : null },
    players: people.map((p) => {
      const mood = morale.mood(team.id, p.id), last = talks.find((t) => t.playerId === p.id), settle = settling.get(`${team.id}:${p.id}`), promise = promises.get(p.id);
      return {
        playerId: p.id, name: p.name, position: p.position, age: p.age, condition: condition.get(p.id) ?? null, injured: injuries.has(p.id),
        load: load.get(p.id) ?? { minutes7: 0, minutes28: 0, matches14: 0 },
        risk: injuries.has(p.id) ? null : risk.get(p.id) ?? null,
        training: { today: plans.get(p.id) ?? AUTO, tomorrow: tomorrow.get(p.id) ?? AUTO },
        drill: drills.has(p.id) ? { name: drills.get(p.id)!.drill, since: drills.get(p.id)!.since, before: drills.get(p.id)!.startValue, now: skills.get(p.id)![drills.get(p.id)!.drill], ...(forecasts.get(p.id) ?? { toNext: 0, weeks: null }) } : null,
        drillOptions: [...drillsFor(p.position === 'GK')],
        role: {
          promised: promise?.role ?? null, since: promise?.madeOn ?? null, sees: mood?.ownRole ?? null, nextChangeOn: promise ? again(promise.madeOn, LIFE.roleDays) : null,
          place: placeOf.get(`${team.id}:${p.id}`) ?? null,
          expectedShare: mood && two(mood.expected), playedShare: mood && mood.games > 0 ? two(mood.share) : null, games: mood?.games ?? 0,
        },
        morale: mood?.total ?? null, reasons: mood ? reasons(mood) : [], leadership: morale.leadership(team.id, p.id),
        mentor: mentors.has(p.id) ? { playerId: mentors.get(p.id)!.mentorId, name: names.get(mentors.get(p.id)!.mentorId)!, since: mentors.get(p.id)!.since } : null,
        mentorChangeOn: lastMentor.has(p.id) ? again(lastMentor.get(p.id)!.since, LIFE.mentor.days) : null, canHaveMentor: year - Number(p.birthDate.slice(0, 4)) <= LIFE.mentor.pupilAge, canBeMentor: !busy.has(p.id) && guides(p.age, morale.leadership(team.id, p.id)),
        settling: settle ? { since: settle.since, kind: settle.kind, percent: Math.round(100 * settle.progress) } : null,
        contractEnding: ends.has(p.id) && ends.get(p.id)! <= soon ? ends.get(p.id)! : null,
        talk: {
          last: last ? { on: last.talkedOn, topic: last.topic, reaction: last.reaction, reason: last.reason } : null,
          nextOn: last && shift(last.talkedOn, LIFE.talkDays) > day ? shift(last.talkedOn, LIFE.talkDays) : null,
          // Só se descobre conversando.
          prefers: last ? prefers.get(p.id)! : null,
        },
      };
    }),
  };
}
export type SquadLife = Awaited<ReturnType<typeof lifeView>>;

/** low: a equipe rende abaixo do esperado e uma reunião pode ajudar. */
async function meetingView(tx: Tx, teamId: string, day: string, morale: Morale) {
  const held = await meetingsOf(tx, [teamId], day, 90), last = (await meetingsOf(tx, [teamId], day, 366))[0], chief = morale.captain(teamId);
  const mood = chief ? morale.mood(teamId, chief.playerId) : null, phase = mood ? mood.team + mood.captain : 0;
  return {
    low: phase <= LIFE.meeting.low,
    chance: { support: meetingChance('support', phase, chief?.leadership ?? 0, held.length), demand: meetingChance('demand', phase, chief?.leadership ?? 0, held.length) },
    last: last ? { on: last.heldOn, tone: last.tone, reaction: last.reaction } : null,
    nextOn: last && shift(last.heldOn, LIFE.meeting.days) > day ? shift(last.heldOn, LIFE.meeting.days) : null,
  };
}

export const holdMeeting = (db: Db, userId: string, teamId: string, tone: Tone) => inShortTx(db, async (tx) => {
  const { universeId } = await editable(tx, userId, teamId, 'lineup.edit');
  await lockUniverse(tx, universeId);
  await lockSquad(tx, teamId);
  const team = await editable(tx, userId, teamId, 'lineup.edit'), day = team.currentDay; // o dia pode ter virado enquanto esperava
  const held = await meetingsOf(tx, [teamId], day, 90), last = (await meetingsOf(tx, [teamId], day, LIFE.meeting.days))[0];
  if (last) {
    if (last.heldOn === day && last.tone === tone) return { tone, reaction: last.reaction, replayed: true, squad: await fresh(tx, userId, team) };
    throw new AppError('too_soon', [`retry_on:${shift(last.heldOn, LIFE.meeting.days)}`]);
  }
  const morale = await moraleOn(tx, await candidates(tx, [teamId], day), day), chief = morale.captain(teamId);
  const mood = chief ? morale.mood(teamId, chief.playerId) : null;
  const { seed } = (await tx.query<{ seed: string }>('SELECT seed::text seed FROM world.universe WHERE id = $1', [team.universeId])).rows[0]!;
  const club = (await tx.query<{ name: string }>('SELECT name FROM clubs.club WHERE id = $1', [team.clubId])).rows[0]!.name;
  const a = answerMeeting(tone, mood ? mood.team + mood.captain : 0, chief?.leadership ?? 0, held.length, seedOf(seed, 'meeting', day, club, team.category) / 2 ** 53);
  await recordMeeting(tx, { universeId: team.universeId, teamId, on: day, tone, ...a });
  await audit(tx, userId, 'squad.meeting', `team:${teamId}`, { tone, reaction: a.reaction });
  return { tone, reaction: a.reaction, replayed: false, squad: await fresh(tx, userId, team) };
});

/** O assunto a que cada atleta responde melhor. Sorteado do universo e do atleta: em gente de verdade, é só ficção do jogo. */
async function favourites(tx: Tx, team: TeamHead, people: readonly { id: string; name: string; birthDate: string }[]): Promise<Map<string, Topic>> {
  const seed = (await tx.query<{ seed: string }>('SELECT seed::text seed FROM world.universe WHERE id = $1', [team.universeId])).rows[0]!.seed;
  return new Map(people.map((p) => [p.id, TOPICS[seedOf(seed, 'talk-prefers', p.name, p.birthDate) % TOPICS.length]!]));
}

export const squadLife = (db: Db, userId: string, teamId: string) => snapshot(db, async (tx) => {
  const { team, canEdit } = await readable(tx, userId, teamId, 'lineup.edit');
  return lifeView(tx, team, canEdit, (await readable(tx, userId, teamId, 'training.edit')).canEdit);
});

/** Universo antes da equipe, a ordem de quem fecha o dia. O atleta precisa ser da equipe hoje. */
const act = <T>(db: Db, userId: string, teamId: string, playerId: string, action: 'lineup.edit' | 'training.edit', work: (tx: Tx, team: TeamHead) => Promise<T>): Promise<T> => inShortTx(db, async (tx) => {
  const { universeId } = await editable(tx, userId, teamId, action);
  await lockUniverse(tx, universeId);
  await lockSquad(tx, teamId);
  const team = await editable(tx, userId, teamId, action); // o dia pode ter virado enquanto esperava
  if (!(await squadOn(tx, teamId, team.currentDay)).includes(playerId)) throw new AppError('player_not_found');
  return work(tx, team);
});
const fresh = async (tx: Tx, userId: string, team: TeamHead) => lifeView(tx, team, (await readable(tx, userId, team.id, 'lineup.edit')).canEdit, (await readable(tx, userId, team.id, 'training.edit')).canEdit);

/** Liga ou desliga o auxiliar. Ao desligar, o que ele tinha decidido volta ao normal a partir de amanhã. */
export const putAssistant = (db: Db, userId: string, teamId: string, p: { on: boolean }) => inShortTx(db, async (tx) => {
  const { universeId } = await editable(tx, userId, teamId, 'training.edit');
  await lockUniverse(tx, universeId);
  await lockSquad(tx, teamId);
  const team = await editable(tx, userId, teamId, 'training.edit'), tomorrow = shift(team.currentDay, 1);
  if (p.on) await tx.query('INSERT INTO squad.assistant_care (universe_id, team_id) VALUES ($1, $2) ON CONFLICT DO NOTHING', [universeId, teamId]);
  else {
    await tx.query('DELETE FROM squad.assistant_care WHERE team_id = $1', [teamId]);
    const decided = new Set((await tx.query<{ id: string }>('SELECT DISTINCT player_id id FROM academy.athlete_plan WHERE team_id = $1 AND by_assistant', [teamId])).rows.map((r) => r.id));
    for (const [playerId, plan] of await plansWithOwner(tx, teamId, tomorrow))
      if (decided.has(playerId) && plan.free && plan.load !== 'auto') await setAthletePlan(tx, { universeId, teamId, playerId, on: tomorrow, load: 'auto', focus: plan.focus });
  }
  await audit(tx, userId, 'squad.assistant', `team:${teamId}`, p);
  return fresh(tx, userId, team);
});

export const putAthleteTraining = (db: Db, userId: string, teamId: string, playerId: string, p: AthletePlan & { drill?: Drill | null | undefined }) => act(db, userId, teamId, playerId, 'training.edit', async (tx, team) => {
  if (p.focus === 'goalkeeping' && (await playersOn(tx, [playerId], team.currentDay))[0]?.position !== 'GK') throw new AppError('invalid_request', ['focus']);
  const on = shift(team.currentDay, 1);
  await setAthletePlan(tx, { load: p.load, focus: p.focus, universeId: team.universeId, teamId, playerId, on });
  // Sem o campo, o treino individual fica como está; repetir o mesmo não recomeça a conta.
  if (p.drill !== undefined && (await drillsOn(tx, teamId, on)).get(playerId)?.drill !== (p.drill ?? undefined)) {
    const goalkeeper = (await playersOn(tx, [playerId], team.currentDay))[0]?.position === 'GK';
    if (p.drill !== null && !drillsFor(goalkeeper).includes(p.drill)) throw new AppError('invalid_request', ['drill']);
    const startValue = p.drill === null ? null : (await drillValues(tx, [playerId], team.currentDay)).get(playerId)?.[p.drill] ?? null;
    await setDrill(tx, { universeId: team.universeId, teamId, playerId, on, drill: p.drill, startValue });
  }
  return fresh(tx, userId, team);
});

/** Papel novo só um mês depois do anterior; trocar de ideia no mesmo dia pode. */
export const putRole = (db: Db, userId: string, teamId: string, playerId: string, role: SquadRole) => act(db, userId, teamId, playerId, 'lineup.edit', async (tx, team) => {
  const day = team.currentDay, now = (await promisesOf(tx, [teamId], day)).find((p) => p.playerId === playerId);
  if (now?.role !== role) {
    if (now && now.days > 0 && now.days < LIFE.roleDays) throw new AppError('too_soon', [`retry_on:${shift(now.madeOn, LIFE.roleDays)}`]);
    const mood = (await moraleOn(tx, await candidates(tx, [teamId], day), day)).mood(teamId, playerId);
    if (!mood) throw new AppError('invalid_request', ['unavailable']); // lesionado ou sem contrato: não há como saber como ele se vê
    await promiseRole(tx, { universeId: team.universeId, clubId: team.clubId, playerId, on: day, role, ownRole: mood.ownRole });
    await audit(tx, userId, 'squad.role', `player:${playerId}`, { teamId, role, from: now?.role ?? null });
  }
  return fresh(tx, userId, team);
});

export const putCaptain = (db: Db, userId: string, teamId: string, playerId: string) => act(db, userId, teamId, playerId, 'lineup.edit', async (tx, team) => {
  const day = team.currentDay, now = (await captainsOf(tx, [teamId], day))[0];
  if (now?.playerId !== playerId) {
    // Se o capitão deixou a equipe, a escolha é livre.
    const stays = now && (await squadOn(tx, teamId, day)).includes(now.playerId);
    if (stays && now.days > 0 && now.days < LIFE.captainDays) throw new AppError('too_soon', [`retry_on:${shift(now.namedOn, LIFE.captainDays)}`]);
    await nameCaptain(tx, { universeId: team.universeId, teamId, playerId, on: day });
    await audit(tx, userId, 'squad.captain', `player:${playerId}`, { teamId, before: now?.playerId ?? null });
  }
  return fresh(tx, userId, team);
});

/** mentorId nulo encerra, a qualquer hora. Trocar de mentor, só um mês depois. O escolhido precisa estar à disposição hoje, porque a liderança dele é medida agora. */
export const putMentor = (db: Db, userId: string, teamId: string, playerId: string, mentorId: string | null) => act(db, userId, teamId, playerId, 'lineup.edit', async (tx, team) => {
  const day = team.currentDay, all = await mentorsOf(tx, [teamId], day), now = all.find((m) => m.playerId === playerId);
  if ((now?.mentorId ?? null) !== mentorId) {
    if (mentorId !== null) {
      const no = (field: string): never => { throw new AppError('invalid_request', [field]); }, others = all.filter((m) => m.playerId !== playerId);
      const [pupil, mentor] = await Promise.all([playerId, mentorId].map(async (id) => (await playersOn(tx, [id], day))[0]));
      if (Number(day.slice(0, 4)) - Number(pupil!.birthDate.slice(0, 4)) > LIFE.mentor.pupilAge) no('pupil');
      if (!mentor || !guides(mentor.age, (await moraleOn(tx, await candidates(tx, [teamId], day), day)).leadership(teamId, mentorId))) no('mentor');
      if (others.some((m) => m.mentorId === mentorId)) no('mentor_busy');
      if (others.length >= LIFE.mentor.perTeam) no('team');
      const last = (await lastMentors(tx, teamId, day)).get(playerId);
      if (last && last.days > 0 && last.days < LIFE.mentor.days) throw new AppError('too_soon', [`retry_on:${shift(last.since, LIFE.mentor.days)}`]);
    }
    await chooseMentor(tx, { universeId: team.universeId, teamId, playerId, mentorId, on: day });
    await audit(tx, userId, 'squad.mentor', `player:${playerId}`, { teamId, mentorId, before: now?.mentorId ?? null });
  }
  return fresh(tx, userId, team);
});

/** Repetir a mesma conversa no mesmo dia devolve a reação que ela já teve. */
export const talkTo = (db: Db, userId: string, teamId: string, playerId: string, topic: Topic) => act(db, userId, teamId, playerId, 'lineup.edit', async (tx, team) => {
  const day = team.currentDay, week = monday(day), said = await talksOf(tx, [teamId], day, LIFE.repeatDays), mine = said.filter((t) => t.playerId === playerId), last = mine[0];
  const result = async (t: { reaction: 'good' | 'neutral' | 'bad'; reason: (typeof said)[number]['reason'] }, replayed: boolean) => ({ playerId, topic, reaction: t.reaction, reason: t.reason, replayed, squad: await fresh(tx, userId, team) });
  if (last?.talkedOn === day && last.topic === topic) return result(last, true);
  if (last && last.days < LIFE.talkDays) throw new AppError('too_soon', [`retry_on:${shift(last.talkedOn, LIFE.talkDays)}`]);
  if (said.filter((t) => t.talkedOn >= week).length >= LIFE.talksPerWeek) throw new AppError('too_soon', [`retry_on:${shift(week, 7)}`, 'team']);
  const person = (await playersOn(tx, [playerId], day))[0]!, injured = (await injuriesOn(tx, [playerId], day)).has(playerId);
  const mood = (await moraleOn(tx, await candidates(tx, [teamId], day), day)).mood(teamId, playerId);
  const { seed } = (await tx.query<{ seed: string }>('SELECT seed::text seed FROM world.universe WHERE id = $1', [team.universeId])).rows[0]!;
  const a = answerTalk(topic, { morale: mood?.total ?? null, team: mood ? mood.team + mood.captain : 0, minutes: mood?.minutes ?? 0, share: mood?.share ?? 0, injured },
    (await favourites(tx, team, [person])).get(playerId)!, mine.filter((t) => t.topic === topic).length, seedOf(seed, 'talk', day, person.name, person.birthDate) / 2 ** 53);
  await recordTalk(tx, { universeId: team.universeId, teamId, playerId, on: day, topic, ...a });
  await audit(tx, userId, 'squad.talk', `player:${playerId}`, { teamId, topic, reaction: a.reaction });
  return result(a, false);
});
