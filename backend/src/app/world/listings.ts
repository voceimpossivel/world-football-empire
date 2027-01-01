import type { Tx } from '../../platform/db.ts';
import { listedOf, propose, type Negotiation, type Terms } from '../../modules/transfers/contract.ts';
import { Rng } from '../universe/rng.ts';
import { snubs } from './ambition.ts';
import { askPerson, contractEnd, study, type Market } from './market.ts';
import { appraiser, firstOffer, limit, MARKET, observe, purse, unfit, usualWage, value, wageRoom, wantedSize, type Buyer, type Interest, type MarketClub, type MarketPlayer } from './market-rules.ts';
import { compareText, seedOf } from './season-plan.ts';

/**
 * Os clubes da IA pelos atletas de um clube de pessoa. Cada um deles escolhe um só alvo entre milhares, e o de uma pessoa quase nunca era o escolhido:
 * em 40 dias de janela não chegava proposta nenhuma, e não havia como vender. Aqui o caminho é o inverso: para quem está à venda, procura-se comprador.
 */
export const SALES = {
  /** Chance por dia de aparecer comprador para cada atleta à venda, e de chegar uma proposta por quem não está. */
  listed: .25, unasked: .03,
  /** Quantos clubes olham de cada vez. */
  lookers: 80,
  /** Quem está à venda e ninguém disputa sai por esta parte do que vale. */
  discount: .6,
} as const;

const thousands = (cents: number): number => Math.round(cents / 1000) * 1000;
const shift = (day: string, n: number): string => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

/** Quem aproveita a venda: tem caixa, folha e vaga, e o atleta não é o pior que ele teria na posição. */
function bargain(b: Buyer, p: MarketPlayer, seller: MarketClub): { fee: number; wage: number; score: number } | null {
  const men = b.squad.filter((x) => x.category === 'men_first'), there = men.filter((x) => x.position === p.position);
  if (men.length >= wantedSize(b.club) + 2 || snubs(p, seller, b.club)) return null;
  const { low, high } = observe(b.seed, b.club, p, b.year), seen = (low + high) / 2;
  if (there.length && seen < Math.min(...there.map((x) => x.level))) return null;
  const fee = thousands(SALES.discount * value(b.rate, seen, p.seasonAge, p.position)), wage = thousands(usualWage(b.squad, 'men_first', seen, p.seasonAge));
  if (fee <= 0 || fee > purse(b) || wage > wageRoom(b, p.position)) return null;
  return { fee, wage, score: seen - (there.length ? Math.max(...there.map((x) => x.level)) : 0) };
}

export async function salesDay(tx: Tx, m: Market, u: { id: string; day: string; seed: string }, open: Negotiation[], buying: (c: MarketClub) => boolean, tried: Set<string>, shut: ReadonlyMap<string, string>): Promise<number> {
  const people = [...m.clubs.values()].filter((c) => c.control === 'human' && c.teams.has('men_first'));
  if (!people.length) return 0;
  const shop = [...m.clubs.values()].filter((c) => c.control === 'ai' && !c.recovering && c.teams.has('men_first') && buying(c));
  if (!shop.length) return 0;
  const listed = await listedOf(tx, people.map((c) => c.id));
  let made = 0;
  for (const seller of people.sort((a, b) => compareText(a.name, b.name))) {
    const squad = m.squads.get(seller.id)!, live = open.filter((n) => n.sellerClubId === seller.id && n.state === 'open');
    let room = MARKET.openPerHumanSeller - live.length;
    const men = squad.filter((p) => p.category === 'men_first' && p.age >= 18 && !p.moved && !live.some((n) => n.playerId === p.id)).sort((a, b) => compareText(a.key, b.key));
    const offered = men.filter((p) => listed.get(seller.id)?.has(p.id) && new Rng(`${u.seed}/sale/${u.day}/${p.key}`).chance(SALES.listed));
    const searches: MarketPlayer[][] = offered.map((p) => [p]);
    if (men.length && new Rng(`${u.seed}/approach/${u.day}/${seller.name}`).chance(SALES.unasked)) searches.push(men);
    for (const wanted of searches) {
      if (room <= 0) break;
      const order = (c: MarketClub): number => seedOf(u.seed, `lookers-${u.day}`, `${seller.name}/${wanted[0]!.key}/${c.name}`);
      const lookers = shop.map((c) => [c, order(c)] as const).sort((a, b) => a[1] - b[1] || compareText(a[0].name, b[0].name)).slice(0, SALES.lookers).map(([c]) => c)
        .filter((c) => !shut.has(`${c.id}/${seller.id}`) && open.filter((n) => n.buyerClubId === c.id && n.state === 'open').length < MARKET.openPerBuyer);
      await study(tx, m, lookers.map((c) => c.id));
      let best: { club: MarketClub; player: MarketPlayer; fee: number; wage: number; seasons: number; sellOnPct: number; score: number; full: boolean } | null = null;
      for (const c of lookers) {
        const b: Buyer = { club: c, squad: m.squads.get(c.id)!, money: m.money.get(c.id)!, rate: m.rate, seed: m.seed, year: m.year }, appraise = appraiser(b);
        for (const p of wanted) {
          if (tried.has(`${c.id}/${p.id}`) || unfit(p, seller.country, c.country) || limit(p, squad, b.squad, 'men_first')) continue;
          const i: Interest | null = appraise(p, seller);
          // Quem está à venda também sai para quem só quer a pechincha; a proposta cheia vem na frente.
          const low = i || !listed.get(seller.id)?.has(p.id) ? null : bargain(b, p, seller);
          const found = i ? { ...firstOffer(b, i), wage: i.wage, score: i.score, full: true } : low ? { ...low, seasons: 3, sellOnPct: 0, full: false } : null;
          if (found && (!best || (found.full && !best.full) || (found.full === best.full && found.score > best.score))) best = { club: c, player: p, ...found };
        }
      }
      if (!best) continue;
      const window = m.windowOf(best.club.id), end = shift(u.day, MARKET.answerDays);
      const terms: Terms = { feeCents: BigInt(best.fee), wageCentsMonth: BigInt(best.wage), contractUntil: contractEnd(m.year, best.seasons), sellOnPct: best.sellOnPct };
      const n = await propose(tx, {
        universeId: u.id, playerId: best.player.id, sellerClubId: seller.id, buyerClubId: best.club.id, windowCode: window.code, openedOn: u.day,
        expiresOn: end < window.closesOn ? end : window.closesOn, toCategory: 'men_first', control: 'ai', ...terms,
      });
      tried.add(`${best.club.id}/${best.player.id}`);
      open.push(n);
      await askPerson(tx, m, n);
      room--; made++;
    }
  }
  return made;
}
