import { inTx, type Db } from '../../platform/db.ts';
import { seedOf } from '../../platform/seed.ts';
import { circles, createEdition, createTableRule, markUnderway, regulations, remainingRounds, singleTurn, type Opening } from '../../modules/competitions/contract.ts';
import { scheduleEdition } from '../../modules/calendar/contract.ts';
import { createGrowthProfiles, openClock } from '../../modules/academy/contract.ts';
import { generateUniverse, type Category, type LeaguePlan, type UniverseConfig } from '../universe/generate.ts';
import { realUniverse } from '../universe/real.ts';
import type { ExtraLeagues } from '../universe/leagues.ts';
import { appointCoaches } from './coaches.ts';
import { openAfc } from './afc.ts';
import { openCaf } from './caf.ts';
import { openConcacaf } from './concacaf.ts';
import { openContinental, openRecopa } from './continental.ts';
import { openUefaSeason } from './uefa.ts';
import { openCupSeason, openDecider, openStagedSeason } from './divisions.ts';
import { openCup, YOUTH } from './cup.ts';
import { measureMarkets } from './finance.ts';
import { createNationalTeams } from './nationals.ts';
import { openNations } from './nations.ts';
import { writeUniverse, type SavedUniverse } from '../universe/save.ts';
import { addFreeAgents } from '../universe/free-agents.ts';
import { schedulePreseason } from './preseason-friendlies.ts';

/** O campeonato em andamento, com cada clube pela força nele: a posição na lista. Sem placares conhecidos, um turno só, do zero. Com placares, cada grupo tem a tabela dele, lado a lado com as outras. */
function openingOf(clubs: readonly number[], u: NonNullable<LeaguePlan['underway']>, seed: bigint, legs = 2, groups = 1): Opening {
  const at = new Map(clubs.map((c, i) => [c, i + 1])), played = u.played.map(([h, a, x, y]) => [at.get(h)!, at.get(a)!, x, y] as const);
  const side = (own: readonly number[], g: number): [number, number][][] => {
    const place = new Map(own.map((s, i) => [s, i + 1]));
    return remainingRounds(own.length, played.filter(([h]) => place.has(h)).map(([h, a, x, y]) => [place.get(h)!, place.get(a)!, x, y] as const), seed + BigInt(g), legs).map((r) => r.map(([h, a]) => [own[h - 1]!, own[a - 1]!]));
  };
  // O fim é o mesmo para todos: o grupo com menos rodadas começa depois.
  const beside = (sides: [number, number][][][]): [number, number][][] => { const n = Math.max(...sides.map((x) => x.length)); return Array.from({ length: n }, (_, r) => sides.flatMap((x) => x[r - n + x.length] ?? [])); };
  return { played, deductions: u.deductions.map(([c, points]) => [at.get(c)!, points] as const), rounds: played.length ? (groups === 1 ? remainingRounds(clubs.length, played, seed, legs) : beside(circles(played).map(side))) : singleTurn(clubs.length, seed) };
}

const firstOf = (r: regulations.Published): [legs: number, groups: number] => { const s = r.stages[0] as { legs: number; groups: number }; return [s.legs, s.groups]; };

/** Ligas de fevereiro a novembro: sobra folga para as férias e para a virada da temporada. */
export const seasonWindow = (year: number | string) => ({ from: `${year}-02-01`, to: `${year}-11-30` });

/** 'real': clubes e atletas verdadeiros; uma configuração: mundo inventado. Cria um universo pronto para andar: gravado, com inscrições, calendário e ritmo de evolução de cada atleta. */
export async function foundUniverse(db: Db, world: UniverseConfig | 'real', seed: number | bigint | string, as: { name?: string; kind?: 'official' | 'custom' | 'competitive'; /** Ligas além do padrão, só no mundo real. */ leagues?: ExtraLeagues } = {}): Promise<SavedUniverse> {
  const plan = world === 'real' ? realUniverse(seed, as.leagues) : generateUniverse(world, seed), { config } = plan;
  return inTx(db, async (tx) => {
    const u = await writeUniverse(tx, plan, as);
    await openClock(tx, u.universeId);
    if (world === 'real') await addFreeAgents(tx, u.universeId);
    await appointCoaches(tx, u.universeId, plan.seed, plan.names, new Map(plan.clubs.flatMap((c) => (c.coach ? [[c.name, c.coach]] : []))), plan.abroad);
    await createGrowthProfiles(tx, u.universeId, config.startDay, plan.players.map((p, i) => ({ playerId: u.playerIds[i]!, seed: seedOf(plan.seed, 'growth', i), goalkeeper: p.position === 'GK' })));
    if (plan.recopa) {
      const [a, b] = await Promise.all(plan.recopa.map(async (c) => (await tx.query<{ id: string }>(`SELECT id FROM clubs.team WHERE club_id = $1 AND category = 'men_first'`, [u.clubIds[c]!])).rows[0]!.id));
      await openRecopa(tx, { universeId: u.universeId, season: plan.season, seed: plan.seed, champions: [a!, b!] });
    }
    for (const [i, l] of u.leagues.entries()) {
      const { regulation } = plan.leagues[i]!;
      if (regulation) {
        const e = (await tx.query<{ rule: string }>('SELECT rule_set_id rule FROM competitions.edition WHERE id = $1', [l.editionId])).rows[0]!;
        const code = plan.countries[u.countryIds.indexOf(l.countryId)]!.code, drawSeed = BigInt(seedOf(plan.seed, 'draw', plan.season, code, l.category, l.tier)), { underway, clubs } = plan.leagues[i]!;
        const main = regulation.pools['clubes']!, pools = { clubes: l.teamIds.slice(0, main), ...(main < l.teamIds.length ? { reservas: l.teamIds.slice(main) } : {}) };
        await openStagedSeason(tx, { competitionId: l.competitionId, season: plan.season, ruleSetId: e.rule, regulation, pools, drawSeed, ...(underway ? { opening: openingOf(clubs, underway, drawSeed, ...firstOf(regulation)) } : {}) });
        continue;
      }
      const last = Math.max(...u.leagues.filter((x) => x.countryId === l.countryId && x.category === l.category).map((x) => x.tier));
      // Uma vaga a cada sete equipes, com mínimo de uma: duas numa divisão de 14.
      const slots = l.slots ?? Math.max(1, Math.floor(l.teamIds.length / 7)), [up, down] = [l.tier > 1 ? slots : 0, l.tier < last ? slots : 0];
      const tableRuleId = await createTableRule(tx, { name: `Pontos corridos, ${up} sobem, ${down} caem`, version: 1, pointsWin: 3, pointsDraw: 1, tiebreakers: ['wins', 'goal_difference', 'goals_for', 'head_to_head'], promotionSlots: up, relegationSlots: down });
      const e = (await tx.query<{ season: string; rule: string }>('SELECT season, rule_set_id rule FROM competitions.edition WHERE id = $1', [l.editionId])).rows[0]!;
      await createEdition(tx, { competitionId: l.competitionId, season: e.season, ruleSetId: e.rule, tableRuleId, drawSeed: BigInt(seedOf(plan.seed, 'draw', e.season, plan.countries[u.countryIds.indexOf(l.countryId)]!.code, l.category, l.tier)), teamIds: l.teamIds });
      await scheduleEdition(tx, l.editionId, seasonWindow(e.season));
    }
    // Depois das ligas e antes das copas nacionais: os torneios da Uefa têm data fixa, e quem muda de dia são os outros.
    if (plan.uefa) {
      const teamOf = new Map((await tx.query<{ club: string; id: string }>(`SELECT club_id club, id FROM clubs.team WHERE club_id = ANY($1) AND category = 'men_first'`, [plan.uefa.flatMap((c) => c.clubs.map((x) => u.clubIds[x]!))])).rows.map((r) => [r.club, r.id]));
      for (const c of plan.uefa) await openUefaSeason(tx, { universeId: u.universeId, season: plan.season, seed: plan.seed, regulation: c.regulation, clubs: c.clubs.map((x) => teamOf.get(u.clubIds[x]!)!), opening: c.opening });
    }
    if (plan.concacaf) {
      const { fase1, oitavas } = plan.concacaf, teamOf = new Map((await tx.query<{ club: string; id: string }>(`SELECT club_id club, id FROM clubs.team WHERE club_id = ANY($1) AND category = 'men_first'`, [[...fase1, ...oitavas].map((x) => u.clubIds[x]!)])).rows.map((r) => [r.club, r.id]));
      const teams = (l: readonly number[]): string[] => l.map((x) => teamOf.get(u.clubIds[x]!)!);
      await openConcacaf(tx, { universeId: u.universeId, season: plan.season, seed: plan.seed, pools: { fase1: teams(fase1), oitavas: teams(oitavas) } });
    }
    if (plan.afc) {
      const { elite, dois } = plan.afc, teamOf = new Map((await tx.query<{ club: string; id: string }>(`SELECT club_id club, id FROM clubs.team WHERE club_id = ANY($1) AND category = 'men_first'`, [[elite, dois].flatMap((x) => [...x.oeste, ...x.leste]).map((x) => u.clubIds[x]!)])).rows.map((r) => [r.club, r.id]));
      const teams = (l: readonly number[]): string[] => l.map((x) => teamOf.get(u.clubIds[x]!)!), sides = (x: typeof elite) => ({ oeste: teams(x.oeste), leste: teams(x.leste) });
      await openAfc(tx, { universeId: u.universeId, season: plan.season, seed: plan.seed, elite: sides(elite), dois: sides(dois) });
    }
    if (plan.caf) {
      const { campeoes, confederacao } = plan.caf, teamOf = new Map((await tx.query<{ club: string; id: string }>(`SELECT club_id club, id FROM clubs.team WHERE club_id = ANY($1) AND category = 'men_first'`, [[...campeoes, ...confederacao].map((x) => u.clubIds[x]!)])).rows.map((r) => [r.club, r.id]));
      const teams = (l: readonly number[]): string[] => l.map((x) => teamOf.get(u.clubIds[x]!)!);
      await openCaf(tx, { universeId: u.universeId, season: plan.season, seed: plan.seed, champions: teams(campeoes), cup: teams(confederacao) });
    }
    // Depois de todas as ligas: a copa ocupa as folgas que elas deixam.
    for (const [i, countryId] of u.countryIds.entries()) {
      const cups = (plan.cups ?? []).filter((c) => c.country === i), code = plan.countries[i]!.code;
      const inLeagues = (category: Category): string[] => u.leagues.filter((l) => l.countryId === countryId && l.category === category).sort((a, b) => a.tier - b.tier).flatMap((l) => l.teamIds);
      for (const category of YOUTH) await openCup(tx, { universeId: u.universeId, countryId, season: plan.season, category, teamIds: inLeagues(category), drawSeed: BigInt(seedOf(plan.seed, 'draw', plan.season, code, category, 'cup')) });
      if (cups.length) {
        const wanted = [...new Set(cups.flatMap((c) => Object.values(c.pools).flat()))].map((c) => u.clubIds[c]!);
        const teamOf = new Map((await tx.query<{ club: string; id: string }>(`SELECT club_id club, id FROM clubs.team WHERE club_id = ANY($1) AND category = 'men_first'`, [wanted])).rows.map((r) => [r.club, r.id]));
        for (const c of cups) {
          const { editionId } = await openCupSeason(tx, {
            universeId: u.universeId, countryId, name: c.name, season: plan.season, regulation: c.regulation, ...(c.region ? { region: c.region } : {}), drawSeed: BigInt(seedOf(plan.seed, 'draw', plan.season, code, 'men_first', c.name)),
            pools: Object.fromEntries(Object.entries(c.pools).map(([k, list]) => [k, list.map((x) => teamOf.get(u.clubIds[x]!)!)])),
          });
          // As copas da Europa começaram em agosto ou setembro.
          if (regulations.EUROPE_CUPS.some((e) => e.now.name === c.name)) await markUnderway(tx, editionId);
        }
      }
      if (plan.cups) await openDecider(tx, { universeId: u.universeId, countryId, code, seed: plan.seed }, plan.season);
      // No mundo real, país sem copa própria escrita fica sem copa: não se inventa uma.
      if (plan.cups) continue;
      await openCup(tx, { universeId: u.universeId, countryId, season: plan.season, teamIds: inLeagues('men_first'), drawSeed: BigInt(seedOf(plan.seed, 'draw', plan.season, plan.countries[i]!.code, 'men_first', 'cup')) });
    }
    if (plan.continental) {
      const wanted = [...new Set(plan.continental.flatMap((c) => Object.values(c.pools).flat()))].map((c) => u.clubIds[c]!);
      const teamOf = new Map((await tx.query<{ club: string; id: string }>(`SELECT club_id club, id FROM clubs.team WHERE club_id = ANY($1) AND category = 'men_first'`, [wanted])).rows.map((r) => [r.club, r.id]));
      await openContinental(tx, { universeId: u.universeId, season: plan.season, seed: plan.seed, pools: Object.fromEntries(plan.continental.map((c) => [c.name, Object.fromEntries(Object.entries(c.pools).map(([k, l]) => [k, l.map((x) => teamOf.get(u.clubIds[x]!)!)]))])) });
    }
    if (world === 'real') {
      await createNationalTeams(tx, u.universeId);
      await openNations(tx, { universeId: u.universeId, seed: plan.seed });
    }
    // Antes de alguém mandar em algum clube: o tamanho do mercado de cada país sai da folha com que ele nasceu, e nunca mais muda.
    await measureMarkets(tx, u.universeId, config.startDay);
    // Depois das ligas e copas: quem passa mais de dez dias sem partida ganha amistosos de pré-temporada.
    if (world === 'real') await schedulePreseason(tx, u.universeId, config.startDay);
    return u;
  });
}
