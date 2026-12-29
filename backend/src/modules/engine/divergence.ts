import { simulate, type EngineInput, type EngineOutput } from './runner.ts';

export interface FieldDiff { field: string; a: string; b: string }
export interface Divergence {
  /** Tick do primeiro estado diferente; 0 com `where: 'setup'` quer dizer entradas diferentes. */
  tick: number;
  where: 'setup' | 'state' | 'events';
  fields: FieldDiff[];
  builds: [string, string];
}
export interface Side { runner?: string; input: EngineInput | string }

/** Índice do primeiro ponto diferente da trilha, ou -1. O hash é encadeado: depois do primeiro, todos diferem. */
export function firstTrackDifference(a: string, b: string): number {
  const n = Math.max(a.length, b.length) / 16;
  for (let i = 0; i < n; i++) if (a.slice(i * 16, i * 16 + 16) !== b.slice(i * 16, i * 16 + 16)) return i;
  return -1;
}

const show = (real: number, hex: string): string => {
  const v = BigInt(`0x${hex}`);
  return real ? `${new Float64Array(new BigUint64Array([v]).buffer)[0]} (${hex})` : String(BigInt.asIntN(64, v));
};

function diffFields(a: EngineOutput['dumps'][number] | undefined, b: EngineOutput['dumps'][number] | undefined): FieldDiff[] {
  const other = new Map(b?.fields.map((f) => [f[0], f]));
  const out: FieldDiff[] = [];
  for (const [name, real, bits] of a?.fields ?? []) {
    const o = other.get(name);
    if (o?.[2] !== bits) out.push({ field: name, a: show(real, bits), b: o ? show(o[1], o[2]) : 'ausente' });
    other.delete(name);
  }
  for (const [name, real, bits] of other.values()) out.push({ field: name, a: 'ausente', b: show(real, bits) });
  return out;
}

/**
 * Compara duas execuções e devolve o primeiro tick e os campos diferentes, ou null.
 * Primeiro só as trilhas; depois o estado exato apenas na janela em que elas se separam.
 */
export async function findDivergence(a: Side, b: Side): Promise<Divergence | null> {
  const [ra, rb] = await Promise.all([simulate(a.input, a), simulate(b.input, b)]);
  const builds: [string, string] = [ra, rb].map((r) => `${r.engineVersion} ${r.engineBuild}`) as [string, string];
  if (ra.stateFormat !== rb.stateFormat || ra.trackPeriod !== rb.trackPeriod) throw new Error(`state formats ${ra.stateFormat} and ${rb.stateFormat} are not comparable`);
  if (ra.hash === rb.hash && ra.track === rb.track) return null;
  const i = firstTrackDifference(ra.track, rb.track);
  // Trilhas iguais com final diferente: a separação veio depois do último ponto.
  const points = Math.min(ra.track.length, rb.track.length) / 16;
  const from = (i < 0 ? points - 1 : Math.max(0, i - 1)) * ra.trackPeriod;
  const to = i < 0 ? Math.max(ra.ticks, rb.ticks) : i * ra.trackPeriod;
  const [da, db] = await Promise.all([simulate(a.input, { ...a, dump: [from, to] }), simulate(b.input, { ...b, dump: [from, to] })]);

  const setup = diffFields(da.setup, db.setup);
  if (setup.length) return { tick: 0, where: 'setup', fields: setup, builds };
  const event = (e: EngineOutput['events'][number] | undefined): string => (e ? `${e.type} ${e.team} ${e.seq} ${e.detail}`.trim() : 'ausente');
  const k = Array.from({ length: Math.max(da.events.length, db.events.length) }, (_, n) => n)
    .find((n) => JSON.stringify(da.events[n]) !== JSON.stringify(db.events[n]));
  const eventTick = k === undefined ? Infinity : Math.min(da.events[k]?.tick ?? Infinity, db.events[k]?.tick ?? Infinity);
  for (let n = 0; n < Math.max(da.dumps.length, db.dumps.length); n++) {
    const tick = from + n;
    // O evento do tick T sai antes de o estado T+1 existir; empate fica com a causa.
    if (eventTick < tick) break;
    const fields = diffFields(da.dumps[n], db.dumps[n]);
    if (fields.length) return { tick, where: 'state', fields, builds };
  }
  if (k !== undefined) return { tick: eventTick, where: 'events', fields: [{ field: `event[${k}]`, a: event(da.events[k]), b: event(db.events[k]) }], builds };
  // Os hashes diferem e os estados não: defeito no próprio hash ou execução não repetível.
  throw new Error('hashes differ but no differing state was found; the run is not repeatable');
}
