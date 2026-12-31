import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DEFAULT_CLUBS, EXTRA_LEAGUES, EXTRA_OPTIONS, parseLeagues, SMALL_CLUBS } from '../src/app/universe/leagues.ts';
import { realUniverse } from '../src/app/universe/real.ts';

const base = realUniverse(7), all = realUniverse(7, 'all');
const namesOf = (p: typeof base): string[] => [...p.leagues.map((x) => ({ ...x, category: x.category as string })), ...(p.cups ?? []).map((x) => ({ ...x, category: 'copa' }))].map((x) => `${p.countries[x.country]!.code} ${x.name} ${x.category}`);

test('a escolha de ligas na linha de comando: padrão, todas ou siglas, e erro que diz as que existem', () => {
  assert.deepEqual([parseLeagues('padrao'), parseLeagues('todas'), parseLeagues('jpn, BEL,jpn')], [[], 'all', ['JPN', 'BEL']]);
  assert.throws(() => parseLeagues('JPN,XXX'), /desconhecidas: XXX.*BEL/);
  assert.throws(() => parseLeagues(' , '), /Use padrao/);
});

test('o padrão não muda; com todas entram só ligas e copas a mais, e nenhum clube do padrão sai', () => {
  assert.deepEqual([base.clubs.length, base.leagues.length, all.clubs.length, all.leagues.length], [1367, 72, 2285, 122]);
  const more = new Set(namesOf(all));
  assert.deepEqual(namesOf(base).filter((n) => !more.has(n)), []);
  assert.deepEqual([...new Set(namesOf(all).filter((n) => !namesOf(base).includes(n)).map((n) => n.slice(0, 3)))].sort(), EXTRA_LEAGUES.filter((x) => !['CONCACAF', 'AFC', 'CAF'].includes(x)));
  const has = new Set(all.clubs.map((c) => `${all.countries[c.country]!.code} ${c.city} ${c.shortName}`));
  assert.deepEqual(base.clubs.map((c) => `${base.countries[c.country]!.code} ${c.city} ${c.shortName}`).filter((c) => !has.has(c)), []);
});

test('cada sigla sozinha traz o país dela e mais nada, com os clubes anunciados a quem escolhe', () => {
  const known = new Set(namesOf(base));
  assert.deepEqual([DEFAULT_CLUBS, EXTRA_OPTIONS.map((o) => o.code)], [base.clubs.length, EXTRA_LEAGUES]);
  assert.deepEqual(EXTRA_OPTIONS.filter((o) => !o.adds.length), []);
  for (const code of EXTRA_LEAGUES.filter((x) => !['CONCACAF', 'AFC', 'CAF'].includes(x))) {
    const p = realUniverse(7, [code]), more = namesOf(p).filter((n) => !known.has(n));
    assert.deepEqual([...new Set(more.map((n) => n.slice(0, 3)))], [code]);
    const o = EXTRA_OPTIONS.find((x) => x.code === code)!, leagues = more.filter((n) => !n.endsWith(' copa')).length;
    assert.deepEqual([p.clubs.length - base.clubs.length, leagues > 0, more.length > leagues], [o.clubs, o.adds.some((x) => ['league', 'second', 'third'].includes(x)), o.adds.includes('cup')], code);
  }
});

test('a copa da Concacaf traz só os clubes que faltam, sem liga nova, e com o Canadá escolhido não repete os canadenses', () => {
  const codes = (p: typeof base): string[] => p.clubs.map((c) => p.countries[c.country]!.code), extra = ['CAN', 'CRC', 'HAI', 'HON', 'JAM'];
  assert.equal(base.concacaf, undefined);
  for (const [leagues, clubs, canadians] of [[['CONCACAF'], 1379, 3], [['CONCACAF', 'CAN'], 1384, 8]] as const) {
    const p = realUniverse(7, leagues), teams = [...p.concacaf!.fase1, ...p.concacaf!.oitavas];
    assert.deepEqual([p.clubs.length, codes(p).filter((c) => c === 'CAN').length, new Set(teams).size], [clubs, canadians, 27]);
    assert.deepEqual(teams.map((i) => codes(p)[i]!).reduce<Record<string, number>>((o, c) => ({ ...o, [c]: (o[c] ?? 0) + 1 }), {}), { USA: 6, CRC: 3, HON: 3, MEX: 9, CAN: 3, JAM: 2, HAI: 1 });
    assert.deepEqual(extra.map((code) => p.windows!.filter((w) => p.countries[w.country]!.code === code).length), [2, 2, 2, 2, 2]);
    const names = p.clubs.map((c) => `${codes(p)[p.clubs.indexOf(c)]} ${c.name}`);
    assert.equal(new Set(names).size, names.length);
  }
});

test('os dois torneios da Ásia trazem só os clubes que faltam, e com o Irã escolhido não repete os iranianos', () => {
  const codes = (p: typeof base): string[] => p.clubs.map((c) => p.countries[c.country]!.code);
  assert.equal(base.afc, undefined);
  for (const [leagues, more] of [[['AFC'], 35], [['AFC', 'IRN'], 50], [['AFC', 'CONCACAF'], 47]] as const) {
    const p = realUniverse(7, leagues), teams = [p.afc!.elite, p.afc!.dois].flatMap((x) => [...x.oeste, ...x.leste]);
    assert.deepEqual([p.clubs.length - base.clubs.length, new Set(teams).size], [more, 64], leagues.join());
    assert.deepEqual(['IRQ', 'MAS', 'UZB', 'VIE'].map((c) => codes(p).filter((x) => x === c).length), [2, 2, 3, 2]);
    const names = p.clubs.map((c, i) => `${codes(p)[i]} ${c.name}`);
    assert.equal(new Set(names).size, names.length);
  }
});

test('os dois torneios da África trazem só os dezessete clubes de países sem liga no jogo', () => {
  const p = realUniverse(7, ['CAF']), codes = p.clubs.map((c) => p.countries[c.country]!.code);
  assert.equal(base.caf, undefined);
  const { campeoes, confederacao } = p.caf!;
  assert.deepEqual([p.clubs.length - base.clubs.length, new Set([...campeoes, ...confederacao]).size], [17, 32]);
  assert.deepEqual(campeoes.map((i) => codes[i]!), 'TUN ANG ANG MTN EGY ALG TUN TAN MAR RSA TAN CMR EGY MAR SDN GUI'.split(' '));
  assert.deepEqual(confederacao.map((i) => codes[i]!), 'EGY ANG MAR TOG LBY MAR TAN RSA ALG TAN ZAM COD TUN ALG MOZ MLI'.split(' '));
});

test('nenhum país entra duas vezes, mesmo com liga escolhida e seleção de fora', () => {
  for (const leagues of [[], 'all', ['THA', 'CHN'], ['CONCACAF'], ['AFC'], ['AFC', 'IRN'], ['CAF']] as const) {
    const codes = realUniverse(7, leagues).countries.map((c) => c.code);
    assert.equal(new Set(codes).size, codes.length);
  }
});

test('o mundo menor: só o Brasil e os vizinhos da América do Sul, sem a Uefa', () => {
  const p = realUniverse(7, parseLeagues('pequeno'));
  assert.deepEqual([p.clubs.length, p.small, p.uefa?.length ?? 0, base.small], [SMALL_CLUBS, true, 0, undefined]);
  assert.ok(p.continental?.length, 'Libertadores e Sul-Americana continuam');
  const europe = new Set(base.uefa!.flatMap((c) => c.clubs.map((i) => base.countries[base.clubs[i]!.country]!.code)));
  assert.deepEqual(p.clubs.filter((c) => europe.has(p.countries[c.country]!.code)), []);
});
