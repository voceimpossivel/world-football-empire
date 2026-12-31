import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

test('apelido automático: a regra da tela é a do servidor', () => {
  const server = readFileSync(new URL('../../backend/src/modules/identity/service.ts', import.meta.url), 'utf8');
  assert.match(server, /`treinador-\$\{randomBytes\(5\)\.toString\('hex'\)\}`/);
  const screen = readFileSync(new URL('../src/app/nickname.tsx', import.meta.url), 'utf8');
  assert.match(screen, /\/\^treinador-\[0-9a-f\]\{10\}\$\/i/);
});
