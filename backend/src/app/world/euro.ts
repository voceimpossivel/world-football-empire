import type { Tx } from '../../platform/db.ts';
import { regulations } from '../../modules/competitions/contract.ts';
import { openCupSeason } from './divisions.ts';
import { rngOf, seedOf } from './season-plan.ts';

const { EURO, EURO_HEADS, EURO_HOSTS, EURO_PLAYOFFS_2, EURO_PLAYOFFS_3, EURO_PLAYOFFS_4, EURO_QUALIFIERS, EURO_RANKING, LEAGUE_WINNERS } = regulations;
type Shuffle = <T>(list: readonly T[]) => T[];

/** Quem já está na Euro, quem joga a repescagem e em que formato. overall: as 54, da melhor à pior nas eliminatórias. direct: os doze primeiros e os oito melhores segundos. seconds: os doze segundos, em ordem. */
export function playOffs(overall: readonly string[], direct: readonly string[], seconds: readonly string[]): { hosts: string[]; seconds: string[]; league: string[] } {
  const inside = new Set(direct), hosts = overall.filter((c) => (EURO_HOSTS as readonly string[]).includes(c) && !inside.has(c)).slice(0, 2);
  for (const c of hosts) inside.add(c);
  const left = seconds.filter((c) => !inside.has(c)), league: string[] = [], size = hosts.length === 1 ? 12 : 8;
  for (const c of left) inside.add(c);
  // Primeiro os vencedores de grupo da Liga das Nações, na ordem dela; depois os mais bem colocados que sobraram.
  for (const c of [...LEAGUE_WINNERS, ...EURO_RANKING]) if (left.length + league.length < size && !inside.has(c)) { league.push(c); inside.add(c); }
  return { hosts, seconds: left, league: league.sort((a, b) => EURO_RANKING.indexOf(a) - EURO_RANKING.indexOf(b)) };
}

/** Potes de força, um de cada em cada caminho. Duas sedes não caem juntas, nem a Irlanda do Norte com uma sede. */
export function drawPlayOffs(p: { hosts: readonly string[]; seconds: readonly string[]; league: readonly string[] }, shuffle: Shuffle): { regulation: typeof EURO; pools: Record<string, string[]> } {
  const all = [...p.seconds, ...p.league], regulation = p.hosts.length === 2 ? EURO_PLAYOFFS_2 : p.hosts.length === 1 ? EURO_PLAYOFFS_3 : EURO_PLAYOFFS_4, keys = Object.keys(regulation.pools), n = keys.length;
  const pots = Array.from({ length: all.length / n }, (_, i) => all.slice(i * n, i * n + n)), watched = (c: string): boolean => c === 'NIR' || (EURO_HOSTS as readonly string[]).includes(c);
  for (let tries = 0; ; tries++) {
    const drawn = pots.map((pot) => shuffle(pot)), pools = keys.map((_, i) => drawn.map((pot) => pot[i]!));
    if (tries > 500 || pools.every((x) => x.filter(watched).length < 2)) return { regulation, pools: Object.fromEntries(keys.map((k, i) => [k, pools[i]!])) };
  }
}

/** Sorteio da fase final: as sedes à frente dos grupos delas, os mais bem colocados à frente dos outros, e um de cada pote em cada grupo. teams: as 24, da melhor à pior. */
export function drawEuro(teams: readonly string[], shuffle: Shuffle): Record<string, string[]> {
  const keys = Object.keys(EURO.pools), fixed = new Map(teams.filter((c) => EURO_HEADS[c]).map((c) => [EURO_HEADS[c]!, c])), others = teams.filter((c) => !EURO_HEADS[c]);
  const heads = shuffle(others.slice(0, keys.length - fixed.size)), rest = others.slice(keys.length - fixed.size), pots = [0, 1, 2].map((i) => shuffle(rest.slice(i * keys.length, (i + 1) * keys.length)));
  return Object.fromEntries(keys.map((k, i) => [k, [fixed.get(k) ?? heads.shift()!, ...shuffle(pots.map((p) => p[i]!))]]));
}

/** Acabadas as eliminatórias, sorteia a repescagem; acabada a repescagem, a Euro. Repetir não faz nada. */
export async function openEuro(tx: Tx, u: { id: string; seed: string; day: string }): Promise<number> {
  if (u.day < '2027-11-14' || u.day > '2028-05-01') return 0;
  const { rows: past } = await tx.query<{ id: string; name: string; state: string }>(
    `SELECT e.id, c.name, e.state FROM competitions.edition e JOIN competitions.competition c ON c.id = e.competition_id WHERE c.universe_id = $1 AND c.country_id IS NULL AND c.name = ANY($2)`,
    [u.id, [EURO_QUALIFIERS.name, EURO_PLAYOFFS_2.name, EURO_PLAYOFFS_4.name, EURO.name]]);
  const groups = past.find((e) => e.name === EURO_QUALIFIERS.name), extra = past.find((e) => e.name === EURO_PLAYOFFS_2.name || e.name === EURO_PLAYOFFS_4.name);
  if (groups?.state !== 'finished' || past.some((e) => e.name === EURO.name) || (extra && extra.state !== 'finished')) return 0;
  const { rows } = await tx.query<{ edition: string; award: string; code: string; team: string }>(
    `SELECT a.edition_id edition, a.award, k.code, t.id team FROM competitions.award a JOIN clubs.team t ON t.id = a.team_id JOIN world.country k ON k.id = t.country_id WHERE a.edition_id = ANY($1) ORDER BY a.award, a.place`, [[groups.id, ...(extra ? [extra.id] : [])]]);
  const of = (edition: string, award: string): string[] => rows.filter((r) => r.edition === edition && r.award === award).map((r) => r.code);
  const overall = [1, 2, 3, 4, 5].flatMap((n) => of(groups.id, `colocacao_${n}`)), direct = of(groups.id, 'euro');
  if (overall.length !== EURO_RANKING.length) return 0; // mundo criado antes de as eliminatórias guardarem a classificação geral
  const p = playOffs(overall, direct, of(groups.id, 'colocacao_2')), teams = new Map(rows.map((r) => [r.code, r.team]));
  const plays = rngOf(u.seed, 'euro', 'repescagem'), finals = rngOf(u.seed, 'euro', 'sorteio'), draw = extra ? { regulation: EURO, pools: null } : drawPlayOffs(p, (l) => plays.shuffle(l));
  const inEuro = new Set([...direct, ...p.hosts]), pools = draw.pools ?? drawEuro([...overall.filter((c) => inEuro.has(c)), ...of(extra!.id, 'euro')], (l) => finals.shuffle(l));
  await openCupSeason(tx, {
    universeId: u.id, countryId: null, name: draw.regulation.name, season: '2028', regulation: draw.regulation, drawSeed: BigInt(seedOf(u.seed, 'draw', `2028:${draw.regulation.name}`)), ...(extra ? {} : { decider: true as const }),
    pools: Object.fromEntries(Object.entries(pools).map(([k, l]) => [k, l.map((c) => teams.get(c)!)])),
  });
  return 1;
}
