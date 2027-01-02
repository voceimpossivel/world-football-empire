// O que um treinador decide antes da partida. Puro, sem sorteio e só com inteiros: a mesma situação dá sempre o mesmo plano.
import { FORMATIONS } from '../matches/contract.ts';

export const STYLES = ['balanced', 'possession', 'pressing', 'counter', 'wide'] as const;
export type Style = (typeof STYLES)[number];
export type Formation = (typeof FORMATIONS)[number];

interface Orders { line: number; width: number; intensity: number }
/** De onde cada estilo parte. 50 é o neutro do motor. */
const BASE: Record<Style, Orders> = {
  balanced: { line: 48, width: 53, intensity: 48 },
  possession: { line: 52, width: 55, intensity: 52 },
  pressing: { line: 62, width: 50, intensity: 64 },
  counter: { line: 44, width: 49, intensity: 57 },
  wide: { line: 50, width: 59, intensity: 51 },
};
/**
 * A formação preferida em jogo parelho, como favorito e como azarão. No motor das regras 4 o 4-4-2 rende um pouco
 * mais que as outras duas; por isso cada estilo o prefere em ao menos uma situação, e o contra-ataque, o que mais rende, não o usa em jogo parelho.
 * Medido por bench/coach-lab.ts; refazer quando as regras do motor mudarem.
 */
const SHAPE: Record<Style, { even: Formation; favourite: Formation; underdog: Formation }> = {
  balanced: { even: '4-4-2', favourite: '4-3-3', underdog: '4-4-2' },
  possession: { even: '4-4-2', favourite: '4-3-3', underdog: '3-5-2' },
  pressing: { even: '4-3-3', favourite: '3-5-2', underdog: '4-4-2' },
  counter: { even: '3-5-2', favourite: '4-3-3', underdog: '4-4-2' },
  wide: { even: '4-4-2', favourite: '4-3-3', underdog: '3-5-2' },
};
export const RULES = {
  /** Quanto a formação preferida pode render menos e ainda ser a escolhida, em centésimos de ponto por atleta. */
  loyalty: 150,
  /** Mando, em pontos de reputação, e a diferença que faz um favorito. */
  home: 4, gap: 10, favourite: { line: 6, width: 4 }, underdog: { line: -8, width: -6 },
  /** Fase do rival: só com três jogos ou mais, por pontos em cada 100 disputados. */
  games: 3, hot: 67, cold: 25, hotLine: -4, coldLine: 4,
  /** Condição média dos titulares, em %. */
  tired: 75, fresh: 92, tiredIntensity: -8, freshIntensity: 4,
  /** Minutos das trocas (em 90), no máximo uma em cada; quem entra rende ao menos esta parte (%) de quem sai. */
  /** Reações ao placar e às expulsões: quanto muda em relação ao plano, em cada minuto conferido. A última que valer é a que fica. */
  reactions: [
    { minute: 60, when: 'losing', line: 8, intensity: 8 },
    { minute: 60, when: 'winning_by_two', intensity: -10 },
    { minute: 75, when: 'losing', line: 14, intensity: 16 },
    { minute: 75, when: 'drawing', line: 0, intensity: 0 },
    { minute: 75, when: 'winning', line: -8, intensity: -4 },
    { minute: 46, when: 'fewer_players', line: -10 }, { minute: 61, when: 'fewer_players', line: -10 }, { minute: 76, when: 'fewer_players', line: -10 },
  ],
  /**
   * Poupar titulares, só em estadual e fora do mata-mata: a partir desta diferença de reputação, um atleta, e mais um a cada `step` pontos.
   * O time que sobra rende ao menos `worth` % do titular; senão, poupa-se menos.
   */
  rest: { gap: 20, step: 8, most: 6, worth: 90 },
  swaps: [60, 70, 78], earlySwaps: [54, 64, 74], worth: 85,
} as const;

/** Tudo o que se usa do rival, e tudo é público: a tática salva dele não tem como chegar aqui. */
export interface Rival { reputation: number; /** Nos últimos jogos com placar. */ points: number; games: number }
export interface OwnTeam {
  reputation: number; home: boolean;
  /** Rendimento médio dos onze em cada formação, em centésimos. */
  fit: Record<Formation, number>;
  /** Condição média dos titulares, em %. */
  condition: number;
}
/** Uma troca possível: índices no elenco da partida, fôlego em % e rendimento em centésimos, na mesma vaga. */
export interface Swap { out: number; in: number; stamina: number; outRating: number; inRating: number }
/** code diz o motivo; os números são os que decidiram e, em line, width e intensity, quanto mudou. */
export type Reason = { code: 'style' | 'formation' | 'favourite' | 'underdog' | 'rival_in_form' | 'rival_out_of_form' | 'tired' | 'fresh' | 'substitution' | 'reaction' | 'rest' } & { [k: string]: string | number };
export interface MatchPlan extends Orders { formation: Formation; reasons: Reason[] }

const pct = (n: number): number => Math.min(100, Math.max(0, n));

export function planMatch(style: Style, own: OwnTeam, rival: Rival): MatchPlan {
  const base = BASE[style], { line, width, intensity } = base, R = RULES;
  const gap = own.reputation - rival.reputation + (own.home ? R.home : -R.home), facts = { own: own.reputation, rival: rival.reputation, home: own.home ? 1 : 0 };
  const situation = gap >= R.gap ? 'favourite' : gap <= -R.gap ? 'underdog' : 'even', preferred = SHAPE[style][situation];
  const score = (f: Formation): number => own.fit[f] + (f === preferred ? R.loyalty : 0);
  const formation = FORMATIONS.reduce((a, b) => (score(b) > score(a) ? b : a));
  const reasons: Reason[] = [
    { code: 'style', style, line, width, intensity },
    { code: 'formation', situation, preferred, loyalty: R.loyalty, ...own.fit },
  ];
  if (situation !== 'even') reasons.push({ code: situation, ...facts, ...R[situation] });
  if (rival.games >= R.games) {
    const rate = Math.floor(100 * rival.points / (3 * rival.games)), seen = { points: rival.points, games: rival.games };
    if (rate >= R.hot) reasons.push({ code: 'rival_in_form', ...seen, line: R.hotLine });
    if (rate <= R.cold) reasons.push({ code: 'rival_out_of_form', ...seen, line: R.coldLine });
  }
  if (own.condition < R.tired) reasons.push({ code: 'tired', condition: own.condition, intensity: R.tiredIntensity });
  if (own.condition >= R.fresh) reasons.push({ code: 'fresh', condition: own.condition, intensity: R.freshIntensity });
  const total = (k: keyof Orders): number => pct(reasons.reduce((n, r) => n + Number(r[k] ?? 0), 0));
  return { formation, line: total('line'), width: total('width'), intensity: total('intensity'), reasons };
}

/** Quantos titulares o jogo permite poupar. Usa só a reputação dos dois, que é pública. */
export function restCount(own: { reputation: number }, rival: Rival): number {
  const gap = own.reputation - rival.reputation, R = RULES.rest;
  return gap < R.gap ? 0 : Math.min(R.most, 1 + Math.floor((gap - R.gap) / R.step));
}

/** Como em matches.command.only_when. */
export const WHEN = { losing: 1, drawing: 2, winning: 3, winning_by_two: 5, fewer_players: 6 } as const;
export type Reaction = { code: 'reaction'; minute: number; when: keyof typeof WHEN; line?: number; intensity?: number };
/** O que o treinador já deixa combinado para o segundo tempo, conforme o placar, e para quando perder alguém. Valores finais, não diferenças. */
export const planReactions = (plan: Orders): Reaction[] => (RULES.reactions as readonly { minute: number; when: keyof typeof WHEN; line?: number; intensity?: number }[]).map(({ minute, when, line, intensity }) => ({
  code: 'reaction', minute, when, ...(line === undefined ? {} : { line: pct(plan.line + line) }), ...(intensity === undefined ? {} : { intensity: pct(plan.intensity + intensity) }) }));

/**
 * Trocas marcadas antes do apito: saem os de menos fôlego que tenham um reserva à altura.
 * O plano não muda se alguém se machucar ou for expulso: o motor recusa a troca que não couber mais.
 */
/** start: trocas já marcadas antes (o minuto segue a ordem); blocked: quem já não pode sair ou entrar por outra ordem. */
export function planSwaps(style: Style, options: readonly Swap[], max: number, start = 0, blocked: { outs?: ReadonlySet<number>; ins?: ReadonlySet<number> } = {}): Reason[] {
  const gone = new Set<number>(blocked.outs), used = new Set<number>(blocked.ins), out: Reason[] = [], minutes = style === 'pressing' ? RULES.earlySwaps : RULES.swaps;
  for (const s of [...options].sort((a, b) => a.stamina - b.stamina || a.out - b.out || b.inRating - a.inRating || a.in - b.in)) {
    if (start + out.length >= Math.min(max, minutes.length)) break;
    if (gone.has(s.out) || used.has(s.in) || s.inRating * 100 < s.outRating * RULES.worth) continue;
    gone.add(s.out); used.add(s.in);
    out.push({ code: 'substitution', minute: minutes[start + out.length]!, ...s });
  }
  return out;
}
