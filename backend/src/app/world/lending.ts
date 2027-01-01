import type { Tx } from '../../platform/db.ts';
import { AppError } from '../../platform/errors.ts';
import { lendPlayer } from '../../modules/academy/contract.ts';
import { lendContract } from '../../modules/contracts/contract.ts';
import { balance, lockAccounts, openAccounts, postMany } from '../../modules/finance/contract.ts';
import { closedDoors, askLoan, countryWindows, currentWindow, loanRequestsOf, loansOn, recordLoan, type LoanRole } from '../../modules/transfers/contract.ts';
import { candidates, familiarity, pickLineup, rating, SLOTS, type Candidate } from './lineup.ts';
import { marketClubs, marketPlayers } from './market.ts';
import { limit, usualWage, type MarketClub, type MarketPlayer } from './market-rules.ts';
import { compareText, SQUAD, squadMax } from './season-plan.ts';

/** Empréstimo: o que é comum ao clube de uma pessoa (../loans.ts) e aos clubes da IA, que emprestam entre si aqui. */
const DAY = 86_400_000;
const shift = (day: string, n: number): string => new Date(Date.parse(`${day}T00:00:00Z`) + n * DAY).toISOString().slice(0, 10);
export const daysBetween = (from: string, to: string): number => Math.round((Date.parse(to) - Date.parse(from)) / DAY);
export const backOn = (day: string): string => `${day.slice(0, 4)}-12-31`;
/** least: menos dias do que isto não dá rodagem; stay: dias antes de o dono poder chamar de volta; shown: clubes mostrados. */
export const LOAN = { /** O empréstimo é para o profissional de outro clube: antes dos 18, quase nunca acontece. */ youngest: 18, least: 60, stay: 30, shown: 10 } as const;

/** Quando o empréstimo não rende: depois de meio ano fora, quem ainda está na idade de crescer e não subiu de nível. */
export const STALLED = { days: 180, age: 23 } as const;
export const stalled = (l: { days: number; age: number; growth: number }): boolean => l.days >= STALLED.days && l.age <= STALLED.age && l.growth <= 0;

export type HostRefusal = 'host_not_available' | 'host_abroad' | 'host_debt' | 'host_full' | 'host_no_place';
export interface HostView { role: LoanRole; subsidyCents: bigint; hostPaysCentsMonth: bigint }
/** Onde o atleta entraria no profissional de quem o recebe, com todos descansados; nulo se não jogaria. */
export function placeIn(p: Pick<MarketPlayer, 'id' | 'position'>, me: Candidate, fit: readonly Candidate[]): LoanRole | null {
  const rested = [...fit, me].map((c) => ({ ...c, condition: 1 })), eleven = (from: Candidate[]): string[] => (pickLineup(from, 0) ?? []).slice(0, SLOTS.length).map((c) => c.playerId);
  const best = eleven(rested);
  if (best.includes(p.id)) return 'starter';
  // Goleiro reserva quase não joga: só vai para ser o titular.
  return p.position !== 'GK' && eleven(rested.filter((c) => !best.includes(c.playerId))).includes(p.id) ? 'rotation' : null;
}
/**
 * O papel prometido no empréstimo é cumprido: quem foi para ser titular e jogou menos de `starter` minutos nos últimos `games` jogos da equipe, ou
 * para rodízio e menos de `rotation`, entra de titular. Sem isso o clube que recebe contrata alguém melhor, ou prefere outro por pouco, e o garoto
 * passa meses parado. Quem foi para o banco não tem vez prometida. Só em jogo de liga ou amistoso, e só com escalação que ninguém salvou.
 */
export const TURN = { games: 3, starter: 225, rotation: 45 } as const;
export async function owedTurns(tx: Tx, teamIds: readonly string[], day: string): Promise<Map<string, Set<string>>> {
  const { rows } = await tx.query<{ team: string; player: string }>(
    `SELECT t.id team, l.player_id player FROM transfers.loan l JOIN clubs.team t ON t.club_id = l.host_club_id AND t.category = l.host_category
     WHERE t.id = ANY($1::bigint[]) AND l.starts_on <= $2::date AND coalesce(l.recalled_on, l.ends_on) > $2::date
       AND coalesce((SELECT sum(n.minutes) FROM (SELECT m.id FROM calendar.team_day d JOIN matches.match m ON m.fixture_id = d.fixture_id AND m.status = 'completed'
         WHERE d.team_id = t.id AND d.world_day < $2::date AND d.world_day >= l.starts_on ORDER BY d.world_day DESC LIMIT $3) g
         JOIN academy.match_minutes n ON n.match_id = g.id AND n.player_id = l.player_id), 0) < CASE l.role WHEN 'starter' THEN $4::int WHEN 'rotation' THEN $5::int ELSE 0 END`, [teamIds, day, TURN.games, TURN.starter, TURN.rotation]);
  const out = new Map<string, Set<string>>();
  for (const r of rows) out.set(r.team, (out.get(r.team) ?? new Set()).add(r.player));
  return out;
}
/** Um por jogo entra de titular no lugar do mais fraco da posição dele, que vai para o banco. Goleiro não reveza, e ninguém entra improvisado em outra linha. */
export function giveTurn(xi: readonly Candidate[], squad: readonly Candidate[], owed: ReadonlySet<string>): Candidate[] {
  const out = [...xi], at = (c: Candidate): string => (c.position === 'DM' || c.position === 'AM' ? 'CM' : c.position);
  for (const me of squad.filter((c) => owed.has(c.playerId) && c.position !== 'GK').sort((a, b) => rating(b, at(b)) - rating(a, at(a)))) {
    if (out.slice(0, SLOTS.length).some((c) => c.playerId === me.playerId)) continue;
    const near = out.slice(1, SLOTS.length).map((c, i) => ({ c, i: i + 1, fit: familiarity(me, at(c)) })).filter((x) => x.fit >= .95 && !owed.has(x.c.playerId))
      .sort((a, b) => b.fit - a.fit || rating(a.c, at(a.c)) - rating(b.c, at(b.c)))[0];
    if (!near) continue;
    const bench = out.findIndex((c) => c.playerId === me.playerId);
    if (bench >= 0) out[bench] = near.c;
    else if (out.length > SLOTS.length) out[out.length - 1] = near.c;
    out[near.i] = me;
    break;
  }
  return out;
}
/**
 * O que um clube acha de receber o atleta. O dono mostra quem ele é, então o nível é o verdadeiro. O papel sai da mesma conta que escala os clubes da
 * IA, com todos descansados: titular se entra no melhor time, rodízio se entra no segundo. Mais atrás do que isso ele não jogaria, e o clube não o quer.
 * fit: quem pode jogar hoje pelo profissional do clube. person: quem recebe é uma pessoa, que já decidiu querer.
 */
export function judge(days: number, owner: MarketClub, p: MarketPlayer, me: Candidate, host: MarketClub, squad: readonly MarketPlayer[], fit: readonly Candidate[], person = false): HostView | HostRefusal {
  if (host.id === owner.id || (host.control !== 'ai' && !person) || !host.teams.has('men_first')) return 'host_not_available';
  if (host.country !== owner.country) return 'host_abroad';
  if (host.recovering) return 'host_debt';
  const first = squad.filter((x) => x.category === 'men_first');
  if (first.length >= squadMax('men_first', host.control)) return 'host_full';
  // Entre pessoas quem decide é quem cede: o mais fraco também vai, e a proposta diz que é para o banco. O clube da IA só recebe quem jogaria.
  const role = placeIn(p, me, fit) ?? (person ? 'bench' as const : null);
  if (!role) return 'host_no_place';
  const wage = BigInt(p.wage), usual = BigInt(Math.round(usualWage(squad, 'men_first', p.level, p.seasonAge))), hostPays = usual < wage ? usual : wage;
  return { role, hostPaysCentsMonth: hostPays, subsidyCents: (wage - hostPays) * 12n * BigInt(days) / 365n };
}


/** Grava o acordo: dinheiro do dono, contrato, elenco e registro, na transação de quem chama. */
export async function arrange(tx: Tx, a: { universeId: string; day: string; owner: MarketClub; host: MarketClub; player: MarketPlayer; wageCentsMonth: string; view: HostView }): Promise<void> {
  const { universeId, day, owner, host, player: p, view: v } = a, on = shift(day, 1), back = backOn(day);
  let paid: string | null = null, received: string | null = null;
  if (v.subsidyCents > 0n) {
    await openAccounts(tx, [owner.id, host.id]);
    await lockAccounts(tx, [owner.id, host.id]);
    if ((await balance(tx, owner.id, 'cash')) < v.subsidyCents) throw new AppError('insufficient_funds');
    const idempotencyKey = `loan:${day}:${p.key}`, cents = v.subsidyCents;
    const [out, into] = await postMany(tx, [
      { clubId: owner.id, worldDay: day, description: `Parte do salário de ${p.name}, emprestado ao ${host.name}`, idempotencyKey, entries: [{ account: 'wages', cents }, { account: 'cash', cents: -cents }] },
      { clubId: host.id, worldDay: day, description: `Parte do salário de ${p.name}, paga pelo ${owner.name}`, idempotencyKey, entries: [{ account: 'cash', cents }, { account: 'wages', cents: -cents }] },
    ]);
    if (out!.replayed || into!.replayed) throw new Error(`loan ${idempotencyKey} was already paid`);
    paid = out!.id; received = into!.id;
  }
  if (!(await lendContract(tx, { universeId, playerId: p.id, from: owner.id, to: host.id, on, back, wageCentsMonth: a.wageCentsMonth }))) throw new AppError('version_conflict');
  await lendPlayer(tx, { universeId, playerId: p.id, teamId: host.teams.get('men_first')!, on, back, backTo: owner.teams.get(p.category)! });
  await recordLoan(tx, {
    universeId, playerId: p.id, ownerClubId: owner.id, hostClubId: host.id, ownerCategory: p.category, hostCategory: 'men_first', role: v.role, agreedOn: day, startsOn: on, endsOn: back,
    wageCentsMonth: a.wageCentsMonth, subsidyCents: String(v.subsidyCents), paidTransactionId: paid, receivedTransactionId: received,
  });
}

/** oldest: idade que completa no ano; out e into: quantos um clube tem fora e recebe ao mesmo tempo; look: quantos garotos o clube oferece por semana. asks: pedidos à espera no clube de uma pessoa; answer: dias para responder; again: dias até alguém pedir o mesmo atleta outra vez. */
export const LENDING = { oldest: 22, out: 2, into: 2, look: 4, asks: 2, /** Pedidos de uma pessoa a outras, à espera ao mesmo tempo. */ asking: 4, /** Para uma pessoa, o dono também cede reservas mais velhos, até esta idade, e até esta quantidade. */ reserve: 31, reserves: 2, answer: 6, /** O pedido vale seis dias; trinta depois do não (ou do prazo), pode voltar. */ again: 36, /** Quanto a reputação do clube de uma pessoa pode ficar abaixo da do melhor destino do garoto. */ below: 5 } as const;
const largest = (cs: MarketClub[]): MarketClub[] => cs.sort((a, b) => b.reputation - a.reputation || compareText(a.name, b.name));
/** Quem sairia e quem receberia hoje, entre os clubes dados. Todos têm profissional e janela aberta. */
async function board(tx: Tx, universeId: string, day: string, clubs: readonly MarketClub[]) {
  const back = backOn(day), days = daysBetween(shift(day, 1), back);
  const running = await loansOn(tx, universeId, day), count = (k: 'ownerClubId' | 'hostClubId', id: string): number => running.filter((l) => l[k] === id).length;
  const squads = new Map<string, MarketPlayer[]>();
  for (const p of await marketPlayers(tx, universeId, day, null, clubs.map((c) => c.id))) squads.set(p.clubId, [...(squads.get(p.clubId) ?? []), p]);
  const fit = await candidates(tx, clubs.flatMap((c) => ['men_first', 'men_u20'].flatMap((k) => c.teams.get(k as 'men_first') ?? [])), day);
  const byCountry = new Map<string, MarketClub[]>();
  for (const c of [...clubs].sort((a, b) => b.reputation - a.reputation || compareText(a.name, b.name))) byCountry.set(c.country, [...(byCountry.get(c.country) ?? []), c]);
  // Conta barata antes de judge(): quem não é melhor do que nenhum titular, na vaga dele, não seria titular.
  const elevens = new Map<string, Candidate[]>(), rested = (id: string): Candidate[] => (fit.get(id) ?? []).map((c) => ({ ...c, condition: 1 }));
  const beats = (c: Candidate, team: string): boolean => {
    if (!elevens.has(team)) elevens.set(team, (pickLineup(rested(team), 0) ?? []).slice(0, SLOTS.length));
    const eleven = elevens.get(team)!;
    return !eleven.length || eleven.some((x, i) => rating({ ...c, condition: 1 }, SLOTS[i]!) > rating(x, SLOTS[i]!));
  };
  /** Quem o clube deixaria sair: não entraria no primeiro nem no segundo time dele. Na virada a IA renova com quem voltou; a uma pessoa, só se pede quem tem contrato para o ano seguinte. */
  const spare = (owner: MarketClub, older = false): MarketPlayer[] => {
    const squad = squads.get(owner.id) ?? [], first = rested(owner.teams.get('men_first')!);
    const best = (pickLineup(first, 0) ?? []).slice(0, SLOTS.length).map((c) => c.playerId), second = (pickLineup(first.filter((c) => !best.includes(c.playerId)), 0) ?? []).slice(0, SLOTS.length).map((c) => c.playerId), needed = new Set([...best, ...second]);
    const spareKeeper = squad.filter((p) => p.position === 'GK' && p.category === 'men_first').length > 3;
    const out = squad.filter((p) => (p.position !== 'GK' || p.category === 'men_u20' || spareKeeper) && p.age >= LOAN.youngest && p.seasonAge <= (older ? LENDING.reserve : LENDING.oldest) && (p.category === 'men_u20' || p.category === 'men_first') && !p.moved && p.until > (owner.control === 'ai' ? back : shift(back, 1)) && !needed.has(p.id) && !limit(p, squad, [], p.category)?.startsWith('seller.'))
      .sort((a, b) => b.level - a.level || compareText(a.key, b.key));
    // Os garotos têm as vagas deles; os reservas mais velhos entram à parte, para não tomá-las.
    const young = out.filter((p) => p.seasonAge <= LENDING.oldest).slice(0, LENDING.look);
    return older ? [...young, ...out.filter((p) => p.seasonAge > LENDING.oldest).slice(0, LENDING.reserves)] : young;
  };
  /**
   * O que `host` acha de receber o atleta, se o dono também aceitar. Entre clubes da IA e para um clube menor: um lugar de titular hoje. Uma pessoa
   * num clube maior do que o do dono também leva quem só entraria no rodízio: a liga mais forte já vale para o dono.
   */
  const place = (owner: MarketClub, p: MarketPlayer, me: Candidate, host: MarketClub): HostView | null => {
    const bigger = host.reputation > owner.reputation;
    if (host.id === owner.id || (bigger && host.control !== 'human') || count('hostClubId', host.id) >= LENDING.into || (squads.get(host.id) ?? []).filter((x) => x.category === 'men_first').length + count('hostClubId', host.id) >= squadMax('men_first', host.control)) return null;
    if (!bigger && !beats(me, host.teams.get('men_first')!)) return null;
    const view = judge(days, owner, p, me, host, squads.get(host.id) ?? [], fit.get(host.teams.get('men_first')!) ?? [], host.control === 'human');
    return typeof view !== 'string' && (bigger || view.role === 'starter') ? view : null;
  };
  /** Do maior para o menor, os clubes da IA que o receberiam. */
  function* hosts(owner: MarketClub, p: MarketPlayer, me: Candidate): Generator<{ host: MarketClub; view: HostView }> {
    for (const host of byCountry.get(owner.country)!) {
      const view = host.control === 'ai' ? place(owner, p, me, host) : null;
      if (view) yield { host, view };
    }
  }
  const fitOf = (owner: MarketClub, p: MarketPlayer): Candidate | undefined => fit.get(owner.teams.get(p.category)!)?.find((c) => c.playerId === p.id);
  return { running, count, squads, fit, elevens, spare, place, hosts, fitOf };
}

/**
 * Uma vez por semana, com a janela aberta, cada clube da IA procura onde pôr para jogar um atleta de 18 a 22 anos que não tem lugar no próprio
 * profissional. Só vale se ele for titular num clube que não seja maior do que o dele; entre os
 * que o querem, vai para o de maior reputação. Um por clube e por semana. O terceiro goleiro fica: só sai o que passa dos três.
 * Pelo atleta do clube de uma pessoa, a mesma procura vira um pedido, que ela responde até a terça seguinte.
 */
export async function lendingDay(tx: Tx, u: { id: string; day: string }): Promise<number> {
  if (new Date(`${u.day}T00:00:00Z`).getUTCDay() !== 3) return 0;
  const common = daysBetween(shift(u.day, 1), backOn(u.day)) < LOAN.least ? null : await currentWindow(tx, u.id, u.day);
  if (!common) return 0;
  const own = await countryWindows(tx, u.id, u.day), clubs = await marketClubs(tx, u.id, true);
  const open = [...clubs.values()].filter((c) => (own.get(c.country) ?? common).open && c.teams.has('men_first'));
  const lenders = open.filter((c) => c.control === 'ai' && !c.recovering);
  if (!lenders.length) return 0;
  const { running, count, squads, fit, elevens, spare, hosts, fitOf } = await board(tx, u.id, u.day, open);
  let made = 0;
  for (const owner of largest([...lenders])) {
    if (count('ownerClubId', owner.id) >= LENDING.out) continue;
    offer: for (const p of spare(owner)) {
      const me = fitOf(owner, p);
      if (!me) continue;
      for (const { host, view } of hosts(owner, p, me)) {
        if (view.subsidyCents > 0n && (await balance(tx, owner.id, 'cash')) < view.subsidyCents) continue;
        await arrange(tx, { universeId: u.id, day: u.day, owner, host, player: p, wageCentsMonth: String(p.wage), view });
        running.push({ ownerClubId: owner.id, hostClubId: host.id });
        squads.set(owner.id, squads.get(owner.id)!.filter((x) => x !== p));
        const at = host.teams.get('men_first')!;
        elevens.delete(at);
        fit.set(at, [...(fit.get(at) ?? []), { ...me, homeTeamId: at }]); // o próximo já disputa vaga com ele
        made++;
        break offer;
      }
    }
  }
  // Depois dos acordos do dia, e sem mexer neles: o que uma pessoa tem para emprestar não muda o que os outros clubes fazem hoje.
  const shut = await closedDoors(tx, u.id, u.day);
  for (const owner of largest(open.filter((c) => c.control === 'human'))) {
    const recent = await loanRequestsOf(tx, owner.id, shift(u.day, -LENDING.again)), asked = new Set(recent.map((r) => r.playerId));
    if (recent.filter((r) => !r.byPerson && !r.declined && r.validUntil >= u.day).length >= LENDING.asks) continue; // pedido de amigo não tira a vez da IA
    for (const p of spare(owner)) {
      const me = asked.has(p.id) ? undefined : fitOf(owner, p), found = me && hosts(owner, p, me).next().value;
      if (!found || shut.has(`${found.host.id}/${owner.id}`)) continue;
      await askLoan(tx, { universeId: u.id, playerId: p.id, ownerClubId: owner.id, hostClubId: found.host.id, askedOn: u.day, validUntil: shift(u.day, LENDING.answer) });
      break;
    }
  }
  return made;
}

export interface Offered { owner: MarketClub; player: MarketPlayer; view: HostView }
/**
 * Atletas que os clubes da IA do país emprestariam hoje ao clube de uma pessoa: quem sobra no dono (garotos e, à parte, reservas) e jogaria nela, como
 * titular se o clube dela não é maior que o do dono, no rodízio se é. O dono olha também os outros destinos: se um clube bem maior que o dela escalaria o
 * atleta, é para lá que ele prefere mandar. Quem chama já conferiu a janela. ownerId: só os deste clube.
 */
export async function offeredTo(tx: Tx, u: { id: string; day: string }, me: MarketClub, clubs: ReadonlyMap<string, MarketClub>, ownerId?: string): Promise<Offered[]> {
  const owners = largest([...clubs.values()].filter((c) => c.control === 'ai' && c.country === me.country && !c.recovering && c.id !== me.id && c.teams.has('men_first') && (!ownerId || c.id === ownerId)));
  if (!owners.length || !me.teams.has('men_first') || me.recovering) return [];
  const b = await board(tx, u.id, u.day, [...clubs.values()].filter((c) => c.country === me.country && c.teams.has('men_first'))), out: Offered[] = [];
  for (const owner of owners) if (b.count('ownerClubId', owner.id) < LENDING.out) for (const player of b.spare(owner, true)) {
    const fit = b.fitOf(owner, player), view = fit && b.place(owner, player, fit, me);
    if (!view || (b.hosts(owner, player, fit).next().value?.host.reputation ?? 0) > me.reputation + LENDING.below) continue;
    if ((view.subsidyCents === 0n || (await balance(tx, owner.id, 'cash')) >= view.subsidyCents)) out.push({ owner, player, view });
  }
  return out;
}
