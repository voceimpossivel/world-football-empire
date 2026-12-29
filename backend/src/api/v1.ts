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
export const MatchParams = z.strictObject({ matchId: id });

const time = z.iso.datetime();
export const NewSession = z.strictObject({ loginToken: z.string().min(1).max(8192), device: z.string().trim().min(1).max(80) });
export const NewSessionResult = z.strictObject({ token: z.string(), userId: id, created: z.boolean() });
const SessionInfo = z.strictObject({ id: z.uuid(), device: z.string(), createdAt: time, lastSeenAt: time });
export const SessionList = z.strictObject({ currentId: z.uuid(), sessions: z.array(SessionInfo) });
export const Profile = z.strictObject({ id, handle: z.string(), locale: z.string(), createdAt: time });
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

export const MyClubs = z.strictObject({ clubs: z.array(z.strictObject({ ...clubHead, roles: z.array(z.string()), permissions: z.array(z.string()) })) });
export const Club = z.strictObject({
  ...clubHead, control: z.enum(['human', 'ai']), country: z.strictObject({ id, code: z.string(), name: z.string() }),
  teams: z.array(z.strictObject({ id, category: z.string() })),
});
export const Squad = z.strictObject({
  ...teamRef, currentDay: day,
  players: z.array(z.strictObject({
    id, name: z.string(), birthDate: day, age: z.int(), preferredFoot: z.enum(['left', 'right', 'both']), heightCm: z.int(),
    attributes: z.strictObject({
      effectiveOn: day, pace: rating, acceleration: rating, stamina: rating, strength: rating, passing: rating, dribbling: rating,
      finishing: rating, tackling: rating, positioning: rating, goalkeeping: rating, composure: rating,
    }).nullable(),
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

const none = z.strictObject({});
const ClubParams = z.strictObject({ clubId: id });
const route = <M extends string, P extends z.ZodType, B extends z.ZodType | null, R extends z.ZodType | null, Q extends z.ZodType = typeof none>(
  method: M, path: string, status: number, params: P, body: B, response: R, auth = true, query: Q = none as z.ZodType as Q) => ({ method, path, status, params, query, body, response, auth });

export const routes = {
  createSession: route('POST', '/v1/sessions', 201, none, NewSession, NewSessionResult, false),
  listSessions: route('GET', '/v1/sessions', 200, none, null, SessionList),
  deleteSession: route('DELETE', '/v1/sessions/{sessionId}', 204, z.strictObject({ sessionId: z.uuid() }), null, null),
  getMe: route('GET', '/v1/me', 200, none, null, Profile),
  updateMe: route('PATCH', '/v1/me', 200, none, ProfilePatch, Profile),
  deleteMe: route('DELETE', '/v1/me', 204, none, null, null),
  exportMe: route('GET', '/v1/me/export', 200, none, null, AccountExport),
  setPresence: route('PUT', '/v1/me/presence', 204, none, Presence, null),
  getClubPresence: route('GET', '/v1/clubs/{clubId}/presence', 200, ClubParams, null, ClubPresence),
  getMyClubs: route('GET', '/v1/me/clubs', 200, none, null, MyClubs),
  getClub: route('GET', '/v1/clubs/{clubId}', 200, ClubParams, null, Club),
  getSquad: route('GET', '/v1/teams/{teamId}/squad', 200, z.strictObject({ teamId: id }), null, Squad),
  getClubFixtures: route('GET', '/v1/clubs/{clubId}/fixtures', 200, ClubParams, null, Fixtures, true, FixturesQuery),
  getClubFinance: route('GET', '/v1/clubs/{clubId}/finance', 200, ClubParams, null, Finance, true, FinanceQuery),
  getMatch: route('GET', '/v1/matches/{matchId}', 200, MatchParams, null, Match),
  submitCommand: route('POST', '/v1/matches/{matchId}/commands', 202, MatchParams, Command, CommandAck),
} as const;
export type Routes = typeof routes;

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
    params: z.toJSONSchema(r.params), query: z.toJSONSchema(r.query, { io: 'input' }), body: r.body && z.toJSONSchema(r.body), response: r.response && z.toJSONSchema(r.response),
  }])),
});
