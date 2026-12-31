/**
 * Premiação real das competições, na moeda em que cada uma é anunciada. Fontes e contas em docs/dados-reais/premiacao.md.
 * O dinheiro do jogo é menor que o de verdade: todo valor passa pela mesma escala, e a proporção entre competições e fases é a real.
 */

/** Cotações de fechamento (PTAX) de 29/12/2026; a libra pela paridade com o euro de 07/12/2026. */
const FX = { BRL: 1, USD: 5.6797, EUR: 6.0546, GBP: 6.0546 / .8367 } as const;
/** Um real do jogo para cada dez de verdade. Escolha do jogo, não dado real: ver o documento. */
export const PRIZE_SCALE = .1;

/** Valor de cada fase, pela chave dela no regulamento. Um número vale para todos; a lista é [primeira divisão, segunda, demais]. */
type Value = number | readonly [number, number, number];
export interface PrizeTable {
  currency: keyof typeof FX;
  /** Pago a quem entra em campo ou é sorteado na fase. */
  reach?: Record<string, Value>;
  /** Pago a quem passa da fase e a quem cai nela; na final, o campeão e o vice. */
  won?: Record<string, Value>;
  lost?: Record<string, Value>;
  /** Por jogo da fase de grupos ou de liga. */
  win?: Record<string, number>;
  draw?: Record<string, number>;
  /** Classificação final da fase de liga: cota por posição (a última leva uma, a primeira tantas quantos são os clubes) e bônus dos primeiros. */
  table?: { stage: string; share: number; bonus: readonly (readonly [number, number])[] };
}

const uefa = (entry: number, win: number, share: number, top: number, next: number, playoff: number, r16: number, qf: number, sf: number, final: number, title: number): PrizeTable => ({
  currency: 'EUR',
  reach: { liga: entry, repescagem: playoff, oitavas: r16, quartas: qf, semifinal: sf, final },
  won: { final: title }, win: { liga: win }, draw: { liga: Math.round(win / 3) },
  table: { stage: 'liga', share, bonus: [[8, top], [16, next]] },
});

/** A AFC paga por vitória na liga, uma cota por fase alcançada e o prêmio da final. */
const AFC: PrizeTable = {
  currency: 'USD',
  reach: Object.fromEntries(['oeste', 'leste'].map((x) => [x, 800_000]).concat([['oitavas_oeste', 200_000], ['oitavas_leste', 200_000], ['quartas', 400_000], ['semifinal', 600_000]])),
  won: { final: 10_000_000 }, lost: { final: 4_000_000 }, win: { oeste: 100_000, leste: 100_000 },
};

/** A CAF anuncia um total por colocação; aqui ele sai aos poucos, cada fase somando a diferença para a anterior. */
const caf = (group: number, quarter: number, semi: number, runnerUp: number, champion: number): PrizeTable => ({
  currency: 'USD',
  reach: { grupos: group, quartas: quarter - group, semifinal: semi - quarter },
  won: { final: champion - semi }, lost: { final: runnerUp - semi },
});

/**
 * Como a liga real divide o prêmio por posição. Só o desenho vem de fora: o total continua o do jogo, e o que muda é a parte de cada um.
 * Série A: cotas anunciadas do 1º ao 16º, os quatro rebaixados sem nada. Premier League: uma cota por posição, 20 para o campeão e 1 para o último.
 */
const SERIE_A_2026 = [48.1, 45.7, 43.3, 40.9, 38.5, 36.1, 33.7, 31.3, 28.8, 26.4, 20.7, 19.2, 17.8, 17.3, 16.8, 16.3];
export const LEAGUE_SHAPES: Record<string, (position: number, clubs: number) => number> = {
  'Série A do Brasil': (position) => SERIE_A_2026[position - 1] ?? 0,
  'Premier League': (position, clubs) => clubs - position + 1,
};

/** Fração do bolo de prêmios que cabe à posição; null se a liga não tem desenho real. */
export function leagueShare(name: string, position: number, clubs: number): number | null {
  const shape = LEAGUE_SHAPES[name];
  if (!shape) return null;
  let all = 0;
  for (let p = 1; p <= clubs; p++) all += shape(p, clubs);
  return shape(position, clubs) / all;
}

export const PRIZE_TABLES: Readonly<Record<string, PrizeTable>> = {
  'Liga dos Campeões da UEFA': uefa(18_620_000, 2_100_000, 275_000, 2_000_000, 1_000_000, 1_000_000, 11_000_000, 12_500_000, 15_000_000, 18_500_000, 6_500_000),
  'Liga Europa da UEFA': uefa(4_310_000, 450_000, 75_000, 600_000, 300_000, 300_000, 1_750_000, 2_500_000, 4_200_000, 7_000_000, 6_000_000),
  'Liga Conferência da UEFA': uefa(3_170_000, 400_000, 28_000, 400_000, 200_000, 200_000, 800_000, 1_300_000, 2_500_000, 4_000_000, 3_000_000),
  'Copa Libertadores': {
    currency: 'USD',
    reach: { fase1: 400_000, fase2: 500_000, fase3: 600_000, grupos: 1_000_000, oitavas: 1_250_000, quartas: 1_700_000, semifinal: 2_300_000 },
    won: { final: 25_000_000 }, lost: { final: 7_000_000 }, win: { grupos: 340_000 },
  },
  'Copa Sul-Americana': {
    currency: 'USD',
    reach: { grupos: 300_000, playoff: 500_000, oitavas: 600_000, quartas: 700_000, semifinal: 800_000 },
    won: { final: 10_000_000 }, lost: { final: 2_500_000 }, win: { grupos: 125_000 },
  },
  'Copa do Brasil': {
    currency: 'BRL',
    reach: {
      fase1: 400_000, fase2: [1_380_000, 1_380_000, 830_000], fase3: [1_530_000, 1_530_000, 950_000], fase4: [1_680_000, 1_680_000, 1_070_000],
      fase5: 2_000_000, oitavas: 3_000_000, quartas: 4_000_000, semifinal: 9_000_000,
    },
    won: { final: 78_000_000 }, lost: { final: 34_000_000 },
  },
  'Liga dos Campeões da AFC': AFC,
  'Liga dos Campeões da CAF': caf(700_000, 900_000, 1_200_000, 2_000_000, 6_000_000),
  'Copa da Confederação da CAF': caf(400_000, 550_000, 750_000, 1_000_000, 4_000_000),
  'Copa Intercontinental da FIFA': { currency: 'USD', won: { final: 5_000_000 }, lost: { derbi: 1_000_000, challenger: 2_000_000, final: 4_000_000 } },
  // A cota do campeão vem da Conmebol e é anunciada já em reais junto com a da CBF.
  'Segunda Liga dos Campeões da AFC': {
    currency: 'USD',
    reach: Object.fromEntries(['oeste', 'leste'].flatMap((x) => [[x, 300_000], [`oitavas_${x}`, 80_000], [`quartas_${x}`, 160_000], [`semifinal_${x}`, 240_000]])),
    won: { final: 2_500_000 }, lost: { final: 1_000_000 },
  },
  // Só o prêmio do título tem valor confirmado em fonte.
  'Copa dos Campeões da Concacaf': { currency: 'USD', won: { final: 5_000_000 } },
  'Recopa Sul-Americana': { currency: 'USD', won: { final: 1_800_000 }, lost: { final: 900_000 } },
  'EFL Cup': { currency: 'GBP', won: { final: 100_000 }, lost: { final: 50_000 } },
  // Os totais acumulados dos finalistas; as fases anteriores não têm valor em fonte.
  'Coupe de France': { currency: 'EUR', won: { final: 1_222_000 }, lost: { final: 820_000 } },
  'Supercopa Rei': { currency: 'BRL', reach: { final: 6_350_000 }, won: { final: 5_200_000 } },
  'Coppa Italia': {
    currency: 'EUR',
    reach: { fase1: 25_000, fase2: 50_000, oitavas: 400_000, quartas: 850_000, semifinal: 1_700_000 },
    won: { final: 4_000_000 }, lost: { final: 1_700_000 },
  },
  'FA Cup': {
    currency: 'GBP',
    won: { fase3: 121_500, fase4: 127_000, fase5: 238_500, quartas: 477_000, semifinal: 1_060_000, final: 2_120_000 },
    lost: { fase3: 26_500, semifinal: 530_000, final: 1_060_000 },
  },
  'DFB-Pokal': {
    currency: 'EUR',
    reach: { preliminar: 228_189, fase32: 228_189, oitavas: 912_755, quartas: 1_825_509, semifinal: 3_651_019 },
    won: { final: 6_036_350 }, lost: { final: 4_024_234 },
  },
};

/** O que um clube fez numa edição. */
export interface Campaign {
  tier: number | null;
  /** Fases em que está ou esteve, e o desfecho de cada confronto já decidido. */
  reached: ReadonlySet<string>;
  ties: ReadonlyMap<string, boolean>;
  wins: ReadonlyMap<string, number>;
  draws: ReadonlyMap<string, number>;
  /** Posição na fase de liga, quando ela já acabou, e quantos a disputaram. */
  place?: { position: number; clubs: number } | undefined;
}

const PHASE: Record<string, string> = {
  preliminar: 'fase preliminar', fase1: '1ª fase', fase2: '2ª fase', fase3: '3ª fase', fase4: '4ª fase', fase5: '5ª fase', fase32: 'fase de 32',
  oeste: 'primeira fase', leste: 'primeira fase', oitavas_oeste: 'oitavas', oitavas_leste: 'oitavas', quartas_oeste: 'quartas', quartas_leste: 'quartas', semifinal_oeste: 'semifinal', semifinal_leste: 'semifinal', derbi: 'Dérbi das Américas', challenger: 'Copa Challenger',
  liga: 'fase de liga', grupos: 'fase de grupos', repescagem: 'repescagem', playoff: 'repescagem', oitavas: 'oitavas', quartas: 'quartas', semifinal: 'semifinal', final: 'final',
};

/** Tudo o que a campanha já rendeu, em reais do jogo. `what` identifica cada parcela para não pagar duas vezes. */
export function earnings(table: PrizeTable, c: Campaign): { what: string; amount: number; label: string }[] {
  const out: { what: string; amount: number; label: string }[] = [], rate = FX[table.currency] * PRIZE_SCALE;
  const add = (what: string, value: Value | undefined, label: string): void => {
    const v = typeof value === 'number' || value === undefined ? value : value[c.tier === 1 ? 0 : c.tier === 2 ? 1 : 2];
    if (v) out.push({ what, amount: v * rate, label });
  };
  const phase = (s: string): string => PHASE[s] ?? s;
  /** A fase com a preposição: "nas quartas", "no Dérbi das Américas", "na final". */
  const at = (s: string): string => `${/^(oitavas|quartas)/.test(phase(s)) ? 'nas' : s === 'derbi' ? 'no' : 'na'} ${phase(s)}`;
  for (const s of c.reached) add(`${s}:vaga`, table.reach?.[s], `participação ${at(s)}`);
  for (const [s, won] of c.ties) add(`${s}:${won ? 'passou' : 'caiu'}`, (won ? table.won : table.lost)?.[s], s === 'final' ? (won ? 'título' : 'vice') : `${won ? 'classificação' : 'queda'} ${at(s)}`);
  for (const [word, per, count] of [['vitória', table.win, c.wins], ['empate', table.draw, c.draws]] as const)
    for (const [s, n] of count) for (let i = 1; i <= n; i++) add(`${s}:${word}${i}`, per?.[s], `${word} ${at(s)}`);
  if (table.table && c.place) {
    const { position, clubs } = c.place, bonus = table.table.bonus.find(([last]) => position <= last)?.[1] ?? 0;
    add(`${table.table.stage}:posicao`, table.table.share * (clubs - position + 1) + bonus, `${position}º ${at(table.table.stage)}`);
  }
  return out;
}
