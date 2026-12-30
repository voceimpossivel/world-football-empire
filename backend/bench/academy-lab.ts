/** Quanto cada nível de investimento muda um jovem dos 15 aos 21, e o que se encontra em uma peneira. Só contas puras: segundos. node bench/academy-lab.ts */
import { OPEN_DOOR, TRYOUT } from '../src/app/academy.ts';
import { INVESTMENT } from '../src/modules/academy/contract.ts';
import { advanceWeek, constant, drawCeiling, drawTraits, rating } from '../src/modules/academy/growth.ts';
import { PRODIGY, rngOf } from '../src/app/world/season-plan.ts';

const N = 1500, mean = (l: number[]): number => l.reduce((a, b) => a + b, 0) / l.length, sorted = (l: number[]): number[] => [...l].sort((a, b) => a - b);
console.log('Nível aos 21 de quem tinha 40 aos 15, treino 50 e 45 minutos por semana (mesmos atletas em todos os níveis)');
for (const i of INVESTMENT) for (const lead of [1, 1.05]) {
  const end = Array.from({ length: N }, (_, n) => {
    const me = { seed: n * 7919 + 13, goalkeeper: false, ...drawTraits(n * 7919 + 13) }, a = { ...me, ceiling: drawCeiling(me, 40, 15 * 365) };
    let values = constant(40), carry = constant(0);
    for (let w = 0; w < 6 * 52; w++) ({ values, carry } = advanceWeek(a, { ageDays: 15 * 365 + 7 * w, week: 3000 + w, focus: 'balanced', intensity: 50, minutes: 45, environment: i.growth * lead, motivation: 1 }, values, carry));
    return rating(values, false);
  }), s = sorted(end);
  console.log(`investimento ${i.level}${lead > 1 ? ' + coordenador' : ''}: média ${mean(end).toFixed(1)}, um em dez passa de ${s[Math.floor(.9 * N)]!.toFixed(1)}, chegam a 60: ${(100 * end.filter((x) => x >= 60).length / N).toFixed(1)}%`);
}

console.log('Peneira de 12 garotos, em pontos sobre a safra comum: o melhor de verdade e a média dos três que os observadores mais gostaram');
for (const i of INVESTMENT) {
  const best: number[] = [], three: number[] = [];
  for (let n = 0; n < N; n++) {
    const r = rngOf('laboratório', 'peneira', String(n));
    const kids = Array.from({ length: TRYOUT.group }, () => { const truth = i.intake - OPEN_DOOR.below + 5.5 * r.gauss() + (r.chance(OPEN_DOOR.prodigy) ? PRODIGY.from + PRODIGY.extra * r.unit() : 0); return { truth, seen: truth + i.scoutError * r.gauss() }; });
    best.push(Math.max(...kids.map((k) => k.truth))); three.push(mean([...kids].sort((a, b) => b.seen - a.seen).slice(0, TRYOUT.signs).map((k) => k.truth)));
  }
  console.log(`investimento ${i.level}: melhor ${mean(best).toFixed(1)}, três escolhidos ${mean(three).toFixed(1)}`);
}
