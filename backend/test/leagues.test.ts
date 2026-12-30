import assert from 'node:assert/strict';
import { test } from 'node:test';
import { EXTRA_LEAGUES, parseLeagues } from '../src/app/universe/leagues.ts';
import { realUniverse } from '../src/app/universe/real.ts';

const base = realUniverse(7), all = realUniverse(7, 'all');
const namesOf = (p: typeof base): string[] => [...p.leagues.map((x) => ({ ...x, category: x.category as string })), ...(p.cups ?? []).map((x) => ({ ...x, category: 'copa' }))].map((x) => `${p.countries[x.country]!.code} ${x.name} ${x.category}`);

test('a escolha de ligas na linha de comando: padrão, todas ou siglas, e erro que diz as que existem', () => {
  assert.deepEqual([parseLeagues('padrao'), parseLeagues('todas'), parseLeagues('jpn, BEL,jpn')], [[], 'all', ['JPN', 'BEL']]);
  assert.throws(() => parseLeagues('JPN,XXX'), /desconhecidas: XXX.*BEL/);
  assert.throws(() => parseLeagues(' , '), /Use padrao/);
});

test('o padrão não muda; com todas entram só ligas e copas a mais, e nenhum clube do padrão sai', () => {
  assert.deepEqual([base.clubs.length, base.leagues.length, all.clubs.length, all.leagues.length], [1349, 72, 1870, 103]);
  const more = new Set(namesOf(all));
  assert.deepEqual(namesOf(base).filter((n) => !more.has(n)), []);
  assert.deepEqual([...new Set(namesOf(all).filter((n) => !namesOf(base).includes(n)).map((n) => n.slice(0, 3)))].sort(), EXTRA_LEAGUES);
  const has = new Set(all.clubs.map((c) => `${all.countries[c.country]!.code} ${c.city} ${c.shortName}`));
  assert.deepEqual(base.clubs.map((c) => `${base.countries[c.country]!.code} ${c.city} ${c.shortName}`).filter((c) => !has.has(c)), []);
});

test('cada sigla sozinha traz o país dela e mais nada', () => {
  const known = new Set(namesOf(base));
  for (const code of EXTRA_LEAGUES) assert.deepEqual([...new Set(namesOf(realUniverse(7, [code])).filter((n) => !known.has(n)).map((n) => n.slice(0, 3)))], [code]);
});

test('nenhum país entra duas vezes, mesmo com liga escolhida e seleção de fora', () => {
  for (const leagues of [[], 'all', ['THA', 'CHN']] as const) {
    const codes = realUniverse(7, leagues).countries.map((c) => c.code);
    assert.equal(new Set(codes).size, codes.length);
  }
});
