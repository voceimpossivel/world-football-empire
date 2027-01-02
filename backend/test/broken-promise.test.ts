import test from 'node:test';
import assert from 'node:assert/strict';
import { lastYear, merit, type LastYearFacts } from '../src/app/world/ambition.ts';

// Um atleta de 26 anos, bom, no último ano. Sem promessa quebrada ele está calmo; com a vaga prometida quebrada, cobra e já pode sair.
const base: LastYearFacts = { seasonAge: 26, level: 70, reputation: merit(70), rank: 8, share: .8, wageRatio: 1, morale: 0, calm: .5, campaign: { title: false, falling: false, continental: false } };

test('promessa de vaga quebrada vira o motivo "promise" no último ano', () => {
  const calm = lastYear({ ...base, placeBroken: false }, true);
  assert.equal(calm.state, 'calm');
  const broken = lastYear({ ...base, placeBroken: true, share: .2 }, true);
  assert.ok(broken.gripes.includes('promise'), 'a quebra entra como motivo');
  assert.notEqual(broken.state, 'calm', 'quem cobra não fica calmo na janela');
});

test('promessa de reforço quebrada continua valendo como motivo', () => {
  const r = lastYear({ ...base, reinforcement: 'broken', share: .2 }, true);
  assert.ok(r.gripes.includes('promise'));
  assert.notEqual(r.state, 'calm');
});

import { placeVerdict } from '../src/modules/squad/place.ts';

test('vaga prometida: quebra no fim do prazo, ou antes quando já não dá para chegar à metade', () => {
  // No meio do prazo, com jogos de sobra para chegar à metade: continua em curso.
  assert.equal(placeVerdict({ games: 2, starts: 0, remaining: 5, ended: false }), 'waiting');
  // Dois jogos sem titularidade e só um restante: metade de 3 jogos é 1,5 e ele não tem como chegar lá.
  assert.equal(placeVerdict({ games: 2, starts: 0, remaining: 1, ended: false }), 'broken');
  // No fim: cumpriu se foi titular em pelo menos metade dos jogos.
  assert.equal(placeVerdict({ games: 4, starts: 2, remaining: 0, ended: true }), 'kept');
  assert.equal(placeVerdict({ games: 4, starts: 1, remaining: 0, ended: true }), 'broken');
  assert.equal(placeVerdict({ games: 0, starts: 0, remaining: 0, ended: true }), 'broken');
});
