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
  assert.deepEqual([base.clubs.length, base.leagues.length, all.clubs.length, all.leagues.length], [1349, 72, 1879, 103]);
  const more = new Set(namesOf(all));
  assert.deepEqual(namesOf(base).filter((n) => !more.has(n)), []);
  assert.deepEqual([...new Set(namesOf(all).filter((n) => !namesOf(base).includes(n)).map((n) => n.slice(0, 3)))].sort(), EXTRA_LEAGUES.filter((x) => x !== 'CONCACAF'));
  const has = new Set(all.clubs.map((c) => `${all.countries[c.country]!.code} ${c.city} ${c.shortName}`));
  assert.deepEqual(base.clubs.map((c) => `${base.countries[c.country]!.code} ${c.city} ${c.shortName}`).filter((c) => !has.has(c)), []);
});

test('cada sigla sozinha traz o país dela e mais nada', () => {
  const known = new Set(namesOf(base));
  for (const code of EXTRA_LEAGUES.filter((x) => x !== 'CONCACAF')) assert.deepEqual([...new Set(namesOf(realUniverse(7, [code])).filter((n) => !known.has(n)).map((n) => n.slice(0, 3)))], [code]);
});

test('a copa da Concacaf traz só os clubes que faltam, sem liga nova, e com o Canadá escolhido não repete os canadenses', () => {
  const codes = (p: typeof base): string[] => p.clubs.map((c) => p.countries[c.country]!.code), extra = ['CAN', 'CRC', 'HAI', 'HON', 'JAM'];
  assert.equal(base.concacaf, undefined);
  for (const [leagues, clubs, canadians] of [[['CONCACAF'], 1361, 3], [['CONCACAF', 'CAN'], 1366, 8]] as const) {
    const p = realUniverse(7, leagues), teams = [...p.concacaf!.fase1, ...p.concacaf!.oitavas];
    assert.deepEqual([p.clubs.length, codes(p).filter((c) => c === 'CAN').length, new Set(teams).size], [clubs, canadians, 27]);
    assert.deepEqual(teams.map((i) => codes(p)[i]!).reduce<Record<string, number>>((o, c) => ({ ...o, [c]: (o[c] ?? 0) + 1 }), {}), { USA: 6, CRC: 3, HON: 3, MEX: 9, CAN: 3, JAM: 2, HAI: 1 });
    assert.deepEqual(extra.map((code) => p.windows!.filter((w) => p.countries[w.country]!.code === code).length), [2, 2, 2, 2, 2]);
    const names = p.clubs.map((c) => `${codes(p)[p.clubs.indexOf(c)]} ${c.name}`);
    assert.equal(new Set(names).size, names.length);
  }
});

test('nenhum país entra duas vezes, mesmo com liga escolhida e seleção de fora', () => {
  for (const leagues of [[], 'all', ['THA', 'CHN'], ['CONCACAF']] as const) {
    const codes = realUniverse(7, leagues).countries.map((c) => c.code);
    assert.equal(new Set(codes).size, codes.length);
  }
});
