import test from 'node:test';
import assert from 'node:assert/strict';
import { payrollOver } from '../src/app/game.ts';

test('aviso de folha: quanto passa por mês e quantos meses o caixa cobre', () => {
  const means = { cash: '1000', payroll: '900', limit: '1000' };
  assert.equal(payrollOver(means, '100'), null, 'cabe justo');
  assert.deepEqual(payrollOver(means, '300'), { excess: '200', months: 5 });
  assert.deepEqual(payrollOver(means, '300', '0', '700'), { excess: '200', months: 1 }, 'o preço sai do caixa antes');
  assert.equal(payrollOver(means, '150', '100'), null, 'renovação troca o salário, não soma');
  assert.deepEqual(payrollOver({ cash: null, payroll: null, limit: '0' }, '1'), { excess: '1', months: 0 });
});
