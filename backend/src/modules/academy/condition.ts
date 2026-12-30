/** Cansaço em décimos de milésimo, inteiro. Condição = 1 - cansaço. Contas inteiras para o banco e o modelo darem o mesmo número. */
export const FATIGUE = {
  max: 10_000,
  /** 90 minutos de jogo. */
  match: 3_500,
  /** Um dia de treino em intensidade 100. Em dia de jogo não há treino. Semanas só de treino em intensidade 50 acomodam a condição perto de 0,94. */
  training: 300,
  /** Um dia parado por lesão, sem jogo nem treino. Não é cansaço, é falta de ritmo: em duas semanas a condição de um atleta comum se acomoda perto de 0,69. */
  injured: 800,
} as const;
/**
 * Percentual do cansaço que uma noite recupera, de atleta para atleta: mais fôlego recupera antes, e a idade pesa a partir dos 28.
 * Um atleta de 25 anos e fôlego 60 recupera 26%.
 */
export const RECOVERY = { base: 26, stamina: 60, perPoint: 5, prime: 27, perYear: 2, min: 18, max: 34 } as const;
export function recoveryOf(ageDays: number, stamina: number): number {
  const old = Math.max(0, Math.trunc(ageDays / 365) - RECOVERY.prime);
  return Math.min(RECOVERY.max, Math.max(RECOVERY.min, RECOVERY.base + Math.trunc((stamina - RECOVERY.stamina) / RECOVERY.perPoint) - Math.trunc(old / RECOVERY.perYear)));
}

/** Cansaço ao fim do dia. processDay faz a mesma conta em SQL, com estas constantes; um teste compara as duas. */
export function nextFatigue(fatigue: number, minutes: number, intensity: number, recovery: number, injured = false): number {
  const load = injured ? FATIGUE.injured : minutes > 0 ? Math.floor((minutes * FATIGUE.match) / 90) : Math.floor((intensity * FATIGUE.training) / 100);
  return Math.min(FATIGUE.max, fatigue - Math.ceil((fatigue * recovery) / 100) + load);
}
export const conditionOf = (fatigue: number): number => (FATIGUE.max - fatigue) / FATIGUE.max;
