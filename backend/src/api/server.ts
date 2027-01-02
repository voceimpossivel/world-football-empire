import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { readyForRestart, timeOut } from '../modules/matches/service.ts';
import { pushKey, subscribe, unsubscribe } from '../modules/notifications/contract.ts';
import { dayReport } from '../app/day-report.ts';
import { trainingResults } from '../app/training-results.ts';
import { matchReport } from '../app/match-report.ts';
import { seasonReview } from '../app/season-review.ts';
import { randomUUID } from 'node:crypto';
import type { z } from 'zod';
import type { Db } from '../platform/db.ts';
import { AppError, toProblem } from '../platform/errors.ts';
import { counter, histogram, internalErrors, LATENCY, SERVER_NAME } from '../platform/metrics.ts';
import { Gate } from '../platform/gate.ts';
import { addressKey, RateLimiter } from '../platform/rate-limit.ts';
import * as identity from '../modules/identity/contract.ts';
import { cleanCode, invitesTo, isOperator, rolesOf } from '../modules/permissions/contract.ts';
import { beat, clubPresence } from '../modules/multiplayer/contract.ts';
import { endMessage, getReplay, ReplayPlayer, type Attendance, type CommandInput, type Watcher } from '../modules/matches/contract.ts';
import * as championships from '../app/championships.ts';
import * as reads from '../app/reads.ts';
import * as nationals from '../app/national-reads.ts';
import * as management from '../app/management.ts';
import * as transfers from '../app/transfers.ts';
import * as room from '../app/dressing-room.ts';
import * as life from '../app/squad-life.ts';
import * as contracts from '../app/contracts.ts';
import * as preContracts from '../app/pre-contracts.ts';
import { claimClub, releaseClub } from '../app/claims.ts';
import * as board from '../app/board.ts';
import * as sponsors from '../app/sponsorship.ts';
import * as crew from '../app/crew.ts';
import * as watches from '../app/watch.ts';
import * as families from '../app/families.ts';
import * as academy from '../app/academy.ts';
import * as loans from '../app/loans.ts';
import * as posts from '../app/posts.ts';
import * as stadium from '../app/stadium.ts';
import * as clubRoles from '../app/club-roles.ts';
import { investigate, auditLog, overview } from '../app/investigate.ts';
import * as worlds from '../app/worlds.ts';
import { requestWorld, worldRequests } from '../app/universe/requests.ts';
import * as watch from '../app/watchlist.ts';
import * as sideDeals from '../app/side-deals.ts';
import { orderName, routes, toEngine, type Routes } from './v1.ts';

/** O que muda de resultado conforme chegue antes ou depois do fechamento do dia. Escalação e ordens da partida não entram. */
const WAITS_DAY: ReadonlySet<keyof Routes> = new Set<keyof Routes>(['putTraining', 'putAthleteTraining', 'putSquadRole', 'holdSquadMeeting', 'talkToPlayer', 'putMentor', 'putCaptain',
  'appointIdol', 'endPost', 'hireCrewMember', 'endCrewMember', 'answerShow', 'putTicketPrices', 'putSponsorship', 'startWork', 'chooseVenue', 'putAcademyInvestment', 'buildPitch', 'holdTryout', 'openAcademy', 'closeAcademy', 'signCandidate', 'offerFamily', 'watchPotential',
  'promiseExit', 'promiseGames', 'fineOutburst', 'setSidelined', 'answerQuarrel', 'answerRaise', 'lendPlayer', 'declineLoan', 'askLoan', 'borrowPlayer', 'recallPlayer', 'renewContract', 'releasePlayer', 'movePlayer',
  'signFreeAgent', 'listPlayer', 'watchPlayer', 'offerPreContract', 'proposeTransfer', 'answerTransfer', 'dealPlayerStake', 'answerStakeOffer', 'claimClub', 'releaseClub', 'putWorldReady', 'closeWorld', 'answerJobOffer']);

export interface Deps {
  db: Db;
  verifyLogin: identity.LoginVerifier;
  /** Partidas simuladas por este processo. Lança match_server_unavailable para as demais. */
  live: {
    submit(c: CommandInput): Promise<{ seq: number; replayed: boolean }>;
    attend(matchId: string, userId: string, side: 0 | 1): Promise<Attendance>;
    watch(matchId: string, userId: string, since: string | undefined, w: Watcher): Promise<() => void>;
    running: { size: number };
    watchers(): number;
    lagSeconds(): number;
    /** Muda quando muda o que a pessoa pode ver. Lança erro se não pode mais. */
    mayWatch(matchId: string, userId: string): Promise<string>;
  };
  /** Ligue somente atrás de um proxy próprio que acrescente X-Forwarded-For. */
  trustProxy?: boolean;
  replays?: ReplayPlayer;
  loginLimit?: RateLimiter;
  userLimit?: RateLimiter;
  /** Pedidos com sessão inválida, por endereço: cada um custa uma consulta ao banco. */
  strangerLimit?: RateLimiter;
  /** Busca de pessoas e convites, por usuário: o que daria para usar para descobrir contas ou incomodar gente. */
  peopleLimit?: RateLimiter;
  /** Pedidos que leem ou travam um universo inteiro: quantos de cada vez neste processo e por pessoa. */
  heavy?: Gate;
  /** Transmissões abertas neste processo e por pessoa. */
  maxStreams?: number;
  maxStreamsPerUser?: number;
  /** De quanto em quanto tempo a sessão e o cargo de quem assiste são conferidos de novo. */
  recheckMs?: number;
  /** Quanto esperar quem não lê o fim da transmissão. */
  lingerMs?: number;
  logError?: (requestId: string, e: unknown) => void;
}
type Out<T> = T extends z.ZodType ? z.infer<T> : void;
type Handlers = { [K in Exclude<keyof Routes, 'watchMatch'>]: (c: { params: z.infer<Routes[K]['params']>; query: z.infer<Routes[K]['query']>; body: Out<Routes[K]['body']>; auth: identity.Session }) => Promise<Out<Routes[K]['response']>> };

type World = Out<Routes['updateWorld']['response']>;

/** Datas do banco viram texto, como saem no JSON. */
type Wire<T> = T extends Date ? string : T extends (infer U)[] ? Wire<U>[] : T extends object ? { [K in keyof T]: Wire<T[K]> } : T;
const wire = <T>(v: T): Wire<T> => JSON.parse(JSON.stringify(v)) as Wire<T>;

/** Leem os atletas de um universo, ou esperam a trava dele. As outras rotas nunca ficam atrás destas. */
const HEAVY = new Set<keyof Routes>(['getLoanMarket', 'borrowPlayer', 'askLoan', 'proposeTransfer', 'answerTransfer', 'getPlayerStakes', 'dealPlayerStake', 'answerStakeOffer', 'getTransferTargets', 'getFreeAgents', 'signFreeAgent', 'getPreContractTargets', 'offerPreContract', 'renewContract', 'releasePlayer', 'movePlayer', 'getSeasonPreview', 'getClubContracts', 'putTraining', 'putAthleteTraining', 'putSquadRole', 'talkToPlayer', 'putCaptain', 'claimClub', 'releaseClub', 'answerJobOffer', 'removeWorldMember', 'closeWorld', 'reopenWorld', 'putWorldMemberAway', 'holdTryout', 'signCandidate', 'putAcademyInvestment', 'buildPitch', 'getLoanOptions', 'lendPlayer', 'recallPlayer']);

const MAX_BODY = 16 * 1024;
/** Quem não dá conta de receber é desligado e retoma do último id. Cerca de 25 s de partida. */
const MAX_BEHIND = 256 * 1024;
/** Tempo para o pedido inteiro chegar. O padrão do Node, 5 minutos, deixa um cliente lento prender conexões de graça. */
const TIMEOUTS = { headersTimeout: 5000, requestTimeout: 10_000, connectionsCheckingInterval: 1000 };

const requests = counter('wfe_http_requests_total', 'Requisições respondidas, por rota e status.');
const latency = histogram('wfe_http_request_seconds', 'Duração da requisição até a resposta, por rota.', LATENCY);
const dropped = counter('wfe_streams_dropped_total', 'Transmissões encerradas por nós: slow (não acompanhou) ou access (sessão ou cargo mudou).');
const refusals = counter('wfe_http_errors_total', 'Respostas de erro, por código do contrato.');

async function readJson(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  let size = 0;
  try {
    for await (const c of req as AsyncIterable<Buffer>) {
      if ((size += c.length) > MAX_BODY) throw new AppError('payload_too_large');
      chunks.push(c);
    }
  } catch (e) {
    // O cliente desistiu ou estourou o tempo no meio do corpo: não é defeito nosso.
    throw (e as { code?: unknown }).code === 'ECONNRESET' ? new AppError('invalid_request') : e;
  }
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { throw new AppError('invalid_request'); }
}

function readQuery(url: string): Record<string, string> {
  const q = [...new URLSearchParams(url.split('?').slice(1).join('?'))];
  const names = q.map(([k]) => k);
  const twice = names.filter((k, i) => names.indexOf(k) !== i);
  if (twice.length) throw new AppError('invalid_request', [...new Set(twice)]);
  return Object.fromEntries(q);
}

function parse(schema: z.ZodType, v: unknown): unknown {
  const r = schema.safeParse(v);
  if (r.success) return r.data;
  throw new AppError('invalid_request', [...new Set(r.error.issues.map((i) => i.path.join('.')).filter(Boolean))]);
}

const table = Object.entries(routes).map(([name, r]) => ({
  name: name as keyof Routes, r,
  match: new RegExp(`^${r.path.replace(/\{(\w+)\}/g, '(?<$1>[^/]+)')}$`),
}));

export function createApi(deps: Deps): Server {
  const { db } = deps;
  const logError = deps.logError ?? ((id, e) => console.error(id, e));
  const loginLimit = deps.loginLimit ?? new RateLimiter(10, 10 / 60);
  const userLimit = deps.userLimit ?? new RateLimiter(120, 10);
  const replays = deps.replays ?? new ReplayPlayer(db);
  const strangerLimit = deps.strangerLimit ?? new RateLimiter(100, 5);
  // O convite aberto sem conta é limitado por endereço e por código.
  const cardLimit = new RateLimiter(30, 30 / 60), cardCodeLimit = new RateLimiter(30, 30 / 60);
  const peopleLimit = deps.peopleLimit ?? new RateLimiter(20, 20 / 60);

  const heavy = deps.heavy ?? new Gate();

  /** Só decide qual limite cobrar; quem autentica é sempre o banco. */
  const known = new Map<string, string>();

  const handlers: Handlers = {
    createSession: ({ body }) => identity.login(db, deps.verifyLogin, body.loginToken, body.device),
    listSessions: async ({ auth }) => ({ currentId: auth.sessionId, sessions: await identity.listSessions(db, auth.userId) }),
    deleteSession: ({ auth, params }) => identity.logout(db, auth.userId, params.sessionId),
    getMe: async ({ auth }) => ({ ...(await identity.getProfile(db, auth.userId)), operator: await isOperator(db, auth.userId) }),
    updateMe: async ({ auth, body }) => ({ ...(await identity.updateProfile(db, auth.userId, body)), operator: await isOperator(db, auth.userId) }),
    deleteMe: ({ auth }) => identity.deleteAccount(db, auth.userId),
    exportMe: async ({ auth }) => ({
      ...(await identity.exportAccount(db, auth.userId)), roles: await rolesOf(db, auth.userId),
      invites: (await invitesTo(db, auth.userId)).map((i) => ({ clubId: i.clubId, role: i.role, state: i.state, createdAt: i.createdAt })),
    }),
    setPresence: ({ auth, body }) => beat(db, auth.userId, body.status),
    getPush: async () => ({ publicKey: await pushKey(db) }),
    putPush: ({ auth, body }) => (body.on ? subscribe(db, auth.userId, body.endpoint, body.origin) : unsubscribe(db, auth.userId, body.endpoint)),
    getClubPresence: async ({ auth, params }) => await reads.presence(db, auth.userId, params.clubId) as Out<Routes['getClubPresence']['response']>,
    getMyClubs: ({ auth }) => reads.myClubs(db, auth.userId),
    getClubSideDeals: async ({ auth, params }) => await sideDeals.sideDealsOf(db, auth.userId, params.clubId),
    acceptSideDeal: async ({ auth, params }) => await sideDeals.decideSideDealFor(db, auth.userId, params.clubId, params.offerId, 'accept'),
    refuseSideDeal: async ({ auth, params }) => await sideDeals.decideSideDealFor(db, auth.userId, params.clubId, params.offerId, 'refuse'),
    reportSideDeal: async ({ auth, params }) => await sideDeals.decideSideDealFor(db, auth.userId, params.clubId, params.offerId, 'report'),
    getClub: async ({ auth, params }) => await reads.club(db, auth.userId, params.clubId) as Out<Routes['getClub']['response']>,
    getSquad: async ({ auth, params }) => await reads.squad(db, auth.userId, params.teamId) as Out<Routes['getSquad']['response']>,
    getClubFixtures: ({ auth, params, query: { cursor, ...q } }) => {
      const [day, id] = cursor?.split('_') ?? [];
      return reads.fixtures(db, auth.userId, params.clubId, { ...q, after: day && id ? { day, id } : undefined });
    },
    getClubFinance: async ({ auth, params, query }) => await reads.finance(db, auth.userId, params.clubId, query.cursor, query.limit) as Out<Routes['getClubFinance']['response']>,
    getSuggestedLineup: ({ auth, params }) => management.suggestedLineup(db, auth.userId, params.teamId),
    getLineup: ({ auth, params }) => management.getLineup(db, auth.userId, params.teamId),
    putLineup: ({ auth, params, body }) => management.putLineup(db, auth.userId, params.teamId, body),
    putMatchHelper: ({ auth, params, body }) => management.putMatchHelper(db, auth.userId, params.teamId, body),
    getTraining: ({ auth, params }) => management.getTraining(db, auth.userId, params.teamId),
    putTraining: ({ auth, params, body }) => management.putTraining(db, auth.userId, params.teamId, body),
    getMatchReport: ({ auth, params }) => matchReport(db, auth.userId, params.teamId, params.fixtureId),
    getTrainingResults: ({ auth, params }) => trainingResults(db, auth.userId, params.teamId),
    getSeasonReview: ({ auth, params, query }) => seasonReview(db, auth.userId, params.teamId, query.season ?? null),
    getDayReport: ({ auth, params }) => dayReport(db, auth.userId, params.teamId),
    getSquadLife: ({ auth, params }) => life.squadLife(db, auth.userId, params.teamId),
    putAthleteTraining: ({ auth, params, body }) => life.putAthleteTraining(db, auth.userId, params.teamId, params.playerId, body),
    putSquadRole: ({ auth, params, body }) => life.putRole(db, auth.userId, params.teamId, params.playerId, body.role),
    holdSquadMeeting: ({ auth, params, body }) => life.holdMeeting(db, auth.userId, params.teamId, body.tone),
    talkToPlayer: ({ auth, params, body }) => life.talkTo(db, auth.userId, params.teamId, params.playerId, body.topic),
    putMentor: ({ auth, params, body }) => life.putMentor(db, auth.userId, params.teamId, params.playerId, body.mentorId),
    putAssistant: ({ auth, params, body }) => life.putAssistant(db, auth.userId, params.teamId, body),
    putCaptain: ({ auth, params, body }) => life.putCaptain(db, auth.userId, params.teamId, body.playerId),
    getClubCompetitions: ({ auth, params, query }) => reads.clubCompetitions(db, auth.userId, params.clubId, query.season),
    getClubAbout: ({ auth, params }) => reads.clubAbout(db, auth.userId, params.clubId),
    getCrew: ({ auth, params }) => crew.clubCrew(db, auth.userId, params.clubId),
    hireCrewMember: ({ auth, params, body }) => crew.hireMember(db, auth.userId, params.clubId, body),
    endCrewMember: ({ auth, params }) => crew.endMember(db, auth.userId, params.clubId, params.termId),
    getClubPosts: ({ auth, params }) => posts.clubPosts(db, auth.userId, params.clubId),
    appointIdol: ({ auth, params, body }) => posts.appointIdol(db, auth.userId, params.clubId, body),
    endPost: ({ auth, params }) => posts.endPost(db, auth.userId, params.clubId, params.termId),
    getClubStadium: ({ auth, params }) => stadium.clubStadium(db, auth.userId, params.clubId),
    answerShow: ({ auth, params, body }) => stadium.answerShowOffer(db, auth.userId, params.clubId, params.showId, body.accept),
    chooseVenue: ({ auth, params, body }) => stadium.chooseVenue(db, auth.userId, params.clubId, params.fixtureId, body.stadiumId),
    getRentNews: ({ auth, params }) => stadium.clubRentNews(db, auth.userId, params.clubId),
    proposeRent: ({ auth, params, body }) => stadium.proposeRent(db, auth.userId, params.clubId, params.tenantId, body.percent),
    answerRent: ({ auth, params, body }) => stadium.answerRent(db, auth.userId, params.clubId, params.tenantId, body.accept),
    endTenancy: ({ auth, params }) => stadium.endTenancy(db, auth.userId, params.clubId, params.tenantId),
    putTicketPrices: ({ auth, params, body }) => stadium.chooseTicketPrices(db, auth.userId, params.clubId, body.prices, body.sectors),
    quoteSectors: ({ auth, params, query }) => stadium.quoteSectors(db, auth.userId, params.clubId, query),
    startWork: ({ auth, params, body }) => stadium.orderWork(db, auth.userId, params.clubId, body),
    getAcademy: ({ auth, params }) => academy.academyOf(db, auth.userId, params.clubId),
    putAcademyInvestment: ({ auth, params, body }) => academy.setAcademyInvestment(db, auth.userId, params.clubId, body),
    buildPitch: ({ auth, params, body }) => academy.buildPitch(db, auth.userId, params.clubId, body),
    openAcademy: ({ auth, params, body }) => academy.openAcademy(db, auth.userId, params.clubId, body),
    closeAcademy: ({ auth, params }) => academy.shutAcademy(db, auth.userId, params.clubId),
    getTryouts: ({ auth, params }) => academy.clubTryouts(db, auth.userId, params.clubId),
    holdTryout: ({ auth, params, body }) => academy.holdTryout(db, auth.userId, params.clubId, body),
    getFamilyTargets: ({ auth, params }) => families.familyTargets(db, auth.userId, params.clubId),
    offerFamily: ({ auth, params, body }) => families.offerFamily(db, auth.userId, params.clubId, params.playerId, body),
    watchPotential: ({ auth, params, body }) => watches.watchPotential(db, auth.userId, params.clubId, params.playerId, body),
    signCandidate: ({ auth, params }) => academy.signCandidate(db, auth.userId, params.clubId, params.tryoutId, Number(params.number)),
    getDressingRoom: ({ auth, params }) => room.dressingRoom(db, auth.userId, params.clubId),
    promiseGames: ({ auth, params }) => room.promiseGames(db, auth.userId, params.clubId, params.playerId),
    fineOutburst: ({ auth, params, body }) => room.fineOutburst(db, auth.userId, params.clubId, params.playerId, body.happenedOn, body.fineCents),
    promiseExit: ({ auth, params }) => room.letGo(db, auth.userId, params.clubId, params.playerId),
    setSidelined: ({ auth, params, body }) => room.setSidelined(db, auth.userId, params.clubId, params.playerId, body.sidelined),
    answerQuarrel: ({ auth, params, body }) => room.answerQuarrel(db, auth.userId, params.clubId, params.quarrelId, body),
    answerRaise: ({ auth, params, body }) => room.answerRaise(db, auth.userId, params.clubId, params.raiseId, body),
    getClubLoans: ({ auth, params }) => loans.clubLoans(db, auth.userId, params.clubId),
    getLoanOptions: ({ auth, params }) => loans.loanOptions(db, auth.userId, params.clubId, params.playerId),
    lendPlayer: ({ auth, params, body }) => loans.lend(db, auth.userId, params.clubId, params.playerId, body),
    declineLoan: ({ auth, params, body }) => loans.decline(db, auth.userId, params.clubId, params.playerId, body),
    getLoanMarket: ({ auth, params }) => loans.loanMarket(db, auth.userId, params.clubId),
    askLoan: ({ auth, params, body }) => loans.ask(db, auth.userId, params.clubId, params.playerId, body),
    borrowPlayer: ({ auth, params, body }) => loans.borrow(db, auth.userId, params.clubId, params.playerId, body),
    recallPlayer: ({ auth, params, body }) => loans.recall(db, auth.userId, params.clubId, params.playerId, body),
    getSponsorship: ({ auth, params }) => sponsors.sponsorOffers(db, auth.userId, params.clubId),
    putSponsorship: ({ auth, params, body }) => sponsors.chooseSponsor(db, auth.userId, params.clubId, body.plan),
    getClubBoard: ({ auth, params }) => board.clubBoard(db, auth.userId, params.clubId),
    getMyCareer: ({ auth }) => board.career(db, auth.userId),
    answerJobOffer: ({ auth, params, body }) => board.answerJob(db, auth.userId, params.offerId, body.accept),
    getClubHistory: ({ auth, params }) => reads.clubHistory(db, auth.userId, params.clubId),
    getSeasonSummary: ({ auth, params, query }) => reads.seasonSummary(db, auth.userId, params.clubId, query.season ?? null),
    getClubContracts: ({ auth, params }) => contracts.clubContracts(db, auth.userId, params.clubId),
    getSeasonPreview: async ({ auth, params }) => await contracts.seasonPreview(db, auth.userId, params.clubId) as Out<Routes['getSeasonPreview']['response']>,
    renewContract: async ({ auth, params, body }) => await contracts.renewContract(db, auth.userId, params.clubId, params.playerId, body) as Out<Routes['renewContract']['response']>,
    releasePlayer: ({ auth, params, body }) => contracts.dismissPlayer(db, auth.userId, params.clubId, params.playerId, body),
    movePlayer: ({ auth, params, body }) => contracts.reassignPlayer(db, auth.userId, params.clubId, params.playerId, body),
    getFreeAgents: ({ auth, params, query: { cursor, ...q } }) => {
      const [sum, id] = cursor?.split('_') ?? [];
      return contracts.freeAgents(db, auth.userId, params.clubId, { ...q, after: q.sort ? cursor : undefined, cursor: !q.sort && sum && id ? { sum: Number(sum), id } : undefined });
    },
    signFreeAgent: async ({ auth, params, body }) => await contracts.signFreeAgent(db, auth.userId, params.clubId, body) as Out<Routes['signFreeAgent']['response']>,
    getPreContracts: ({ auth, params }) => preContracts.preContracts(db, auth.userId, params.clubId),
    getPreContractTargets: ({ auth, params, query: { cursor, ...q } }) => {
      const [rank, sum, id] = cursor?.split('_') ?? [];
      return preContracts.preContractTargets(db, auth.userId, params.clubId, { ...q, cursor: rank && sum && id ? { rank: Number(rank), sum: Number(sum), id } : undefined });
    },
    listPlayer: ({ auth, params, body }) => contracts.listPlayer(db, auth.userId, params.clubId, body),
    getWatchlist: ({ auth, params }) => watch.watchlist(db, auth.userId, params.clubId),
    watchPlayer: ({ auth, params, body }) => watch.watchPlayer(db, auth.userId, params.clubId, body.playerId),
    unwatchPlayer: ({ auth, params }) => watch.unwatchPlayer(db, auth.userId, params.clubId, params.playerId),
    offerPreContract: ({ auth, params, body }) => preContracts.offerPreContract(db, auth.userId, params.clubId, body),
    getUniverseCompetitions: ({ auth, params }) => championships.universeCompetitions(db, auth.userId, params.universeId),
    getEditionFixtures: async ({ auth, params, query }) => await championships.editionRound(db, auth.userId, params.editionId, query.round) as Out<Routes['getEditionFixtures']['response']>,
    getEditionAwards: ({ auth, params }) => championships.editionAwards(db, auth.userId, params.editionId),
    getEditionLeaders: ({ auth, params }) => championships.editionLeaders(db, auth.userId, params.editionId),
    getStandings: ({ auth, params }) => reads.editionStandings(db, auth.userId, params.editionId),
    getPlayer: async ({ auth, params }) => await reads.player(db, auth.userId, params.playerId) as Out<Routes['getPlayer']['response']>,
    getPlayerStats: ({ auth, params }) => reads.playerStats(db, auth.userId, params.playerId),
    getTeamStats: ({ auth, params }) => reads.teamStats(db, auth.userId, params.teamId),
    claimClub: ({ auth, params }) => claimClub(db, auth.userId, params.clubId),
    releaseClub: ({ auth, params }) => releaseClub(db, auth.userId, params.clubId),
    getClubMembers: ({ auth, params }) => clubRoles.members(db, auth.userId, params.clubId),
    removeRole: ({ auth, params }) => clubRoles.removeRole(db, auth.userId, params.clubId, params.userId, params.role),
    searchPeople: async ({ auth, params, query }) => { limit(peopleLimit, auth.userId); return clubRoles.searchPeople(db, auth.userId, params.clubId, query.handle); },
    inviteMember: async ({ auth, params, body }) => { limit(peopleLimit, auth.userId); return clubRoles.inviteMember(db, auth.userId, params.clubId, body); },
    cancelInvite: ({ auth, params }) => clubRoles.cancelInvite(db, auth.userId, params.clubId, params.inviteId),
    getMyInvites: ({ auth }) => clubRoles.myInvites(db, auth.userId),
    acceptInvite: ({ auth, params }) => clubRoles.acceptInvite(db, auth.userId, params.inviteId),
    declineInvite: ({ auth, params }) => clubRoles.declineInvite(db, auth.userId, params.inviteId),
    getUniverses: ({ auth }) => reads.universes(db, auth.userId),
    getNationalTeams: ({ auth, params }) => nationals.nationalTeams(db, auth.userId, params.universeId),
    getNationalTeam: ({ auth, params }) => nationals.nationalTeam(db, auth.userId, params.teamId),
    getClubCallUps: ({ auth, params }) => nationals.clubCallUps(db, auth.userId, params.clubId),
    getUniverseClubs: ({ auth, params, query }) => reads.universeClubs(db, auth.userId, params.universeId, query),
    getTransfers: async ({ auth, params, query }) => await transfers.listNegotiations(db, auth.userId, params.clubId, query) as Out<Routes['getTransfers']['response']>,
    proposeTransfer: async ({ auth, params, body }) => await transfers.proposeTransfer(db, auth.userId, params.clubId, body) as Out<Routes['proposeTransfer']['response']>,
    getPlayerStakes: async ({ auth, params }) => await transfers.playerStakes(db, auth.userId, params.clubId, params.playerId) as Out<Routes['getPlayerStakes']['response']>,
    dealPlayerStake: async ({ auth, params, body }) => await transfers.dealPlayerStake(db, auth.userId, params.clubId, params.playerId, body),
    answerStakeOffer: async ({ auth, params, body }) => await transfers.answerStakeOffer(db, auth.userId, params.clubId, params.offerId, body.action),
    answerTransfer: async ({ auth, params, body }) => await transfers.answerTransfer(db, auth.userId, params.clubId, params.negotiationId, body) as Out<Routes['answerTransfer']['response']>,
    getTransferTargets: ({ auth, params, query: { cursor, ...q } }) => {
      const [rank, sum, id] = cursor?.split('_') ?? [];
      return transfers.transferTargets(db, auth.userId, params.clubId, { ...q, after: q.sort ? cursor : undefined, cursor: !q.sort && rank && sum && id ? { rank: Number(rank), sum: Number(sum), id } : undefined });
    },
    getUniverseNews: ({ auth, params, query }) => reads.news(db, auth.userId, { universeId: params.universeId }, query),
    getClubNews: ({ auth, params, query }) => reads.news(db, auth.userId, { clubId: params.clubId }, query),
    getMatch: ({ auth, params }) => reads.match(db, auth.userId, params.matchId),
    submitCommand: ({ auth, params, body }) =>
      deps.live.submit({ matchId: params.matchId, userId: auth.userId, side: body.side === 'home' ? 0 : 1, clientKey: body.clientKey, ...toEngine(body) }),
    attendMatch: ({ auth, params, body }) => deps.live.attend(params.matchId, auth.userId, body.side === 'home' ? 0 : 1),
    finishMatch: ({ auth, params }) => worlds.finishMatch(db, auth.userId, params.matchId),
    readyMatch: ({ auth, params, body }) => readyForRestart(db, params.matchId, body.side === 'home' ? 0 : 1, auth.userId),
    setTimeOut: ({ auth, params, body }) => timeOut(db, params.matchId, body.side === 'home' ? 0 : 1, auth.userId, body.on),
    setMatchSpeed: ({ auth, params, body }) => worlds.matchSpeed(db, auth.userId, params.matchId, body.times),
    getReplay: async ({ auth, params }) => { const r = await getReplay(db, params.matchId, auth.userId); return { ...r, orders: r.orders.map((o) => ({ ...o, type: orderName(o.type) })) }; },
    getOperations: async ({ auth }) => wire({
      ...await overview(db, auth.userId),
      server: { name: SERVER_NAME, uptimeSeconds: Math.floor(process.uptime()), memoryMb: Math.round(process.memoryUsage.rss() / 2 ** 20), liveMatches: deps.live.running.size, watchers: deps.live.watchers(), lagSeconds: deps.live.lagSeconds() },
    }),
    getOperationsMatch: async ({ auth, params }) => { const r = await investigate(db, auth.userId, params.matchId); return wire({ ...r, orders: r.orders.map((o) => ({ ...o, type: orderName(o.type) })) }); },
    getWorldRequests: async ({ auth }) => { const r = await worldRequests(db, auth.userId); return wire({ ...r, options: [...r.options] }); },
    requestWorld: async ({ auth, body }) => wire(await requestWorld(db, auth.userId, body)),
    getMyWorlds: async ({ auth }) => wire(await worlds.myWorlds(db, auth.userId)) as Out<Routes['getMyWorlds']['response']>,
    createWorld: async ({ auth, body: { mode, maxMembers, summaryMatches, ...w } }) => { limit(peopleLimit, auth.userId); return wire(await requestWorld(db, auth.userId, { ...w, owned: { mode, maxMembers, summaryMatches } })); },
    updateWorld: async ({ auth, params, body }) => wire(await worlds.updateWorld(db, auth.userId, params.universeId, body)) as World,
    closeWorld: ({ auth, params }) => worlds.closeWorld(db, auth.userId, params.universeId),
    openWorldInvite: async ({ auth, params }) => { limit(peopleLimit, auth.userId); return wire(await worlds.changeInvite(db, auth.userId, params.universeId, true)) as World; },
    reopenWorld: async ({ auth, params }) => wire(await worlds.reopenWorld(db, auth.userId, params.universeId)) as World,
    closeWorldInvite: async ({ auth, params }) => wire(await worlds.changeInvite(db, auth.userId, params.universeId, false)) as World,
    putWorldSeen: async ({ auth, params, body }) => wire(await worlds.seen(db, auth.userId, params.universeId, body.dismiss)) as World,
    putWorldReady: async ({ auth, params, body }) => wire(await worlds.ready(db, auth.userId, params.universeId, body.to, body.live)) as World,
    removeWorldMember: ({ auth, params }) => worlds.removeMember(db, auth.userId, params.universeId, params.userId),
    putWorldMemberAway: async ({ auth, params, body }) => wire(await worlds.away(db, auth.userId, params.universeId, params.userId, body.away)) as World,
    // Sem o limite, daria para procurar códigos por tentativa.
    getWorldInvite: async ({ auth, params }) => { limit(peopleLimit, auth.userId); return worlds.seeInvite(db, auth.userId, params.code); },
    getWorldInviteCard: async ({ params }) => { limit(cardCodeLimit, cleanCode(params.code)); return worlds.inviteCard(db, params.code); },
    joinWorld: async ({ auth, params }) => { limit(peopleLimit, auth.userId); return wire(await worlds.joinWorld(db, auth.userId, params.code)) as World; },
    getOperationsAudit: async ({ auth }) => wire({ entries: await auditLog(db, auth.userId) }),
    getOperationsAuditBefore: async ({ auth, params }) => wire({ entries: await auditLog(db, auth.userId, params.auditId) }),
    getReplayFrames: ({ auth, params }) => replays.frames(params.matchId, auth.userId, Number(params.fromTick), Number(params.toTick)),
  };

  const clientIp = (req: IncomingMessage): string => addressKey(
    (deps.trustProxy ? req.headers['x-forwarded-for']?.toString().split(',').at(-1)?.trim() : undefined) ?? req.socket.remoteAddress ?? '?');
  const limit = (l: RateLimiter, key: string): void => {
    const wait = l.take(key);
    if (wait) throw Object.assign(new AppError('rate_limited'), { retryAfter: wait });
  };

  let streams = 0;
  const streamsOf = new Map<string, Set<() => void>>(); // da mais antiga para a mais nova
  /** Abre a transmissão. O que der errado antes da primeira mensagem ainda vira resposta de erro comum. */
  const stream = async (req: IncomingMessage, res: ServerResponse, matchId: string, auth: identity.Session, token: string, requestId: string): Promise<void> => {
    const max = deps.maxStreams ?? 1000;
    if (streams >= Math.ceil(max * 1.1)) throw new AppError('match_server_unavailable');
    // Quem troca de rede deixa a conexão velha pendurada: a nova toma o lugar da mais antiga, que é avisada para não voltar.
    const mine = streamsOf.get(auth.userId) ?? new Set();
    if (mine.size >= (deps.maxStreamsPerUser ?? 3)) mine.values().next().value!();
    let leave: (() => void) | undefined, timer: NodeJS.Timeout | undefined, over = false;
    const done = (): void => {
      if (over) return;
      over = true; leave?.(); clearInterval(timer); streams--;
      mine.delete(replaced);
      if (!mine.size && streamsOf.get(auth.userId) === mine) streamsOf.delete(auth.userId);
    };
    /** Encerra com educação; quem não lê o fim é cortado. */
    const finish = (): void => { done(); res.end(); setTimeout(() => res.destroy(), deps.lingerMs ?? 10_000).unref(); };
    const replaced = (): void => { if (res.headersSent) { res.write(endMessage('replaced', null)); finish(); } else drop('replaced'); };
    streams++; streamsOf.set(auth.userId, mine.add(replaced));
    res.on('close', done);
    const drop = (why: string): void => { dropped.inc({ why }); done(); res.destroy(); };
    if (res.destroyed) return done(); // caiu durante a autenticação: o aviso de fechamento já passou
    try {
      const seen = await deps.live.mayWatch(matchId, auth.userId);
      // As últimas vagas são de quem tem cargo em um dos clubes: a plateia não deixa o treinador de fora.
      if (streams > max && !seen.includes('true')) throw new AppError('match_server_unavailable');
      leave = await deps.live.watch(matchId, auth.userId, req.headers['last-event-id']?.toString().slice(0, 64), {
        send(b) {
          if (over) return;
          if (!res.headersSent) {
            res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', 'x-accel-buffering': 'no', 'x-content-type-options': 'nosniff', 'x-request-id': requestId });
            res.write('retry: 1000\n\n');
          }
          res.write(b);
          if (res.writableLength > MAX_BEHIND) drop('slow');
        },
        close: finish,
      });
      if (over) return leave(); // saiu enquanto abria
      timer = setInterval(() => {
        // Só uma resposta clara encerra: banco fora do ar não tira ninguém da partida.
        // Cada pergunta vale sozinha: uma sem resposta não esconde a negativa da outra.
        void Promise.allSettled([identity.authenticate(db, token), deps.live.mayWatch(matchId, auth.userId)]).then(([s, now]) => {
          const denied = s.status === 'fulfilled' ? !s.value : s.reason instanceof AppError;
          const changed = now.status === 'fulfilled' ? now.value !== seen : now.reason instanceof AppError;
          if (!over && (denied || changed)) drop('access');
        });
      }, deps.recheckMs ?? 60_000).unref();
    } catch (e) { done(); throw e; }
  };

  const handle = async (req: IncomingMessage, res: ServerResponse, requestId: string, seen: { route: string }): Promise<{ status: number; body: unknown } | null> => {
    const path = (req.url ?? '').split('?')[0]!;
    for (const { name, r, match } of table) {
      const m = r.method === req.method && match.exec(path);
      if (!m) continue;
      seen.route = name;
      let auth: identity.Session = { userId: '', sessionId: '' };
      if (r.auth) {
        const token = /^Bearer (\S+)$/.exec(req.headers.authorization ?? '')?.[1];
        const ip = clientIp(req);
        // Todo limite é cobrado antes da consulta. Sessão vista há pouco usa o limite do usuário, e um estranho no mesmo endereço não a bloqueia.
        const user = token && known.get(token);
        if (user) limit(userLimit, user); else limit(strangerLimit, ip);
        const s = token ? await identity.authenticate(db, token) : null;
        if (!s) { if (token) known.delete(token); throw new AppError('unauthenticated'); }
        auth = s;
        if (!user) {
          strangerLimit.refund(ip);
          known.set(token!, s.userId);
          if (known.size > 20_000) known.delete(known.keys().next().value!);
          limit(userLimit, s.userId);
        }
      } else limit(name === 'getWorldInviteCard' ? cardLimit : loginLimit, clientIp(req));
      const params = parse(r.params, { ...m.groups });
      const query = parse(r.query, readQuery(req.url ?? ''));
      const body = r.body ? parse(r.body, await readJson(req)) : undefined;
      if (name === 'watchMatch') { await stream(req, res, (params as { matchId: string }).matchId, auth, /^Bearer (\S+)$/.exec(req.headers.authorization!)![1]!, requestId); return null; }
      // Parar o avanço pode: só um novo avanço espera o dia virar.
      const waits = WAITS_DAY.has(name) && !(name === 'putWorldReady' && (body as { to: unknown }).to === null);
      // Os tipos de cada rota são conferidos em Handlers; aqui o nome é dinâmico.
      const run = (): Promise<unknown> => (handlers[name] as (c: unknown) => Promise<unknown>)({ params, query, body, auth });
      const answer = waits ? (): Promise<unknown> => worlds.unlessClosing(db, auth.userId, params as object, run) : run;
      const out = await (HEAVY.has(name) ? heavy.run(auth.userId, answer) : answer());
      return { status: r.status, body: r.response ? r.response.parse(out) : undefined };
    }
    throw new AppError('route_not_found');
  };

  return createServer(TIMEOUTS, (req, res) => {
    const requestId = randomUUID(), t0 = performance.now(), seen = { route: 'none' };
    const send = (status: number, type: string, b: unknown) => {
      requests.inc({ route: seen.route, status: String(status) });
      latency.observe((performance.now() - t0) / 1000, { route: seen.route });
      if (!req.complete) res.setHeader('connection', 'close');
      res.setHeader('x-request-id', requestId).setHeader('cache-control', 'no-store').setHeader('x-content-type-options', 'nosniff');
      if (b === undefined) res.writeHead(status).end();
      else res.writeHead(status, { 'content-type': type }).end(JSON.stringify(b));
    };
    handle(req, res, requestId, seen).then((r) => { if (r) send(r.status, 'application/json', r.body); else requests.inc({ route: seen.route, status: '200' }); }, (e: unknown) => {
      if (res.headersSent || res.destroyed) return void res.destroy();
      const p = toProblem(e, requestId);
      refusals.inc({ code: p.code });
      if (p.code === 'internal') { internalErrors.inc({ where: 'http' }); logError(requestId, e); }
      const wait = (e as { retryAfter?: number } | null)?.retryAfter;
      if (wait) res.setHeader('retry-after', String(wait));
      send(p.status, 'application/problem+json', p);
    });
  });
}
