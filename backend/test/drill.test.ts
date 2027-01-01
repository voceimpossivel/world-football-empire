import test from 'node:test';
import assert from 'node:assert/strict';
import { advanceWeek, setPieceGain, rating, type Athlete, type Week } from '../src/modules/academy/growth.ts';
import { coachDrill, drillsFor, DRILL, setPieceValue } from '../src/modules/academy/drill.ts';
import { ATTRIBUTES, type AttributeValues } from '../src/modules/players/attributes.ts';

const athlete: Athlete = { seed: 7, goalkeeper: false, ceiling: 70, maturationDays: 0, learningDays: 0, physical: 1000, technical: 1000, mental: 1000, longevity: 1000 };
const flat = (n: number): AttributeValues => Object.fromEntries(ATTRIBUTES.map((a) => [a, n])) as AttributeValues;
/** Um ano de treino, sem sorteio. */
function year(w: Partial<Week>, years = 24): AttributeValues {
  let values = flat(60), carry = flat(0);
  for (let i = 0; i < 52; i++) ({ values, carry } = advanceWeek(athlete, { ageDays: Math.round(years * 365.25) + 7 * i, week: i, focus: 'balanced', intensity: 50, minutes: 45, environment: 1, motivation: 1, ...w }, values, carry, 0));
  return Object.fromEntries(ATTRIBUTES.map((a) => [a, values[a] + carry[a] / 1_000_000])) as AttributeValues;
}

test('treinar um atributo faz ele subir e os outros cederem, sem mudar o nível geral', () => {
  const base = year({}), drilled = year({ drill: 'finishing' });
  assert.ok(drilled.finishing - base.finishing > 4, `${drilled.finishing - base.finishing}`);
  for (const a of ['pace', 'passing', 'tackling'] as const) assert.ok(drilled[a] < base[a] - .3, a);
  assert.ok(Math.abs(rating(drilled, false) - rating(base, false)) < .6, `${rating(drilled, false)} ${rating(base, false)}`);
  // Forte rende mais; aos 33 rende menos que aos 24.
  assert.ok(year({ drill: 'finishing', intensity: 80 }).finishing > drilled.finishing + 1);
  assert.ok(year({ drill: 'finishing' }, 33).finishing - year({}, 33).finishing < drilled.finishing - base.finishing);
});

test('falta e pênalti: somam à parte, até um teto, e custam um pouco dos atributos', () => {
  const base = year({}), drilled = year({ drill: 'penalty' });
  assert.ok(ATTRIBUTES.filter((a) => a !== 'goalkeeping').every((a) => drilled[a] < base[a]));
  assert.equal(setPieceValue('penalty', flat(60), 0), 60);
  let bonus = 0;
  for (let i = 0; i < 52; i++) bonus += setPieceGain(24 * 365, 50, bonus);
  assert.ok(bonus > 5_000_000 && bonus < DRILL.cap * 1_000_000, `${bonus}`);
  for (let i = 0; i < 520; i++) bonus += setPieceGain(24 * 365, 100, bonus);
  assert.ok(bonus <= DRILL.cap * 1_000_000 + 1);
});

test('cada posição tem os treinos que servem e o computador escolhe o ponto fraco', () => {
  assert.ok(!drillsFor(false).includes('goalkeeping') && drillsFor(false).includes('freeKick'));
  assert.ok(drillsFor(true).includes('goalkeeping') && !drillsFor(true).includes('penalty'));
  assert.equal(coachDrill('ST', { ...flat(60), composure: 40 }), 'composure');
  assert.equal(coachDrill('CB', { ...flat(60), positioning: 40 }), 'positioning');
});
