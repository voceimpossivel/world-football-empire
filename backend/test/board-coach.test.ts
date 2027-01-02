import test from 'node:test';
import assert from 'node:assert/strict';
import { BOARD, coachJudge } from '../src/modules/board/rules.ts';

test('treinador da IA: aviso, depois ultimato, e demissão só com confiança abaixo da linha e ultimato já dado', () => {
  assert.equal(coachJudge('ok', 20, false), 'warning');
  assert.equal(coachJudge('warning', 20, false), 'ultimatum');
  assert.equal(coachJudge('ultimatum', BOARD.coachFired - 1, false), 'dismissed');
  assert.equal(coachJudge('ultimatum', BOARD.coachFired, false), 'ultimatum');
  assert.equal(coachJudge('ultimatum', 20, true), 'ok', 'proteção de começo protege');
  assert.equal(coachJudge('warning', 50, false), 'ok', 'confiança calma encerra a cobrança');
  assert.equal(coachJudge('dismissed', 35, false), 'ok', 'entre a linha de aviso e a calma, o veredito já dado não vira demissão');
});
