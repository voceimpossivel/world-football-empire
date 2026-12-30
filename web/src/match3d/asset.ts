/** Lê player.bin e faces.bin, montados por scripts/build-player-3d.py: malha, esqueleto, movimentos e as medidas que mudam de um jogador para outro. */
export interface Clip { name: string; frames: number; seconds: number; /** m/s em que o pé não escorrega. */ speed: number; loop: boolean; /** Instante do toque na bola. */ hit?: number; /** Primeiro quadro em `quat` e `hips`. */ from: number }
export interface Bone { name: string; parent: number; at: [number, number, number] }
export interface PlayerAsset {
  vertices: number; bones: Bone[]; clips: Record<string, Clip>; parts: Record<string, [number, number]>; sock: number; hem: number;
  /** Primeiro ponto e fim do cabelo e da barba. */ tufts: { hair: [number, number]; beard: [number, number] };
  position: Float32Array; normal: Int8Array; uv: Uint16Array; region: Uint8Array; bone: Uint8Array; weight: Uint8Array; index: Uint16Array;
  /** Do cabelo e da barba, na ordem dos pontos: 0,5 é a linha onde nascem. */ grow: Uint8Array;
  /** Quatro números por osso, `bones.length` ossos por quadro. */ quat: Float32Array; /** Três por quadro, em metros, somados à altura de descanso. */ hips: Float32Array;
}
/** Os arquivos vão comprimidos, porque nem todo servidor comprime por conta própria. Se um deles já vier aberto, fica como está. */
export async function unpacked(buffer: ArrayBuffer): Promise<ArrayBuffer> {
  const b = new Uint8Array(buffer, 0, Math.min(2, buffer.byteLength));
  return b[0] === 0x1f && b[1] === 0x8b ? new Response(new Blob([buffer]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer() : buffer;
}
function opened<H>(buffer: ArrayBuffer): { head: H; start: number } {
  const size = new DataView(buffer).getUint32(0, true);
  return { head: JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 4, size))) as H, start: 4 + size };
}
export function readPlayer(buffer: ArrayBuffer): PlayerAsset {
  const { head, start } = opened<{
    vertices: number; box: [number[], number[]]; bones: Bone[]; parts: PlayerAsset['parts']; tufts: PlayerAsset['tufts']; sock: number; hem: number; clips: Omit<Clip, 'from'>[]; arrays: Record<string, [number, number]>;
  }>(buffer);
  const at = (k: string): [ArrayBuffer, number, number] => { const [offset, n] = head.arrays[k]!; return [buffer, start + offset, n]; };
  const packed = new Uint16Array(...at('position')), [low, high] = head.box;
  const position = Float32Array.from(packed, (v, i) => low[i % 3]! + (v / 65535) * (high[i % 3]! - low[i % 3]!));
  let from = 0;
  const clips = Object.fromEntries(head.clips.map((c) => { const clip = { ...c, from }; from += c.frames; return [c.name, clip]; }));
  return {
    vertices: head.vertices, bones: head.bones, parts: head.parts, tufts: head.tufts, sock: head.sock, hem: head.hem, clips, position,
    normal: new Int8Array(...at('normal')), uv: new Uint16Array(...at('uv')), region: new Uint8Array(...at('region')), bone: new Uint8Array(...at('bone')), weight: new Uint8Array(...at('weight')), index: new Uint16Array(...at('index')), grow: new Uint8Array(...at('grow')),
    quat: Float32Array.from(new Int16Array(...at('quat')), (v) => v / 32767), hips: Float32Array.from(new Int16Array(...at('hips')), (v) => v / 10000),
  };
}
/** Uma medida do corpo ou do rosto: que pontos ela move e quanto, com força 1. */
export interface Measure { points: Uint16Array; /** Três por ponto, em 1/`full` de `most`. */ steps: Int8Array | Int16Array; most: number; full: number }
/** `scan` leva a cabeça do boneco para a forma média de rostos escaneados; `id0`, `id1`… são as diferenças entre uma pessoa e outra. */
export function readFaces(buffer: ArrayBuffer): Record<string, Measure> {
  const { head, start } = opened<{ measures: Record<string, { most: number; n: number; points: number; steps: number; fine?: boolean }> }>(buffer);
  // No arquivo vêm todos os x, depois os y e os z: assim comprime melhor.
  const woven = <A extends Int8Array | Int16Array>(flat: A, n: number): A => { const out = flat.slice() as A; for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) out[i * 3 + k] = flat[k * n + i]!; return out; };
  return Object.fromEntries(Object.entries(head.measures).map(([name, m]) => [name, { most: m.most, full: m.fine ? 32767 : 127, points: new Uint16Array(buffer, start + m.points, m.n), steps: woven(m.fine ? new Int16Array(buffer, start + m.steps, m.n * 3) : new Int8Array(buffer, start + m.steps, m.n * 3), m.n) }]));
}
