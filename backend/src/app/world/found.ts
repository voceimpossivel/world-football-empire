import { inTx, type Db } from '../../platform/db.ts';
import { seedOf } from '../../platform/seed.ts';
import { createEdition, createTableRule } from '../../modules/competitions/contract.ts';
import { scheduleEdition } from '../../modules/calendar/contract.ts';
import { createGrowthProfiles, openClock } from '../../modules/academy/contract.ts';
import { generateUniverse, type UniverseConfig } from '../universe/generate.ts';
import { realUniverse } from '../universe/real.ts';
import { appointCoaches } from './coaches.ts';
import { openDivision } from './divisions.ts';
import { openCup } from './cup.ts';
import { measureMarkets } from './finance.ts';
import { writeUniverse, type SavedUniverse } from '../universe/save.ts';

/** Ligas de fevereiro a novembro: sobra folga para as férias e para a virada da temporada. */
export const seasonWindow = (year: number | string) => ({ from: `${year}-02-01`, to: `${year}-11-30` });

/** 'real': clubes e atletas verdadeiros; uma configuração: mundo inventado. Cria um universo pronto para andar: gravado, com inscrições, calendário e ritmo de evolução de cada atleta. */
export async function foundUniverse(db: Db, world: UniverseConfig | 'real', seed: number | bigint | string, as: { name?: string; kind?: 'official' | 'custom' | 'competitive' } = {}): Promise<SavedUniverse> {
  const plan = world === 'real' ? realUniverse(seed) : generateUniverse(world, seed), { config } = plan;
  return inTx(db, async (tx) => {
    const u = await writeUniverse(tx, plan, as);
    await openClock(tx, u.universeId);
    await appointCoaches(tx, u.universeId, plan.seed, plan.names, new Map(plan.clubs.flatMap((c) => (c.coach ? [[c.name, c.coach]] : []))));
    await createGrowthProfiles(tx, u.universeId, config.startDay, plan.players.map((p, i) => ({ playerId: u.playerIds[i]!, seed: seedOf(plan.seed, 'growth', i), goalkeeper: p.position === 'GK' })));
    for (const [i, l] of u.leagues.entries()) {
      const { regulation } = plan.leagues[i]!;
      if (regulation) {
        const e = (await tx.query<{ rule: string }>('SELECT rule_set_id rule FROM competitions.edition WHERE id = $1', [l.editionId])).rows[0]!;
        await openDivision(tx, { competitionId: l.competitionId, season: plan.season, ruleSetId: e.rule, regulation, teamIds: l.teamIds, drawSeed: BigInt(seedOf(plan.seed, 'draw', plan.season, plan.countries[u.countryIds.indexOf(l.countryId)]!.code, l.category, l.tier)) });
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
    // Depois de todas as ligas: a copa ocupa as folgas que elas deixam.
    for (const [i, countryId] of u.countryIds.entries()) {
      const teamIds = u.leagues.filter((l) => l.countryId === countryId && l.category === 'men_first').sort((a, b) => a.tier - b.tier).flatMap((l) => l.teamIds);
      await openCup(tx, { universeId: u.universeId, countryId, season: plan.season, teamIds, ...(plan.cupName ? { name: plan.cupName } : {}), drawSeed: BigInt(seedOf(plan.seed, 'draw', plan.season, plan.countries[i]!.code, 'men_first', 'cup')) });
    }
    // Antes de alguém mandar em algum clube: o tamanho do mercado de cada país sai da folha com que ele nasceu, e nunca mais muda.
    await measureMarkets(tx, u.universeId, config.startDay);
    return u;
  });
}
