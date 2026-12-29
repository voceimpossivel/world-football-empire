/** Sorteio sem estado: depende só da semente e das chaves, nunca da ordem em que os atletas são processados. Inteiro, no estilo do Murmur3. */
function mix(h: number, k: number): number {
  k = Math.imul(k, 0xcc9e2d51); k = Math.imul((k << 15) | (k >>> 17), 0x1b873593);
  h ^= k; h = (h << 13) | (h >>> 19);
  return (Math.imul(h, 5) + 0xe6546b64) | 0;
}
function finish(h: number): number {
  h ^= h >>> 16; h = Math.imul(h, 0x85ebca6b); h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35);
  return (h ^ (h >>> 16)) >>> 0;
}
const start = (seed: number): number => mix(mix(0x9e3779b9, seed | 0), Math.floor(seed / 2 ** 32));

/** Aproximação da normal padrão, entre -3,46 e 3,46. Soma de quatro uniformes: sem log nem exp, que variam entre plataformas. */
export function normal(seed: number, a: number, b: number, c: number): number {
  const h = mix(mix(mix(start(seed), a), b), c), x = finish(mix(h, 1)), y = finish(mix(h, 2));
  return (((x & 0xffff) + (x >>> 16) + (y & 0xffff) + (y >>> 16) + 2) / 65536 - 2) * 1.7320508;
}

/** Semente derivada, de 53 bits. */
export function derive(seed: number, a: number, b: number): number {
  const h = mix(mix(start(seed), a), b);
  return finish(mix(h, 3)) * 2 ** 21 + (finish(mix(h, 4)) >>> 11);
}

/** Texto estável como chave de sorteio. Ids não servem: uma transação desfeita consome números da sequência e a repetição daria outro mundo. */
export function textKey(s: string): number {
  let h = 0x9e3779b9;
  for (let i = 0; i < s.length; i++) h = mix(h, s.charCodeAt(i));
  return finish(h);
}
