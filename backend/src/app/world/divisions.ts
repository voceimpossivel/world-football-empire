import type { Tx } from '../../platform/db.ts';
import { seedOf } from '../../platform/seed.ts';
import { createRegulation, createStagedEdition, regulations } from '../../modules/competitions/contract.ts';
import { scheduleEdition, type Window } from '../../modules/calendar/contract.ts';

type Published = regulations.Published;
const DAY = 86_400_000, time = (iso: string): number => Date.parse(`${iso}T00:00:00Z`), iso = (t: number): string => new Date(t).toISOString().slice(0, 10);
const weekly = (first: string, n: number): string[] => Array.from({ length: n }, (_, i) => iso(time(first) + i * 7 * DAY));
/** n datas espalhadas por igual pelos dias dos intervalos. */
function spread(n: number, ...spans: readonly (readonly [string, string])[]): string[] {
  const days = spans.flatMap(([a, b]) => Array.from({ length: (time(b) - time(a)) / DAY + 1 }, (_, i) => iso(time(a) + i * DAY)));
  return Array.from({ length: n }, (_, i) => days[Math.round(i * (days.length - 1) / (n - 1))]!);
}

/**
 * Calendário de 2027 da CBF para cada divisão: começo, fim, pausa do meio do ano e, na Série A, as datas FIFA. Dentro desses limites as
 * rodadas são espalhadas por igual, porque a tabela real não é usada.
 */
const DATES: Readonly<Record<string, (clubs: number) => Record<string, string[]>>> = {
  'Série A': () => ({ liga: [
    ...spread(19, ['2027-01-27', '2027-03-21'], ['2027-03-31', '2027-06-06'], ['2027-06-16', '2027-06-16']),
    ...spread(19, ['2027-07-29', '2027-09-19'], ['2027-10-06', '2027-11-07'], ['2027-11-17', '2027-12-01']),
  ] }),
  'Série B': () => ({ liga: spread(38, ['2027-03-20', '2027-06-14'], ['2027-07-28', '2027-11-20']), playoff: ['2027-11-23', '2027-11-27'] }),
  'Série C': (clubs) => ({ liga: spread(clubs - 1, ['2027-04-04', '2027-06-18'], ['2027-07-11', '2027-08-29']), quadrangular: weekly('2027-09-05', 6), final: ['2027-10-24', '2027-10-31'] }),
  'Série D': () => ({
    grupos: weekly('2027-04-04', 10), fase2: weekly('2027-06-13', 2), fase3: weekly('2027-06-27', 2), oitavas: weekly('2027-07-11', 2), quartas: weekly('2027-07-25', 2),
    acesso: weekly('2027-08-08', 2), semifinal: weekly('2027-08-22', 2), final: weekly('2027-09-05', 2),
  }),
};

/** As mesmas semanas em outro ano, no mesmo dia da semana. */
export function windowOf(reg: Published, season: string): Window {
  const dates = DATES[reg.name];
  if (!dates) throw new Error(`${reg.name}: sem calendário`);
  const shift = Math.round((time(`${season}-01-01`) - time('2027-01-01')) / (7 * DAY)) * 7 * DAY;
  const stages = Object.fromEntries(Object.entries(dates(reg.pools['clubes']!)).map(([k, days]) => [k, days.map((d) => iso(time(d) + shift))])), all = Object.values(stages).flat().sort();
  return { from: all[0]!, to: all.at(-1)!, minRestDays: 3, stages };
}

export interface DivisionEdition { competitionId: string; season: string; ruleSetId: string; regulation: Published; drawSeed: bigint; /** Do mais forte ao mais fraco. */ teamIds: readonly string[] }
/** Inscreve, sorteia e marca uma divisão disputada em fases. */
export async function openDivision(tx: Tx, d: DivisionEdition): Promise<{ editionId: string; created: boolean }> {
  const regulationId = await createRegulation(tx, d.regulation);
  const { rows } = await tx.query<{ teamId: string; country: string; region: string | null }>(
    `SELECT t.id "teamId", k.code country, c.region FROM unnest($1::bigint[]) WITH ORDINALITY x(id, n) JOIN clubs.team t ON t.id = x.id JOIN clubs.club c ON c.id = t.club_id JOIN world.country k ON k.id = c.country_id ORDER BY x.n`, [d.teamIds]);
  const made = await createStagedEdition(tx, { competitionId: d.competitionId, season: d.season, ruleSetId: d.ruleSetId, regulationId, drawSeed: d.drawSeed, pools: { clubes: rows } });
  await scheduleEdition(tx, made.editionId, windowOf(d.regulation, d.season));
  return made;
}

/** O regulamento de uma divisão para um número de clubes: a versão mais nova que já vale na temporada. */
function regulationFor(name: string, clubs: number, season: string): Published {
  const found = regulations.REGULATIONS.filter((r) => r.name === name && r.pools['clubes'] === clubs && r.version <= Number(season)).sort((a, b) => b.version - a.version)[0];
  if (!found) throw new Error(`${name} ${season}: nenhum regulamento para ${clubs} clubes`);
  return found;
}

/**
 * Temporada seguinte das divisões em fases de um país, com acesso e queda. O tamanho de cada divisão muda com as vagas do ano anterior;
 * a última é completada, por reputação, com clubes que não estão em nenhuma. Devolve quantas edições criou; país sem divisões em fases: nulo.
 */
export async function openNextDivisions(tx: Tx, n: { universeId: string; countryId: string; code: string; season: string; nextSeason: string; seed: string }): Promise<number | null> {
  const past = (await tx.query<{ id: string; competition: string; rules: string; tier: number; name: string; clubs: number }>(
    `SELECT e.id, e.competition_id competition, e.rule_set_id rules, c.tier, r.name, (r.body->'pools'->>'clubes')::int clubs FROM competitions.edition e
     JOIN competitions.competition c ON c.id = e.competition_id JOIN competitions.regulation r ON r.id = e.regulation_id
     WHERE c.universe_id = $1 AND c.country_id = $2 AND c.category = 'men_first' AND c.format = 'staged' AND c.tier IS NOT NULL AND e.season = $3 ORDER BY c.tier`, [n.universeId, n.countryId, n.season])).rows;
  if (!past.length) return null;
  const { rows } = await tx.query<{ e: string; team: string; outcome: 'promoted' | 'relegated' | null }>(
    'SELECT edition_id e, team_id team, outcome FROM competitions.final_standing WHERE edition_id = ANY($1) ORDER BY edition_id, position', [past.map((p) => p.id)]);
  const from = (tier: number, outcome: string | null): string[] => rows.filter((r) => r.e === past.find((p) => p.tier === tier)?.id && r.outcome === outcome).map((r) => r.team);
  let made = 0;
  for (const p of past) {
    const teamIds = [...from(p.tier - 1, 'relegated'), ...from(p.tier, null), ...from(p.tier + 1, 'promoted')];
    if (p === past.at(-1) && teamIds.length < p.clubs) teamIds.push(...(await tx.query<{ id: string }>(
      `SELECT t.id FROM clubs.team t JOIN clubs.club c ON c.id = t.club_id WHERE c.universe_id = $1 AND c.country_id = $2 AND t.category = 'men_first' AND t.id <> ALL($3) ORDER BY c.reputation DESC, c.name LIMIT $4`,
      [n.universeId, n.countryId, rows.map((r) => r.team), p.clubs - teamIds.length])).rows.map((r) => r.id));
    const e = await openDivision(tx, {
      competitionId: p.competition, season: n.nextSeason, ruleSetId: p.rules, regulation: regulationFor(p.name, teamIds.length, n.nextSeason), teamIds,
      drawSeed: BigInt(seedOf(n.seed, 'competitions', `${n.code}:men_first:${n.nextSeason}:${p.tier}`)),
    });
    if (e.created) made++;
  }
  return made;
}
