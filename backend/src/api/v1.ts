import { z } from 'zod';
import { ERRORS } from '../platform/errors.ts';

/** Contrato público v1. Mudança incompatível exige v2; docs/api/v1.json é conferido por teste. */
const id = z.string().regex(/^[1-9][0-9]{0,17}$/); // bigint como texto: JSON perde precisão acima de 2^53
const pct = z.int().min(0).max(100);
const side = z.enum(['home', 'away']);
const key = { clientKey: z.uuid(), side };

export const Command = z.discriminatedUnion('type', [
  z.strictObject({ ...key, type: z.literal('set_formation'), formation: z.enum(['4-4-2', '4-3-3', '3-5-2']) }),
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
export const ClubPresence = z.strictObject({ members: z.array(z.strictObject({ userId: id, status: z.enum(['online', 'busy', 'in_match', 'offline']) })) });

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
const route = <M extends string, P extends z.ZodType, B extends z.ZodType | null, R extends z.ZodType | null>(
  method: M, path: string, status: number, params: P, body: B, response: R, auth = true, stream: z.ZodType | null = null) => ({ method, path, status, params, body, response, auth, stream });

export const routes = {
  createSession: route('POST', '/v1/sessions', 201, none, NewSession, NewSessionResult, false),
  listSessions: route('GET', '/v1/sessions', 200, none, null, SessionList),
  deleteSession: route('DELETE', '/v1/sessions/{sessionId}', 204, z.strictObject({ sessionId: z.uuid() }), null, null),
  getMe: route('GET', '/v1/me', 200, none, null, Me),
  updateMe: route('PATCH', '/v1/me', 200, none, ProfilePatch, Me),
  deleteMe: route('DELETE', '/v1/me', 204, none, null, null),
  exportMe: route('GET', '/v1/me/export', 200, none, null, AccountExport),
  setPresence: route('PUT', '/v1/me/presence', 204, none, Presence, null),
  getClubPresence: route('GET', '/v1/clubs/{clubId}/presence', 200, z.strictObject({ clubId: id }), null, ClubPresence),
  submitCommand: route('POST', '/v1/matches/{matchId}/commands', 202, MatchParams, Command, CommandAck),
  attendMatch: route('PUT', '/v1/matches/{matchId}/attendance', 200, MatchParams, Attend, Attendance),
  watchMatch: route('GET', '/v1/matches/{matchId}/live', 200, MatchParams, null, null, true, LiveStream),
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
    case 'set_formation': return { type: 0, a: ['4-4-2', '4-3-3', '3-5-2'].indexOf(c.formation), b: 0 };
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
    params: z.toJSONSchema(r.params), body: r.body && z.toJSONSchema(r.body), response: r.response && z.toJSONSchema(r.response),
    ...(r.stream ? { stream: z.toJSONSchema(r.stream) } : {}),
  }])),
});
