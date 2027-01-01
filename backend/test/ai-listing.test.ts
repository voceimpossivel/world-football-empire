import { test } from 'node:test';
import assert from 'node:assert/strict';
import { aiListingReason, AI_LISTING } from '../src/app/world/ai-listing.ts';

const star = { level: 80, seasonAge: 26, position: 'FW' as const };
const base = { games: 20, starts: 15, rank: 1, meanLevel: 60, reputation: 40 };

test('ambição: craque bem acima do clube e dos melhores do elenco entra, um clube grande não', () => {
  assert.equal(aiListingReason(star, base), 'ambition');
  assert.equal(aiListingReason(star, { ...base, reputation: 85 }), null);
});

test('ambição: fora do auge ou fora dos melhores não entra', () => {
  assert.equal(aiListingReason({ ...star, seasonAge: 34 }, base), null);
  assert.equal(aiListingReason(star, { ...base, rank: AI_LISTING.topRank + 1 }), null);
  assert.equal(aiListingReason({ level: 62, seasonAge: 26, position: 'FW' }, { ...base, meanLevel: 60 }), null);
});

test('pouco jogo: melhor do elenco que começou pouco num período cheio entra', () => {
  const f = { ...base, reputation: 85, games: AI_LISTING.minGames, starts: AI_LISTING.starts };
  assert.equal(aiListingReason({ level: 70, seasonAge: 24, position: 'MF' }, f), 'minutes');
  assert.equal(aiListingReason({ level: 70, seasonAge: 24, position: 'MF' }, { ...f, starts: AI_LISTING.starts + 1 }), null);
  assert.equal(aiListingReason({ level: 70, seasonAge: 24, position: 'MF' }, { ...f, games: AI_LISTING.minGames - 1 }), null);
  assert.equal(aiListingReason({ level: 70, seasonAge: 24, position: 'MF' }, { ...f, rank: AI_LISTING.topRank + 1 }), null);
});
