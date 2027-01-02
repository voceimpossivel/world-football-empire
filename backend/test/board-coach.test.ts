import test from 'node:test';
import assert from 'node:assert/strict';
import { BOARD, coachJudge } from '../src/modules/board/rules.ts';

test('treinador da IA: aviso, depois ultimato, e demissão só com confiança abaixo de 25 e ultimato já dado', () => {
  assert.equal(coachJudge('ok', 20, false), 'warning');
  assert.equal(coachJudge('warning', 20, false), 'ultimatum');
  assert.equal(coachJudge('ultimatum', BOARD.fired - 1, false), 'dismissed');
  assert.equal(coachJudge('ultimatum', BOARD.fired, false), 'ultimatum', 'entre 25 e 30 segue o ultimato');
  assert.equal(coachJudge('ultimatum', 20, true), 'ok', 'começo de trabalho ou de temporada protege');
  assert.equal(coachJudge('warning', 50, false), 'ok', 'confiança calma encerra a cobrança');
});
