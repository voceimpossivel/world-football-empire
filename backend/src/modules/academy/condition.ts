/** Cansaço em décimos de milésimo, inteiro. Condição = 1 - cansaço. Contas inteiras para o banco e o modelo darem o mesmo número. */
export const FATIGUE = {
  max: 10_000,
  /** Percentual do cansaço que uma noite recupera. */
  recovery: 25,
  /** 90 minutos de jogo. */
  match: 3_500,
  /** Um dia de treino em intensidade 100. Em dia de jogo não há treino. */
  training: 600,
  /** Um dia parado por lesão, sem jogo nem treino. Não é cansaço, é falta de ritmo: em duas semanas a condição se acomoda perto de 0,68. */
  injured: 800,
} as const;

/** Cansaço ao fim do dia. processDay faz a mesma conta em SQL, com estas constantes; um teste compara as duas. */
export function nextFatigue(fatigue: number, minutes: number, intensity: number, injured = false): number {
  const load = injured ? FATIGUE.injured : minutes > 0 ? Math.floor((minutes * FATIGUE.match) / 90) : Math.floor((intensity * FATIGUE.training) / 100);
  return Math.min(FATIGUE.max, fatigue - Math.ceil((fatigue * FATIGUE.recovery) / 100) + load);
}
export const conditionOf = (fatigue: number): number => (FATIGUE.max - fatigue) / FATIGUE.max;
