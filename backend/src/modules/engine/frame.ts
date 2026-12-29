/**
 * Quadro visível, como sai de Match::snapshot(): inteiros little-endian; metros e m/s em centésimos.
 *   uint32 tick | int16 x3 posição da bola | int16 x3 velocidade | 22 vezes (uint8 índice no elenco, int16 x2 posição, int16 x2 velocidade)
 * Os 11 primeiros são do mandante. Um motor novo só acrescenta campos no fim.
 */
export interface Frame {
  tick: number; ball: { x: number; y: number; z: number };
  players: { side: 'home' | 'away'; roster: number; x: number; y: number; speed: number }[];
}
const SIZE = 16 + 22 * 9;
export function decodeFrame(b: Buffer): Frame {
  if (b.length < SIZE) throw new Error('quadro incompleto');
  const m = (at: number): number => b.readInt16LE(at) / 100;
  return {
    tick: b.readUInt32LE(0), ball: { x: m(4), y: m(6), z: m(8) },
    players: Array.from({ length: 22 }, (_, i) => {
      const at = 16 + i * 9;
      return { side: i < 11 ? 'home' : 'away', roster: b[at]!, x: m(at + 1), y: m(at + 3), speed: Math.hypot(m(at + 5), m(at + 7)) };
    }),
  };
}
