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
