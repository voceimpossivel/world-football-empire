import type { Tx } from '../../platform/db.ts';
import { seedOf } from '../../platform/seed.ts';
import { regulations } from '../../modules/competitions/contract.ts';
import { deciderSwap, openCupSeason, openDecider, openStagedSeason } from './divisions.ts';
import { openNextAfc } from './afc.ts';
import { openNextCaf } from './caf.ts';
import { openIntercontinental } from './intercontinental.ts';
import { openNextUefa } from './uefa.ts';

const { EUROPE, EUROPE_CUPS, AUTUMN_SINGLE, LOWER_ONLY, NATIONAL_CUPS } = regulations;
interface Country { universeId: string; countryId: string; code: string; seed: string }
interface Edition { id: string; competition: string; rules: string; tier: number | null; regulation: string; finished: boolean }

/** Edições de uma temporada das duas divisões e do mata-mata entre elas. Vazio em país que não segue estes regulamentos. */
const editions = async (tx: Tx, c: Country, season: string, names: readonly string[]): Promise<Edition[]> => (await tx.query<Edition>(
  `SELECT e.id, e.competition_id competition, e.rule_set_id rules, c.tier, r.name regulation, e.state = 'finished' finished FROM competitions.edition e
   JOIN competitions.competition c ON c.id = e.competition_id JOIN competitions.regulation r ON r.id = e.regulation_id
   WHERE c.universe_id = $1 AND c.country_id = $2 AND c.category = 'men_first' AND e.season = $3 AND r.name = ANY($4) ORDER BY c.tier NULLS LAST`, [c.universeId, c.countryId, season, names])).rows;
/** País de duas divisões ou mais. */
interface Pair { first: regulations.Published; second: regulations.Published; lower?: regulations.LowerDivisions | undefined; playoffs: readonly regulations.PlayOff[] }
const namesOf = (e: Pair): string[] => [e.first.name, e.second.name, ...e.playoffs.map((p) => p.regulation.name)];
function pairOf(code: string): Pair | null {
  const e = EUROPE.find((x) => x.code === code), s = AUTUMN_SINGLE.find((x) => x.code === code);
  return e ? { first: e.first, second: e.second, lower: e.lower, playoffs: e.playoff ? [e.playoff] : [] } : s?.second ? { first: s.first, second: s.second.league, playoffs: s.playoffs ?? [] } : null;
}
/** O regulamento da temporada: a versão mais nova que já vale. */
const current = (r: regulations.Published, season: string): regulations.Published => regulations.REGULATIONS.filter((x) => x.name === r.name && x.version > r.version && x.version <= Number(season)).sort((a, b) => b.version - a.version)[0] ?? r;

/** As copas da temporada, com os clubes das duas divisões dela e, atrás, os que existem sem divisão. Equipe B não joga. Chamar com as duas já abertas. */
async function openCups(tx: Tx, c: Country, season: string, cups: readonly regulations.EuropeanCup[]): Promise<number> {
  if (!cups.length) return 0;
  const { rows } = await tx.query<{ id: string; pool: string | null }>(
    `SELECT t.id, x.pool FROM clubs.team t JOIN clubs.club k ON k.id = t.club_id LEFT JOIN (
       SELECT n.team_id, n.pool, n.seed, o.tier FROM competitions.entry n JOIN competitions.edition e ON e.id = n.edition_id JOIN competitions.competition o ON o.id = e.competition_id
       WHERE o.universe_id = $1 AND o.country_id = $2 AND o.category = 'men_first' AND o.tier IS NOT NULL AND e.season = $3) x ON x.team_id = t.id
     WHERE k.universe_id = $1 AND k.country_id = $2 AND t.category = 'men_first' ORDER BY x.tier NULLS LAST, x.seed, k.reputation DESC, k.name`, [c.universeId, c.countryId, season]);
  const teams = rows.filter((r) => r.pool !== 'reservas').map((r) => r.id);
  let made = 0;
  for (const { next, before } of cups) {
    const full = current(next, season), regulation = before && teams.length < Object.values(full.pools).reduce((a, b) => a + b, 0) ? before : full;
    let from = 0;
    const pools = Object.fromEntries(Object.entries(regulation.pools).map(([pool, size]) => [pool, teams.slice(from, from += size)]));
    if ((await openCupSeason(tx, { ...c, name: regulation.name, season, regulation, pools, drawSeed: BigInt(seedOf(c.seed, 'competitions', `${c.code}:${regulation.name}:${season}`)) })).created) made++;
  }
  return made;
}

/** Países em que a temporada vai de agosto a maio: a virada de 31 de dezembro não mexe nos campeonatos deles. */
export async function autumnCountries(tx: Tx, universeId: string): Promise<Set<string>> {
  return new Set((await tx.query<{ id: string }>(
    `SELECT DISTINCT c.country_id id FROM competitions.competition c JOIN competitions.edition e ON e.competition_id = c.id JOIN competitions.regulation r ON r.id = e.regulation_id
     WHERE c.universe_id = $1 AND c.tier = 1 AND r.name = ANY($2)`, [universeId, [...EUROPE, ...AUTUMN_SINGLE].map((e) => e.first.name)])).rows.map((r) => r.id));
}

/**
 * Entre 21 de junho e 31 de julho, abre a temporada seguinte de cada país em que tudo acabou: quem subiu, quem caiu e quem ganhou o mata-mata
 * entre as duas divisões. Com todos os países abertos, abre também os torneios da Uefa e os da AFC e da CAF, e a Copa Intercontinental do ano. Repetir não cria nada. Devolve quantas edições abriu.
 */
export async function openEuropeanSeasons(tx: Tx, u: { id: string; seed: string; day: string }): Promise<number> {
  const day = u.day.slice(5), season = u.day.slice(0, 4), next = String(Number(season) + 1);
  if (day < '06-21' || day > '07-31') return 0;
  const { rows } = await tx.query<{ id: string; code: string }>(
    `SELECT k.id, k.code FROM world.country k WHERE k.universe_id = $1 AND k.code = ANY($2) AND EXISTS (SELECT 1 FROM competitions.competition c WHERE c.country_id = k.id AND c.tier = 1) ORDER BY k.code`, [u.id, [...EUROPE, ...AUTUMN_SINGLE].map((e) => e.code)]);
  let made = 0;
  for (const k of rows) {
    const c: Country = { universeId: u.id, countryId: k.id, code: k.code, seed: u.seed }, single = AUTUMN_SINGLE.find((x) => x.code === k.code);
    const e = pairOf(k.code), whole = !e || (await editions(tx, c, season, [e.second.name])).length > 0;
    // Só reabre a copa que o mundo já tinha.
    const all = EUROPE_CUPS.filter((x) => x.code === k.code), held = await editions(tx, c, season, all.map((x) => x.next.name)), cups = all.filter((x) => held.some((h) => h.regulation === x.next.name));
    // Uma divisão só, ou um mundo criado antes de a segunda existir.
    if (single && (!e || !whole)) {
      // Os mesmos clubes, na ordem em que terminaram.
      const [p] = await editions(tx, c, season, [single.first.name]);
      // A segunda divisão sem acesso e a copa nacional que o mundo tenha aqui viram junto, porque 31 de dezembro não mexe nestes países.
      const lower = LOWER_ONLY[k.code], cup = NATIONAL_CUPS[k.code];
      const [under] = lower ? await editions(tx, c, season, [lower.name]) : [], [national] = cup ? await editions(tx, c, season, [cup.name]) : [];
      if (!p?.finished || [...held, under, national].some((x) => x && !x.finished) || (await editions(tx, c, next, [single.first.name])).length) continue;
      const table = async (id: string) => (await tx.query<{ t: string }>('SELECT team_id t FROM competitions.final_standing WHERE edition_id = $1 ORDER BY position', [id])).rows.map((r) => r.t);
      for (const [d, regulation] of [[p, single.first], [under, lower]] as const) {
        if (!d || !regulation) continue;
        if ((await openStagedSeason(tx, { competitionId: d.competition, season: next, ruleSetId: d.rules, regulation: current(regulation, next), pools: { clubes: await table(d.id) }, drawSeed: BigInt(seedOf(u.seed, 'competitions', `${k.code}:men_first:${next}:${d.tier}`)) })).created) made++;
      }
      if (national && cup) {
        const { rows: entrants } = await tx.query<{ t: string; pool: string }>('SELECT team_id t, pool FROM competitions.entry WHERE edition_id = $1 ORDER BY seed', [national.id]);
        const pools = Object.fromEntries(Object.keys(cup.pools).map((pool) => [pool, entrants.filter((x) => x.pool === pool).map((x) => x.t)]));
        if ((await openCupSeason(tx, { ...c, name: cup.name, season: next, regulation: cup, pools, drawSeed: BigInt(seedOf(u.seed, 'competitions', `${k.code}:${cup.name}:${next}`)) })).created) made++;
      }
      made += await openCups(tx, c, next, cups);
      continue;
    }
    if (!e) continue;
    const below = e.lower ? await editions(tx, c, season, e.lower.leagues.map((l) => l.name)) : [], deep = below.length > 0, third = deep && e.lower!.playoff ? await editions(tx, c, season, [e.lower!.playoff.regulation.name]) : [];
    const past = await editions(tx, c, season, namesOf(e)), chain = deep ? [e.first, e.lower!.second, ...e.lower!.leagues] : [e.first, e.second];
    if (past.length < namesOf(e).length || [...past, ...below, ...third].some((x) => !x.finished) || held.some((x) => !x.finished) || (await editions(tx, c, next, namesOf(e))).length) continue;
    const [first, second, ...deciders] = past as [Edition, Edition, ...Edition[]];
    const table = async (id: string) => (await tx.query<{ team: string; outcome: string | null; pool: string }>(
      `SELECT s.team_id team, s.outcome, n.pool FROM competitions.final_standing s JOIN competitions.entry n ON n.edition_id = s.edition_id AND n.team_id = s.team_id WHERE s.edition_id = $1 ORDER BY s.position`, [id])).rows;
    const divisions: { edition: Edition; regulation: regulations.Published; table: Awaited<ReturnType<typeof table>> }[] = [];
    for (const [i, edition] of [first, second, ...below].entries()) divisions.push({ edition, regulation: chain[i]!, table: await table(edition.id) });
    // Entre uma divisão e a seguinte: quem cai de uma e quem sobe da outra.
    const moves = divisions.slice(1).map((d, i) => ({ down: divisions[i]!.table.filter((t) => t.outcome === 'relegated').map((t) => t.team), up: d.table.filter((t) => t.outcome === 'promoted').map((t) => t.team) }));
    for (const [level, list] of [deciders, third].entries()) for (const decider of list) {
      const swap = await deciderSwap(tx, decider.id);
      if (swap) { moves[level]!.up.push(swap.up); moves[level]!.down.push(swap.down); }
    }
    for (const { up, down } of moves) if (up.length !== down.length) throw new Error(`${k.code} ${season}: ${up.length} sobem e ${down.length} caem`);
    for (const [i, d] of divisions.entries()) {
      const above = moves[i - 1], under = moves[i], gone = new Set([...above?.up ?? [], ...under?.down ?? []]);
      const reserves = d.table.filter((t) => t.pool === 'reservas').map((t) => t.team), stay = d.table.map((t) => t.team).filter((t) => !gone.has(t) && !reserves.includes(t));
      const pools = { clubes: [...above?.down ?? [], ...stay, ...under?.up ?? []], ...(reserves.length ? { reservas: reserves } : {}) }, p = d.edition;
      if ((await openStagedSeason(tx, { competitionId: p.competition, season: next, ruleSetId: p.rules, regulation: current(d.regulation, next), pools, drawSeed: BigInt(seedOf(u.seed, 'competitions', `${k.code}:men_first:${next}:${p.tier}`)) })).created) made++;
    }
    made += await openDecider(tx, c, next) + await openCups(tx, c, next, cups);
  }
  const continent = { universeId: u.id, seed: u.seed, season, nextSeason: next, autumn: await autumnCountries(tx, u.id) };
  made += await openNextAfc(tx, continent) + await openNextCaf(tx, continent) + await openIntercontinental(tx, continent);
  return made + await openNextUefa(tx, { universeId: u.id, seed: u.seed, season, nextSeason: next });
}
