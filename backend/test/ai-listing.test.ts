import { test } from 'node:test';
import assert from 'node:assert/strict';
import { aiListingReason, AI_LISTING } from '../src/app/world/ai-listing.ts';

const star = { level: 80, seasonAge: 26, position: 'ST' as const };
const base = { games: 20, minutes: 1500, rank: 1, tierLevel: 75, reputation: 40 };

test('ambição: craque bem acima do clube e dos melhores do elenco entra, e com um clube grande não', () => {
  assert.equal(aiListingReason(star, base), 'ambition');
  assert.equal(aiListingReason(star, { ...base, reputation: 85 }), null);
  assert.equal(aiListingReason(star, { ...base, tierLevel: 85 }), null);
  assert.equal(aiListingReason(star, { ...base, tierLevel: null }), null);
});

test('ambição: fora do auge ou fora dos melhores não entra', () => {
  assert.equal(aiListingReason({ ...star, seasonAge: 34 }, base), null);
  assert.equal(aiListingReason(star, { ...base, rank: AI_LISTING.topRank + 1 }), null);
  assert.equal(aiListingReason({ level: 70, seasonAge: 26, position: 'ST' }, base), null);
});

test('pouco jogo: melhor do elenco com jogo cheio e poucos minutos entra; titular não', () => {
  const few = { ...base, reputation: 85, games: AI_LISTING.minGames, minutes: AI_LISTING.minutes - 1 };
  const mid = { level: 70, seasonAge: 24, position: 'CM' as const };
  assert.equal(aiListingReason(mid, few), 'minutes');
  assert.equal(aiListingReason(mid, { ...few, minutes: AI_LISTING.minutes }), null);
  assert.equal(aiListingReason(mid, { ...few, games: AI_LISTING.minGames - 1 }), null);
  assert.equal(aiListingReason(mid, { ...few, rank: AI_LISTING.topRank + 1 }), null);
  // Titular que só perdeu um ou dois jogos por lesão: os minutos dele passam do limite, não entra.
  assert.equal(aiListingReason(mid, { ...few, minutes: 1200 }), null);
});
