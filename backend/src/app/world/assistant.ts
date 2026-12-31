import type { Tx } from '../../platform/db.ts';
import { conditionsOf, plansWithOwner, setAssistantPlan, squadOn, type Load } from '../../modules/academy/contract.ts';
import { injuriesOn, type Outlook } from '../../modules/medical/contract.ts';
import { SOON } from '../day-report.ts';
import { risks } from './day-note.ts';

/** Abaixo desta condição o auxiliar alivia o treino; abaixo de SOON.condition (a do aviso do boletim), dá descanso. */
export const EASE = .85;

/** O critério: cansaço pede descanso; risco alto de lesão pede treino leve, que não deixa perder físico como o descanso repetido deixaria. */
export function loadFor(condition: number, risk: Outlook | undefined): Load {
  if (condition < SOON.condition) return 'rest';
  return condition < EASE || risk?.level === 'high' || risk?.level === 'very_high' ? 'light' : 'auto';
}

const shift = (day: string, n: number): string => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

/** Nas equipes que entregaram a rotina ao auxiliar: a carga de amanhã de cada atleta são. Escolha feita pela pessoa fica como está. */
export async function assistantDay(tx: Tx, universeId: string, day: string): Promise<void> {
  const { rows } = await tx.query<{ team: string }>('SELECT team_id team FROM squad.assistant_care WHERE universe_id = $1 ORDER BY team_id', [universeId]);
  const tomorrow = shift(day, 1);
  for (const { team } of rows) {
    const ids = await squadOn(tx, team, day), condition = await conditionsOf(tx, ids), hurt = await injuriesOn(tx, ids, day), plans = await plansWithOwner(tx, team, tomorrow);
    const fit = ids.filter((id) => !hurt.has(id) && condition.has(id));
    const risk = await risks(tx, fit.map((id) => ({ player_id: id, condition: condition.get(id)! })), day);
    for (const id of fit) {
      const now = plans.get(id);
      if (now && !now.free) continue;
      const load = loadFor(condition.get(id)!, risk.get(id));
      if (load !== (now?.load ?? 'auto')) await setAssistantPlan(tx, { universeId, teamId: team, playerId: id, on: tomorrow, load, focus: now?.focus ?? null });
    }
  }
}
