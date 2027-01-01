/** Quem tocou na bola e com o quê, visto nos quadros do servidor, e quanto o desenho se ajeita para o pé chegar nela. Só apresentação: a bola fica onde a simulação diz. */
import { nearest } from './actions.ts';
import { PHASE, RESTART, TICKS, type Moment, type Touch, type Track } from './frames.ts';

const smooth = (a: number, b: number, v: number): number => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t); };

/** O que o corpo faz por causa de um toque. */
export interface Reach { /** Quanto o corpo se aproxima da bola, em metros do campo. */ x: number; y: number; /** Pé no ponto do toque, visto do corpo já deslocado. Nulo entre um toque e outro. */ foot: Foot | null }
export interface Foot { x: number; y: number; z: number; /** De 0 a 1: quanto o pé já está lá. */ w: number; /** O mesmo do começo ao fim do toque, para não trocar de pé no meio. */ key: number; /** Bola na altura da coxa: quem sobe é o joelho. */ thigh?: boolean }

/** Distância do meio do corpo à bola em que o pé a toca sem se esticar. O motor deixa tocar a quase um metro. */
const NEAR = 0.34, FAR = 0.56, MOST = 0.6;
/** Folga entre o meio do corpo e a bola que passa por ele. */
const CLEAR = 0.3;
/** Segundos em volta do toque em que o corpo já se ajeita, e em que o pé vai até lá. */
const LEAN = 0.5, SWING = 0.15;
/** Acima disto a bola é amaciada na coxa; de primeira, o pé ainda alcança até a altura do quadril. */
const KNEE = 0.68, VOLLEY = 1.05;

/** Para cada um que toca na bola perto de `tick`, para onde o corpo e o pé vão. Depende só do tick: voltar a repetição mostra o mesmo. */
export function reaches(track: Track, tick: number): Map<number, Reach> {
  const out = new Map<number, Reach>(), sums = new Map<number, { x: number; y: number; w: number; most: number }>();
  const near = track.touchesNear(tick, LEAN * TICKS).filter((t) => t.kind === 'foot' || t.kind === 'body');
  for (const t of near) {
    const s = reach(t), d = Math.abs(t.at - tick) / TICKS, most = 1 - smooth(0.12, LEAN, d), w = most / (d * d + 0.0009), o = sums.get(t.player) ?? { x: 0, y: 0, w: 0, most: 0 };
    o.x += s.x * w; o.y += s.y * w; o.w += w; o.most = Math.max(o.most, most); sums.set(t.player, o);
  }
  for (const [p, s] of sums) out.set(p, s.w > 0 ? { x: (s.x / s.w) * s.most, y: (s.y / s.w) * s.most, foot: null } : { x: 0, y: 0, foot: null });
  for (const t of near) {
    if (t.kind !== 'foot' || t.z > VOLLEY) continue;
    const thigh = onThigh(t), swing = thigh ? 0.24 : SWING, d = (tick - t.at) / TICKS, w = d < 0 ? smooth(-swing, -0.01, d) : 1 - smooth(0.03, swing, d), r = out.get(t.player)!, s = reach(t);
    if (w > (r.foot?.w ?? 0)) r.foot = { x: t.rx - s.x, y: t.ry - s.y, z: t.z, w, key: t.tick, thigh };
  }
  return out;
}
const onThigh = (t: Touch): boolean => t.kind === 'foot' && t.strike === null && t.z > KNEE;
/** A coxa é mais curta que a perna: para ela o corpo chega mais perto. */
const reach = (t: Touch) => shift(t.rx, t.ry, onThigh(t) ? 0.36 : FAR);
/** Longe demais, o corpo vai até a bola; embaixo do corpo, ele sai de cima dela. */
function shift(rx: number, ry: number, far = FAR): { x: number; y: number } {
  const d = Math.hypot(rx, ry);
  if (d < 0.02) return { x: 0, y: 0 };
  const by = Math.min(MOST, d - Math.min(far, Math.max(NEAR, d)));
  return { x: (rx / d) * by, y: (ry / d) * by };
}

/** Meia largura de dois corpos: mais perto que isto do eixo de quem está deitado, as pernas se atravessam. */
const APART = 0.5;
/** Quem está de pé sai de cima de quem deu o carrinho: para o lado em que já estava, e só enquanto o outro está no chão. */
export function asides(track: Track, m: Moment, near: ReadonlyMap<number, Reach>): Map<number, { x: number; y: number }> {
  const out = new Map<number, { x: number; y: number }>();
  if (m.phase !== PHASE.play) return out;
  for (const f of track.downs(m.tick)) {
    const d = Math.hypot(f.rx, f.ry), since = (m.tick - f.from) / TICKS, w = smooth(-0.38, -0.1, since) * (f.to === null ? 1 : 1 - smooth(0, 0.35, (m.tick - f.to) / TICKS)), man = m.players[f.player]!;
    if (!f.slide || d < 0.05 || w <= 0 || !man.on) continue;
    const ux = f.rx / d, uy = f.ry / d, { x: mx, y: my } = near.get(f.player) ?? { x: 0, y: 0 };
    m.players.forEach((q, i) => {
      if (i === f.player || !q.on) return;
      const x = q.x + (near.get(i)?.x ?? 0) - man.x - mx, y = q.y + (near.get(i)?.y ?? 0) - man.y - my, along = x * ux + y * uy, side = x * uy - y * ux, by = Math.max(0, APART - Math.abs(side)) * w * smooth(-0.9, -0.5, along) * (1 - smooth(0.95, 1.35, along));
      if (by <= 0) return;
      const s = side >= 0 ? by : -by, o = out.get(i);
      if (!o || Math.hypot(o.x, o.y) < by) out.set(i, { x: uy * s, y: -ux * s });
    });
  }
  return out;
}

/** Entre dois corpos de pé: de lado, ombro com ombro; um atrás do outro, sobra o tronco inclinado de quem corre. */
const SHOULDER = 0.55, BEHIND = 0.8, ASIDE = 1.4;
/**
 * Ninguém passa por dentro de ninguém. O motor deixa dois atletas quase no mesmo ponto; no desenho, quem marca sai
 * para o lado em que já estava. Quem está tocando na bola fica onde está, para o pé chegar nela. Devolve o que somar ao que `aside` já pede.
 */
export function apart(track: Track, m: Moment, near: ReadonlyMap<number, Reach>, aside: ReadonlyMap<number, { x: number; y: number }>): Map<number, { x: number; y: number }> {
  const out = new Map<number, { x: number; y: number }>();
  if (m.phase !== PHASE.play && m.phase !== PHASE.restart) return out;
  const down = new Set(track.downs(m.tick).map((f) => f.player));
  const at = m.players.map((p, i) => ({ x: p.x + (near.get(i)?.x ?? 0) + (aside.get(i)?.x ?? 0), y: p.y + (near.get(i)?.y ?? 0) + (aside.get(i)?.y ?? 0) }));
  const held = (i: number): number => Math.max(near.get(i)?.foot?.w ?? 0, i === m.owner ? 0.7 : 0);
  const moved = new Set<number>();
  for (let pass = 0; pass < 3; pass++) for (let i = 0; i < 22; i++) for (let j = i + 1; j < 22; j++) {
    const p = m.players[i]!, q = m.players[j]!, a = at[i]!, b = at[j]!, rx = b.x - a.x, ry = b.y - a.y;
    // Com a bola parada, o companheiro não fica colado em quem vai cobrar.
    const mate = m.phase === PHASE.restart && (i === m.owner || j === m.owner) && (i < 11) === (j < 11), room = mate ? ASIDE : SHOULDER;
    if (!p.on || !q.on || down.has(i) || down.has(j) || Math.abs(rx) >= Math.max(2.5, room) || Math.abs(ry) >= Math.max(2.5, room)) continue;
    // Quem vem de frente é visto um instante antes: o desvio entra aos poucos e não chega atrasado.
    const cx = q.vx - p.vx, cy = q.vy - p.vy, tau = Math.min(0.2, Math.max(0, -(rx * cx + ry * cy) / (cx * cx + cy * cy || 1))), fx = rx + cx * tau, fy = ry + cy * tau, soon = fx * rx + fy * ry > 0 ? Math.hypot(fx, fy) : Math.hypot(rx, ry);
    const vx = p.vx + q.vx, vy = p.vy + q.vy, v = Math.hypot(vx, vy), run = smooth(2, 4, v), d = Math.hypot(rx, ry);
    // Correndo juntos, o afastamento é para o lado; parados, é em linha reta.
    const ux = v > 0.1 ? vx / v : 1, uy = v > 0.1 ? vy / v : 0, along = rx * ux + ry * uy, side = ry * ux - rx * uy;
    const wide = Math.max(0, SHOULDER * Math.sqrt(Math.max(0, 1 - (along / BEHIND) ** 2)) - Math.abs(side)) * run * (side >= 0 ? 1 : -1), out = Math.max(0, room - Math.min(d, soon)) * (1 - run);
    const dx = -uy * wide + (d > 0.02 ? rx / d : 1) * out, dy = ux * wide + (d > 0.02 ? ry / d : 0) * out;
    // Companheiros que se cruzam correndo dão mais espaço um ao outro, e desviam antes de se encostarem.
    const pass = (i < 11) === (j < 11) ? smooth(2, 4, Math.hypot(cx, cy)) : 0, t2 = Math.min(0.35, Math.max(0, -(rx * cx + ry * cy) / (cx * cx + cy * cy || 1))), gx = rx + cx * t2, gy = ry + cy * t2, g = Math.hypot(gx, gy), miss = pass ? Math.max(0, 0.9 - g) * pass : 0;
    // Afasta na direção em que vão passar um pelo outro; se vêm em linha, para o lado.
    const nx = g > 0.05 ? gx / g : -cy / (Math.hypot(cx, cy) || 1), ny = g > 0.05 ? gy / g : cx / (Math.hypot(cx, cy) || 1), mx = miss > Math.hypot(dx, dy) ? nx * miss : dx, my = miss > Math.hypot(dx, dy) ? ny * miss : dy;
    if (!mx && !my) continue;
    const hi = held(i), hj = held(j), share = hi + hj > 0.01 ? (1 - hj) / (2 - hi - hj || 1) : 0.5;
    b.x += mx * (1 - share); b.y += my * (1 - share); a.x -= mx * share; a.y -= my * share; moved.add(i).add(j);
  }
  for (const i of moved) out.set(i, { x: at[i]!.x - m.players[i]!.x - (near.get(i)?.x ?? 0) - (aside.get(i)?.x ?? 0), y: at[i]!.y - m.players[i]!.y - (near.get(i)?.y ?? 0) - (aside.get(i)?.y ?? 0) });
  return out;
}

const RATE = 8, MOVE = 2;
/** Recuo do cobrador, em metros; a corrida cabe na folga da transmissão ao vivo, que mostra a cobrança meio segundo depois de recebida. */
const BACK = 2, RUN = 0.55;
/** Falta, escanteio, tiro de meta e pênalti: ajeita a bola, recua e corre para bater. O motor só diz que ele está junto dela e quando a bola sai; o recuo é desenho. */
export function runup(track: Track, m: Moment): { player: number; x: number; y: number } | null {
  if (m.phase !== PHASE.restart || m.restart === RESTART.kickOff || m.restart === RESTART.throwIn || m.owner === null || m.owner < 0 || !m.players[m.owner]!.on) return null;
  const from = track.settled(m.tick), none = { player: m.owner, x: 0, y: 0 };
  if (from === null) return none;
  const end = track.resumes(m.tick), left = end === null ? Infinity : (end - m.tick) / TICKS, age = (m.tick - from) / TICKS, w = (end === null ? smooth(1.6, 3.8, age) : Math.min(smooth(0.2, 1.6, age), smooth(0, 1.1, (m.restart === RESTART.corner ? 3 : 2.25) - left))) * (1 - (1 - Math.min(1, Math.max(0, (left - 0.1) / (RUN - 0.1)))) ** 1.4), b = m.ball;
  // Para onde ataca: longe do próprio goleiro. No escanteio ele vem de fora, do lado da lateral, sem passar pela bandeira.
  const ahead = m.players[m.owner < 11 ? 0 : 11]!.x > 0 ? -1 : 1, a = m.restart === RESTART.corner ? Math.atan2(Math.sign(b.y) * 0.65, -Math.sign(b.x) * 0.75) : Math.atan2(b.y, b.x - ahead * 52.5) + 0.4;
  return { player: m.owner, x: Math.cos(a) * BACK * w, y: Math.sin(a) * BACK * w };
}

/** Até onde a bola se afasta de quem conduz sem a tela encurtar, em metros. */
const LEASH = 0.45;
/**
 * Na condução, entre dois toques do mesmo jogador, a bola é desenhada mais perto dele. Nos toques ela está onde o
 * servidor diz, e ninguém mais toca nela entre um e outro: muda só o desenho, nunca o lance.
 */
export function tuck(track: Track, m: Moment): void {
  if (m.phase !== 0) return;
  const a = track.lastTouch(m.tick), b = track.touchesNear(m.tick, 3 * TICKS).find((t) => t.at > m.tick);
  if (!a || !b || a.player !== b.player || a.kind !== 'foot' || b.kind !== 'foot' || a.strike !== null || b.at - a.at > 3 * TICKS) return;
  const p = m.players[a.player]!, x = m.ball.x - p.x, y = m.ball.y - p.y, d = Math.hypot(x, y);
  if (!p.on || d <= LEASH) return;
  const k = 1 - (0.6 * (d - LEASH) * Math.sin((Math.PI * (m.tick - a.at)) / (b.at - a.at))) / d;
  m.ball.x = p.x + x * k; m.ball.y = p.y + y * k;
}

/** Folga entre o eixo de um corpo e a bola desenhada que passa por ele sem toque: cobre a perna em plena passada. */
const AROUND = 0.45;
/**
 * A bola que o motor faz cruzar alguém sem toque contorna as pernas dele no desenho. Só enquanto passa, poucos
 * palmos, e nunca em quem a toca ali: o lance continua o do servidor.
 */
export function skirt(track: Track, m: Moment, off: readonly { x: number; y: number }[]): void {
  const b = m.ball;
  if (m.phase !== PHASE.play || b.z > 1.2) return;
  const near = track.touchesNear(m.tick, TICKS);
  m.players.forEach((p, i) => {
    if (!p.on || i === m.owner) return;
    const rx = b.x - p.x - off[i]!.x, ry = b.y - p.y - off[i]!.y;
    if (Math.abs(rx) > 1.5 || Math.abs(ry) > 1.5) return;
    const ux = b.vx - p.vx, uy = b.vy - p.vy, v = Math.hypot(ux, uy);
    if (v <= 2.2) return;
    const nx = -uy / v, ny = ux / v, side = rx * nx + ry * ny, along = (rx * ux + ry * uy) / v;
    let by = Math.max(0, AROUND - Math.abs(side)) * smooth(2.2, 3.4, v) * (1 - smooth(0.4, 1.1, Math.abs(along))) * (side >= 0 ? 1 : -1);
    for (const t of near) if (t.player === i) by *= smooth(0.2, 0.45, Math.abs(t.at - m.tick) / TICKS);
    b.x += nx * by; b.y += ny * by;
  });
}

/** Quem está com a bola: o último que tocou nela, enquanto ela segue com ele. Estar perto não basta. -1 se ela viaja sem dono. */
export function holder(track: Track, m: Moment): number {
  if (m.phase === PHASE.keeperHolds) return keeperNear(m);
  if (m.phase === PHASE.restart) {
    // O motor diz quem vai cobrar. Sem isso, o anel ia para quem fez a falta, só por estar ao lado da bola.
    if (m.owner === null) return nearest(m, 1.4);
    const p = m.owner >= 0 ? m.players[m.owner] : undefined;
    return p?.on && Math.hypot(p.x - m.ball.x, p.y - m.ball.y) < 1.4 ? m.owner : -1;
  }
  if (m.owner !== null) return m.owner >= 0 && m.players[m.owner]!.on ? m.owner : -1;
  const t = track.lastTouch(m.tick), p = t && m.players[t.player];
  if (!t || !p?.on || m.ball.z > 2.2) return -1;
  // Passe ou chute: deixa de ser dele assim que sai do pé.
  const kicked = t.strike !== null && Math.hypot(m.ball.vx - p.vx, m.ball.vy - p.vy) > 4.5;
  return Math.hypot(p.x - m.ball.x, p.y - m.ball.y) < (kicked ? 0.9 : 2.2) ? t.player : -1;
}
/** O goleiro que tem a bola nas mãos: nunca um rival que passe mais perto dela. */
export function keeperNear(m: Moment): number { const d = [0, 11].map((i) => (m.players[i]!.on ? Math.hypot(m.players[i]!.x - m.ball.x, m.players[i]!.y - m.ball.y) : Infinity)); return Math.min(...d) > 3 ? -1 : d[0]! < d[1]! ? 0 : 11; }

/** O corpo desenhado de um jogador em relação ao ponto da simulação: perto da bola na hora do toque, e nunca com ela atravessando as pernas. */
export class Lean {
  x = 0; y = 0; /** Velocidade desse ajuste, para as pernas acompanharem. */ vx = 0; vy = 0;
  foot: Foot | null = null;
  #sx = 0; #sy = 0; #ax = 0; #ay = 0;
  reset(): void { this.x = this.y = this.vx = this.vy = this.#sx = this.#sy = this.#ax = this.#ay = 0; this.foot = null; }
  step(m: Moment, i: number, r: Reach | undefined, game: number, aside?: { x: number; y: number }, back?: { x: number; y: number }, space?: { x: number; y: number }): void {
    const p = m.players[i]!, b = m.ball, rx = b.x - p.x - (r?.x ?? 0), ry = b.y - p.y - (r?.y ?? 0);
    let gx = 0, gy = 0;
    if (m.phase === PHASE.play && b.z < 1.2 && Math.hypot(rx, ry) < 1.2) {
      // A bola vai passar por dentro do corpo: ele sai de lado, sempre para o mesmo lado do caminho dela.
      const ux = b.vx - p.vx, uy = b.vy - p.vy, v = Math.hypot(ux, uy);
      if (v > 0.3) {
        const nx = -uy / v, ny = ux / v, side = rx * nx + ry * ny, along = (rx * ux + ry * uy) / v, by = Math.max(0, CLEAR - Math.abs(side)) * smooth(0.3, 1, v) * (1 - smooth(0.3, 0.9, Math.abs(along))) * (side >= 0 ? -1 : 1);
        gx = nx * by; gy = ny * by;
      }
    }
    if (aside) { gx += aside.x; gy += aside.y; }
    const k = game > 0 ? 1 - Math.exp(-game * 14) : 0;
    this.#sx += (gx - this.#sx) * k; this.#sy += (gy - this.#sy) * k;
    // O espaço entre os corpos abre e fecha devagar: quem chega perto não é empurrado de uma vez.
    const slow = game > 0 ? 1 - Math.exp(-game * RATE) : 0, step = (v: number) => Math.min(MOVE * game, Math.max(-MOVE * game, v * slow));
    this.#ax += step((space?.x ?? 0) - this.#ax); this.#ay += step((space?.y ?? 0) - this.#ay);
    const bx = (back?.x ?? 0) + this.#ax, by = (back?.y ?? 0) + this.#ay, x = (r?.x ?? 0) + this.#sx + bx, y = (r?.y ?? 0) + this.#sy + by, top = back ? 7 : 2.5;
    if (game > 1e-4) { const f = 1 - Math.exp(-game * 12), most = (v: number) => Math.min(top, Math.max(-top, v)); this.vx += (most((x - this.x) / game) - this.vx) * f; this.vy += (most((y - this.y) / game) - this.vy) * f; }
    this.x = x; this.y = y;
    this.foot = r?.foot ? { ...r.foot, x: r.foot.x - this.#sx - bx, y: r.foot.y - this.#sy - by } : null;
  }
}
