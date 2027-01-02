import { z } from 'zod';
import { HAPPENINGS, INFLOWS, OUTGOINGS } from '../app/happenings.ts';
import { ERRORS } from '../platform/errors.ts';
import { FORMATIONS } from '../modules/matches/contract.ts';
import { IDOL_LINES, JOBS, POSTS, STYLES } from '../modules/staff/contract.ts';
import { GAMES, REASONS, SHOWS, TENURES, WORKS } from '../modules/infrastructure/contract.ts';
import { PROBLEMS, SLOTS } from '../app/management.ts';
import { ADVICE, ADVICE_REASONS } from '../app/academy.ts';
import { DRILLS, FAMILY_ITEMS, TRYOUT_FOCUS, TRYOUT_REACH } from '../modules/academy/contract.ts';
import { ROLES } from '../modules/permissions/contract.ts';
import { LOCALES } from '../modules/press/contract.ts';
import { SQUAD_ROLES, TONES, TOPICS } from '../modules/squad/contract.ts';
import { TERMS_REASONS } from '../modules/transfers/contract.ts';
import { CATEGORIES, POSITIONS, PROFILES } from '../app/universe/generate.ts';
import { MARKET } from '../app/world/market-rules.ts';

/** Contrato público v1. Mudança incompatível exige v2; docs/api/v1/, um arquivo por rota, é conferido por teste. */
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
const LiveEvents = z.array(z.strictObject({ tick, type: z.string(), side: side.nullable(), detail: z.string(), order: z.string().optional() }));
const Energy = z.array(z.array(z.int().min(0)).length(2)).nullable();
/** possession: ticks com a bola de cada lado. energy: índice no elenco e fôlego (0 a 100) de quem está em cada vaga, só do lado em que há cargo. */
const Stats = z.strictObject({ possession: z.array(tick).length(2), energy: z.strictObject({ home: Energy, away: Energy }) });
/** Só num jogo entre duas pessoas. left: pausas que sobram ao mandante e ao visitante. by: quem está com o jogo parado, por mais seconds segundos. */
const TimeOuts = z.strictObject({ left: z.array(z.int().min(0)).length(2), by: side.nullable(), seconds: z.int().min(0) });
/** Antes do apito. ready: mandante e visitante já carregaram o campo. seconds: quanto o apito ainda espera, no máximo. null: apitou. */
const KickoffWait = z.strictObject({ ready: z.array(z.boolean()).length(2), seconds: z.int().min(0) });
export const LiveStream = z.strictObject({
  /** orders: ordens em vigor, só do lado em que a pessoa tem cargo. */
  // tickRate: ticks por segundo de jogo. speed: quantos segundos de jogo cabem em um segundo real.
  state: z.strictObject({ matchId: id, tickRate: z.int(), speed: z.int().positive(), /** quantas vezes a velocidade marcada: 1, 2 ou 4 */ times: z.int().positive(), totalTicks: tick, tick, pitch: Pitch, teams: Teams, frame: z.string(), control: Control, orders: InForce, reset: z.boolean(), events: LiveEvents, stats: Stats.optional(), timeOuts: TimeOuts.optional(), kickoff: KickoffWait.optional() }),
  play: z.strictObject({ tick, count: z.int().min(0), frames: z.string(), control: Control, /** nulo quando nada mudou */ orders: InForce.nullable(), events: LiveEvents, /** só quando a velocidade acabou de mudar */ speed: z.int().positive().optional(), times: z.int().positive().optional(), /** intervalo entre duas pessoas: segundos com o relógio parado; 0 quando o jogo recomeça */ hold: z.int().min(0).optional(), /** a cada 10 s de jogo */ stats: Stats.optional(), timeOuts: TimeOuts.optional(), kickoff: KickoffWait.nullable().optional() }),
  /** replaced: a mesma pessoa abriu transmissões demais; não reconectar sozinho. */
  end: z.strictObject({ status: z.enum(['completed', 'void', 'replaced']), hash: z.string().nullable() }),
});

const time = z.iso.datetime();
// Aceita acento e espaço ("João Silva"); sem espaço nas pontas nem dois seguidos.
const handle = z.string().regex(/^(?!.*  )[\p{L}\p{N}_-][\p{L}\p{N}_ -]{1,22}[\p{L}\p{N}_-]$/u);
export const NewSession = z.strictObject({ loginToken: z.string().min(1).max(8192).regex(/^[\x21-\x7e]+$/), device: z.string().trim().min(1).max(80).regex(/^[^\p{Cc}]*$/u) });
export const NewSessionResult = z.strictObject({ token: z.string(), userId: id, created: z.boolean() });
const SessionInfo = z.strictObject({ id: z.uuid(), device: z.string(), createdAt: time, lastSeenAt: time });
export const SessionList = z.strictObject({ currentId: z.uuid(), sessions: z.array(SessionInfo) });
export const Profile = z.strictObject({ id, handle: z.string(), locale: z.string(), createdAt: time });
/** operator: pode abrir as rotas de operação. */
export const Me = Profile.extend({ operator: z.boolean() });
export const ProfilePatch = z.strictObject({
  handle: handle.refine((h) => !/^(apagado|treinador)-/i.test(h)).optional(),
  locale: z.enum(['pt-BR', 'en', 'es']).optional(),
});
export const AccountExport = z.strictObject({
  profile: Profile, sessions: z.array(SessionInfo), identities: z.array(z.strictObject({ issuer: z.string(), subject: z.string() })),
  roles: z.array(z.strictObject({ clubId: id, role: z.string() })),
  invites: z.array(z.strictObject({ clubId: id, role: z.string(), state: z.string(), createdAt: time })), activity: z.array(z.strictObject({ action: z.string(), target: z.string(), at: time })),
});
export const Presence = z.strictObject({ status: z.enum(['online', 'busy', 'in_match']) });
/** publicKey: a chave com que este servidor assina os avisos; o navegador a pede para inscrever o aparelho. */
export const PushKey = z.strictObject({ publicKey: z.string() });
export const PushDevice = z.strictObject({ endpoint: z.url().max(1000), origin: z.url().max(200), on: z.boolean() });
export const ClubPresence = z.strictObject({ members: z.array(z.strictObject({ userId: id, handle: z.string(), status: z.enum(['online', 'busy', 'in_match', 'offline']) })) });

const day = z.iso.date().refine((d) => d >= '0001'); // o PostgreSQL não tem ano zero
const cents = z.string().regex(/^(0|-?[1-9][0-9]*)$/); // centavos como texto; débito positivo, crédito negativo
const limit = z.string().regex(/^([1-9][0-9]?|100)$/).default('50').transform(Number);
const teamRef = { teamId: id, clubId: id, category: z.string() };
const colour = z.string().regex(/^#[0-9A-F]{6}$/);
/** As duas cores principais do clube. */
const colours = z.strictObject({ main: colour, second: colour });
const clubHead = { id, name: z.string(), shortName: z.string(), colours, universeId: id, currentDay: day };
/** Nulo enquanto não há resultado: a partida não terminou ou o motor ainda não produz gols. */
/** Também usado em penalties: os gols da disputa, nulo quando ela não aconteceu. Eles não entram no placar. */
const score = z.strictObject({ home: z.int().min(0), away: z.int().min(0) }).nullable();
const matchStatus = z.enum(['live', 'completed', 'void']);
const rating = z.int().min(1).max(100);

const attributes = z.strictObject({
  effectiveOn: day, pace: rating, acceleration: rating, stamina: rating, strength: rating, passing: rating, dribbling: rating,
  finishing: rating, tackling: rating, positioning: rating, goalkeeping: rating, composure: rating,
});

const injury = {
  type: z.enum(['muscle_strain', 'bruise', 'ankle_sprain', 'tendon_overload', 'back_pain', 'knee_ligament', 'fracture', 'head_knock']),
  severity: z.enum(['mild', 'moderate', 'severe', 'long_term']), origin: z.enum(['match', 'training']), recurrence: z.boolean(), injuredOn: day,
  // Previsão do primeiro dia disponível, feita no dia da lesão. A volta de verdade pode vir antes ou depois.
  expectedFrom: day, expectedTo: day,
};

/**
 * Ritmo do mundo em tempo real; nulo: este universo só anda por comando. A escalação salva até lineups.closeAt vale para as partidas de
 * lineups.day; daí em diante o prazo é o do dia seguinte. kickoffsAt: horários das partidas ao vivo do dia corrente. nextCloseAt: fechamento
 * previsto do dia; uma partida ao vivo em andamento o segura. Pausado: nenhuma hora marcada. speed: vezes mais rápido que o tempo real.
 */
const Pace = z.strictObject({
  paused: z.boolean(), speed: z.int().positive(), daySeconds: z.int().positive(), /** Anda quando as pessoas mandam, sem hora marcada. goingTo: até que dia está andando agora. */ byHand: z.boolean(), goingTo: day.nullable(), lineups: z.strictObject({ day, closeAt: time.nullable() }),
  kickoffsAt: z.array(time), nextCloseAt: time.nullable(),
}).nullable();

export const MyClubs = z.strictObject({ clubs: z.array(z.strictObject({ ...clubHead, roles: z.array(z.string()), permissions: z.array(z.string()), worldName: z.string(), people: z.int().min(0) })) });
export const Club = z.strictObject({
  ...clubHead, control: z.enum(['human', 'ai']), country: z.strictObject({ id, code: z.string(), name: z.string() }),
  teams: z.array(z.strictObject({ id, category: z.string() })), pace: Pace,
  // Treinador fictício. Decide enquanto o clube é da IA. Nulo só em universo antigo que ainda não abriu um dia.
  /** Nome escolhido pela pessoa que comanda o clube; com ela, `coach` é nulo. */
  manager: z.string().nullable(),
  coach: z.strictObject({ name: z.string(), style: z.enum(STYLES) }).nullable(),
  // Quem largou outro clube deste universo espera por este: o primeiro dia em que pode assumi-lo. Nulo: não há espera.
  claimFrom: day.nullable(),
});
// Fatos de fora de campo. history: texto em português, só em clube real; source: a página de onde vieram os fatos.
// idols: ex-atletas reais; anos nulos quando nenhuma fonte os confirma. Falecido aparece na história e não pode ser chamado para nada.
export const ClubAbout = z.strictObject({
  city: z.string().nullable(), region: z.string().nullable(), foundedYear: z.int().nullable(), foundedOn: day.nullable(), stadium: z.strictObject({ name: z.string(), capacity: z.int().positive() }).nullable(),
  history: z.strictObject({ text: z.string(), source: z.string() }).nullable(),
  idols: z.array(z.strictObject({ id, name: z.string(), line: z.enum(IDOL_LINES), fromYear: z.int().nullable(), toYear: z.int().nullable(), deceased: z.boolean() })),
});
const term = z.strictObject({ id, idolId: id, name: z.string(), post: z.enum(POSTS), startsOn: day, endsOn: day.nullable(), wageCentsMonth: cents });
/** Ficção do jogo: a tela precisa dizer que a pessoa real não ocupa o cargo. effect: multiplicador, da evolução da base ou do público em casa. */
export const ClubPosts = z.strictObject({
  canManage: z.boolean(),
  posts: z.array(z.strictObject({ post: z.enum(POSTS), effect: z.number(), wageCentsMonth: cents, terms: z.array(term) })),
  candidates: z.array(z.strictObject({ idolId: id, name: z.string(), line: z.enum(IDOL_LINES), busy: z.boolean(), busyUntil: day.nullable() })),
});
export const NewPost = z.strictObject({ post: z.enum(POSTS), idolId: id, wageCentsMonth: cents });
export const PostResult = z.strictObject({ term, replayed: z.boolean() });
const crewTerm = z.strictObject({ id, job: z.enum(JOBS), name: z.string(), level: z.int().min(1).max(5), startsOn: day, endsOn: day.nullable(), wageCentsMonth: cents });
/** effect: fitness_coach, pontos a mais de recuperação por noite, em média; physio, fração a menos do tempo fora; assistant_coach, multiplicador da evolução do profissional. Os candidatos mudam no dia 1. */
export const Crew = z.strictObject({
  canManage: z.boolean(),
  jobs: z.array(z.strictObject({
    job: z.enum(JOBS), terms: z.array(crewTerm.extend({ effect: z.number() })),
    candidates: z.array(z.strictObject({ name: z.string(), level: z.int().min(1).max(5), effect: z.number(), wageCentsMonth: cents })),
  })),
});
export const NewCrewMember = z.strictObject({ job: z.enum(JOBS), name: z.string().min(1).max(100), wageCentsMonth: cents });
export const CrewResult = z.strictObject({ term: crewTerm, replayed: z.boolean() });
export const Squad = z.strictObject({
  ...teamRef, currentDay: day,
  players: z.array(z.strictObject({
    id, name: z.string(), birthDate: day, age: z.int(), preferredFoot: z.enum(['left', 'right', 'both']), heightCm: z.int(),
    position: z.string(), secondaryPositions: z.array(z.string()),
    // Descansado é 1; nula se o atleta ainda não é acompanhado pela academia.
    condition: z.number().min(0).max(1).nullable(),
    // De -1 a 1, com 0 no normal: resultados acima ou abaixo do esperado e minutos jogados. Nula para quem não pode jogar hoje.
    morale: z.number().min(-1).max(1).nullable(),
    // Nula: disponível. Com lesão, está fora do dia: não joga nem treina.
    injury: z.strictObject(injury).nullable(),
    // Campeonatos em andamento em que tem amarelo na série atual ou suspensão por cumprir. A suspensão vale só no campeonato dela, um jogo por item.
    cards: z.array(z.strictObject({ competition: z.strictObject({ id, name: z.string() }), yellows: z.int(), limit: z.int(), suspended: z.array(z.enum(['yellows', 'red'])) })),
    // Campeonatos em andamento da equipe que ele não pode jogar: chegou depois do prazo de inscrição, ou já jogou a edição por clubes demais.
    unregistered: z.array(z.strictObject({ competition: z.strictObject({ id, name: z.string() }), reason: z.enum(['deadline', 'clubs']) })),
    attributes: attributes.nullable(),
    // endsOn: último dia de vigência. Salário nulo: falta a permissão contracts.view.
    contract: z.strictObject({ endsOn: day, wageCentsMonth: cents.nullable() }).nullable(),
  })),
});
export const FixturesQuery = z.strictObject({
  from: day.optional(), to: day.optional(), limit,
  teamId: id.optional(), // só esta equipe do clube
  cursor: z.string().regex(/^[0-9]{4}-[0-9]{2}-[0-9]{2}_[1-9][0-9]{0,17}$/).refine((c) => day.safeParse(c.slice(0, 10)).success).optional(),
}).refine((q) => !q.from || !q.to || q.from <= q.to, { path: ['to'] });
export const Fixtures = z.strictObject({
  fixtures: z.array(z.strictObject({
    id, day, teamId: id, category: z.string(), venue: side, opponent: z.strictObject({ clubId: id, name: z.string(), shortName: z.string(), colours }),
    // round: rodada da liga ou fase da copa. replay: jogo extra de um confronto de copa empatado.
    competition: z.strictObject({ id, name: z.string(), season: z.string(), editionId: id, format: z.enum(['league', 'cup', 'staged']), round: z.int().positive(), replay: z.boolean(), stage: z.string().nullable(), leg: z.union([z.literal(1), z.literal(2)]) }).nullable(),
    // kickoffAt: hora da partida ao vivo; nula se ela é jogada na hora, sem transmissão. Antes dela, a partida ainda não aceita ordens nem plateia.
    match: z.strictObject({ id, status: matchStatus, score, penalties: score, kickoffAt: time.nullable() }).nullable(),
  })),
  nextCursor: z.string().nullable(),
});
export const FinanceQuery = z.strictObject({ cursor: id.optional(), limit });
/**
 * Aperto: contas em atraso, que pagam juros de interestBp ao ano; se durarem até agreementFrom e passarem de agreementAboveCents, começa um acordo.
 * Acordo: empréstimos e atrasos em uma dívida só. No mês em que overdueCents passa de breaksAboveCents, ele se rompe e o que falta volta a ser atraso.
 */
const FinanceHealth = z.strictObject({
  status: z.enum(['normal', 'distress', 'agreement']), wagesCentsMonth: cents,
  // Folha que o clube sustenta pagando o resto. Estimativa das regras, não limite nem promessa.
  sustainableWagesCentsMonth: cents,
  // Receita de um ano que ampara a folha acima (sem venda de atleta), e quanto dela ainda não entrou desde 1º de janeiro. Estimativa, não promessa.
  expectedRevenueCentsYear: cents, revenueStillDueCents: cents,
  // Compras e vendas parceladas: o que falta pagar e receber, o que vence em 12 meses e até dezembro. Bônus por jogos fica fora.
  installments: z.strictObject({ payableCents: cents, receivableCents: cents, dueYearCents: cents, dueByDecemberCents: cents }),
  distress: z.strictObject({ since: day, arrearsCents: cents, interestBp: z.int(), agreementFrom: day.nullable(), agreementAboveCents: cents }).nullable(),
  agreement: z.strictObject({
    startedOn: day, endsOn: day, loansCents: cents, arrearsCents: cents, discountCents: cents, totalCents: cents, graceMonths: z.int(), installments: z.int(), installmentCents: cents, interestBp: z.int(),
    remainingCents: cents, dueNextCents: cents, overdueCents: cents, breaksAboveCents: cents, canBuyPlayers: z.boolean(), canBorrow: z.boolean(),
  }).nullable(),
  pastAgreements: z.array(z.strictObject({ startedOn: day, endedOn: day, outcome: z.enum(['completed', 'broken']), discountCents: cents })),
});
export const Finance = z.strictObject({
  health: FinanceHealth,
  accounts: z.array(z.strictObject({ code: z.string(), kind: z.enum(['asset', 'liability', 'equity', 'revenue', 'expense']), balanceCents: cents })),
  transactions: z.array(z.strictObject({
    // code: tipo do lançamento, para traduzir e agrupar (gate, prize, wages, opening_balance...). Podem surgir novos; other é o sem tipo.
    id, code: z.string(), worldDay: day, description: z.string(), postedAt: time, entries: z.array(z.strictObject({ account: z.string(), cents })),
  })),
  nextCursor: z.string().nullable(),
});
const MatchSide = z.strictObject({
  ...teamRef, name: z.string(), shortName: z.string(), colours,
  lineup: z.array(z.strictObject({ rosterIndex: z.int().min(0), playerId: id, name: z.string(), heightCm: z.int(), rating: z.number().nullable() })),
  // Ordens com que a equipe começou o jogo. Só do próprio lado; nulo quando valeu o padrão (4-4-2, 50, 50, 50) ou quando o lado não é seu.
  orders: z.strictObject({ formation: z.enum(FORMATIONS).nullable(), line: z.int().nullable(), width: z.int().nullable(), intensity: z.int().nullable() }).nullable(),
  // Ordens que passaram a valer com o jogo andando, em ordem; em cada uma, um só campo preenchido. Só do próprio lado.
  changes: z.array(z.strictObject({ tick: z.int().min(0), formation: z.enum(FORMATIONS).nullable(), line: z.int().nullable(), width: z.int().nullable(), intensity: z.int().nullable() })),
});
// Formato do estádio, para desenhar. Nulo é o que a fonte não diz. main: lado dos bancos; left e right: atrás dos gols. tiers 0: lado sem arquibancada.
const stand = z.strictObject({ tiers: z.int().min(0).nullable(), roof: z.enum(['none', 'partial', 'full']).nullable() });
const shape = z.strictObject({
  outline: z.enum(['oval', 'rounded', 'straight']).nullable(), track: z.boolean().nullable(), corners: z.enum(['closed', 'open']).nullable(),
  stands: z.strictObject({ main: stand, opposite: stand, left: stand, right: stand }).nullable(),
  seats: z.array(z.string()).optional(), sideGap: z.number().optional(), endGap: z.number().optional(),
}).nullable();
const ground = { id, name: z.string(), city: z.string().nullable(), capacity: z.int().positive() };
const seatsIn = z.strictObject({ popular: z.int(), standard: z.int(), premium: z.int(), box: z.int() });
// gameCents: o ganho do ano dividido pelos jogos em casa (homeGames).
const offer = { closedSeats: z.int(), closed: z.boolean(), readyOn: day, costCents: cents, yearCents: cents, gameCents: cents, homeGames: z.int(), lostCents: cents, affordable: z.boolean() };
const evolution = z.strictObject({ ...offer, surface: z.enum(['grass', 'synthetic']).nullable(), level: z.int().nullable() });
/** Por cento dos lugares; o resto são cadeiras comuns. */
const percents = { popular: z.int().min(0).max(60), premium: z.int().min(0).max(25), box: z.int().min(0).max(10) };
const showDates = { id, kind: z.enum(SHOWS), startsOn: day, nights: z.int().positive(), /** Da montagem à limpeza: nestes dias não há jogo ali. */ closedFrom: day, closedTo: day };
/**
 * Estádio onde o clube joga. home nulo: nenhum estádio conhecido. tenure: owner, dele; concession, administra o de outro; tenant, paga rentPercent da bilheteria.
 * owner nulo: nenhuma fonte diz de quem é. inside: só para quem vê as finanças do clube. netCents: bilheteria de um jogo comum, já sem o aluguel; compara estádios, não prevê jogo.
 */
/** Aluguel de um inquilino, em por cento da bilheteria, e a proposta que espera resposta. mine: foi quem olha que propôs. */
const rentTalk = z.strictObject({ percent: z.number(), offer: z.strictObject({ percent: z.number(), mine: z.boolean(), answerBy: day }).nullable(), /** Bilheteria de um jogo comum do inquilino. */ gateCents: cents }).nullable();
const sectorCounts = z.strictObject({ popular: z.int(), standard: z.int(), premium: z.int(), box: z.int() });
export const ClubStadium = z.strictObject({
  currentDay: day, canManage: z.boolean(),
  home: z.strictObject({
    ...ground, region: z.string().nullable(), openedYear: z.int().nullable(), plan: shape, surface: z.enum(['grass', 'synthetic']),
    // Lugares de cada setor. sectorsKnown falso: a divisão de costume, que nenhuma fonte confirma. services de 0 a 3, drainage de 1 a 3; floodPercent: chance de um jogo encontrar o campo alagado.
    sectors: seatsIn, sectorsKnown: z.boolean(), services: z.int(), drainage: z.int(), floodPercent: z.number(), source: z.string().nullable(),
    owner: z.strictObject({ kind: z.enum(['club', 'public', 'private']), name: z.string() }).nullable(), tenure: z.enum(TENURES), rentPercent: z.number(),
    others: z.array(z.strictObject({ clubId: id, name: z.string(), tenure: z.enum(TENURES) })),
  }).nullable(),
  shows: z.array(z.strictObject(showDates)),
  /** Obra em andamento: qualquer um vê. closedSeats: lugares fechados até a entrega. closed: sem jogo nem show até lá. surface e level: o que ela traz. */
  work: z.strictObject({ kind: z.enum(WORKS), surface: z.enum(['grass', 'synthetic']).nullable(), level: z.int().nullable(), closed: z.boolean(), seats: z.int(), closedSeats: z.int(), startedOn: day, readyOn: day }).nullable(),
  inside: z.strictObject({
    // Obras que o clube pode fazer hoje. yearCents: quanto um ano comum rende a mais, já com a manutenção nova; é estimativa, e negativo quando a torcida não enche os lugares novos.
    cashCents: cents, // o que o clube tem em caixa hoje
    /** Humor da torcida, de 0 a 100 (50 é o de sempre), e quantos pontos cada coisa soma ou tira. */
    mood: z.strictObject({ total: z.int(), results: z.int(), price: z.int(), idols: z.int(), works: z.int(), crowdPercent: z.int(), formPercent: z.int() }),
    works: z.array(z.strictObject({ seats: z.int(), closedSeats: z.int(), readyOn: day, costCents: cents, yearCents: cents, gameCents: cents, homeGames: z.int(), lostCents: cents, affordable: z.boolean() })),
    // Outras evoluções; nulo: não há o que melhorar, ou o clube não pode agora. sectors: pode pedir preço de outra divisão dos lugares. drainageFloodPercent: a chance depois da próxima drenagem.
    evolve: z.strictObject({ sectors: z.boolean(), services: evolution.nullable(), drainage: evolution.nullable(), pitch: evolution.nullable(), drainageFloodPercent: z.number().nullable() }),
    nightsPerYear: z.int(), year: z.strictObject({ showsCents: cents, rentalCents: cents, rentCents: cents }),
    offers: z.array(z.strictObject({ ...showDates, feeCents: cents, answerBy: day, /** Jogos em casa que teriam de ir para outro estádio. */ games: z.array(z.strictObject({ fixtureId: id, day, opponent: z.string() })), lostCents: cents })),
    // Jogos de quem joga aqui de aluguel, com a parte que cabe a este clube. wornDays: dias em que o gramado natural segue gasto depois de um show.
    guests: z.array(z.strictObject({ day, club: z.string(), opponent: z.string(), rentCents: cents })), wornDays: z.int(),
    // Quem joga aqui de aluguel. rentCents: o que cada jogo dele deixa para este clube. endsOn: saída já marcada. blocked: por que não dá para encerrar.
    tenants: z.array(z.strictObject({ clubId: id, name: z.string(), rentCents: cents, endsOn: day.nullable(), movesTo: z.string().nullable(), blocked: z.enum(['human', 'shared', 'nowhere']).nullable(), talk: rentTalk })), noticeDays: z.int(),
    // O aluguel deste clube, quando joga na casa de outro.
    rent: rentTalk,
    // busy: estádios de options tomados por show naquele dia.
    games: z.array(z.strictObject({ fixtureId: id, day, opponent: z.string(), competition: z.string().nullable(), neutral: z.boolean(), blockedByShow: z.boolean(), blockedByWorks: z.boolean(), chosen: z.strictObject(ground).nullable(), busy: z.array(id) })),
    // Preço do ingresso em cada tipo de jogo, em por cento do de costume, e o que cada preço dá num jogo típico contra um time do mesmo porte.
    sectorPrices: z.strictObject({ popular: z.int(), standard: z.int(), premium: z.int(), box: z.int() }),
    recent: z.strictObject({ games: z.int(), sold: sectorCounts, seats: sectorCounts }).nullable(),
    sectorQuotes: z.array(z.strictObject({ sector: z.enum(['popular', 'standard', 'premium', 'box']), options: z.array(z.strictObject({ percent: z.int(), priceCents: cents, crowd: z.int(), seats: z.int(), netCents: cents })) })),
    tickets: z.array(z.strictObject({ kind: z.enum(GAMES), percent: z.int(), options: z.array(z.strictObject({ percent: z.int(), priceCents: cents, crowd: z.int(), netCents: cents })) })),
    usual: z.strictObject({ crowd: z.int(), netCents: cents }),
    options: z.array(z.strictObject({ ...ground, distance: z.enum(['city', 'region', 'country']), rentPercent: z.number(), crowd: z.int(), netCents: cents })),
  }).nullable(),
});
const ticketPercent = z.int().min(50).max(200).multipleOf(10);
const sectorPercents = z.strictObject({ popular: ticketPercent, standard: ticketPercent, premium: ticketPercent, box: ticketPercent });
export const TicketPrices = z.strictObject({ sectors: sectorPercents.optional(), prices: z.strictObject({ regional: ticketPercent, league: ticketPercent, cup: ticketPercent, continental: ticketPercent, decisive: ticketPercent }) });
export const RentProposal = z.strictObject({ percent: z.int().min(15).max(50) });
export const RentAnswer = z.strictObject({ accept: z.boolean() });
/** minimum: na recusa do computador, o aluguel (em por cento) que ele aceitaria; nulo nos outros casos. */
export const RentTalked = z.strictObject({ status: z.enum(['agreed', 'refused', 'pending']), percent: z.number(), minimum: z.number().nullable(), ownerName: z.string().nullable() });
/** asked: espera a resposta deste clube; waiting: a dele espera o outro. day: prazo, ou quando foi respondida. other nulo: dono sem clube. */
export const RentNews = z.strictObject({ news: z.array(z.strictObject({ tenantId: id, other: z.string().nullable(), state: z.enum(['asked', 'waiting', 'agreed', 'refused', 'expired']), percent: z.number(), day })) });
export const TenancyEnded = z.strictObject({ endsOn: day, movesTo: z.string(), replayed: z.boolean() });
export const ShowAnswer = z.strictObject({ accept: z.boolean() });
export const ShowAnswered = z.strictObject({ answer: z.enum(['accepted', 'declined']), replayed: z.boolean() });
/** costCents: o preço que a pessoa viu; se mudou, ela decide de novo. */
export const NewWork = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('expand'), seats: z.int().positive(), costCents: cents }),
  z.strictObject({ kind: z.literal('sectors'), ...percents, costCents: cents }),
  z.strictObject({ kind: z.literal('services'), costCents: cents }),
  z.strictObject({ kind: z.literal('pitch'), surface: z.enum(['grass', 'synthetic']), costCents: cents }),
  z.strictObject({ kind: z.literal('drainage'), costCents: cents }),
]);
/** Preço de outra divisão dos lugares. option nulo: nada muda, ou é mais do que se mexe de uma vez. */
const percentText = z.string().regex(/^(0|[1-9][0-9]?)$/).transform(Number);
export const SectorsQuery = z.strictObject({ popular: percentText, premium: percentText, box: percentText });
export const SectorQuote = z.strictObject({ option: z.strictObject({ ...offer, capacity: z.int(), seats: seatsIn }).nullable() });
export const WorkStarted = z.strictObject({ kind: z.enum(WORKS), seats: z.int(), readyOn: day, costCents: cents, replayed: z.boolean() });
/** stadiumId nulo volta para a casa. */
export const VenueChoice = z.strictObject({ stadiumId: id.nullable() });
export const VenueChosen = z.strictObject({ fixtureId: id, chosen: z.strictObject({ ...ground, distance: z.enum(['city', 'region', 'country']) }).nullable() });
const gateSector = z.strictObject({ seats: z.int(), sold: z.int() });
export const Match = z.strictObject({
  id, fixtureId: id, editionId: id.nullable(), day, status: matchStatus, score, penalties: score, kickoffAt: time.nullable(), halfSeconds: z.int(), finalTick: z.int().nullable(), completedAt: time.nullable(),
  home: MatchSide, away: MatchSide,
  // Trocas aceitas dos dois lados, com quem saiu e quem entrou (nomes) e o motivo: cansaço, placar ou a pessoa.
  substitutions: z.array(z.strictObject({ side: z.enum(['home', 'away']), tick: z.int(), out: z.string().nullable(), in: z.string().nullable(), reason: z.enum(['tiredness', 'score', 'manager']) })),
  // Decidido na abertura do dia; nulo antes disso, na base e em estádio desconhecido. attendance: pagantes, conhecidos depois que o dia fecha.
  venue: z.strictObject({ ...ground, plan: shape, reason: z.enum(REASONS),
    // Chuva e campo. stop: campo alagado; at 0 é atraso no começo, depois disso o minuto em que o jogo parou.
    weather: z.strictObject({ rain: z.enum(['none', 'light', 'heavy', 'storm']), pitch: z.enum(['dry', 'wet', 'flooded']), stop: z.strictObject({ at: z.int(), minutes: z.int() }).nullable() }) }).nullable(), attendance: z.int().nullable(),
  // Borderô: só para quem cuida das finanças ou do estádio do mandante, depois que o dia fecha.
  // Público para quem abre a página; aluguel e média do estádio (rentCents, usual*) só para quem cuida das finanças: nulos para os outros.
  gate: z.strictObject({ capacity: z.int(), pricePercent: z.int(), priceCents: cents, revenueCents: cents, rentCents: cents.nullable(), usualSpectators: z.int().nullable(), usualRevenueCents: cents.nullable(),
    sectors: z.strictObject({ popular: gateSector, standard: gateSector, premium: gateSector, box: gateSector }).nullable() }).nullable(),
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
  /** A comissão faz as trocas (e poupa em jogo fácil, sem escalação salva); keep: quem ela nunca tira. */
  autoSubs: z.boolean(), keep: z.array(id),
  // Até quando esta escalação ainda vale, e para que dia. Nulo: universo sem ritmo.
  deadline: z.strictObject({ day, closeAt: time.nullable() }).nullable(),
});
/** A melhor equipe disponível para o próximo jogo, nas vagas do 4-4-2. Só uma sugestão: nada é salvo. As duas listas vazias: não há onze aptos. */
export const SuggestedLineup = z.strictObject({
  teamId: id, currentDay: day,
  starters: z.array(z.strictObject({ position: z.enum(SLOTS), playerId: id, name: z.string() })), bench: z.array(z.strictObject({ playerId: id, name: z.string() })),
});
/** version: a última lida. Titulares na ordem GK, RB, CB, CB, LB, RW, CM, CM, LW, ST, ST. */
export const NewLineup = z.strictObject({
  version: z.int().min(0).max(2147483646), starters: z.array(id).length(SLOTS.length), bench: z.array(id).max(7).default([]),
  orders: orders.prefault({}),
});
export const NewMatchHelper = z.strictObject({ auto: z.boolean(), keep: z.array(id).max(40).default([]) });
const focus = z.enum(['balanced', 'physical', 'technical', 'tactical', 'goalkeeping']);
const plan = z.strictObject({ weekStart: day, focus, intensity: pct, source: z.enum(['plan', 'inherited', 'default']) });
export const Training = z.strictObject({
  ...teamHead, current: plan, next: plan,
  // Última semana de treino encerrada, e a condição média do elenco (em %) antes dela e ao fim dela.
  trainedWeek: day.nullable(), conditionBefore: z.int().min(0).max(100).nullable(), conditionAfter: z.int().min(0).max(100).nullable(),
  players: z.array(z.strictObject({ playerId: id, name: z.string(), condition: z.number().min(0).max(1).nullable() })),
});
export const NewTraining = z.strictObject({ weekStart: day, focus, intensity: pct });
const edition = z.strictObject({
  id, season: z.string(), /** O ano em que ela começa: 2026 na temporada "2027" da Europa, que vai de agosto a maio. */ seasonStartsYear: z.int(), state: z.enum(['scheduled', 'running', 'finished']), championTeamId: id.nullable(),
  competition: z.strictObject({ id, name: z.string(), format: z.enum(['league', 'cup', 'staged']), category: z.string(), tier: z.int().nullable() }),
});
const count = z.int().min(0);
/** Partidas concluídas sem placar não entram na tabela. Posição nula: nenhum resultado ainda. */
const table = { position: z.int().positive().nullable(), played: count, points: count };
/** Sem season, a temporada mais recente de cada equipe. */
export const ClubCompetitionsQuery = z.strictObject({ season: z.string().regex(/^[0-9]{4}$/).optional() });
/** clubId nulo: é uma seleção, e o nome é o do país. */
const teamLabel = z.strictObject({ teamId: id, clubId: id.nullable(), name: z.string(), shortName: z.string(), colours });
/** Onde a equipe foi eliminada; nulo se segue viva, foi campeã ou é liga. round nulo: caiu num grupo, e position é o lugar nele; by nulo: ninguém em particular, foi a tabela. Perder na fase final é ser vice. */
const cupExit = z.strictObject({ stage: z.string().nullable(), round: z.int().positive().nullable(), position: z.int().positive().nullable(), by: teamLabel.nullable() }).nullable();
export const ClubCompetitions = z.strictObject({
  /** As que têm o que mostrar, da mais nova à mais antiga. */
  seasons: z.array(z.string()),
  competitions: z.array(z.strictObject({
    teamId: id, category: z.string(), edition, champion: teamLabel.nullable(), matchesWithoutScore: count, league: z.strictObject(table).nullable(),
    // rounds: total de fases, a final inclusive; round é a última que a equipe alcançou.
    cup: z.strictObject({ round: z.int().positive(), rounds: z.int().positive().nullable(), /** Só em torneio com fases. */ stage: z.string().nullable(), status: z.enum(['alive', 'eliminated', 'champion']) }).nullable(),
    eliminated: cupExit,
  })),
});
/** Só edições encerradas. Pontos de reputação de 1 a 100; parts, em centésimos, só para quem vê as finanças do clube. */
export const ClubHistory = z.strictObject({
  totals: z.strictObject({ titles: count, youthTitles: count, promotions: count, relegations: count }),
  seasons: z.array(z.strictObject({
    season: z.string(), seasonStartsYear: z.int(),
    competitions: z.array(z.strictObject({
      editionId: id, category: z.string(), competitionId: id, name: z.string(), format: z.enum(['league', 'cup', 'staged']), tier: z.int().nullable(), champion: z.boolean(), teams: count,
      position: z.int().positive().nullable(), points: count.nullable(), outcome: z.enum(['promoted', 'relegated']).nullable(), lastRound: z.int().positive().nullable(), lastStage: z.string().nullable(),
    })),
    reputation: z.strictObject({
      before: z.int(), after: z.int(), parts: z.strictObject({ performance: z.int(), titles: z.int(), division: z.int(), finance: z.int(), adjustment: z.int() }).nullable(),
    }).nullable(),
  })),
});
const moveOf = <R extends [string, ...string[]]>(reasons: R) => z.array(z.strictObject({
  playerId: id, name: z.string(), position: z.string(), category: z.string(), reason: z.enum(reasons), otherClub: z.strictObject({ clubId: id, name: z.string() }).nullable(), day,
}));
const counted = z.int().min(0);
const restedSide = z.strictObject({ matches: counted, pointsPerMatch: z.number().nullable() });
const hurtSide = z.strictObject({ count: counted, daysOut: counted });
/** O balanço da temporada da própria equipe. from e to: primeiro e último jogo contado; lesões e treino valem nesse intervalo. */
export const SeasonReview = z.strictObject({
  teamId: id, season: z.string().nullable(), seasons: z.array(z.string()), from: day.nullable(), to: day.nullable(), matches: counted,
  // Largura: narrow abaixo de 35, wide acima de 65. Vale o que estava armado antes do apito.
  setups: z.array(z.strictObject({ formation: z.enum(FORMATIONS), width: z.enum(['narrow', 'normal', 'wide']), played: counted, won: counted, drawn: counted, lost: counted, goalsFor: counted, goalsAgainst: counted })),
  // Condição média dos titulares no apito; fresh: jogos em que a média foi freshFrom ou mais.
  condition: z.strictObject({ average: z.number().nullable(), freshFrom: z.number(), fresh: restedSide, tired: restedSide }),
  injuries: z.strictObject({ match: hurtSide, training: hurtSide }),
  trainingIntensity: pct.nullable(),
  substitutions: z.strictObject({ ours: z.number().nullable(), opponents: z.number().nullable() }),
});
export const SeasonReviewQuery = z.strictObject({ season: z.string().regex(/^[0-9]{4}$/).optional() });
export const SeasonSummaryQuery = z.strictObject({ season: z.string().regex(/^[0-9]{4}$/).optional() });
/** A temporada da equipe principal: campanha, destaques, premiação, meta e o ano seguinte. */
const boardGoal = z.enum(['title', 'top', 'promotion', 'upper_half', 'survive']), boardVerdict = z.enum(['ok', 'warning', 'ultimatum', 'dismissed']);
const boardFacts = { goal: boardGoal, target: z.int().min(1), teams: z.int().min(2), /** Nulo antes do primeiro jogo da liga. */ position: z.int().min(1).nullable(), confidence: z.int().min(0).max(100) };
const sponsorPlan = z.enum(['safe', 'goal', 'title']);
export const Sponsorship = z.strictObject({
  clubId: id, year: z.int(), canChoose: z.boolean(), /** Ainda dentro do prazo, para quem só pode olhar. */ open: z.boolean(),
  options: z.array(z.strictObject({ plan: sponsorPlan, monthlyCents: cents, bonusCents: cents, need: z.int().nullable() })),
  chosen: z.strictObject({ plan: sponsorPlan, need: z.int().nullable(), bonusCents: cents }).nullable(),
  last: z.strictObject({ year: z.int(), won: z.boolean(), bonusCents: cents }).nullable(),
});
export const SponsorChoice = z.strictObject({ plan: sponsorPlan });
export const ClubBoard = z.strictObject({
  clubId: id, currentDay: day, /** Falso: a demissão está desligada, e a tela não ameaça. */ canLose: z.boolean(), /** O da última reunião. */ verdict: boardVerdict,
  /** Nulo para quem não disputa liga na temporada. */ standing: z.strictObject({ competition: z.string(), season: z.string(), played: z.int().min(0), ...boardFacts, parts: z.strictObject({ table: z.int(), form: z.int(), money: z.int() }) }).nullable(),
  /** As reuniões de fim de mês, da mais nova para a mais antiga. */ reviews: z.array(z.strictObject({ day, verdict: boardVerdict, ...boardFacts })),
});
const jobClub = z.strictObject({ id, name: z.string(), reputation: z.int() });
export const Career = z.strictObject({
  spells: z.array(z.strictObject({ universeId: id, club: jobClub, from: day, /** Nulo: é o clube atual. */ to: day.nullable(), ended: z.enum(['left', 'moved', 'dismissed']).nullable(), won: z.int().min(0), drawn: z.int().min(0), lost: z.int().min(0), /** Campeonatos que a equipe principal ganhou com a pessoa no cargo. */ titles: z.array(z.strictObject({ editionId: id, name: z.string(), season: z.string() })) })),
  offers: z.array(z.strictObject({ id, universeId: id, club: jobClub, reason: z.enum(['dismissed', 'performance']), madeOn: day, expiresOn: day })),
});
export const JobAnswer = z.strictObject({ accept: z.boolean() });
export const JobResult = z.strictObject({ accepted: z.boolean(), clubId: id.nullable() });

export const SeasonSummary = z.strictObject({
  currentDay: day, season: z.string().nullable(),
  /** Não há mais jogo desta temporada para o clube. */
  over: z.boolean(),
  competitions: z.array(z.strictObject({
    editionId: id, name: z.string(), format: z.enum(['league', 'cup', 'staged']), tier: z.int().nullable(), state: z.enum(['scheduled', 'running', 'finished']), champion: z.boolean(), teams: count,
    position: z.int().positive().nullable(), points: count.nullable(), outcome: z.enum(['promoted', 'relegated']).nullable(),
    /** Em copa, a última fase de mata-mata que a equipe alcançou. */
    lastRound: z.int().positive().nullable(), played: count,
    eliminated: cupExit, won: count, drawn: count, lost: count, goalsFor: count, goalsAgainst: count,
  })),
  /** Quem saiu e quem chegou, do começo da temporada até hoje, a virada inclusive. */
  left: moveOf(['contract_end', 'sold', 'released', 'retired', 'loaned', 'loan_end']), arrived: moveOf(['bought', 'free', 'loan', 'loan_return', 'promoted']),
  /** Subiu ou caiu de divisão; nulo se ficou ou se a liga não acabou. */
  movement: z.enum(['promoted', 'relegated']).nullable(),
  /** Torneios continentais do ano seguinte; vazio se não se classificou, nulo se ainda não se sabe. */
  qualified: z.array(z.string()).nullable(),
  topScorer: z.strictObject({ playerId: id, name: z.string(), total: count }).nullable(), topAssist: z.strictObject({ playerId: id, name: z.string(), total: count }).nullable(),
  /** Nulo para quem não vê as finanças do clube. */
  prizes: z.strictObject({ totalCents: cents, items: z.array(z.strictObject({ day, description: z.string(), cents })) }).nullable(),
  /** expected: o lugar que a reputação sugeria na liga; met é nulo enquanto a liga não tem classificação final. */
  expectation: z.strictObject({ expected: z.int().positive(), position: z.int().positive().nullable(), met: z.boolean().nullable() }).nullable(),
  /** Nulo enquanto a temporada corre. competitions vem vazio até a temporada seguinte ser montada; startsOn é o dia da virada antes disso e o do primeiro jogo depois. */
  next: z.strictObject({ season: z.string(), startsOn: day.nullable(), competitions: z.array(z.strictObject({ name: z.string(), tier: z.int().nullable(), firstGameOn: day.nullable() })) }).nullable(),
});
const tableRow = z.strictObject({ ...table, team: teamLabel, won: count, drawn: count, lost: count, goalsFor: count, goalsAgainst: count, byLot: z.boolean(),
  /** Só em fase que começa com metade dos pontos: quantos trouxe. Os jogos, vitórias e gols da linha são então só desta fase. */
  brought: z.int().optional() });
/** O que uma faixa de colocações dá, inclusive. Várias zonas podem cobrir a mesma colocação. */
const zone = z.strictObject({
  from: z.int().positive(), to: z.int().positive(),
  /** champion: título. stage: vai à fase `key` do mesmo torneio. award: ganha `key`: promoted, relegated, libertadores_grupos, libertadores_previa, sudamericana e outras. */
  leads: z.enum(['champion', 'stage', 'award']), key: z.string().nullable(),
  // Só tantos, os de melhor ou os de pior campanha entre os grupos. Nulos: a faixa inteira.
  best: z.int().positive().nullable(), worst: z.int().positive().nullable(),
  /** Falso: a vaga também depende de outros torneios, e a faixa pode mudar. */
  certain: z.boolean(),
});
export const Standings = z.strictObject({
  edition, matchesWithoutScore: count,
  table: z.array(tableRow).nullable(), zones: z.array(zone).nullable(),
  /** Só em torneio com fases: as já abertas, em ordem. Os confrontos do mata-mata estão em bracket, a partir de firstRound. */
  stages: z.array(z.strictObject({ key: z.string(), kind: z.enum(['groups', 'knockout']), firstRound: z.int().positive(), rounds: z.int().positive(), done: z.boolean(), groups: z.array(z.array(tableRow)), zones: z.array(zone),
    /** Pontos que a fase traz de antes: todos, metade, ou metade só dos jogos entre quem está no grupo. Nulo: começa do zero. */
    carried: z.enum(['all', 'half', 'half_among']).nullable() })).nullable(),
  /** Soma dos turnos, nas ligas que decidem por ela. */
  annual: z.strictObject({ table: z.array(tableRow), zones: z.array(zone) }).nullable(),
  /** Fase que espera clubes vindos de outro torneio. */
  waitingFor: z.string().nullable(),
  rounds: z.int().positive().nullable(), // total de fases da copa; a chave só traz as já sorteadas
  bracket: z.array(z.strictObject({
    round: z.int().positive(), slot: z.int().positive(), home: teamLabel, away: teamLabel.nullable(), winnerTeamId: id.nullable(),
    decidedBy: z.enum(['bye', 'match', 'replay', 'lot', 'aggregate', 'away_goals', 'merit', 'penalties']).nullable(),
    // Vazio: folga. Dois: ida e volta ou, em copa, empate e jogo extra, com o mando invertido. score segue homeTeamId do próprio jogo.
    games: z.array(z.strictObject({ fixtureId: id, day, homeTeamId: id, match: z.strictObject({ id, status: matchStatus, score, penalties: score, kickoffAt: time.nullable() }).nullable() })),
  })).nullable(),
});
const country = z.strictObject({ id, code: z.string(), name: z.string() });
const spell = { from: z.int().nullable(), to: z.int().nullable(), matches: count.nullable(), goals: count.nullable() };
export const NationalTeams = z.strictObject({ teams: z.array(z.strictObject({ teamId: id, country })) });
export const NationalTeam = z.strictObject({
  teamId: id, country,
  /** A convocação mais nova: pode ser de uma data FIFA que ainda vem, está em curso ou já passou. Nula se o país nunca convocou. club é o de hoje. */
  callUp: z.strictObject({ from: day, to: day, players: z.array(z.strictObject({ playerId: id, name: z.string(), position: z.string(), club: z.strictObject({ id, name: z.string() }).nullable() })) }).nullable(),
  /** A data FIFA cuja lista ainda não saiu: calledOn é o dia da lista. Vale para todos; país com poucos profissionais pode não ser convocado. */
  nextWindow: z.strictObject({ calledOn: day, from: day, to: day }),
  /** Até 40, do mais novo ao mais antigo, com os que ainda vão acontecer. */
  fixtures: z.array(z.strictObject({ id, day, home: z.strictObject({ teamId: id, country }), away: z.strictObject({ teamId: id, country }), status: matchStatus.nullable(), score })),
});
/** Quem está fora do clube, ou vai estar, de from a to, inclusive. */
export const ClubCallUps = z.strictObject({ callUps: z.array(z.strictObject({ playerId: id, name: z.string(), teamId: id, country, from: day, to: day })) });
/** Todos os campeonatos do universo. country nulo: continental. region: estadual. decider: mata-mata entre divisões, sem título. edition: em andamento ou, sem nenhuma, a próxima ou a última. */
export const UniverseCompetitions = z.strictObject({ competitions: z.array(z.strictObject({
  id, name: z.string(), country: country.nullable(), region: z.string().nullable(), category: z.string(), tier: z.int().nullable(), format: z.enum(['league', 'cup', 'staged']), decider: z.boolean(),
  edition: z.strictObject({ id, season: z.string(), seasonStartsYear: z.int(), state: z.enum(['scheduled', 'running', 'finished']), championTeamId: id.nullable() }),
  lastChampion: z.strictObject({ season: z.string(), team: teamLabel }).nullable(),
})) });
export const EditionRoundQuery = z.strictObject({ round: z.string().regex(/^[1-9][0-9]{0,3}$/).transform(Number).optional() });
/** round: a pedida ou a do primeiro jogo de hoje em diante; nula sem jogos marcados. rounds: só as já marcadas. */
export const EditionRound = z.strictObject({
  round: z.int().positive().nullable(), rounds: z.array(z.strictObject({ round: z.int().positive(), stage: z.string().nullable(), from: day, to: day, games: count })),
  /** Rodadas jogadas antes de o mundo começar, em campeonato pego no meio: a rodada real da temporada é `roundsBefore + round`. */ roundsBefore: count,
  fixtures: z.array(z.strictObject({
    id, day, round: z.int().positive(), slot: z.int().nullable(), leg: z.union([z.literal(1), z.literal(2)]), replay: z.boolean(), stage: z.string().nullable(), home: teamLabel, away: teamLabel,
    match: z.strictObject({ id, status: matchStatus, score, penalties: score, kickoffAt: time.nullable() }).nullable(),
  })),
});
const leader = { playerId: id, name: z.string(), team: teamLabel };
/** Até vinte de cada. goalsWithoutAuthor: gols que a súmula não atribui a ninguém; acima de zero, a artilharia está incompleta. cleanSheets: da equipe, não do goleiro. */
export const EditionLeaders = z.strictObject({
  matches: count, goals: count, goalsWithoutAuthor: count, scorers: z.array(z.strictObject({ ...leader, goals: count })), cards: z.array(z.strictObject({ ...leader, yellows: count, reds: count })),
  cleanSheets: z.array(z.strictObject({ team: teamLabel, matches: count, cleanSheets: count })),
});
/** Premiação da edição encerrada; antes disso, vazia. value: nota média, gols ou assistências, conforme a categoria. */
export const EditionAwards = z.strictObject({ finished: z.boolean(), awards: z.array(z.strictObject({ ...leader, kind: z.enum(['best', 'scorer', 'assists', 'keeper', 'young']), value: z.number(), matches: count })) });
/** Nulo: não foi medido (partida antiga); zero só quando foi. measured: jogos medidos, para tirar médias. rating: de 0 a 10, média ponderada pelos minutos. cleanSheets: pelo menos 60 minutos sem a equipe sofrer gol. */
const totals = {
  matches: count, starts: count, minutes: count, goals: count, ownGoals: count, assists: count, yellows: count, reds: count, measured: count,
  shots: count.nullable(), shotsOnTarget: count.nullable(), passes: count.nullable(), passesCompleted: count.nullable(), tackles: count.nullable(), tacklesWon: count.nullable(), interceptions: count.nullable(),
  fouls: count.nullable(), saves: count.nullable(), conceded: count.nullable(), cleanSheets: count.nullable(), distanceM: count.nullable(), rating: z.number().min(0).max(10).nullable(),
};
const playedIn = z.strictObject({ id, name: z.string(), season: z.string() }).nullable();
/** Público para quem enxerga o universo. Só jogos por clube: os da seleção estão em getNationalTeam. seasons: anos do calendário, do mais novo ao mais antigo. competition nula: amistoso. matches: as dez últimas em que entrou; rating nulo com menos de 10 minutos. */
export const PlayerStats = z.strictObject({
  playerId: id, currentDay: day,
  seasons: z.array(z.strictObject({ year: z.int(), total: z.strictObject(totals), lines: z.array(z.strictObject({ team: teamLabel, category: z.string(), competition: playedIn, ...totals })) })),
  matches: z.array(z.strictObject({
    matchId: id, day, team: teamLabel, opponent: teamLabel, home: z.boolean(), competition: playedIn, score: z.strictObject({ own: count, opponent: count }).nullable(),
    starter: z.boolean(), minutes: count, goals: count, ownGoals: count, assists: count, yellow: z.boolean(), red: z.boolean(), rating: z.number().min(0).max(10).nullable(),
  })),
});
/** O elenco de hoje, com o que cada um fez por esta equipe no ano, amistosos incluídos. Quem não jogou vem zerado. */
export const TeamStats = z.strictObject({ teamId: id, currentDay: day, year: z.int(), players: z.array(z.strictObject({ playerId: id, name: z.string(), position: z.string(), ...totals })) });
export const Player = z.strictObject({
  id, universeId: id, currentDay: day, name: z.string(), position: z.string(), secondaryPositions: z.array(z.string()), birthDate: day, age: z.int(),
  /** À venda no clube dele agora: um clube da IA que quer sair, ou um clube de pessoa que pôs à venda. */ listed: z.boolean(), listedWhy: z.enum(['ambition', 'minutes', 'sale']).nullable(),
  /** Do atleta real, o que nenhuma fonte dá e o jogo sorteou. Vazio no inventado, que é todo do jogo. */ estimated: z.array(z.enum(['position', 'foot', 'height', 'birth', 'secondary'])),
  /** Pessoa real (o mundo pode misturar com inventados). */ realPlayer: z.boolean(),
  preferredFoot: z.enum(['left', 'right', 'both']), heightCm: z.int(), country, retired: z.boolean(),
  club: z.strictObject({ id, name: z.string(), shortName: z.string(), colours }).nullable(), team: z.strictObject({ id, category: z.string() }).nullable(),
  season: z.strictObject({ year: z.int(), matches: count, minutes: count }),
  /** Jogos na carreira antes do jogo, estimados pela idade e divisão, só quando nenhuma fonte dá número. Nunca é dado real. */ careerEstimate: z.int().nullable(),
  // O que o atleta real fez antes do jogo, até readOn; nulo: inventado ou sem dado. Números nulos são "não se sabe", nunca zero, e podem estar atrasados.
  /** Onde se formou, dos 12 aos 23 anos: é quem recebe a solidariedade numa venda. fromSource: veio do registro público de antes do mundo. */
  formation: z.array(z.strictObject({ clubId: id, name: z.string(), fromAge: z.int(), toAge: z.int(), fromSource: z.boolean(),
    /** É o clube atual: não paga a si mesmo. */ current: z.boolean(),
    /** Parte que leva numa venda entre países, em %. */ abroadPct: z.number(), /** Numa venda entre clubes do Brasil; nulo se o atleta não joga no Brasil. */ homePct: z.number().nullable() })),
  /** De quem é o passe: o dono do contrato e a parte dele; others são os clubes com parte da próxima venda. profitOverCents: só a parte sobre o que passar desse valor. */
  pass: z.strictObject({ clubId: id, name: z.string(), pct: z.int(), others: z.array(z.strictObject({ clubId: id, name: z.string(), pct: z.int(), profitOverCents: z.string().nullable() })) }).nullable(),
  career: z.strictObject({
    readOn: day, source: z.url().nullable(),
    clubs: z.array(z.strictObject({ name: z.string(), country: z.string().nullable(), clubId: id.nullable(), loan: z.boolean(), ...spell })),
    national: z.array(z.strictObject({ country: z.string(), level: z.string(), ...spell })),
    lastSeason: z.strictObject({
      leagues: z.array(z.strictObject({ league: z.string(), season: z.string(), goals: count, penalties: count })), assists: count.nullable(), cleanSheets: count.nullable(),
    }).nullable(),
    honours: z.array(z.strictObject({ name: z.string(), years: z.array(z.int()) })),
    // Pelo menos estes: só anos em que ele estava no clube ou na seleção sem dúvida.
    titles: z.array(z.strictObject({ name: z.string(), team: z.string(), years: z.array(z.int()) })),
  }).nullable(),
  // Nulo: o atleta não é de um clube em que você vê o elenco. Do mais novo ao mais antigo, até 200.
  attributeHistory: z.array(attributes).nullable(),
  /** Mesmo sigilo. Régua de mercado em centavos, a mesma do guideFeeCents da busca; nulo também para quem está sem contrato. */
  marketValueCents: cents.nullable(),
  // Mesmo sigilo: nulo não diz se o atleta está lesionado. Da mais nova à mais antiga, até 100; returnedOn nulo: ainda está fora.
  injuries: z.array(z.strictObject({ ...injury, matchId: id.nullable(), returnedOn: day.nullable() })).nullable(),
  // Só as avaliações dos seus clubes, da mais nova à mais antiga, até 24.
  potentialEstimates: z.array(z.strictObject({ clubId: id, estimatedOn: day, low: rating, high: rating, confidence: z.number().min(0).max(1) })),
  /** Observação paga de um garoto pelo clube de quem pergunta. low e high são nulos até o primeiro período acabar; onPace só vem quando o ritmo atual fica abaixo do piso. */
  watch: z.strictObject({
    clubId: id, low: rating.nullable(), high: rating.nullable(), initialLow: rating.nullable(), initialHigh: rating.nullable(), daysWatched: count, periodDays: count,
    costCents: cents, /** Pontos que o próximo período tira da largura; nulo enquanto não há faixa. */ narrowsBy: count.nullable(), periodsToNarrowest: count, watchingUntil: day.nullable(), blocked: z.enum(['money', 'permission', 'narrowest']).nullable(), onPace: rating.nullable(),
    /** Mundo criado antes da regra nova: a faixa é a que o teto antigo cumpre, e pode ficar mais larga que 10 no primeiro ano. */ legacy: z.boolean(),
    /** Faixa de cada atributo, que estreita a cada relatório; nula antes do primeiro. */ attributes: z.array(z.strictObject({ attribute: z.enum(['pace', 'acceleration', 'stamina', 'strength', 'passing', 'dribbling', 'finishing', 'tackling', 'positioning', 'goalkeeping', 'composure']), low: rating, high: rating })).nullable(),
    /** Data do relatório mais recente, para avisar que chegou um novo. */ lastReportOn: day.nullable(),
    /** Segue sozinha, cobrando cada período, até parar: a tela mostra "Parar de observar". nextReportOn: quando sai o próximo relatório. */ watching: z.boolean(), nextReportOn: day.nullable(),
  /** Nível atual em faixa para quem observa; nulo sem observação concluída ou para atleta do próprio clube. */
    observedLevel: z.strictObject({ low: rating, high: rating }).nullable(),
  }).nullable(),
  /** Estimativa do clube, sem teto: ritmo (prodigy, normal, late; unknown sem observação e sem nível visível) e faixa de idade do auge, igual para a posição. */
  growth: z.strictObject({ pace: z.enum(['prodigy', 'normal', 'late', 'unknown']), paceSpread: rating.nullable(), peakFrom: z.int(), peakTo: z.int() }),
});
export const Claim = z.strictObject({ clubId: id, replayed: z.boolean() });
export const Universes = z.strictObject({ universes: z.array(z.strictObject({ id, name: z.string(), currentDay: day, /** continent: a confederação; clubs: quantos clubes do país há no mundo (há países só com seleção). */ countries: z.array(country.extend({ continent: z.string().nullable(), clubs: count })), pace: Pace, /** official: de todos. solo e shared: mundo de que a pessoa faz parte. */ access: z.enum(['official', 'solo', 'shared']) })) });
/** tier: só os clubes que hoje disputam essa divisão no país deles. */
export const UniverseClubsQuery = z.strictObject({ country: id.optional(), tier: z.string().regex(/^[1-9]$/).transform(Number).optional(), cursor: id.optional(), limit });
export const UniverseClubs = z.strictObject({
  clubs: z.array(z.strictObject({
    id, name: z.string(), shortName: z.string(), colours, country, reputation: rating, control: z.enum(['human', 'ai']),
    division: z.strictObject({ competitionId: id, name: z.string(), tier: z.int() }).nullable(),
  })),
  nextCursor: z.string().nullable(),
});

const invite = z.strictObject({ id, userId: id, handle: z.string(), role: z.string(), invitedBy: z.string().nullable(), createdAt: time, expiresAt: time });
/** grantable: cargos que quem pergunta pode dar e tirar. invites: os abertos; nulo para quem não gere cargos. */
export const ClubMembers = z.strictObject({
  members: z.array(z.strictObject({ userId: id, handle: z.string(), roles: z.array(z.strictObject({ role: z.string(), since: time })) })),
  grantable: z.array(z.string()), invites: z.array(invite).nullable(),
});
export const PeopleQuery = z.strictObject({ handle });
export const People = z.strictObject({ people: z.array(z.strictObject({ userId: id, handle: z.string() })) });
/** Convida para um cargo; owner transfere o clube quando a pessoa aceitar. userId e handle vêm juntos da busca. */
export const NewInvite = z.strictObject({ userId: id, handle, role: z.enum(ROLES) });
export const InviteResult = z.strictObject({ invite, replayed: z.boolean() });
export const MyInvites = z.strictObject({
  invites: z.array(z.strictObject({ id, club: z.strictObject(clubHead), role: z.string(), invitedBy: z.string().nullable(), createdAt: time, expiresAt: time })),
});
export const Accepted = z.strictObject({ clubId: id, role: z.string(), replayed: z.boolean() });
const window = z.strictObject({ code: z.string(), opensOn: day, closesOn: day, open: z.boolean() });
const clubLabel = z.strictObject({ clubId: id, name: z.string(), shortName: z.string(), colours });
const reason = z.enum([...TERMS_REASONS, 'completed', 'withdrawn']);
/** Compra ou venda definitiva, à vista. Salário e prazo oferecidos ao atleta são nulos para o vendedor. */
export const Negotiation = z.strictObject({
  id, version: z.int().positive(), role: z.enum(['buyer', 'seller']), player: z.strictObject({ id, name: z.string(), position: z.string(), age: z.int(), birthDate: day }), counterpart: clubLabel,
  state: z.enum(['open', 'completed', 'rejected', 'withdrawn', 'expired', 'cancelled']), awaiting: z.enum(['buyer', 'seller']).nullable(),
  feeCents: cents, wageCentsMonth: cents.nullable(), contractEndsOn: day.nullable(), category: z.string(),
  /** Parte da próxima venda do atleta que fica com o vendedor, em %. */
  sellOnPct: z.int(), /** Só sobre o lucro da revenda. */ sellOnProfit: z.boolean(),
  openedOn: day, expiresOn: day, closedOn: day.nullable(), closeReason: reason.nullable(),
  /** O vendedor não ouve propostas novas do comprador até este dia. */
  blockedUntil: day.nullable(),
  keepTalkingFeeCents: cents.nullable(),
  replyBy: z.string().nullable(),
  /** Clubes acertados, falta o contrato com o atleta: rodada de 1 a 3. ask (o que ele pede agora) e signed (o que foi pago) só para quem compra. */
  talk: z.strictObject({
    round: z.int(), agentPct: z.number(),
    /** O que o atleta ganhava quando a conversa começou; só quem compra vê. */
    currentWageCentsMonth: cents.nullable(),
    /** Outros clubes que o procuraram: encarecem salário e luvas. Só quem compra vê. */
    rivals: z.int(),
    ask: z.strictObject({ wageCentsMonth: cents, seasons: z.int(), signingCents: cents }).nullable(),
    /** O pedido que o empresário trocou na última rodada: só quem compra vê. */
    previousAsk: z.strictObject({ wageCentsMonth: cents, contractUntil: day, contractUntilNow: day }).nullable(),
    signed: z.strictObject({ signingCents: cents, agentCents: cents }).nullable(),
  }).nullable(),
  /** Presente quando o preço é parcelado ou tem bônus por jogos. Quem propõe escolhe; a contraproposta muda só o valor. */
  plan: z.strictObject({ installments: z.int(), bonusCents: z.string(), bonusGames: z.int() }).nullable(),
  /** O clube do computador respondeu depois, e não na hora: vale avisar quem volta. */
  answeredLater: z.boolean(),
  // Só em conversa aberta entre duas pessoas: o que o atleta diria hoje ao comprador (como em getTransferTargets). O que o empresário deve pedir só o comprador vê.
  athlete: z.strictObject({ interest: z.enum(['likely', 'unlikely', 'no']), why: z.enum(['ambition', 'club_level', 'synthetic_pitch', 'money']).nullable(), wageCentsMonth: cents.nullable() }).nullable(),
  // Na recusa do empresário, wageCentsMonth é o último pedido dele.
  history: z.array(z.strictObject({
    day, side: z.enum(['buyer', 'seller', 'player', 'system']), kind: z.enum(['offer', 'counter', 'accept', 'reject', 'withdraw', 'expire', 'cancel']),
    feeCents: cents, sellOnPct: z.int(), sellOnProfit: z.boolean(), wageCentsMonth: cents.nullable(), reason: reason.nullable(),
  })),
});
export const TransfersQuery = z.strictObject({ state: z.enum(['open', 'closed']).optional(), cursor: id.optional(), limit });
/** window: a janela em curso ou a próxima; nula se o universo não tem mercado. */
const clause = z.strictObject({ playerId: id, player: z.string(), /** O outro clube da cláusula. */ club: z.string(), pct: z.int(), profit: z.boolean(), since: day });
export const Transfers = z.strictObject({
  currentDay: day, window: window.nullable(), canNegotiate: z.boolean(), negotiations: z.array(Negotiation), nextCursor: z.string().nullable(),
  /** Percentuais de revenda a receber e a pagar, e o que já passou por eles e pela solidariedade ao formador. */
  rights: z.strictObject({
    /** Propostas de fatia entre pessoas esperando resposta. action é vista por quem propôs. */
    offers: z.array(z.strictObject({ id, playerId: id, player: z.string(), received: z.boolean(), club: z.string(), action: z.enum(['sell', 'buy_back', 'buy', 'sell_back']), pct: z.int(), priceCents: cents,
      /** Para decidir: idade, faixa de nível dos observadores de quem pergunta e quanto a fatia vale. Nulos: atleta sem contrato. */
      age: z.int().nullable(), level: z.strictObject({ low: z.int(), high: z.int() }).nullable(), worthCents: cents.nullable() })),
    receivable: z.array(clause), payable: z.array(clause),
    /** Parcelas (com o dia) e bônus (com os jogos que faltam) ainda não pagos. received: é o clube que recebe. */
    owed: z.array(z.strictObject({ playerId: id, player: z.string(), club: z.string(), amountCents: cents, received: z.boolean(), dueOn: day.nullable(), games: z.int().nullable(), played: z.int() })),
    paid: z.array(z.strictObject({ day, kind: z.enum(['sell_on', 'solidarity']), playerId: id, player: z.string(), club: z.string(), amountCents: cents, received: z.boolean() })),
  }),
});
const price = z.string().regex(/^[1-9][0-9]{0,14}$/);
const seasons = z.int().min(1).max(MARKET.maxSeasons);
/** seasons: anos civis de contrato, contando o atual; no máximo três para menor de 18. */
const sellOnPct = z.int().min(0).max(50);
export const NewTransfer = z.strictObject({ playerId: id, feeCents: price, wageCentsMonth: price, sellOnPct: sellOnPct.optional(), sellOnProfit: z.boolean().optional(), seasons, category: z.enum(CATEGORIES).default('men_first'),
  installments: z.int().min(1).max(3).optional(), bonusCents: price.optional(), bonusGames: z.int().min(1).max(100).optional() });
/** version: a última lida. O vendedor contrapropõe só o preço; retirar a proposta é só do comprador. */
export const TransferAnswer = z.discriminatedUnion('action', [
  // block: só quem vende, ao recusar, para deixar de ouvir o comprador por um tempo.
  z.strictObject({ version: z.int().positive(), action: z.enum(['accept', 'reject', 'withdraw']), block: z.boolean().optional() }),
  z.strictObject({ version: z.int().positive(), action: z.literal('counter'), feeCents: price, wageCentsMonth: price.optional(), seasons: seasons.optional(), sellOnPct: sellOnPct.optional(), sellOnProfit: z.boolean().optional() }),
  // Com os clubes acertados: a oferta de contrato ao atleta e ao empresário.
  z.strictObject({ version: z.int().positive(), action: z.literal('terms'), wageCentsMonth: price, seasons, signingCents: z.string().regex(/^(0|[1-9][0-9]{0,15})$/) }),
]);
const stakeAction = z.enum(['sell', 'buy_back', 'buy', 'sell_back']);
export const Stakes = z.strictObject({
  window: window.nullable(), canNegotiate: z.boolean(),
  /** Vazio fora da janela. Com refusal, não dá para fechar. */
  options: z.array(z.strictObject({ action: stakeAction, pct: z.int(), priceCents: cents, club: z.string().nullable(), refusal: z.enum(['not_for_sale', 'no_buyer', 'no_cash', 'done_this_season', 'limit']).nullable(),
    /** De onde vem: o perfil do clube (nulo: de uma pessoa) e se é do mesmo país. */
    source: z.strictObject({ profile: z.enum(PROFILES).nullable(), sameCountry: z.boolean() }).nullable(),
    /** Presente quando o outro clube é de uma pessoa: vira proposta, com preço neste intervalo. */
    propose: z.strictObject({ minCents: cents, maxCents: cents }).nullable() })),
});
export const NewStake = z.strictObject({ action: stakeAction, pct: z.int().min(1).max(50), priceCents: price, club: z.string() });
export const StakeDone = z.strictObject({ ok: z.literal(true), proposed: z.boolean() });
export const StakeAnswer = z.strictObject({ action: z.enum(['accept', 'reject', 'withdraw']) });
const small = z.string().regex(/^[1-9][0-9]?$/).transform(Number);
const ceiling = price.transform(Number);
/** maxFeeCents compara com guideFeeCents, a régua de mercado que a lista mostra: o dono pode pedir mais. maxWageCentsMonth compara com guideWageCentsMonth. */
export const TargetsQuery = z.strictObject({
  position: z.enum(POSITIONS).optional(), name: z.string().trim().min(3).max(60).optional(), club: id.optional(), country: id.optional(), minAge: small.optional(), maxAge: small.optional(), minLevel: small.optional(), maxFeeCents: ceiling.optional(), maxWageCentsMonth: ceiling.optional(), limit,
  /** Ordem sobre a lista inteira. Sem sort: primeiro quem viria e cabe na folha, do melhor ao pior. level: meio da faixa; value: guideFeeCents; wage: guideWageCentsMonth.
   * direction sem valor: level e value do maior para o menor, wage e age do menor para o maior. Ao trocar a ordem, começar sem cursor. */
  sort: z.enum(['level', 'value', 'wage', 'age']).optional(), direction: z.enum(['asc', 'desc']).optional(),
  cursor: z.string().regex(/^([01]_[1-9][0-9]{0,2}|s_[0-9]{1,17})_[1-9][0-9]{0,17}$/).optional(),
});
/** level: faixa estimada pelos observadores do clube que pergunta, nunca o valor real. guideFeeCents: régua de mercado, não o pedido do dono.
 * guideWageCentsMonth: perto de quanto o empresário deve começar pedindo. O mínimo que o atleta aceita não é informado. interest: likely viria; unlikely acha o clube pequeno e só vem
 * por esse salário bem acima do comum; no pede mais do que se pode oferecer neste mundo. fitsPayroll: esse salário cabe na folha do clube.
 * Ordem: primeiro quem viria e cabe na folha; em cada parte, do melhor ao pior. */
/** Público, como em getPlayer. year: jogos por clube no ano do calendário até hoje, em todas as competições. */
const profile = { secondaryPositions: z.array(z.string()), preferredFoot: z.enum(['left', 'right', 'both']), heightCm: z.int(), year: z.strictObject({ matches: count, goals: count, assists: count }) };
export const Targets = z.strictObject({
  currentDay: day, window: window.nullable(),
  players: z.array(z.strictObject({
    id, name: z.string(), birthDate: day, age: z.int(), position: z.string(), countryId: id, category: z.string(), club: z.strictObject({ id, name: z.string(), shortName: z.string(), colours }),
    level: z.strictObject({ low: rating, high: rating }), guideFeeCents: cents, guideWageCentsMonth: cents, interest: z.enum(['likely', 'unlikely', 'no']), why: z.enum(['ambition', 'club_level', 'synthetic_pitch', 'money']).nullable(), fitsPayroll: z.boolean(),
    // Multa rescisória: pagando à vista, o clube do computador não pode recusar. Nula em clube de pessoa.
    releaseClauseCents: cents.nullable(),
    /** offer: está em fim de contrato e dá para propor pré-contrato agora; waiting: já pensa em uma proposta deste clube. */
    preContract: z.enum(['offer', 'waiting']).nullable(),
    /** O clube dele não ouve propostas suas até este dia. */
    blockedUntil: day.nullable(),
    /** À venda: um clube da IA que quer sair (dois critérios, um por clube) ou um clube de pessoa que pôs à venda. Sem motivo nem pedida menor ainda. */
    listed: z.boolean(),
    /** Por que está à venda: ambição e pouco jogo (clube da IA), ou a própria pessoa pôs à venda. */
    listedWhy: z.enum(['ambition', 'minutes', 'sale']).nullable(),
    ...profile,
  })),
  nextCursor: z.string().nullable(),
});

const category = z.enum(CATEGORIES);
const athlete = z.strictObject({ id, name: z.string(), position: z.string(), age: z.int() });
/** Contratos que valem a partir de amanhã. severanceCents: quanto custa dispensar hoje; nulo para quem ainda não começou. wagesLimitCentsMonth: folha até a qual cabe salário novo. wagesLimitBeforeRelegationCentsMonth: preenchido só quando a queda de divisão baixou o teto, com o teto que valeria sem ela. */
/** will: o que o atleta do profissional diria hoje a uma renovação, com willReason; gone já assinou com nextClub para o ano que vem. suitors: clubes cuja proposta ele estuda. */
export const ClubContracts = z.strictObject({
  currentDay: day, canManage: z.boolean(), teamId: id.nullable(), wagesCentsMonth: cents, wagesLimitCentsMonth: cents, debtAgreement: z.boolean(), wagesLimitBeforeRelegationCentsMonth: cents.nullable(),
  contracts: z.array(z.strictObject({
    contractId: id, player: athlete, category: category.nullable(), startsOn: day, endsOn: day, wageCentsMonth: cents, endsThisSeason: z.boolean(), injured: z.boolean(),
    severanceCents: cents.nullable(), offersLeft: z.int().min(0),
    /** O menor salário mensal que ele assinaria hoje numa renovação, e por quantas temporadas (contando a atual). Nulo: não renova. Não gasta proposta. */
    renewal: z.strictObject({ wageCentsMonth: cents, seasons: z.int().min(2) }).nullable(),
    will: z.enum(['stays', 'hesitant', 'refuses', 'gone']).nullable(), willReason: z.enum(['ambition', 'unhappy', 'outside_offer']).nullable(),
    suitors: z.array(z.strictObject({ clubId: id, name: z.string(), decidesOn: day })), listed: z.boolean(), starter: z.boolean(), gripes: z.array(z.enum(['bigger', 'bench', 'results', 'wage', 'unhappy', 'continental', 'promise'])),
    /** Reforço prometido a ele: can, o dono pode prometer agora. canPromisePlace: pode prometer lugar no time. */
    reinforcement: z.enum(['can', 'waiting', 'done', 'broken']).nullable(), canPromisePlace: z.boolean(),
    /** Dá para prometer vaga, mas com escalação automática a promessa tende a não se cumprir: a tela avisa. */
    placeHard: z.boolean(), listedOn: day.nullable(), keepWageCentsMonth: cents.nullable(), nextClub: z.strictObject({ clubId: id, name: z.string() }).nullable(),
    // Dono do atleta, se ele está aqui emprestado: quem o recebe não renova, dispensa, muda de equipe nem empresta.
    loanedFrom: z.strictObject({ id, name: z.string(), shortName: z.string(), colours }).nullable(),
  })),
});
/** O que a virada faria com o elenco de hoje. Quem não aparece em players segue como está. missing: quantos atletas o jogo ainda traria para a equipe poder jogar. */
export const SeasonPreview = z.strictObject({
  currentDay: day, turnsOn: day, canManage: z.boolean(),
  players: z.array(z.strictObject({
    player: athlete, category, outcome: z.enum(['renewed', 'not_renewed', 'released', 'promoted']),
    reason: z.enum(['level', 'potential', 'position_need', 'payroll', 'squad_full', 'squad_limit', 'age_limit', 'minimum_squad', 'no_human_decision', 'player_choice']),
    toCategory: category.nullable(), contract: z.strictObject({ endsOn: day, wageCentsMonth: cents }).nullable(), mayRetire: z.boolean(),
  })),
  teams: z.array(z.strictObject({ category, size: count, goalkeepers: count, minimum: count, maximum: count, missing: count })),
});
/** contractId: o contrato que a pessoa leu; se mudou, version_conflict. Repetir o pedido devolve a mesma resposta. */
export const Renewal = z.strictObject({ contractId: id, wageCentsMonth: price, seasons });
export const NewSigning = z.strictObject({ playerId: id, wageCentsMonth: price, seasons, category: category.default('men_first') });
/** Recusa também é 200: asks é o que o atleta assinaria hoje, nulo se por ora nada. */
export const OfferResult = z.strictObject({
  playerId: id, kind: z.enum(['renewal', 'free_agent']), outcome: z.enum(['accepted', 'refused']), reason: z.enum(['wage', 'length', 'club_level', 'long_contract', 'ambition', 'unhappy', 'outside_offer']).nullable(),
  category: z.string(), wageCentsMonth: cents, contractEndsOn: day, asks: z.strictObject({ wageCentsMonth: cents, seasons: z.int(), contractEndsOn: day }).nullable(),
  contractId: id.nullable(), offersLeft: z.int().min(0), replayed: z.boolean(),
  /** Na renovação recusada: todos os motivos reais, do mais pesado ao mais leve. Vazio nas outras respostas. */
  reasons: z.array(z.enum(['ambition', 'wage', 'minutes'])),
  /** O que mudaria a recusa: o salário mínimo (asks), contrato mais curto (ambição), promessa de titular e promessa de aumento (as que o jogo já faz). */
  levers: z.array(z.enum(['wage', 'shorter_contract', 'place_promise', 'raise_promise'])),
});
/** severanceCents: a multa que a pessoa viu e aceitou. Se hoje for maior, version_conflict com severance:<centavos>. */
export const NewRelease = z.strictObject({ contractId: id, severanceCents: price });
export const ReleaseResult = z.strictObject({ playerId: id, contractId: id, releasedOn: day, severanceCents: cents, injured: z.boolean(), replayed: z.boolean() });
/** fromTeamId: a equipe em que a pessoa o viu. */
export const NewMove = z.strictObject({ fromTeamId: id, toTeamId: id });
/** inSavedLineup: ele está na escalação salva da equipe de onde saiu, que precisa ser refeita. */
export const MoveResult = z.strictObject({ playerId: id, teamId: id, category: z.string(), startsOn: day, inSavedLineup: z.boolean(), replayed: z.boolean() });
/** maxWageCentsMonth compara com guideWageCentsMonth: o atleta pode pedir mais. */
export const FreeAgentsQuery = TargetsQuery.omit({ country: true, maxFeeCents: true, name: true, club: true }).extend({
  position: z.enum(POSITIONS),
  /** Como em TargetsQuery, sem value: livre não tem transferência. */
  sort: z.enum(['level', 'wage', 'age']).optional(),
  cursor: z.string().regex(/^([1-9][0-9]{0,2}|s_[0-9]{1,17})_[1-9][0-9]{0,17}$/).optional(),
});
/** level: faixa estimada pelos observadores do clube, nunca o valor real. guideWageCentsMonth: quanto o clube costuma pagar no profissional por esse nível, não o pedido do atleta. */
export const FreeAgents = z.strictObject({
  currentDay: day, window: window.nullable(), canSign: z.boolean(),
  players: z.array(z.strictObject({ id, name: z.string(), birthDate: day, age: z.int(), position: z.string(), countryId: id, level: z.strictObject({ low: rating, high: rating }), signableNow: z.boolean(), guideWageCentsMonth: cents, interest: z.enum(['likely', 'unlikely', 'no']), why: z.enum(['ambition', 'club_level', 'synthetic_pitch', 'money']).nullable(), askWageCentsMonth: cents.nullable(), ...profile })),
  nextCursor: z.string().nullable(),
});

const seeking = z.strictObject({ opensOn: day, closesOn: day, open: z.boolean() });
/** seasons conta só as temporadas no clube novo, a partir de 1º de janeiro. */
export const NewListing = z.strictObject({ playerId: id, listed: z.boolean() });
/** listed: à venda; os clubes da IA passam a procurar o atleta. */
export const Listing = z.strictObject({ playerId: id, listed: z.boolean() });
export const NewWatchPlayer = z.strictObject({ playerId: id });
/** Atletas que o clube acompanha. levelLow/levelHigh: a faixa que o clube lê, com o erro do observador. changes: do mais novo ao mais antigo, até 10. guideFeeCents: a régua do próprio clube. offer não diz quem nem quanto. */
export const Watchlist = z.strictObject({
  currentDay: day, most: z.int(),
  items: z.array(z.strictObject({
    player: z.strictObject({ id, name: z.string(), position: z.string(), age: z.int(), birthDate: day }), addedOn: day, club: clubLabel.nullable(),
    listed: z.boolean(), contractUntil: day.nullable(), guideFeeCents: cents.nullable(),
    // Faixa de nível que este clube lê do atleta; nula sem clube de mercado.
    levelLow: rating.nullable(), levelHigh: rating.nullable(),
    changes: z.array(z.strictObject({ day, kind: z.enum(['listed', 'last_year', 'offer', 'price', 'long_injury']), fromCents: cents.optional(), toCents: cents.optional() })),
  })),
});
export const NewPreContract = z.strictObject({ playerId: id, wageCentsMonth: price, seasons });
/** listening: gostou e decide em decidesOn; até lá o clube dele pode renovar. Recusa também é 200: asks é o que ele ouviria, nulo quando salário nenhum o convence. */
export const PreContractAnswer = z.strictObject({
  playerId: id, outcome: z.enum(['listening', 'refused']), reason: z.enum(['wage', 'length', 'club_level', 'synthetic_pitch', 'ambition']).nullable(), decidesOn: day.nullable(), wageCentsMonth: cents, contractEndsOn: day,
  asks: z.strictObject({ wageCentsMonth: cents, seasons: z.int(), contractEndsOn: day }).nullable(), offersLeft: z.int().min(0), replayed: z.boolean(),
});
export const PreContractTargetsQuery = TargetsQuery.omit({ country: true, maxFeeCents: true, name: true, club: true, sort: true, direction: true }).extend({
  position: z.enum(POSITIONS), cursor: z.string().regex(/^[01]_[1-9][0-9]{0,2}_[1-9][0-9]{0,17}$/).optional(),
});
/** Quem está nos últimos seis meses de contrato com outro clube. Vazio fora de period. Os campos valem como em Targets. */
export const PreContractTargets = z.strictObject({
  currentDay: day, period: seeking, canSign: z.boolean(),
  players: z.array(z.strictObject({
    id, name: z.string(), age: z.int(), position: z.string(), countryId: id, club: z.strictObject({ id, name: z.string(), shortName: z.string(), colours }), level: z.strictObject({ low: rating, high: rating }),
    guideWageCentsMonth: cents, interest: z.enum(['likely', 'unlikely', 'no']), why: z.enum(['ambition', 'club_level', 'synthetic_pitch', 'money']).nullable(), fitsPayroll: z.boolean(), ...profile,
  })),
  nextCursor: z.string().nullable(),
});
/** in: vem para este clube; out: sai dele. day: quando ele decide ou quando assinou. declined: não aceitou a proposta deste clube nos últimos 14 dias. Salário e prazo só de quem vem. */
export const PreContracts = z.strictObject({
  currentDay: day, period: seeking, startsOn: day,
  deals: z.array(z.strictObject({
    player: athlete, club: z.strictObject({ id, name: z.string(), shortName: z.string(), colours }), direction: z.enum(['in', 'out']), state: z.enum(['deciding', 'signed', 'declined']), day,
    /** Por que não aceitou: assinou com outro, renovou, faltou vaga ou folha aqui, o clube dele é maior, ou preferiu ficar. */
    why: z.enum(['other_club', 'renewed', 'no_room', 'smaller', 'stays']).nullable(),
    wageCentsMonth: cents.nullable(), contractEndsOn: day.nullable(),
  })),
});

/** minImportance: 1 traz tudo, 3 só o principal. Sem locale, vale o idioma do perfil. */
export const NewsQuery = z.strictObject({ locale: z.enum(LOCALES).optional(), minImportance: z.string().regex(/^[1-3]$/).default('1').transform(Number), cursor: id.optional(), limit });
/**
 * Da mais nova para a mais antiga. code e params são o fato; headline e body, o texto montado com eles no idioma de locale. Códigos novos podem aparecer.
 * clubId: de quem é a notícia; em transfer, o clube que contratou. Os nomes são os do dia.
 */
export const News = z.strictObject({
  locale: z.enum(LOCALES),
  news: z.array(z.strictObject({
    id, day, code: z.string(), importance: z.int().min(1).max(3), category: z.string(), headline: z.string(), body: z.string(), params: z.record(z.string(), z.union([z.string(), z.int()])),
    clubId: id, otherClubId: id.nullable(), playerId: id.nullable(), editionId: id.nullable(), matchId: id.nullable(),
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
  worlds: z.array(z.strictObject({ universeId: id, name: text, day: text, paused: z.boolean(), lateSeconds: z.number(), failures: n, lastError: text.nullable() })),
  /** Nulo: nunca conferida. problems vale para checkedAt; error, para a tentativa mais nova. */
  integrity: z.strictObject({ checkedAt: when.nullable(), ageHours: z.number().nullable(), error: text.nullable(), problems: z.array(z.strictObject({ check: text, count: n, first: text })) }).nullable(),
});
/** Investigação de uma partida, com a prancheta dos dois lados. result: applied, o motivo da recusa, ou nulo antes do fim. */
export const Investigation = z.strictObject({
  match: z.strictObject({ matchId: id, status: text, competitive: z.boolean(), engineVersion: text.nullable(), rules: z.int(), hash: text.nullable(), completedAt: when.nullable() }),
  orders: z.array(z.strictObject({ side, seq: n, userId: id.nullable(), tick, type: text, a: z.int(), b: z.int(), at: when, undone: z.boolean(), result: text.nullable() })),
  failures: z.array(z.strictObject({ server: text, phase: text, tick: tick.nullable(), message: text, at: when })),
  rollbacks: z.array(z.strictObject({ fromTick: tick, toTick: tick, reason: text, note: text, actorUserId: id, at: when })),
  control: z.array(z.strictObject({ side, tick, control: text, at: when })),
});
/** Mundo pedido por um operador. clubs é o que a escolha soma sozinha; juntas podem somar menos, porque há clube em mais de uma. */
export const RequestedWorld = z.strictObject({
  name: text, leagues: z.array(text), dayMinutes: z.int().nullable(), status: z.enum(['creating', 'created', 'failed']), requestedAt: when, universeId: id.nullable(), error: text.nullable(),
});
export const WorldRequests = z.strictObject({
  defaultClubs: n, options: z.array(z.strictObject({ code: text, clubs: n, adds: z.array(z.enum(['league', 'first', 'second', 'third', 'cup', 'continental'])) })), latest: RequestedWorld.nullable(),
});
/** dayMinutes: minutos reais de cada dia do mundo; nulo, ele nasce parado. */
export const NewWorld = z.strictObject({ name: z.string().trim().min(3).max(40), leagues: z.array(z.string().max(10)).max(100), dayMinutes: z.int().min(30).max(1440).nullable() });
/** Mundos de pessoas. readyUntil: até que dia o membro já deixou o mundo andar; o mundo anda quando todos os donos de clube deixaram. */
const World = z.strictObject({
  universeId: id, name: text, mode: z.enum(['solo', 'shared']), currentDay: day, host: z.boolean(), /** Só para quem criou: o dia não está fechando (stalled), ou fechou há pouco sem uma decisão da IA (skipped). */ trouble: z.enum(['stalled', 'skipped']).nullable(), /** Com stalled: a parte do dia que não fecha. */ stalledOn: z.enum(['games', 'money', 'unrest', 'loans', 'news', 'other']).nullable(), maxMembers: n, /** Nulo: anda quando as pessoas mandam. */ dayMinutes: z.number().nullable(), paused: z.boolean(), goingTo: day.nullable(), /** Jogo sem clube de gente sai por um cálculo curto. */ summaryMatches: z.boolean(),
  /** Em mundo que anda quando as pessoas mandam: quantos minutos se espera por quem não responde, contados do primeiro pronto, e a hora em que o mundo segue sem quem falta. */ waitMinutes: n, movesAt: when.nullable(),
  members: z.array(z.strictObject({ userId: id, handle: text, host: z.boolean(), you: z.boolean(), status: z.enum(['online', 'busy', 'in_match', 'offline']), club: z.strictObject({ id, name: text, owner: z.boolean() }).nullable(), readyUntil: day.nullable(), /** Deixou o prazo vencer, ou o anfitrião a marcou: o mundo não espera por essa pessoa até ela responder. */ absent: z.boolean(), /** Pediu mais tempo antes do pronto: o prazo do dia recomeça a partir daí, até o teto. */ askedWait: z.boolean(), /** Só para o anfitrião, de outra pessoa. */ lastSeenAt: when.nullable(),
    /** De outra pessoa: o jogo do clube dela que está no ar, ou o último acabado. Sem placar enquanto está no ar e nada foi fechado. */
    match: z.strictObject({ id, home: text, away: text, live: z.boolean(), homeScore: n.nullable(), awayScore: n.nullable(), /** Só no ar: estimativa de quanto falta. */ minutesLeft: n.nullable() }).nullable() })),
  /** A partida ao vivo do clube da pessoa, agora. */ liveMatchId: id.nullable(),
  /** O que surgiu para o clube da pessoa desde o último avanço, que para quando surge algo assim. Nulo: nada a contar, ou o mundo está andando. */
  arrived: z.strictObject({ since: day, /** Voltou de uma ausência: fica até a pessoa dizer que leu. */ unread: z.boolean(), /** Só para quem ficou fora: o que mudou no clube além do que está na lista. */ away: z.strictObject({ position: z.strictObject({ competition: text, /** Nulo: a liga não tinha começado. */ before: n.nullable(), now: n }).nullable(), /** Só para o dono do clube. */ cash: z.strictObject({ /** Positivo: o caixa subiu no período. */ netCents: cents, /** Para onde foi a maior parte do que saiu. */ top: z.strictObject({ account: z.enum(OUTGOINGS), cents }).nullable(), /** Para onde foi a maior parte do que entrou (cota, patrocínio, bilheteria…). */ inTop: z.strictObject({ account: z.enum(INFLOWS), cents }).nullable() }).nullable(), returned: z.array(z.strictObject({ id, name: text })) }).nullable(), /** Os jogos contados desde então, mesmo os que não entram na lista. */ record: z.strictObject({ won: n, drew: n, lost: n }), items: z.array(z.strictObject({ kind: z.enum([...HAPPENINGS, 'sold']), day, /** Pedido de empréstimo: até quando o clube responde. */ expiresOn: day.nullable(), player: z.strictObject({ id, name: text }).nullable(), /** Só no placar de quem ficou fora. */ match: z.strictObject({ id, home: text, away: text, homeScore: n, awayScore: n, outcome: z.enum(['won', 'drew', 'lost']), /** Nulo: amistoso. */ competition: text.nullable() }).nullable(), /** Só na venda fechada. */ feeCents: cents.nullable(), /** Em lesão: ainda não voltou. */ out: z.boolean(), /** Em lesão: previsão de volta de quem está fora. Nulo: já voltou ou passou da previsão. */ back: z.strictObject({ from: day, to: day }).nullable() })) }).nullable(),
  /** Só para o anfitrião de mundo com amigos. Nulo: ninguém entra. */ invite: z.strictObject({ code: text, expiresAt: when }).nullable(),
  /** Jogo da equipe principal do clube da pessoa: hoje, ainda por jogar, e o próximo depois de hoje. */ matchToday: z.boolean(), nextMatchOn: day.nullable(),
  /** Outras pessoas com assunto que parou o último avanço. */ stoppedFor: z.array(text),
  /** Quem saiu nos últimos dias. youHost: quem pergunta virou anfitrião por isso. */ departures: z.array(z.strictObject({ name: text, removed: z.boolean(), newHost: text.nullable(), youHost: z.boolean() })),
  /** Negociações em aberto do clube da pessoa: caem se ela sair. */ openDeals: n,
  /** Temporada do clube fechada: o primeiro dia da próxima. */ resumesOn: day.nullable(),
  /** O dia corrente está aberto: played de total jogos prontos; mine é o meu, assim que acaba. Tabela, lesões, cartões e dinheiro ainda são os de antes. locked: o dia está sendo calculado, e avançar de novo ou decidir no clube responde day_closing. */
  closing: z.strictObject({ locked: z.boolean(), played: n, total: n, mine: z.strictObject({ id, home: text, away: text, homeScore: n, awayScore: n, outcome: z.enum(['won', 'drew', 'lost']), competition: text.nullable() }).nullable() }).nullable(),
});
export const MyWorlds = z.strictObject({
  worlds: z.array(World), /** Mundos que a pessoa fechou e ainda pode reabrir. */ closed: z.array(z.strictObject({ universeId: id, name: z.string(), until: when })), latest: RequestedWorld.nullable(), limits: z.strictObject({ person: n, reached: z.enum(['person', 'week', 'server']).nullable() }),
  defaultClubs: n, options: WorldRequests.shape.options,
});
export const OwnWorld = NewWorld.extend({ mode: z.enum(['solo', 'shared']), /** Contando quem cria. Em mundo solo é sempre 1. */ maxMembers: z.int().min(1).max(20),
  /** Jogo sem clube de gente sai por um cálculo curto, fora do motor. */ summaryMatches: z.boolean().optional() })
  .refine((w) => (w.mode === 'solo') === (w.maxMembers === 1), { path: ['maxMembers'] });
export const WorldPatch = z.strictObject({ dayMinutes: z.int().min(30).max(1440).nullable().optional(), maxMembers: z.int().min(2).max(20).optional(), waitMinutes: z.int().min(5).max(10080).optional(), paused: z.boolean().optional(), summaryMatches: z.boolean().optional() });
/** day: mais um dia. match: até o dia do próximo jogo, e no dia de jogo ele é jogado antes. Nulo: parar. live falso: os jogos de hoje do clube saem na hora, sem partida ao vivo; com match, o mundo já segue até o próximo jogo. */
export const WorldReady = z.strictObject({ to: z.enum(['day', 'match', 'preseason']).nullable(), live: z.boolean().optional() });
/** Sem dismiss: a pessoa abriu o mundo. Com ele: já leu o que perdeu. */
export const WorldSeen = z.strictObject({ dismiss: z.boolean().optional() });
export const WorldInvite = z.strictObject({ universeId: id, name: text, host: text, members: n, maxMembers: n, currentDay: day, dayMinutes: z.number().nullable(), joined: z.boolean() });
/** O que quem abre um convite vê antes de entrar na conta: só o nome do mundo e de quem convida. */
export const WorldInviteCard = z.strictObject({ name: text, host: text });
const WorldParams = z.strictObject({ universeId: id }), CodeParams = z.strictObject({ code: z.string().min(1).max(20) });
export const AuditLog = z.strictObject({ entries: z.array(z.strictObject({ id, actorUserId: id.nullable(), action: text, target: text, detail: z.record(z.string(), z.unknown()), at: when })) });

const share = z.number().min(0).max(1), mood = z.number().min(-1).max(1);
/** load: auto deixa com a comissão, que alivia quem está cansado. focus nulo: o da equipe. */
const athleteTrainingShape = { load: z.enum(['auto', 'rest', 'light', 'normal', 'extra']), focus: z.enum(['balanced', 'physical', 'technical', 'tactical', 'goalkeeping']).nullable() };
const athleteTraining = z.strictObject(athleteTrainingShape);
/** drill: sem o campo, fica como está; nulo, para. */
export const NewAthleteTraining = z.strictObject({ ...athleteTrainingShape, drill: z.enum(DRILLS).nullable().optional() });
export const NewAssistant = z.strictObject({ on: z.boolean() });
export const NewSquadRole = z.strictObject({ role: z.enum(SQUAD_ROLES) });
export const NewTalk = z.strictObject({ topic: z.enum(TOPICS) });
/** Nulo: fica sem mentor. */
export const NewMentor = z.strictObject({ mentorId: id.nullable() });
export const NewMeeting = z.strictObject({ tone: z.enum(TONES) });
const meetingSaid = { tone: z.enum(TONES), reaction: z.enum(['good', 'neutral', 'bad']) };
export const NewCaptain = z.strictObject({ playerId: id });
const talkResult = { topic: z.enum(TOPICS), reaction: z.enum(['good', 'neutral', 'bad']), reason: z.enum(['fits', 'not_now', 'too_low', 'going_well', 'bad_day']) };
/** O que um jogo deixou em cada atleta. before: o retrato do dia do jogo; after: o do dia seguinte. Nulos em jogo de mais de um mês. */
const beforeAfter = z.strictObject({ before: z.number().nullable(), after: z.number().nullable() });
export const MatchReport = z.strictObject({
  teamId: id, fixtureId: id, day,
  players: z.array(z.strictObject({
    playerId: id, name: z.string(), position: z.string(), minutes: z.int().min(0), condition: beforeAfter, morale: beforeAfter,
    hurt: z.strictObject({ type: z.enum(['muscle_strain', 'bruise', 'ankle_sprain', 'tendon_overload', 'back_pain', 'knee_ligament', 'fracture', 'head_knock']), severity: z.enum(['mild', 'moderate', 'severe', 'long_term']), expectedFrom: day, expectedTo: day }).nullable(),
    // Dias, a contar do jogo, até a condição voltar a 90%; nulo se já está bem ou machucado. Depois do que já se sabe, é estimativa com treino padrão.
    daysToFit: z.int().min(1).nullable(),
  })),
});
/** O que mudou no elenco desde ontem, e por quê. Condição, moral e nota: antes é o retrato de ontem à noite. */
const change = z.strictObject({ before: z.number(), now: z.number() });
export const DayReport = z.strictObject({
  teamId: id, currentDay: day, since: day,
  // false: não há retrato de ontem (primeiro dia do mundo ou da equipe); vêm só o jogo e a evolução.
  compared: z.boolean(),
  // O próximo jogo, se for em até 3 dias, e quem está abaixo de 75% de condição para ele.
  next: z.strictObject({ day, opponent: z.string() }).nullable(), low: z.array(z.strictObject({ playerId: id, name: z.string(), condition: z.number() })),
  // O auxiliar ligado e o que ele decidiu para hoje: quem descansa, quem treina leve e quem voltou ao normal.
  assistant: z.strictObject({ on: z.boolean(), rest: z.array(z.strictObject({ playerId: id, name: z.string() })), light: z.array(z.strictObject({ playerId: id, name: z.string() })), back: z.array(z.strictObject({ playerId: id, name: z.string() })) }),
  // Suspensos para o próximo jogo: a escalação troca sozinha.
  suspended: z.array(z.strictObject({ playerId: id, name: z.string() })),
  // Quem o jogo tirou do descanso: volta a treinar hoje.
  rested: z.array(z.strictObject({ playerId: id, name: z.string(), days: z.int().min(1).nullable(), condition: z.strictObject({ before: z.number().nullable(), now: z.number().nullable() }) })),
  match: z.strictObject({ fixtureId: id, opponent: z.string(), home: z.boolean(), goalsFor: z.int().min(0), goalsAgainst: z.int().min(0) }).nullable(),
  players: z.array(z.strictObject({
    playerId: id, name: z.string(), position: z.string(), condition: change.nullable(),
    // why: quanto cada parte da moral mudou desde ontem, da que mais mexeu à que menos mexeu.
    morale: change.extend({ why: z.array(z.strictObject({ code: z.enum(['team', 'captain', 'minutes', 'role', 'talks', 'meeting', 'armband', 'unrest', 'row', 'family']), change: z.number() })) }).nullable(),
    injury: z.enum(['new', 'back']).nullable(),
    hurt: z.strictObject({ type: z.enum(['muscle_strain', 'bruise', 'ankle_sprain', 'tendon_overload', 'back_pain', 'knee_ligament', 'fracture', 'head_knock']), severity: z.enum(['mild', 'moderate', 'severe', 'long_term']), expectedFrom: day, expectedTo: day }).nullable(),
    // O último jogo, se foi ontem: condition e morale são as de quando entrou em campo.
    match: z.strictObject({ starter: z.boolean(), minutes: z.int().min(0), goals: z.int().min(0), assists: z.int().min(0), rating: z.number().nullable(), condition: z.number().nullable(), morale: z.number().nullable() }).nullable(),
    gained: z.array(z.strictObject({ attribute: z.string(), delta: z.int() })),
  })),
});
const attributeName = z.enum(['pace', 'acceleration', 'stamina', 'strength', 'passing', 'dribbling', 'finishing', 'tackling', 'positioning', 'goalkeeping', 'composure']);
const riskLevel = z.enum(['low', 'normal', 'high', 'very_high']);
// O que o treino dos sete dias antes leva para um jogo, em frações: sharpness, o ritmo de jogo (fôlego, força, técnica, velocidade); head, posicionamento e calma (foco tático);
// condition, quanto de condição a intensidade custou em relação a treinar em 50 (negativo: poupou), num atleta que não jogou na semana.
const trainingEffect = { sharpness: z.number(), head: z.number(), condition: z.number() };
const trainingPeriod = z.strictObject({
  // delta e level: hoje contra o que valia em from. progress, condição e risco: contra o retrato mais antigo do período (since); sem retrato, progress 0 e o resto nulo.
  from: day, since: day.nullable(), plans: z.array(z.strictObject({ weekStart: day, focus, intensity: pct })),
  matches: z.array(z.strictObject({ fixtureId: id, day, opponent: z.string(), ...trainingEffect })),
  // focus: o que mais semanas teve. focusImproved e focusDeclined: quantos andaram 0,1 ponto ou mais nos atributos que ele puxa. improved e declined: pelo nível geral.
  summary: z.strictObject({
    focus, players: z.int().min(0), improved: z.int().min(0), declined: z.int().min(0), focusImproved: z.int().min(0), focusDeclined: z.int().min(0),
    drilled: z.int().min(0), drillImproved: z.int().min(0), drillDeclined: z.int().min(0),
    // De quem recuou (focusDeclined), por quê: 30 anos ou mais, treino individual, pouco jogo, ou oscilação normal.
    declinedWhy: z.strictObject({ age: z.int().min(0), drill: z.int().min(0), bench: z.int().min(0), swing: z.int().min(0) }),
    attributes: z.array(z.strictObject({ attribute: attributeName, up: z.int().min(0), down: z.int().min(0) })),
  }),
  // Do que mais andou nos atributos do foco ao que mais caiu neles. minutes: em campo no período, que também puxam a evolução.
  players: z.array(z.strictObject({
    playerId: id, name: z.string(), position: z.string(), age: z.int(), changes: z.array(z.strictObject({ attribute: attributeName, delta: z.int(), progress: z.number() })),
    level: change.nullable(), condition: change.nullable(), risk: z.strictObject({ before: riskLevel, now: riskLevel }).nullable(), minutes: z.int().min(0),
    // O atributo do treino individual agora, se há um (falta e pênalti ficam de fora).
    drill: attributeName.nullable(),
  })),
});
/** O resultado do treino na última semana (week) e nos últimos 28 dias (month). Os atributos mudam às segundas-feiras. */
// ready: o que o treino daria a um jogo hoje.
export const TrainingResults = z.strictObject({ teamId: id, currentDay: day, ready: z.strictObject(trainingEffect), week: trainingPeriod, month: trainingPeriod });
/** O dia a dia de uma equipe. Datas nextOn e nextChangeOn nulas: pode hoje. canLead: papel, conversa e capitão; canTrain: plano individual. */
export const SquadLife = z.strictObject({
  ...teamRef, currentDay: day, canLead: z.boolean(), canTrain: z.boolean(),
  // O auxiliar cuida de descanso e carga desta equipe.
  assistant: z.boolean(),
  // Conversas que a equipe ainda pode ter até renewOn.
  talks: z.strictObject({ left: z.int().min(0), renewOn: day }),
  // chosen false: ninguém escolheu, e o grupo segue o mais indicado. O capitão segura parte da moral coletiva quando ela cai.
  // Reunião com o elenco todo. low: a equipe rende abaixo do esperado. nextOn nulo: pode hoje.
  meeting: z.strictObject({ low: z.boolean(), chance: z.strictObject({ support: share, demand: share }), last: z.strictObject({ on: day, ...meetingSaid }).nullable(), nextOn: day.nullable() }),
  captain: z.strictObject({ playerId: id, chosen: z.boolean(), leadership: share, nextChangeOn: day.nullable() }).nullable(),
  players: z.array(z.strictObject({
    playerId: id, name: z.string(), position: z.string(), age: z.int(), condition: share.nullable(), injured: z.boolean(),
    // Minutos dos últimos 7 e 28 dias e jogos dos últimos 14, por qualquer equipe.
    load: z.strictObject({ minutes7: z.int().min(0), minutes28: z.int().min(0), matches14: z.int().min(0) }),
    // Risco de se machucar se jogar, em relação a um atleta descansado. Nulo: já está fora.
    risk: z.strictObject({ level: z.enum(['low', 'normal', 'high', 'very_high']), reasons: z.array(z.enum(['tired', 'age', 'recent_return', 'history'])) }).nullable(),
    // O plano escolhido hoje só vale amanhã.
    training: z.strictObject({ today: athleteTraining, tomorrow: athleteTraining }),
    // O treino individual escolhido (vale a partir de amanhã): quanto valia quando começou e quanto vale hoje. drillOptions: os que servem para ele.
    drill: z.strictObject({ name: z.enum(DRILLS), since: day, before: z.int(), now: z.int(), toNext: z.number().min(0).max(1), weeks: z.int().min(1).nullable() }).nullable(),
    drillOptions: z.array(z.enum(DRILLS)),
    // promised: o que o clube combinou neste ano. sees: como ele se vê pelo lugar no elenco. Partes dos minutos, de 0 a 1, nos últimos jogos em que podia jogar.
    role: z.strictObject({
      promised: z.enum(SQUAD_ROLES).nullable(), since: day.nullable(), sees: z.enum(SQUAD_ROLES).nullable(), nextChangeOn: day.nullable(),
      // place: a promessa de vaga, quando há uma de titular: até quando, quantos jogos, quantos de titular, e como está.
      place: z.strictObject({ madeOn: day, until: day, games: z.int().min(0), starts: z.int().min(0), rate: share, state: z.enum(['waiting', 'kept', 'broken']), breach: share }).nullable(),
      expectedShare: share.nullable(), playedShare: share.nullable(), games: z.int().min(0),
    }),
    // reasons: as partes da moral, da maior para a menor; a soma pode passar um pouco do total, que tem limites.
    morale: mood.nullable(), reasons: z.array(z.strictObject({ code: z.enum(['team', 'captain', 'minutes', 'role', 'talks', 'meeting', 'armband', 'unrest', 'row', 'family']), effect: z.number() })), leadership: share.nullable(),
    // Garoto que subiu da base e ainda não rende tudo no profissional.
    /** Rende menos por enquanto. academy: subiu da base. signing: chegou de fora. */
    settling: z.strictObject({ since: day, kind: z.enum(['academy', 'signing']), percent: pct }).nullable(),
    // Último dia do contrato, quando faltam até 183 dias e ainda não há outro assinado. Emprestado ao clube não tem.
    contractEnding: day.nullable(),
    // Veterano que cuida dele: adapta-se mais depressa e aprende um pouco mais. canBeMentor: tem idade e liderança e está livre.
    mentor: z.strictObject({ playerId: id, name: z.string(), since: day }).nullable(),
    /** Até quando não dá para escolher outro mentor, mesmo depois de encerrar; nulo: já pode. */
    mentorChangeOn: day.nullable(), canHaveMentor: z.boolean(), canBeMentor: z.boolean(),
    // prefers: o assunto a que ele responde melhor, ficção do jogo; nulo até a primeira conversa.
    talk: z.strictObject({ last: z.strictObject({ on: day, ...talkResult }).nullable(), nextOn: day.nullable(), prefers: z.enum(TOPICS).nullable() }),
  })),
});
export const MeetingResult = z.strictObject({ ...meetingSaid, replayed: z.boolean(), squad: SquadLife });
export const TalkResult = z.strictObject({ playerId: id, ...talkResult, replayed: z.boolean(), squad: SquadLife });
/** growth da opção: multiplicador da evolução semanal da base. intake: pontos de nível somados à nova geração. scoutError: erro típico, em pontos, de quem avalia uma peneira. */
const investmentLevel = z.int().min(1).max(5);
const NextInvestment = z.strictObject({ level: investmentLevel, startsOn: day }).nullable();
const seasonPlayed = { matches: z.int().min(0), minutes: z.int().min(0) };
/**
 * A base do clube e os profissionais de até 21 anos. level: média para a posição. growth: quanto ela mudou em 90 dias; nula sem histórico.
 * season: no ano; first, só na equipe principal. lastDayInCategory: até quando a idade permite. advice: opinião da comissão, só para quem é da base.
 * ground: centro de treinamento da base; estimated diz que o número de campos é suposição do jogo; next, o que mais um campo daria, nulo no máximo.
 */
export const Academy = z.strictObject({
  /** A base que o clube sem ela pode abrir, com o custo por ano. closable: a base enxuta que se pode fechar. */
  offer: z.strictObject({ players: z.int(), wagesCentsYear: cents, runningCentsYear: cents, costCentsYear: cents, availableOn: day }).nullable(), closable: z.boolean(),
  /** Amistosos do sub-20 no ano, do ponto de vista do clube. score: [nossos, deles]; nulo até o fim do jogo. */
  friendlies: z.array(z.strictObject({ day, home: z.boolean(), opponent: z.string(), score: z.array(z.int().min(0)).length(2).nullable() })),
  currentDay: day, canMove: z.boolean(), canManage: z.boolean(), canInvest: z.boolean(), canScout: z.boolean(),
  investment: z.strictObject({ level: investmentLevel, next: NextInvestment, history: z.array(z.strictObject({ level: investmentLevel, startsOn: day })), ceilingMost: z.number(), options: z.array(z.strictObject({ level: investmentLevel, costCentsMonth: cents, growth: z.number(), intake: z.number(), scoutError: z.number(), ceilingPerYear: z.number() })) }),
  ground: z.strictObject({
    name: z.string().nullable(), city: z.string().nullable(), openedYear: z.int().nullable(), source: z.string().nullable(), estimated: z.boolean(), pitches: z.int().min(1), growth: z.number(),
    work: z.strictObject({ readyOn: day }).nullable(), next: z.strictObject({ growth: z.number(), costCents: cents, days: z.int() }).nullable(),
  }).nullable(),
  teams: z.array(z.strictObject({ teamId: id, category: z.enum(CATEGORIES), size: z.int(), minimum: z.int(), maximum: z.int(), level: z.number(), played: z.int() })),
  players: z.array(z.strictObject({
    player: z.strictObject({ id, name: z.string(), position: z.enum(POSITIONS), age: z.int(), birthDate: day }), teamId: id, category: z.enum(CATEGORIES), scoutedOn: day.nullable(), level: z.number(), growth: z.number().nullable(),
    estimate: z.strictObject({ low: rating, high: rating, confidence: z.number(), estimatedOn: day }).nullable(), season: z.strictObject({ ...seasonPlayed, first: z.strictObject(seasonPlayed) }),
    lastDayInCategory: day.nullable(), contractEndsOn: day.nullable(), condition: z.number().nullable(), injured: z.boolean(),
    advice: z.strictObject({ action: z.enum(ADVICE), reasons: z.array(z.enum(ADVICE_REASONS)) }).nullable(),
  })),
});
/** costCentsMonth: o custo que a pessoa leu para este nível. */
export const NewInvestment = z.strictObject({ level: investmentLevel, costCentsMonth: cents });
export const InvestmentResult = z.strictObject({ level: investmentLevel, next: NextInvestment, replayed: z.boolean() });
/** costCentsYear: o custo que a pessoa leu. */
export const NewAcademy = z.strictObject({ costCentsYear: cents });
export const AcademyChanged = z.strictObject({ open: z.boolean(), replayed: z.boolean() });
/** pitches: quantos campos prontos a pessoa viu; costCents: o preço que leu. */
export const NewPitch = z.strictObject({ pitches: z.int().min(1), costCents: cents });
export const PitchOrdered = z.strictObject({ readyOn: day, replayed: z.boolean() });
/** Garotos inventados, nunca pessoas reais. level e potential são o que os observadores enxergaram, e podem errar. playerId: nulo até assinar. */
const TryoutView = z.strictObject({
  id, heldOn: day, closesOn: day, focus: z.enum(TRYOUT_FOCUS), reach: z.enum(TRYOUT_REACH), costCents: cents, signsLeft: z.int().min(0),
  candidates: z.array(z.strictObject({
    number: z.int().positive(), name: z.string(), birthDate: day, age: z.int(), position: z.enum(POSITIONS), secondaryPositions: z.array(z.string()), preferredFoot: z.enum(['left', 'right', 'both']), heightCm: z.int(),
    level: z.strictObject({ low: rating, high: rating }), potential: z.strictObject({ low: rating, high: rating, confidence: z.number() }), wageCentsMonth: cents, playerId: id.nullable(),
  })),
});
/** nextOn: primeiro dia em que o clube pode fazer outra; se é hoje, já pode. */
export const Tryouts = z.strictObject({ currentDay: day, canScout: z.boolean(), costCents: cents, nextOn: day, tryouts: z.array(TryoutView),
  // Até onde procurar: costCents acima é o da regional, a usual.
  reaches: z.array(z.strictObject({ reach: z.enum(TRYOUT_REACH), costCents: cents, group: z.int().min(1) })),
});
export const NewTryout = z.strictObject({ focus: z.enum(TRYOUT_FOCUS), reach: z.enum(TRYOUT_REACH).optional(), costCents: cents });
export const TryoutResult = z.strictObject({ tryout: TryoutView, replayed: z.boolean() });
const familyItem = z.enum(FAMILY_ITEMS), familyReason = z.enum(['home', 'smaller_club', 'little_playing', 'current_club_care', 'rival']).nullable();
const familyOutcome = z.enum(['pending', 'accepted', 'refused', 'kept', 'lapsed']);
const familyKid = { player: athlete, levelLow: z.int(), levelHigh: z.int(), yearsToPay: z.int() };
/** packages: o que se pode dar à família e quanto custa por ano; o total é pago de uma vez até os 18, mais a indenização ao clube que formou. */
export const FamilyTargets = z.strictObject({
  currentDay: day, packages: z.array(z.strictObject({ item: familyItem, yearCostCents: cents })),
  targets: z.array(z.strictObject({ ...familyKid, club: z.strictObject({ id, name: z.string() }), compensationCents: cents, /** Outros clubes que já propuseram a este garoto neste ano. */ rivals: count })),
  own: z.array(z.strictObject({ ...familyKid, kept: z.array(familyItem) })),
  offers: z.array(z.strictObject({ player: athlete, from: z.strictObject({ id, name: z.string() }), to: z.strictObject({ id, name: z.string() }), received: z.boolean(), madeOn: day, decideOn: day, outcome: familyOutcome, reason: familyReason })),
});
export const NewWatch = z.strictObject({ costCents: cents });
export const Watching = z.strictObject({ watchingUntil: day, paidCents: cents, replayed: z.boolean() });
/** Observações de potencial do clube: próximo relatório e último, para o aviso no Início. */
export const StopWatch = z.strictObject({ stopped: z.boolean(), watchingUntil: day.nullable() });
export const PotentialWatches = z.strictObject({ watches: z.array(z.strictObject({ playerId: id, name: text, reportsDone: z.int().min(0), lastReportOn: day.nullable(), watchingUntil: day.nullable(), nextReportOn: day.nullable() })) });
export const NewFamilyOffer = z.strictObject({ items: z.array(familyItem).min(1), costCents: cents });
export const FamilyAnswer = z.strictObject({ outcome: familyOutcome, reason: familyReason, decideOn: day, paidCents: cents, replayed: z.boolean(), /** Outros clubes que já propuseram a este garoto nesta temporada. */ rivals: count });
export const CandidateSigned = z.strictObject({ playerId: id, startsOn: day, contractEndsOn: day, wageCentsMonth: cents, replayed: z.boolean() });

/** O atleta jogaria no profissional do outro clube até endsOn. blocked: por que hoje não dá, com o erro que o pedido daria. subsidyCents: a parte do dono no salário, paga de uma vez. */
const loanRole = z.enum(['starter', 'rotation', 'bench']), person = z.strictObject({ id, name: z.string(), position: z.enum(POSITIONS), age: z.int() }), namedClub = z.strictObject({ id, name: z.string(), shortName: z.string(), colours });
export const LoanOptions = z.strictObject({
  currentDay: day, canManage: z.boolean(), startsOn: day, endsOn: day, wageCentsMonth: cents, blocked: z.strictObject({ code: z.string(), fields: z.array(z.string()) }).nullable(),
  clubs: z.array(z.strictObject({ club: namedClub, reputation: z.int(), role: loanRole, hostPaysCentsMonth: cents, subsidyCents: cents })),
});
export const NewLoan = z.strictObject({ contractId: id, hostClubId: id, subsidyCents: cents });
const offered = z.strictObject({
  player: person, owner: namedClub, reputation: z.int(), level: z.strictObject({ low: z.number(), high: z.number() }), role: loanRole, ...profile,
  wageCentsMonth: cents, wePayCentsMonth: cents, theyPayCents: cents,
});
/** Quem os clubes da IA emprestariam hoje a este clube. Do caixa de quem recebe sai wageCentsMonth por mês, e é ele que entra na folha; theyPayCents entra de uma vez no dia do acordo. wePayCentsMonth: quanto o salário custa por mês, descontada essa parte. */
export const LoanMarket = z.strictObject({
  currentDay: day, canManage: z.boolean(), startsOn: day, endsOn: day, blocked: z.strictObject({ code: z.string(), fields: z.array(z.string()) }).nullable(),
  athletes: z.array(offered),
  // De clubes de outras pessoas: pedir é askLoan, e nada muda até o dono aceitar. asked: os seus pedidos à espera, os recusados e os vencidos (answerUntil antes de currentDay).
  askable: z.array(offered),
  asked: z.array(z.strictObject({ requestId: id, player: person, owner: namedClub, askedOn: day, answerUntil: day, declined: z.boolean() })),
});
export const Borrow = z.strictObject({ ownerClubId: id, theyPayCents: cents });
export const AskLoan = z.strictObject({ ownerClubId: id });
export const LoanAsked = z.strictObject({ requestId: id, answerUntil: day, replayed: z.boolean() });
export const Recall = z.strictObject({ loanId: id });
export const DeclineLoan = z.strictObject({ requestId: id });
export const LoanDeclined = z.strictObject({ requestId: id, replayed: z.boolean() });
export const LoanResult = z.strictObject({ loanId: id, playerId: id, hostClubId: id, role: loanRole, startsOn: day, endsOn: day, subsidyCents: cents, recalled: z.boolean(), replayed: z.boolean() });
/** recallFrom: primeiro dia em que o dono pode chamar de volta, se a janela estiver aberta. growth: quanto o nível mudou desde o acordo. */
const roomPlayer = { id, name: z.string(), position: z.string() };
/** O vestiário do profissional. causes: do que mais pesa ao que menos pesa. sidelinedUntil: o primeiro dia em que volta a poder jogar. fineCents: a multa que answerQuarrel espera. */
export const DressingRoom = z.strictObject({
  clubId: id, currentDay: day, canLead: z.boolean(), canManage: z.boolean(), sidelineDays: z.int(), exitDays: z.int(), promiseDays: z.int(),
  leaders: z.array(z.strictObject(roomPlayer)), players: z.array(z.strictObject({
    player: z.strictObject(roomPlayer), stage: z.enum(['calm', 'complains', 'wants_out']), causes: z.array(z.enum(['minutes', 'promise', 'offer', 'wage', 'ambition', 'exit', 'sidelined', 'raise', 'fined'])),
    exitPromisedUntil: day.nullable(), sidelinedUntil: day.nullable(), canSideline: z.boolean(),
    promisedUntil: day.nullable(), pledge: z.object({ until: day, games: z.number().int(), played: z.number().int(), left: z.number().int(), need: z.number().int() }).strict().nullable(), canPromise: z.boolean(), promiseGoal: z.object({ need: z.number().int(), games: z.number().int() }).strict().nullable(), brokeTrust: z.boolean(),
  })),
  outbursts: z.array(z.strictObject({ player: z.strictObject(roomPlayer), on: day, kind: z.enum(['slack', 'statement']), fineCents: cents.nullable(), fined: z.strictObject({ cents, worked: z.boolean() }).nullable() })),
  raises: z.array(z.strictObject({
    id, player: z.strictObject(roomPlayer), on: day, reason: z.enum(['valued', 'offer', 'loyal']), seasons: z.number().int(), wageCentsMonth: cents, currentCentsMonth: cents, answerUntil: day.nullable(), accepted: z.boolean().nullable(), offer: z.enum(['full', 'middle', 'longer', 'bonus']).nullable(),
    counters: z.array(z.strictObject({ kind: z.enum(['middle', 'longer', 'bonus']), wageCentsMonth: cents, bonusCents: cents.nullable(), seasons: n })),
  })),
  quarrels: z.array(z.strictObject({
    id, on: day, kind: z.enum(['teammates', 'coach']), answerUntil: day.nullable(), players: z.array(z.strictObject({ ...roomPlayer, fineCents: cents.nullable() })),
    ruling: z.strictObject({ on: day, kind: z.enum(['mediate', 'fine']), worked: z.boolean().nullable(), blamedId: id.nullable(), fineCents: cents.nullable() }).nullable(),
  })),
});
/** fineCents: a multa que a pessoa leu. */
export const NewOutburstFine = z.strictObject({ happenedOn: day, fineCents: cents });
/** Com fine, blamedId e fineCents são obrigatórios. */
/** counter: em vez de pagar o pedido, propõe outra coisa (com accept verdadeiro); o empresário aceita ou não na hora. */
export const NewRaiseAnswer = z.strictObject({ accept: z.boolean(), wageCentsMonth: cents, counter: z.enum(['middle', 'longer', 'bonus']).optional() });
export const NewRuling = z.strictObject({ kind: z.enum(['mediate', 'fine']), blamedId: id.optional(), fineCents: cents.optional() });
export const NewSideline = z.strictObject({ sidelined: z.boolean() });
export const ClubLoans = z.strictObject({
  currentDay: day, canManage: z.boolean(), window: window.nullable(),
  // Atletas que este clube recebeu por empréstimo nos últimos dias: é como quem pediu fica sabendo que o dono aceitou.
  // Pedidos a outra pessoa que acabaram sem empréstimo há poucos dias: recusados, ou vencidos sem resposta.
  refused: z.array(z.strictObject({ requestId: id, player: z.strictObject({ id, name: z.string() }), owner: namedClub, expired: z.boolean() })),
  arrivals: z.array(z.strictObject({ loanId: id, player: z.strictObject({ id, name: z.string() }), owner: namedClub, startsOn: day, endsOn: day })),
  // Pedidos de outros clubes, da IA ou de pessoas, que dá para aceitar hoje: aceitar é lendPlayer com contractId, host.id e subsidyCents daqui. answerUntil: último dia.
  requests: z.array(z.strictObject({
    requestId: id, contractId: id, player: person, category: z.enum(CATEGORIES), host: namedClub, reputation: z.int(), askedOn: day, answerUntil: day,
    role: loanRole, startsOn: day, endsOn: day, hostPaysCentsMonth: cents, subsidyCents: cents,
  })),
  loans: z.array(z.strictObject({
    loanId: id, player: person, host: namedClub, role: loanRole, category: z.enum(CATEGORIES), startsOn: day, endsOn: day, state: z.enum(['agreed', 'running', 'ended']), recalled: z.boolean(), recallFrom: day,
    wageCentsMonth: cents, subsidyCents: cents, matches: z.int().min(0), minutes: z.int().min(0), level: z.number(), growth: z.number(), injured: z.boolean(),
    // Boletim de cada mês no clube que o recebeu, do mais antigo ao atual (parcial). games: jogos do time; rating: nota média, nula sem nota.
    months: z.array(z.strictObject({ month: z.string(), games: z.int().min(0), matches: z.int().min(0), starts: z.int().min(0), minutes: z.int().min(0), rating: z.number().nullable(), level: z.number(), growth: z.number() })),
    // not_playing: nenhum minuto nos últimos 4 jogos do time; playing_little: menos de um quarto deles. Só com 3 jogos ou mais, e sem lesão.
    // not_improving: joga, mas depois de 180 dias fora, com até 23 anos, o nível não subiu.
    warning: z.enum(['not_playing', 'playing_little', 'not_improving']).nullable(),
    // Nulo quando já não há o que chamar de volta. forfeitCents: o que foi pago adiantado pelos dias que faltam e não volta.
    recall: z.strictObject({ blocked: z.strictObject({ code: z.string(), fields: z.array(z.string()) }).nullable(), forfeitCents: cents }).nullable(),
  })),
});

const none = z.strictObject({});
const InviteParams = z.strictObject({ inviteId: id });
const TeamParams = z.strictObject({ teamId: id });
const TeamPlayerParams = z.strictObject({ teamId: id, playerId: id });
const TeamFixtureParams = z.strictObject({ teamId: id, fixtureId: id });
const ClubParams = z.strictObject({ clubId: id });
const ClubPlayerParams = z.strictObject({ clubId: id, playerId: id });
/** Promessa de aumento: em 30, 60 ou 90 dias, sobre o pedido aberto. */
const NewRaisePromise = z.strictObject({ days: z.union([z.literal(30), z.literal(60), z.literal(90)]) });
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
  getPush: route('GET', '/v1/me/push', 200, none, null, PushKey),
  putPush: route('PUT', '/v1/me/push', 204, none, PushDevice, null),
  getClubPresence: route('GET', '/v1/clubs/{clubId}/presence', 200, ClubParams, null, ClubPresence),
  getMyClubs: route('GET', '/v1/me/clubs', 200, none, null, MyClubs),
  getClub: route('GET', '/v1/clubs/{clubId}', 200, ClubParams, null, Club),
  getSquad: route('GET', '/v1/teams/{teamId}/squad', 200, TeamParams, null, Squad),
  getClubFixtures: route('GET', '/v1/clubs/{clubId}/fixtures', 200, ClubParams, null, Fixtures, true, FixturesQuery),
  getClubFinance: route('GET', '/v1/clubs/{clubId}/finance', 200, ClubParams, null, Finance, true, FinanceQuery),
  getLineup: route('GET', '/v1/teams/{teamId}/lineup', 200, TeamParams, null, Lineup),
  getSuggestedLineup: route('GET', '/v1/teams/{teamId}/lineup/suggested', 200, TeamParams, null, SuggestedLineup),
  putMatchHelper: route('PUT', '/v1/teams/{teamId}/match-helper', 200, TeamParams, NewMatchHelper, Lineup),
  putLineup: route('PUT', '/v1/teams/{teamId}/lineup', 200, TeamParams, NewLineup, Lineup),
  getTraining: route('GET', '/v1/teams/{teamId}/training', 200, TeamParams, null, Training),
  putTraining: route('PUT', '/v1/teams/{teamId}/training', 200, TeamParams, NewTraining, Training),
  getTrainingResults: route('GET', '/v1/teams/{teamId}/training/results', 200, TeamParams, null, TrainingResults),
  getMatchReport: route('GET', '/v1/teams/{teamId}/match-report/{fixtureId}', 200, TeamFixtureParams, null, MatchReport),
  getSeasonReview: route('GET', '/v1/teams/{teamId}/season-review', 200, TeamParams, null, SeasonReview, true, SeasonReviewQuery),
  getDayReport: route('GET', '/v1/teams/{teamId}/day-report', 200, TeamParams, null, DayReport),
  getSquadLife: route('GET', '/v1/teams/{teamId}/squad-life', 200, TeamParams, null, SquadLife),
  putAthleteTraining: route('PUT', '/v1/teams/{teamId}/players/{playerId}/training', 200, TeamPlayerParams, NewAthleteTraining, SquadLife),
  putSquadRole: route('PUT', '/v1/teams/{teamId}/players/{playerId}/role', 200, TeamPlayerParams, NewSquadRole, SquadLife),
  holdSquadMeeting: route('POST', '/v1/teams/{teamId}/meetings', 200, TeamParams, NewMeeting, MeetingResult),
  talkToPlayer: route('POST', '/v1/teams/{teamId}/players/{playerId}/talks', 200, TeamPlayerParams, NewTalk, TalkResult),
  putMentor: route('PUT', '/v1/teams/{teamId}/players/{playerId}/mentor', 200, TeamPlayerParams, NewMentor, SquadLife),
  putAssistant: route('PUT', '/v1/teams/{teamId}/assistant', 200, TeamParams, NewAssistant, SquadLife),
  putCaptain: route('PUT', '/v1/teams/{teamId}/captain', 200, TeamParams, NewCaptain, SquadLife),
  getClubCompetitions: route('GET', '/v1/clubs/{clubId}/competitions', 200, ClubParams, null, ClubCompetitions, true, ClubCompetitionsQuery),
  getClubAbout: route('GET', '/v1/clubs/{clubId}/about', 200, ClubParams, null, ClubAbout),
  getClubPosts: route('GET', '/v1/clubs/{clubId}/posts', 200, ClubParams, null, ClubPosts),
  appointIdol: route('POST', '/v1/clubs/{clubId}/posts', 200, ClubParams, NewPost, PostResult),
  getCrew: route('GET', '/v1/clubs/{clubId}/crew', 200, ClubParams, null, Crew),
  hireCrewMember: route('POST', '/v1/clubs/{clubId}/crew', 200, ClubParams, NewCrewMember, CrewResult),
  endCrewMember: route('DELETE', '/v1/clubs/{clubId}/crew/{termId}', 200, z.strictObject({ clubId: id, termId: id }), null, CrewResult),
  endPost: route('DELETE', '/v1/clubs/{clubId}/posts/{termId}', 200, z.strictObject({ clubId: id, termId: id }), null, PostResult),
  getClubCallUps: route('GET', '/v1/clubs/{clubId}/call-ups', 200, ClubParams, null, ClubCallUps),
  getClubStadium: route('GET', '/v1/clubs/{clubId}/stadium', 200, ClubParams, null, ClubStadium),
  answerShow: route('POST', '/v1/clubs/{clubId}/shows/{showId}/answer', 200, z.strictObject({ clubId: id, showId: id }), ShowAnswer, ShowAnswered),
  getRentNews: route('GET', '/v1/clubs/{clubId}/rent', 200, z.strictObject({ clubId: id }), null, RentNews),
  proposeRent: route('POST', '/v1/clubs/{clubId}/stadium/rent/{tenantId}', 200, z.strictObject({ clubId: id, tenantId: id }), RentProposal, RentTalked),
  answerRent: route('POST', '/v1/clubs/{clubId}/stadium/rent/{tenantId}/answer', 200, z.strictObject({ clubId: id, tenantId: id }), RentAnswer, RentTalked),
  endTenancy: route('POST', '/v1/clubs/{clubId}/stadium/tenants/{tenantId}/end', 200, z.strictObject({ clubId: id, tenantId: id }), null, TenancyEnded),
  putTicketPrices: route('PUT', '/v1/clubs/{clubId}/stadium/tickets', 200, ClubParams, TicketPrices, TicketPrices),
  quoteSectors: route('GET', '/v1/clubs/{clubId}/stadium/sectors', 200, ClubParams, null, SectorQuote, true, SectorsQuery),
  startWork: route('POST', '/v1/clubs/{clubId}/stadium/works', 200, ClubParams, NewWork, WorkStarted),
  chooseVenue: route('PUT', '/v1/clubs/{clubId}/fixtures/{fixtureId}/venue', 200, z.strictObject({ clubId: id, fixtureId: id }), VenueChoice, VenueChosen),
  getAcademy: route('GET', '/v1/clubs/{clubId}/academy', 200, ClubParams, null, Academy),
  putAcademyInvestment: route('PUT', '/v1/clubs/{clubId}/academy/investment', 200, ClubParams, NewInvestment, InvestmentResult),
  buildPitch: route('POST', '/v1/clubs/{clubId}/academy/pitches', 200, ClubParams, NewPitch, PitchOrdered),
  getTryouts: route('GET', '/v1/clubs/{clubId}/tryouts', 200, ClubParams, null, Tryouts),
  holdTryout: route('POST', '/v1/clubs/{clubId}/tryouts', 200, ClubParams, NewTryout, TryoutResult),
  getFamilyTargets: route('GET', '/v1/clubs/{clubId}/family-targets', 200, ClubParams, null, FamilyTargets),
  offerFamily: route('POST', '/v1/clubs/{clubId}/players/{playerId}/family-offer', 200, ClubPlayerParams, NewFamilyOffer, FamilyAnswer),
  watchPotential: route('POST', '/v1/clubs/{clubId}/players/{playerId}/watch', 200, ClubPlayerParams, NewWatch, Watching),
  potentialWatches: route('GET', '/v1/clubs/{clubId}/potential-watches', 200, ClubParams, null, PotentialWatches),
  stopPotentialWatch: route('POST', '/v1/clubs/{clubId}/players/{playerId}/watch/stop', 200, ClubPlayerParams, null, StopWatch),
  openAcademy: route('POST', '/v1/clubs/{clubId}/academy/open', 200, ClubParams, NewAcademy, AcademyChanged),
  closeAcademy: route('POST', '/v1/clubs/{clubId}/academy/close', 200, ClubParams, null, AcademyChanged),
  signCandidate: route('POST', '/v1/clubs/{clubId}/tryouts/{tryoutId}/candidates/{number}/sign', 200, z.strictObject({ clubId: id, tryoutId: id, number: z.string().regex(/^[1-9][0-9]?$/) }), null, CandidateSigned),
  getDressingRoom: route('GET', '/v1/clubs/{clubId}/dressing-room', 200, ClubParams, null, DressingRoom),
  promiseExit: route('PUT', '/v1/clubs/{clubId}/players/{playerId}/exit-promise', 200, ClubPlayerParams, null, DressingRoom),
  promiseGames: route('PUT', '/v1/clubs/{clubId}/players/{playerId}/play-promise', 200, ClubPlayerParams, null, DressingRoom),
  promiseRaise: route('PUT', '/v1/clubs/{clubId}/players/{playerId}/raise-promise', 200, ClubPlayerParams, NewRaisePromise, DressingRoom),
  fineOutburst: route('PUT', '/v1/clubs/{clubId}/players/{playerId}/outburst-fine', 200, ClubPlayerParams, NewOutburstFine, DressingRoom),
  setSidelined: route('PUT', '/v1/clubs/{clubId}/players/{playerId}/sidelined', 200, ClubPlayerParams, NewSideline, DressingRoom),
  answerQuarrel: route('PUT', '/v1/clubs/{clubId}/quarrels/{quarrelId}', 200, z.strictObject({ clubId: id, quarrelId: id }), NewRuling, DressingRoom),
  answerRaise: route('PUT', '/v1/clubs/{clubId}/raises/{raiseId}', 200, z.strictObject({ clubId: id, raiseId: id }), NewRaiseAnswer, DressingRoom),
  getClubLoans: route('GET', '/v1/clubs/{clubId}/loans', 200, ClubParams, null, ClubLoans),
  getLoanOptions: route('GET', '/v1/clubs/{clubId}/players/{playerId}/loan-options', 200, ClubPlayerParams, null, LoanOptions),
  lendPlayer: route('POST', '/v1/clubs/{clubId}/players/{playerId}/loan', 200, ClubPlayerParams, NewLoan, LoanResult),
  declineLoan: route('POST', '/v1/clubs/{clubId}/players/{playerId}/decline-loan', 200, ClubPlayerParams, DeclineLoan, LoanDeclined),
  getLoanMarket: route('GET', '/v1/clubs/{clubId}/loan-market', 200, ClubParams, null, LoanMarket),
  askLoan: route('POST', '/v1/clubs/{clubId}/players/{playerId}/ask-loan', 200, ClubPlayerParams, AskLoan, LoanAsked),
  borrowPlayer: route('POST', '/v1/clubs/{clubId}/players/{playerId}/borrow', 200, ClubPlayerParams, Borrow, LoanResult),
  recallPlayer: route('POST', '/v1/clubs/{clubId}/players/{playerId}/recall', 200, ClubPlayerParams, Recall, LoanResult),
  getClubHistory: route('GET', '/v1/clubs/{clubId}/history', 200, ClubParams, null, ClubHistory),
  getSeasonSummary: route('GET', '/v1/clubs/{clubId}/season-summary', 200, ClubParams, null, SeasonSummary, true, SeasonSummaryQuery),
  getClubContracts: route('GET', '/v1/clubs/{clubId}/contracts', 200, ClubParams, null, ClubContracts),
  getSeasonPreview: route('GET', '/v1/clubs/{clubId}/season-preview', 200, ClubParams, null, SeasonPreview),
  promiseSigning: route('PUT', '/v1/clubs/{clubId}/players/{playerId}/signing-promise', 200, ClubPlayerParams, null, ClubContracts),
  renewContract: route('POST', '/v1/clubs/{clubId}/players/{playerId}/renewal', 200, ClubPlayerParams, Renewal, OfferResult),
  releasePlayer: route('POST', '/v1/clubs/{clubId}/players/{playerId}/release', 200, ClubPlayerParams, NewRelease, ReleaseResult),
  movePlayer: route('POST', '/v1/clubs/{clubId}/players/{playerId}/move', 200, ClubPlayerParams, NewMove, MoveResult),
  getFreeAgents: route('GET', '/v1/clubs/{clubId}/free-agents', 200, ClubParams, null, FreeAgents, true, FreeAgentsQuery),
  signFreeAgent: route('POST', '/v1/clubs/{clubId}/free-agents', 200, ClubParams, NewSigning, OfferResult),
  getPreContracts: route('GET', '/v1/clubs/{clubId}/pre-contracts', 200, ClubParams, null, PreContracts),
  getPreContractTargets: route('GET', '/v1/clubs/{clubId}/pre-contract-targets', 200, ClubParams, null, PreContractTargets, true, PreContractTargetsQuery),
  listPlayer: route('POST', '/v1/clubs/{clubId}/listings', 200, ClubParams, NewListing, Listing),
  getWatchlist: route('GET', '/v1/clubs/{clubId}/watchlist', 200, ClubParams, null, Watchlist),
  watchPlayer: route('POST', '/v1/clubs/{clubId}/watchlist', 200, ClubParams, NewWatchPlayer, Watchlist),
  unwatchPlayer: route('DELETE', '/v1/clubs/{clubId}/watchlist/{playerId}', 200, ClubPlayerParams, null, Watchlist),
  offerPreContract: route('POST', '/v1/clubs/{clubId}/pre-contracts', 200, ClubParams, NewPreContract, PreContractAnswer),
  getUniverseCompetitions: route('GET', '/v1/universes/{universeId}/competitions', 200, z.strictObject({ universeId: id }), null, UniverseCompetitions),
  getEditionFixtures: route('GET', '/v1/editions/{editionId}/fixtures', 200, z.strictObject({ editionId: id }), null, EditionRound, true, EditionRoundQuery),
  getEditionAwards: route('GET', '/v1/editions/{editionId}/awards', 200, z.strictObject({ editionId: id }), null, EditionAwards),
  getEditionLeaders: route('GET', '/v1/editions/{editionId}/leaders', 200, z.strictObject({ editionId: id }), null, EditionLeaders),
  getStandings: route('GET', '/v1/editions/{editionId}/standings', 200, z.strictObject({ editionId: id }), null, Standings),
  getPlayerStats: route('GET', '/v1/players/{playerId}/stats', 200, z.strictObject({ playerId: id }), null, PlayerStats),
  getTeamStats: route('GET', '/v1/teams/{teamId}/stats', 200, TeamParams, null, TeamStats),
  getPlayer: route('GET', '/v1/players/{playerId}', 200, z.strictObject({ playerId: id }), null, Player),
  claimClub: route('POST', '/v1/clubs/{clubId}/claim', 200, ClubParams, null, Claim),
  releaseClub: route('DELETE', '/v1/clubs/{clubId}/claim', 204, ClubParams, null, null),
  getClubMembers: route('GET', '/v1/clubs/{clubId}/members', 200, ClubParams, null, ClubMembers),
  removeRole: route('DELETE', '/v1/clubs/{clubId}/members/{userId}/roles/{role}', 204, z.strictObject({ clubId: id, userId: id, role: z.enum(ROLES) }), null, null),
  searchPeople: route('GET', '/v1/clubs/{clubId}/people', 200, ClubParams, null, People, true, PeopleQuery),
  inviteMember: route('POST', '/v1/clubs/{clubId}/invites', 200, ClubParams, NewInvite, InviteResult),
  cancelInvite: route('DELETE', '/v1/clubs/{clubId}/invites/{inviteId}', 204, z.strictObject({ clubId: id, inviteId: id }), null, null),
  getMyCareer: route('GET', '/v1/me/career', 200, none, null, Career),
  answerJobOffer: route('POST', '/v1/career/offers/{offerId}', 200, z.strictObject({ offerId: id }), JobAnswer, JobResult),
  getSponsorship: route('GET', '/v1/clubs/{clubId}/sponsorship', 200, ClubParams, null, Sponsorship),
  putSponsorship: route('PUT', '/v1/clubs/{clubId}/sponsorship', 200, ClubParams, SponsorChoice, Sponsorship),
  getClubBoard: route('GET', '/v1/clubs/{clubId}/board', 200, ClubParams, null, ClubBoard),
  getMyInvites: route('GET', '/v1/me/invites', 200, none, null, MyInvites),
  acceptInvite: route('POST', '/v1/invites/{inviteId}/accept', 200, InviteParams, null, Accepted),
  declineInvite: route('POST', '/v1/invites/{inviteId}/decline', 204, InviteParams, null, null),
  getUniverses: route('GET', '/v1/universes', 200, none, null, Universes),
  getNationalTeams: route('GET', '/v1/universes/{universeId}/national-teams', 200, z.strictObject({ universeId: id }), null, NationalTeams),
  getNationalTeam: route('GET', '/v1/national-teams/{teamId}', 200, TeamParams, null, NationalTeam),
  getUniverseClubs: route('GET', '/v1/universes/{universeId}/clubs', 200, z.strictObject({ universeId: id }), null, UniverseClubs, true, UniverseClubsQuery),
  getTransfers: route('GET', '/v1/clubs/{clubId}/transfers', 200, ClubParams, null, Transfers, true, TransfersQuery),
  proposeTransfer: route('POST', '/v1/clubs/{clubId}/transfers', 201, ClubParams, NewTransfer, Negotiation),
  getPlayerStakes: route('GET', '/v1/clubs/{clubId}/players/{playerId}/stakes', 200, z.strictObject({ clubId: id, playerId: id }), null, Stakes),
  dealPlayerStake: route('POST', '/v1/clubs/{clubId}/players/{playerId}/stakes', 201, z.strictObject({ clubId: id, playerId: id }), NewStake, StakeDone),
  answerStakeOffer: route('POST', '/v1/clubs/{clubId}/stake-offers/{offerId}', 200, z.strictObject({ clubId: id, offerId: id }), StakeAnswer, z.strictObject({ ok: z.literal(true) })),
  answerTransfer: route('POST', '/v1/clubs/{clubId}/transfers/{negotiationId}/answer', 200, z.strictObject({ clubId: id, negotiationId: id }), TransferAnswer, Negotiation),
  getTransferTargets: route('GET', '/v1/clubs/{clubId}/transfer-targets', 200, ClubParams, null, Targets, true, TargetsQuery),
  getUniverseNews: route('GET', '/v1/universes/{universeId}/news', 200, z.strictObject({ universeId: id }), null, News, true, NewsQuery),
  getClubNews: route('GET', '/v1/clubs/{clubId}/news', 200, ClubParams, null, News, true, NewsQuery),
  getMatch: route('GET', '/v1/matches/{matchId}', 200, MatchParams, null, Match),
  submitCommand: route('POST', '/v1/matches/{matchId}/commands', 202, MatchParams, Command, CommandAck),
  attendMatch: route('PUT', '/v1/matches/{matchId}/attendance', 200, MatchParams, Attend, Attendance),
  watchMatch: route('GET', '/v1/matches/{matchId}/live', 200, MatchParams, null, null, true, none, LiveStream),
  /** Mundo solo à mão: joga o resto da partida na hora. */
  finishMatch: route('POST', '/v1/matches/{matchId}/finish', 200, MatchParams, null, z.strictObject({ status: z.literal('completed') })),
  /** Mundo solo à mão: times vezes a velocidade marcada. A transmissão avisa a nova no campo speed. 0 para o relógio por até 120 s; 1, 2 ou 4 retomam. */
  /** Intervalo entre duas pessoas: este lado está pronto. Com os dois, o segundo tempo começa sem esperar o fim da contagem. */
  readyMatch: route('POST', '/v1/matches/{matchId}/ready', 200, MatchParams, z.strictObject({ side: z.enum(['home', 'away']) }), z.strictObject({ resumed: z.boolean() })),
  /** Jogo entre duas pessoas: cada lado para o relógio 3 vezes, por até 30 s. on false, de quem pediu, devolve a bola antes. */
  setTimeOut: route('PUT', '/v1/matches/{matchId}/time-out', 200, MatchParams, z.strictObject({ side, on: z.boolean() }), z.strictObject({ left: z.int().min(0), seconds: z.int().min(0) })),
  setMatchSpeed: route('PUT', '/v1/matches/{matchId}/speed', 200, MatchParams, z.strictObject({ times: z.union([z.literal(0), z.literal(1), z.literal(2), z.literal(4)]) }), z.strictObject({ speed: z.int().positive() })),
  getReplay: route('GET', '/v1/matches/{matchId}/replay', 200, MatchParams, null, Replay),
  getReplayFrames: route('GET', '/v1/matches/{matchId}/replay/{fromTick}/{toTick}', 200, z.strictObject({ matchId: id, fromTick: tickText, toTick: tickText }), null, ReplayFrames),
  getOperations: route('GET', '/v1/operations', 200, none, null, Operations),
  getOperationsMatch: route('GET', '/v1/operations/matches/{matchId}', 200, MatchParams, null, Investigation),
  getWorldRequests: route('GET', '/v1/operations/worlds', 200, none, null, WorldRequests),
  /** 202: o pedido foi gravado. O mundo aparece quando latest.status vira created. */
  requestWorld: route('POST', '/v1/operations/worlds', 202, none, NewWorld, RequestedWorld),
  getMyWorlds: route('GET', '/v1/worlds', 200, none, null, MyWorlds),
  /** 202: o pedido foi gravado. O mundo aparece quando latest.status vira created. */
  createWorld: route('POST', '/v1/worlds', 202, none, OwnWorld, RequestedWorld),
  updateWorld: route('PATCH', '/v1/worlds/{universeId}', 200, WorldParams, WorldPatch, World),
  /** Fecha o mundo para todos. */
  closeWorld: route('DELETE', '/v1/worlds/{universeId}', 204, WorldParams, null, null),
  /** Código novo; o anterior deixa de valer. */
  openWorldInvite: route('POST', '/v1/worlds/{universeId}/invite', 200, WorldParams, null, World),
  reopenWorld: route('POST', '/v1/worlds/{universeId}/reopen', 200, WorldParams, null, World),
  closeWorldInvite: route('DELETE', '/v1/worlds/{universeId}/invite', 200, WorldParams, null, World),
  putWorldReady: route('PUT', '/v1/worlds/{universeId}/ready', 200, WorldParams, WorldReady, World),
  putWorldSeen: route('PUT', '/v1/worlds/{universeId}/seen', 200, WorldParams, WorldSeen, World),
  /** O anfitrião tira alguém, ou a própria pessoa sai. O clube volta à inteligência artificial. */
  removeWorldMember: route('DELETE', '/v1/worlds/{universeId}/members/{userId}', 204, z.strictObject({ universeId: id, userId: id }), null, null),
  putWorldMemberAway: route('PUT', '/v1/worlds/{universeId}/members/{userId}/away', 200, z.strictObject({ universeId: id, userId: id }), z.strictObject({ away: z.boolean() }), World),
  getWorldInvite: route('GET', '/v1/world-invites/{code}', 200, CodeParams, null, WorldInvite),
  getWorldInviteCard: route('GET', '/v1/world-invite-cards/{code}', 200, CodeParams, null, WorldInviteCard, false),
  joinWorld: route('POST', '/v1/world-invites/{code}/join', 200, CodeParams, null, World),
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
