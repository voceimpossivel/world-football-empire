import test from 'node:test';
import assert from 'node:assert/strict';
import { tapLabel } from '../src/match3d/tapLabel.ts';

test('rótulo do toque: só o nome quando tudo é zero', () => {
  assert.equal(tapLabel('Jogador 9-0', 0, 0, 0), 'Jogador 9-0');
});

test('rótulo do toque: nome com gol', () => {
  assert.equal(tapLabel('Jogador 9-0', 2, 0, 0), 'Jogador 9-0 · ⚽ 2');
});

test('rótulo do toque: nome com amarelo', () => {
  assert.equal(tapLabel('Jogador 9-0', 0, 1, 0), 'Jogador 9-0 · 🟨 1');
});

test('rótulo do toque: nome com gol e vermelho', () => {
  assert.equal(tapLabel('Jogador 9-0', 1, 0, 1), 'Jogador 9-0 · ⚽ 1 · 🟥 1');
});
