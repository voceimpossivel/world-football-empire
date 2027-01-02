import { unguarded, type Decide } from './aside.ts';
import type { Tx } from '../../platform/db.ts';
import { clubDeals, signContract } from '../../modules/contracts/contract.ts';
import { closedDoors, approachesOf, currentWindow, preContractsFor, postponeDecision, recordApproach, recordPreContract, type Approach } from '../../modules/transfers/contract.ts';
import { Rng } from '../universe/rng.ts';
import { PRE_CONTRACT } from './ambition.ts';
import { lastYearOf } from './dispute.ts';
import { candidates } from './lineup.ts';
import { marketClubs, openMarket, payrollCeiling, study, type Market } from './market.ts';
import { courting, pullOf, STYLE, type EndingDeal, type MarketClub, type MarketPlayer } from './market-rules.ts';
import { moraleOn } from './morale.ts';
import { compareText, squadMax } from './season-plan.ts';

/**
 * A disputa por quem está em fim de contrato, uma vez por semana. O outro clube procura, o atleta pensa por duas semanas e então assina para o ano que
 * vem ou fica. Nesse prazo o clube atual pode renovar. O contrato novo já entra como qualquer outro, e a virada encontra o atleta no clube novo.
 */
const DAY = 86_400_000;
const shift = (day: string, n: number): string => new Date(Date.parse(`${day}T00:00:00Z`) + n * DAY).toISOString().slice(0, 10);
const weekday = (day: string): number => new Date(`${day}T00:00:00Z`).getUTCDay();
export const nextTurn = (day: string): string => `${Number(day.slice(0, 4)) + 1}-01-01`;
export const seekingOn = (day: string): boolean => day.slice(5) >= PRE_CONTRACT.opens && day.slice(5) <= PRE_CONTRACT.closes;
/** A segunda-feira em que ele decide: a primeira depois do prazo para pensar. */
export function decisionDay(day: string): string {
  const least = shift(day, PRE_CONTRACT.thinks);
  return shift(least, (8 - weekday(least)) % 7);
}
/** Está em fim de contrato e já tem idade para chegar ao profissional do outro clube na virada. */
export const ending = (p: MarketPlayer, day: string): boolean => p.until === nextTurn(day) && p.age >= 18 && p.seasonAge >= PRE_CONTRACT.youngest;

/** O que impede uma pessoa de assumir mais este salário e esta vaga no ano que vem, já contando quem continua, quem assinou e, em `pending`, quem ainda decide. */
export async function noRoom(tx: Tx, clubId: string, day: string, squad: readonly MarketPlayer[], pending: readonly Pick<Approach, 'playerId' | 'wageCentsMonth'>[], wage: bigint): Promise<'payroll' | 'squad' | null> {
  const next = nextTurn(day), deals = await clubDeals(tx, clubId, next), here = new Map(squad.map((p) => [p.id, p]));
  // Quem tem contrato para o ano que vem e não está no elenco de hoje assinou pré-contrato: vem para o profissional.
  const men = deals.filter((d) => (here.get(d.playerId)?.category ?? 'men_first') === 'men_first').length;
  // Só o clube de uma pessoa passa por aqui: a IA planeja o próprio elenco.
  if (men + pending.length >= squadMax('men_first', 'human')) return 'squad';
  const sum = [...deals, ...pending].reduce((n, d) => n + BigInt(d.wageCentsMonth), 0n);
  return sum + wage > await payrollCeiling(tx, clubId) ? 'payroll' : null;
}
/** Moral de alguns atletas do mesmo clube. */
export async function moraleIn(tx: Tx, club: MarketClub, players: readonly MarketPlayer[], day: string): Promise<Map<string, number>> {
  const teams = [...new Set(players.map((p) => club.teams.get(p.category)!))];
  if (!teams.length) return new Map();
  const m = await moraleOn(tx, await candidates(tx, teams, day), day);
  return new Map(players.map((p) => [p.id, m.of(club.teams.get(p.category)!, p.id)]));
}

export interface PreContractDay { approaches: number; signed: number; stayed: number }
export async function preContractDay(tx: Tx, u: { id: string; day: string; seed: string }, decide: Decide = unguarded): Promise<PreContractDay> {
  const out: PreContractDay = { approaches: 0, signed: 0, stayed: 0 };
  // Fora da segunda-feira só há o que fazer se uma decisão ficou para hoje.
  if (u.day.slice(5) < PRE_CONTRACT.opens) return out;
  const window = await currentWindow(tx, u.id, u.day), year = Number(u.day.slice(0, 4)), next = nextTurn(u.day);
  if (!window) return out;
  const all = await approachesOf(tx, u.id, year), due = all.filter((a) => a.decidesOn === u.day);
  const clubs = await marketClubs(tx, u.id, true);
  const looking = weekday(u.day) !== 1 || !seekingOn(u.day) ? [] : [...clubs.values()].filter((c) => c.control === 'ai' && !c.recovering && c.teams.has('men_first') && new Rng(`${u.seed}/ending/${u.day}/${c.name}`).chance(STYLE[c.profile].drive * PRE_CONTRACT.weekly));
  if (!due.length && !looking.length) return out;
  const m = await openMarket(tx, u, window, clubs), signed = await preContractsFor(tx, u.id, next), taken = new Set(signed.map((s) => s.playerId));
  const count = (list: Iterable<string>): Map<string, number> => { const n = new Map<string, number>(); for (const x of list) n.set(x, (n.get(x) ?? 0) + 1); return n; };
  const left = count(signed.map((s) => s.fromClubId)), came = count(signed.map((s) => s.toClubId));

  // 1. Quem decide hoje, por nome: a ordem importa quando dois querem a última vaga de um clube.
  const byPlayer = new Map<string, Approach[]>();
  for (const a of due) byPlayer.set(a.playerId, [...(byPlayer.get(a.playerId) ?? []), a]);
  const deciding = [...byPlayer.keys()].flatMap((id) => m.players.get(id) ?? []).filter((p) => ending(p, u.day) && !taken.has(p.id)).sort((a, b) => compareText(a.key, b.key));
  for (const p of deciding) {
    const from = clubs.get(p.clubId)!, squad = m.squads.get(from.id)!, offers = byPlayer.get(p.id)!.filter((a) => a.fromClubId === from.id);
    const morale = from.control === 'human' ? (await moraleIn(tx, from, [p], u.day)).get(p.id)! : 0;
    // Quem já não quer ficar aceita a melhor proposta, mesmo que ela não o puxasse por si.
    const quits = (await lastYearOf(tx, u, from, squad, clubs)).get(p.id)?.state === 'leaves';
    const best = offers.map((a) => ({ a, to: clubs.get(a.toClubId)!, pull: pullOf(m.seed, year, p, from, squad, clubs.get(a.toClubId)!, Number(a.wageCentsMonth), morale) }))
      .filter((x) => quits || x.pull > 0).sort((x, y) => y.pull - x.pull || compareText(x.to.name, y.to.name));
    let signer: MarketClub | null = null;
    // No último dia do ano não há amanhã para onde adiar: a falha segura o dia.
    const decided = await decide('pre_contract_decision', async () => {
      // Um clube da IA não perde meio time de uma vez: depois de alguns, ele faz de tudo para segurar os outros.
      if (from.control === 'human' || (left.get(from.id) ?? 0) < PRE_CONTRACT.departures) for (const { a, to } of best) {
        if (to.recovering || (to.control === 'human' && await noRoom(tx, to.id, u.day, m.squads.get(to.id)!, [], BigInt(a.wageCentsMonth)))) continue;
        await signContract(tx, { universeId: u.id, clubId: to.id, playerId: p.id, on: next, until: a.contractUntil, wageCentsMonth: a.wageCentsMonth });
        await recordPreContract(tx, a, u.day, next);
        signer = to;
        break;
      }
    }, { skippable: !u.day.endsWith('-12-31'), onSkip: () => postponeDecision(tx, u.id, p.id, u.day, shift(u.day, 1)) });
    if (!decided) continue;
    const to = signer as MarketClub | null;
    if (to) { taken.add(p.id); left.set(from.id, (left.get(from.id) ?? 0) + 1); came.set(to.id, (came.get(to.id) ?? 0) + 1); out.signed++; } else out.stayed++;
  }

  // 2. Os clubes da IA procuram. Quem já foi procurado e ficou não é incomodado de novo no mesmo ano; a mais de um clube ao mesmo tempo, sim.
  if (!looking.length) return out;
  const approaches = out.approaches;
  const sought = await decide('pre_contracts', async () => {
    await study(tx, m, looking.map((c) => c.id));
    const waiting = all.filter((a) => a.decidesOn !== null && a.decidesOn > u.day), asked = count(waiting.map((a) => a.toClubId)), courted = count(waiting.map((a) => a.fromClubId));
    const settled = new Set(all.filter((a) => a.outcome === 'listening' && a.decidesOn! <= u.day).map((a) => a.playerId)), tried = new Set(all.map((a) => `${a.toClubId}/${a.playerId}`));
    const pool = [...m.players.values()].filter((p) => p.category !== 'men_u17' && p.category !== 'men_u15' && ending(p, u.day) && !taken.has(p.id) && !settled.has(p.id)).sort((a, b) => compareText(a.key, b.key));
    const order = (c: MarketClub): number => new Rng(`${u.seed}/ending-order/${u.day}/${c.name}`).unit();
    const turn = looking.map((x) => [x, order(x)] as const).sort((a, b) => a[1] - b[1] || compareText(a[0].name, b[0].name)).map(([x]) => x);
    const picks = new Map(turn.map((c) => [c.id, courting(buyerIn(m, c.id))]));
    const full = (c: MarketClub): boolean => (came.get(c.id) ?? 0) + (asked.get(c.id) ?? 0) >= PRE_CONTRACT.arrivals;
    const gone = (p: MarketPlayer): boolean => (left.get(p.clubId) ?? 0) + (courted.get(p.clubId) ?? 0) >= PRE_CONTRACT.departures;
    const shut = await closedDoors(tx, u.id, u.day);
    const approach = async (c: MarketClub, d: EndingDeal): Promise<void> => {
      if (shut.has(`${c.id}/${d.player.clubId}`)) return;
      await recordApproach(tx, {
        universeId: u.id, playerId: d.player.id, fromClubId: d.player.clubId, toClubId: c.id, control: 'ai', madeOn: u.day, attempt: 1, wageCentsMonth: String(d.wage), contractUntil: `${d.until}-01-01`,
        outcome: 'listening', decidesOn: decisionDay(u.day), reason: null, askedWageCentsMonth: null, askedUntil: null,
      });
      tried.add(`${c.id}/${d.player.id}`); asked.set(c.id, (asked.get(c.id) ?? 0) + 1);
      courted.set(d.player.clubId, (courted.get(d.player.clubId) ?? 0) + 1);
      out.approaches++;
    };
    // Os melhores do mundo em último ano são cobiçados: em vez de esperar que sejam o alvo número um de um clube, procura-se para cada um quem lhe pague mais.
    // Sem isto, cada clube escolhia um só entre milhares, e quase nenhum craque era sequer procurado.
    const best = new Set([...m.players.values()].sort((a, b) => b.level - a.level || compareText(a.key, b.key)).slice(0, PRE_CONTRACT.coveted).map((p) => p.id));
    // O bom jogador de um clube de pessoa que cobra algo no último ano também se oferece ao mercado.
    for (const c of clubs.values()) if (c.control === 'human') for (const [id, x] of await lastYearOf(tx, u, c, m.squads.get(c.id) ?? [], clubs)) if (x.state !== 'calm') best.add(id);
    const busy = new Set(waiting.map((a) => a.playerId));
    for (const p of pool.filter((x) => best.has(x.id) && !busy.has(x.id)).sort((a, b) => b.level - a.level || compareText(a.key, b.key))) {
      if (gone(p)) continue;
      let top: { c: MarketClub; d: EndingDeal } | null = null;
      for (const c of turn) {
        if (full(c) || tried.has(`${c.id}/${p.id}`)) continue;
        const d = picks.get(c.id)!([p], clubs, m.squads);
        if (d && (!top || d.wage > top.d.wage)) top = { c, d };
      }
      if (top) await approach(top.c, top.d);
    }
    for (const c of turn) {
      if (full(c)) continue;
      const d = picks.get(c.id)!(pool.filter((p) => !tried.has(`${c.id}/${p.id}`) && !gone(p)), clubs, m.squads);
      if (d) await approach(c, d);
    }
  });
  if (!sought) out.approaches = approaches;
  return out;
}
const buyerIn = (m: Market, id: string) => ({ club: m.clubs.get(id)!, squad: m.squads.get(id)!, money: m.money.get(id)!, rate: m.rate, seed: m.seed, year: m.year });
