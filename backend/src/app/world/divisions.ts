import type { Tx } from '../../platform/db.ts';
import { seedOf } from '../../platform/seed.ts';
import { createRegulation, createStagedEdition, datesOf, linkAward, roundsOf, stageSizes, regulations, type Opening } from '../../modules/competitions/contract.ts';
import { scheduleEdition, type Window } from '../../modules/calendar/contract.ts';
import { CONMEBOL_DATES } from './continental-dates.ts';
import { europeanDates } from './europe-dates.ts';
import { WORLD_DATES } from './world-dates.ts';

type Published = regulations.Published;
const DAY = 86_400_000, time = (iso: string): number => Date.parse(`${iso}T00:00:00Z`), iso = (t: number): string => new Date(t).toISOString().slice(0, 10);
const weekly = (first: string, n: number): string[] => Array.from({ length: n }, (_, i) => iso(time(first) + i * 7 * DAY));
/**
 * Datas-base da CBF para a Copa do Brasil. A 1ª fase é de 5 a 7 de janeiro; o mundo começa no dia 10, então ela vai para a semana seguinte.
 * Onde a CBF reserva quatro datas para uma fase de ida e volta, o jogo usa duas.
 */
const COPA_DATES = {
  fase1: ['2027-01-13'], fase2: ['2027-01-27'], fase3: ['2027-02-03'], fase4: ['2027-02-10'], fase5: ['2027-02-24', '2027-03-17'], oitavas: ['2027-05-12', '2027-06-02'],
  quartas: ['2027-08-22', '2027-08-29'], semifinal: ['2027-10-31', '2027-11-07'], final: ['2027-12-05'],
};
/** Dias que as ligas deixam livres: os da Copa desde que a Série A entra nela, com o descanso de três dias em volta. */
const forCopa = (t: number): boolean => [...COPA_DATES.fase5, ...COPA_DATES.oitavas, ...COPA_DATES.quartas, ...COPA_DATES.semifinal].some((d) => Math.abs(time(d) - t) < 3 * DAY);
/** n datas espalhadas por igual pelos dias dos intervalos que a Copa do Brasil não usa. */
function spread(n: number, ...spans: readonly (readonly [string, string])[]): string[] {
  const days = spans.flatMap(([a, b]) => Array.from({ length: (time(b) - time(a)) / DAY + 1 }, (_, i) => time(a) + i * DAY)).filter((t) => !forCopa(t)).map(iso);
  return Array.from({ length: n }, (_, i) => days[Math.round(i * (days.length - 1) / (n - 1))]!);
}

/**
 * Estaduais: aos domingos, e em datas do meio da semana que o Brasileirão não usa. Alguns começam de verdade entre 3 e 9 de janeiro; o mundo
 * começa no dia 10, então a tabela deles é apertada para acabar na mesma época, até uma semana depois.
 */
const state2027 = (...days: string[]): string[] => days.map((d) => `2027-${d}`);
const SIX = state2027('01-10', '01-13', '01-17', '01-20', '01-24', '01-31');
const [F7, F14, F17, F21, F28, M3, M7, M10, M14] = state2027('02-07', '02-14', '02-17', '02-21', '02-28', '03-03', '03-07', '03-10', '03-14') as [string, string, string, string, string, string, string, string, string];
const twoLegs = { quartas: [F7, F14], semifinal: [F21, F28], final: [M3, M7] }, six = [F7, F14, F21, F28, M3, M7];
const STATE_DATES: Readonly<Record<string, () => Record<string, string[]>>> = {
  'Campeonato Paulista': () => ({ liga: [...SIX, F7, F14], quartas: [F21], semifinal: [F28], final: [M7] }),
  'Campeonato Carioca': () => ({ grupos: SIX, permanencia: six, quartas: [F14], semifinal: [F21, F28], final: [M7] }),
  'Campeonato Mineiro, Módulo I': () => ({ grupos: SIX, ...twoLegs }),
  'Campeonato Gaúcho, Série A': () => ({ grupos: SIX, permanencia: six, quartas: [F7], semifinal: [F14, F21], final: [F28, M7] }),
  'Campeonato Paranaense': () => ({ grupos: SIX, permanencia: [F7, F14], ...twoLegs }),
  'Campeonato Catarinense, Série A': () => ({ grupos: SIX.slice(0, 5), quartas: [SIX[5]!, F7], semifinal: [F14, F21], final: [F28, M7] }),
  'Campeonato Baiano': () => ({ liga: [...SIX, F7, F14, F21], semifinal: [F28], final: [M7] }),
  'Campeonato Cearense': () => ({ liga: [...SIX, F7, F14, F21], semifinal: [F28], final: [M3, M7] }),
  'Campeonato Goiano': () => ({ grupos: [...SIX, F7, F14], permanencia: [F21], quartas: [F21], semifinal: [F28, M3], final: [M7, M14] }),
  'Campeonato Pernambucano': () => ({ liga: [...SIX, F7, F14, F21], quartas: [F28, M3], semifinal: [M7, M10], final: [M14, '2027-03-17'] }),
  'Campeonato Paraense': () => ({ grupos: state2027('01-10', '01-17', '01-20', '01-24', '01-31', '02-14'), quartas: [F21], semifinal: [F28], final: [M7, M14] }),
  'Campeonato Maranhense': () => ({ liga: state2027('01-10', '01-17', '01-20', '01-24', '01-31', '02-10', '02-14'), semifinal: [F21, F28], final: [M7, '2027-03-13'] }),
  'Campeonato Sul-Mato-Grossense': () => ({ liga: state2027('01-17', '01-20', '01-24', '01-31', '02-07', '02-14', '02-17', '02-21', '02-24'), quartas: [F28, M3], semifinal: [M7, M10], final: [M14, '2027-03-21'] }),
  'Campeonato Potiguar': () => ({ liga: [...SIX, F14], quartas: [F17, F21], semifinal: [F28, M7], final: [M14, '2027-03-21'] }),
  'Campeonato Paraibano': () => ({ liga: state2027('01-17', '01-20', '01-24', '01-27', '01-31', '02-07', '02-10', '02-14', '02-21'), semifinal: [F28, M7], final: [M14] }),
  'Campeonato Capixaba': () => ({ liga: state2027('01-13', '01-17', '01-20', '01-24', '01-31', '02-07', '02-10', '02-14', '02-21'), quartas: [F28, M7], semifinal: [M10, M14], final: ['2027-03-21', '2027-03-27'] }),
  'Campeonato Alagoano': () => ({ liga: [...SIX, F7], semifinal: [F14, F21], final: [F28, M7] }),
  'Campeonato Amapaense': () => ({ liga: state2027('01-24', '01-31', '02-07', '02-14', '02-21', '02-28', '03-07'), semifinal: [M14, '2027-03-20'], final: ['2027-03-27'] }),
  'Campeonato Amazonense': () => ({ liga: state2027('01-10', '01-17', '01-20', '01-24', '01-31', '02-07', '02-14'), quartas: [F21, F28], semifinal: [M7, M10], final: [M14] }),
  'Campeonato Acreano': () => ({ liga: state2027('01-10', '01-17', '01-24', '01-31', '02-14', '02-21', '02-27'), semifinal: ['2027-03-06', '2027-03-13'], final: ['2027-03-22'] }),
  'Campeonato Sergipano': () => ({ grupos: [...SIX.slice(0, 5), ...state2027('01-31', '02-07', '02-14', '02-17', '02-21')], quartas: [F28], semifinal: [M3, M7], final: [M14, '2027-03-21'] }),
  // Copas do 2º semestre, às quartas; as datas seguem a época de 2026.
  'Copa Santa Catarina': () => ({ liga: weekly('2027-09-01', 7), semifinal: ['2027-10-27', '2027-11-03'], final: ['2027-11-17', '2027-11-24'] }),
  'Copa Paraíba': () => ({ liga: ['2027-11-07', '2027-11-10', '2027-11-14', '2027-11-17', '2027-11-21'], semifinal: ['2027-11-24'], final: ['2027-11-28', '2027-12-05'] }),
  'Copa Paraná': () => ({ liga: weekly('2027-09-01', 7), semifinal: ['2027-10-27', '2027-11-03'], final: ['2027-11-17', '2027-11-24'] }),
  'Copa Rio': () => ({ quartas: ['2027-08-11', '2027-08-18'], semifinal: ['2027-09-01', '2027-09-08'], final: ['2027-09-15', '2027-09-22'] }),
  'Copa Paulista': () => ({ liga: weekly('2027-07-21', 10), semifinal: ['2027-10-06', '2027-10-13'], final: ['2027-10-27', '2027-11-03'] }),
};

/**
 * Calendário de 2027 da CBF. A Série A usa as datas-base publicadas; nas outras divisões, as rodadas são espalhadas entre o começo, o fim e a
 * pausa do meio do ano. Quem enfrenta quem é sorteado: a tabela real de jogos não é usada.
 */
const DATES: Readonly<Record<string, (clubs: number | undefined) => Record<string, string[]>>> = {
  // Datas-base das 38 rodadas, da tabela que a CBF publicou em 19/12/2026: https://abcdoabc.com.br/brasileirao-2027-cbf-divulga-tabela-completa/
  'Série A': () => ({ liga: [
    '2027-01-27', '2027-02-03', '2027-02-10', '2027-02-17', '2027-03-10', '2027-03-14', '2027-03-21', '2027-03-31', '2027-04-04', '2027-04-11', '2027-04-18', '2027-04-25',
    '2027-05-02', '2027-05-09', '2027-05-16', '2027-05-23', '2027-05-30', '2027-06-06', '2027-06-16', '2027-07-28', '2027-08-01', '2027-08-04', '2027-08-08', '2027-08-15', '2027-08-25',
    '2027-09-01', '2027-09-05', '2027-09-12', '2027-09-19', '2027-10-06', '2027-10-10', '2027-10-17', '2027-10-24', '2027-10-27', '2027-11-03', '2027-11-21', '2027-11-28', '2027-12-01',
  ] }),
  'Série B': () => ({ liga: spread(38, ['2027-03-20', '2027-06-14'], ['2027-07-28', '2027-11-20']), playoff: ['2027-11-23', '2027-11-27'] }),
  'Série C': (clubs) => ({ liga: spread(clubs! - 1, ['2027-04-04', '2027-06-18'], ['2027-07-11', '2027-08-29']), quadrangular: weekly('2027-09-05', 6), final: ['2027-10-24', '2027-10-31'] }),
  'Série D': () => ({
    grupos: weekly('2027-04-04', 10), fase2: weekly('2027-06-13', 2), fase3: weekly('2027-06-27', 2), oitavas: weekly('2027-07-11', 2), quartas: weekly('2027-07-25', 2),
    acesso: weekly('2027-08-08', 2), semifinal: weekly('2027-08-22', 2), final: weekly('2027-09-05', 2),
  }),
  'Copa do Brasil': () => COPA_DATES,
  'Supercopa Rei': () => ({ final: ['2027-01-24'] }),
  ...STATE_DATES, ...CONMEBOL_DATES, ...WORLD_DATES,
  // As de três e quatro turnos, e a segunda de cada uma, uma rodada por semana.
  'Segunda Divisão do Catar': () => ({ liga: weekly('2027-01-31', 22) }),
  'Copa do Emir do Catar': () => ({ preliminar: ['2027-03-10'], oitavas: ['2027-04-07'], quartas: ['2027-05-05'], semifinal: ['2027-06-02'], final: ['2027-06-30'] }),
  'Copa Constitució de Andorra': () => ({ preliminar: ['2027-03-03'], quartas: ['2027-04-07'], semifinal: ['2027-05-05'], final: ['2027-06-02'] }),
  'Copa do Emir do Kuwait': () => ({ preliminar: ['2027-03-10'], oitavas: ['2027-04-07'], quartas: ['2027-05-05'], semifinal: ['2027-06-02'], final: ['2027-06-30'] }),
  'FA Cup de Hong Kong': () => ({ preliminar: ['2027-03-10'], quartas: ['2027-04-07'], semifinal: ['2027-05-05'], final: ['2027-06-02'] }),
  ...Object.fromEntries(Object.values(regulations.NATIONAL_PAIRS).flat().filter((r) => r.stages.length > 1).map((r) => [r.name, () => {
    // A fase dividida começa na semana seguinte à última rodada; grupos lado a lado jogam nos mesmos dias.
    const liga = weekly('2027-01-31', roundsOf(r.stages[0]!, r.pools['clubes']!)), next = iso(time(liga.at(-1)!) + 7 * DAY);
    return Object.fromEntries(r.stages.map((s) => [s.key, s.key === 'liga' || s.kind !== 'groups' ? liga : weekly(next, roundsOf(s, 6))]));
  }])),
  ...Object.fromEntries(Object.values(regulations.NATIONAL_PAIRS).flat().filter((r) => r.stages.length === 1).map((r) => [r.name, () => ({ liga: weekly('2027-01-31', roundsOf(r.stages[0]!, r.pools['clubes']!)) })])),
  'Ligue 1 da Costa do Marfim': () => ({ liga: weekly('2027-02-07', 30) }),
  'Ligue 2 da Costa do Marfim': () => ({ liga: weekly('2027-02-07', 26) }),
  ...Object.fromEntries(Object.entries(regulations.NATION_DATES).map(([k, d]) => [k, () => Object.fromEntries(Object.entries(d).map(([s, days]) => [s, [...days]]))])),
};

/** As mesmas semanas em outro ano, no mesmo dia da semana. remaining: rodadas que faltam de um campeonato já em andamento. */
export function windowOf(reg: Published, season: string, remaining?: number): Window {
  const first = reg.stages[0]!, europe = europeanDates(reg.name, first.kind === 'groups' ? datesOf(first, stageSizes(reg).get(first.key)!) : 0, remaining), dates = DATES[`${reg.name} ${reg.version}`] ?? DATES[reg.name] ?? (europe && (() => europe));
  if (!dates) throw new Error(`${reg.name}: sem calendário`);
  // Os torneios de seleções não são de todo ano: as datas deles já são as da edição.
  const shift = regulations.NATION_DATES[reg.name] ? 0 : Math.round((time(`${season}-01-01`) - time('2027-01-01')) / (7 * DAY)) * 7 * DAY;
  const stages = Object.fromEntries(Object.entries(dates(reg.pools['clubes'])).filter(([k]) => reg.stages.some((s) => s.key === k)).map(([k, days]) => [k, days.map((d) => iso(time(d) + shift))])), all = Object.values(stages).flat().sort();
  return { from: all[0]!, to: all.at(-1)!, minRestDays: 3, stages };
}

export interface StagedSeason { competitionId: string; season: string; ruleSetId: string; regulation: Published; drawSeed: bigint; /** Equipes de cada caminho de entrada, da mais forte à mais fraca. */ pools: Readonly<Record<string, readonly string[]>>; /** Placares anteriores à fundação e o que falta jogar. */ opening?: Opening }
/** Inscreve, sorteia e marca um campeonato nacional disputado em fases. */
export async function openStagedSeason(tx: Tx, d: StagedSeason): Promise<{ editionId: string; created: boolean }> {
  const regulationId = await createRegulation(tx, d.regulation);
  const teams = Object.values(d.pools).flat(), { rows } = await tx.query<{ teamId: string; country: string; region: string | null }>(
    `SELECT t.id "teamId", k.code country, c.region FROM unnest($1::bigint[]) WITH ORDINALITY x(id, n) JOIN clubs.team t ON t.id = x.id LEFT JOIN clubs.club c ON c.id = t.club_id JOIN world.country k ON k.id = coalesce(c.country_id, t.country_id) ORDER BY x.n`, [teams]);
  const placeOf = new Map(rows.map((r) => [r.teamId, r]));
  const made = await createStagedEdition(tx, { competitionId: d.competitionId, season: d.season, ruleSetId: d.ruleSetId, regulationId, drawSeed: d.drawSeed, pools: Object.fromEntries(Object.entries(d.pools).map(([k, ids]) => [k, ids.map((t) => placeOf.get(t)!)])), ...(d.opening ? { opening: d.opening } : {}) });
  await scheduleEdition(tx, made.editionId, windowOf(d.regulation, d.season, d.opening?.rounds.length));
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
  const past = (await tx.query<{ id: string; competition: string; rules: string; tier: number; name: string; clubs: number; reserves: string[] }>(
    `SELECT e.id, e.competition_id competition, e.rule_set_id rules, c.tier, r.name, (r.body->'pools'->>'clubes')::int clubs,
       ARRAY(SELECT x.team_id::text FROM competitions.entry x WHERE x.edition_id = e.id AND x.pool = 'reservas' ORDER BY x.seed) reserves FROM competitions.edition e
     JOIN competitions.competition c ON c.id = e.competition_id JOIN competitions.regulation r ON r.id = e.regulation_id
     WHERE c.universe_id = $1 AND c.country_id = $2 AND c.category = 'men_first' AND c.format = 'staged' AND c.tier IS NOT NULL AND e.season = $3 ORDER BY c.tier`, [n.universeId, n.countryId, n.season])).rows;
  if (!past.length) return null;
  const { rows } = await tx.query<{ e: string; team: string; outcome: 'promoted' | 'relegated' | null }>(
    'SELECT edition_id e, team_id team, outcome FROM competitions.final_standing WHERE edition_id = ANY($1) ORDER BY edition_id, position', [past.map((p) => p.id)]);
  const from = (tier: number, outcome: string | null): string[] => rows.filter((r) => r.e === past.find((p) => p.tier === tier)?.id && r.outcome === outcome).map((r) => r.team);
  // Cada mata-mata entre as duas primeiras pode trocar mais um clube de lugar.
  const { rows: deciders } = await tx.query<{ id: string }>(
    `SELECT e.id FROM competitions.edition e JOIN competitions.competition c ON c.id = e.competition_id WHERE c.universe_id = $1 AND c.country_id = $2 AND c.decider AND e.season = $3 AND e.state = 'finished'`, [n.universeId, n.countryId, n.season]);
  for (const d of deciders) {
    const swap = await deciderSwap(tx, d.id);
    if (swap) for (const r of rows) r.outcome = r.team === swap.up ? 'promoted' : r.team === swap.down ? 'relegated' : r.outcome;
  }
  let made = 0;
  for (const p of past) {
    // A filial fica na divisão, por caminho próprio.
    const teamIds = [...from(p.tier - 1, 'relegated'), ...from(p.tier, null).filter((t) => !p.reserves.includes(t)), ...from(p.tier + 1, 'promoted')];
    if (p === past.at(-1) && teamIds.length < p.clubs) teamIds.push(...(await tx.query<{ id: string }>(
      `SELECT t.id FROM clubs.team t JOIN clubs.club c ON c.id = t.club_id WHERE c.universe_id = $1 AND c.country_id = $2 AND t.category = 'men_first' AND t.id <> ALL($3) ORDER BY c.reputation DESC, c.name LIMIT $4`,
      [n.universeId, n.countryId, rows.map((r) => r.team), p.clubs - teamIds.length])).rows.map((r) => r.id));
    // Mundo criado antes de a divisão de baixo existir: sem quem entre no lugar, fica quem cairia.
    if (p === past.at(-1) && teamIds.length < p.clubs) teamIds.push(...from(p.tier, 'relegated').slice(0, p.clubs - teamIds.length));
    const e = await openStagedSeason(tx, {
      competitionId: p.competition, season: n.nextSeason, ruleSetId: p.rules, regulation: regulationFor(p.name, teamIds.length, n.nextSeason), pools: { clubes: teamIds, ...(p.reserves.length ? { reservas: p.reserves } : {}) },
      drawSeed: BigInt(seedOf(n.seed, 'competitions', `${n.code}:men_first:${n.nextSeason}:${p.tier}`)),
    });
    if (e.created) made++;
  }
  return made + await openDecider(tx, n, n.nextSeason);
}

/** Nome da competição no banco é também o do regulamento e o do catálogo. */
const COPA = regulations.COPA_DO_BRASIL, SUPERCOPA = regulations.SUPERCOPA;

/** Cria a competição, se ainda não existe. As regras de campo são as da divisão principal do país na temporada, ou na última já aberta; entre países, as da primeira liga do mundo. */
export async function openCupSeason(tx: Tx, c: { universeId: string; /** Nulo: torneio entre países. */ countryId: string | null; name: string; season: string; regulation: Published; pools: StagedSeason['pools']; drawSeed: bigint; /** Estado, num estadual. */ region?: string; opening?: Opening; /** Só decide uma vaga: ganhar não é título. */ decider?: true }): Promise<{ editionId: string; created: boolean }> {
  const { rows } = await tx.query<{ id: string }>(`SELECT id FROM competitions.competition WHERE universe_id = $1 AND country_id IS NOT DISTINCT FROM $2 AND name = $3 AND category = 'men_first' AND format = 'staged'`, [c.universeId, c.countryId, c.name]);
  const competitionId = rows[0]?.id ?? (await tx.query<{ id: string }>(
    `INSERT INTO competitions.competition (universe_id, country_id, name, category, format, region, decider) VALUES ($1, $2, $3, 'men_first', 'staged', $4, $5) RETURNING id`, [c.universeId, c.countryId, c.name, c.region ?? null, c.decider ?? false])).rows[0]!.id;
  const ruleSetId = (await tx.query<{ r: string }>(
    `SELECT e.rule_set_id r FROM competitions.edition e JOIN competitions.competition c ON c.id = e.competition_id
     WHERE c.universe_id = $1 AND ($2::bigint IS NULL OR c.country_id = $2) AND c.category = 'men_first' AND c.tier = 1 AND e.season <= $3 ORDER BY e.season DESC, c.id LIMIT 1`, [c.universeId, c.countryId, c.season])).rows[0]!.r;
  return openStagedSeason(tx, { competitionId, season: c.season, ruleSetId, regulation: c.regulation, drawSeed: c.drawSeed, pools: c.pools, ...(c.opening ? { opening: c.opening } : {}) });
}

/** Os países com mata-mata entre uma divisão e a seguinte. */
const PLAYOFFS = [
  ...regulations.EUROPE.map((e) => ({ code: e.code, first: e.first.name, second: e.second.name, playoffs: e.playoff ? [e.playoff] : [] })),
  ...regulations.EUROPE.flatMap((e) => (e.lower?.playoff ? [{ code: e.code, first: e.second.name, second: e.lower.leagues[0]!.name, playoffs: [e.lower.playoff] }] : [])),
  ...regulations.AUTUMN_SINGLE.map((e) => ({ code: e.code, first: e.first.name, second: e.second?.league.name, playoffs: e.playoffs ?? [] })),
  ...regulations.WORLD_CALENDAR.map((e) => ({ code: e.code, first: e.league.name, second: e.second?.league.name, playoffs: e.playoffs ?? [] })),
];
/** Os mata-matas entre uma divisão e a seguinte, à espera de quem vai a eles. Chamar com todas já abertas. Devolve quantos abriu. */
export async function openDecider(tx: Tx, c: { universeId: string; countryId: string; code: string; seed: string }, season: string): Promise<number> {
  let made = 0;
  for (const e of PLAYOFFS.filter((x) => x.code === c.code && x.playoffs.length)) {
    const { rows: [first, second] } = await tx.query<{ id: string }>(
      `SELECT e.id FROM competitions.edition e JOIN competitions.competition c ON c.id = e.competition_id JOIN competitions.regulation r ON r.id = e.regulation_id
       WHERE c.universe_id = $1 AND c.country_id = $2 AND c.category = 'men_first' AND e.season = $3 AND r.name = ANY($4) ORDER BY c.tier`, [c.universeId, c.countryId, season, [e.first, e.second]]);
    if (!first || !second) continue;
    for (const { regulation, from } of e.playoffs) {
      const x = await openCupSeason(tx, { ...c, name: regulation.name, season, regulation, pools: {}, decider: true, drawSeed: BigInt(seedOf(c.seed, 'competitions', `${c.code}:${regulation.name}:${season}`)) });
      if (!x.created) continue;
      await linkAward(tx, first.id, from.primeira, x.editionId, 'primeira');
      await linkAward(tx, second.id, from.segunda, x.editionId, 'segunda');
      made++;
    }
  }
  return made;
}
/** Quem sobe e quem cai pelo mata-mata. Nulo: ganhou o clube da primeira, e ninguém troca de divisão. */
export async function deciderSwap(tx: Tx, editionId: string): Promise<{ up: string; down: string } | null> {
  const { rows: [r] } = await tx.query<{ up: string; pool: string; down: string }>(
    `SELECT e.champion_team_id up, n.pool, (SELECT h.team_id FROM competitions.entry h WHERE h.edition_id = e.id AND h.pool = 'primeira') down
     FROM competitions.edition e JOIN competitions.entry n ON n.edition_id = e.id AND n.team_id = e.champion_team_id WHERE e.id = $1`, [editionId]);
  return r?.pool === 'segunda' ? { up: r.up, down: r.down } : null;
}

/**
 * Copas da temporada seguinte num país que já as tem. Chamar depois das divisões dela.
 * Copa do Brasil: a Série A entra na 5ª fase, e os outros 108 lugares são de quem está melhor nas divisões do ano novo. Na vida real, a maioria
 * vem dos estaduais e regionais. Supercopa: o campeão da principal contra o da copa; o vice da principal, se for o mesmo ou se a copa não acabou.
 */
export async function openNextCups(tx: Tx, n: { universeId: string; countryId: string; code: string; season: string; nextSeason: string; seed: string }): Promise<number> {
  const has = (await tx.query<{ name: string; champion: string | null }>(
    `SELECT c.name, e.champion_team_id champion FROM competitions.competition c JOIN competitions.edition e ON e.competition_id = c.id AND e.season = $3
     WHERE c.universe_id = $1 AND c.country_id = $2 AND c.category = 'men_first' AND c.format = 'staged' AND c.tier IS NULL`, [n.universeId, n.countryId, n.season])).rows;
  const open = async (name: string, regulation: Published, pools: StagedSeason['pools']) =>
    (await openCupSeason(tx, { ...n, name, season: n.nextSeason, regulation, pools, drawSeed: BigInt(seedOf(n.seed, 'competitions', `${n.code}:${name}:${n.nextSeason}`)) })).created;
  let made = 0;
  // Copa da liga nos vizinhos: os mesmos clubes da divisão principal.
  for (const cup of regulations.SOUTH_AMERICA.find((x) => x.code === n.code)?.cups ?? []) if (has.some((c) => c.name === cup.name)) {
    const clubes = (await tx.query<{ id: string }>(
      `SELECT x.team_id id FROM competitions.entry x JOIN competitions.edition e ON e.id = x.edition_id JOIN competitions.competition c ON c.id = e.competition_id
       WHERE c.universe_id = $1 AND c.country_id = $2 AND c.category = 'men_first' AND c.tier = 1 AND e.season = $3 ORDER BY x.seed`, [n.universeId, n.countryId, n.nextSeason])).rows.map((r) => r.id);
    if (await open(cup.name, cup, { clubes })) made++;
  }
  const copa = has.find((c) => c.name === COPA.name);
  if (copa) {
    const teams = (await tx.query<{ id: string; tier: number }>(
      `SELECT x.team_id id, c.tier FROM competitions.entry x JOIN competitions.edition e ON e.id = x.edition_id JOIN competitions.competition c ON c.id = e.competition_id
       WHERE c.universe_id = $1 AND c.country_id = $2 AND c.category = 'men_first' AND c.tier IS NOT NULL AND e.season = $3 ORDER BY c.tier, x.seed`, [n.universeId, n.countryId, n.nextSeason])).rows.map((r) => r.id);
    let from = 0;
    if (await open(COPA.name, COPA, Object.fromEntries(Object.entries(COPA.pools).map(([pool, size]) => [pool, teams.slice(from, from += size)])))) made++;
  }
  if (has.some((c) => c.name === SUPERCOPA.name)) {
    const league = (await tx.query<{ t: string }>(
      `SELECT s.team_id t FROM competitions.final_standing s JOIN competitions.edition e ON e.id = s.edition_id JOIN competitions.competition c ON c.id = e.competition_id
       WHERE c.universe_id = $1 AND c.country_id = $2 AND c.category = 'men_first' AND c.tier = 1 AND e.season = $3 ORDER BY s.position LIMIT 2`, [n.universeId, n.countryId, n.season])).rows.map((r) => r.t);
    const rival = copa?.champion && copa.champion !== league[0] ? copa.champion : league[1]!;
    if (await open(SUPERCOPA.name, SUPERCOPA, { campeoes: [league[0]!, rival] })) made++;
  }
  const national = regulations.NATIONAL_CUPS[n.code];
  if (national && has.some((c) => c.name === national.name)) {
    // Copa com lista publicada repete quem jogou; as outras levam a primeira divisão da temporada nova.
    const listed = !!regulations.NATIONAL_CUP_ENTRANTS[n.code];
    const top = (await tx.query<{ id: string }>(
      `SELECT x.team_id id FROM competitions.entry x JOIN competitions.edition e ON e.id = x.edition_id JOIN competitions.competition c ON c.id = e.competition_id JOIN clubs.team t ON t.id = x.team_id JOIN clubs.club k ON k.id = t.club_id
       WHERE c.universe_id = $1 AND c.country_id = $2 AND c.category = 'men_first' AND e.season = $3 AND ${listed ? 'c.name = $4' : 'c.tier = 1 AND $4::text IS NOT NULL'} ORDER BY k.reputation DESC, k.name`, [n.universeId, n.countryId, listed ? n.season : n.nextSeason, national.name])).rows.map((r) => r.id);
    const direct = national.pools['principais']!;
    if (await open(national.name, national, { principais: top.slice(0, direct), preliminar: top.slice(direct) })) made++;
  }
  return made + await openNextStates(tx, n);
}

/**
 * Estaduais da temporada seguinte. Quem cai dá lugar ao clube de maior reputação do estado que ficou de fora: as divisões de acesso estaduais
 * ainda não são jogadas. Sem ninguém de fora, quem caiu continua.
 */
async function openNextStates(tx: Tx, n: Parameters<typeof openNextCups>[1]): Promise<number> {
  const { rows } = await tx.query<{ id: string; name: string; region: string; teams: string[]; down: string[] }>(
    `SELECT e.id, c.name, c.region, (SELECT array_agg(x.team_id::text ORDER BY x.seed) FROM competitions.entry x WHERE x.edition_id = e.id) teams,
       ARRAY(SELECT a.team_id::text FROM competitions.award a WHERE a.edition_id = e.id AND a.award = 'relegated' ORDER BY a.place) down
     FROM competitions.competition c JOIN competitions.edition e ON e.competition_id = c.id AND e.season = $3 WHERE c.universe_id = $1 AND c.country_id = $2 AND c.region IS NOT NULL ORDER BY c.name`, [n.universeId, n.countryId, n.season]);
  let made = 0;
  for (const s of rows) {
    const regulation = regulations.REGULATIONS.filter((r) => r.name === s.name && r.version <= Number(n.nextSeason)).sort((a, b) => b.version - a.version)[0]!;
    const up = (await tx.query<{ id: string }>(
      `SELECT t.id FROM clubs.team t JOIN clubs.club c ON c.id = t.club_id WHERE c.universe_id = $1 AND c.country_id = $2 AND c.region = $3 AND t.category = 'men_first' AND t.id <> ALL($4) ORDER BY c.reputation DESC, c.name LIMIT $5`,
      [n.universeId, n.countryId, s.region, s.teams, s.down.length])).rows.map((r) => r.id);
    const out = new Set(s.down.slice(s.down.length - up.length)), stay = [...s.teams.filter((t) => !out.has(t)), ...up];
    const clubes = (await tx.query<{ id: string }>('SELECT t.id FROM clubs.team t JOIN clubs.club c ON c.id = t.club_id WHERE t.id = ANY($1) ORDER BY c.reputation DESC, c.name', [stay])).rows.map((r) => r.id);
    if ((await openCupSeason(tx, { ...n, name: s.name, season: n.nextSeason, regulation, region: s.region, pools: { clubes }, drawSeed: BigInt(seedOf(n.seed, 'competitions', `${n.code}:${s.name}:${n.nextSeason}`)) })).created) made++;
  }
  return made;
}
