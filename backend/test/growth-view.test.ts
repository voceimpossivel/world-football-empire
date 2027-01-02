import { test } from 'node:test';
import assert from 'node:assert/strict';
import { growthView } from '../src/app/reads.ts';

test('ritmo: sem observação ou sem nível visível é desconhecido, com auge da posição', () => {
  assert.deepEqual(growthView({ age: 18, position: 'MF' }, null, null), { pace: 'unknown', paceSpread: null, peakFrom: 28, peakTo: 30 });
  assert.equal(growthView({ age: 18, position: 'GK' }, 40, { low: 60, high: 70 }).pace, 'normal');
  assert.deepEqual(growthView({ age: 18, position: 'GK' }, 60, { low: 60, high: 70 }).peakFrom, 29);
});

test('ritmo: acima da idade é prodígio, abaixo é tardio, e a incerteza é metade da faixa', () => {
  const prodigy = growthView({ age: 18, position: 'MF' }, 75, { low: 70, high: 80 });
  assert.equal(prodigy.pace, 'prodigy');
  assert.equal(prodigy.paceSpread, 5);
  assert.equal(growthView({ age: 18, position: 'MF' }, 20, { low: 70, high: 80 }).pace, 'late');
});

test('nível em faixa: a faixa contém o nível e estreita a cada período', async () => {
  const { levelBand } = await import('../src/modules/academy/watch.ts');
  for (const spot of [0, .5, .99]) {
    const one = levelBand(60, 1, spot), twelve = levelBand(60, 12, spot);
    assert.ok(one.low <= 60 && 60 <= one.high, 'a faixa do primeiro período cobre o nível');
    assert.ok(twelve.high - twelve.low <= 10, 'depois de um ano, no máximo 10 pontos');
    assert.ok(twelve.high - twelve.low < one.high - one.low, 'estreita com a observação');
  }
});
