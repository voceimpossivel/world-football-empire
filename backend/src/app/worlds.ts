import { audit } from '../platform/audit.ts';
import { inShortTx, inTx, type Db, type Tx, guarded } from '../platform/db.ts';
import { AppError } from '../platform/errors.ts';
import { clubHeads } from '../modules/clubs/contract.ts';
import { handlesOf, lockUser } from '../modules/identity/contract.ts';
import { lastSeen, statusOf } from '../modules/multiplayer/contract.ts';
import {
  enterWorld, isWorldMember, lockWorld, markSeen, moveOn, otherOwner, setAway, privateWorld, rolesInUniverse, setInvite, setMaxMembers, setReady, setResultsOnly, setWait, setWatch, watchOf, worldByCode, worldMembers, departuresSince, worldsOf, countWorlds, reopenable, type PrivateWorld,
} from '../modules/permissions/contract.ts';
import { concludeNow, setLiveSpeed, viewer } from '../modules/matches/contract.ts';
import { lockDay, paceOf, pausePace, setPace, setSummary, summaryOn, universesNamed, lockDayStart, dayTrouble } from '../modules/world/contract.ts';
import { ASIDE_AFTER } from './world/aside.ts';
import { playersOn } from '../modules/players/contract.ts';
import { quitWorld, parkRoles, unparkRoles } from './claims.ts';
import { currentEntries, editionHeads, standings } from '../modules/competitions/contract.ts';
import { clubNegotiations } from '../modules/transfers/contract.ts';
import { cashSince, returnedSince, clubGames, happenings, resultsSince, settled, stillOut } from './happenings.ts';
import { snapshot } from './reads.ts';
import { seasonResumesOn } from './world/season-over.ts';
import { EXTRA_OPTIONS, DEFAULT_CLUBS } from './universe/leagues.ts';
import { ownRequest, paceFor, WORLD_LIMITS, worldLimit } from './universe/requests.ts';

/** Sem jogo marcado, "até o próximo jogo" anda isto e para. */
const AHEAD = 14;
const addDays = (day: string, n: number): string => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

/** O jogo de hoje da equipe principal, se ainda não acabou, e o dia do próximo depois de hoje. */
async function matchDays(tx: Tx, clubId: string, today: string): Promise<{ matchToday: boolean; nextMatchOn: string | null }> {
  const r = (await tx.query<{ now: boolean | null; next: string | null }>(
    `SELECT bool_or(f.world_day = $2 AND coalesce(m.status, 'live') = 'live') now, min(f.world_day) FILTER (WHERE f.world_day > $2)::text next
     FROM clubs.team t JOIN calendar.fixture f ON t.id IN (f.home_team_id, f.away_team_id) LEFT JOIN matches.match m ON m.fixture_id = f.id
     WHERE t.club_id = $1 AND t.category = 'men_first' AND f.world_day >= $2`, [clubId, today])).rows[0]!;
  return { matchToday: r.now ?? false, nextMatchOn: r.next };
}

/**
 * O mundo à mão está calculando o dia: ele foi aberto, ou o jogo de quem pediu só o resultado já saiu e o resto vem atrás. Esperar uma partida ao
 * vivo não conta, e um dia que falhou também não: ninguém fica preso.
 */
async function dayLocked(db: Db | Tx, universeId: string): Promise<boolean> {
  return (await db.query<{ locked: boolean }>(
    `SELECT p.by_hand AND p.failures = 0 AND (p.opened_day IS NOT DISTINCT FROM u.current_day
         OR coalesce(p.go_until > u.current_day, false) AND EXISTS (SELECT 1 FROM calendar.fixture f JOIN matches.match m ON m.fixture_id = f.id WHERE f.universe_id = u.id AND f.world_day = u.current_day))
       AND NOT EXISTS (SELECT 1 FROM calendar.fixture f JOIN matches.match m ON m.fixture_id = f.id JOIN matches.kickoff k ON k.match_id = m.id
         WHERE f.universe_id = u.id AND f.world_day = u.current_day AND m.status = 'live') locked
     FROM world.pace p JOIN world.universe u ON u.id = p.universe_id WHERE p.universe_id = $1`, [universeId])).rows[0]?.locked ?? false;
}

/**
 * Roda a ação de quem joga neste mundo de modo que ela caia antes do começo do dia ou seja recusada enquanto ele fecha: a conferência vai dentro de
 * cada transação de escrita da ação, com a trava que o começo do dia também pega. Quem não joga no mundo recebe a resposta de sempre.
 */
export async function unlessClosing<T>(db: Db, userId: string, at: { clubId?: string; teamId?: string; universeId?: string }, work: () => Promise<T>): Promise<T> {
  const universeId = (await db.query<{ id: string }>(
    `SELECT u.id FROM world.universe u WHERE u.id = coalesce($2::bigint, (SELECT c.universe_id FROM clubs.club c
       WHERE c.id = coalesce($3::bigint, (SELECT t.club_id FROM clubs.team t WHERE t.id = $4::bigint))))
       AND EXISTS (SELECT 1 FROM permissions.world_member w WHERE w.universe_id = u.id AND w.user_id = $1)`, [userId, at.universeId ?? null, at.clubId ?? null, at.teamId ?? null])).rows[0]?.id;
  if (!universeId) return work();
  return guarded(async (tx) => {
    await lockDayStart(tx, universeId, 'act');
    if (await dayLocked(tx, universeId)) throw new AppError('day_closing');
  }, work);
}

/** O dia que está fechando. O placar do meu clube já vale; tabela, lesões, cartões, cansaço e dinheiro só depois que o dia vira. */
async function closingDay(tx: Tx, universeId: string, today: string, clubId: string | undefined) {
  const r = (await tx.query<{ total: number; started: number; played: number }>(
    `SELECT count(*)::int total, count(m.id)::int started, count(*) FILTER (WHERE m.status = 'completed')::int played
     FROM calendar.fixture f LEFT JOIN matches.match m ON m.fixture_id = f.id WHERE f.universe_id = $1 AND f.world_day = $2`, [universeId, today])).rows[0]!;
  const locked = await dayLocked(tx, universeId);
  if (!r.started && !locked) return null;
  const mine = clubId ? (await resultsSince(tx, universeId, clubId, today))[0] : undefined;
  return { locked, played: r.played, total: r.total, mine: mine ? { id: mine.id, home: mine.home, away: mine.away, homeScore: mine.homeScore, awayScore: mine.awayScore, outcome: mine.outcome, competition: mine.competition } : null };
}

async function view(tx: Tx, userId: string, w: PrivateWorld) {
  const u = (await universesNamed(tx, [w.universeId]))[0]!, pace = (await paceOf(tx, [w.universeId])).get(w.universeId), members = await worldMembers(tx, w.universeId);
  const me = members.find((m) => m.userId === userId), gone = me ? await departuresSince(tx, w.universeId, me.joinedAt) : [];
  const ids = members.map((m) => m.userId), handles = await handlesOf(tx, [...ids, ...gone.flatMap((d) => (d.newHostId ? [d.userId, d.newHostId] : [d.userId]))]), on = await statusOf(tx, ids), seenAt = w.hostUserId === userId ? await lastSeen(tx, ids) : new Map<string, Date>();
  const { rows } = await tx.query<{ user: string; club: string; owner: boolean }>(`SELECT user_id "user", club_id club, bool_or(role = 'owner') owner FROM permissions.club_role WHERE universe_id = $1 GROUP BY 1, 2`, [w.universeId]);
  // Quem ficou fora: o mundo à mão seguiu sem a pessoa, ou o de hora marcada virou dias sem ela olhar.
  const awayFrom = me?.absent ? me.awayFrom : me?.missedFrom ?? null;
  const at = new Map(rows.map((r) => [r.user, r])), clubs = new Map((await clubHeads(tx, [...new Set(rows.map((r) => r.club))])).map((c) => [c.id, c.name])), mine = at.get(userId);
  const games = await clubGames(tx, w.universeId, rows.map((r) => r.club)), own = mine ? games.get(mine.club) : undefined;
  const days = mine ? await matchDays(tx, mine.club, u.currentDay) : { matchToday: false, nextMatchOn: null };
  return {
    universeId: w.universeId, name: u.name, mode: w.mode, currentDay: u.currentDay, host: w.hostUserId === userId, maxMembers: w.maxMembers, waitMinutes: w.waitMinutes, movesAt: w.movesAt,
    dayMinutes: !pace || pace.byHand ? null : pace.daySeconds / 60, paused: pace ? !pace.byHand && pace.paused : false, summaryMatches: await summaryOn(tx, w.universeId), goingTo: pace?.goingTo ?? null,
    members: members.map((m) => {
      const r = at.get(m.userId);
      return { userId: m.userId, handle: handles.get(m.userId)!, host: m.userId === w.hostUserId, you: m.userId === userId, status: on.get(m.userId) ?? 'offline', lastSeenAt: (m.userId !== userId && seenAt.get(m.userId)) || null, club: r ? { id: r.club, name: clubs.get(r.club)!, owner: r.owner } : null, readyUntil: m.readyUntil !== null && m.readyUntil > u.currentDay ? m.readyUntil : null, absent: m.absent && (r?.owner ?? false), askedWait: m.waitAskedAt !== null && !m.absent && !(m.readyUntil !== null && m.readyUntil > u.currentDay), match: (m.userId !== userId && r && games.get(r.club)) || null };
    }),
    invite: w.hostUserId === userId && w.inviteOpen ? { code: w.inviteCode!, expiresAt: w.inviteExpiresAt! } : null,
    // O meu jogo no ar: é o botão do andamento. O acabado já está na tela inicial.
    liveMatchId: own?.live ? own.id : null,
    arrived: mine && (awayFrom || !pace?.goingTo) ? await arrived(tx, w.universeId, mine, u.currentDay, awayFrom, !me!.absent && !!me!.missedFrom) : null,
    stoppedFor: pace?.goingTo ? [] : ((await watchOf(tx, w.universeId))?.stoppedFor ?? []).flatMap((id) => (id === userId ? [] : handles.get(id) ?? [])),
    ...days,
    // Só quem criou o mundo vê que o fechamento do dia está com problema.
    ...(w.hostUserId === userId ? await dayTrouble(tx, w.universeId, u.currentDay, ASIDE_AFTER) : { trouble: null, stalledOn: null }),
    // No mundo de hora marcada o dia fica aberto o tempo todo: não é fechamento.
    closing: pace?.byHand ? await closingDay(tx, w.universeId, u.currentDay, mine?.club) : null,
    // Sem jogo à frente e com a temporada fechada: dá para pular até a próxima.
    departures: gone.flatMap((d) => { const name = handles.get(d.userId); return name ? [{ name, removed: d.removed, newHost: d.newHostId ? handles.get(d.newHostId) ?? null : null, youHost: d.newHostId === userId }] : []; }),
    // Quem sai precisa saber o que cai junto.
    openDeals: mine?.owner ? (await clubNegotiations(tx, mine.club, { open: true, limit: 1000 })).length : 0,
    resumesOn: mine && !days.matchToday && !days.nextMatchOn ? await seasonResumesOn(tx, w.universeId, mine.club, u.currentDay) : null,
  };
}
/** O que surgiu para o clube desde que o mundo saiu pela última vez, ou desde que seguiu sem a pessoa (aí com os placares). Nulo: nada a contar. */
async function arrived(tx: Tx, universeId: string, { club: clubId, owner }: { club: string; owner: boolean }, today: string, awayFrom: string | null, back: boolean) {
  const w = await watchOf(tx, universeId), since = awayFrom ?? w?.wentFrom;
  if (!since || since >= today) return null;
  const seen = new Set(awayFrom ? [] : w!.seen), fresh = (await happenings(tx, universeId, [clubId], since)).filter((h) => !seen.has(h.key) && (!awayFrom || h.day >= since));
  const games = awayFrom ? await resultsSince(tx, universeId, clubId, since) : [];
  const done = await settled(tx, fresh, today), news = fresh.filter((h) => done.get(h.key) !== null);
  const returned = awayFrom ? await returnedSince(tx, universeId, clubId, since, today) : [];
  // As contas são de quem manda no clube.
  const cash = awayFrom && owner ? await cashSince(tx, clubId, since) : null;
  if (!news.length && !games.length && !returned.length && !(cash && (cash.netCents !== '0' || cash.top))) return null;
  const names = new Map((await playersOn(tx, [...returned, ...news.flatMap((h) => (h.playerId ? [h.playerId] : []))], today)).map((p) => [p.id, p.name]));
  const away = awayFrom ? { position: await positionSince(tx, clubId, since), cash, returned: returned.map((id) => ({ id, name: names.get(id)! })) } : null;
  const loanUntil = new Map((await tx.query<{ id: string; until: string }>(`SELECT id::text id, valid_until::text until FROM transfers.loan_request WHERE universe_id = $1 AND id::text = ANY($2::text[])`, [universeId, news.filter((h) => h.kind === 'loan').map((h) => h.key.slice(5))])).rows.map((r) => [r.id, r.until]));
  const out = await stillOut(tx, news, today), of = (o: 'won' | 'drew' | 'lost') => games.filter((g) => g.outcome === o).length;
  return {
    since, unread: back, away, record: { won: of('won'), drew: of('drew'), lost: of('lost') }, items: [
      ...games.slice(-10).map(({ day, ...match }) => ({ kind: 'result' as const, day, expiresOn: null, player: null, match, feeCents: null, out: false, back: null })),
      ...news.slice(-30).map((h) => ({ kind: done.has(h.key) ? 'sold' as const : h.kind, day: h.day, expiresOn: h.kind === 'loan' ? (loanUntil.get(h.key.slice(5)) ?? null) : null, player: h.playerId ? { id: h.playerId, name: names.get(h.playerId)! } : null, match: null, feeCents: done.get(h.key) ?? null, out: out.has(h.key), back: out.get(h.key)?.back ?? null })),
    ],
  };
}
/** Posição na liga da equipe principal, na saída e agora. Nulo: sem liga de tabela única, ou ainda sem jogo. */
async function positionSince(tx: Tx, clubId: string, since: string) {
  const entry = (await currentEntries(tx, clubId)).find((e) => e.category === 'men_first');
  const edition = entry && (await editionHeads(tx, [entry.editionId]))[0];
  if (!entry || edition?.competition.format !== 'league') return null;
  const at = async (before: string | null) => {
    const table = await standings(tx, entry.editionId, before), row = table.find((r) => r.teamId === entry.teamId);
    return row && table.some((r) => r.played > 0) ? row.position : null;
  };
  const now = await at(null);
  return now === null ? null : { competition: edition.competition.name, before: await at(since), now };
}
type WorldView = Awaited<ReturnType<typeof view>>;

export const myWorlds = (db: Db, userId: string) => snapshot(db, async (tx) => {
  const worlds: WorldView[] = [];
  const parked = await reopenable(tx, userId), named = await universesNamed(tx, parked.map((w) => w.universeId));
  const closed = parked.map((w) => ({ universeId: w.universeId, name: named.find((u) => u.id === w.universeId)!.name, until: w.until }));
  for (const w of await worldsOf(tx, userId)) worlds.push(await view(tx, userId, w));
  return { worlds, closed, latest: await ownRequest(tx, userId), limits: { person: WORLD_LIMITS.person, reached: await worldLimit(tx, userId) }, defaultClubs: DEFAULT_CLUBS, options: [...EXTRA_OPTIONS] };
});

/** O mundo de que a pessoa faz parte, travado. Para quem não é membro, ele não existe; membro que não é anfitrião só não pode. */
async function open(tx: Tx, userId: string, universeId: string, as: 'host' | 'member'): Promise<PrivateWorld> {
  const w = await lockWorld(tx, universeId);
  if (!w || !(await isWorldMember(tx, userId, universeId))) throw new AppError('universe_not_found');
  if (as === 'host' && w.hostUserId !== userId) throw new AppError('forbidden');
  return w;
}
const again = async (tx: Tx, userId: string, universeId: string): Promise<WorldView> => view(tx, userId, (await privateWorld(tx, universeId))!);

export function updateWorld(db: Db, userId: string, universeId: string, p: { dayMinutes?: number | null | undefined; maxMembers?: number | undefined; waitMinutes?: number | undefined; paused?: boolean | undefined; summaryMatches?: boolean | undefined }): Promise<WorldView> {
  return inShortTx(db, async (tx) => {
    if (!(await isWorldMember(tx, userId, universeId))) throw new AppError('universe_not_found');
    await lockDay(tx, universeId); // o universo antes do mundo, como quem larga um clube
    const w = await open(tx, userId, universeId, 'host');
    if (p.summaryMatches !== undefined) await setSummary(tx, universeId, p.summaryMatches);
    if (p.maxMembers !== undefined) await setMaxMembers(tx, w, p.maxMembers);
    if (p.waitMinutes !== undefined) await setWait(tx, universeId, p.waitMinutes);
    // Relógio só com amigos: sozinho, quem manda no tempo é o botão.
    if (p.dayMinutes != null && (w.mode === 'solo' || (await worldMembers(tx, universeId)).length < 2)) throw new AppError('invalid_request', ['dayMinutes']);
    if (p.dayMinutes !== undefined) await setPace(tx, universeId, paceFor(p.dayMinutes));
    if (p.dayMinutes !== undefined || p.waitMinutes !== undefined) await moveOn(tx, universeId);
    if (p.paused !== undefined) {
      if ((await paceOf(tx, [universeId])).get(universeId)?.byHand) throw new AppError('not_your_pace');
      await pausePace(tx, universeId, p.paused);
    }
    await audit(tx, userId, 'worlds.update', `universe:${universeId}`, { ...p });
    return again(tx, userId, universeId);
  });
}

export function changeInvite(db: Db, userId: string, universeId: string, opened: boolean): Promise<WorldView> {
  return inTx(db, async (tx) => {
    const w = await open(tx, userId, universeId, 'host');
    if (w.mode === 'solo') throw new AppError('forbidden');
    await setInvite(tx, universeId, opened);
    await audit(tx, userId, opened ? 'worlds.invite_opened' : 'worlds.invite_closed', `universe:${universeId}`); // sem o código: a auditoria é lida por operadores
    return again(tx, userId, universeId);
  });
}

/** A pessoa abriu o mundo; dismiss: já leu o que perdeu. */
export function seen(db: Db, userId: string, universeId: string, dismiss = false): Promise<WorldView> {
  return inTx(db, async (tx) => {
    await open(tx, userId, universeId, 'member');
    await markSeen(tx, universeId, userId, dismiss);
    return again(tx, userId, universeId);
  });
}

/** Diz até onde a pessoa deixa o mundo andar. Ele anda quando todos os donos de clube disserem. */
export function ready(db: Db, userId: string, universeId: string, to: 'day' | 'match' | 'preseason' | null, live = true): Promise<WorldView> {
  return inTx(db, async (tx) => {
    const w = await open(tx, userId, universeId, 'member'), mine = (await rolesInUniverse(tx, userId, universeId)).find((r) => r.role === 'owner');
    if (!mine || !(await paceOf(tx, [universeId])).get(universeId)?.byHand) throw new AppError('not_your_pace');
    const today = (await universesNamed(tx, [w.universeId]))[0]!.currentDay;
    // Um novo avanço começa a contar do zero.
    if (to !== null && !(await paceOf(tx, [universeId])).get(universeId)!.goingTo) await setWatch(tx, universeId, null, []);
    const until = to === null ? null : to === 'day' ? addDays(today, 1)
      : (to === 'preseason' ? await seasonResumesOn(tx, universeId, mine.clubId, today) : (await matchDays(tx, mine.clubId, today)).nextMatchOn) ?? addDays(today, AHEAD);
    await setReady(tx, universeId, userId, until, true);
    await setResultsOnly(tx, universeId, userId, to !== null && !live ? today : null);
    await moveOn(tx, universeId);
    return again(tx, userId, universeId);
  });
}

/**
 * Mexer no relógio de uma partida em andamento, num mundo à mão: só o dono de um dos dois clubes, e nunca com outra pessoa no comando do outro lado.
 * pause: parar o relógio é só do mundo solo; entre amigos, seguraria o dia de todos.
 */
function ownClock(db: Db, userId: string, matchId: string, pause = false): Promise<void> {
  return inTx(db, async (tx) => {
    const v = await viewer(tx, matchId, userId), universeId = (v.m as typeof v.m & { universe_id: string }).universe_id;
    const owns = (await rolesInUniverse(tx, userId, universeId)).some((r) => r.role === 'owner' && v.clubs.includes(r.clubId));
    const mode = (await privateWorld(tx, universeId))?.mode;
    if (!owns || !mode || (pause && mode !== 'solo') || !(await paceOf(tx, [universeId])).get(universeId)?.byHand || await otherOwner(tx, universeId, v.clubs, userId)) throw new AppError('not_your_pace');
  });
}

/** Termina agora uma partida em andamento: o motor joga o resto com as ordens já dadas. */
export async function finishMatch(db: Db, userId: string, matchId: string): Promise<{ status: 'completed' }> {
  await ownClock(db, userId, matchId);
  await concludeNow(db, matchId);
  return { status: 'completed' };
}

/** Passa a partida em andamento mais depressa, de volta à velocidade marcada, ou a para (0) por até dois minutos. O resultado não muda. */
export async function matchSpeed(db: Db, userId: string, matchId: string, times: 0 | 1 | 2 | 4): Promise<{ speed: number }> {
  await ownClock(db, userId, matchId, times === 0);
  return { speed: await setLiveSpeed(db, matchId, times) };
}

/** Quem tem o código vê o bastante para decidir se entra. */
export const seeInvite = (db: Db, userId: string, code: string) => snapshot(db, async (tx) => {
  const w = await worldByCode(tx, code);
  if (!w) throw new AppError('world_invite_not_found');
  const v = await view(tx, userId, w);
  return { universeId: v.universeId, name: v.name, host: v.members.find((m) => m.host)!.handle, members: v.members.length, maxMembers: v.maxMembers, currentDay: v.currentDay, dayMinutes: v.dayMinutes, joined: v.members.some((m) => m.you) };
});

/** Sem conta: só o bastante para a pessoa saber de quem é o convite. */
export const inviteCard = (db: Db, code: string) => snapshot(db, async (tx) => {
  const w = await worldByCode(tx, code);
  // Vencido, fechado, trocado ou sem vaga: a mesma resposta de um código que nunca existiu.
  if (!w || (await worldMembers(tx, w.universeId)).length >= w.maxMembers) throw new AppError('world_invite_not_found');
  return { name: (await universesNamed(tx, [w.universeId]))[0]!.name, host: (await handlesOf(tx, [w.hostUserId!])).get(w.hostUserId!)! };
});

export function joinWorld(db: Db, userId: string, code: string): Promise<WorldView> {
  return inTx(db, async (tx) => {
    await lockUser(tx, userId);
    const found = await worldByCode(tx, code), w = found && await lockWorld(tx, found.universeId);
    // O código pode ter sido trocado durante a espera.
    if (!w || w.inviteCode !== found.inviteCode) throw new AppError('world_invite_not_found');
    if (await enterWorld(tx, w, userId)) await audit(tx, userId, 'worlds.join', `universe:${w.universeId}`);
    return view(tx, userId, w);
  });
}

/** Sair, ou o anfitrião tirar alguém. Repetir não tem efeito. */
export function removeMember(db: Db, userId: string, universeId: string, memberId: string): Promise<void> {
  return inShortTx(db, async (tx) => {
    const w = await privateWorld(tx, universeId);
    if (!w || !(await isWorldMember(tx, userId, universeId))) throw new AppError('universe_not_found');
    if (memberId !== userId && w.hostUserId !== userId) throw new AppError('forbidden');
    await lockMember(tx, memberId);
    if (!(await isWorldMember(tx, memberId, universeId))) return;
    const r = await quitWorld(tx, w, memberId, memberId !== userId);
    // O código que a pessoa conhece deixa de valer: senão, quem foi tirado voltava em seguida.
    if (memberId !== userId && w.inviteCode) await setInvite(tx, universeId, true);
    await audit(tx, userId, memberId === userId ? 'worlds.leave' : 'worlds.remove', `universe:${universeId}`, { member: memberId, ...r });
  });
}

/** Só o anfitrião, de outra pessoa com clube, em mundo que anda à mão: é o único que espera por alguém. */
export function away(db: Db, userId: string, universeId: string, memberId: string, is: boolean): Promise<WorldView> {
  return inTx(db, async (tx) => {
    await open(tx, userId, universeId, 'host');
    if (!(await paceOf(tx, [universeId])).get(universeId)?.byHand) throw new AppError('not_your_pace');
    if (memberId === userId || !(await rolesInUniverse(tx, memberId, universeId)).some((r) => r.role === 'owner')) throw new AppError('invalid_request', ['userId']);
    await setAway(tx, universeId, memberId, is);
    await moveOn(tx, universeId);
    await audit(tx, userId, is ? 'worlds.away' : 'worlds.back', `universe:${universeId}`, { member: memberId });
    return again(tx, userId, universeId);
  });
}

/** Fecha para todos. Por alguns dias o anfitrião pode reabrir, e cada um volta com o mesmo clube. */
export function closeWorld(db: Db, userId: string, universeId: string): Promise<void> {
  return inShortTx(db, async (tx) => {
    const seen = await privateWorld(tx, universeId);
    if (!seen || !(await isWorldMember(tx, userId, universeId))) throw new AppError('universe_not_found');
    if (seen.hostUserId !== userId) throw new AppError('forbidden');
    await lockDay(tx, universeId); // o universo antes do mundo, como quem larga um clube
    if (!(await lockWorld(tx, universeId))) throw new AppError('universe_not_found');
    await parkRoles(tx, universeId, (await worldMembers(tx, universeId)).map((m) => m.userId), userId);
    await audit(tx, userId, 'worlds.close', `universe:${universeId}`);
  });
}

export function reopenWorld(db: Db, userId: string, universeId: string): Promise<WorldView> {
  return inShortTx(db, async (tx) => {
    if (!(await reopenable(tx, userId)).some((w) => w.universeId === universeId)) throw new AppError('universe_not_found');
    if ((await countWorlds(tx, userId)) >= WORLD_LIMITS.person) throw new AppError('world_limit', ['person']);
    await lockDay(tx, universeId);
    if (!(await unparkRoles(tx, universeId, userId))) throw new AppError('universe_not_found');
    await audit(tx, userId, 'worlds.reopen', `universe:${universeId}`);
    return again(tx, userId, universeId);
  });
}

/** Conta que acabou de ser apagada sai sozinha em instantes: quem pediu só precisa tentar de novo, e não é ele que está sem sessão. */
const lockMember = (tx: Tx, memberId: string): Promise<void> => lockUser(tx, memberId).catch((e: unknown) => { throw e instanceof AppError ? new AppError('conflict') : e; });
