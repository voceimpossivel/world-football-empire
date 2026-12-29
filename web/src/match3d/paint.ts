/** O que as peças da cena têm em comum: medidas do campo, desenho em textura e sorteio fixo. */
import { CanvasTexture, SRGBColorSpace } from 'three';

export interface Pitch { length: number; width: number }
export function canvasOf(w: number, h: number, draw: (c: CanvasRenderingContext2D) => void): CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = w; canvas.height = h;
  draw(canvas.getContext('2d')!);
  const t = new CanvasTexture(canvas);
  t.colorSpace = SRGBColorSpace; t.anisotropy = 8;
  return t;
}
/** Sorteio fixo: o estádio é o mesmo a cada visita. */
export function dice(seed: number): () => number { let s = seed; return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 2 ** 32; }; }
