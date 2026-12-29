import { createHash } from 'node:crypto';

/** 53 bits, de 0 a 2^53-1, tirados de um texto estável. Mesma chave, mesmo sorteio, em qualquer máquina. */
export const seedOf = (...key: (string | number | bigint)[]): number =>
  Number(createHash('sha256').update(JSON.stringify(key.map(String))).digest().readBigUInt64BE() >> 11n);
