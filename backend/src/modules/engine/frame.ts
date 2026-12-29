/**
 * Quadro visível, como sai de Match::snapshot(): inteiros little-endian; metros e m/s em centésimos.
 *   uint32 tick | int16 x3 posição da bola | int16 x3 velocidade | 22 vezes (uint8 índice no elenco, int16 x2 posição, int16 x2 velocidade)
 *   uint8 x2 placar | uint8 fase | uint8 reinício | 3 bytes: um bit por posição, 0 para quem foi expulso (motor de regras 2 em diante)
 * Os 11 primeiros são do mandante. Um motor novo só acrescenta campos no fim.
 */
export interface Frame {
  tick: number; ball: { x: number; y: number; z: number };
  /** [mandante, visitante]; ausente em motor de regras 1. */
  score?: [number, number];
  /** Só quem está em campo. */
  players: { side: 'home' | 'away'; roster: number; x: number; y: number; speed: number }[];
}
const SIZE = 16 + 22 * 9;
export function decodeFrame(b: Buffer): Frame {
  if (b.length < SIZE) throw new Error('quadro incompleto');
  const m = (at: number): number => b.readInt16LE(at) / 100;
  const full = b.length >= SIZE + 7, active = full ? b.readUIntLE(SIZE + 4, 3) : ~0;
  return {
    ...(full ? { score: [b[SIZE]!, b[SIZE + 1]!] as [number, number] } : {}),
    tick: b.readUInt32LE(0), ball: { x: m(4), y: m(6), z: m(8) },
    players: Array.from({ length: 22 }, (_, i): Frame['players'][number] => {
      const at = 16 + i * 9;
      return { side: i < 11 ? 'home' : 'away', roster: b[at]!, x: m(at + 1), y: m(at + 3), speed: Math.hypot(m(at + 5), m(at + 7)) };
    }).filter((_, i) => (active >> i) & 1),
  };
}
