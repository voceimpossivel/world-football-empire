import type { Tx } from '../../platform/db.ts';
import { seedOf } from '../../platform/seed.ts';
import { linkAward, regulations } from '../../modules/competitions/contract.ts';
import { openCupSeason, openStagedSeason } from './divisions.ts';
import { openNextUefa } from './uefa.ts';

const { EUROPE, EUROPE_CUPS, AUTUMN_SINGLE } = regulations;
interface Country { universeId: string; countryId: string; code: string; seed: string }
interface Edition { id: string; competition: string; rules: string; tier: number | null; regulation: string; finished: boolean }

/** Edições de uma temporada das duas divisões e do mata-mata entre elas. Vazio em país que não segue estes regulamentos. */
const editions = async (tx: Tx, c: Country, season: string, names: readonly string[]): Promise<Edition[]> => (await tx.query<Edition>(
  `SELECT e.id, e.competition_id competition, e.rule_set_id rules, c.tier, r.name regulation, e.state = 'finished' finished FROM competitions.edition e
   JOIN competitions.competition c ON c.id = e.competition_id JOIN competitions.regulation r ON r.id = e.regulation_id
   WHERE c.universe_id = $1 AND c.country_id = $2 AND c.category = 'men_first' AND e.season = $3 AND r.name = ANY($4) ORDER BY c.tier NULLS LAST`, [c.universeId, c.countryId, season, names])).rows;
const namesOf = (e: regulations.EuropeanCountry): string[] => [e.first.name, e.second.name, ...(e.playoff ? [e.playoff.regulation.name] : [])];
/** O regulamento da temporada: a versão mais nova que já vale. */
const current = (r: regulations.Published, season: string): regulations.Published => regulations.REGULATIONS.filter((x) => x.name === r.name && x.version <= Number(season)).sort((a, b) => b.version - a.version)[0] ?? r;

/** O mata-mata entre a primeira e a segunda divisão, à espera de quem vai a ele. Chamar com as duas já abertas. */
export async function openDecider(tx: Tx, c: Country, season: string): Promise<number> {
  const e = EUROPE.find((x) => x.code === c.code);
  if (!e?.playoff) return 0;
  const [first, second] = await editions(tx, c, season, [e.first.name, e.second.name]), { regulation, from } = e.playoff;
  if (!first || !second) return 0;
  const made = await openCupSeason(tx, { ...c, name: regulation.name, season, regulation, pools: {}, decider: true, drawSeed: BigInt(seedOf(c.seed, 'competitions', `${c.code}:${regulation.name}:${season}`)) });
  if (!made.created) return 0;
  await linkAward(tx, first.id, from.primeira, made.editionId, 'primeira');
  await linkAward(tx, second.id, from.segunda, made.editionId, 'segunda');
  return 1;
}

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
  for (const { next } of cups) {
    const regulation = current(next, season);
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
 * entre as duas divisões. Com todos os países abertos, abre também os torneios da Uefa. Repetir não cria nada. Devolve quantas edições abriu.
 */
export async function openEuropeanSeasons(tx: Tx, u: { id: string; seed: string; day: string }): Promise<number> {
  const day = u.day.slice(5), season = u.day.slice(0, 4), next = String(Number(season) + 1);
  if (day < '06-21' || day > '07-31') return 0;
  const { rows } = await tx.query<{ id: string; code: string }>(
    `SELECT k.id, k.code FROM world.country k WHERE k.universe_id = $1 AND k.code = ANY($2) AND EXISTS (SELECT 1 FROM competitions.competition c WHERE c.country_id = k.id AND c.tier = 1) ORDER BY k.code`, [u.id, [...EUROPE, ...AUTUMN_SINGLE].map((e) => e.code)]);
  let made = 0;
  for (const k of rows) {
    const c: Country = { universeId: u.id, countryId: k.id, code: k.code, seed: u.seed }, single = AUTUMN_SINGLE.find((x) => x.code === k.code);
    if (single) {
      // Uma divisão só: os mesmos clubes, na ordem em que terminaram.
      const [p] = await editions(tx, c, season, [single.first.name]);
      if (!p?.finished || (await editions(tx, c, next, [single.first.name])).length) continue;
      const clubes = (await tx.query<{ t: string }>('SELECT team_id t FROM competitions.final_standing WHERE edition_id = $1 ORDER BY position', [p.id])).rows.map((r) => r.t);
      if ((await openStagedSeason(tx, { competitionId: p.competition, season: next, ruleSetId: p.rules, regulation: current(single.first, next), pools: { clubes }, drawSeed: BigInt(seedOf(u.seed, 'competitions', `${k.code}:men_first:${next}:1`)) })).created) made++;
      continue;
    }
    const e = EUROPE.find((x) => x.code === k.code)!, past = await editions(tx, c, season, namesOf(e));
    // Só reabre a copa que o mundo já tinha.
    const all = EUROPE_CUPS.filter((x) => x.code === k.code), held = await editions(tx, c, season, all.map((x) => x.next.name)), cups = all.filter((x) => held.some((h) => h.regulation === x.next.name));
    if (past.length < namesOf(e).length || past.some((x) => !x.finished) || held.some((x) => !x.finished) || (await editions(tx, c, next, namesOf(e))).length) continue;
    const [first, second, decider] = past as [Edition, Edition, Edition | undefined];
    const table = async (id: string) => (await tx.query<{ team: string; outcome: string | null; pool: string }>(
      `SELECT s.team_id team, s.outcome, n.pool FROM competitions.final_standing s JOIN competitions.entry n ON n.edition_id = s.edition_id AND n.team_id = s.team_id WHERE s.edition_id = $1 ORDER BY s.position`, [id])).rows;
    const [top, low] = [await table(first.id), await table(second.id)], down = top.filter((t) => t.outcome === 'relegated').map((t) => t.team), up = low.filter((t) => t.outcome === 'promoted').map((t) => t.team);
    if (decider) {
      // Só troca de divisão se o clube da segunda ganhou.
      const { rows: [r] } = await tx.query<{ winner: string; pool: string; holder: string }>(
        `SELECT e.champion_team_id winner, n.pool, (SELECT h.team_id FROM competitions.entry h WHERE h.edition_id = e.id AND h.pool = 'primeira') holder
         FROM competitions.edition e JOIN competitions.entry n ON n.edition_id = e.id AND n.team_id = e.champion_team_id WHERE e.id = $1`, [decider.id]);
      if (r!.pool === 'segunda') { up.push(r!.winner); down.push(r!.holder); }
    }
    if (up.length !== down.length) throw new Error(`${k.code} ${season}: ${up.length} sobem e ${down.length} caem`);
    const reserves = low.filter((t) => t.pool === 'reservas').map((t) => t.team), stay = low.map((t) => t.team).filter((t) => !up.includes(t) && !reserves.includes(t));
    const open = async (p: Edition, r: regulations.Published, pools: Record<string, string[]>): Promise<void> => {
      if ((await openStagedSeason(tx, { competitionId: p.competition, season: next, ruleSetId: p.rules, regulation: current(r, next), pools, drawSeed: BigInt(seedOf(u.seed, 'competitions', `${k.code}:men_first:${next}:${p.tier}`)) })).created) made++;
    };
    await open(first, e.first, { clubes: [...top.map((t) => t.team).filter((t) => !down.includes(t)), ...up] });
    await open(second, e.second, { clubes: [...down, ...stay], ...(reserves.length ? { reservas: reserves } : {}) });
    made += await openDecider(tx, c, next) + await openCups(tx, c, next, cups);
  }
  return made + await openNextUefa(tx, { universeId: u.id, seed: u.seed, season, nextSeason: next });
}
