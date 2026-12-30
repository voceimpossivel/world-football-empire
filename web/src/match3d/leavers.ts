/** Quem deixa o jogo: trocado, expulso ou machucado. O motor tira o atleta no mesmo instante; a caminhada até a lateral é só imagem. Sem Three.js. */
import { parseDetail } from '../app/game.ts';
import type { PlayEvent } from './actions.ts';
import { emptyMoment, TICKS, type Track } from './frames.ts';
import type { Action } from './motion.ts';

export interface Leaver { /** Vaga em campo que era dele, de 0 a 21. */ slot: number; roster: number; tick: number; x: number; y: number; vx: number; vy: number; action: Action | null; limp: boolean }
/** Metros por segundo de quem sai andando depressa e de quem sai mancando. */
const PACE = 2.6, HURT = 1.5;
/** Segundos no chão antes de se levantar. */
const DOWN = 3;
/** Metros além da linha: ali ele some. */
const OUT = 3;
const WHO: Record<string, string> = { substitution: 'out', red_card: 'player', withdrawn: 'player' };
const BREAKS = new Set(['half_time', 'extra_time', 'extra_half_time', 'shootout_started']);
export const MOST = 4;

const before = emptyMoment();
/** Quem está a caminho da lateral mais próxima neste instante. Depende só do tick: voltar a repetição mostra o mesmo. */
export function leaversAt(track: Track, events: readonly PlayEvent[], tick: number, W: number): Leaver[] {
  const out: Leaver[] = [];
  for (const e of events) {
    const key = WHO[e.type], since = (tick - e.tick) / TICKS;
    if (!key || !e.side || since < 0 || since > DOWN + (W + OUT) / HURT) continue;
    const roster = parseDetail(e.detail)(key), from = e.side === 'home' ? 0 : 11;
    // No intervalo os times saem juntos: ninguém atravessa o campo sozinho.
    if (roster === null || events.some((x) => BREAKS.has(x.type) && Math.abs(x.tick - e.tick) <= TICKS) || (track.reach(e.tick - 2) ?? -1) < e.tick - 2) continue;
    track.sample(e.tick - 2, before);
    const slot = before.players.findIndex((p, i) => i >= from && i < from + 11 && p.on && p.roster === roster);
    if (slot < 0) continue;
    const hurt = events.find((x) => x.type === 'injury' && x.side === e.side && x.tick <= e.tick && parseDetail(x.detail)('player') === roster), p = before.players[slot]!;
    const fell = hurt ? (tick - hurt.tick) / TICKS : DOWN, rise = hurt ? Math.max(0, DOWN - (e.tick - hurt.tick) / TICKS) : 0, side = p.y < 0 ? -1 : 1, pace = hurt ? HURT : PACE;
    const gone = Math.max(0, since - rise) * pace, way = W + OUT - Math.abs(p.y);
    if (gone >= way) continue;
    const walks = since >= rise;
    out.push({ slot, roster, tick: e.tick, x: p.x, y: p.y + side * gone, vx: 0, vy: walks ? side * pace : 0, action: fell < DOWN ? { kind: 'fall', at: fell } : null, limp: !!hurt });
  }
  return out.slice(-MOST);
}
