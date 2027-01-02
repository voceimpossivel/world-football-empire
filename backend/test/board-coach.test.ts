import test from 'node:test';
import assert from 'node:assert/strict';
import { BOARD, coachJudge, coachRoll } from '../src/modules/board/rules.ts';

test('sorteio do treinador da IA é determinístico e cai em [0, 1)', () => {
  assert.equal(coachRoll('coach|u|c|2027-01-31'), coachRoll('coach|u|c|2027-01-31'));
  for (const k of ['a', 'b', 'c', 'coach|1|2|2027-05-31']) { const r = coachRoll(k); assert.ok(r >= 0 && r < 1); }
});

test('treinador da IA: aviso, sorteio mensal com a chance do estágio, e sem sorteio acima da linha de calma', () => {
  assert.equal(coachJudge('ok', 20, false, 0.99, 0, false), 'warning', 'primeiro mês: só aviso');
  assert.equal(coachJudge('warning', 20, false, 0.05, 0, false), 'dismissed', 'sorteio abaixo de 10% demite em aviso');
  assert.equal(coachJudge('warning', 20, false, 0.5, 0, false), 'ultimatum', 'sorteio alto vira ultimato');
  assert.equal(coachJudge('ultimatum', 20, false, 0.25, 0, false), 'dismissed', 'em ultimato a chance é 30%');
  assert.equal(coachJudge('ultimatum', 20, false, 0.35, 0, false), 'ultimatum');
  assert.equal(coachJudge('ultimatum', 20, true, 0.0, 0, false), 'ok', 'proteção de contratação recente não sorteia');
  assert.equal(coachJudge('warning', 50, false, 0.0, 0, false), 'ok', 'confiança calma encerra a cobrança');
  assert.equal(coachJudge('warning', 35, false, 0.0, 0, false), 'warning', 'entre aviso e calma não demite sem sorteio');
});

test('chance cresce com a distância da meta (com teto) e com cinco jogos sem vencer', () => {
  const chance = (distance: number, noWin: boolean) => {
    let lo = 0, hi = 1;
    for (let i = 0; i < 40; i++) { const mid = (lo + hi) / 2; if (coachJudge('warning', 20, false, mid, distance, noWin) === 'dismissed') lo = mid; else hi = mid; }
    return lo;
  };
  assert.ok(Math.abs(chance(0, false) - BOARD.coachWarnChance) < 1e-6);
  assert.ok(chance(5, false) > chance(0, false));
  assert.ok(Math.abs(chance(100, false) - (BOARD.coachWarnChance + BOARD.coachDistanceCap)) < 1e-6, 'teto da distância');
  assert.ok(Math.abs(chance(0, true) - (BOARD.coachWarnChance + BOARD.coachNoWinBonus)) < 1e-6);
});
