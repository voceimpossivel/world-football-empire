import test from 'node:test';
import assert from 'node:assert/strict';
import { ATTRIBUTES, type Attribute, type AttributeValues } from '../src/modules/players/contract.ts';
import { advanceWeek, constant, drawCeiling, drawTraits, POINT, rating, roomLeft, type Athlete, type GrowthTraits, type Week, type Focus } from '../src/modules/academy/growth.ts';
import { estimatePotential } from '../src/modules/academy/estimate.ts';
import { normal } from '../src/modules/academy/random.ts';

/** Nível geral que esta suíte chama de profissional. É uma régua do teste, não uma regra do jogo. */
const PRO = 60;
const BASE: Omit<Week, 'ageDays' | 'week'> = { focus: 'balanced', intensity: 60, minutes: 60, environment: 1, motivation: 1 };
const GOLDEN = [49, 49, 48, 48, 65, 64, 66, 63, 58, 15, 57];
const mean = (a: number[]): number => a.reduce((s, x) => s + x, 0) / a.length;
const share = (a: boolean[]): number => a.filter(Boolean).length / a.length;

/** Carreira a partir dos 12 anos. years[i] são os atributos aos 12 + i anos. */
function career(seed: number, untilAge: number, week: Partial<Week> = {}, goalkeeper = false, traits: GrowthTraits = drawTraits(seed)) {
  let v = constant(0), carry = constant(0);
  for (const [i, n] of ATTRIBUTES.entries())
    v[n] = Math.round(24 + 3 * normal(seed, 90, 0, 0) + 2.5 * normal(seed, 91, i, 0) + (i < 4 ? (1.5 * traits.maturationDays) / 365 : 0));
  if (!goalkeeper) v.goalkeeping = 8;
  const a: Athlete = { ...traits, seed, goalkeeper, ceiling: drawCeiling({ ...traits, seed, goalkeeper }, rating(v, goalkeeper), 12 * 365 + 90) };
  const years: AttributeValues[] = [];
  for (let w = 0; w <= (untilAge - 12) * 52; w++) {
    if (w % 52 === 0) years.push(v);
    ({ values: v, carry } = advanceWeek(a, { ...BASE, ageDays: 12 * 365 + 90 + w * 7, week: 2900 + w, ...week }, v, carry));
  }
  return { seed, ceiling: a.ceiling, years, level: years.map((y) => rating(y, goalkeeper)) };
}
const cohort = (n: number, ...args: [number, Partial<Week>?, boolean?]) => Array.from({ length: n }, (_, i) => career(1000 + i, ...args));
/** Posição de cada um no grupo: 0 é o melhor. */
function ranks(levels: number[]): number[] {
  const out: number[] = [];
  levels.map((x, i) => [x, i] as const).sort((a, b) => b[0] - a[0] || a[1] - b[1]).forEach(([, i], p) => { out[i] = p / levels.length; });
  return out;
}

test('gerações: a maioria não chega, há promessas que falham e estrelas tardias', (t) => {
  const c = cohort(2000, 23), at = (age: number) => c.map((x) => x.level[age - 12]!);
  const pro = share(at(23).map((x) => x >= PRO));
  const r15 = ranks(at(15)), r23 = ranks(at(23));
  const failed = share(c.flatMap((_, i) => (r15[i]! < 0.1 ? [at23(i) < PRO] : [])));
  const late = share(c.flatMap((_, i) => (r23[i]! < 0.05 ? [r15[i]! >= 0.25] : [])));
  const veryLate = share(c.flatMap((_, i) => (r23[i]! < 0.05 ? [r15[i]! >= 0.5] : [])));
  function at23(i: number): number { return c[i]!.level[11]!; }
  t.diagnostic(`profissionais aos 23: ${(100 * pro).toFixed(1)}%; dos 10% melhores aos 15, não chegaram: ${(100 * failed).toFixed(1)}%; dos 5% melhores aos 23, fora dos 25% melhores aos 15: ${(100 * late).toFixed(1)}%, fora da metade melhor: ${(100 * veryLate).toFixed(1)}%`);
  assert.ok(pro > 0.05 && pro < 0.25);
  assert.ok(failed > 0.2 && failed < 0.6);
  assert.ok(late > 0.08 && late < 0.5);
  assert.ok(veryLate > 0);
  for (const { years } of c) for (const y of years) for (const n of ATTRIBUTES) assert.ok(Number.isInteger(y[n]) && y[n] >= 1 && y[n] <= 100);
});

test('os mesmos atletas com mais jogos, melhor treino ou melhor academia chegam mais longe', (t) => {
  const end = (w: Partial<Week>) => cohort(200, 23, w).map((x) => x.level[11]!);
  const base = end({});
  for (const [name, worse] of [['sem jogar', end({ minutes: 0 })], ['treino em 30', end({ intensity: 30 })], ['academia 0,8', end({ environment: 0.8 })]] as const) {
    const gap = mean(base.map((x, i) => x - worse[i]!)), wins = share(base.map((x, i) => x > worse[i]!));
    t.diagnostic(`${name}: ${gap.toFixed(1)} pontos a menos aos 23; profissionais ${(100 * share(worse.map((x) => x >= PRO))).toFixed(1)}% contra ${(100 * share(base.map((x) => x >= PRO))).toFixed(1)}%`);
    assert.ok(gap > 2 && gap < 12, name);
    assert.ok(wins > 0.95, name);
  }
});

test('o corpo atinge o auge antes da cabeça, e goleiros amadurecem mais tarde', (t) => {
  const peaks = (goalkeeper: boolean) => {
    const c = cohort(150, 40, {}, goalkeeper);
    const peak = (n: Attribute): number => { const m = c[0]!.years.map((_, y) => mean(c.map((x) => x.years[y]![n]))); return 12 + m.indexOf(Math.max(...m)); };
    const level = c[0]!.level.map((_, y) => mean(c.map((x) => x.level[y]!)));
    return { pace: peak('pace'), strength: peak('strength'), passing: peak('passing'), positioning: peak('positioning'), keeping: peak('goalkeeping'), level: 12 + level.indexOf(Math.max(...level)), drop: level.at(-1)! - Math.max(...level) };
  };
  const field = peaks(false), keeper = peaks(true);
  t.diagnostic(`linha: ${JSON.stringify(field)}; goleiro: ${JSON.stringify(keeper)}`);
  assert.ok(field.pace < field.strength && field.strength < field.passing && field.passing < field.positioning);
  assert.ok(field.pace >= 24 && field.pace <= 29 && field.drop < -3);
  assert.ok(keeper.level >= field.level + 2);
});

test('mesma entrada, mesma saída, sem alterar a entrada', () => {
  assert.deepEqual(career(7, 30), career(7, 30));
  assert.notDeepEqual(career(7, 30).level, career(8, 30).level);
  const v = Object.freeze(constant(50)), c = Object.freeze(constant(0));
  advanceWeek({ ...drawTraits(1), seed: 1, goalkeeper: false, ceiling: 70 }, { ...BASE, ageDays: 6000, week: 1 }, v, c);
  // Valor fixo: se mudar sem mudança intencional do modelo, universos existentes deixam de ser reproduzíveis.
  assert.deepEqual(Object.values(career(42, 23).years[11]!), GOLDEN);
});

test('progresso fracionário se conserva: inteiro mais resto é a soma exata das semanas', () => {
  const a: Athlete = { ...drawTraits(5), seed: 5, goalkeeper: false, ceiling: 90 };
  let v = constant(50), carry = constant(0), changes = 0;
  for (let w = 0; w < 400; w++) {
    const o = advanceWeek(a, { ...BASE, ageDays: 5500 + 7 * w, week: w }, v, carry);
    // O mesmo passo a partir do valor exato, com o resto em outra divisão, dá o mesmo total.
    for (const n of ATTRIBUTES) {
      assert.ok(Math.abs(o.carry[n]) < POINT);
      const step = (o.values[n] - v[n]) * POINT + o.carry[n] - carry[n];
      assert.ok(Number.isInteger(step) && Math.abs(step) < POINT);
      const split = advanceWeek(a, { ...BASE, ageDays: 5500 + 7 * w, week: w }, { ...v, [n]: v[n] + 1 }, { ...carry, [n]: carry[n] - POINT });
      assert.ok(Math.abs((split.values[n] - o.values[n]) * POINT + split.carry[n] - o.carry[n]) <= 1);
    }
    if (o.changed) changes++;
    ({ values: v, carry } = o);
  }
  assert.ok(changes > 50 && changes < 400, `${changes} semanas com mudança`);
});

test('limites: ninguém passa de 100 nem cai abaixo de 1, nem nos extremos', () => {
  const extreme: GrowthTraits = { maturationDays: 0, learningDays: 0, physical: 2200, technical: 2200, mental: 2200, longevity: 600 };
  for (const [start, age, w] of [[99, 5500, { intensity: 100, minutes: 180, environment: 1.5, motivation: 1.5 }], [2, 16000, { intensity: 0, minutes: 0, environment: 0.5, motivation: 0.5 }]] as const) {
    let v = constant(start), carry = constant(0);
    for (let k = 0; k < 1500; k++) {
      ({ values: v, carry } = advanceWeek({ ...extreme, seed: 3, goalkeeper: false, ceiling: 100 }, { focus: 'balanced', ...w, ageDays: age, week: k }, v, carry));
      for (const n of ATTRIBUTES) { const exact = v[n] + carry[n] / POINT; assert.ok(exact >= 1 && exact <= 100, `${n} ${exact}`); }
    }
  }
});

test('sem treino nem jogo o atleta regride; quem amadurece cedo parece melhor só no começo', (t) => {
  const idle = cohort(100, 25, { intensity: 0, minutes: 0 });
  assert.ok(mean(idle.map((x) => x.level.at(-1)! - x.level[0]!)) < 0);
  const same = (days: number, seed: number): GrowthTraits => ({ ...drawTraits(seed), maturationDays: days });
  const gap = Array.from({ length: 14 }, (_, y) => y);
  const early = Array.from({ length: 150 }, (_, i) => career(i, 25, {}, false, same(700, i))), late = Array.from({ length: 150 }, (_, i) => career(i, 25, {}, false, same(-700, i)));
  const diff = gap.map((y) => mean(early.map((x, i) => x.level[y]! - late[i]!.level[y]!)));
  t.diagnostic(`vantagem de quem amadurece cedo: ${diff[3]!.toFixed(1)} aos 15, ${diff[13]!.toFixed(1)} aos 25`);
  assert.ok(diff[3]! > 3 && diff[13]! < diff[3]! / 2);
});

test('estimativa: estreita com observação, erra às vezes e não recebe nada oculto', (t) => {
  const c = cohort(200, 30);
  const at = (age: number, weeks: number, matches: number) => c.map((x) => {
    const e = estimatePotential({ level: x.level[age - 12]!, ageDays: age * 365.25, goalkeeper: false, weeks, matches }, x.seed);
    const best = Math.max(...x.level.slice(age - 12));
    assert.ok(e.low >= 1 && e.high <= 100 && e.low < e.high && e.confidence > 0 && e.confidence < 1);
    return { ...e, width: e.high - e.low, hit: best >= e.low && best <= e.high };
  });
  const first = at(15, 0, 0), later = at(15, 100, 50);
  const hits = [first, later].map((l) => share(l.map((e) => e.hit)));
  t.diagnostic(`aos 15: faixa ${mean(first.map((e) => e.width)).toFixed(1)} e acerto ${(100 * hits[0]!).toFixed(0)}% ao chegar; ${mean(later.map((e) => e.width)).toFixed(1)} e ${(100 * hits[1]!).toFixed(0)}% depois de 100 semanas e 50 jogos`);
  assert.ok(first.every((e, i) => later[i]!.width < e.width && later[i]!.confidence > e.confidence));
  assert.ok(hits.every((h) => h > 0.6 && h < 0.97));
  assert.ok(first.some((e, i) => later[i]!.low + later[i]!.high !== e.low + e.high), 'observar também desloca a faixa');
});

test('teto: nem o melhor cuidado passa do limite de cada um, e o que muda é quanto falta para ele', (t) => {
  const best = cohort(400, 33, { intensity: 100, minutes: 180, environment: 1.5, motivation: 1.5 }), usual = cohort(400, 33);
  const missing = (c: typeof best) => c.map((x) => x.ceiling - Math.max(...x.level));
  t.diagnostic(`falta para o teto no auge: ${mean(missing(best)).toFixed(1)} com tudo no máximo, ${mean(missing(usual)).toFixed(1)} na vida comum; teto médio ${mean(best.map((x) => x.ceiling)).toFixed(1)}, maior ${Math.max(...best.map((x) => x.ceiling)).toFixed(1)}`);
  // O sorteio semanal ainda balança o inteiro de cada atributo em volta do teto.
  assert.ok(missing(best).every((m) => m > -1.5));
  // Era 3: o teto do garoto passou a ficar no máximo 4 acima do uso normal, para a faixa observada de 10 pontos ser cumprida.
  assert.ok(mean(missing(usual)) > mean(missing(best)) + 2);
  assert.deepEqual(best.map((x) => x.ceiling), usual.map((x) => x.ceiling));
  const leaps = best.flatMap((x) => x.level.slice(1).map((v, i) => v - x.level[i]!));
  assert.ok(Math.max(...leaps) < 14, `salto de ${Math.max(...leaps)} em um ano`);
});

test('teto: nunca abaixo do nível de hoje, e com a idade sobra cada vez menos', () => {
  const at = (level: number, age: number) => Array.from({ length: 300 }, (_, i) => drawCeiling({ ...drawTraits(i), seed: i, goalkeeper: false }, level, age * 365.25));
  for (const [level, age] of [[40, 14], [70, 18], [88, 24], [97, 20], [80, 34]] as const) assert.ok(at(level, age).every((c) => c >= level && c <= 100));
  const left = [14, 17, 20, 24, 29, 34].map((age) => mean(at(50, age)) - 50);
  assert.ok(left.every((x, i) => i === 0 || x < left[i - 1]!), left.join(' '));
  assert.ok(left.at(-1)! < 1);
});

test('adulto que só treina aprende menos do que o garoto que só treina', () => {
  const lost = (from: number) => { const a = cohort(200, from + 3), b = cohort(200, from + 3, { minutes: 0 }); const gain = (c: typeof a) => mean(c.map((x) => x.level[from + 3 - 12]! - x.level[from - 12]!)); return gain(b) / gain(a); };
  // Era lost(13) - 0.05: com o teto mais perto, o garoto também sente mais a falta de jogo.
  assert.ok(lost(20) < lost(13), `${lost(20)} ${lost(13)}`);
});

test('o quanto falta para o teto só sai como faixa vaga, e o observador erra', () => {
  const near = Array.from({ length: 300 }, (_, i) => roomLeft(60, 64, i));
  assert.equal(new Set(near).size > 1, true);
  assert.deepEqual([roomLeft(50, 80, 1), roomLeft(80, 70, 1)], ['wide', 'little']);
});

test('o auge do nível geral fica perto dos 26: até lá o ano comum ainda ensina, dos 29 em diante já tira', (t) => {
  const gain = (age: number) => mean(Array.from({ length: 600 }, (_, i) => {
    const me = { ...drawTraits(i), seed: i, goalkeeper: false }, start = 54 + (i % 17), a: Athlete = { ...me, ceiling: drawCeiling(me, start, age * 365.25) };
    let v = constant(start), carry = constant(0);
    for (let w = 0; w < 52; w++) ({ values: v, carry } = advanceWeek(a, { ...BASE, intensity: 50, minutes: 32, ageDays: age * 365.25 + 7 * w, week: 3000 + w }, v, carry));
    return rating(v, false) + rating(carry, false) / POINT - start;
  }));
  const by = [20, 23, 26, 29, 32].map(gain);
  t.diagnostic(`ganho no ano aos 20, 23, 26, 29 e 32: ${by.map((x) => x.toFixed(2)).join(', ')}`);
  assert.ok(by.every((x, i) => i === 0 || x < by[i - 1]!) && by[2]! > 0.1 && by[3]! < 0);
});

test('até os 22, jogar entre profissionais ensina mais do que contra garotos; depois é igual, e sem jogar não muda nada', () => {
  const year = (age: number, minutes: number, senior: boolean) => mean(Array.from({ length: 300 }, (_, i) => {
    const me = { ...drawTraits(i), seed: i, goalkeeper: false }, a: Athlete = { ...me, ceiling: drawCeiling(me, 52, age * 365.25) };
    let v = constant(52), carry = constant(0);
    for (let w = 0; w < 52; w++) ({ values: v, carry } = advanceWeek(a, { ...BASE, minutes, senior, ageDays: age * 365.25 + 7 * w, week: 3000 + w }, v, carry));
    return rating(v, false) + rating(carry, false) / POINT;
  }));
  assert.ok(year(18, 60, true) > year(18, 60, false) + 0.1);
  assert.equal(year(23, 60, true), year(23, 60, false));
  assert.equal(year(18, 0, true), year(18, 0, false));
});

test('o foco escolhido muda o desenho em três meses, sem mudar o nível geral; veterano forte no físico cai menos', () => {
  const run = (age: number, focus: Focus, weeks: number) => {
    const me = { seed: 77, goalkeeper: false, ...drawTraits(77) };
    let values = constant(60), carry = constant(0);
    const a = { ...me, ceiling: drawCeiling(me, 60, age * 365.25) };
    for (let w = 0; w < weeks; w++) ({ values, carry } = advanceWeek(a, { ageDays: age * 365.25 + 7 * w, week: 3000 + w, focus, intensity: 70, minutes: 90, environment: 1, motivation: 1 }, values, carry, 0));
    const at = (n: 'pace' | 'passing') => values[n] + carry[n] / POINT;
    return { physical: at('pace'), technical: at('passing'), level: rating(values, false) + rating(carry, false) / POINT };
  };
  const balanced = run(26, 'balanced', 13), physical = run(26, 'physical', 13), technical = run(26, 'technical', 13);
  assert.ok(physical.physical - balanced.physical > 0.8 && technical.technical - balanced.technical > 0.8);
  assert.ok(Math.abs(physical.level - balanced.level) < 0.05 && Math.abs(technical.level - balanced.level) < 0.05);
  assert.ok(run(34, 'physical', 52).physical - run(34, 'balanced', 52).physical > 2);
});

test('foco em goleiro puxa o fundamento e tira do resto sem mudar o nível; jogador de linha não muda de desenho', () => {
  const run = (goalkeeper: boolean, focus: Focus) => {
    const me = { seed: 9, goalkeeper, ...drawTraits(9) };
    let values = { ...constant(50), goalkeeping: goalkeeper ? 62 : 10 }, carry = constant(0);
    const a = { ...me, ceiling: drawCeiling(me, 56, 26 * 365.25) };
    for (let w = 0; w < 13; w++) ({ values, carry } = advanceWeek(a, { ageDays: 26 * 365.25 + 7 * w, week: 3000 + w, focus, intensity: 70, minutes: 90, environment: 1, motivation: 1 }, values, carry, 0));
    const at = (n: Attribute) => values[n] + carry[n] / POINT;
    return { keeping: at('goalkeeping'), positioning: at('positioning'), level: rating(values, goalkeeper) + rating(carry, goalkeeper) / POINT };
  };
  const balanced = run(true, 'balanced'), trained = run(true, 'goalkeeping');
  assert.ok(trained.keeping - balanced.keeping > 1 && trained.positioning < balanced.positioning - 0.8);
  assert.ok(Math.abs(trained.level - balanced.level) < 0.4);
});
