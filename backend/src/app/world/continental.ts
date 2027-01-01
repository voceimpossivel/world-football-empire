import type { Tx } from '../../platform/db.ts';
import { seedOf } from '../../platform/seed.ts';
import { linkAward, regulations } from '../../modules/competitions/contract.ts';
import { openCupSeason, type StagedSeason } from './divisions.ts';

const { LIBERTADORES, SUDAMERICANA, RECOPA } = regulations;
/** Vagas de cada país. Os campeões das duas copas entram a mais, direto nos grupos da Libertadores. */
const PLACES: Readonly<Record<string, { libertadores: { grupos: number; fase2: number; fase1: number }; sudamericana: { grupos: number; fase1: number } }>> = {
  BRA: { libertadores: { grupos: 5, fase2: 2, fase1: 0 }, sudamericana: { grupos: 6, fase1: 0 } }, ARG: { libertadores: { grupos: 5, fase2: 1, fase1: 0 }, sudamericana: { grupos: 6, fase1: 0 } },
  ...Object.fromEntries(['CHI', 'COL'].map((k) => [k, { libertadores: { grupos: 2, fase2: 2, fase1: 0 }, sudamericana: { grupos: 0, fase1: 4 } }])),
  ...Object.fromEntries(['BOL', 'ECU', 'PAR', 'PER', 'URU', 'VEN'].map((k) => [k, { libertadores: { grupos: 2, fase2: 1, fase1: 1 }, sudamericana: { grupos: 0, fase1: 4 } }])),
};

type Pools = StagedSeason['pools'];
interface Season { universeId: string; season: string; seed: string }
const openOne = (tx: Tx, s: Season, r: regulations.Published, pools: Pools) => openCupSeason(tx, { universeId: s.universeId, countryId: null, name: r.name, season: s.season, regulation: r, pools, drawSeed: BigInt(seedOf(s.seed, 'competitions', `CONMEBOL:${r.name}:${s.season}`)) });

/** A Recopa: o campeão da Libertadores e o da Sul-Americana, nessa ordem. Chamar antes de marcar as ligas: a data dela é fixa, e são os jogos do país que mudam de dia. */
export const openRecopa = async (tx: Tx, s: Season & { champions: readonly [string, string] }): Promise<number> => Number((await openOne(tx, s, RECOPA, { campeoes: s.champions })).created);

/** A Recopa da temporada seguinte. Sem os dois campeões do ano, não há. */
export async function openNextRecopa(tx: Tx, n: { universeId: string; season: string; nextSeason: string; seed: string }): Promise<number> {
  const { rows } = await tx.query<{ name: string; champion: string }>(
    `SELECT c.name, e.champion_team_id::text champion FROM competitions.competition c JOIN competitions.edition e ON e.competition_id = c.id AND e.season = $2
     WHERE c.universe_id = $1 AND c.country_id IS NULL AND c.name = ANY($3) AND e.champion_team_id IS NOT NULL`, [n.universeId, n.season, [LIBERTADORES.name, SUDAMERICANA.name]]);
  const [a, b] = [LIBERTADORES, SUDAMERICANA].map((r) => rows.find((x) => x.name === r.name)?.champion);
  return a && b ? openRecopa(tx, { universeId: n.universeId, season: n.nextSeason, seed: n.seed, champions: [a, b] }) : 0;
}

/** Cria a Libertadores e a Sul-Americana de uma temporada e liga uma à outra: quem cai na fase 3 ou fica em terceiro no grupo segue na segunda. */
export async function openContinental(tx: Tx, c: Season & { /** Pelo nome do torneio. */ pools: Readonly<Record<string, Pools>> }): Promise<number> {
  const open = (r: regulations.Published) => openOne(tx, c, r, c.pools[r.name]!);
  const first = await open(LIBERTADORES), second = await open(SUDAMERICANA);
  if (!first.created) return 0;
  await linkAward(tx, first.editionId, 'sudamericana_grupos', second.editionId, 'libertadores_fase3');
  await linkAward(tx, first.editionId, 'sudamericana_playoff', second.editionId, 'libertadores_terceiros');
  return 2;
}

/** Quem se classifica por país. order: campeão, outros títulos que dão vaga, e a classificação do ano. early: quem ganhou na copa nacional só o direito de começar nas fases prévias. */
async function qualified(tx: Tx, universeId: string, season: string): Promise<Map<string, { order: string[]; early: string[] }>> {
  const { rows } = await tx.query<{ code: string; teams: string[]; titles: string[]; early: string[] }>(
    // Liga que não acabou a tempo: vale a ordem de força dos inscritos.
    `SELECT k.code, ARRAY(SELECT x.team_id::text FROM competitions.entry x LEFT JOIN competitions.final_standing s ON s.edition_id = x.edition_id AND s.team_id = x.team_id WHERE x.edition_id = e.id ORDER BY s.position NULLS LAST, x.seed) teams,
       ARRAY(SELECT y.t FROM (
         SELECT a.team_id::text t, a.award, a.place FROM competitions.award a WHERE a.edition_id = e.id AND a.award IN ('campeao_apertura', 'campeao_clausura', 'primeiro_semestre')
         UNION ALL SELECT f.champion_team_id::text, '', 1 FROM competitions.edition f JOIN competitions.competition d ON d.id = f.competition_id
           WHERE d.universe_id = $1 AND d.country_id = c.country_id AND f.season = $2 AND d.name = $3 AND f.champion_team_id IS NOT NULL) y ORDER BY y.award, y.place) titles,
       ARRAY(SELECT a.team_id::text FROM competitions.award a JOIN competitions.edition f ON f.id = a.edition_id JOIN competitions.competition d ON d.id = f.competition_id
         WHERE d.universe_id = $1 AND d.country_id = c.country_id AND d.tier IS NULL AND f.season = $2 AND a.award = 'libertadores_previa' ORDER BY a.place) early
     FROM competitions.edition e JOIN competitions.competition c ON c.id = e.competition_id JOIN world.country k ON k.id = c.country_id
     WHERE c.universe_id = $1 AND c.category = 'men_first' AND c.tier = 1 AND e.season = $2 ORDER BY k.code`, [universeId, season, regulations.COPA_DO_BRASIL.name]);
  // Na Bolívia os finalistas da copa só entram depois do vice da liga, e o melhor deles pode ir direto aos grupos.
  return new Map(rows.map((r) => [r.code, r.code === 'BOL' ? { order: [...new Set([...r.teams.slice(0, 2), ...r.early, ...r.teams])], early: [] } : { order: [...new Set([...r.teams.slice(0, 1), ...r.titles, ...r.teams])], early: r.early }]));
}

/** Quem joga cada copa no ano seguinte. holders: os campeões das duas, nulos se não acabaram. */
async function conmebolPools(tx: Tx, universeId: string, season: string, nextSeason: string, holders: readonly (string | null)[]) {
  const byCountry = await qualified(tx, universeId, season), pools = { grupos: [] as string[], fase2: [] as string[], fase1: [] as string[] }, second = { grupos: [] as string[], fase1: [] as string[] };
  // Sem a primeira divisão de algum país da Conmebol nessa temporada, ainda não se sabe quem vai às copas: nulo, como sem as duas copas.
  if (!Object.keys(PLACES).every((code) => byCountry.has(code))) return null;
  // Torneio que não acabou não tem campeão: a vaga dele vai para o próximo do país com mais vagas.
  const taken = new Set<string>(holders.filter((h) => h !== null));
  const next = (code: string, count: number, early = false): string[] => {
    const c = byCountry.get(code)!, out = [...new Set([...(early ? c.early : []), ...c.order])].filter((t) => !taken.has(t)).slice(0, count);
    if (out.length < count) throw new Error(`Conmebol ${nextSeason}: faltam clubes de ${code}`);
    for (const t of out) taken.add(t);
    return out;
  };
  pools.grupos.push(...taken);
  for (const [code, p] of Object.entries(PLACES)) for (const k of ['grupos', 'fase2', 'fase1'] as const) pools[k].push(...next(code, p.libertadores[k], k !== 'grupos'));
  if (pools.grupos.length < LIBERTADORES.pools['grupos']!) pools.grupos.push(...next('BRA', LIBERTADORES.pools['grupos']! - pools.grupos.length));
  for (const [code, p] of Object.entries(PLACES)) for (const k of ['grupos', 'fase1'] as const) second[k].push(...next(code, p.sudamericana[k]));
  return { pools, second, taken };
}

/**
 * Em que copa da Conmebol a equipe jogará no ano seguinte, com a temporada encerrada e antes de elas serem montadas.
 * Nulo para país de outra confederação ou mundo sem as duas copas: ainda não se sabe.
 */
export async function conmebolPlacesOf(tx: Tx, universeId: string, season: string, teamId: string, countryCode: string): Promise<string[] | null> {
  if (!PLACES[countryCode]) return null;
  const { rows } = await tx.query<{ champion: string | null }>(
    `SELECT e.champion_team_id::text champion FROM competitions.competition c JOIN competitions.edition e ON e.competition_id = c.id AND e.season = $2 WHERE c.universe_id = $1 AND c.country_id IS NULL AND c.name = ANY($3)`,
    [universeId, season, [LIBERTADORES.name, SUDAMERICANA.name]]);
  if (rows.length < 2) return null;
  const places = await conmebolPools(tx, universeId, season, String(Number(season) + 1), rows.map((r) => r.champion));
  if (!places) return null;
  const { pools, second } = places;
  return [...(Object.values(pools).flat().includes(teamId) ? [LIBERTADORES.name] : []), ...(Object.values(second).flat().includes(teamId) ? [SUDAMERICANA.name] : [])];
}

/** As duas copas da temporada seguinte, num mundo que já as tem. Chamar em 31/12, depois de abertas as ligas dela. */
export async function openNextContinental(tx: Tx, n: { universeId: string; season: string; nextSeason: string; seed: string }): Promise<number> {
  const { rows } = await tx.query<{ name: string; champion: string | null; next: boolean }>(
    `SELECT c.name, e.champion_team_id::text champion, EXISTS (SELECT 1 FROM competitions.edition f WHERE f.competition_id = c.id AND f.season = $3) "next"
     FROM competitions.competition c JOIN competitions.edition e ON e.competition_id = c.id AND e.season = $2 WHERE c.universe_id = $1 AND c.country_id IS NULL AND c.name = ANY($4)`,
    [n.universeId, n.season, n.nextSeason, [LIBERTADORES.name, SUDAMERICANA.name]]);
  if (rows.length < 2 || rows.some((r) => r.next)) return 0;
  const places = await conmebolPools(tx, n.universeId, n.season, n.nextSeason, rows.map((r) => r.champion));
  if (!places) return 0;
  const { pools, second, taken } = places;
  // Do mais forte ao mais fraco, para os potes. A Conmebol usa o ranking dela; aqui vale a reputação.
  const strength = (await tx.query<{ id: string }>('SELECT t.id FROM clubs.team t JOIN clubs.club c ON c.id = t.club_id WHERE t.id = ANY($1) ORDER BY c.reputation DESC, c.name', [[...taken]])).rows.map((r) => r.id);
  const sort = (p: Pools): Pools => Object.fromEntries(Object.entries(p).map(([k, l]) => [k, strength.filter((t) => l.includes(t))]));
  return openContinental(tx, { universeId: n.universeId, season: n.nextSeason, seed: n.seed, pools: { [LIBERTADORES.name]: sort(pools), [SUDAMERICANA.name]: sort(second) } });
}
