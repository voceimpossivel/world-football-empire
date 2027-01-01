// Frequência do escândalo numa semente: distribuição da honestidade de diretores financeiros gerados.
import { draftOf, SCANDAL } from '../src/modules/executives/rules.ts';

const universe = 'frequencia-escandalo';
const values: number[] = [];
for (let i = 0; i < 2000; i++) values.push(draftOf(universe, 'director', `Diretor ${i}`, 60).traits.honesty);
values.sort((a, b) => a - b);
const at = (q: number) => values[Math.floor(q * (values.length - 1))];
const share = (cut: number) => +(values.filter((v) => v < cut).length / values.length).toFixed(4);
console.log(JSON.stringify({ p1: at(0.01), p2: at(0.02), p5: at(0.05), p10: at(0.1), p50: at(0.5), cut: SCANDAL.honestyBelow, shareCut: share(SCANDAL.honestyBelow), share15: share(15), share20: share(20), share25: share(25) }));
