import test from 'node:test';
import assert from 'node:assert/strict';
import { BOARD, sponsorFactorOf } from '../src/modules/board/rules.ts';

test('verba da diretoria: só o ultimato corta o patrocínio; aviso e ok não mudam nada', () => {
  assert.equal(sponsorFactorOf('ultimatum'), BOARD.ultimatumSponsor);
  assert.equal(sponsorFactorOf('warning'), 1);
  assert.equal(sponsorFactorOf('ok'), 1);
  assert.equal(sponsorFactorOf(null), 1);
  assert.ok(BOARD.ultimatumSponsor < 1 && BOARD.ultimatumSponsor >= 0.9);
});
