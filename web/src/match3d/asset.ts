/** Lê player.bin, montado por scripts/build-player-3d.py: malha, esqueleto e movimentos do jogador. */
export interface Clip { name: string; frames: number; seconds: number; /** m/s em que o pé não escorrega. */ speed: number; loop: boolean; /** Instante do toque na bola. */ hit?: number; /** Primeiro quadro em `quat` e `hips`. */ from: number }
export interface Bone { name: string; parent: number; at: [number, number, number] }
export interface PlayerAsset {
  vertices: number; bones: Bone[]; clips: Record<string, Clip>; parts: Record<string, [number, number]>; sock: number; hem: number;
  position: Float32Array; normal: Int8Array; uv: Uint16Array; region: Uint8Array; bone: Uint8Array; weight: Uint8Array; index: Uint16Array;
  /** Quatro números por osso, `bones.length` ossos por quadro. */ quat: Float32Array; /** Três por quadro, em metros, somados à altura de descanso. */ hips: Float32Array;
}
export function readPlayer(buffer: ArrayBuffer): PlayerAsset {
  const size = new DataView(buffer).getUint32(0, true), start = 4 + size;
  const head = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 4, size))) as {
    vertices: number; box: [number[], number[]]; bones: Bone[]; parts: PlayerAsset['parts']; sock: number; hem: number; clips: Omit<Clip, 'from'>[]; arrays: Record<string, [number, number]>;
  };
  const at = (k: string): [ArrayBuffer, number, number] => { const [offset, n] = head.arrays[k]!; return [buffer, start + offset, n]; };
  const packed = new Uint16Array(...at('position')), [low, high] = head.box;
  const position = Float32Array.from(packed, (v, i) => low[i % 3]! + (v / 65535) * (high[i % 3]! - low[i % 3]!));
  let from = 0;
  const clips = Object.fromEntries(head.clips.map((c) => { const clip = { ...c, from }; from += c.frames; return [c.name, clip]; }));
  return {
    vertices: head.vertices, bones: head.bones, parts: head.parts, sock: head.sock, hem: head.hem, clips, position,
    normal: new Int8Array(...at('normal')), uv: new Uint16Array(...at('uv')), region: new Uint8Array(...at('region')), bone: new Uint8Array(...at('bone')), weight: new Uint8Array(...at('weight')), index: new Uint16Array(...at('index')),
    quat: Float32Array.from(new Int16Array(...at('quat')), (v) => v / 32767), hips: Float32Array.from(new Int16Array(...at('hips')), (v) => v / 10000),
  };
}
