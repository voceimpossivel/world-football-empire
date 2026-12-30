/** Som da partida, todo gerado no aparelho: torcida, apito, chute e trave. Nenhuma gravação. */
import type { PlayEvent } from './actions.ts';
import { TICKS, type Moment, type Strike } from './frames.ts';

export type Cue = { kind: 'whistle'; times: 1 | 2 | 3 } | { kind: 'kick'; power: number; x: number } | { kind: 'post' } | { kind: 'gasp' };
const WHISTLES: Record<string, 1 | 2 | 3> = { match_started: 1, foul: 1, offside: 1, penalty: 1, half_time: 2, extra_time: 2, extra_half_time: 2, shootout_started: 1, full_time: 3 };
/** O que se ouve entre dois instantes. Salto na barra não toca tudo que ficou no meio. */
export function cuesBetween(events: readonly PlayEvent[], strikes: readonly Strike[], from: number, to: number, x = 0): Cue[] {
  if (to <= from || to - from > 2 * TICKS) return [];
  const now = (t: { tick: number }) => t.tick > from && t.tick <= to, out: Cue[] = [];
  for (const e of events.filter(now)) {
    const times = WHISTLES[e.type];
    if (times) out.push({ kind: 'whistle', times });
    if (e.type === 'woodwork') out.push({ kind: 'post' });
    if (e.type === 'save' || e.type === 'woodwork' || e.type === 'shootout_miss') out.push({ kind: 'gasp' });
  }
  // Acelerada, a partida teria dezenas de chutes por segundo: fica o mais forte.
  const kick = strikes.filter((s) => s.kind !== 'hands' && now(s)).sort((a, b) => b.power - a.power)[0];
  if (kick) out.push({ kind: 'kick', power: kick.power, x });
  return out;
}
/** Quanto a torcida se agita, de 0 a 1: cresce com a bola perto de um gol e andando para ele. */
export function tension(m: Moment, half: number): number {
  const near = Math.max(0, 1 - (half - Math.abs(m.ball.x)) / 32), toward = Math.max(0, Math.sign(m.ball.x) * m.ball.vx) / 25;
  return Math.min(1, near * near * 0.7 + near * Math.min(1, toward) * 0.5);
}

export class Sound {
  readonly #c = new AudioContext();
  readonly #out: GainNode;
  readonly #murmur: GainNode;
  readonly #roar: GainNode;
  readonly #noise: AudioBuffer;
  readonly #hidden = () => { void (document.hidden ? this.#c.suspend() : this.#c.resume()); };
  constructor() {
    const c = this.#c, n = c.sampleRate * 4, b = this.#noise = c.createBuffer(2, n, c.sampleRate);
    // Ruído rosado, diferente em cada ouvido, com emenda suave no fim.
    for (let ch = 0; ch < 2; ch++) {
      const d = b.getChannelData(ch); let [p, q, r] = [0, 0, 0];
      for (let i = 0; i < n; i++) { const w = Math.random() * 2 - 1; p = 0.997 * p + w * 0.03; q = 0.963 * q + w * 0.08; r = 0.57 * r + w * 0.3; d[i] = (p + q + r + w * 0.05) * 0.5; }
      const fade = c.sampleRate / 4; for (let i = 0; i < fade; i++) { const k = i / fade; d[n - fade + i] = d[n - fade + i]! * (1 - k) + d[i]! * k; }
    }
    this.#out = c.createGain(); this.#out.gain.value = 0;
    const squash = c.createDynamicsCompressor(); this.#out.connect(squash).connect(c.destination);
    const bed = (low: number, high: number, rate: number): GainNode => {
      const s = c.createBufferSource(), hp = c.createBiquadFilter(), lp = c.createBiquadFilter(), g = c.createGain();
      s.buffer = b; s.loop = true; s.playbackRate.value = rate; s.loopStart = 0.25; hp.type = 'highpass'; hp.frequency.value = low; lp.type = 'lowpass'; lp.frequency.value = high; g.gain.value = 0;
      s.connect(hp).connect(lp).connect(g).connect(this.#out); s.start(0, Math.random() * 3); return g;
    };
    this.#murmur = bed(140, 900, 0.8); this.#roar = bed(320, 2400, 1.1);
    document.addEventListener('visibilitychange', this.#hidden);
    void c.resume();
  }
  /** Chamado a cada quadro. going: a partida anda? excited: 0 a 1. joy: a torcida festeja um gol. */
  step(going: boolean, excited: number, joy: boolean, cues: readonly Cue[]): void {
    const t = this.#c.currentTime, ease = (p: AudioParam, v: number, slow: number) => p.setTargetAtTime(v, t, slow);
    ease(this.#out.gain, going ? 0.8 : 0, 0.15);
    // A massa nunca soa igual: uma ondulação lenta por cima.
    ease(this.#murmur.gain, 0.30 + 0.06 * Math.sin(t * 0.7) + 0.05 * Math.sin(t * 1.9 + 1) + excited * 0.22, 0.4);
    ease(this.#roar.gain, joy ? 0.95 : 0.03 + excited * 0.28, joy ? 0.12 : 0.7);
    if (going) for (const q of cues) this.#cue(q, t + 0.01);
  }
  #cue(q: Cue, t: number): void {
    const c = this.#c;
    if (q.kind === 'whistle') for (let i = 0; i < q.times; i++) this.#whistle(t + i * 0.42, i === q.times - 1 ? 0.6 : 0.26);
    else if (q.kind === 'gasp') { const g = this.#burst(t, 1.3, 420, 0.8); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.6, t + 0.18); g.gain.exponentialRampToValueAtTime(0.001, t + 1.25); }
    else if (q.kind === 'kick') {
      const force = Math.min(1, q.power / 28) * 0.5, o = c.createOscillator(), g = c.createGain(), pan = c.createStereoPanner();
      pan.pan.value = Math.max(-0.7, Math.min(0.7, q.x)); o.frequency.setValueAtTime(170, t); o.frequency.exponentialRampToValueAtTime(58, t + 0.09);
      g.gain.setValueAtTime(force, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.14); o.connect(g).connect(pan).connect(this.#out); o.start(t); o.stop(t + 0.16);
      const slap = this.#burst(t, 0.05, 1500, 0.7); slap.gain.setValueAtTime(force * 0.7, t); slap.gain.exponentialRampToValueAtTime(0.001, t + 0.045);
    } else for (const [f, k] of [[520, 0.35], [1330, 0.2], [2170, 0.1]] as const) { const o = c.createOscillator(), g = c.createGain(); o.frequency.value = f; g.gain.setValueAtTime(k, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.7); o.connect(g).connect(this.#out); o.start(t); o.stop(t + 0.75); }
  }
  /** Um trecho curto do ruído, por um filtro. */
  #burst(t: number, long: number, at: number, q: number): GainNode {
    const s = this.#c.createBufferSource(), f = this.#c.createBiquadFilter(), g = this.#c.createGain();
    s.buffer = this.#noise; f.type = 'bandpass'; f.frequency.value = at; f.Q.value = q; s.connect(f).connect(g).connect(this.#out); s.start(t, Math.random() * 2, long); return g;
  }
  /** Apito de bolinha: dois tons próximos, tremidos pela bolinha girando. */
  #whistle(t: number, long: number): void {
    const c = this.#c, g = c.createGain(), shake = c.createOscillator(), deep = c.createGain();
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.16, t + 0.02); g.gain.setValueAtTime(0.16, t + long - 0.05); g.gain.linearRampToValueAtTime(0, t + long);
    shake.frequency.value = 38; deep.gain.value = 0.07; shake.connect(deep).connect(g.gain); shake.start(t + 0.02); shake.stop(t + long - 0.05);
    for (const f of [2780, 2960]) { const o = c.createOscillator(); o.type = 'triangle'; o.frequency.value = f; o.connect(g); o.start(t); o.stop(t + long); }
    g.connect(this.#out);
  }
  dispose(): void { document.removeEventListener('visibilitychange', this.#hidden); void this.#c.close(); }
}
