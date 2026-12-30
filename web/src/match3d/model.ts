/** Os arquivos do jogador em 3D, os mesmos para a partida e para os retratos das telas. */
import { TextureLoader } from 'three';
import { readFaces, readPlayer, unpacked, type Measure, type PlayerAsset } from './asset.ts';
import { NO_PORTRAITS, type Portraits } from './look.ts';
import type { PlayerMaps } from './players.ts';

export interface Model { asset: PlayerAsset; measures: Record<string, Measure>; maps: PlayerMaps; portraits: Portraits }
let assets: Promise<Model> | null = null;
/** Baixa uma vez por visita. Se falhar, a próxima tentativa baixa de novo. */
export function load(): Promise<Model> {
  const bytes = async (name: string) => { const r = await fetch(`/match3d/${name}`); if (!r.ok) throw new Error(name); return unpacked(await r.arrayBuffer()); }, image = (name: string) => new TextureLoader().loadAsync(`/match3d/${name}.webp`);
  assets ??= Promise.all([bytes('player.bin'), bytes('faces.bin'), image('player'), image('cloth'), image('face'), image('fields'), image('lines'),
    // Sem este arquivo a partida acontece igual, com rostos inventados.
    bytes('looks.json').then((b) => JSON.parse(new TextDecoder().decode(b)) as Portraits).catch(() => NO_PORTRAITS), document.fonts.load(`800 40px 'Archivo Variable'`)])
    .then(([body, faces, atlas, cloth, face, fields, lines, portraits]) => ({ asset: readPlayer(body), measures: readFaces(faces), maps: { atlas, cloth, face, fields, lines }, portraits })).catch((e: unknown) => { assets = null; throw e; });
  return assets;
}
