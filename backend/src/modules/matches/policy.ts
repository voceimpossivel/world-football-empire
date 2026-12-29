/**
 * O que fazer quando um treinador some. Vale para os dois lados do mesmo jeito.
 * Em nenhum caso a partida pausa, volta no tempo ou muda de resultado por causa de uma desconexão.
 */
export type Mode = 'competitive' | 'friendly';
export type Control = 'human' | 'autopilot';
export interface Policy {
  /** Sem sinal por este tempo, o lado passa ao controle automático. */
  autopilotAfterMs: number;
  /** Sem nenhum treinador humano por este tempo, a partida é encerrada sem resultado. null: nunca. */
  voidAfterMs: number | null;
  rollbackReasons: readonly RollbackReason[];
}
export type RollbackReason = 'infrastructure' | 'integrity' | 'agreement';

export const POLICIES: Record<Mode, Policy> = {
  // Sair não pode livrar ninguém de uma derrota: joga-se até o fim.
  competitive: { autopilotAfterMs: 30_000, voidAfterMs: null, rollbackReasons: ['infrastructure', 'integrity'] },
  friendly: { autopilotAfterMs: 60_000, voidAfterMs: 300_000, rollbackReasons: ['infrastructure', 'integrity', 'agreement'] },
};

/** absentMs: há quanto tempo cada lado não dá sinal; null para lado comandado por IA. */
export function decide(mode: Mode, absentMs: readonly [number | null, number | null]): { control: [Control, Control]; void: boolean } {
  const p = POLICIES[mode];
  const control = absentMs.map((ms) => (ms === null || ms >= p.autopilotAfterMs ? 'autopilot' : 'human')) as [Control, Control];
  const humans = absentMs.filter((ms) => ms !== null);
  return { control, void: p.voidAfterMs !== null && humans.length > 0 && humans.every((ms) => ms >= p.voidAfterMs!) };
}
