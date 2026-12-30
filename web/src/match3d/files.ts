/** Arquivos do campo em 3D. Começam a baixar junto com o código que os usa, e não depois dele; por isso este módulo não importa o Three.js. */
import { unpacked } from './asset.ts';

const kept = new Map<string, Promise<unknown>>();
/** Baixa uma vez por visita. Se falhar, a próxima tentativa baixa de novo. */
function once<T>(name: string, get: () => Promise<T>): Promise<T> {
  let job = kept.get(name) as Promise<T> | undefined;
  if (!job) { job = get(); kept.set(name, job); job.catch(() => kept.delete(name)); }
  return job;
}
export const bytes = (name: string): Promise<ArrayBuffer> => once(name, async () => { const r = await fetch(`/match3d/${name}`); if (!r.ok) throw new Error(name); return unpacked(await r.arrayBuffer()); });
export const picture = (name: string): Promise<HTMLImageElement> => once(name, () => new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => no(new Error(name)); i.src = `/match3d/${name}.webp`; }));

/** O que a partida precisa para aparecer. As três fotos pesadas entram em miniatura, e as inteiras chegam com a bola já rolando. */
export const FIRST = { bytes: ['player.bin', 'faces.bin', 'looks.json'], pictures: ['player', 'cloth', 'fields', 'lines', 'sky', 'face-mini', 'turf-mini', 'concrete-mini'] } as const;
/** Fotos trocadas depois pela versão inteira. */
export const LATER = ['face', 'turf', 'concrete'] as const;
export function early(): void { for (const n of FIRST.bytes) bytes(n).catch(() => {}); for (const n of FIRST.pictures) picture(n).catch(() => {}); }
