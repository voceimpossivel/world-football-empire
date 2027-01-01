import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EXEC, draftOf, effectsOf, publicView, qualityOf, releaseFee, salaryFrom, signingFee, stepEvaluations, unitOf, willAccept, type Evaluations } from '../src/modules/executives/rules.ts';

// Referência de receita só para medir: faixas de teste, não são produto.
const REF_TEST = [76_000, 15_500, 3_000, 800];
const salaryOf = (tier: number, ev: Evaluations): number => salaryFrom(REF_TEST[tier - 1] ?? 800, ev);


const flat = (v: number): Evaluations => ({ finance: v, negotiation: v, youth: v, fans: v });

test('o sorteio vem do nome e da semente, não de ids', () => {
  assert.equal(unitOf('x'), unitOf('x'));
  assert.notEqual(unitOf('x'), unitOf('y'));
  assert.deepEqual(draftOf('seed', 'president', 'Ana Silva', 60), draftOf('seed', 'president', 'Ana Silva', 60));
  assert.notDeepEqual(draftOf('seed', 'president', 'Ana Silva', 60).ev, draftOf('seed', 'director', 'Ana Silva', 60).ev);
});

test('as notas são sorteadas à parte: um mesmo dirigente pode ser bom em finanças e fraco em base', () => {
  let spread = 0;
  for (let i = 0; i < 200; i++) {
    const { ev } = draftOf('seed', 'director', `Nome ${i}`, 57);
    const values = Object.values(ev);
    if (Math.max(...values) - Math.min(...values) >= 10) spread++;
    assert.ok(values.every((v) => v >= 25 && v <= 90), 'entre 25 e 90');
  }
  assert.ok(spread >= 150, `quase todos têm notas diferentes (${spread} de 200)`);
});

test('a maioria das notas fica entre 40 e 70, e 80 ou mais é raro', () => {
  const values: number[] = [];
  for (let i = 0; i < 1000; i++) values.push(...Object.values(draftOf('seed', 'president', `P${i}`, 57).ev));
  const share = (f: (v: number) => boolean) => values.filter(f).length / values.length;
  assert.ok(share((v) => v >= 40 && v <= 70) > 0.8);
  assert.ok(share((v) => v >= 80) < 0.05);
});

test('a resposta da API nunca traz os traços escondidos', () => {
  const d = draftOf('seed', 'director', 'Bia Costa', 55);
  const view = publicView({ name: 'Bia Costa', traits: d.traits, evaluations: d.ev });
  assert.equal('traits' in view, false);
  assert.equal(JSON.stringify(view).includes('honesty'), false);
  assert.equal(JSON.stringify(view).includes('competence'), false);
});

test('dirigente bom custa mais, e a faixa da divisão pesa', () => {
  assert.ok(salaryOf(2, flat(85)) > salaryOf(2, flat(35)) * 2.5, 'bom custa pelo menos 2,5 vezes o fraco');
  assert.ok(salaryOf(1, flat(60)) > salaryOf(4, flat(60)));
  assert.ok(salaryOf(2, flat(90)) / salaryOf(2, flat(57)) > 1.5);
});

test('candidato forte recusa clube pequeno', () => {
  assert.equal(willAccept(4, flat(75)), false);
  assert.equal(willAccept(1, flat(75)), true);
  assert.equal(willAccept(4, flat(40)), true);
});

test('efeitos reais ficam dentro dos limites: patrocínio 5%, compra 3%, base 3%, público 2%', () => {
  const worst = effectsOf(flat(0)), best = effectsOf(flat(100));
  assert.ok(Math.abs(best.sponsor - 1) <= EXEC.cap.sponsor + 1e-9);
  assert.ok(Math.abs(worst.buy - 1) <= EXEC.cap.buy + 1e-9);
  assert.ok(Math.abs(best.growth - 1) <= EXEC.cap.growth + 1e-9);
  assert.ok(Math.abs(best.attendance - 1) <= EXEC.cap.attendance + 1e-9);
  assert.ok(best.growth > 1 && worst.growth < 1);
  assert.deepEqual(effectsOf(flat(50)), { sponsor: 1, buy: 1, growth: 1, attendance: 1 });
});

test('bônus de assinatura e multa seguem a regra', () => {
  assert.equal(signingFee(1000), 500);
  assert.equal(releaseFee(1200, 12), 600);
  assert.equal(releaseFee(1200, 0), 0);
});

test('avaliações mudam só por fatos, sem puxar para um alvo', () => {
  const ev = stepEvaluations({ finance: 30, negotiation: 80, youth: 50, fans: 50 }, { finance: 4, fans: -200 });
  assert.deepEqual(ev, { finance: 34, negotiation: 80, youth: 50, fans: 0 });
  assert.ok(qualityOf(ev) > 0);
});
