import type { Db, Tx } from '../platform/db.ts';
import { audit } from '../platform/audit.ts';
import { AppError } from '../platform/errors.ts';
import { movePlayer, rating } from '../modules/academy/contract.ts';
import { clubHeads } from '../modules/clubs/contract.ts';
import { dealOn, recallContract } from '../modules/contracts/contract.ts';
import { injuriesOn } from '../modules/medical/contract.ts';
import { permissionsOf } from '../modules/permissions/contract.ts';
import { ATTRIBUTES } from '../modules/players/contract.ts';
import { currentWindow, declineLoanRequest, hostedBy, loanRequestsOf, loansOf, recallLoan, type Loan } from '../modules/transfers/contract.ts';
import { act, affordable, own, type Desk } from './contracts.ts';
import { mustSee, snapshot } from './reads.ts';
import type { Attributes, Category, Position } from './universe/generate.ts';
import { arrange, backOn, daysBetween, judge, LENDING, LOAN, offeredTo, placeIn, type HostView } from './world/lending.ts';
import { candidates } from './world/lineup.ts';
import { marketClubs, marketPlayers, profilesOf } from './world/market.ts';
import { limit, observe, type MarketClub, type MarketPlayer } from './world/market-rules.ts';
import { compareText, SQUAD } from './world/season-plan.ts';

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
  const v = judge(daysBetween(d.tomorrow, back), d.club, p, me, host, await marketPlayers(d.tx, d.universeId, d.day, null, host.id), at ? fit.get(at)! : []);
  if (typeof v === 'string') throw new AppError('loan_refused', [v]);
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
  return (await marketPlayers(tx, universeId, day, null, club.id)).filter((x) => x.category === 'men_first').length + guests >= SQUAD.men_first.max ? new AppError('squad_limit', ['to.maximum']) : null;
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
  const levels = (p: MarketPlayer) => { const { low, high } = observe(seed, me, p, Number(day.slice(0, 4))); return { low, high }; };
  const found = (no ? [] : await offeredTo(tx, { id: c.universeId, day }, me, clubs)).map((x) => ({ ...x, level: levels(x.player) }))
    .sort((a, b) => b.level.low + b.level.high - a.level.low - a.level.high || compareText(a.player.key, b.player.key)).slice(0, 40);
  const profiles = await profilesOf(tx, found.map((x) => x.player.id), day), named = await labels(tx, [...new Set(found.map((x) => x.owner.id))]);
  return {
    currentDay: day, canManage: can.includes('contracts.manage'), startsOn: shift(day, 1), endsOn: shift(back, -1), blocked: no && { code: no.code, fields: no.fields ?? [] },
    athletes: found.map(({ owner, player: p, view: v, level }) => ({
      player: { id: p.id, name: p.name, position: p.position, age: p.age }, owner: named.get(owner.id)!, reputation: owner.reputation, level, role: v.role, ...profiles.get(p.id)!,
      wageCentsMonth: String(p.wage), wePayCentsMonth: String(v.hostPaysCentsMonth), theyPayCents: String(v.subsidyCents),
    })),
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
  const found = (await offeredTo(d.tx, { id: d.universeId, day: d.day }, d.club, d.clubs, r.ownerClubId)).find((x) => x.player.id === playerId);
  if (!found) throw new AppError('loan_refused', ['not_offered']);
  if (found.view.subsidyCents !== BigInt(r.theyPayCents)) throw new AppError('version_conflict', [`subsidy:${found.view.subsidyCents}`]);
  await affordable(d, 0n, BigInt(found.player.wage));
  await arrange(d.tx, { universeId: d.universeId, day: d.day, owner: found.owner, host: d.club, player: found.player, wageCentsMonth: String(found.player.wage), view: found.view });
  await audit(d.tx, userId, 'transfers.borrow', `player:${playerId}`, { clubId, ownerClubId: found.owner.id, subsidyCents: String(found.view.subsidyCents) });
  return agreed((await deal())!, false);
});

/** Chama de volta a partir de amanhã, com a janela aberta. O que o dono pagou adiantado não volta. */
export const recall = (db: Db, userId: string, clubId: string, playerId: string, r: { loanId: string }) => act(db, userId, clubId, playerId, manages, async (d) => {
  const l = (await loansOf(d.tx, clubId, `${d.year - 1}-12-31`)).find((x) => x.id === r.loanId && x.playerId === playerId);
  if (!l) throw new AppError('loan_not_found');
  if (l.recalled) return agreed(l, true);
  if (l.until <= d.tomorrow) throw new AppError('loan_refused', ['ended']);
  const from = shift(l.startsOn, LOAN.stay);
  if (d.tomorrow < from) throw new AppError('loan_refused', ['too_soon', `retry_on:${shift(from, -1)}`]);
  if (!(await currentWindow(d.tx, d.universeId, d.day, clubId))?.open) throw new AppError('window_closed');
  const home = l.ownerCategory as Category;
  if (d.squad.filter((x) => x.category === home).length >= SQUAD[home].max) throw new AppError('squad_limit', ['to.maximum']);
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
    if (!p || !at || !deal || deal.clubId !== clubId || deal.startsOn > day || (await blockers({ tx, universeId, day, tomorrow, club, squad }, p, back))) continue;
    const home = club.teams.get(p.category)!, fit = await candidates(tx, [home, at], day), me = fit.get(home)!.find((x) => x.playerId === p.id);
    const v = me && judge(daysBetween(tomorrow, back), club, p, me, host, await marketPlayers(tx, universeId, day, null, host.id), fit.get(at)!);
    if (!v || typeof v === 'string') continue;
    out.push({
      requestId: r.id, contractId: deal.id, player: { id: p.id, name: p.name, position: p.position, age: p.age }, category: p.category, host: named.get(host.id)!, reputation: host.reputation, askedOn: r.askedOn, answerUntil: r.validUntil,
      role: v.role, startsOn: tomorrow, endsOn: shift(back, -1), hostPaysCentsMonth: String(v.hostPaysCentsMonth), subsidyCents: String(v.subsidyCents),
    });
  }
  return out;
}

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
  const hosts = await labels(tx, loans.map((l) => l.hostClubId)), by = new Map(rows.map((r) => [r.id, r])), tenth = (n: number): number => Math.round(n * 10) / 10;
  return {
    currentDay: day, canManage: can.includes('contracts.manage'), window: await currentWindow(tx, c.universeId, day, clubId), requests: await requests(tx, c.universeId, clubId, day),
    loans: loans.map((l) => {
      const r = by.get(l.id)!, keeper = r.position === 'GK', level = rating(r.now, keeper);
      return {
        loanId: l.id, player: { id: l.playerId, name: r.name, position: r.position, age: r.age }, host: hosts.get(l.hostClubId)!, role: l.role, category: l.ownerCategory as Category,
        startsOn: l.startsOn, endsOn: shift(l.until, -1), state: l.startsOn > day ? 'agreed' as const : l.until <= day ? 'ended' as const : 'running' as const, recalled: l.recalled, recallFrom: shift(l.startsOn, LOAN.stay - 1),
        wageCentsMonth: l.wageCentsMonth, subsidyCents: l.subsidyCents, matches: r.matches, minutes: r.minutes, level: tenth(level), growth: tenth(level - rating(r.before, keeper)), injured: r.hurt,
      };
    }),
  };
});
