/** Os arquivos do jogador em 3D, os mesmos para a partida e para os retratos das telas. */
import { Texture } from 'three';
import { readFaces, readPlayer, type Measure, type PlayerAsset } from './asset.ts';
import { bytes, picture } from './files.ts';
import { NO_PORTRAITS, type Portraits } from './look.ts';
import type { PlayerMaps } from './players.ts';

export interface Model { asset: PlayerAsset; measures: Record<string, Measure>; maps: PlayerMaps; portraits: Portraits }
let player: Promise<Omit<Model, 'maps'> & { maps: Omit<PlayerMaps, 'face'> }> | null = null;
export const image = async (name: string): Promise<Texture> => { const t = new Texture(await picture(name)); t.needsUpdate = true; return t; };
/** Baixa uma vez por visita. Se falhar, a próxima tentativa baixa de novo. A partida pede o rosto em miniatura e o troca depois; o retrato quer a foto inteira. */
export async function load(face: 'face' | 'face-mini' = 'face'): Promise<Model> {
  player ??= Promise.all([bytes('player.bin'), bytes('faces.bin'), image('player'), image('cloth'), image('fields'), image('lines'),
    // Sem este arquivo a partida acontece igual, com rostos inventados.
    bytes('looks.json').then((b) => JSON.parse(new TextDecoder().decode(b)) as Portraits).catch(() => NO_PORTRAITS), document.fonts.load(`800 40px 'Archivo Variable'`)])
    .then(([body, faces, atlas, cloth, fields, lines, portraits]) => ({ asset: readPlayer(body), measures: readFaces(faces), maps: { atlas, cloth, fields, lines }, portraits })).catch((e: unknown) => { player = null; throw e; });
  const [model, skin] = await Promise.all([player, image(face)]);
  return { ...model, maps: { ...model.maps, face: skin } };
}
