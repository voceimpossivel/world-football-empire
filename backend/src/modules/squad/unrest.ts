import type { Db, Tx } from '../../platform/db.ts';

/**
 * Insatisfação e brigas. Os números são suposições de projeto. A queixa tem memória: cada semana guarda três quartos da anterior e soma o que ainda
 * incomoda, então um motivo passageiro some sozinho e um que dura vira pedido para sair.
 */
export const CAUSES = ['minutes', 'promise', 'offer', 'wage', 'ambition', 'exit', 'sidelined', 'raise', 'fined'] as const;
export type Cause = (typeof CAUSES)[number];
export const STAGES = ['calm', 'complains', 'wants_out'] as const;
export type Stage = (typeof STAGES)[number];
export const UNREST = {
  /** Parte da queixa que sobra de uma semana para outra. */
  keeps: .75,
  /** Queixa a partir da qual ele reclama e pede para sair, e abaixo da qual desiste de sair. */
  complains: 40, out: 75, settles: 50,
  /** Estrela do elenco (entre as três melhores, ou 5 pontos acima da média dos titulares): basta menos queixa para pedir para sair. */
  starOut: 65,
  /** Promessa de aumento que não se cumpriu no prazo: pesa como promessa quebrada, até o fim desta medida em dias. */
  raisePromise: 12, raisePromiseDays: 120,
  /** Quem é mais paciente precisa de mais queixa para pedir para sair: até este tanto a mais. */
  calmOut: 10,
  /** Falta de minutos: por parte dos minutos que esperava e não jogou, acima da folga. */
  minutes: 36, slack: .2, games: 3,
  /** Papel prometido há um mês ou mais e não cumprido. */
  promise: 12, promiseDays: 30,
  /** Proposta de clube maior que o clube recusou, e em quantos dias ele esquece. */
  offer: 12, offerDays: 56,
  /** Ganha menos do que esta parte do que o clube costuma pagar por alguém como ele. */
  wage: 14, underpaid: .6,
  /** Salário abaixo de 80% do usual já pesa, em proporção: um pouco de queixa a cada semana, cheio abaixo de underpaid. */
  underpaidSoft: .8,
  /** Sonho de clube maior: o pressure se repete toda semana, e com o que sobra de uma semana para outra chega a queixa só se for forte. */
  ambition: 15, ambitionRest: 3, sidelined: 10,
  /** Prometeram deixá-lo sair e não deixaram. */
  exit: 15, exitDays: 120,
  /** Aumento pedido e negado, ou sem resposta: pesa menos a cada dia. */
  raise: 14, raiseDays: 90,
  /**
   * Mais jogos prometidos: por days a falta deles pesa só eased; se ao fim continuar de fora, pesa broken por brokenDays. Uma promessa a cada again dias,
   * e quem viu uma quebrada há menos de distrust não acredita em outra.
   */
  play: { floor: .3, days: 60, eased: .3, broken: 18, brokenDays: 120, again: 180, distrust: 365 },
  /** Multa que não pegou: ele volta-se contra o clube, menos a cada dia. */
  fined: 12, finedDays: 56,
  /** Do mais explosivo ao mais paciente. */
  temper: [1.25, .75],
  /** O máximo que a queixa tira da moral. */
  morale: .15,
} as const;

export interface Pressures {
  /** expected - share dos últimos jogos. */
  gap: number; games: number; promisedDays: number | null;
  /** Quanto a promessa de vaga foi quebrada, de 0 a 1; zero enquanto espera ou se cumpriu. Sente-se só ele. */
  promiseBreach?: number;
  /** Promessa de aumento quebrada (ver raisePromiseBroken). */
  raiseBroken?: boolean;
  /** Estrela do elenco, relativa ao clube: entra em "quer sair" com menos queixa. */
  star?: boolean;
  /** Dias desde a última proposta de clube maior recusada; nulo: nenhuma. */
  offerDays: number | null;
  /** Salário sobre o usual para ele. */
  paid: number; ambition: boolean; sidelined: boolean;
  exit: 'waiting' | 'broken' | null;
  /** Mais jogos prometidos: dentro do prazo, ou vencido há pouco. */
  play?: 'waiting' | 'broken' | null;
  /** Há no grupo uma liderança satisfeita. */
  led?: boolean;
  /** Dias desde a multa que não pegou; nulo: nenhuma. */
  finedDays?: number | null;
  /** Dias desde o aumento negado; nulo: nenhum. */
  raiseDays?: number | null;
  /** De 0, explosivo, a 1, paciente. */
  calm: number;
}
/** A queixa desta semana, a partir da anterior. */
export function grow(before: { heat: number; stage: Stage; causes: readonly Cause[] } | null, p: Pressures): { heat: number; stage: Stage; causes: Cause[] } {
  const short = p.games >= UNREST.games && p.gap > UNREST.slack, wait = p.play === 'waiting' ? UNREST.play.eased : 1;
  const broken = p.play === 'broken' ? UNREST.play.broken : 0, why: [Cause, number][] = [
    ['minutes', short ? wait * UNREST.minutes * p.gap : 0], ['promise', broken + (p.promiseBreach ?? 0) * UNREST.promise + (p.raiseBroken ? UNREST.raisePromise : 0)],
    ['fined', p.finedDays == null ? 0 : UNREST.fined * Math.max(0, 1 - p.finedDays / UNREST.finedDays)],
    ['offer', p.offerDays === null ? 0 : UNREST.offer * Math.max(0, 1 - p.offerDays / UNREST.offerDays)], ['wage', p.paid < UNREST.underpaidSoft ? UNREST.wage * Math.min(1, (UNREST.underpaidSoft - p.paid) / (UNREST.underpaidSoft - UNREST.underpaid)) : 0],
    ['ambition', p.ambition ? (p.star ? UNREST.ambition : UNREST.ambitionRest) : 0], ['exit', p.exit === 'broken' ? UNREST.exit : 0], ['sidelined', p.sidelined ? UNREST.sidelined : 0],
    ['raise', p.raiseDays == null ? 0 : UNREST.raise * Math.max(0, 1 - p.raiseDays / UNREST.raiseDays)],
  ];
  // Enquanto espera a saída prometida, só o afastamento ainda o irrita.
  const felt = why.filter(([c, n]) => n > 0 && (p.exit !== 'waiting' || c === 'sidelined')).sort((a, b) => b[1] - a[1]);
  const [hot, cold] = UNREST.temper, sum = felt.reduce((n, [, x]) => n + x, 0) * (hot + (cold - hot) * p.calm);
  const heat = Math.min(100, Math.floor((before?.heat ?? 0) * UNREST.keeps + sum * (p.led ? LEADER.eases : 1)));
  const stage: Stage = heat >= (p.star ? UNREST.starOut : UNREST.out) + UNREST.calmOut * p.calm || (before?.stage === 'wants_out' && heat >= UNREST.settles) ? 'wants_out' : heat >= UNREST.complains ? 'complains' : 'calm';
  // O motivo passou, mas a mágoa não: continua valendo o último, para a pessoa saber do que ele reclama.
  return { heat, stage, causes: felt.length || stage === 'calm' || p.exit === 'waiting' ? felt.map(([c]) => c) : [...before!.causes] };
}
/** A promessa de aumento está quebrada: passou o prazo e o salário ainda é menor que o prometido. */
export const raisePromiseBroken = (promise: { until: string; wage: number }, wage: number, day: string): boolean =>
  day > promise.until && wage < promise.wage && Date.parse(day) - Date.parse(promise.until) < UNREST.raisePromiseDays * 86_400_000;

export const unrestEffect = (heat: number): number => (heat < UNREST.complains ? 0 : -UNREST.morale * (heat - UNREST.complains) / (100 - UNREST.complains));

export const QUARREL = {
  /** Chance por semana: num vestiário tranquilo, e o que somam a má fase, quem pediu para sair e quem reclama. O capitão evita até metade. */
  base: .01, mood: .12, out: .06, complains: .01, most: .25, captain: .5,
  /** Efeito na moral de cada envolvido, em quantos dias passa, e quanto sobra depois de uma conversa que deu certo ou de ver o outro multado. */
  effect: -.12, blamed: -.15, fades: 28, settled: .35,
  /** Dias para a pessoa responder. Chance de a conversa funcionar, e o que a liderança do capitão que está de fora soma. */
  answer: 14, mediate: .45, helper: .5,
  /** Multa, em parte do salário do mês. */
  fine: .1,
} as const;
export const quarrelChance = (teamMood: number, out: number, complaining: number, captain: number): number =>
  Math.min(QUARREL.most, QUARREL.base + QUARREL.mood * Math.max(0, -teamMood) + QUARREL.out * out + QUARREL.complains * complaining) * (1 - QUARREL.captain * captain);
export interface Quarrel { id: string; clubId: string; playerId: string; otherId: string | null; happenedOn: string; days: number; ruledOn: string | null; kind: 'mediate' | 'fine' | null; worked: boolean | null; blamedId: string | null; fineCents: string | null }
export function quarrelEffect(q: Pick<Quarrel, 'days' | 'kind' | 'worked' | 'blamedId'>, playerId: string): number {
  if (q.days < 0 || q.days >= QUARREL.fades) return 0;
  const size = q.blamedId === playerId ? QUARREL.blamed : QUARREL.effect * (q.worked || q.kind === 'fine' ? QUARREL.settled : 1);
  return size * (1 - q.days / QUARREL.fades);
}

export const SIDELINE = { days: 14, perClub: 2, recent: 14 } as const;

export interface Unrest { clubId: string; playerId: string; week: string; heat: number; stage: Stage; causes: Cause[] }
/** A última linha de cada atleta, se é desta semana ou da anterior: quem não tem nenhuma está em paz. */
export async function unrestOf(db: Db | Tx, clubIds: readonly string[], day: string): Promise<Unrest[]> {
  return (await db.query<Unrest>(`SELECT DISTINCT ON (club_id, player_id) club_id "clubId", player_id "playerId", week::text, heat, stage, causes FROM squad.unrest
    WHERE club_id = ANY($1::bigint[]) AND week <= $2::date AND week >= $2::date - 7 ORDER BY club_id, player_id, week DESC`, [clubIds, day])).rows;
}
export const recordUnrest = (tx: Tx, u: Unrest & { universeId: string }) => tx.query('INSERT INTO squad.unrest (universe_id, club_id, player_id, week, heat, stage, causes) VALUES ($1,$2,$3,$4,$5,$6,$7)',
  [u.universeId, u.clubId, u.playerId, u.week, u.heat, u.stage, u.causes]);

export interface ExitPromise { clubId: string; playerId: string; madeOn: string; until: string }
export async function exitPromisesOf(db: Db | Tx, clubIds: readonly string[], day: string): Promise<ExitPromise[]> {
  return (await db.query<ExitPromise>(`SELECT DISTINCT ON (club_id, player_id) club_id "clubId", player_id "playerId", made_on::text "madeOn", until::text FROM squad.exit_promise
    WHERE club_id = ANY($1::bigint[]) AND made_on <= $2::date AND until > $2::date - 90 ORDER BY club_id, player_id, made_on DESC`, [clubIds, day])).rows;
}
export interface RaisePromise { clubId: string; playerId: string; madeOn: string; until: string; wage: number }
/** A promessa de aumento mais recente de cada atleta que ainda conta (até o prazo da medida depois do vencimento). */
export async function raisePromisesOf(db: Db | Tx, clubIds: readonly string[], day: string): Promise<RaisePromise[]> {
  return (await db.query<RaisePromise>(`SELECT DISTINCT ON (club_id, player_id) club_id "clubId", player_id "playerId", made_on::text "madeOn", until::text, wage_cents_month::float8 wage FROM squad.raise_promise
    WHERE club_id = ANY($1::bigint[]) AND made_on <= $2::date AND until > $2::date - ${UNREST.raisePromiseDays} ORDER BY club_id, player_id, made_on DESC`, [clubIds, day])).rows;
}
export const promiseRaise = (tx: Tx, p: RaisePromise & { universeId: string }) => tx.query('INSERT INTO squad.raise_promise (universe_id, club_id, player_id, made_on, until, wage_cents_month) VALUES ($1,$2,$3,$4,$5,$6)', [p.universeId, p.clubId, p.playerId, p.madeOn, p.until, p.wage]);
export const promiseExit = (tx: Tx, p: ExitPromise & { universeId: string }) => tx.query('INSERT INTO squad.exit_promise (universe_id, club_id, player_id, made_on, until) VALUES ($1,$2,$3,$4,$5)', [p.universeId, p.clubId, p.playerId, p.madeOn, p.until]);

/** Brigas dos últimos dias, da mais nova para a mais antiga. */
export async function quarrelsOf(db: Db | Tx, clubIds: readonly string[], day: string, back: number = QUARREL.fades): Promise<Quarrel[]> {
  return (await db.query<Quarrel>(`SELECT q.id, q.club_id "clubId", q.player_id "playerId", q.other_id "otherId", q.happened_on::text "happenedOn", $2::date - q.happened_on days,
      r.ruled_on::text "ruledOn", r.kind, r.worked, r.blamed_id "blamedId", r.fine_cents::text "fineCents" FROM squad.quarrel q LEFT JOIN squad.quarrel_ruling r ON r.quarrel_id = q.id
    WHERE q.club_id = ANY($1::bigint[]) AND q.happened_on <= $2::date AND q.happened_on > $2::date - $3::int ORDER BY q.happened_on DESC, q.id DESC`, [clubIds, day, back])).rows;
}
export const recordQuarrel = (tx: Tx, q: { universeId: string; clubId: string; playerId: string; otherId: string | null; on: string }) =>
  tx.query('INSERT INTO squad.quarrel (universe_id, club_id, player_id, other_id, happened_on) VALUES ($1,$2,$3,$4,$5)', [q.universeId, q.clubId, q.playerId, q.otherId, q.on]);
export const ruleQuarrel = (tx: Tx, r: { quarrelId: string; on: string; kind: 'mediate' | 'fine'; worked: boolean | null; blamedId: string | null; fineCents: string | null }) =>
  tx.query('INSERT INTO squad.quarrel_ruling (quarrel_id, ruled_on, kind, worked, blamed_id, fine_cents) VALUES ($1,$2,$3,$4,$5,$6)', [r.quarrelId, r.on, r.kind, r.worked, r.blamedId, r.fineCents]);

export interface Sidelined { clubId: string; playerId: string; until: string }
/** Afastados no dia. until: o primeiro dia em que volta a poder jogar. */
export async function sidelinedOn(db: Db | Tx, clubIds: readonly string[], day: string): Promise<Sidelined[]> {
  return (await db.query<Sidelined>(`SELECT club_id "clubId", player_id "playerId", upper(period)::text until FROM squad.sideline WHERE club_id = ANY($1::bigint[]) AND period @> $2::date ORDER BY player_id`, [clubIds, day])).rows;
}
/** Vale a partir de on; quem já está afastado continua com o prazo que tinha. */
export const sidelinePlayer = (tx: Tx, s: { universeId: string; clubId: string; playerId: string; on: string; until: string }) =>
  tx.query('INSERT INTO squad.sideline (universe_id, club_id, player_id, period) VALUES ($1,$2,$3,daterange($4::date, $5::date))', [s.universeId, s.clubId, s.playerId, s.on, s.until]);
/** De volta a partir de on. Se o afastamento nem começou, é como se não tivesse existido. */
export async function reinstate(tx: Tx, clubId: string, playerId: string, on: string): Promise<void> {
  await tx.query('DELETE FROM squad.sideline WHERE club_id = $1 AND player_id = $2 AND lower(period) >= $3::date', [clubId, playerId, on]);
  await tx.query('UPDATE squad.sideline SET period = daterange(lower(period), $3::date) WHERE club_id = $1 AND player_id = $2 AND period @> $3::date', [clubId, playerId, on]);
}

/** Quem pediu para sair força a saída. chance: por semana, num atleta de paciência média; conversa recente a corta pela metade. Efeitos na moral somem aos poucos. */
export const OUTBURST = { chance: .15, statement: .3, statementEvery: 28, talked: 14, slack: -.1, slackFades: 14, apart: 14, group: -.04, groupFades: 21, groupMost: -.08, shown: 30 } as const;
export interface Outburst { clubId: string; playerId: string; on: string; days: number; kind: 'slack' | 'statement' }
export async function outburstsOf(db: Db | Tx, clubIds: readonly string[], day: string, back: number = OUTBURST.shown): Promise<Outburst[]> {
  return (await db.query<Outburst>(`SELECT club_id "clubId", player_id "playerId", happened_on::text "on", $2::date - happened_on days, kind FROM squad.outburst
    WHERE club_id = ANY($1::bigint[]) AND happened_on <= $2::date AND happened_on > $2::date - $3::int ORDER BY happened_on DESC, player_id`, [clubIds, day, back])).rows;
}
export const recordOutburst = (tx: Tx, o: { universeId: string; clubId: string; playerId: string; on: string; kind: Outburst['kind'] }) =>
  tx.query('INSERT INTO squad.outburst (universe_id, club_id, player_id, happened_on, kind) VALUES ($1,$2,$3,$4,$5)', [o.universeId, o.clubId, o.playerId, o.on, o.kind]);
/** O que pesa hoje na moral de um atleta: o treino mal feito é só dele; a declaração é do grupo todo, e afastar quem falou quase a apaga. */
export function outburstEffect(list: readonly Pick<Outburst, 'playerId' | 'kind' | 'days'>[], playerId: string, aside: ReadonlySet<string>): number {
  let own = 0, group = 0;
  for (const o of list) {
    if (o.kind === 'slack' && o.playerId === playerId && o.days < OUTBURST.slackFades) own = Math.min(own, OUTBURST.slack * (1 - o.days / OUTBURST.slackFades));
    if (o.kind === 'statement' && o.days < OUTBURST.groupFades) group += OUTBURST.group * (1 - o.days / OUTBURST.groupFades) * (aside.has(o.playerId) ? QUARREL.settled : 1);
  }
  return own + Math.max(OUTBURST.groupMost, group);
}

/** Multa por forçar a saída: parte do salário do mês; a chance de baixar a cabeça cresce com a paciência; se pegar, ele para por quiet dias. */
export const DISCIPLINE = { fine: .1, base: .2, calm: .6, quiet: 28 } as const;

export interface PlayPromise { clubId: string; playerId: string; madeOn: string; until: string ; share: number }
/** A última promessa de mais jogos de cada atleta, feita há menos de um ano. */
export async function playPromisesOf(db: Db | Tx, clubIds: readonly string[], day: string): Promise<PlayPromise[]> {
  return (await db.query<PlayPromise>(`SELECT DISTINCT ON (club_id, player_id) club_id "clubId", player_id "playerId", made_on::text "madeOn", until::text, share::float8 share FROM squad.play_promise
    WHERE club_id = ANY($1::bigint[]) AND made_on <= $2::date AND made_on > $2::date - $3::int ORDER BY club_id, player_id, made_on DESC`, [clubIds, day, UNREST.play.distrust])).rows;
}
export const promisePlay = (tx: Tx, p: PlayPromise & { universeId: string }) => tx.query('INSERT INTO squad.play_promise (universe_id, club_id, player_id, made_on, until, share) VALUES ($1,$2,$3,$4,$5,$6)', [p.universeId, p.clubId, p.playerId, p.madeOn, p.until, p.share]);
export interface OutburstFine { clubId: string; playerId: string; on: string; days: number; cents: string; worked: boolean }
export async function outburstFinesOf(db: Db | Tx, clubIds: readonly string[], day: string): Promise<OutburstFine[]> {
  return (await db.query<OutburstFine>(`SELECT club_id "clubId", player_id "playerId", happened_on::text "on", $2::date - fined_on days, fine_cents::text cents, worked FROM squad.outburst_fine
    WHERE club_id = ANY($1::bigint[]) AND fined_on <= $2::date AND fined_on > $2::date - 90 ORDER BY fined_on DESC, player_id`, [clubIds, day])).rows;
}
export const fineRow = (tx: Tx, f: { universeId: string; clubId: string; playerId: string; happenedOn: string; on: string; cents: string; worked: boolean }) =>
  tx.query('INSERT INTO squad.outburst_fine (universe_id, club_id, player_id, happened_on, fined_on, fine_cents, worked) VALUES ($1,$2,$3,$4,$5,$6,$7)', [f.universeId, f.clubId, f.playerId, f.happenedOn, f.on, f.cents, f.worked]);

/** O outro lado: titular satisfeito pede para renovar aceitando pouco a mais (over), por mais temporadas. */
export const LOYAL = { chance: .04, over: 1.05, years: 2, ages: [21, 33], regular: .5, short: .05, games: 3 } as const;
/** Liderança: um satisfeito com perfil de líder faz as queixas dos outros crescerem menos. */
export const LEADER = { min: .6, eases: .8 } as const;
/** Joga o que espera jogar, ou quase, e não se queixa. */
export const satisfied = (m: { expected: number; share: number; games: number }, stage: Stage): boolean =>
  stage === 'calm' && m.games >= LOYAL.games && m.expected >= LOYAL.regular && m.share >= m.expected - LOYAL.short;

/** Pedido de aumento. Sobre o salário atual: paid abaixo de valued, ou proposta recente recusada. */
export const RAISE = { valued: .75, over: 1.25, offer: 1.3, chance: .12, every: 180, open: 2, answer: 21, apart: 30, shown: 45, most: 2, top: 1.2 } as const;
/** Quanto o empresário pede: o usual para o nível dele (ou um quarto a mais), e 30% a mais depois de uma proposta. Nunca mais que o dobro, nem muito acima do maior salário do elenco. */
export const raiseAsk = (reason: Raise['reason'], wage: number, usual: number, top: number): number => Math.ceil(Math.min(
  reason === 'valued' ? Math.max(usual, wage * RAISE.over) : wage * (reason === 'offer' ? RAISE.offer : LOYAL.over), wage * RAISE.most, Math.max(top, wage) * RAISE.top) / 1000) * 1000;
/** Contrapropostas e a chance de o empresário aceitar. Meio do caminho no salário; o mesmo com mais um ano de contrato; ou o salário de hoje e um bônus de seis meses da diferença. */
export const COUNTER = { middle: .5, longer: .75, bonus: .6, bonusMonths: 6, longest: 4 } as const;
export type Counter = 'middle' | 'longer' | 'bonus';
export function counterTerms(kind: Counter, wage: string, asked: string): { wageCentsMonth: string; bonusCents: string | null } {
  const now = BigInt(wage), more = BigInt(asked) > now ? BigInt(asked) - now : 0n;
  return kind === 'bonus' ? { wageCentsMonth: wage, bonusCents: String(more * BigInt(COUNTER.bonusMonths)) } : { wageCentsMonth: String(now + more / 2n), bonusCents: null };
}
export interface Raise { id: string; clubId: string; playerId: string; madeOn: string; days: number; reason: 'valued' | 'offer' | 'loyal'; wageCentsMonth: string; answeredOn: string | null; accepted: boolean | null; offer: Counter | 'full' | null }
export async function raisesOf(db: Db | Tx, clubIds: readonly string[], day: string, back: number): Promise<Raise[]> {
  return (await db.query<Raise>(`SELECT r.id, r.club_id "clubId", r.player_id "playerId", r.made_on::text "madeOn", $2::date - r.made_on days, r.reason, r.wage_cents_month::text "wageCentsMonth", a.answered_on::text "answeredOn", a.accepted, a.offer
    FROM squad.raise_request r LEFT JOIN squad.raise_answer a ON a.request_id = r.id WHERE r.club_id = ANY($1::bigint[]) AND r.made_on <= $2::date AND r.made_on > $2::date - $3::int ORDER BY r.made_on DESC, r.id DESC`, [clubIds, day, back])).rows;
}
export const openRaise = (r: Pick<Raise, 'accepted' | 'days'>): boolean => r.accepted === null && r.days < RAISE.answer;
export const recordRaise = (tx: Tx, r: { universeId: string; clubId: string; playerId: string; on: string; reason: Raise['reason']; wageCentsMonth: string }) =>
  tx.query('INSERT INTO squad.raise_request (universe_id, club_id, player_id, made_on, reason, wage_cents_month) VALUES ($1,$2,$3,$4,$5,$6)', [r.universeId, r.clubId, r.playerId, r.on, r.reason, r.wageCentsMonth]);
export const answerRaiseRow = (tx: Tx, requestId: string, on: string, accepted: boolean, offer: Counter | 'full') =>
  tx.query('INSERT INTO squad.raise_answer (request_id, answered_on, accepted, offer) VALUES ($1,$2,$3,$4)', [requestId, on, accepted, offer]);
