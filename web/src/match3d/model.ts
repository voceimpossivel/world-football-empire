/** Os arquivos do jogador em 3D, os mesmos para a partida e para os retratos das telas. */
import { Texture } from 'three';
import { readFaces, readPlayer, type Measure, type PlayerAsset } from './asset.ts';
import { bytes, picture } from './files.ts';
import { NO_PORTRAITS, type Portraits } from './look.ts';
import type { PlayerMaps } from './players.ts';

export interface Model { asset: PlayerAsset; measures: Record<string, Measure>; maps: PlayerMaps; portraits: Portraits }
let assets: Promise<Model> | null = null;
export const image = async (name: string): Promise<Texture> => { const t = new Texture(await picture(name)); t.needsUpdate = true; return t; };
/** Baixa uma vez por visita. Se falhar, a próxima tentativa baixa de novo. */
export function load(): Promise<Model> {
  assets ??= Promise.all([bytes('player.bin'), bytes('faces.bin'), image('player'), image('cloth'), image('face'), image('fields'), image('lines'),
    // Sem este arquivo a partida acontece igual, com rostos inventados.
    bytes('looks.json').then((b) => JSON.parse(new TextDecoder().decode(b)) as Portraits).catch(() => NO_PORTRAITS), document.fonts.load(`800 40px 'Archivo Variable'`)])
    .then(([body, faces, atlas, cloth, face, fields, lines, portraits]) => ({ asset: readPlayer(body), measures: readFaces(faces), maps: { atlas, cloth, face, fields, lines }, portraits })).catch((e: unknown) => { assets = null; throw e; });
  return assets;
}
