// Avaliação do mercado em vários núcleos, para mundos grandes. Cada linha de trabalho recebe a mesma fotografia do mercado e devolve, por comprador,
// os atletas que mais lhe interessam, em ordem. A conversa em si continua sendo aberta um clube por vez, pelas mesmas regras: o resultado não muda.
import { availableParallelism } from 'node:os';
import { Worker } from 'node:worker_threads';
import { deserialize, serialize } from 'node:v8';
import { appraiser, compareInterest, scouting, SCOUT, type Interest, type MarketClub, type MarketPlayer, type Money } from './market-rules.ts';

export const POOL = { keep: 40, threads: Math.min(8, availableParallelism() - 1) };
export interface Photo { clubs: Map<string, MarketClub>; players: MarketPlayer[]; squads: Map<string, MarketPlayer[]>; money: Map<string, Money>; rate: number; seed: string; year: number; day: string; rule: typeof SCOUT }
export interface Shortlist { interests: { id: string; max: number; wage: number; score: number }[]; /** Havia mais do que os guardados. */ cut: boolean }

/** O trabalho de uma linha: o mesmo percurso de shop, sem as recusas que dependem do que os outros compradores já fizeram. */
export function shortlists(photo: Photo, buyers: readonly string[], keep: number): [string, Shortlist][] {
  const { clubs, players, squads, money, rate, seed, year, day, rule } = photo;
  const shelvesOf = scouting(clubs, new Map(players.map((p) => [p.id, p])), seed, day, rule);
  return buyers.map((id) => {
    const club = clubs.get(id)!, appraise = appraiser({ club, squad: squads.get(id)!, money: money.get(id)!, rate, seed, year }), found = new Map<string, Interest>();
    for (const p of appraise.within(shelvesOf(club))) { const i = appraise(p, clubs.get(p.clubId)!); if (i) found.set(p.id, i); }
    const ranked = [...found.values()].sort(compareInterest);
    return [id, { interests: ranked.slice(0, keep).map((i) => ({ id: i.player.id, max: i.max, wage: i.wage, score: i.score })), cut: ranked.length > keep }];
  });
}

const pool: Worker[] = [];
const ask = (w: Worker, message: unknown): Promise<[string, Shortlist][]> => new Promise((resolve, reject) => {
  const done = (error: unknown, value?: [string, Shortlist][]): void => {
    w.removeAllListeners('message').removeAllListeners('error'); w.unref();
    if (error) { pool.splice(pool.indexOf(w), 1); void w.terminate(); reject(error as Error); } else resolve(value!);
  };
  w.once('message', (v: [string, Shortlist][]) => done(null, v)); w.once('error', (e) => done(e)); w.ref(); w.postMessage(message);
});

/** As listas dos compradores, divididas entre as linhas. Nulo quando a máquina não tem núcleo de sobra: quem chama avalia um por um. */
export async function appraiseAll(photo: Photo, buyers: readonly string[]): Promise<Map<string, Shortlist> | null> {
  if (POOL.threads < 2 || !buyers.length) return null;
  while (pool.length < POOL.threads) { const w = new Worker(new URL('./appraisal-worker.ts', import.meta.url)); w.unref(); pool.push(w); }
  const bytes = serialize(photo), shared = new SharedArrayBuffer(bytes.length);
  new Uint8Array(shared).set(bytes);
  const parts = await Promise.all([...pool].map((w, i) => ask(w, { shared, keep: POOL.keep, buyers: buyers.filter((_, j) => j % POOL.threads === i) })));
  return new Map(parts.flat());
}
export const open = (shared: SharedArrayBuffer): Photo => deserialize(Buffer.from(new Uint8Array(shared))) as Photo;
