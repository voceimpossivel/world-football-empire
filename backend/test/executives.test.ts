import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EXEC, effectsOf, publicView, releaseFee, salaryOf, signingFee, startEvaluations, traitsOf, unitOf } from '../src/modules/executives/rules.ts';

test('o sorteio vem do nome e da semente, não de ids', () => {
  assert.equal(unitOf('x'), unitOf('x'));
  assert.notEqual(unitOf('x'), unitOf('y'));
  assert.deepEqual(traitsOf('seed', 'president', 'Ana Silva'), traitsOf('seed', 'president', 'Ana Silva'));
  assert.notDeepEqual(traitsOf('seed', 'president', 'Ana Silva'), traitsOf('seed', 'director', 'Ana Silva'));
});

test('a resposta da API nunca traz os traços escondidos', () => {
  const t = traitsOf('seed', 'director', 'Bia Costa');
  const view = publicView({ name: 'Bia Costa', traits: t, evaluations: startEvaluations(t) });
  assert.equal('traits' in view, false);
  assert.equal(JSON.stringify(view).includes('honesty'), false);
  assert.equal(JSON.stringify(view).includes('competence'), false);
  assert.deepEqual(Object.keys(view.evaluations).sort(), ['fans', 'finance', 'negotiation', 'youth']);
});

test('dirigente bom custa mais: salário sobe com competência e com avaliações', () => {
  const low = { honesty: 50, competence: 20, ambition: 50 }, high = { honesty: 50, competence: 90, ambition: 50 };
  const evLow = { finance: 30, negotiation: 30, youth: 30, fans: 30 }, evHigh = { finance: 90, negotiation: 90, youth: 90, fans: 90 };
  assert.ok(salaryOf(2, high, evLow) > salaryOf(2, low, evLow));
  assert.ok(salaryOf(2, low, evHigh) > salaryOf(2, low, evLow));
  assert.ok(salaryOf(1, low, evLow) > salaryOf(4, low, evLow));
});

test('efeito real fica entre -4% e +4%: entre o pior e o melhor, 8%', () => {
  const worst = effectsOf({ finance: 0, negotiation: 100, youth: 0, fans: 0 });
  const best = effectsOf({ finance: 100, negotiation: 0, youth: 100, fans: 100 });
  assert.ok(Math.abs(best.sponsor - 1) <= EXEC.effectCap + 1e-9);
  assert.ok(Math.abs(worst.buy - 1) <= EXEC.effectCap + 1e-9);
  assert.ok(Math.abs(best.sponsor - worst.sponsor) <= 2 * EXEC.effectCap + 1e-9);
  assert.ok(best.scouting > 1 && worst.scouting < 1);
});

test('bônus de assinatura e multa seguem a regra', () => {
  assert.equal(signingFee(1000), 500);
  assert.equal(releaseFee(1200, 12), 600);
  assert.equal(releaseFee(1200, 0), 0);
});

test('começo: avaliações perto da competência e torcida em 50', () => {
  const ev = startEvaluations({ honesty: 50, competence: 90, ambition: 50 });
  assert.equal(ev.fans, 50);
  assert.ok(ev.finance > 50);
});
