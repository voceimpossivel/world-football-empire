import type { Db, Tx } from '../platform/db.ts';
import { audit } from '../platform/audit.ts';
import { AppError } from '../platform/errors.ts';
import { lendPlayer, movePlayer, rating } from '../modules/academy/contract.ts';
import { clubHeads } from '../modules/clubs/contract.ts';
import { lendContract, recallContract } from '../modules/contracts/contract.ts';
import { balance, lockAccounts, openAccounts, postMany } from '../modules/finance/contract.ts';
import { injuriesOn } from '../modules/medical/contract.ts';
import { permissionsOf } from '../modules/permissions/contract.ts';
import { ATTRIBUTES } from '../modules/players/contract.ts';
import { currentWindow, loansOf, recallLoan, recordLoan, type Loan, type LoanRole } from '../modules/transfers/contract.ts';
import { act, own, type Desk } from './contracts.ts';
import { mustSee, snapshot } from './reads.ts';
import type { Attributes, Category, Position } from './universe/generate.ts';
import { candidates, pickLineup, SLOTS, type Candidate } from './world/lineup.ts';
import { marketClubs, marketPlayers } from './world/market.ts';
import { limit, usualWage, type MarketClub, type MarketPlayer } from './world/market-rules.ts';
import { compareText, SQUAD } from './world/season-plan.ts';

/**
 * Empréstimo de um atleta do clube de uma pessoa a um clube da IA do mesmo país, para jogar no profissional dele. Vale de amanhã até a véspera da
 * virada, que já o encontra em casa. Quem recebe paga o que costuma pagar a alguém desse nível; o resto do salário o dono paga hoje, de uma vez.
 */
const DAY = 86_400_000;
const shift = (day: string, n: number): string => new Date(Date.parse(`${day}T00:00:00Z`) + n * DAY).toISOString().slice(0, 10);
const daysBetween = (from: string, to: string): number => Math.round((Date.parse(to) - Date.parse(from)) / DAY);
/** least: menos dias do que isto não dá rodagem; stay: dias antes de o dono poder chamar de volta; shown: clubes mostrados. */
export const LOAN = { /** O empréstimo é para o profissional de outro clube: antes dos 18, quase nunca acontece. */ youngest: 18, least: 60, stay: 30, shown: 10 } as const;

export type HostRefusal = 'host_not_available' | 'host_abroad' | 'host_debt' | 'host_full' | 'host_no_place';
export interface HostView { role: LoanRole; subsidyCents: bigint; hostPaysCentsMonth: bigint }
/**
 * O que um clube acha de receber o atleta. O dono mostra quem ele é, então o nível é o verdadeiro. O papel sai da mesma conta que escala os clubes da
 * IA, com todos descansados: titular se entra no melhor time, rodízio se entra no segundo. Mais atrás do que isso ele não jogaria, e o clube não o quer.
 * fit: quem pode jogar hoje pelo profissional do clube.
 */
export function judge(days: number, owner: MarketClub, p: MarketPlayer, me: Candidate, host: MarketClub, squad: readonly MarketPlayer[], fit: readonly Candidate[]): HostView | HostRefusal {
  if (host.id === owner.id || host.control !== 'ai' || !host.teams.has('men_first')) return 'host_not_available';
  if (host.country !== owner.country) return 'host_abroad';
  if (host.recovering) return 'host_debt';
  const first = squad.filter((x) => x.category === 'men_first');
  if (first.length >= SQUAD.men_first.max) return 'host_full';
  const rested = [...fit, me].map((c) => ({ ...c, condition: 1 })), eleven = (from: Candidate[]): string[] => (pickLineup(from, 0) ?? []).slice(0, SLOTS.length).map((c) => c.playerId);
  const best = eleven(rested), starter = best.includes(p.id);
  // Goleiro reserva quase não joga: só vai para ser o titular.
  if (!starter && (p.position === 'GK' || !eleven(rested.filter((c) => !best.includes(c.playerId))).includes(p.id))) return 'host_no_place';
  const wage = BigInt(p.wage), usual = BigInt(Math.round(usualWage(squad, 'men_first', p.level, p.seasonAge))), hostPays = usual < wage ? usual : wage;
  return { role: starter ? 'starter' : 'rotation', hostPaysCentsMonth: hostPays, subsidyCents: (wage - hostPays) * 12n * BigInt(days) / 365n };
}

/** O que impede qualquer empréstimo do atleta hoje, seja quem for o outro clube. */
async function blockers(d: Pick<Desk, 'tx' | 'universeId' | 'day' | 'tomorrow' | 'club' | 'squad'>, p: MarketPlayer, back: string): Promise<AppError | null> {
  if (p.age < LOAN.youngest) return new AppError('loan_refused', ['under_18']);
  if (!(await currentWindow(d.tx, d.universeId, d.day, d.club.id))?.open) return new AppError('window_closed');
  if (daysBetween(d.tomorrow, back) < LOAN.least) return new AppError('loan_refused', ['too_late']);
  if ((await injuriesOn(d.tx, [p.id], d.tomorrow)).has(p.id)) return new AppError('loan_refused', ['injured']);
  const no = limit(p, d.squad, [], p.category);
  return no?.startsWith('seller.') ? new AppError('squad_limit', [no.replace('seller', 'from')]) : null;
}
/** Nome, sigla e cores, para o escudo sair igual ao das outras páginas. */
const labels = async (tx: Tx, ids: string[]) => new Map((await clubHeads(tx, ids)).map((c) => [c.id, { id: c.id, name: c.name, shortName: c.shortName, colours: c.colours }]));
const backOn = (day: string): string => `${day.slice(0, 4)}-12-31`;

/** Clubes que receberiam o atleta, primeiro onde ele seria titular e depois os maiores. blocked: por que hoje não dá, se for o caso. */
export const loanOptions = (db: Db, userId: string, clubId: string, playerId: string) => snapshot(db, async (tx) => {
  const c = (await clubHeads(tx, [clubId]))[0];
  if (!c) throw new AppError('club_not_found');
  await mustSee(tx, userId, c.universeId, 'club_not_found');
  const can = await permissionsOf(tx, userId, clubId);
  if (!can.includes('contracts.view')) throw new AppError('forbidden');
  const day = c.currentDay, tomorrow = shift(day, 1), back = backOn(day), clubs = await marketClubs(tx, c.universeId, false);
  const club = clubs.get(clubId)!, local = [...clubs.values()].filter((h) => h.id === clubId || (h.country === club.country && h.control === 'ai' && h.teams.has('men_first')));
  const all = await marketPlayers(tx, c.universeId, day, null, local.map((h) => h.id)), p = all.find((x) => x.id === playerId && x.clubId === clubId);
  if (!p) throw new AppError('player_not_found');
  const squads = new Map([...clubs.keys()].map((id) => [id, [] as MarketPlayer[]]));
  for (const x of all) squads.get(x.clubId)!.push(x);
  const no = day.endsWith('-12-31') ? new AppError('window_closed', ['season_turn']) : await blockers({ tx, universeId: c.universeId, day, tomorrow, club, squad: squads.get(clubId)! }, p, back);
  const near = no ? [] : local.filter((h) => h.control === 'ai'), home = club.teams.get(p.category)!;
  const fit = await candidates(tx, no ? [] : [home, ...near.map((h) => h.teams.get('men_first')!)], day), me = fit.get(home)?.find((x) => x.playerId === playerId);
  const hosts = !me ? [] : near.flatMap((host) => {
    const v = judge(daysBetween(tomorrow, back), club, p, me, host, squads.get(host.id)!, fit.get(host.teams.get('men_first')!)!);
    return typeof v === 'string' ? [] : [{ host, v }];
  }).sort((a, b) => Number(b.v.role === 'starter') - Number(a.v.role === 'starter') || b.host.reputation - a.host.reputation || compareText(a.host.name, b.host.name)).slice(0, LOAN.shown);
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
  let paid: string | null = null, received: string | null = null;
  if (v.subsidyCents > 0n) {
    await openAccounts(d.tx, [clubId, host.id]);
    await lockAccounts(d.tx, [clubId, host.id]);
    if ((await balance(d.tx, clubId, 'cash')) < v.subsidyCents) throw new AppError('insufficient_funds');
    const idempotencyKey = `loan:${d.day}:${p.key}`, cents = v.subsidyCents;
    const [out, into] = await postMany(d.tx, [
      { clubId, worldDay: d.day, description: `Parte do salário de ${p.name}, emprestado ao ${host.name}`, idempotencyKey, entries: [{ account: 'wages', cents }, { account: 'cash', cents: -cents }] },
      { clubId: host.id, worldDay: d.day, description: `Parte do salário de ${p.name}, paga pelo ${d.club.name}`, idempotencyKey, entries: [{ account: 'cash', cents }, { account: 'wages', cents: -cents }] },
    ]);
    if (out!.replayed || into!.replayed) throw new Error(`loan ${idempotencyKey} was already paid`);
    paid = out!.id; received = into!.id;
  }
  if (!(await lendContract(d.tx, { universeId: d.universeId, playerId, from: clubId, to: host.id, on: d.tomorrow, back, wageCentsMonth: deal.wageCentsMonth }))) throw new AppError('version_conflict');
  await lendPlayer(d.tx, { universeId: d.universeId, playerId, teamId: host.teams.get('men_first')!, on: d.tomorrow, back, backTo: d.club.teams.get(p.category)! });
  await recordLoan(d.tx, {
    universeId: d.universeId, playerId, ownerClubId: clubId, hostClubId: host.id, ownerCategory: p.category, hostCategory: 'men_first', role: v.role, agreedOn: d.day, startsOn: d.tomorrow, endsOn: back,
    wageCentsMonth: deal.wageCentsMonth, subsidyCents: String(v.subsidyCents), paidTransactionId: paid, receivedTransactionId: received,
  });
  await audit(d.tx, userId, 'transfers.loan', `player:${playerId}`, { clubId, hostClubId: host.id, subsidyCents: String(v.subsidyCents) });
  return agreed((await loansOf(d.tx, clubId, d.day)).find((l) => l.playerId === playerId && !l.recalled)!, false);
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

/** Emprestados do clube neste ano, com o que cada um jogou e quanto evoluiu lá. */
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
    currentDay: day, canManage: can.includes('contracts.manage'), window: await currentWindow(tx, c.universeId, day, clubId),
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
