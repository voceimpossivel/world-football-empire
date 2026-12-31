/** Cansaço em décimos de milésimo, inteiro. Condição = 1 - cansaço. Contas inteiras para o banco e o modelo darem o mesmo número. */
export const FATIGUE = {
  max: 10_000,
  /** 90 minutos de jogo. */
  match: 3_000,
  /** Um dia de treino em intensidade 100. Em dia de jogo não há treino. Semanas só de treino em intensidade 50 acomodam a condição perto de 0,96. */
  training: 300,
  /** O que cada ponto acima de 50 pesa a mais, na mesma escala: treinar em 80 cansa 285 por dia, e não 240. Até 50 nada muda. */
  hard: 150,
  /** Um dia parado por lesão, sem jogo nem treino. Não é cansaço, é falta de ritmo: em duas semanas a condição de um atleta comum se acomoda perto de 0,69. */
  injured: 1_300,
} as const;
/**
 * Percentual do cansaço que uma noite recupera, de atleta para atleta: mais fôlego recupera antes, e a idade pesa a partir dos 28.
 * Um atleta de 25 anos e fôlego 60 recupera 42%: quem jogou 90 minutos volta a cerca de 88% em três dias, 91% em quatro e 96% em uma semana.
 */
export const RECOVERY = { base: 42, stamina: 60, perPoint: 5, prime: 27, perYear: 2, min: 30, max: 50 } as const;
export function recoveryOf(ageDays: number, stamina: number): number {
  const old = Math.max(0, Math.trunc(ageDays / 365) - RECOVERY.prime);
  return Math.min(RECOVERY.max, Math.max(RECOVERY.min, RECOVERY.base + Math.trunc((stamina - RECOVERY.stamina) / RECOVERY.perPoint) - Math.trunc(old / RECOVERY.perYear)));
}

/**
 * Carga individual, em % do treino da equipe, e quanto a mais do cansaço a noite leva embora, em pontos de porcentagem. Só vale em dia de treino.
 * auto é a comissão técnica, em todo clube: quem está com o cansaço em tiredFrom ou mais treina leve naquele dia.
 */
export const LOADS = { auto: { training: 100, rest: 0 }, rest: { training: 0, rest: 6 }, light: { training: 50, rest: 3 }, normal: { training: 100, rest: 0 }, extra: { training: 130, rest: 0 } } as const;
export type Load = keyof typeof LOADS;
/** O descanso acaba sozinho, para ninguém ficar esquecido perdendo físico: com o atleta recuperado (cansaço até fatigue) ou depois de days dias. */
export const REST = { days: 7, fatigue: 500 } as const;
export const TIRED_FROM = 3_000;
export const loadOn = (load: Load, fatigue: number): Load => (load === 'auto' ? (fatigue >= TIRED_FROM ? 'light' : 'normal') : load);

/** Cansaço ao fim do dia. processDay faz a mesma conta em SQL, com estas constantes; um teste compara as duas. */
/** O cansaço de um dia de treino. */
export const trainingLoad = (intensity: number): number => Math.floor((intensity * FATIGUE.training) / 100) + Math.floor((Math.max(0, intensity - 50) * FATIGUE.hard) / 100);

export function nextFatigue(fatigue: number, minutes: number, intensity: number, recovery: number, injured = false, plan: Load = 'auto'): number {
  const mine = LOADS[loadOn(plan, fatigue)], trains = !injured && minutes === 0;
  if (trains) { intensity = Math.min(100, Math.floor((intensity * mine.training) / 100)); recovery += mine.rest; }
  const load = injured ? FATIGUE.injured : minutes > 0 ? Math.floor((minutes * FATIGUE.match) / 90) : trainingLoad(intensity);
  return Math.min(FATIGUE.max, fatigue - Math.ceil((fatigue * recovery) / 100) + load);
}
export const conditionOf = (fatigue: number): number => (FATIGUE.max - fatigue) / FATIGUE.max;
