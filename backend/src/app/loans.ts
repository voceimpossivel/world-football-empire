import type { Db, Tx } from '../platform/db.ts';
import { audit } from '../platform/audit.ts';
import { AppError } from '../platform/errors.ts';
import { movePlayer, rating } from '../modules/academy/contract.ts';
import { clubHeads } from '../modules/clubs/contract.ts';
import { dealOn, recallContract } from '../modules/contracts/contract.ts';
import { injuriesOn } from '../modules/medical/contract.ts';
import { permissionsOf } from '../modules/permissions/contract.ts';
import { ATTRIBUTES, playersOn } from '../modules/players/contract.ts';
import { doorsOf, arrivedAt, askLoan, currentWindow, declineLoanRequest, hostedBy, loanRequestsBy, loanRequestsOf, loansOf, recallLoan, type Loan } from '../modules/transfers/contract.ts';
import { act, affordable, own, type Desk } from './contracts.ts';
import { mustSee, snapshot } from './reads.ts';
import type { Attributes, Category, Position } from './universe/generate.ts';
import { arrange, backOn, daysBetween, judge, LENDING, LOAN, offeredTo, placeIn, stalled, type HostView } from './world/lending.ts';
import { loanReports } from './loan-report.ts';
import { candidates } from './world/lineup.ts';
import { marketClubs, marketPlayers, profilesOf } from './world/market.ts';
import { limit, type MarketClub, type MarketPlayer, sighted } from './world/market-rules.ts';
import { compareText, SQUAD, squadMax } from './world/season-plan.ts';

/**
 * Empréstimo de um atleta do clube de uma pessoa a um clube da IA do mesmo país, para jogar no profissional dele. Vale de amanhã até a véspera da
 * virada, que já o encontra em casa. Quem recebe paga o que costuma pagar a alguém desse nível; o resto do salário o dono paga hoje, de uma vez.
 */
const DAY = 86_400_000;
const shift = (day: string, n: number): string => new Date(Date.parse(`${day}T00:00:00Z`) + n * DAY).toISOString().slice(0, 10);
/** O que impede qualquer empréstimo do atleta hoje, seja quem for o outro clube. */
async function blockers(d: Pick<Desk, 'tx' | 'universeId' | 'day' | 'tomorrow' | 'club' | 'squad'>, p: MarketPlayer, back: string): Promise<AppError | null> {
  if (p.age < LOAN.youngest) return new AppError('loan_refused', ['under_18']);
  if (!(await currentWindow(d.tx, d.universeId, d.day, d.club.id))?.open) return new AppError('window_closed');
  // Ele volta na véspera da virada, sem dia para renovar: com o contrato acabando ali, iria embora de graça.
  if (p.until <= shift(back, 1)) return new AppError('loan_refused', ['contract_ending']);
  if (daysBetween(d.tomorrow, back) < LOAN.least) return new AppError('loan_refused', ['too_late']);
  if ((await injuriesOn(d.tx, [p.id], d.tomorrow)).has(p.id)) return new AppError('loan_refused', ['injured']);
  const no = limit(p, d.squad, [], p.category);
  return no?.startsWith('seller.') ? new AppError('squad_limit', [no.replace('seller', 'from')]) : null;
}
/** Quem fechou a porta a um clube não recebe dele pedido de empréstimo, pelo mesmo prazo. */
const shutOut = async (tx: Tx, ownerClubId: string, askerClubId: string, day: string): Promise<AppError | null> => {
  const until = (await doorsOf(tx, askerClubId, day)).get(`${askerClubId}/${ownerClubId}`);
  return until ? new AppError('offers_blocked', [`until:${until}`]) : null;
};
/** Nome, sigla e cores, para o escudo sair igual ao das outras páginas. */
const labels = async (tx: Tx, ids: string[]) => new Map((await clubHeads(tx, ids)).map((c) => [c.id, { id: c.id, name: c.name, shortName: c.shortName, colours: c.colours }]));

/** Clubes que receberiam o atleta, primeiro onde ele seria titular e depois os maiores. blocked: por que hoje não dá, se for o caso. */
export const loanOptions = (db: Db, userId: string, clubId: string, playerId: string) => snapshot(db, async (tx) => {
  const c = (await clubHeads(tx, [clubId]))[0];
  if (!c) throw new AppError('club_not_found');
  await mustSee(tx, userId, c.universeId, 'club_not_found');
  const can = await permissionsOf(tx, userId, clubId);
  if (!can.includes('contracts.view')) throw new AppError('forbidden');
  const day = c.currentDay, tomorrow = shift(day, 1), back = backOn(day), clubs = await marketClubs(tx, c.universeId, false);
  const club = clubs.get(clubId)!, squad = await marketPlayers(tx, c.universeId, day, null, clubId), p = squad.find((x) => x.id === playerId);
  if (!p) throw new AppError('player_not_found');
  const no = day.endsWith('-12-31') ? new AppError('window_closed', ['season_turn']) : await blockers({ tx, universeId: c.universeId, day, tomorrow, club, squad }, p, back);
  const near = no ? [] : [...clubs.values()].filter((h) => h.id !== clubId && h.country === club.country && h.control === 'ai' && h.teams.has('men_first')).sort((a, b) => b.reputation - a.reputation || compareText(a.name, b.name));
  const home = club.teams.get(p.category)!, first = (h: MarketClub): string => h.teams.get('men_first')!, fit = await candidates(tx, no ? [] : [home, ...near.map(first)], day), me = fit.get(home)?.find((x) => x.playerId === playerId);
  const places = !me ? [] : near.map((host) => ({ host, role: placeIn(p, me, fit.get(first(host))!) })).filter((x) => x.role);
  // Só os elencos dos clubes que podem entrar na tela são lidos, dos que o fariam titular para os outros e do maior para o menor.
  const order = [...places.filter((x) => x.role === 'starter'), ...places.filter((x) => x.role !== 'starter')], hosts: { host: MarketClub; v: HostView }[] = [];
  for (let at = 0; me && at < order.length && hosts.length < LOAN.shown; at += LOAN.shown) {
    const some = order.slice(at, at + LOAN.shown).map((x) => x.host), squads = new Map(some.map((h) => [h.id, [] as MarketPlayer[]]));
    for (const x of await marketPlayers(tx, c.universeId, day, null, some.map((h) => h.id))) squads.get(x.clubId)!.push(x);
    for (const host of some) {
      const v = judge(daysBetween(tomorrow, back), club, p, me, host, squads.get(host.id)!, fit.get(first(host))!);
      if (typeof v !== 'string' && hosts.length < LOAN.shown) hosts.push({ host, v });
    }
  }
  const named = await labels(tx, hosts.map((h) => h.host.id));
  return {
    currentDay: day, canManage: can.includes('contracts.manage'), startsOn: tomorrow, endsOn: shift(back, -1), wageCentsMonth: String(p.wage), blocked: no && { code: no.code, fields: no.fields ?? [] },
    clubs: hosts.map(({ host, v }) => ({ club: named.get(host.id)!, reputation: host.reputation, role: v.role, hostPaysCentsMonth: String(v.hostPaysCentsMonth), subsidyCents: String(v.subsidyCents) })),
  };
});

const agreed = (l: Loan, replayed: boolean) => ({ loanId: l.id, playerId: l.playerId, hostClubId: l.hostClubId, role: l.role, startsOn: l.startsOn, endsOn: shift(l.until, -1), subsidyCents: l.subsidyCents, recalled: l.recalled, replayed });
const manages = (can: string[]): boolean => can.includes('contracts.manage');

/** Empresta a partir de amanhã. subsidyCents é a parte do dono que a pessoa leu, paga hoje. */
export const lend = (db: Db, userId: string, clubId: string, playerId: string, r: { contractId: string; hostClubId: string; subsidyCents: string }) => act(db, userId, clubId, playerId, manages, async (d) => {
  const known = (await loansOf(d.tx, clubId, d.day)).find((l) => l.playerId === playerId && !l.recalled);
  if (known?.hostClubId === r.hostClubId && known.agreedOn === d.day) return agreed(known, true);
  if (known && known.until > d.tomorrow) throw new AppError('loan_refused', ['on_loan']);
  const { p, deal } = await own(d, playerId, r.contractId), host = d.clubs.get(r.hostClubId), back = backOn(d.day), no = await blockers(d, p, back);
  if (no) throw no;
  if (!host) throw new AppError('club_not_found');
  const at = host.teams.get('men_first'), home = d.club.teams.get(p.category)!, fit = await candidates(d.tx, at ? [home, at] : [home], d.day), me = fit.get(home)!.find((x) => x.playerId === playerId);
  if (!me) throw new AppError('player_not_transferable', ['not_started']);
  // Para o clube de uma pessoa o atleta só vai se ela pediu, e hoje ela ainda precisa poder receber e pagar.
  const person = host.control === 'human' && (await loanRequestsOf(d.tx, clubId, shift(d.day, -LENDING.answer))).some((x) => x.byPerson && !x.declined && x.validUntil >= d.day && x.playerId === playerId && x.hostClubId === host.id);
  if (person) {
    const shut = await closed(d.tx, d.universeId, d.day, host, back);
    if (shut) throw shut.code === 'window_closed' ? shut : new AppError('loan_refused', [shut.code === 'insufficient_funds' ? 'host_debt' : 'host_full']);
  }
  const v = judge(daysBetween(d.tomorrow, back), d.club, p, me, host, await marketPlayers(d.tx, d.universeId, d.day, null, host.id), at ? fit.get(at)! : [], person);
  if (typeof v === 'string') throw new AppError('loan_refused', [v]);
  if (person) await affordable({ ...d, club: host }, 0n, v.hostPaysCentsMonth).catch((e) => { throw e instanceof AppError ? new AppError('loan_refused', ['host_payroll']) : e; });
  if (v.subsidyCents !== BigInt(r.subsidyCents)) throw new AppError('version_conflict', [`subsidy:${v.subsidyCents}`]);
  await arrange(d.tx, { universeId: d.universeId, day: d.day, owner: d.club, host, player: p, wageCentsMonth: deal.wageCentsMonth, view: v });
  await audit(d.tx, userId, 'transfers.loan', `player:${playerId}`, { clubId, hostClubId: host.id, subsidyCents: String(v.subsidyCents) });
  return agreed((await loansOf(d.tx, clubId, d.day)).find((l) => l.playerId === playerId && !l.recalled)!, false);
});

/** Por que o clube não pode pegar ninguém emprestado hoje, seja quem for, ou nulo. */
async function closed(tx: Tx, universeId: string, day: string, club: MarketClub, back: string): Promise<AppError | null> {
  if (day.endsWith('-12-31')) return new AppError('window_closed', ['season_turn']);
  if (!(await currentWindow(tx, universeId, day, club.id))?.open) return new AppError('window_closed');
  if (daysBetween(shift(day, 1), back) < LOAN.least) return new AppError('loan_refused', ['too_late']);
  if (club.recovering) return new AppError('insufficient_funds', ['debt_agreement']);
  const guests = (await hostedBy(tx, club.id, day)).size;
  if (guests >= LENDING.into) return new AppError('loan_refused', ['guests_limit', `maximum:${LENDING.into}`]);
  return (await marketPlayers(tx, universeId, day, null, club.id)).filter((x) => x.category === 'men_first').length + guests >= squadMax('men_first', club.control) ? new AppError('squad_limit', ['to.maximum']) : null;
}
/** Atletas de outras pessoas do país que este clube pode pedir hoje: podem sair, e teriam lugar no profissional dele. Quem decide é o dono. */
async function askable(tx: Tx, universeId: string, day: string, me: MarketClub, clubs: ReadonlyMap<string, MarketClub>, ownerId?: string) {
  const owners = [...clubs.values()].filter((c) => c.control === 'human' && c.id !== me.id && c.country === me.country && c.teams.has('men_first') && (!ownerId || c.id === ownerId)), at = me.teams.get('men_first');
  const out: { owner: MarketClub; player: MarketPlayer; view: HostView }[] = [];
  if (!owners.length || !at) return out;
  const tomorrow = shift(day, 1), back = backOn(day), mine = await marketPlayers(tx, universeId, day, null, me.id);
  for (const owner of owners) {
    const squad = await marketPlayers(tx, universeId, day, null, owner.id), guests = await hostedBy(tx, owner.id, day);
    const fit = await candidates(tx, [...new Set([at, ...(['men_first', 'men_u20'] as const).flatMap((k) => owner.teams.get(k) ?? [])])], day);
    for (const player of squad) {
      const home = owner.teams.get(player.category), his = home && (player.category === 'men_first' || player.category === 'men_u20') && !guests.has(player.id) ? fit.get(home)?.find((x) => x.playerId === player.id) : undefined;
      if (!his || player.age < LOAN.youngest) continue;
      const view = judge(daysBetween(tomorrow, back), owner, player, his, me, mine, fit.get(at)!, true);
      if (typeof view === 'string') continue;
      const deal = await dealOn(tx, player.id, tomorrow);
      if (!deal || deal.clubId !== owner.id || deal.startsOn > day || (await blockers({ tx, universeId, day, tomorrow, club: owner, squad }, player, back))) continue;
      out.push({ owner, player, view });
    }
  }
  return out;
}
/** Atletas que outros clubes emprestariam hoje a este, até 40, dos melhores aos piores pelo que os observadores do clube enxergam: a ordem não pode contar o nível verdadeiro. */
export const loanMarket = (db: Db, userId: string, clubId: string) => snapshot(db, async (tx) => {
  const c = (await clubHeads(tx, [clubId]))[0];
  if (!c) throw new AppError('club_not_found');
  await mustSee(tx, userId, c.universeId, 'club_not_found');
  const can = await permissionsOf(tx, userId, clubId), day = c.currentDay, back = backOn(day);
  if (!can.includes('contracts.view')) throw new AppError('forbidden');
  const clubs = await marketClubs(tx, c.universeId, false), me = clubs.get(clubId)!, no = await closed(tx, c.universeId, day, me, back);
  const seed = (await tx.query<{ seed: string }>('SELECT seed::text seed FROM world.universe WHERE id = $1', [c.universeId])).rows[0]!.seed;
  const levels = (p: MarketPlayer) => { const { low, high } = sighted(seed, me, p, Number(day.slice(0, 4))); return { low, high }; };
  const best = <T extends { player: MarketPlayer }>(list: T[]) => list.map((x) => ({ ...x, level: levels(x.player) }))
    .sort((a, b) => b.level.low + b.level.high - a.level.low - a.level.high || compareText(a.player.key, b.player.key)).slice(0, 40);
  const found = best(no ? [] : await offeredTo(tx, { id: c.universeId, day }, me, clubs));
  // O que já está pedido por alguém não aparece para pedir de novo.
  const sent = (await loanRequestsBy(tx, clubId, shift(day, -LENDING.again))).filter((r) => r.byPerson), here = await hostedBy(tx, clubId, day), taken = new Set<string>();
  const people = no ? [] : await askable(tx, c.universeId, day, me, clubs);
  for (const owner of new Set(people.map((x) => x.owner.id))) for (const r of await loanRequestsOf(tx, owner, shift(day, -LENDING.again))) if (r.validUntil >= day || (r.declined && r.hostClubId === clubId)) taken.add(r.playerId);
  const toAsk = best(people.filter((x) => !taken.has(x.player.id)));
  // Pedido que venceu sem resposta continua na lista, para quem pediu saber o que houve. Só o último de cada atleta, e nunca o que virou empréstimo.
  const lent = new Set((await Promise.all(sent.filter((r) => !r.declined && r.validUntil < day).map(async (r) => (await loansOf(tx, r.ownerClubId, r.askedOn)).some((l) => l.playerId === r.playerId && l.hostClubId === clubId) ? r.id : null))));
  const waiting = sent.filter((r, i) => !here.has(r.playerId) && !lent.has(r.id) && sent.findIndex((o) => o.playerId === r.playerId) === i);
  const players = new Map((await playersOn(tx, waiting.map((r) => r.playerId), day)).map((p) => [p.id, p]));
  const profiles = await profilesOf(tx, [...found, ...toAsk].map((x) => x.player.id), day), named = await labels(tx, [...new Set([...found, ...toAsk].map((x) => x.owner.id).concat(waiting.map((r) => r.ownerClubId)))]);
  const athlete = ({ owner, player: p, view: v, level }: (typeof found)[number]) => ({
    player: { id: p.id, name: p.name, position: p.position, age: p.age }, owner: named.get(owner.id)!, reputation: owner.reputation, level, role: v.role, ...profiles.get(p.id)!,
    wageCentsMonth: String(p.wage), wePayCentsMonth: String(v.hostPaysCentsMonth), theyPayCents: String(v.subsidyCents),
  });
  return {
    currentDay: day, canManage: can.includes('contracts.manage'), startsOn: shift(day, 1), endsOn: shift(back, -1), blocked: no && { code: no.code, fields: no.fields ?? [] },
    athletes: found.map(athlete), askable: toAsk.map(athlete),
    asked: waiting.map((r) => { const p = players.get(r.playerId)!; return { requestId: r.id, player: { id: p.id, name: p.name, position: p.position as Position, age: p.age }, owner: named.get(r.ownerClubId)!, askedOn: r.askedOn, answerUntil: r.validUntil, declined: r.declined }; }),
  };
});

/** Pega emprestado a partir de amanhã. O contrato inteiro entra na folha; theyPayCents é a parte do dono, paga hoje de uma vez. */
export const borrow = (db: Db, userId: string, clubId: string, playerId: string, r: { ownerClubId: string; theyPayCents: string }) => act(db, userId, clubId, playerId, manages, async (d) => {
  const deal = async () => (await loansOf(d.tx, r.ownerClubId, d.day)).find((l) => l.playerId === playerId && l.hostClubId === clubId && !l.recalled);
  const known = await deal();
  if (known?.agreedOn === d.day) return agreed(known, true);
  const no = await closed(d.tx, d.universeId, d.day, d.club, backOn(d.day));
  if (no) throw no;
  if (!d.clubs.has(r.ownerClubId)) throw new AppError('club_not_found');
  const shut = await shutOut(d.tx, r.ownerClubId, clubId, d.day);
  if (shut) throw shut;
  const found = (await offeredTo(d.tx, { id: d.universeId, day: d.day }, d.club, d.clubs, r.ownerClubId)).find((x) => x.player.id === playerId);
  if (!found) throw new AppError('loan_refused', ['not_offered']);
  if (found.view.subsidyCents !== BigInt(r.theyPayCents)) throw new AppError('version_conflict', [`subsidy:${found.view.subsidyCents}`]);
  await affordable(d, 0n, BigInt(found.player.wage));
  await arrange(d.tx, { universeId: d.universeId, day: d.day, owner: found.owner, host: d.club, player: found.player, wageCentsMonth: String(found.player.wage), view: found.view });
  await audit(d.tx, userId, 'transfers.borrow', `player:${playerId}`, { clubId, ownerClubId: found.owner.id, subsidyCents: String(found.view.subsidyCents) });
  return agreed((await deal())!, false);
});

/** Pede a outra pessoa um atleta dela, para emprestar. Nada muda até o dono aceitar. */
export const ask = (db: Db, userId: string, clubId: string, playerId: string, r: { ownerClubId: string }) => act(db, userId, clubId, playerId, manages, async (d) => {
  const owner = d.clubs.get(r.ownerClubId);
  if (!owner || owner.id === clubId) throw new AppError('club_not_found');
  const shut = await shutOut(d.tx, owner.id, clubId, d.day);
  if (shut) throw shut;
  const about = (await loanRequestsOf(d.tx, owner.id, shift(d.day, -LENDING.again))).filter((x) => x.playerId === playerId);
  const open = about.find((x) => x.hostClubId === clubId && !x.declined && x.validUntil >= d.day);
  if (open) return { requestId: open.id, answerUntil: open.validUntil, replayed: true };
  if (about.some((x) => x.hostClubId === clubId && x.declined)) throw new AppError('loan_refused', ['declined']);
  if (about.some((x) => x.validUntil >= d.day)) throw new AppError('loan_refused', ['already_asked']);
  const no = await closed(d.tx, d.universeId, d.day, d.club, backOn(d.day));
  if (no) throw no;
  if ((await loanRequestsBy(d.tx, clubId, shift(d.day, -LENDING.answer))).filter((x) => x.byPerson && !x.declined && x.validUntil >= d.day).length >= LENDING.asking) throw new AppError('loan_refused', ['asking_limit', `maximum:${LENDING.asking}`]);
  const found = (await askable(d.tx, d.universeId, d.day, d.club, d.clubs, owner.id)).find((x) => x.player.id === playerId);
  if (!found) throw new AppError('loan_refused', ['not_offered']);
  await affordable(d, 0n, found.view.hostPaysCentsMonth);
  // Fica pendente até a pessoa responder ou a janela fechar.
  const answerUntil = (await currentWindow(d.tx, d.universeId, d.day, d.club.id))!.closesOn, requestId = await askLoan(d.tx, { universeId: d.universeId, playerId, ownerClubId: owner.id, hostClubId: clubId, askedOn: d.day, validUntil: answerUntil, byPerson: true });
  await audit(d.tx, userId, 'transfers.ask_loan', `player:${playerId}`, { clubId, ownerClubId: owner.id, requestId });
  return { requestId, answerUntil, replayed: false };
});

/** Por que o dono não pode chamar de volta hoje, ou nulo. É a mesma conta na ação e no boletim. */
function recallBlock(l: Loan, tomorrow: string, window: { open: boolean } | null, inCategory: number, max: number): AppError | null {
  if (l.recalled || l.until <= tomorrow) return new AppError('loan_refused', ['ended']);
  const from = shift(l.startsOn, LOAN.stay);
  if (tomorrow < from) return new AppError('loan_refused', ['too_soon', `retry_on:${shift(from, -1)}`]);
  if (!window?.open) return new AppError('window_closed');
  return inCategory >= max ? new AppError('squad_limit', ['to.maximum']) : null;
}

/**
 * O que a volta custa hoje. Não há multa: o dono deixa de ter a parte do salário que pagou adiantado pelos dias que o atleta não vai mais
 * ficar, e volta a pagar o salário inteiro, sem a parte de quem o recebeu.
 */
function recallCost(l: Loan, tomorrow: string): bigint {
  const total = daysBetween(l.startsOn, l.until), left = Math.max(0, Math.min(total, daysBetween(tomorrow, l.until)));
  return total > 0 ? BigInt(l.subsidyCents) * BigInt(left) / BigInt(total) : 0n;
}

/** Chama de volta a partir de amanhã, com a janela aberta. O que o dono pagou adiantado não volta. */
export const recall = (db: Db, userId: string, clubId: string, playerId: string, r: { loanId: string }) => act(db, userId, clubId, playerId, manages, async (d) => {
  const l = (await loansOf(d.tx, clubId, `${d.year - 1}-12-31`)).find((x) => x.id === r.loanId && x.playerId === playerId);
  if (!l) throw new AppError('loan_not_found');
  if (l.recalled) return agreed(l, true);
  if (l.until <= d.tomorrow) throw new AppError('loan_refused', ['ended']);
  const home = l.ownerCategory as Category;
  const no = recallBlock(l, d.tomorrow, await currentWindow(d.tx, d.universeId, d.day, clubId), d.squad.filter((x) => x.category === home).length, squadMax(home, d.club.control));
  if (no) throw no;
  if (!(await recallContract(d.tx, { playerId, owner: clubId, host: l.hostClubId, on: d.tomorrow, back: l.until }))) throw new Error(`loan ${l.id} does not match the contracts`);
  await movePlayer(d.tx, { universeId: d.universeId, playerId, teamId: d.club.teams.get(home)!, on: d.tomorrow });
  await recallLoan(d.tx, l, d.tomorrow);
  await audit(d.tx, userId, 'transfers.recall', `player:${playerId}`, { clubId, loanId: l.id });
  return agreed({ ...l, until: d.tomorrow, recalled: true }, false);
});

/** Recusa o pedido de um clube. Ninguém pede o mesmo atleta de novo por algumas semanas. */
export const decline = (db: Db, userId: string, clubId: string, playerId: string, r: { requestId: string }) => act(db, userId, clubId, playerId, manages, async (d) => {
  const q = (await loanRequestsOf(d.tx, clubId, shift(d.day, -LENDING.again))).find((x) => x.id === r.requestId && x.playerId === playerId);
  if (!q) throw new AppError('loan_not_found');
  if (q.declined) return { requestId: q.id, replayed: true };
  if (q.validUntil < d.day) throw new AppError('loan_refused', ['ended']);
  await declineLoanRequest(d.tx, q.id, d.day);
  await audit(d.tx, userId, 'transfers.decline_loan', `player:${playerId}`, { clubId, requestId: q.id });
  return { requestId: q.id, replayed: false };
});

/** Pedidos à espera que ainda dá para aceitar hoje, com a conta de hoje. O clube que já não teria lugar para ele some da lista. */
async function requests(tx: Tx, universeId: string, clubId: string, day: string) {
  const waiting = day.endsWith('-12-31') ? [] : (await loanRequestsOf(tx, clubId, shift(day, -LENDING.answer))).filter((r) => !r.declined && r.validUntil >= day);
  if (!waiting.length) return [];
  const tomorrow = shift(day, 1), back = backOn(day), clubs = await marketClubs(tx, universeId, false), club = clubs.get(clubId)!, squad = await marketPlayers(tx, universeId, day, null, clubId);
  const named = await labels(tx, waiting.map((r) => r.hostClubId)), out = [];
  for (const r of waiting) {
    const p = squad.find((x) => x.id === r.playerId), host = clubs.get(r.hostClubId)!, at = host.teams.get('men_first'), deal = p && (await dealOn(tx, p.id, tomorrow));
    if (await shutOut(tx, clubId, r.hostClubId, day)) continue;
    if (!p || !at || !deal || deal.clubId !== clubId || deal.startsOn > day || (await blockers({ tx, universeId, day, tomorrow, club, squad }, p, back))) continue;
    const person = r.byPerson && host.control === 'human';
    if (person && (await closed(tx, universeId, day, host, back))) continue;
    const home = club.teams.get(p.category)!, fit = await candidates(tx, [home, at], day), me = fit.get(home)!.find((x) => x.playerId === p.id);
    const v = me && judge(daysBetween(tomorrow, back), club, p, me, host, await marketPlayers(tx, universeId, day, null, host.id), fit.get(at)!, person);
    if (!v || typeof v === 'string') continue;
    out.push({
      requestId: r.id, contractId: deal.id, player: { id: p.id, name: p.name, position: p.position, age: p.age }, category: p.category, host: named.get(host.id)!, reputation: host.reputation, askedOn: r.askedOn, answerUntil: r.validUntil,
      role: v.role, startsOn: tomorrow, endsOn: shift(back, -1), hostPaysCentsMonth: String(v.hostPaysCentsMonth), subsidyCents: String(v.subsidyCents),
    });
  }
  return out;
}

/** Por quantos dias do mundo um empréstimo recebido é novidade. */
const ARRIVALS = 3;
/** Emprestados do clube neste ano, com o que cada um jogou e quanto evoluiu lá, e os pedidos à espera de resposta. */
export const clubLoans = (db: Db, userId: string, clubId: string) => snapshot(db, async (tx) => {
  const c = (await clubHeads(tx, [clubId]))[0];
  if (!c) throw new AppError('club_not_found');
  await mustSee(tx, userId, c.universeId, 'club_not_found');
  const can = await permissionsOf(tx, userId, clubId), day = c.currentDay;
  if (!can.includes('contracts.view')) throw new AppError('forbidden');
  const loans = await loansOf(tx, clubId, `${day.slice(0, 4)}-01-01`), values = (t: string): string => ATTRIBUTES.map((a) => `'${a}', ${t}.${a}`).join(', ');
  const { rows } = await tx.query<{ id: string; name: string; position: Position; age: number; matches: number; minutes: number; before: Attributes; now: Attributes; hurt: boolean }>(
    `SELECT l.id, p.full_name name, p.position, extract(year FROM age($2::date, p.birth_date))::int age, n.matches, n.minutes, b.v "before", w.v "now",
       EXISTS (SELECT 1 FROM medical.injury i WHERE i.player_id = p.id AND i.injured_on <= $2::date AND (i.returned_on IS NULL OR i.returned_on > $2::date)) hurt
     FROM transfers.loan l JOIN players.player p ON p.id = l.player_id
     CROSS JOIN LATERAL (SELECT count(*)::int matches, coalesce(sum(minutes), 0)::int minutes FROM academy.match_minutes m WHERE m.player_id = p.id AND m.minutes > 0
       AND m.world_day >= l.starts_on AND m.world_day < coalesce(l.recalled_on, l.ends_on) AND m.world_day <= $2::date) n
     CROSS JOIN LATERAL (SELECT json_build_object(${values('x')}) v FROM players.attribute_history x WHERE x.player_id = p.id AND x.effective_on <= l.agreed_on ORDER BY x.effective_on DESC LIMIT 1) b
     CROSS JOIN LATERAL (SELECT json_build_object(${values('x')}) v FROM players.attribute_history x WHERE x.player_id = p.id AND x.effective_on <= least($2::date, coalesce(l.recalled_on, l.ends_on)) ORDER BY x.effective_on DESC LIMIT 1) w
     WHERE l.id = ANY($1)`, [loans.map((l) => l.id), day]);
  const came = await arrivedAt(tx, clubId, shift(day, -ARRIVALS));
  // Pedido meu a uma pessoa que não deu em nada há pouco: recusado, ou o prazo passou sem resposta.
  const failed = (await loanRequestsBy(tx, clubId, shift(day, -LENDING.answer - ARRIVALS))).filter((r) => r.byPerson && (r.declined ? r.validUntil >= shift(day, -ARRIVALS) : r.validUntil < day && r.validUntil >= shift(day, -ARRIVALS)) && !came.some((l) => l.playerId === r.playerId));
  const owners = await labels(tx, [...came, ...failed].map((l) => l.ownerClubId));
  const names = new Map((await playersOn(tx, [...came, ...failed].map((l) => l.playerId), day)).map((x) => [x.id, x.name]));
  const hosts = await labels(tx, loans.map((l) => l.hostClubId)), by = new Map(rows.map((r) => [r.id, r])), tenth = (n: number): number => Math.round(n * 10) / 10;
  const window = await currentWindow(tx, c.universeId, day, clubId), tomorrow = shift(day, 1), canManage = can.includes('contracts.manage');
  const report = await loanReports(tx, loans.map((l) => l.id), day);
  const mine = loans.length ? await marketPlayers(tx, c.universeId, day, null, clubId) : [], control = loans.length ? (await marketClubs(tx, c.universeId, false)).get(clubId)!.control : 'ai';
  const recallOf = (l: Loan, home: Category) => {
    if (l.recalled || l.until <= tomorrow) return null;
    const no = recallBlock(l, tomorrow, window, mine.filter((x) => x.category === home).length, squadMax(home, control));
    return { blocked: no && { code: no.code, fields: no.fields ?? [] }, forfeitCents: String(recallCost(l, tomorrow)) };
  };
  return {
    currentDay: day, canManage, window, requests: await requests(tx, c.universeId, clubId, day),
    refused: failed.map((r) => ({ requestId: r.id, player: { id: r.playerId, name: names.get(r.playerId)! }, owner: owners.get(r.ownerClubId)!, expired: !r.declined })),
    arrivals: came.map((l) => ({ loanId: l.id, player: { id: l.playerId, name: names.get(l.playerId)! }, owner: owners.get(l.ownerClubId)!, startsOn: l.startsOn, endsOn: shift(l.until, -1) })),
    loans: loans.map((l) => {
      const r = by.get(l.id)!, keeper = r.position === 'GK', level = rating(r.now, keeper);
      return {
        loanId: l.id, player: { id: l.playerId, name: r.name, position: r.position, age: r.age }, host: hosts.get(l.hostClubId)!, role: l.role, category: l.ownerCategory as Category,
        startsOn: l.startsOn, endsOn: shift(l.until, -1), state: l.startsOn > day ? 'agreed' as const : l.until <= day ? 'ended' as const : 'running' as const, recalled: l.recalled, recallFrom: shift(l.startsOn, LOAN.stay - 1),
        wageCentsMonth: l.wageCentsMonth, subsidyCents: l.subsidyCents, matches: r.matches, minutes: r.minutes, level: tenth(level), growth: tenth(level - rating(r.before, keeper)), injured: r.hurt,
        months: report.months(l.id, keeper),
        warning: l.until <= day || r.hurt ? null : report.warning(l.id)
          ?? (stalled({ days: daysBetween(l.startsOn, day), age: r.age, growth: tenth(level - rating(r.before, keeper)) }) ? 'not_improving' as const : null),
        recall: recallOf(l, l.ownerCategory as Category),
      };
    }),
  };
});
