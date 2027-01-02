import test from 'node:test';
import assert from 'node:assert/strict';
import { personOf, sexOf } from '../src/modules/executives/rules.ts';

// O sexo sai do mesmo sorteio que escolhe a lista do primeiro nome: nome feminino nunca sai com 'm'.
test('sexo do dirigente bate com o primeiro nome, em três mil nomes', () => {
  const wrong: string[] = [];
  for (let i = 0; i < 3000; i++) { const p = personOf('universo-teste', `person|${i}`); if (sexOf(p.name) !== p.sex) wrong.push(p.name); }
  assert.deepEqual(wrong.slice(0, 5), []);
});
