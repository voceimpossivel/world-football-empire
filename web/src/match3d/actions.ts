/** Que gesto cada jogador faz em um instante. Tudo sai dos quadros e dos lances do servidor; aqui só se escolhe a animação. */
import { parseDetail } from '../app/game.ts';
import { emptyMoment, PHASE, PLAYERS, RESTART, TICKS, type Down, type Moment, type Strike, type Touch, type Track } from './frames.ts';
import { holder, keeperNear } from './touch.ts';
import { headingOf, turnBetween, type Action, type Spot } from './motion.ts';

export interface PlayEvent { tick: number; type: string; side: 'home' | 'away' | null; detail: string }
/** Lance já ligado a quem o faz: índice de 0 a 21 em campo. */
interface Cue { tick: number; kind: 'fall' | 'catch' | 'dive' | 'goal' | 'grab'; player: number; side: number; home: boolean; high: number; ball?: Spot }

interface Act { action: Action | null; aim: { x: number; y: number } | null; /** Mancando. */ limp?: boolean; /** Bote na bola do rival. */ low?: number; /** Na barreira: segundos desde a cobrança. */ wall?: number; /** De 0 a 1: braço erguido, pedindo a bola. */ raise?: number; /** Aponta a marcação para este rumo do campo. */ point?: { x: number; y: number; w: number }; /** Levou um carrinho e seguiu de pé: segundos desde o instante em que as pernas se cruzam. */ dodge?: { at: number; trip: boolean }; /** Rival de quem se protege a bola. */ guard?: { x: number; y: number; w: number } | null; /** Finta: 1 corta para a esquerda, -1 para a direita; `at` em segundos desde o toque. */ feint?: { dir: number; at: number } | null }

const LONG = { kick: 0.6, cue: 3 };
/** Quem está na barreira: do time que defende, à distância da regra e ombro a ombro com outro. */
export function wallOf(m: Moment): number[] {
  const taker = nearest(m, 4), from = taker < 0 ? -1 : taker < 11 ? 11 : 0;
  if (from < 0) return [];
  const near = m.players.map((p, i) => ({ p, i })).filter(({ p, i }) => i > from && i < from + 11 && p.on && Math.abs(Math.hypot(p.x - m.ball.x, p.y - m.ball.y) - 9.5) < 2);
  return near.filter((a) => near.some((b) => b !== a && Math.hypot(a.p.x - b.p.x, a.p.y - b.p.y) < 1.1)).map((a) => a.i);
}
const slot = (m: Moment, home: boolean, roster: number): number => { const from = home ? 0 : 11; for (let i = from; i < from + 11; i++) if (m.players[i]!.roster === roster) return i; return -1; };

export class Actions {
  readonly #track: Track;
  #cues: Cue[] = [];
  #pending: PlayEvent[] = [];
  /** Machucados que seguem em campo até a bola parar. */ #hurt: { tick: number; home: boolean; roster: number }[] = [];
  readonly #now = emptyMoment();
  readonly #before = emptyMoment();
  constructor(track: Track) { this.#track = track; }

  set events(list: readonly PlayEvent[]) { this.#cues = []; this.#pending = list.filter((e) => ['save', 'foul', 'goal', 'shootout_goal', 'shootout_miss', 'injury'].includes(e.type)); this.#hurt = list.filter((e) => e.type === 'injury').map((e) => ({ tick: e.tick, home: e.side === 'home', roster: parseDetail(e.detail)('player') ?? -1 })); }
  /** Um lance só vira gesto quando os quadros dele chegam. */
  #settle(tick: number): void {
    this.#pending = this.#pending.filter((e) => {
      if (e.tick > tick + 4 * TICKS || e.tick < tick - 32 * TICKS) return true;
      if ((this.#track.reach(e.tick) ?? -1) < e.tick) return true;
      this.#track.sample(e.tick, this.#now);
      const d = parseDetail(e.detail), home = e.side === 'home', cue = (kind: Cue['kind'], player: number, side = 0, tick = e.tick, ball?: Spot) => { if (player >= 0) this.#cues.push({ tick, kind, player, side, home, high: ball?.z ?? this.#now.ball.z, ...(ball && { ball }) }); };
      if (e.type === 'foul') { const hit = slot(this.#now, !home, d('victim') ?? -1); cue('fall', hit); if (hit >= 0) cue('grab', slot(this.#now, home, d('player') ?? -1), hit); }
      else if (e.type === 'injury') cue('fall', slot(this.#now, home, d('player') ?? -1));
      else if (e.type !== 'save') {
        if (e.type === 'goal') cue('goal', d('own') === 1 ? -1 : slot(this.#now, home, d('player') ?? -1));
        // Vencido ou não, o goleiro se joga na bola. No próprio tick os times já voltaram para a saída ou para a cobrança seguinte: vale o quadro anterior.
        const own = d('own') === 1, i = home === own ? 0 : 11;
        this.#track.sample(Math.max(this.#track.first, e.tick - TICKS / 2), this.#before); this.#track.sample(e.tick - 2, this.#now);
        const was = this.#before.players[i]!, away = this.#now.ball.y - was.y;
        if (was.on && Math.abs(away) > 0.9 && Math.abs(away) < 5 && Math.abs(this.#now.ball.x - was.x) < 6) { const [tick, ball] = this.#meets(i, e.tick); cue('dive', i, Math.sign(away * -Math.sign(was.x || 1)), tick, ball); }
      } else {
        // Defesa: mergulha se a bola foi longe de onde o goleiro estava meio segundo antes.
        const i = slot(this.#now, home, d('player') ?? -1);
        if (i >= 0) {
          this.#track.sample(Math.max(this.#track.first, e.tick - TICKS / 2), this.#before);
          const was = this.#before.players[i]!, away = this.#now.ball.y - was.y;
          if (Math.abs(away) > 0.9 && Math.abs(this.#now.ball.x - was.x) < 6) { const [tick, ball] = this.#meets(i, e.tick + 1); cue('dive', i, Math.sign(away * -Math.sign(was.x || 1)), tick, ball); }
          else {
            let [tick, ball] = this.#meets(i, e.tick + 1);
            // Bola que ele agarra sem mudar de rumo: vale onde ela estava no quadro da defesa.
            if (ball.miss) { this.#track.sample(e.tick - 2, this.#now); const b = this.#now.ball, p = this.#now.players[i]!; tick = e.tick - 2; ball = { x: b.x, y: b.y, z: b.z, miss: Math.hypot(b.x - p.x, b.y - p.y) > 2.2 }; }
            cue('catch', i, 0, ball.miss ? e.tick : tick, ball.miss ? undefined : ball);
          }
        }
      }
      return false;
    });
  }

  /** Quando e onde a bola chega ao goleiro no segundo antes de `end`: no toque dele ou, se passou, quando cruza a linha do corpo. */
  #meets(i: number, end: number): [number, Spot] {
    const m = this.#now, t = this.#track.touchesNear(end - 30, 32).filter((x) => x.player === i && x.at <= end + 1).at(-1);
    if (t) { this.#track.sample(t.at, m); const p = m.players[i]!; return [t.at, { x: p.x + t.rx, y: p.y + t.ry, z: t.z, miss: false }]; }
    let best = Infinity, tick = end, ball: Spot = { x: 0, y: 0, z: 0, miss: true };
    for (let k = end - 2; k > end - 60 && k > this.#track.first; k -= 2) { this.#track.sample(k, m); const d = Math.abs(m.ball.x - m.players[i]!.x); if (d < best) { best = d; tick = k; ball = { x: m.ball.x, y: m.ball.y, z: m.ball.z, miss: true }; } }
    return [tick, ball];
  }

  /** stretch: na partida acelerada o gesto dura mais tempo de jogo, para o olho alcançar. goal: gol em exibição, com a imagem parada. */
  read(m: Moment, stretch: number, goal: { tick: number; for: number } | null = null): Act[] {
    this.#settle(m.tick);
    const out: Act[] = Array.from({ length: PLAYERS }, () => ({ action: null, aim: null }));
    const since = (tick: number) => (m.tick - tick) / TICKS;
    for (const c of this.#cues) {
      if (c.kind !== 'goal' || c.tick !== goal?.tick) continue;
      for (let i = c.home ? 0 : 11, end = i + 11; i < end; i++) out[i]!.action = { kind: i === c.player ? 'wings' : 'cheer', at: goal.for };
    }
    if (goal) {
      for (const c of this.#cues) if (c.kind === 'dive' && c.tick <= goal.tick && c.tick > goal.tick - 62) out[c.player] = { action: { kind: 'dive', at: goal.for + (goal.tick - c.tick) / TICKS, side: c.side, high: c.high, ...(c.ball && { ball: c.ball }) }, aim: null };
      return this.#limping(m, this.#fallen(m, out));
    }
    // Bola nas mãos: goleiro com ela, ou lateral por cobrar.
    if (m.phase === PHASE.keeperHolds || (m.phase === PHASE.restart && m.restart === RESTART.throwIn)) {
      const i = m.phase === PHASE.keeperHolds ? keeperNear(m) : nearest(m, 2.2);
      if (i >= 0) out[i] = { action: { kind: m.phase === PHASE.keeperHolds ? 'hold' : 'throw', at: 1 }, aim: null };
    }
    for (const s of this.#strikesNear(m.tick, LONG.kick * stretch * TICKS)) {
      const o = out[s.player]!, at = since(s.tick) / stretch, body = m.players[s.player]!;
      if (s.kind === 'hands') {
        // Goleiro repõe com um braço só, por baixo; o arremesso de lateral é com os dois, por cima da cabeça.
        const keeper = s.player % 11 === 0 && !(m.phase === PHASE.restart && m.restart === RESTART.throwIn);
        if (keeper && at > -0.2) o.action = { kind: 'sling', at };
        else if (!keeper && at >= 0) o.action = { kind: 'throw', at: 1, gone: at };
        continue;
      }
      if (o.action?.kind === 'throw' && s.kind !== 'foot') continue;
      if (s.kind === 'head') { o.action = { kind: 'head', at }; continue; }
      // Pé do lado em que a bola está, visto de quem corre.
      const run = headingOf(body.vx || s.dx, body.vy || s.dy), t = this.#track.touchesNear(s.tick, 2).find((x) => x.strike === s), side = t ? turnBetween(run, headingOf(t.rx, t.ry)) : 0;
      const left = Math.abs(side) > 0.15 && Math.abs(side) < 2.6 ? side > 0 : turnBetween(run, headingOf(s.dx, s.dy)) < 0;
      o.action = { kind: 'kick', at, power: s.power, left };
      if (at > -0.3 && at < 0.25) o.aim = { x: s.dx, y: s.dy };
    }
    // Domínio no peito e bola ajeitada de cabeça: leves demais para contar como batida.
    for (const t of this.#track.touchesNear(m.tick, 0.45 * TICKS)) {
      const o = out[t.player]!, at = (m.tick - t.at) / TICKS;
      if ((t.kind !== 'head' && t.kind !== 'body') || (t.player % 11 === 0 && m.phase === PHASE.keeperHolds)) continue;
      if (o.action?.kind === 'kick' && t.strike === null && Math.abs(o.action.at) < Math.abs(at)) continue;
      o.action = t.kind === 'head' && (t.strike !== null || t.z > 1.5) ? { kind: 'head', at: at / stretch, high: t.z } : { kind: 'chest', at: at / stretch }; o.aim = null;
    }
    this.#duels(m, out); this.#wall(m, out); this.#gestures(m, out);
    for (const c of this.#cues) {
      const at = since(c.tick);
      if (c.kind === 'goal' || at > LONG.cue * stretch || at < -stretch) continue;
      // Falta sem carrinho: o braço segura quem escapa e só solta quando ele cai. `side` é quem sofre.
      if (c.kind === 'grab') { const a = m.players[c.player]!, b = m.players[c.side]!, x = b.x - a.x, y = b.y - a.y, d = Math.hypot(x, y), w = Math.min(1, (at + 0.45) / 0.25) * Math.min(1, (0.55 - at) / 0.3) * Math.min(1, Math.max(0, 2.2 - d) / 0.5); if (w > 0 && d > 0.05 && !out[c.player]!.action) { out[c.player]!.guard = { x, y, w }; out[c.player]!.low = Math.max(out[c.player]!.low ?? 0, w * 0.6); } }
      else if (c.kind === 'fall') { if (at >= 0 && !this.#track.told) out[c.player] = { action: { kind: 'fall', at }, aim: null }; }
      else out[c.player] = { action: { kind: c.kind, at: at / stretch, side: c.side, high: c.high, ...(c.ball && { ball: c.ball }) } as Action, aim: null };
    }
    return this.#limping(m, this.#fallen(m, out));
  }
  /** Quem o motor diz que está no chão: carrinho, falta sofrida ou pancada. */
  #fallen(m: Moment, out: Act[]): Act[] {
    for (const f of this.#track.downs(m.tick)) {
      // Goleiro no chão é defesa, que já tem o seu mergulho.
      if (f.player % 11 === 0 && out[f.player]!.action) continue;
      const at = (m.tick - f.from) / TICKS, long = f.to === null ? Math.max(f.slide ? 0.56 : 1, at) : (f.to - f.from) / TICKS, p = m.players[f.player]!;
      if (f.slide && long < 0.8) out[f.player] = { action: { kind: 'slide', at, long, left: turnBetween(headingOf(p.vx || f.rx, p.vy || f.ry), headingOf(f.rx, f.ry)) > 0 }, aim: { x: f.rx, y: f.ry } };
      else if (at >= 0) out[f.player] = { action: { kind: 'fall', at, long }, aim: null };
    }
    this.#dodges(m, out);
    return out;
  }
  /** Quem tinha a bola e leva o carrinho sem cair: correndo, pula a perna do rival; devagar, tropeça e se segura. */
  #dodges(m: Moment, out: Act[]): void {
    for (const f of this.#track.downs(m.tick)) {
      if (!f.slide || Math.abs(m.tick - f.from) > 1.6 * TICKS) continue;
      const d = this.#dodge(f), at = d && (m.tick - d.tick) / TICKS, o = d && out[d.player]!;
      if (!d || !o || at! < -0.35 || at! > 0.8 || (o.action && o.action.kind !== 'kick')) continue;
      o.dodge = { at: at!, trip: d.trip };
      // Passar por cima vale mais que o chute, menos no instante da batida.
      if (o.action?.kind === 'kick' && Math.abs(o.action.at) > 0.12) { o.action = null; o.aim = null; }
    }
  }
  readonly #passes = new Map<string, { player: number; tick: number; trip: boolean } | null>();
  /** Sai só do quadro em que o carrinho começa, para não mudar quando chegam os seguintes. */
  #dodge(f: Down): { player: number; tick: number; trip: boolean } | null {
    const key = `${f.player}|${f.from}`, known = this.#passes.get(key); if (known !== undefined) return known;
    const i = this.#track.lastTouch(f.from + 1)?.player ?? -1; let out: { player: number; tick: number; trip: boolean } | null = null;
    if (i >= 0 && i % 11 !== 0 && (i < 11) !== (f.player < 11)) {
      this.#track.sample(f.from, this.#near);
      const a = this.#near.players[f.player]!, b = this.#near.players[i]!, x = b.x - a.x, y = b.y - a.y, vx = b.vx - a.vx, vy = b.vy - a.vy, vv = vx * vx + vy * vy;
      const when = vv > 0.04 ? Math.min(0.5, Math.max(0.08, -(x * vx + y * vy) / vv)) : 0.12;
      if (a.on && b.on && Math.hypot(x + vx * when, y + vy * when) < 1.25) out = { player: i, tick: f.from + when * TICKS, trip: Math.hypot(b.vx, b.vy) < 2.4 };
    }
    if (this.#passes.size > 400) this.#passes.clear();
    this.#passes.set(key, out); return out;
  }
  /** Barreira na falta, da espera até um segundo depois da cobrança. */
  /** Quem está livre à frente pede a bola com o braço, e o último homem aponta quem falta marcar. */
  #gestures(m: Moment, out: Act[]): void {
    const owner = m.owner ?? -1;
    if (m.phase !== PHASE.play) return;
    // Quem gesticula se decide no começo de cada trecho de 3 s: a repetição e o ao vivo mostram o mesmo.
    const start = Math.floor(m.tick / (3 * TICKS)) * 3 * TICKS, then = this.#start;
    if (!this.#track.sample(start, then)) return;
    const holder = then.owner ?? -1, team = holder < 11 ? 0 : 1;
    if (then.phase !== PHASE.play || holder < 0 || (owner >= 0 && (holder < 11 ? 0 : 1) !== team)) return;
    const t = (m.tick - start) / TICKS, ramp = (x: number) => Math.min(1, Math.max(0, x)), from = then.players[holder]!;
    const goal = then.players[team * 11]!.x > 0 ? -1 : 1; // para onde ataca quem tem a bola
    const nearest = (i: number, other: number): [number, number] => { const p = then.players[i]!; let best = -1, d = Infinity; for (let j = other * 11 + 1; j < other * 11 + 11; j++) { const q = then.players[j]!, r = Math.hypot(q.x - p.x, q.y - p.y); if (q.on && j !== i && j !== holder && r < d) { d = r; best = j; } } return [best, d]; };
    let asks = -1, room = 3.5;
    for (let j = team * 11 + 1; j < team * 11 + 11; j++) {
      const p = then.players[j]!, far = Math.hypot(p.x - from.x, p.y - from.y);
      if (!p.on || j === holder || far < 8 || far > 30 || (p.x - from.x) * goal < 2) continue;
      const free = nearest(j, 1 - team)[1]; if (free > room) { room = free; asks = j; }
    }
    const w = ramp((t - 0.2) / 0.25) * ramp((1.6 - t) / 0.3);
    if (asks >= 0 && asks !== owner && w > 0 && !out[asks]!.action) out[asks]!.raise = w;
    let last = -1;
    for (let j = (1 - team) * 11 + 1; j < (1 - team) * 11 + 11; j++) { const p = then.players[j]!; if (p.on && (last < 0 || (p.x - then.players[last]!.x) * goal > 0)) last = j; }
    const point = ramp((t - 1.2) / 0.25) * ramp((2.8 - t) / 0.3);
    if (last < 0 || point <= 0 || out[last]!.action || Math.hypot(goal * 52.5 - then.ball.x, then.ball.y) > 65) return;
    const [mark, d] = nearest(last, team);
    if (mark >= 0 && d < 18 && d > 2) out[last]!.point = { x: m.players[mark]!.x - m.players[last]!.x, y: m.players[mark]!.y - m.players[last]!.y, w: point };
  }
  #start = emptyMoment();

  #wall(m: Moment, out: Act[]): void {
    const waiting = m.phase === PHASE.restart && m.restart === RESTART.direct;
    const s = this.#track.strikes.filter((x) => x.tick > m.tick - TICKS && x.tick <= m.tick + TICKS).at(waiting ? 0 : -1);
    if (!waiting) { if (!s || s.tick - 2 < this.#track.first) return; this.#track.sample(s.tick - 2, this.#before); if (this.#before.phase !== PHASE.restart || this.#before.restart !== RESTART.direct) return; }
    for (const i of wallOf(waiting ? m : this.#before)) out[i]!.wall = s ? (m.tick - s.tick) / TICKS : -9;
  }
  /** Disputa no chão: quem toma a bola entra baixo, e quem a tem abre o braço para o rival que aperta. */
  #duels(m: Moment, out: Act[]): void {
    if (m.phase !== PHASE.play) return;
    for (const t of this.#track.touchesNear(m.tick, 0.45 * TICKS)) {
      const was = this.#track.lastTouch(t.at - 0.5), at = (m.tick - t.at) / TICKS;
      if (t.kind !== 'foot' || !was || (was.player < 11) === (t.player < 11) || t.tick - was.tick > 1.2 * TICKS) continue;
      const a = m.players[t.player]!, b = m.players[was.player]!;
      if (Math.hypot(a.x - b.x, a.y - b.y) > 3) continue; // longe do outro é interceptação, não bote
      const w = at < 0 ? 1 + at / 0.4 : 1 - at / 0.4, o = out[t.player]!;
      if (w > 0) o.low = Math.max(o.low ?? 0, w);
    }
    for (const t of this.#track.touchesNear(m.tick, 0.45 * TICKS)) { const dir = this.#cut(t); if (dir) out[t.player]!.feint = { dir, at: (m.tick - t.at) / TICKS }; }
    const i = holder(this.#track, m), p = m.players[i];
    if (!p?.on || i % 11 === 0) return;
    let near = 1.8, x = 0, y = 0;
    for (let k = i < 11 ? 11 : 0, end = k + 11; k < end; k++) { const r = m.players[k]!, d = Math.hypot(r.x - p.x, r.y - p.y); if (r.on && d < near && d > 0.05) { near = d; x = r.x - p.x; y = r.y - p.y; } }
    // Rival do outro lado da bola não se segura com o braço.
    if (near < 1.8 && x * (m.ball.x - p.x) + y * (m.ball.y - p.y) < 0.35 * near) out[i]!.guard = { x, y, w: Math.min(1, (1.8 - near) / 0.8) };
  }
  readonly #cuts = new Map<number, number>();
  readonly #near = emptyMoment();
  /** Drible: quem já tinha a bola muda o rumo dela com um rival perto. Só o gesto do corpo; o caminho é o do motor. */
  #cut(t: Touch): number {
    const known = this.#cuts.get(t.tick); if (known !== undefined) return known;
    const was = this.#track.lastTouch(t.at - 0.5); let dir = 0;
    if (t.kind === 'foot' && !t.strike && t.z < 0.5 && was?.player === t.player && t.tick - was.tick < 1.5 * TICKS) {
      const m = this.#near; this.#track.sample(t.at - 5, m); const [ax, ay] = [m.ball.vx, m.ball.vy]; this.#track.sample(t.at + 5, m);
      const { vx, vy } = m.ball, p = m.players[t.player]!, turn = turnBetween(headingOf(ax, ay), headingOf(vx, vy));
      const near = m.players.some((r, k) => r.on && (k < 11) !== (t.player < 11) && Math.hypot(r.x - p.x, r.y - p.y) < 2.6);
      if (near && Math.hypot(ax, ay) > 1 && Math.hypot(vx, vy) > 1.5 && Math.abs(turn) > 0.6 && Math.abs(turn) < 2.5) dir = Math.sign(turn);
    }
    if (this.#cuts.size > 400) this.#cuts.clear();
    this.#cuts.set(t.tick, dir); return dir;
  }
  #limping(m: Moment, out: Act[]): Act[] {
    for (const h of this.#hurt) { const i = m.tick >= h.tick ? slot(m, h.home, h.roster) : -1; if (i >= 0) out[i]!.limp = true; }
    return out;
  }
  /** Quem fez o gol deste tick, de 0 a 21; -1 se foi contra ou se o motor não diz. */
  scorer(tick: number): number { return this.#cues.find((c) => c.kind === 'goal' && c.tick === tick)?.player ?? -1; }
  #strikesNear(tick: number, reach: number): Strike[] {
    const best = new Map<number, Strike>();
    for (const s of this.#track.strikes) if (Math.abs(s.tick - tick) <= reach) { const o = best.get(s.player); if (!o || Math.abs(s.tick - tick) < Math.abs(o.tick - tick)) best.set(s.player, s); }
    return [...best.values()];
  }
}

/** Quem está mais perto da bola, a até `reach` metros; -1 se ninguém. */
export function nearest(m: Moment, reach: number): number {
  let who = -1, best = reach;
  m.players.forEach((p, i) => { const d = Math.hypot(p.x - m.ball.x, p.y - m.ball.y); if (p.on && d < best) { best = d; who = i; } });
  return who;
}
