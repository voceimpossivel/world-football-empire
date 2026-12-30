import type { Tx } from '../../platform/db.ts';
import { seedOf } from '../../platform/seed.ts';
import { markUnderway, regulations } from '../../modules/competitions/contract.ts';
import { openCupSeason } from './divisions.ts';
import { enteredIn, nextEntrants } from './places.ts';
import { rngOf } from './season-plan.ts';

const { AFC_2027, AFC_CHAMPIONS, AFC_TWO, AFC_TWO_2027 } = regulations;
interface Season { universeId: string; season: string; seed: string }
interface Pools { oeste: readonly string[]; leste: readonly string[] }

const open = async (tx: Tx, s: Season & { pools: Pools; regulation: regulations.Published }): Promise<{ editionId: string; created: boolean }> => openCupSeason(tx, {
  universeId: s.universeId, countryId: null, name: s.regulation.name, season: s.season, regulation: s.regulation, pools: { ...s.pools },
  drawSeed: BigInt(seedOf(s.seed, 'competitions', `AFC:${s.regulation.name}:${s.season}`)),
});
/** As duas de 2026–27: a principal com seis rodadas já jogadas, e a segunda com os grupos encerrados. Os clubes na ordem da tabela de cada região, ou de cada grupo. */
export async function openAfc(tx: Tx, s: Season & { elite: Pools; dois: Pools }): Promise<void> {
  for (const [pools, regulation] of [[s.elite, AFC_2027], [s.dois, AFC_TWO_2027]] as const) await markUnderway(tx, (await open(tx, { ...s, pools, regulation })).editionId);
}

/**
 * Sorteio de uma região. teams: do mais forte ao mais fraco. Devolve as quatro colunas em sequência, cada uma com um clube de cada pote. Quem é do mesmo
 * país não fica em colunas vizinhas, para não se enfrentar; se não houver como, com o mínimo de encontros. Puro.
 */
export function drawAfc(teams: readonly { id: string; country: string }[], shuffle: <T>(list: readonly T[]) => T[]): string[] {
  // Os potes seguem primeiro a ordem dentro do país: assim nenhum pote é de um país só.
  const rank = teams.map((t, i) => teams.slice(0, i).filter((x) => x.country === t.country).length);
  const line = teams.map((t, i) => ({ t, i })).sort((a, b) => rank[a.i]! - rank[b.i]! || a.i - b.i).map((x) => x.t), pots = [0, 4, 8, 12].map((i) => line.slice(i, i + 4));
  const orders = shuffle(permutations(4)), clash = (columns: readonly (readonly { country: string }[])[]): number =>
    columns.reduce((n, c, i) => n + c.reduce((m, t) => m + columns[(i + 1) % 4]!.filter((x) => x.country === t.country).length, 0), 0);
  let best: { id: string; country: string }[][] = [], least = Infinity;
  const go = (columns: { id: string; country: string }[][], pot: number): void => {
    const n = clash(columns);
    if (n >= least) return;
    if (pot === 4) { best = columns; least = n; return; }
    for (const o of orders) { go(columns.map((c, i) => [...c, pots[pot]![o[i]!]!]), pot + 1); if (least === 0) return; }
  };
  go([[], [], [], []], 0);
  return best.flatMap((c) => shuffle(c).map((t) => t.id));
}
const permutations = (n: number): number[][] => (n === 0 ? [[]] : permutations(n - 1).flatMap((p) => Array.from({ length: n }, (_, i) => [...p.slice(0, i), n - 1, ...p.slice(i)])));

/**
 * As duas da temporada seguinte, num mundo que já as tem. A segunda espera a principal e fica com os seguintes de cada país.
 * autumn: países cuja temporada vai de agosto a maio. Repetir não cria nada.
 */
export async function openNextAfc(tx: Tx, n: Season & { nextSeason: string; autumn: ReadonlySet<string> }): Promise<number> {
  let made = 0;
  const next = async (regulation: regulations.Published, taken: readonly string[], order: (teams: { id: string; country: string }[]) => string[]): Promise<void> => {
    const teams = await nextEntrants(tx, { ...n, name: regulation.name, taken });
    if (!teams) return;
    const side = (pool: string): string[] => order(teams.filter((t) => t.pool === pool));
    if ((await open(tx, { universeId: n.universeId, season: n.nextSeason, seed: n.seed, regulation, pools: { oeste: side('oeste'), leste: side('leste') } })).created) made++;
  };
  const rng = rngOf(n.seed, 'afc', n.nextSeason);
  await next(AFC_CHAMPIONS, [], (l) => drawAfc(l, (x) => rng.shuffle(x)));
  const taken = await enteredIn(tx, { universeId: n.universeId, name: AFC_CHAMPIONS.name, season: n.nextSeason });
  if (taken.length) await next(AFC_TWO, taken, (l) => l.map((t) => t.id));
  return made;
}
