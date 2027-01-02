import test from 'node:test';
import assert from 'node:assert/strict';
import { shirtOf } from '../src/match3d/shirt.ts';

test('disco e camisa usam o mesmo número, e o goleiro da escalação vira 1', () => {
  for (let i = 0; i < 22; i++) assert.equal(shirtOf(i), i + 1);
  assert.equal(shirtOf(0), 1);
});
