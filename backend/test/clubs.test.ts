import test from 'node:test';
import assert from 'node:assert/strict';
import { plain } from '../src/app/universe/names.ts';
import { REAL } from '../src/app/universe/real.ts';
import { catalog, catalogConfederations, catalogCountries, clubById, continental, entrants, isListed } from '../src/app/universe/clubs/index.ts';

const CATALOGS = catalogCountries().map(catalog), CONTINENTAL = catalogConfederations().map(continental);

test('catálogo de clubes: identificadores, nomes e siglas sem repetição e valores possíveis', () => {
  const all = CATALOGS.flatMap((c) => c.clubs), codes = all.flatMap((c) => c.wikidata ?? []);
  assert.equal(new Set(all.map((c) => c.id)).size, all.length);
  assert.equal(new Set(codes).size, codes.length, 'o mesmo clube em dois registros');
  for (const { country, clubs, sources } of CATALOGS) {
    assert.match(country, /^[A-Z]{3}$/);
    assert.equal(catalog(country).country, country);
    assert.ok(sources.length > 0);
    assert.equal(new Set(clubs.map((c) => plain(c.name))).size, clubs.length, `${country}: nome repetido`);
    const listed = clubs.filter(isListed);
    assert.equal(new Set(listed.map((c) => c.short)).size, listed.length, `${country}: sigla repetida`);
    for (const c of clubs) {
      assert.match(c.id, new RegExp(`^${country.toLowerCase()}-[a-z0-9-]+$`));
      assert.ok(c.name === c.name.trim() && c.name.length > 1 && !/[[\]{}<>|]/.test(c.name), c.name);
      assert.ok(c.region === null || /^[A-Z0-9]{1,5}$/.test(c.region), c.name);
      assert.ok(c.wikidata === null || /^Q\d+$/.test(c.wikidata), c.name);
    }
    for (const c of listed) {
      assert.match(c.short, /^[A-Z]{3}$/);
      assert.ok(c.city !== '' && !/[[\]{}<>|]/.test((c.city ?? '') + (c.stadium ?? '')), c.name);
      assert.ok(c.founded === null || c.founded >= 1840 && c.founded <= 2026, `${c.name}: ${c.founded}`);
      assert.ok(c.capacity === null || c.stadium !== null && c.capacity >= 100 && c.capacity <= 130_000, `${c.name}: ${c.capacity}`);
      assert.ok(c.colours === null || c.colours.length === 2 && c.colours[0] !== c.colours[1] && c.colours.every((x) => /^#[0-9A-F]{6}$/.test(x)), c.name);
      assert.ok(c.reputation >= 15 && c.reputation <= 99 && (c.tier === null || c.tier >= 1 && c.tier <= 12), c.name);
    }
  }
});

test('participantes existem, não se repetem na mesma edição e batem com a divisão do clube', () => {
  const abroad = CONTINENTAL.flatMap((c) => c.competitions).flatMap((c) => Object.values(c.entries).flat());
  for (const { country, clubs, competitions } of CATALOGS) {
    const ids = new Set(clubs.map((c) => c.id));
    for (const { competition, season, entries } of competitions) {
      const inside = Object.values(entries).flat();
      assert.ok(inside.every((id) => ids.has(id)), `${country}, ${competition}`);
      assert.equal(new Set(inside).size, inside.length, `${competition} ${season}: clube repetido`);
    }
    const used = new Set([...competitions.flatMap((c) => Object.values(c.entries).flat()), ...abroad]);
    assert.deepEqual(clubs.filter((c) => !used.has(c.id)).map((c) => c.name), [], 'clube sem campeonato');
  }
});

test('erros já vistos no catálogo não voltam: liga no lugar de clube, estádio "vários", clube em duas divisões', () => {
  for (const { country, clubs, competitions } of CATALOGS) {
    for (const c of clubs) assert.ok(!/\d{4}[–-]\d\d|\bLeague \d$/.test(c.name), `${c.name}: nome de campeonato`);
    for (const c of clubs.filter(isListed)) assert.ok(!/^(various|vários|unknown)$/i.test(c.stadium ?? ''), `${c.name}: ${c.stadium}`);
    if (['NZL', 'MDA', 'CPV'].includes(country)) continue; // regulamento: o clube passa de uma divisão à outra dentro da mesma temporada
    const at = new Map<string, number>();
    for (const c of competitions) if (c.tier !== undefined && c.tier !== null)
      for (const id of Object.values(c.entries).flat()) {
        const key = `${id} ${c.season}`;
        assert.equal(at.get(key) ?? c.tier, c.tier, `${key}: em duas divisões, talvez o time B`);
        at.set(key, c.tier);
      }
  }
});

test('Brasil de 2027: tamanhos das quatro divisões, da Copa do Brasil e da Supercopa', () => {
  const size = (competition: string, pool?: string): number => entrants('BRA', competition, 2027, pool).length;
  assert.deepEqual(['Série A', 'Série B', 'Série C', 'Série D'].map((c) => size(c)), [20, 20, 24, 96]);
  assert.deepEqual(['serie_a', 'fase3', 'fase2', 'fase1'].map((p) => size('Copa do Brasil', p)), [20, 8, 60, 40]);
  assert.equal(size('Supercopa Rei', 'campeoes'), 2);
  assert.deepEqual(entrants('BRA', 'Copa do Brasil', 2027, 'serie_a'), entrants('BRA', 'Série A', 2027));
  assert.equal(new Set(entrants('BRA', 'Série D', 2027).map((c) => c.region)).size, 27, 'todos os estados na Série D');
  for (const [i, name] of ['Série C', 'Série D'].entries()) assert.ok(entrants('BRA', name, 2027).every((c) => isListed(c) && c.tier === i + 3), name);
  assert.ok(entrants('BRA', 'Série A', 2027).every((c) => !isListed(c)));
  assert.throws(() => entrants('BRA', 'Série E', 2027));
});

test('os clubes citados sem dados são os de real-2027.json, na mesma divisão, e as siglas não colidem', () => {
  const bra = catalog('BRA').clubs;
  assert.deepEqual(bra.filter((c) => !isListed(c)).map((c) => c.name).sort(), REAL.clubs.map((c) => c.name).sort());
  for (const [i, name] of ['Série A', 'Série B'].entries())
    assert.deepEqual(entrants('BRA', name, 2027).map((c) => c.name).sort(), REAL.clubs.filter((c) => c.tier === i + 1).map((c) => c.name).sort());
  const short = new Set(REAL.clubs.map((c) => c.short));
  assert.deepEqual(bra.filter((c) => isListed(c) && short.has(c.short)).map((c) => c.name), []);
});

test('Libertadores e Sul-Americana de 2027: caminhos completos, com clubes de cada país', () => {
  const ids = (competition: string, pool: string): string[] => entrants('CONMEBOL', competition, 2027, pool).map((c) => c.id);
  assert.deepEqual(['grupos', 'fase2', 'fase1'].map((p) => ids('Copa Libertadores', p).length), [28, 13, 6]);
  assert.deepEqual(['grupos', 'fase1'].map((p) => ids('Copa Sul-Americana', p).length), [12, 32]);
  const all = CONTINENTAL.flatMap((c) => c.competitions).flatMap((c) => Object.values(c.entries).flat());
  assert.equal(new Set(all).size, all.length, 'o mesmo clube em dois caminhos ou nos dois torneios');
  for (const id of all) assert.equal(clubById(id).id, id);
  assert.throws(() => clubById('bra-nao-existe'));
});

test('estaduais do Brasil: clubes do próprio estado e uma lista por divisão', () => {
  const state = catalog('BRA').competitions.filter((c) => c.level !== undefined && !c.partial);
  assert.equal(new Set(state.map((c) => c.region)).size, 27);
  assert.equal(new Set(state.map((c) => `${c.region}/${c.level}`)).size, state.length, 'duas listas para a mesma divisão');
  for (const c of state) {
    const clubs = entrants('BRA', c.competition, c.season);
    assert.ok(clubs.length >= 4 && clubs.every((x) => x.region === c.region), c.competition);
  }
  assert.deepEqual(state.filter((c) => c.inferred).map((c) => `${c.competition} ${c.season}`), ['Campeonato Alagoano 2027'], 'lista deduzida leva marca');
  const size = (name: string, season = 2027): number => entrants('BRA', name, season).length;
  assert.deepEqual([size('Campeonato Paulista'), size('Campeonato Carioca'), size('Campeonato Mineiro, Módulo I'), size('Campeonato Gaúcho, Série A')], [16, 12, 12, 12]);
  assert.deepEqual([size('Campeonato Pernambucano'), size('Campeonato Pernambucano, fase principal'), size('Campeonato Cearense')], [31, 10, 10]);
  assert.deepEqual([size('Campeonato Paulista, Série A3', 2026), size('Campeonato Paulista, Série A4', 2026), size('Campeonato Potiguar'), size('Campeonato Brasiliense', 2026)], [16, 16, 8, 10]);
  assert.deepEqual([size('Campeonato Goiano, Divisão de Acesso', 2026), size('Campeonato Sergipano, Série A2', 2026), size('Campeonato Gaúcho, Série B', 2026)], [10, 12, 10]);
});

test('cobertura do mundo: países, ligas grandes e fases de liga da UEFA', () => {
  assert.ok(CATALOGS.length >= 203);
  const size = (country: string, name: string): number => entrants(country, name, 2027).length;
  assert.deepEqual([size('ENG', 'Premier League'), size('ESP', 'La Liga'), size('ITA', 'Serie A'), size('GER', 'Bundesliga'), size('FRA', 'Ligue 1'), size('POR', 'Primeira Liga')], [20, 20, 20, 18, 18, 18]);
  assert.deepEqual([size('HON', 'Liga de Ascenso'), size('SYR', 'First Division')], [33, 37]);
  for (const name of ['Liga dos Campeões da UEFA', 'Liga Europa da UEFA', 'Liga Conferência da UEFA']) assert.equal(entrants('UEFA', name, 2027, 'fase_liga').length, 36, name);
});
