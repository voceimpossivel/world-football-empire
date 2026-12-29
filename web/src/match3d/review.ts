/** Revisão do VAR e imagem do impedimento. As medidas vêm prontas do motor; sem elas, nada é desenhado. */
import type { PlayEvent } from './actions.ts';

/** A imagem parada no passe: em que tick e onde ficam as duas linhas, em metros no comprimento do campo. */
export interface Still { /** Tick do lance na súmula. */ tick: number; pass: number; /** Penúltimo adversário, bola ou meio-campo: o que valer. */ line: number; /** O ponto mais avançado de quem recebeu. */ x: number }
const whole = (detail: string, key: string): number | null => { const m = new RegExp(`(?:^| )${key}=(-?\\d{1,7})(?: |$)`).exec(detail); return m ? Number(m[1]) : null; };

export function stillOf(e: PlayEvent): Still | null {
  if (e.type !== 'offside') return null;
  const pass = whole(e.detail, 'pass'), line = whole(e.detail, 'line'), x = whole(e.detail, 'x');
  return pass === null || line === null || x === null || pass > e.tick ? null : { tick: e.tick, pass, line: line / 100, x: x / 100 };
}
