import test from 'node:test';
import assert from 'node:assert/strict';
import { conditionCost, preparation, type DayPlan } from '../src/modules/academy/contract.ts';
import { nextFatigue, trainingLoad } from '../src/modules/academy/condition.ts';
import { baseRisk } from '../src/modules/medical/risk.ts';

const week = (intensity: number, focus: DayPlan['focus'] = 'balanced'): DayPlan[] => Array.from({ length: 7 }, () => ({ focus, intensity }));

test('intensidade: até 50 nada muda, acima custa mais condição e risco e dá fôlego; tático dá cabeça', () => {
  // O clube do computador treina em 50 e equilibrado: o mundo fica como estava.
  assert.deepEqual([trainingLoad(0), trainingLoad(30), trainingLoad(50), trainingLoad(80), trainingLoad(100)], [0, 90, 150, 420, 600]);
  assert.deepEqual([preparation(week(50)), preparation([]), conditionCost(week(50))], [{ body: 0, head: 0 }, { body: 0, head: 0 }, 0]);
  assert.deepEqual([preparation(week(80)).body, preparation(week(100)).body, preparation(week(30)).body, preparation(week(0)).body], [.03, .03, -.02, -.03]);
  assert.deepEqual([preparation(week(50, 'tactical')).head, preparation([...week(50, 'tactical').slice(0, 1), ...week(50).slice(1)]).head], [.03, .004]);
  assert.ok(conditionCost(week(80)) > .03 && conditionCost(week(30)) < 0);
  assert.ok(nextFatigue(0, 0, 80, 42) > nextFatigue(0, 0, 50, 42) && nextFatigue(0, 90, 80, 42) === nextFatigue(0, 90, 30, 42));
  const risk = (intensity: number) => baseRisk({ minutes: 0, intensity, fatigue: 0, ageDays: 26 * 365 });
  assert.ok(Math.abs(risk(30) / risk(50) - .72) < 1e-9 && Math.abs(risk(80) / risk(50) - 1.54) < 1e-9);
});
