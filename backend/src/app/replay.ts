// Demonstração do replay no terminal, com as permissões de quem pede. Não simula nada fora do motor.
// Uso: WFE_DATABASE_URL=... WFE_MATCH_RUNNER=... node src/app/replay.ts <partida> <usuário> [operação]
//   (nada)                              linha do tempo e ordens do seu lado
//   follow <home|away> <posição 0-10> <tick> <tick>   percurso de um jogador
//   compare <tick> <tick>               onde cada um estava nos dois momentos
import { connect, type Db } from '../platform/db.ts';
import { decodeFrame, type Frame } from '../modules/engine/contract.ts';
import { getReplay, ReplayPlayer, type Frames } from '../modules/matches/contract.ts';

export function decodeFrames(f: Frames): Frame[] {
  const all = Buffer.from(f.frames, 'base64');
  return Array.from({ length: f.count }, (_, i) => decodeFrame(all.subarray(i * f.frameBytes, (i + 1) * f.frameBytes)));
}
type Player = Frame['players'][number];
export interface Track { points: (Player & { tick: number })[]; meters: number; topSpeed: number }

/** Posição, distância e velocidade de quem ocupa a posição `slot`; uma troca no meio aparece em `roster`. */
export async function follow(p: ReplayPlayer, matchId: string, userId: string, side: 'home' | 'away', slot: number, from: number, to: number): Promise<Track> {
  const points = decodeFrames(await p.frames(matchId, userId, from, to)).map((f) => ({ tick: f.tick, ...f.players[(side === 'home' ? 0 : 11) + slot]! }));
  const meters = points.slice(1).reduce((n, q, i) => n + Math.hypot(q.x - points[i]!.x, q.y - points[i]!.y), 0);
  return { points, meters, topSpeed: Math.max(...points.map((q) => q.speed)) };
}
/** Dois momentos quaisquer da mesma partida. */
export async function compareMoments(p: ReplayPlayer, matchId: string, userId: string, a: number, b: number) {
  const at = async (t: number): Promise<Frame> => decodeFrames(await p.frames(matchId, userId, t, t)).at(-1)!;
  const [x, y] = [await at(a), await at(b)];
  return { ticks: [x.tick, y.tick], ball: [x.ball, y.ball], players: x.players.map((q, i) => ({ side: q.side, roster: [q.roster, y.players[i]!.roster], from: [q.x, q.y], to: [y.players[i]!.x, y.players[i]!.y] })) };
}

const clock = (t: number): string => `${String(Math.floor(t / 3000)).padStart(2, '0')}:${String(Math.floor(t / 50) % 60).padStart(2, '0')}`;
async function main(db: Db, [matchId, userId, op, ...a]: string[]): Promise<void> {
  const p = new ReplayPlayer(db);
  if (!op) {
    const r = await getReplay(db, matchId!, userId!);
    console.log(`partida ${r.matchId}, motor ${r.engineVersion}, resultado ${r.hash}`);
    for (const e of r.events) console.log(`${clock(e.tick)} ${e.type}${e.side ? ` ${e.side}` : ''} ${e.detail}`);
    for (const o of r.orders) console.log(`${clock(o.tick)} ordem ${o.side} tipo ${o.type}: ${o.a} ${o.b}${o.undone ? ' (desfeita)' : ''}`);
  } else if (op === 'follow') {
    const t = await follow(p, matchId!, userId!, a[0] === 'away' ? 'away' : 'home', Number(a[1]), Number(a[2]), Number(a[3]));
    for (const q of t.points.filter((_, i) => i % 25 === 0)) console.log(`${clock(q.tick)} atleta ${q.roster}: ${q.x.toFixed(1)}, ${q.y.toFixed(1)} a ${q.speed.toFixed(1)} m/s`);
    console.log(`${t.meters.toFixed(1)} m, máxima ${t.topSpeed.toFixed(1)} m/s`);
  } else if (op === 'compare') console.log(JSON.stringify(await compareMoments(p, matchId!, userId!, Number(a[0]), Number(a[1])), null, 1));
  else throw new Error('operação desconhecida');
}

if (import.meta.main) {
  const url = process.env['WFE_DATABASE_URL'], args = process.argv.slice(2);
  if (!url || args.length < 2) { console.error('uso: node src/app/replay.ts <partida> <usuário> [follow <lado> <posição> <tick> <tick> | compare <tick> <tick>]'); process.exit(2); }
  const db = connect(url);
  try { await main(db, args); } catch (e) { console.error((e as Error).message); process.exitCode = 1; } finally { await db.end(); }
}
