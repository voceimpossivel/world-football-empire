import assert from 'node:assert/strict';
import { NATIONAL_PAIRS, LOWER_ONLY } from '../src/modules/competitions/national-pairs.ts';
import { NATIONAL_CUPS, NATIONAL_CUP_ENTRANTS } from '../src/modules/competitions/national-cups.ts';
import { test } from 'node:test';
import { DEFAULT_CLUBS, EXTRA_LEAGUES, EXTRA_OPTIONS, FIRST_DIVISIONS, SECOND_DIVISIONS, parseLeagues } from '../src/app/universe/leagues.ts';
import { realUniverse } from '../src/app/universe/real.ts';

const base = realUniverse(7), all = realUniverse(7, 'all');
/** Sem as divisões que entram do catálogo só para quem joga copa ter liga (sem regulamento escrito). */
const namesOf = (p: typeof base): string[] => [...p.leagues.filter((x) => x.category !== 'men_first' || x.regulation).map((x) => ({ ...x, category: x.category as string })), ...(p.cups ?? []).map((x) => ({ ...x, category: 'copa' }))].map((x) => `${p.countries[x.country]!.code} ${x.name} ${x.category}`);

test('a escolha de ligas na linha de comando: padrão, todas ou siglas, e erro que diz as que existem', () => {
  assert.deepEqual([parseLeagues('padrao'), parseLeagues('todas'), parseLeagues('jpn, BEL,jpn')], [[], 'all', ['JPN', 'BEL']]);
  assert.throws(() => parseLeagues('JPN,XXX'), /desconhecidas: XXX.*BEL/);
  assert.throws(() => parseLeagues(' , '), /Use padrao/);
});

test('o padrão não muda; com todas entram só ligas e copas a mais, e nenhum clube do padrão sai', () => {
  assert.deepEqual([base.clubs.length, base.leagues.length, all.clubs.length, all.leagues.length], [1959, 110, 3374, 204]);
  const more = new Set(namesOf(all));
  assert.deepEqual(namesOf(base).filter((n) => !more.has(n)), []);
  assert.deepEqual([...new Set(namesOf(all).filter((n) => !namesOf(base).includes(n)).map((n) => n.slice(0, 3)))].sort(), EXTRA_LEAGUES.filter((x) => !['CONCACAF', 'AFC', 'CAF'].includes(x) && !(x in FIRST_DIVISIONS)));
  const has = new Set(all.clubs.map((c) => `${all.countries[c.country]!.code} ${c.city} ${c.shortName}`));
  assert.deepEqual(base.clubs.map((c) => `${base.countries[c.country]!.code} ${c.city} ${c.shortName}`).filter((c) => !has.has(c)), []);
});

test('países um a um: cada um liga a sua primeira divisão com os clubes anunciados', () => {
  for (const [code, name] of Object.entries(FIRST_DIVISIONS)) {
    const p = realUniverse(7, [code]), league = p.leagues.filter((l) => p.countries[l.country]!.code === code), o = EXTRA_OPTIONS.find((x) => x.code === code)!;
    const second = SECOND_DIVISIONS[code], sizes = league.reduce((n, l) => n + l.clubs.length, 0);
    // Quem já tem a primeira no mundo padrão, por causa de uma copa, só soma o resto.
    const had = base.leagues.filter((l) => base.countries[l.country]!.code === code).reduce((n, l) => n + l.clubs.length, 0);
    assert.deepEqual([league.length, league[0]!.name.startsWith(name), p.clubs.length - base.clubs.length, o.adds, sizes], [second ? 2 : 1, true, o.clubs, [...(second ? ['first', 'second'] : ['first']), ...(NATIONAL_CUPS[code] ? ['cup'] : [])], o.clubs + had], code);
    // A copa escrita é marcada com todos os clubes da primeira divisão, cada um uma vez.
    if (NATIONAL_CUPS[code]) assert.deepEqual(p.cups!.filter((c) => p.countries[c.country]!.code === code).map((c) => Object.values(c.pools).flat().sort()), [NATIONAL_CUP_ENTRANTS[code] ? p.cups!.find((c) => p.countries[c.country]!.code === code)!.pools && Object.values(p.cups!.find((c) => p.countries[c.country]!.code === code)!.pools).flat().sort() : [...league[0]!.clubs].sort()], code);
    if (NATIONAL_CUP_ENTRANTS[code]) assert.equal(new Set(p.cups!.filter((c) => p.countries[c.country]!.code === code).flatMap((c) => Object.values(c.pools).flat())).size, NATIONAL_CUP_ENTRANTS[code]!.length, code);
    assert.deepEqual(league.map((l) => l.slots ?? 0), NATIONAL_PAIRS[code] || LOWER_ONLY[code] ? [0, 0] : second ? [second[1], second[1]] : [0], code);
    // Com regulamento, é ele que diz quem sobe e quem cai: os mesmos nomes e o mesmo número da lista.
    if (NATIONAL_PAIRS[code]) {
      // Caem tantos quantos a lista diz, e são os últimos: da fase regular ou, onde a tabela se divide, do grupo de baixo.
      const [top, under] = NATIONAL_PAIRS[code]!, down = top.awards!['relegated']![0] as { stage: string; from: number; to: number };
      const size = down.stage === 'liga' ? top.pools['clubes']! : top.pools['clubes']! / 2;
      assert.deepEqual([top.name.startsWith(name), under.name.startsWith(second![0]), down.to - down.from + 1, down.to], [true, true, second![1], size], code);
    }
    assert.deepEqual(league.map((l) => l.regulation?.name), NATIONAL_PAIRS[code]?.map((r) => r.name) ?? (LOWER_ONLY[code] ? [league[0]!.regulation!.name, LOWER_ONLY[code]!.name] : league.map(() => undefined)), code);
  }
});

test('cada sigla sozinha traz o país dela e mais nada, com os clubes anunciados a quem escolhe', () => {
  const known = new Set(namesOf(base));
  assert.deepEqual([DEFAULT_CLUBS, EXTRA_OPTIONS.map((o) => o.code)], [base.clubs.length, EXTRA_LEAGUES]);
  assert.deepEqual(EXTRA_OPTIONS.filter((o) => !o.adds.length), []);
  for (const code of EXTRA_LEAGUES.filter((x) => !['CONCACAF', 'AFC', 'CAF'].includes(x) && !(x in FIRST_DIVISIONS))) {
    const p = realUniverse(7, [code]), more = namesOf(p).filter((n) => !known.has(n));
    assert.deepEqual([...new Set(more.map((n) => n.slice(0, 3)))], [code]);
    const o = EXTRA_OPTIONS.find((x) => x.code === code)!, leagues = more.filter((n) => !n.endsWith(' copa')).length;
    assert.deepEqual([p.clubs.length - base.clubs.length, leagues > 0, more.length > leagues], [o.clubs, o.adds.some((x) => ['league', 'first', 'second', 'third'].includes(x)), o.adds.includes('cup')], code);
  }
});

test('a copa da Concacaf traz os clubes que faltam, cada um com a liga do país, e com o Canadá escolhido não repete os canadenses', () => {
  const codes = (p: typeof base): string[] => p.clubs.map((c) => p.countries[c.country]!.code), extra = ['CAN', 'CRC', 'HAI', 'HON', 'JAM'];
  assert.equal(base.concacaf, undefined);
  for (const [leagues, clubs, canadians] of [[['CONCACAF'], 2015, 8], [['CONCACAF', 'CAN'], 2015, 8]] as const) {
    const p = realUniverse(7, leagues), teams = [...p.concacaf!.fase1, ...p.concacaf!.oitavas];
    assert.deepEqual([p.clubs.length, codes(p).filter((c) => c === 'CAN').length, new Set(teams).size], [clubs, canadians, 27]);
    assert.deepEqual(teams.map((i) => codes(p)[i]!).reduce<Record<string, number>>((o, c) => ({ ...o, [c]: (o[c] ?? 0) + 1 }), {}), { USA: 6, CRC: 3, HON: 3, MEX: 9, CAN: 3, JAM: 2, HAI: 1 });
    assert.deepEqual(extra.map((code) => p.windows!.filter((w) => p.countries[w.country]!.code === code).length), [2, 2, 2, 2, 2]);
    const names = p.clubs.map((c) => `${codes(p)[p.clubs.indexOf(c)]} ${c.name}`);
    assert.equal(new Set(names).size, names.length);
  }
});

test('os dois torneios da Ásia trazem os clubes que faltam, com as ligas deles, e com o Irã escolhido não repete os iranianos', () => {
  const codes = (p: typeof base): string[] => p.clubs.map((c) => p.countries[c.country]!.code);
  assert.equal(base.afc, undefined);
  for (const [leagues, more] of [[['AFC'], 229], [['AFC', 'IRN'], 229], [['AFC', 'CONCACAF'], 285]] as const) {
    const p = realUniverse(7, leagues), teams = [p.afc!.elite, p.afc!.dois].flatMap((x) => [...x.oeste, ...x.leste]);
    assert.deepEqual([p.clubs.length - base.clubs.length, new Set(teams).size], [more, 64], leagues.join());
    assert.deepEqual(['IRQ', 'MAS', 'UZB', 'VIE'].map((c) => codes(p).filter((x) => x === c).length), [20, 12, 16, 14]);
    const names = p.clubs.map((c, i) => `${codes(p)[i]} ${c.name}`);
    assert.equal(new Set(names).size, names.length);
  }
});

test('os dois torneios da África trazem os clubes de países sem liga no jogo, cada um com a divisão inteira', () => {
  const p = realUniverse(7, ['CAF']), codes = p.clubs.map((c) => p.countries[c.country]!.code);
  assert.equal(base.caf, undefined);
  const { campeoes, confederacao } = p.caf!;
  assert.deepEqual([p.clubs.length - base.clubs.length, new Set([...campeoes, ...confederacao]).size], [225, 32]);
  assert.deepEqual(campeoes.map((i) => codes[i]!), 'TUN ANG ANG MTN EGY ALG TUN TAN MAR RSA TAN CMR EGY MAR SDN GUI'.split(' '));
  assert.deepEqual(confederacao.map((i) => codes[i]!), 'EGY ANG MAR TOG LBY MAR TAN RSA ALG TAN ZAM COD TUN ALG MOZ MLI'.split(' '));
});

test('nenhum país entra duas vezes, mesmo com liga escolhida e seleção de fora', () => {
  for (const leagues of [[], 'all', ['THA', 'CHN'], ['CONCACAF'], ['AFC'], ['AFC', 'IRN'], ['CAF']] as const) {
    const codes = realUniverse(7, leagues).countries.map((c) => c.code);
    assert.equal(new Set(codes).size, codes.length);
  }
});
