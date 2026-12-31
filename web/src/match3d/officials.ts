/** Árbitro e assistentes. O motor decide as marcações, mas não manda onde eles estão: a posição aqui é só imagem, tirada da bola e da linha de defesa. Sem Three.js. */
import type { PlayEvent } from './actions.ts';
import { PHASE, RESTART, TICKS, type Moment } from './frames.ts';
import type { Action } from './motion.ts';

export interface Official { x: number; y: number; vx: number; vy: number; action: Action | null; /** O que leva na mão direita. */ holds: 'flag' | 'yellow' | 'red' | null }
/** Mais rápido que isto ninguém apita uma partida. */
const FASTEST = 7.2;
const SHOWS: Record<string, { by: 'referee' | 'assistant'; seconds: number }> = { yellow_card: { by: 'referee', seconds: 2.6 }, red_card: { by: 'referee', seconds: 2.6 }, penalty: { by: 'referee', seconds: 2 }, foul: { by: 'referee', seconds: 1.4 }, advantage: { by: 'referee', seconds: 2 }, offside: { by: 'assistant', seconds: 2.6 } };
const man = (): Official => ({ x: 0, y: 0, vx: 0, vy: 0, action: null, holds: null });
const clamp = (v: number, a: number, b: number): number => Math.min(b, Math.max(a, v));

export class Officials {
  /** Árbitro, assistente do lado da câmera (metade x positiva) e assistente do outro lado. */
  readonly men: readonly [Official, Official, Official] = [man(), man(), man()];
  #fresh = true;
  reset(): void { this.#fresh = true; }

  /** game: segundos de jogo desde o último passo. */
  step(m: Moment, events: readonly PlayEvent[], game: number, L: number, W: number): void {
    const b = m.ball, [referee, near, far] = this.men;
    // Corre na diagonal, um pouco atrás da jogada, e deixa a bola entre ele e um assistente.
    const x = clamp(b.x * 0.82 - Math.sign(b.x || 1) * 5, -L + 6, L - 6), y = clamp(b.y * 0.55 + (b.x > 0 ? 1 : -1) * 9, -W + 8, W - 8);
    // Longe da linha do chute: a menos de seis metros da bola, afasta-se.
    const dx = x - b.x, dy = y - b.y, d = Math.hypot(dx, dy) || 1, push = Math.max(0, 6 - d);
    this.#go(referee, x + (dx / d) * push, y + (dy / d) * push, game);
    // Escanteio do lado dele: fica atrás da bandeira, para não ficar colado em quem cobra.
    const back = (end: 1 | -1): number => (m.phase === PHASE.restart && m.restart === RESTART.corner && b.x * end > 0 && b.y * end < 0 ? 3.5 : 0);
    this.#go(near, clamp(lineOf(m, 1), 0, L) + back(1), -W - 0.9, game);
    this.#go(far, -clamp(lineOf(m, -1), 0, L) - back(-1), W + 0.9, game);
    this.#fresh = false;
    for (const o of this.men) { o.action = null; o.holds = o === referee ? null : 'flag'; }
    for (const e of events) {
      const s = SHOWS[e.type], at = (m.tick - e.tick) / TICKS;
      if (!s || at < 0 || at > s.seconds) continue;
      const who = s.by === 'referee' ? referee : b.x > 0 ? near : far, card = e.type === 'yellow_card' ? 'yellow' : e.type === 'red_card' ? 'red' : null;
      // Falta e cartão saem juntos: vale o cartão.
      if (who.holds === 'yellow' || who.holds === 'red') continue;
      who.action = { kind: 'raise', at, left: s.seconds - at }; if (who === referee) who.holds = card;
    }
  }
  #go(o: Official, x: number, y: number, game: number): void {
    if (this.#fresh) { Object.assign(o, { x, y, vx: 0, vy: 0 }); return; }
    if (game <= 0) { o.vx = o.vy = 0; return; }
    // Freia ao chegar e não troca de passo a cada quadro.
    const dx = x - o.x, dy = y - o.y, d = Math.hypot(dx, dy), v = d < 0.6 ? 0 : Math.min(FASTEST, d * 0.75), k = 1 - Math.exp(-game * 2.5);
    o.vx += ((d ? dx / d : 0) * v - o.vx) * k; o.vy += ((d ? dy / d : 0) * v - o.vy) * k;
    o.x += o.vx * game; o.y += o.vy * game;
  }
}
/** Penúltimo defensor de quem guarda o gol do lado `end`, ou a bola se ela estiver mais perto da linha de fundo: é ali que o assistente fica. Distância do meio, em metros. */
export function lineOf(m: Moment, end: 1 | -1): number {
  // Quem guarda este lado é o time do goleiro que está nele.
  const from = m.players[0]!.x * end > m.players[11]!.x * end ? 0 : 11, deep = m.players.slice(from, from + 11).filter((p) => p.on).map((p) => p.x * end).sort((a, b) => b - a);
  return Math.max(0, deep[1] ?? 0, m.ball.x * end);
}
