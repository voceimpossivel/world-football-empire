/** O que a tela faz em cada gol: segura a imagem com a bola na rede, comemora, mostra o gol de novo em câmera lenta e só então segue. Sem Three.js. */
import { TICKS } from './frames.ts';

/** Segundos parados no instante do gol: a simulação recoloca os times para a saída no mesmo tick, e sem a pausa ninguém veria a bola entrar. */
export const CHEER = 3.7;
/** O mesmo em cada cobrança da disputa de pênaltis: a seguinte começa no próprio tick. */
export const KICK = 1.8;
/** Ticks entre dois quadros do motor: o último antes da recolocação. */
export const FRAME = 2;
/** Quando a câmera de transmissão corta para o autor do gol. */
export const CLOSE = 1.3;
/** Quando fecha no rosto dele. */
export const FACE = 2.5;
/** O gol revisto: de quantos ticks antes, em que velocidade, e segundos de sobra depois que a bola entra. */
const AGAIN = { from: 3.2 * TICKS, speed: 0.45, end: 1.1 };

export interface Hold { tick: number; for: number; /** Tick mostrado na repetição em câmera lenta. */ again: number | null; /** Cobrança da disputa: só a pausa. */ kick: boolean }

export class GoalShow {
  goals: readonly number[] = [];
  kicks: readonly number[] = [];
  hold: Hold | null = null;
  /** O último gol mostrado. O relógio ainda passa por ele ao sair da comemoração, e isso não é outro gol. */
  #seen = -1;
  /** A pessoa foi para outro instante: qualquer gol pode ser visto de novo. */
  clear(): void { this.hold = null; this.#seen = -1; }
  /** Avança a comemoração. 'go': acabou, e o relógio segue de `tick`. 'cut': a imagem muda de lugar. from: há quadros para rever desde este tick? Nulo quando não se revê. */
  step(dt: number, from: ((tick: number) => boolean) | null): { tick: number } | 'cut' | null {
    const h = this.hold;
    if (!h) return null;
    if (h.again !== null) { h.again += dt * TICKS * AGAIN.speed; if (h.again < h.tick + AGAIN.end * TICKS * AGAIN.speed) return null; }
    else {
      const was = h.for;
      h.for += dt;
      if (h.kick) { if (h.for <= KICK) return null; this.hold = null; this.#seen = h.tick; return { tick: h.tick }; }
      if (h.for <= CHEER) return [CLOSE, FACE].some((c) => was < c && h.for >= c) ? 'cut' : null;
      if (from?.(h.tick - AGAIN.from)) { h.again = h.tick - AGAIN.from; return 'cut'; }
    }
    this.hold = null; this.#seen = h.tick;
    return { tick: h.tick };
  }
  /** O relógio passou por um gol? Devolve o tick em que ele deve ficar parado. */
  meet(before: number, now: number): number | null {
    if (this.hold || now - before > 10 * TICKS) return null;
    const next = (list: readonly number[]) => list.find((g) => g > before && g <= now && g !== this.#seen), kick = next(this.kicks), goal = next(this.goals) ?? kick;
    if (goal === undefined) return null;
    this.hold = { tick: goal, for: 0, again: null, kick: goal === kick };
    return goal - FRAME;
  }
}
