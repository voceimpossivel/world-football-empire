import type { Tx } from '../../platform/db.ts';
import { lockAccounts, openAccounts, postMany } from '../../modules/finance/contract.ts';
import { formationOf, owedOnSale, recordLevy, type LevyKind } from '../../modules/transfers/contract.ts';
import { clubsNamed } from '../../modules/clubs/contract.ts';
import { CAREERS, careerOf } from '../universe/real-career.ts';
import { compareText } from './season-plan.ts';

/**
 * Quem mais recebe numa venda, como na vida real. Percentual combinado antes (sell-on): o clube que guardou parte recebe quando o atleta é revendido.
 * Solidariedade, em pontos-base do valor por ano de formação: entre clubes do Brasil, a Lei Geral do Esporte (14.597/2023, art. 102: até 6%, dos 12 aos 19
 * anos); entre países, o mecanismo da FIFA (até 5%, dos 12 aos 23). Venda dentro de outro país não paga. Quem vende e quem compra ficam com a própria parte.
 */
export const SOLIDARITY = {
  brazil: (age: number): number => (age <= 13 ? 50 : age <= 17 ? 100 : age <= 19 ? 50 : 0),
  abroad: (age: number): number => (age <= 15 ? 25 : 50),
} as const;

export interface Sale { universeId: string; day: string; negotiationId: string; player: { id: string; key: string; name: string }; feeCents: bigint; sellerClubId: string; buyerClubId: string }
export interface Due { kind: LevyKind; clubId: string; cents: bigint; pct: number }

/**
 * Onde o atleta se formou, por idade: o que o mundo registrou e, para o atleta de verdade, o que veio antes dele na carreira gravada
 * (Wikipédia e Wikidata), só com ano conhecido e clube que está no jogo. fromSource marca o que veio de lá.
 */
export async function formation(tx: Tx, playerId: string, day: string): Promise<{ age: number; clubId: string; fromSource: boolean }[]> {
  const out = new Map((await formationOf(tx, playerId, day)).map((f) => [f.age, { ...f, fromSource: false }]));
  const p = (await tx.query<{ universeId: string; name: string; born: string; real: boolean }>(
    `SELECT universe_id "universeId", full_name name, birth_date::text born, content_origin = 'public' real FROM players.player WHERE id = $1`, [playerId])).rows[0];
  const past = p?.real ? careerOf(p.name, p.born)?.clubs.filter((c) => c.listed && c.from !== null) : undefined;
  if (past?.length) {
    const ids = await clubsNamed(tx, p!.universeId, past.map((c) => ({ name: c.name, country: c.country! })));
    const born = Number(p!.born.slice(0, 4)), read = Number(CAREERS.readOn.slice(0, 4));
    for (let age = 12; age <= 23; age++) {
      const year = born + age;
      if (out.has(age) || year > read) continue;
      // Emprestado, quem formou foi o clube onde ele estava.
      const here = past.filter((c) => c.from! <= year && year <= (c.to ?? c.from!) && ids.has(`${c.country}|${c.name}`)).sort((a, b) => Number(b.loan) - Number(a.loan) || b.from! - a.from!)[0];
      if (here) out.set(age, { age, clubId: ids.get(`${here.country}|${here.name}`)!, fromSource: true });
    }
  }
  return [...out.values()].sort((a, b) => a.age - b.age);
}

/**
 * O que a ficha mostra: um trecho por clube formador, na ordem das idades, com a parte que ele leva de uma venda. abroadPct: venda entre países
 * (FIFA: 0,25% por ano até os 15, 0,5% dos 16 aos 23). homePct: venda entre clubes do Brasil (6% repartidos dos 12 aos 19); nulo se o clube atual
 * não é brasileiro. O clube atual não paga a si mesmo.
 */
export async function formationSpells(tx: Tx, playerId: string, day: string, currentClubId: string | undefined) {
  const spells: { clubId: string; fromAge: number; toAge: number; fromSource: boolean; ages: number[] }[] = [];
  for (const f of await formation(tx, playerId, day)) {
    const last = spells.at(-1);
    if (last && last.clubId === f.clubId && last.fromSource === f.fromSource && last.toAge === f.age - 1) { last.toAge = f.age; last.ages.push(f.age); }
    else spells.push({ clubId: f.clubId, fromAge: f.age, toAge: f.age, fromSource: f.fromSource, ages: [f.age] });
  }
  const brazil = !!currentClubId && (await tx.query(`SELECT 1 FROM clubs.club c JOIN world.country k ON k.id = c.country_id WHERE c.id = $1 AND k.code = 'BRA'`, [currentClubId])).rowCount === 1;
  const pct = (ages: number[], share: (age: number) => number): number => ages.reduce((n, a) => n + share(a), 0) / 100;
  return spells.map(({ ages, ...s }) => ({ ...s, current: s.clubId === currentClubId, abroadPct: pct(ages, SOLIDARITY.abroad), homePct: brazil ? pct(ages, SOLIDARITY.brazil) : null }));
}

export async function dues(tx: Tx, s: Pick<Sale, 'day' | 'feeCents' | 'sellerClubId' | 'buyerClubId'> & { playerId: string }): Promise<Due[]> {
  const out: Due[] = (await owedOnSale(tx, s.playerId, s.sellerClubId)).map((x) => ({ kind: 'sell_on', clubId: x.creditorClubId, cents: (x.baseCents === null ? s.feeCents : s.feeCents > BigInt(x.baseCents) ? s.feeCents - BigInt(x.baseCents) : 0n) * BigInt(x.pct) / 100n, pct: x.pct }));
  const countries = new Map((await tx.query<{ club: string; code: string }>('SELECT c.id club, k.code FROM clubs.club c JOIN world.country k ON k.id = c.country_id WHERE c.id = ANY($1)', [[s.sellerClubId, s.buyerClubId]])).rows.map((r) => [r.club, r.code]));
  const from = countries.get(s.sellerClubId), to = countries.get(s.buyerClubId);
  const share = from !== to ? SOLIDARITY.abroad : from === 'BRA' ? SOLIDARITY.brazil : null;
  if (share) {
    const points = new Map<string, number>();
    for (const f of await formation(tx, s.playerId, s.day)) if (f.clubId !== s.sellerClubId && f.clubId !== s.buyerClubId && share(f.age)) points.set(f.clubId, (points.get(f.clubId) ?? 0) + share(f.age));
    for (const [clubId, bp] of points) out.push({ kind: 'solidarity', clubId, cents: s.feeCents * BigInt(bp) / 10_000n, pct: bp / 100 });
  }
  return out.filter((d) => d.cents > 0n && d.clubId !== s.sellerClubId);
}

/** Paga, do vendedor a cada um, o que a venda deve; list vem de dues(), calculada antes de o contrato mudar de mãos. O comprador paga o preço inteiro ao vendedor, que repassa na mesma transação. */
export async function payDues(tx: Tx, s: Sale, list: Due[]): Promise<Due[]> {
  if (!list.length) return list;
  const ids = [...new Set([s.sellerClubId, ...list.map((d) => d.clubId)])].sort((a, b) => a.length - b.length || compareText(a, b));
  await openAccounts(tx, ids);
  await lockAccounts(tx, ids);
  const names = new Map((await tx.query<{ id: string; name: string }>('SELECT id, name FROM clubs.club WHERE id = ANY($1)', [ids])).rows.map((r) => [r.id, r.name]));
  for (const [i, d] of list.entries()) {
    const what = d.kind === 'sell_on' ? `Percentual de revenda (${d.pct}%)` : 'Solidariedade ao clube formador';
    const idempotencyKey = `levy:${s.day}:${s.player.key}:${d.kind}:${i}`;
    const [paid, received] = await postMany(tx, [
      { clubId: s.sellerClubId, worldDay: s.day, description: `${what}: ${s.player.name}, para ${names.get(d.clubId)}`, idempotencyKey, entries: [{ account: 'player_sales', cents: d.cents }, { account: 'cash', cents: -d.cents }] },
      { clubId: d.clubId, worldDay: s.day, description: `${what}: ${s.player.name}, vendido pelo ${names.get(s.sellerClubId)}`, idempotencyKey, entries: [{ account: 'cash', cents: d.cents }, { account: 'player_sales', cents: -d.cents }] },
    ]);
    if (paid!.replayed || received!.replayed) throw new Error(`levy ${idempotencyKey} was already paid`);
    await recordLevy(tx, { universeId: s.universeId, negotiationId: s.negotiationId, kind: d.kind, payerClubId: s.sellerClubId, receiverClubId: d.clubId, amountCents: d.cents, on: s.day, payerTransactionId: paid!.id, receiverTransactionId: received!.id });
  }
  return list;
}
