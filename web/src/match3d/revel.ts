/** A corrida depois do gol. A imagem da partida está parada nesse instante, e a repetição vem logo em seguida: é só imagem, e não muda onde o motor pôs cada um. Sem Three.js. */
import type { Moment } from './frames.ts';

export interface Runner { x: number; y: number; vx: number; vy: number }
/** Metros percorridos em `t` segundos por quem arranca do zero até `top` metros por segundo. */
const ran = (t: number, top: number): number => (t <= 0 ? 0 : (top * t * t) / (t + 0.45));

function spots(m: Moment, star: number, t: number, L: number, W: number): Map<number, [number, number]> {
  const out = new Map<number, [number, number]>(), s = m.players[star]!, corner = [Math.sign(s.x || 1) * (L - 2), Math.sign(s.y || 1) * (W - 2)] as const;
  const [dx, dy] = [corner[0] - s.x, corner[1] - s.y], d = Math.hypot(dx, dy) || 1, go = Math.min(d, ran(t - 0.25, 5.4)), hero: [number, number] = [s.x + (dx / d) * go, s.y + (dy / d) * go];
  out.set(star, hero);
  const from = star < 11 ? 0 : 11;
  // Os companheiros correm para o autor e param em volta dele; o goleiro fica na área.
  for (let i = from + 1; i < from + 11; i++) {
    const p = m.players[i]!;
    if (i === star || !p.on) continue;
    const a = i * 2.4, to = [hero[0] + Math.cos(a) * 2.1, hero[1] + Math.sin(a) * 2.1] as const, [ax, ay] = [to[0] - p.x, to[1] - p.y], far = Math.hypot(ax, ay) || 1, step = Math.min(far, ran(t - 0.4 - ((i * 0.37) % 0.5), 5.9));
    out.set(i, [p.x + (ax / far) * step, p.y + (ay / far) * step]);
  }
  return out;
}
/** Onde está cada um do time que marcou, `t` segundos depois do gol. */
export function revelAt(m: Moment, star: number, t: number, L: number, W: number): Map<number, Runner> {
  const now = spots(m, star, t, L, W), old = spots(m, star, t - 0.05, L, W), out = new Map<number, Runner>();
  for (const [i, [x, y]] of now) { const [ox, oy] = old.get(i)!; out.set(i, { x, y, vx: (x - ox) / 0.05, vy: (y - oy) / 0.05 }); }
  return out;
}
