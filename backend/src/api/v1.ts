import { z } from 'zod';
import { ERRORS } from '../platform/errors.ts';
import { FORMATIONS } from '../modules/matches/contract.ts';
import { PROBLEMS, SLOTS } from '../app/management.ts';

/** Contrato público v1. Mudança incompatível exige v2; docs/api/v1.json é conferido por teste. */
const id = z.string().regex(/^[1-9][0-9]{0,17}$/); // bigint como texto: JSON perde precisão acima de 2^53
const pct = z.int().min(0).max(100);
const side = z.enum(['home', 'away']);
const key = { clientKey: z.uuid(), side };

export const Command = z.discriminatedUnion('type', [
  z.strictObject({ ...key, type: z.literal('set_formation'), formation: z.enum(FORMATIONS) }),
  z.strictObject({ ...key, type: z.literal('set_line'), value: pct }),
  z.strictObject({ ...key, type: z.literal('set_width'), value: pct }),
  z.strictObject({ ...key, type: z.literal('set_intensity'), value: pct }),
  z.strictObject({ ...key, type: z.literal('substitute'), outIndex: z.int().min(0).max(255), inIndex: z.int().min(0).max(255) }),
]);
export type Command = z.infer<typeof Command>;
export const CommandAck = z.strictObject({ seq: z.int().positive(), replayed: z.boolean() });
export const Attend = z.strictObject({ side });
/** Situação ao reconectar. lastSeq diz quais ordens foram registradas; snapshot é o estado visível atual, em hexadecimal. */
export const Attendance = z.strictObject({ tick: z.int().min(0), control: z.enum(['human', 'autopilot']), lastSeq: z.int().min(0), snapshot: z.string().nullable() });
export const MatchParams = z.strictObject({ matchId: id });

const tick = z.int().min(0);
const orderBase = { tick, side, undone: z.boolean() };
const Pitch = z.strictObject({ length: z.number(), width: z.number(), surface: z.string() });
const Team = z.strictObject({ clubId: id, teamId: id, players: z.array(id) });
const Teams = z.strictObject({ home: Team, away: Team });
/** Partida concluída, sem simular. orders traz só as do lado de quem pede; clip é o trecho sugerido para mostrar o lance. */
export const Replay = z.strictObject({
  matchId: id, tickRate: z.int(), totalTicks: tick, hash: z.string(), engineVersion: z.string(),
  pitch: Pitch, teams: Teams,
  events: z.array(z.strictObject({ tick, type: z.string(), side: side.nullable(), detail: z.string(), clip: z.strictObject({ fromTick: tick, toTick: tick }) })),
  orders: z.array(z.strictObject({ ...orderBase, type: z.string(), a: z.int(), b: z.int() })),
});
/** frames: base64 de `count` quadros seguidos de `frameBytes` bytes, um a cada `every` ticks a partir de fromTick. */
export const ReplayFrames = z.strictObject({ fromTick: tick, every: z.int().positive(), frameBytes: z.int().positive(), count: z.int().positive(), frames: z.string() });
const tickText = z.string().regex(/^(0|[1-9][0-9]{0,6})$/);

/**
 * Partida ao vivo em Server-Sent Events. Uma mensagem `state` ao entrar, depois uma `play` a cada 100 ms e `end` no fim.
 * Ao reconectar, mande o último id em Last-Event-ID: `state` traz só os lances que faltam; com reset true, descarte os
 * que tinha. Conexão que cai sem `end`: reconectar. frame e frames são base64 no formato dos quadros do replay.
 */
const Control = z.strictObject({ home: z.enum(['human', 'autopilot']), away: z.enum(['human', 'autopilot']) });
const Tactics = z.strictObject({ formation: z.enum(['4-4-2', '4-3-3', '3-5-2']), line: z.int(), width: z.int(), intensity: z.int() });
const InForce = z.strictObject({ home: Tactics.nullable(), away: Tactics.nullable() });
const LiveEvents = z.array(z.strictObject({ tick, type: z.string(), side: side.nullable(), detail: z.string() }));
export const LiveStream = z.strictObject({
  /** orders: ordens em vigor, só do lado em que a pessoa tem cargo. */
  state: z.strictObject({ matchId: id, tickRate: z.int(), totalTicks: tick, tick, pitch: Pitch, teams: Teams, frame: z.string(), control: Control, orders: InForce, reset: z.boolean(), events: LiveEvents }),
  play: z.strictObject({ tick, count: z.int().min(0), frames: z.string(), control: Control, /** nulo quando nada mudou */ orders: InForce.nullable(), events: LiveEvents }),
  /** replaced: a mesma pessoa abriu transmissões demais; não reconectar sozinho. */
  end: z.strictObject({ status: z.enum(['completed', 'void', 'replaced']), hash: z.string().nullable() }),
});

const time = z.iso.datetime();
export const NewSession = z.strictObject({ loginToken: z.string().min(1).max(8192), device: z.string().trim().min(1).max(80).regex(/^[^\p{Cc}]*$/u) });
export const NewSessionResult = z.strictObject({ token: z.string(), userId: id, created: z.boolean() });
const SessionInfo = z.strictObject({ id: z.uuid(), device: z.string(), createdAt: time, lastSeenAt: time });
export const SessionList = z.strictObject({ currentId: z.uuid(), sessions: z.array(SessionInfo) });
export const Profile = z.strictObject({ id, handle: z.string(), locale: z.string(), createdAt: time });
/** operator: pode abrir as rotas de operação. */
export const Me = Profile.extend({ operator: z.boolean() });
export const ProfilePatch = z.strictObject({
  handle: z.string().regex(/^[\p{L}\p{N}_-]{3,24}$/u).refine((h) => !/^(apagado|treinador)-/i.test(h)).optional(),
  locale: z.enum(['pt-BR', 'en', 'es']).optional(),
});
export const AccountExport = z.strictObject({
  profile: Profile, sessions: z.array(SessionInfo), identities: z.array(z.strictObject({ issuer: z.string(), subject: z.string() })),
  roles: z.array(z.strictObject({ clubId: id, role: z.string() })), activity: z.array(z.strictObject({ action: z.string(), target: z.string(), at: time })),
});
export const Presence = z.strictObject({ status: z.enum(['online', 'busy', 'in_match']) });
export const ClubPresence = z.strictObject({ members: z.array(z.strictObject({ userId: id, handle: z.string(), status: z.enum(['online', 'busy', 'in_match', 'offline']) })) });

const day = z.iso.date().refine((d) => d >= '0001'); // o PostgreSQL não tem ano zero
const cents = z.string().regex(/^(0|-?[1-9][0-9]*)$/); // centavos como texto; débito positivo, crédito negativo
const limit = z.string().regex(/^([1-9][0-9]?|100)$/).default('50').transform(Number);
const teamRef = { teamId: id, clubId: id, category: z.string() };
const clubHead = { id, name: z.string(), shortName: z.string(), universeId: id, currentDay: day };
/** Nulo enquanto não há resultado: a partida não terminou ou o motor ainda não produz gols. */
const score = z.strictObject({ home: z.int().min(0), away: z.int().min(0) }).nullable();
const matchStatus = z.enum(['live', 'completed', 'void']);
const rating = z.int().min(1).max(100);

const attributes = z.strictObject({
  effectiveOn: day, pace: rating, acceleration: rating, stamina: rating, strength: rating, passing: rating, dribbling: rating,
  finishing: rating, tackling: rating, positioning: rating, goalkeeping: rating, composure: rating,
});

export const MyClubs = z.strictObject({ clubs: z.array(z.strictObject({ ...clubHead, roles: z.array(z.string()), permissions: z.array(z.string()) })) });
export const Club = z.strictObject({
  ...clubHead, control: z.enum(['human', 'ai']), country: z.strictObject({ id, code: z.string(), name: z.string() }),
  teams: z.array(z.strictObject({ id, category: z.string() })),
});
export const Squad = z.strictObject({
  ...teamRef, currentDay: day,
  players: z.array(z.strictObject({
    id, name: z.string(), birthDate: day, age: z.int(), preferredFoot: z.enum(['left', 'right', 'both']), heightCm: z.int(),
    position: z.string(), secondaryPositions: z.array(z.string()),
    // Descansado é 1; nula se o atleta ainda não é acompanhado pela academia.
    condition: z.number().min(0).max(1).nullable(),
    attributes: attributes.nullable(),
    // endsOn: último dia de vigência. Salário nulo: falta a permissão contracts.view.
    contract: z.strictObject({ endsOn: day, wageCentsMonth: cents.nullable() }).nullable(),
  })),
});
export const FixturesQuery = z.strictObject({
  from: day.optional(), to: day.optional(), limit,
  cursor: z.string().regex(/^[0-9]{4}-[0-9]{2}-[0-9]{2}_[1-9][0-9]{0,17}$/).refine((c) => day.safeParse(c.slice(0, 10)).success).optional(),
}).refine((q) => !q.from || !q.to || q.from <= q.to, { path: ['to'] });
export const Fixtures = z.strictObject({
  fixtures: z.array(z.strictObject({
    id, day, teamId: id, category: z.string(), venue: side, opponent: z.strictObject({ clubId: id, name: z.string(), shortName: z.string() }),
    competition: z.strictObject({ id, name: z.string(), season: z.string() }).nullable(),
    match: z.strictObject({ id, status: matchStatus, score }).nullable(),
  })),
  nextCursor: z.string().nullable(),
});
export const FinanceQuery = z.strictObject({ cursor: id.optional(), limit });
export const Finance = z.strictObject({
  accounts: z.array(z.strictObject({ code: z.string(), kind: z.enum(['asset', 'liability', 'equity', 'revenue', 'expense']), balanceCents: cents })),
  transactions: z.array(z.strictObject({
    id, worldDay: day, description: z.string(), postedAt: time, entries: z.array(z.strictObject({ account: z.string(), cents })),
  })),
  nextCursor: z.string().nullable(),
});
const MatchSide = z.strictObject({
  ...teamRef, name: z.string(), shortName: z.string(),
  lineup: z.array(z.strictObject({ rosterIndex: z.int().min(0), playerId: id, name: z.string() })),
});
export const Match = z.strictObject({
  id, fixtureId: id, day, status: matchStatus, score, halfSeconds: z.int(), finalTick: z.int().nullable(), completedAt: time.nullable(),
  home: MatchSide, away: MatchSide,
  // A súmula só existe depois da partida concluída. Eventos command_* são só os do próprio lado.
  events: z.array(z.strictObject({ tick: z.int().min(0), type: z.string(), side: side.nullable(), commandSeq: z.int().positive().nullable(), detail: z.string() })),
});

const teamHead = { ...teamRef, currentDay: day, canEdit: z.boolean() };
const pick = { playerId: id, name: z.string(), problem: z.enum(PROBLEMS).nullable() };
/** Nulo: sem ordem, vale o padrão do motor. */
const orders = z.strictObject({
  formation: z.enum(FORMATIONS).nullable().default(null), line: pct.nullable().default(null), width: pct.nullable().default(null), intensity: pct.nullable().default(null),
});
export const Lineup = z.strictObject({
  ...teamHead, version: z.int().min(0), // 0: nenhuma escalação salva
  starters: z.array(z.strictObject({ position: z.enum(SLOTS), ...pick })), bench: z.array(z.strictObject(pick)), orders,
  updatedAt: time.nullable(), updatedBy: z.string().nullable(),
});
/** version: a última lida. Titulares na ordem GK, RB, CB, CB, LB, RW, CM, CM, LW, ST, ST. */
export const NewLineup = z.strictObject({
  version: z.int().min(0).max(2147483646), starters: z.array(id).length(SLOTS.length), bench: z.array(id).max(7).default([]),
  orders: orders.prefault({}),
});
const focus = z.enum(['balanced', 'physical', 'technical', 'tactical', 'goalkeeping']);
const plan = z.strictObject({ weekStart: day, focus, intensity: pct, source: z.enum(['plan', 'inherited', 'default']) });
export const Training = z.strictObject({
  ...teamHead, current: plan, next: plan,
  players: z.array(z.strictObject({ playerId: id, name: z.string(), condition: z.number().min(0).max(1).nullable() })),
});
export const NewTraining = z.strictObject({ weekStart: day, focus, intensity: pct });
const edition = z.strictObject({
  id, season: z.string(), state: z.enum(['scheduled', 'running', 'finished']), championTeamId: id.nullable(),
  competition: z.strictObject({ id, name: z.string(), format: z.enum(['league', 'cup']), category: z.string(), tier: z.int().nullable() }),
});
const count = z.int().min(0);
/** Partidas concluídas sem placar não entram na tabela. Posição nula: nenhum resultado ainda. */
const table = { position: z.int().positive().nullable(), played: count, points: count };
export const ClubCompetitions = z.strictObject({
  competitions: z.array(z.strictObject({
    teamId: id, category: z.string(), edition, matchesWithoutScore: count, league: z.strictObject(table).nullable(),
    cup: z.strictObject({ round: z.int().positive(), status: z.enum(['alive', 'eliminated', 'champion']) }).nullable(),
  })),
});
const teamLabel = z.strictObject({ teamId: id, clubId: id, name: z.string(), shortName: z.string() });
export const Standings = z.strictObject({
  edition, matchesWithoutScore: count,
  table: z.array(z.strictObject({ ...table, team: teamLabel, won: count, drawn: count, lost: count, goalsFor: count, goalsAgainst: count, byLot: z.boolean() })).nullable(),
  bracket: z.array(z.strictObject({
    round: z.int().positive(), slot: z.int().positive(), home: teamLabel, away: teamLabel.nullable(), winnerTeamId: id.nullable(),
    decidedBy: z.enum(['bye', 'match', 'replay', 'lot']).nullable(),
  })).nullable(),
});
const country = z.strictObject({ id, code: z.string(), name: z.string() });
export const Player = z.strictObject({
  id, universeId: id, currentDay: day, name: z.string(), position: z.string(), secondaryPositions: z.array(z.string()), birthDate: day, age: z.int(),
  preferredFoot: z.enum(['left', 'right', 'both']), heightCm: z.int(), country, retired: z.boolean(),
  club: z.strictObject({ id, name: z.string(), shortName: z.string() }).nullable(), team: z.strictObject({ id, category: z.string() }).nullable(),
  season: z.strictObject({ year: z.int(), matches: count, minutes: count }),
  // Nulo: o atleta não é de um clube em que você vê o elenco. Do mais novo ao mais antigo, até 200.
  attributeHistory: z.array(attributes).nullable(),
  // Só as avaliações dos seus clubes, da mais nova à mais antiga, até 24.
  potentialEstimates: z.array(z.strictObject({ clubId: id, estimatedOn: day, low: rating, high: rating, confidence: z.number().min(0).max(1) })),
});
export const Claim = z.strictObject({ clubId: id, replayed: z.boolean() });
export const Universes = z.strictObject({ universes: z.array(z.strictObject({ id, name: z.string(), currentDay: day })) });
export const UniverseClubsQuery = z.strictObject({ country: id.optional(), cursor: id.optional(), limit });
export const UniverseClubs = z.strictObject({
  clubs: z.array(z.strictObject({
    id, name: z.string(), shortName: z.string(), country, reputation: rating, control: z.enum(['human', 'ai']),
    division: z.strictObject({ competitionId: id, name: z.string(), tier: z.int() }).nullable(),
  })),
  nextCursor: z.string().nullable(),
});

/** Só para operadores; os demais recebem forbidden. Listas do resumo têm no máximo 100 linhas. */
const n = z.int().min(0), when = z.iso.datetime(), text = z.string();
export const Operations = z.strictObject({
  days: z.number(),
  /** Do processo que respondeu; com vários servidores, cada resposta pode vir de outro. */
  server: z.strictObject({ name: text, uptimeSeconds: n, memoryMb: n, liveMatches: n, watchers: n, lagSeconds: z.number() }),
  alerts: z.array(z.strictObject({ rule: text, severity: z.enum(['critical', 'warning']), subject: text, value: z.number(), threshold: z.number(), detail: text })),
  live: z.array(z.strictObject({ matchId: id, server: text.nullable(), hasOwner: z.boolean(), overdueSeconds: z.number(), recoveries: n, tick, startedAt: when })),
  failures: z.array(z.strictObject({ matchId: id, stillLive: z.boolean(), count: n, lastHour: n, servers: z.array(text), lastAt: when, lastPhase: text, lastTick: tick.nullable(), lastMessage: text })),
  pending: z.array(z.strictObject({ consumer: text, pending: n, oldestSeconds: z.number() })),
  refusedOrders: z.array(z.strictObject({ matchId: id, side, reason: text, count: n })),
  rollbacks: z.array(z.strictObject({ matchId: id, fromTick: tick, toTick: tick, reason: text, note: text, actorUserId: id, voided: n.nullable(), at: when })),
  autopilot: z.array(z.strictObject({ clubId: id, club: text, matches: n, switches: n, ended: n })),
});
/** Investigação de uma partida, com a prancheta dos dois lados. result: applied, o motivo da recusa, ou nulo antes do fim. */
export const Investigation = z.strictObject({
  match: z.strictObject({ matchId: id, status: text, competitive: z.boolean(), engineVersion: text.nullable(), rules: z.int(), hash: text.nullable(), completedAt: when.nullable() }),
  orders: z.array(z.strictObject({ side, seq: n, userId: id, tick, type: text, a: z.int(), b: z.int(), at: when, undone: z.boolean(), result: text.nullable() })),
  failures: z.array(z.strictObject({ server: text, phase: text, tick: tick.nullable(), message: text, at: when })),
  rollbacks: z.array(z.strictObject({ fromTick: tick, toTick: tick, reason: text, note: text, actorUserId: id, at: when })),
  control: z.array(z.strictObject({ side, tick, control: text, at: when })),
});
export const AuditLog = z.strictObject({ entries: z.array(z.strictObject({ id, actorUserId: id.nullable(), action: text, target: text, detail: z.record(z.string(), z.unknown()), at: when })) });

const none = z.strictObject({});
const TeamParams = z.strictObject({ teamId: id });
const ClubParams = z.strictObject({ clubId: id });
const route = <M extends string, P extends z.ZodType, B extends z.ZodType | null, R extends z.ZodType | null, Q extends z.ZodType = typeof none>(
  method: M, path: string, status: number, params: P, body: B, response: R, auth = true, query: Q = none as z.ZodType as Q, stream: z.ZodType | null = null) => ({ method, path, status, params, query, body, response, auth, stream });

export const routes = {
  createSession: route('POST', '/v1/sessions', 201, none, NewSession, NewSessionResult, false),
  listSessions: route('GET', '/v1/sessions', 200, none, null, SessionList),
  deleteSession: route('DELETE', '/v1/sessions/{sessionId}', 204, z.strictObject({ sessionId: z.uuid() }), null, null),
  getMe: route('GET', '/v1/me', 200, none, null, Me),
  updateMe: route('PATCH', '/v1/me', 200, none, ProfilePatch, Me),
  deleteMe: route('DELETE', '/v1/me', 204, none, null, null),
  exportMe: route('GET', '/v1/me/export', 200, none, null, AccountExport),
  setPresence: route('PUT', '/v1/me/presence', 204, none, Presence, null),
  getClubPresence: route('GET', '/v1/clubs/{clubId}/presence', 200, ClubParams, null, ClubPresence),
  getMyClubs: route('GET', '/v1/me/clubs', 200, none, null, MyClubs),
  getClub: route('GET', '/v1/clubs/{clubId}', 200, ClubParams, null, Club),
  getSquad: route('GET', '/v1/teams/{teamId}/squad', 200, TeamParams, null, Squad),
  getClubFixtures: route('GET', '/v1/clubs/{clubId}/fixtures', 200, ClubParams, null, Fixtures, true, FixturesQuery),
  getClubFinance: route('GET', '/v1/clubs/{clubId}/finance', 200, ClubParams, null, Finance, true, FinanceQuery),
  getLineup: route('GET', '/v1/teams/{teamId}/lineup', 200, TeamParams, null, Lineup),
  putLineup: route('PUT', '/v1/teams/{teamId}/lineup', 200, TeamParams, NewLineup, Lineup),
  getTraining: route('GET', '/v1/teams/{teamId}/training', 200, TeamParams, null, Training),
  putTraining: route('PUT', '/v1/teams/{teamId}/training', 200, TeamParams, NewTraining, Training),
  getClubCompetitions: route('GET', '/v1/clubs/{clubId}/competitions', 200, ClubParams, null, ClubCompetitions),
  getStandings: route('GET', '/v1/editions/{editionId}/standings', 200, z.strictObject({ editionId: id }), null, Standings),
  getPlayer: route('GET', '/v1/players/{playerId}', 200, z.strictObject({ playerId: id }), null, Player),
  claimClub: route('POST', '/v1/clubs/{clubId}/claim', 200, ClubParams, null, Claim),
  releaseClub: route('DELETE', '/v1/clubs/{clubId}/claim', 204, ClubParams, null, null),
  getUniverses: route('GET', '/v1/universes', 200, none, null, Universes),
  getUniverseClubs: route('GET', '/v1/universes/{universeId}/clubs', 200, z.strictObject({ universeId: id }), null, UniverseClubs, true, UniverseClubsQuery),
  getMatch: route('GET', '/v1/matches/{matchId}', 200, MatchParams, null, Match),
  submitCommand: route('POST', '/v1/matches/{matchId}/commands', 202, MatchParams, Command, CommandAck),
  attendMatch: route('PUT', '/v1/matches/{matchId}/attendance', 200, MatchParams, Attend, Attendance),
  watchMatch: route('GET', '/v1/matches/{matchId}/live', 200, MatchParams, null, null, true, none, LiveStream),
  getReplay: route('GET', '/v1/matches/{matchId}/replay', 200, MatchParams, null, Replay),
  getReplayFrames: route('GET', '/v1/matches/{matchId}/replay/{fromTick}/{toTick}', 200, z.strictObject({ matchId: id, fromTick: tickText, toTick: tickText }), null, ReplayFrames),
  getOperations: route('GET', '/v1/operations', 200, none, null, Operations),
  getOperationsMatch: route('GET', '/v1/operations/matches/{matchId}', 200, MatchParams, null, Investigation),
  getOperationsAudit: route('GET', '/v1/operations/audit', 200, none, null, AuditLog),
  /** Página seguinte: ações anteriores a esta. */
  getOperationsAuditBefore: route('GET', '/v1/operations/audit/before/{auditId}', 200, z.strictObject({ auditId: id }), null, AuditLog),
} as const;
export type Routes = typeof routes;

const ORDERS = ['set_formation', 'set_line', 'set_width', 'set_intensity', 'substitute'] as const;
export const orderName = (type: number): string => ORDERS[type] ?? `unknown_${type}`;

/** 202 confirma o registro. O aceite ou a recusa esportiva chega depois, como evento da partida. */
export function toEngine(c: Command): { type: number; a: number; b: number } {
  switch (c.type) {
    case 'set_formation': return { type: 0, a: FORMATIONS.indexOf(c.formation), b: 0 };
    case 'set_line': return { type: 1, a: c.value, b: 0 };
    case 'set_width': return { type: 2, a: c.value, b: 0 };
    case 'set_intensity': return { type: 3, a: c.value, b: 0 };
    case 'substitute': return { type: 4, a: c.outIndex, b: c.inIndex };
  }
}

export const document = () => ({
  version: 1,
  errors: ERRORS,
  routes: Object.fromEntries(Object.entries(routes).map(([name, r]) => [name, {
    method: r.method, path: r.path, status: r.status, auth: r.auth,
    params: z.toJSONSchema(r.params), query: z.toJSONSchema(r.query, { io: 'input' }), body: r.body && z.toJSONSchema(r.body, { io: 'input' }), response: r.response && z.toJSONSchema(r.response),
    ...(r.stream ? { stream: z.toJSONSchema(r.stream) } : {}),
  }])),
});
