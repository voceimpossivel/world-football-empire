/** Revisão do VAR e imagem do impedimento. As medidas vêm prontas do motor; sem elas, nada é desenhado. */
import type { PlayEvent } from './actions.ts';

/** A imagem parada no passe: em que tick e onde ficam as duas linhas, em metros no comprimento do campo. */
export interface Still { /** Quem recebeu o passe. */ home: boolean; player: number | null; /** Tick do lance na súmula. */ tick: number; pass: number; /** Penúltimo adversário, bola ou meio-campo: o que valer. */ line: number; /** O ponto mais avançado de quem recebeu. */ x: number }
const whole = (detail: string, key: string): number | null => { const m = new RegExp(`(?:^| )${key}=(-?\\d{1,7})(?: |$)`).exec(detail); return m ? Number(m[1]) : null; };

export function stillOf(e: PlayEvent): Still | null {
  if (e.type !== 'offside') return null;
  const pass = whole(e.detail, 'pass'), line = whole(e.detail, 'line'), x = whole(e.detail, 'x');
  return pass === null || line === null || x === null || pass > e.tick ? null : { home: e.side === 'home', player: whole(e.detail, 'player'), tick: e.tick, pass, line: line / 100, x: x / 100 };
}

/** Uma revisão: de quando o jogo parou até a decisão, e o tick do lance revisto. */
export interface Review { from: number; to: number; of: number }
export function reviewsOf(events: readonly PlayEvent[]): Review[] {
  return events.flatMap((e, i) => {
    const of = e.type === 'var_check' ? whole(e.detail, 'of') : null;
    return of === null || of > e.tick ? [] : [{ from: e.tick, to: events.slice(i).find((d) => d.type === 'var_decision')?.tick ?? Infinity, of }];
  });
}
/** Enquanto a cabine revê, a tela também: o lance em câmera lenta, repetido desde quatro segundos antes. */
const BACK = 200, PAST = 30, SLOW = 0.5;
export const reviewed = (r: Review, tick: number): number => r.of - BACK + (((tick - r.from) * SLOW) % (BACK + PAST));

const CHANCES = new Set(['shot', 'shot_blocked', 'save', 'woodwork', 'foul']);
/** Segundos de bola parada antes de rever, e quantos ticks do lance entram: antes, depois e em que velocidade. */
const PAUSE = 3.5, RECAP = { before: 150, after: 60, slow: 0.5 }, RECENT = 600;
/**
 * Ao vivo, com a bola parada: o tick a mostrar do último lance, em câmera lenta, como na TV. O relógio da partida não para.
 * since: desde quando a bola está parada. Qualquer lance novo interrompe, e pênalti não se troca por lance antigo.
 */
export function recapOf(events: readonly PlayEvent[], tick: number, since: number | null): number | null {
  if (since === null) return null;
  const past = events.filter((e) => e.tick <= tick), of = past.findLast((e) => CHANCES.has(e.type) && e.tick >= since - RECENT && e.tick <= since + 10), last = past.at(-1);
  if (!of || !last || past.some((e) => e.type === 'shootout_started' || (e.tick >= of.tick && (e.type === 'goal' || e.type === 'penalty')))) return null;
  const on = (tick - Math.max(since, last.tick) - PAUSE * 50) * RECAP.slow, at = of.tick - RECAP.before + on;
  return on >= 0 && at < of.tick + RECAP.after ? at : null;
}
