import test from 'node:test';
import assert from 'node:assert/strict';
import { BOARD, checkpoint, consequenceOf, goalPosition } from '../src/modules/executives/board-goals.ts';

test('meta da diretoria: o clube mais forte tem a meta mais dura, e nunca sai da divisão', () => {
  assert.equal(goalPosition(1, 20), 1);
  assert.equal(goalPosition(10, 20), 9);
  assert.equal(goalPosition(20, 20), 18);
  for (let size = 1; size <= 30; size++) for (let rank = 1; rank <= size; rank++) {
    const g = goalPosition(rank, size);
    assert.ok(g >= 1 && g <= size, `${rank}/${size} -> ${g}`);
  }
  assert.throws(() => goalPosition(0, 20), RangeError);
  assert.throws(() => goalPosition(21, 20), RangeError);
});

test('cobrança: no meio há folga; no fim a meta é dura', () => {
  assert.equal(checkpoint('mid', 11, 9), 'ontrack');
  assert.equal(checkpoint('mid', 12, 9), 'behind');
  assert.equal(checkpoint('end', 9, 9), 'met');
  assert.equal(checkpoint('end', 10, 9), 'missed');
});

test('consequência: confiança sobe ou cai, verba corta só quando falha, ultimato só com confiança zerada', () => {
  assert.deepEqual(consequenceOf('met', BOARD.confidenceStart), { confidence: BOARD.confidenceStart + BOARD.hitGain, budgetCut: 0, ultimatum: false });
  assert.deepEqual(consequenceOf('missed', 50), { confidence: 30, budgetCut: BOARD.budgetCut, ultimatum: false });
  assert.deepEqual(consequenceOf('missed', 10), { confidence: 0, budgetCut: BOARD.budgetCut, ultimatum: true });
  assert.equal(consequenceOf('met', 100).confidence, 100);
});
