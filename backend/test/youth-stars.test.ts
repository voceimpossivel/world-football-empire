import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rookieLevel, TAIL, PRODIGY, GENIUS } from '../src/app/world/season-plan.ts';
import { drawCeiling, drawTraits } from '../src/modules/academy/growth.ts';

// Teste enxuto: faixas largas numa semente pequena (4.000 garotos). A medida completa, com três sementes, fica em bench/_safra.ts.
test('estrelas: existe gente de 85+, ninguém passa de 99 e a cauda é a configurada', () => {
  assert.equal(TAIL.chance, .003);
  assert.equal(TAIL.from, 15);
  assert.equal(TAIL.extra, 10);
  assert.equal(GENIUS.chance, 1 / 20000);
  let over85 = 0, top = 0;
  for (let i = 0; i < 4000; i++) {
    const aim = 45 + 30 * ((i * 0.618) % 1);
    const me: any = { seed: 1000 + i, goalkeeper: false, ...drawTraits(1000 + i) };
    const level = rookieLevel(aim, 15) + 5.5 * Math.sin(i) + (i % 7 === 0 ? PRODIGY.from : 0) + (i % 250 === 0 ? TAIL.from : 0);
    const ceiling = drawCeiling(me, level, 15 * 365.25);
    if (ceiling >= 85) over85++;
    top = Math.max(top, ceiling);
  }
  assert.ok(over85 > 0, 'deve existir ao menos um jovem com teto 85+');
  assert.ok(top <= 99, `ninguém acima de 99, máximo ${top}`);
});
