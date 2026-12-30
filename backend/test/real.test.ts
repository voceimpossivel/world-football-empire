import { chosen } from '../src/app/universe/leagues.ts';
import { regulations } from '../src/modules/competitions/contract.ts';
import { STATES } from '../src/modules/competitions/states.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import { ATTRIBUTES, POSITIONS, PROFILES, type Profile } from '../src/app/universe/generate.ts';
import { plain } from '../src/app/universe/names.ts';
import { entrants } from '../src/app/universe/clubs/index.ts';
import { ABROAD, COACHES, FEET, LOWER, openingDebt, placeSquad, REAL, REAL_U20, realUniverse, SECONDARY, STORIES } from '../src/app/universe/real.ts';
import { factsOf, merit, QUALITY, shaped } from '../src/app/universe/real-quality.ts';
import { CAREERS, careerOf, honour, TITLES } from '../src/app/universe/real-career.ts';
import { player as readPlayer } from '../src/app/reads.ts';
import { DIVISION_GAP, pointsOf, STANDINGS, strengthOf } from '../src/app/universe/real-strength.ts';
import { EUROPE, SINGLE } from '../src/app/universe/real-europe.ts';
import { NEIGHBOURS } from '../src/app/universe/real-neighbours.ts';
import { FAR, WORLD } from '../src/app/universe/real-world.ts';
import { clubProfile } from '../src/modules/clubs/contract.ts';
import { idolsOf } from '../src/modules/staff/contract.ts';
import { foundUniverse } from '../src/app/world/found.ts';
import { freshDb } from './support.ts';
import { fakeEngine, runTo } from './world-support.ts';

const plan = realUniverse(7);
const pros = (i: number, p = plan) => p.players.filter((x) => x.club === i && x.category === 'men_first');

test('finanças de abertura: o clube do catálogo abre todo mundo com o mesmo perfil e a mesma dívida, dentro do teto', () => {
  const other = realUniverse(8), revenue = (c: typeof plan.clubs[number]) => 2_000_000 + c.reputation ** 3 * 330;
  const loans = (c: typeof plan.clubs[number]) => -Number(c.opening.find((e) => e.account === 'loans')?.cents ?? 0) / 100;
  const abroad = plan.clubs.map((c, i) => [c, other.clubs[i]!] as const).filter(([c]) => c.country !== plan.clubs[0]!.country);
  assert.ok(abroad.length > 500);
  for (const [a, b] of abroad) {
    assert.deepEqual([a.name, a.profile], [b.name, b.profile]);
    // Só a receita de cada mundo oscila, 5% para cada lado; mil reais são o arredondamento.
    assert.ok(Math.abs(loans(a) - loans(b)) <= loans(a) * .11 + 2000, `${a.name}: ${loans(a)} e ${loans(b)}`);
  }
  const code = (c: typeof plan.clubs[number]) => plan.countries[c.country]!.code, wealth = (country: string) => Math.max(...abroad.filter(([c]) => code(c) === country).map(([c]) => loans(c) / revenue(c)));
  for (const [country, names] of [['ENG', ['Everton', 'Tottenham Hotspur', 'Manchester United', 'Liverpool']], ['ESP', ['Real Madrid', 'Barcelona']]] as const)
    for (const name of names) {
      const c = plan.clubs.find((x) => x.name === name && code(x) === country)!;
      assert.ok(loans(c) / revenue(c) > .75 * wealth(country), `${name} é dos mais endividados`);
    }
  // Séries A e B: a proporção entre os clubes é a da dívida publicada, também igual em todos os mundos.
  const elite = REAL.clubs.map((c) => [plan, other].map((p) => p.clubs.find((x) => x.name === c.name && x.country === plan.clubs[0]!.country)!));
  for (const [a, b] of elite) assert.ok(Math.abs(loans(a!) - loans(b!)) <= loans(a!) * .11 + 2000, `${a!.name}: ${loans(a!)} e ${loans(b!)}`);
  const share = (name: string): number => { const c = REAL.clubs.find((x) => x.name === name)!; return openingDebt(name, c.profile as Profile); };
  for (const c of REAL.clubs) assert.ok(share(c.name) >= 0 && share(c.name) <= .5, c.name);
  for (const name of ['Corinthians', 'Atlético Mineiro', 'São Paulo']) assert.equal(share(name), .5, name);
  assert.ok(share('Santos') > share('Palmeiras') && share('Palmeiras') > share('Flamengo') && share('Flamengo') > share('Bahia') && share('Bahia') > share('Mirassol'));
});

test('elencos de fora: nas maiores ligas os grandes se afastam dos pequenos, e o melhor de uma liga menor não passa deles', () => {
  const skills = ATTRIBUTES.filter((k) => k !== 'goalkeeping'), level = (x: typeof plan.players[number]) => skills.reduce((n, k) => n + x.attributes[k], 0) / skills.length;
  const eleven = (i: number) => pros(i).map(level).sort((a, b) => b - a).slice(0, 11).reduce((a, b) => a + b, 0) / 11;
  const of = (code: string) => plan.leagues.find((l) => l.tier === 1 && plan.countries[l.country]?.code === code && l.category === 'men_first')!.clubs.map((i) => eleven(i)).sort((a, b) => b - a);
  const best = new Map<string, number>();
  for (const code of ['ENG', 'ESP', 'ITA', 'GER', 'FRA']) {
    const all = of(code), mean = all.reduce((a, b) => a + b, 0) / all.length, deviation = Math.sqrt(all.reduce((n, x) => n + (x - mean) ** 2, 0) / all.length);
    assert.ok(deviation > 4.5 && deviation < 8, `${code}: ${deviation}`);
    best.set(code, all[0]!);
  }
  for (const code of ['BEL', 'NED', 'POR', 'SCO']) assert.ok(of(code)[0]! < Math.min(...best.values()), code);
});

test('arquivo de dados: 40 clubes, 20 por divisão, sem pessoa repetida nem valor impossível', () => {
  assert.deepEqual([1, 2].map((t) => REAL.clubs.filter((c) => c.tier === t).length), [20, 20]);
  for (const key of ['name', 'short'] as const) assert.equal(new Set(REAL.clubs.map((c) => plain(c[key]))).size, 40, key);
  const countries = new Set(REAL.countries.map((c) => c.code));
  for (const c of REAL.clubs) {
    assert.match(c.short, /^[A-Z]{3}$/);
    assert.ok(c.colours.length === 2 && c.colours[0] !== c.colours[1] && c.colours.every((x) => /^#[0-9A-F]{6}$/.test(x)), c.name);
    assert.ok((PROFILES as readonly string[]).includes(c.profile) && c.founded >= 1890 && c.founded < 2027 && c.capacity >= 1000, c.name);
    // Na pré-temporada um clube em reformulação tem poucos nomes confirmados (Santa Cruz, 13); o jogo completa com inventados.
    assert.ok(c.players.length >= 13, `${c.name}: ${c.players.length}`);
    // Nome real só com prova de que a pessoa é maior de 18 anos.
    for (const p of c.players) assert.ok(p.birth ?? p.yearGuess ?? p.seenPro, `${c.name}: ${p.name}`);
    assert.equal(new Set(c.players.map((p) => plain(p.name))).size, c.players.length, `${c.name}: nome repetido`);
    for (const p of c.players) {
      assert.ok([...POSITIONS, 'FB', 'W', 'DF', 'MF', 'FW', '?'].includes(p.pos) && countries.has(p.country ?? 'BRA'), p.name);
      assert.ok(p.name === p.name.trim() && p.name.length > 1);
      const year = p.birth ? Number(p.birth.slice(0, 4)) : p.yearGuess;
      assert.ok(year === undefined || year >= 1980 && year <= 2009, `${p.name}: ${year}`);
      // Nenhum menor com nome verdadeiro: todo nascimento conhecido já dava 18 anos na data da coleta.
      assert.ok(!p.birth || /^\d{4}-\d\d-\d\d$/.test(p.birth) && p.birth <= '2008-12-29', `${p.name}: ${p.birth}`);
      assert.ok(!(p.birth && p.yearGuess) && (!p.wikidata || /^Q\d+$/.test(p.wikidata) && !!p.birth) && (!p.byName || !!p.wikidata), p.name);
      assert.ok(p.height === undefined || p.height >= 155 && p.height <= 206, p.name);
    }
  }
  // Mesmo nome e mesmo nascimento em dois clubes seria a mesma pessoa em dois elencos.
  const known = REAL.clubs.flatMap((c) => c.players.filter((p) => p.birth).map((p) => `${p.name}|${p.birth}`));
  assert.equal(new Set(known).size, known.length);
  const items = REAL.clubs.flatMap((c) => c.players.flatMap((p) => p.wikidata ?? []));
  assert.equal(new Set(items).size, items.length, 'mesmo item da Wikidata em dois atletas');
});

test('Europa: elencos reais da primeira divisão de sete países, todos com nascimento de maior de idade', () => {
  const leagues: [string, string, string][] = [['ENG', 'Premier League', 'eng-'], ['ESP', 'La Liga', 'esp-'], ['ITA', 'Serie A', 'ita-'], ['FRA', 'Ligue 1', 'fra-'], ['GER', 'Bundesliga', 'ger-'], ['NED', 'Eredivisie', 'ned-'], ['POR', 'Primeira Liga', 'por-']], countries = new Set(REAL.countries.map((c) => c.code));
  const ids = leagues.flatMap(([code, name]) => entrants(code, name, 2027).map((c) => c.id));
  assert.equal(countries.size, REAL.countries.length, 'país repetido');
  assert.deepEqual(ABROAD.clubs.map((c) => c.id).sort(), [...ids].sort());
  const born = new Map(plan.players.filter((p) => p.origin === 'public').map((p) => [`${plan.clubs[p.club]!.country}|${p.fullName}|${p.birthDate}`, p] as const));
  for (const c of ABROAD.clubs) {
    assert.ok(/^2026-\d\d-\d\d$/.test(c.squadAsOf) && c.squadAsOf <= ABROAD.readOn && c.source.startsWith('https://'), c.id);
    assert.ok(c.players.length >= 5 && new Set(c.players.map((p) => plain(p.name))).size === c.players.length, c.id);
    const at = plan.countries.findIndex((x) => x.code === leagues.find((l) => c.id.startsWith(l[2]))![0]);
    const squads = new Set<number>();
    for (const p of c.players) {
      assert.ok(p.birth && /^\d{4}-\d\d-\d\d$/.test(p.birth) && p.birth >= '1980' && p.birth <= '2008-12-29', `${c.id} ${p.name}`);
      assert.ok([...POSITIONS, 'FB', 'W', 'DF', 'MF', 'FW'].includes(p.pos) && countries.has(p.country!) && !p.wikidata && (p.height === undefined || p.height >= 155 && p.height <= 206), p.name);
      const got = born.get(`${at}|${p.name}|${p.birth}`);
      assert.ok(got && plan.countries[got.country]!.code === p.country, `${c.id} ${p.name}`);
      squads.add(got.club);
    }
    assert.equal(squads.size, 1, c.id);
    const squad = pros([...squads][0]!), invented = squad.filter((p) => p.origin !== 'public');
    assert.ok(squad.length >= 24 && squad.filter((p) => p.position === 'GK').length >= 2, c.id);
    assert.ok(invented.every((p) => p.country === at), `${c.id}: quem completa o elenco é do país do clube`);
  }
});

test('qualidades: cada ficha é de um atleta do arquivo, e quem fez mais joga mais sem mudar a força do clube', () => {
  const listed = new Set([...REAL.clubs, ...LOWER.clubs, ...ABROAD.clubs].flatMap((c) => c.players.map((x) => `${x.name}|${x.birth ?? ''}`))), keys = QUALITY.players.map((f) => `${f.name}|${f.birth ?? ''}`);
  assert.equal(new Set(keys).size, keys.length);
  assert.deepEqual(keys.filter((k) => !listed.has(k)), []);
  for (const f of QUALITY.players) for (const a of [f.strong, f.weak, f.judged?.strong, f.judged?.weak].flatMap((x) => x ?? [])) assert.ok((ATTRIBUTES as readonly string[]).includes(a), `${f.name}: ${a}`);
  assert.equal(merit(undefined, 'ST'), 0);
  const few = { name: 'x', season: [['BRA', 9, 0]] as [string, number, number][] }, many = { name: 'x', season: [['BRA', 21, 0]] as [string, number, number][] }, flat = Object.fromEntries(ATTRIBUTES.map((a) => [a, 70])) as Parameters<typeof shaped>[0];
  assert.ok(merit(many, 'ST') > merit(few, 'ST'));
  assert.ok(shaped(flat, many, 'ST').finishing > shaped(flat, few, 'ST').finishing);
  const named = (club: string, name: string) => { const c = plan.clubs.findIndex((x) => x.name === club); return plan.players.find((x) => x.club === c && x.fullName === name)!; };
  const pedro = named('Flamengo', 'Pedro'), attack = pros(REAL.clubs.findIndex((c) => c.name === 'Flamengo')).filter((x) => x.position === 'ST');
  assert.ok(factsOf(REAL.clubs.find((c) => c.name === 'Flamengo')!.players.find((x) => x.name === 'Pedro')!)!.season![0]![1] === 21);
  assert.equal(Math.max(...attack.map((x) => x.attributes.finishing)), pedro.attributes.finishing);
});

test('carreira: só de atleta do arquivo, com anos em ordem e números possíveis, e homônimo não herda', () => {
  const pros = new Set([...REAL.clubs, ...LOWER.clubs, ...ABROAD.clubs].flatMap((c) => c.players.map((p) => `${p.name}|${p.birth}`))), keys = CAREERS.players.map((p) => `${p.name}|${p.birth}`);
  assert.equal(new Set(keys).size, keys.length);
  assert.ok(keys.length > 1700, String(keys.length));
  for (const p of CAREERS.players) {
    assert.ok(pros.has(`${p.name}|${p.birth}`) && (p.item === undefined ? !!p.article : /^Q\d+$/.test(p.item)) && p.clubs.length + p.national.length > 0, p.name);
    for (const r of [...p.clubs.map((c) => c.slice(3, 7)), ...p.national.map((n) => n.slice(2))] as (number | null)[][]) {
      const [from, to, matches, goals] = r as [number | null, number | null, number | null, number | null];
      assert.ok((!from || from >= Number(p.birth.slice(0, 4)) + 7) && (!from || !to || from <= to) && (matches ?? 0) >= 0 && (goals ?? 0) >= 0 && (matches === null || goals === null || goals <= matches * 1.5 + 4), `${p.name}: ${r.join()}`);
    }
  }
  const neymar = careerOf('Neymar', '1992-02-05')!;
  assert.equal(neymar.source, 'https://www.wikidata.org/wiki/Q142794');
  assert.ok(neymar.clubs.some((c) => c.name === 'Paris Saint-Germain' && c.country === 'FRA' && c.matches! >= 112) && neymar.national.some((n) => n.level === 'A' && n.goals! >= 79));
  assert.equal(careerOf('Neymar', '1992-02-06'), null);
  assert.deepEqual(['Bola de Prata em 2022, 2024 e 2026', 'seleção mundial da FIFPRO de 2023 a 2026', 'melhor da Serie A em 2023/24', 'artilheiro da Série A em 2025, com 21 gols', 'seleção da Série B de 2026 (SportyNet)'].map(honour), [
    { name: 'Bola de Prata', years: [2022, 2024, 2026] }, { name: 'Seleção mundial da FIFPRO', years: [2023, 2024, 2025, 2026] }, { name: 'Melhor da Serie A', years: [2024] },
    { name: 'Artilheiro da Série A', years: [2025] }, { name: 'Seleção da Série B', years: [2026] }]);
  for (const f of QUALITY.players) for (const a of f.awards ?? []) assert.ok(!/\d{4}/.test(honour(a.what).name) && honour(a.what).years.length, a.what);
});

test('pé preferido: só de atleta do jogo, com fonte, sem repetir', () => {
  const pros = new Set([...REAL.clubs, ...LOWER.clubs, ...ABROAD.clubs].flatMap((c) => c.players.map((p) => `${p.name}|${p.birth}`)));
  assert.equal(new Set(FEET.players.map((p) => `${p.name}|${p.birth}`)).size, FEET.players.length);
  for (const p of FEET.players) assert.ok(pros.has(`${p.name}|${p.birth}`) && ['left', 'right', 'both'].includes(p.foot) && /^https:\/\/(www\.wikidata|en\.wikipedia)\.org\//.test(p.source), p.name);
});

test('segundas posições: só de atleta do jogo, com fonte, e chegam ao mundo', () => {
  const pros = new Map([...REAL.clubs, ...LOWER.clubs, ...ABROAD.clubs].flatMap((c) => c.players.map((p) => [`${p.name}|${p.birth}`, p.pos] as const)));
  assert.equal(new Set(SECONDARY.players.map((p) => `${p.name}|${p.birth}`)).size, SECONDARY.players.length);
  for (const p of SECONDARY.players) {
    assert.ok(pros.has(`${p.name}|${p.birth}`) && /^https:\/\/en\.wikipedia\.org\//.test(p.source), p.name);
    assert.ok(p.secondary.length > 0 && !p.secondary.includes('GK') && !p.secondary.includes(pros.get(`${p.name}|${p.birth}`) as never), p.name);
  }
  const known = new Map(SECONDARY.players.map((p) => [`${p.name}|${p.birth}`, p.secondary]));
  const seen = realUniverse(3).players.filter((p) => p.origin === 'public' && known.has(`${p.fullName}|${p.birthDate}`));
  assert.ok(seen.length > 30);
  for (const p of seen) assert.deepEqual(p.secondary, known.get(`${p.fullName}|${p.birthDate}`), p.fullName);
});

test('títulos: só de campeão da lista, em ano inteiro de clube, e nunca de quem não é do jogo', () => {
  const pros = new Set([...REAL.clubs, ...LOWER.clubs, ...ABROAD.clubs].flatMap((c) => c.players.map((p) => `${p.name}|${p.birth}`)));
  const champions = new Map(TITLES.competitions.map((c) => [c.name, new Map(c.champions)])), squads = new Set(TITLES.squads.map((s) => `${s.name}|${s.team}|${s.year}`));
  for (const s of [...TITLES.competitions, ...TITLES.squads]) assert.ok(s.source.startsWith('https://en.wikipedia.org/wiki/'), s.name);
  assert.equal(new Set(TITLES.players.map((p) => `${p.name}|${p.birth}`)).size, TITLES.players.length);
  for (const p of TITLES.players) {
    assert.ok(pros.has(`${p.name}|${p.birth}`) && p.titles.length > 0, p.name);
    const career = careerOf(p.name, p.birth)!;
    for (const [name, team, years] of p.titles) for (const y of years) {
      if (squads.has(`${name}|${team}|${y}`)) continue;
      assert.equal(champions.get(name)?.get(y), team, `${p.name}: ${name} ${y}`);
      assert.ok(career.clubs.some((c) => c.name === team && c.from! < y && (c.to === null || c.to > y) && c.matches !== 0), `${p.name}: ${team} ${y}`);
      assert.ok(y - Number(p.birth.slice(0, 4)) >= 18, `${p.name}: ${y}`);
    }
  }
  const of = (name: string, birth: string, title: string) => careerOf(name, birth)!.titles.find((t) => t.name === title);
  assert.deepEqual(of('Weverton', '1987-12-13', 'Libertadores'), { name: 'Libertadores', team: 'Palmeiras', years: [2020, 2021] });
  assert.deepEqual(of('Neymar', '1992-02-05', 'Ouro olímpico'), { name: 'Ouro olímpico', team: 'Brasil', years: [2016] });
  assert.equal(careerOf('Weverton', '1987-12-14'), null);
});

test('sub-20: só maiores de 18 na data da coleta, com idade para a categoria, sem repetir o profissional', () => {
  assert.equal(new Set(REAL_U20.map((c) => c.club)).size, REAL_U20.length);
  const countries = new Set(REAL.countries.map((c) => c.code)), elsewhere = new Set([...REAL.clubs, ...LOWER.clubs, ...ABROAD.clubs].flatMap((c) => c.players.map((p) => `${plain(p.name)}|${p.birth}`)));
  for (const c of REAL_U20) {
    const club = REAL.clubs.find((x) => x.name === c.club)!;
    assert.ok(club && c.source.startsWith('https://') && c.players.length > 0, c.club);
    assert.equal(new Set([...c.players, ...club.players].map((p) => plain(p.name))).size, c.players.length + club.players.length, `${c.club}: nome repetido`);
    for (const p of c.players) {
      assert.ok(!elsewhere.has(`${plain(p.name)}|${p.birth}`), `${p.name}: já está num elenco profissional`);
      assert.ok(/^\d{4}-\d\d-\d\d$/.test(p.birth) && p.birth >= '2007-01-01' && p.birth <= '2008-12-29', `${p.name}: ${p.birth}`);
      assert.ok([...POSITIONS, 'FB', 'W', 'DF', 'MF', 'FW'].includes(p.pos) && countries.has(p.country ?? 'BRA') && !club.players.some((x) => x.birth === p.birth), p.name);
    }
  }
});

test('força dos clubes: vem dos pontos de 2024 a 2026, e quem pontuou mais tem elenco mais forte', () => {
  const names = new Set(REAL.clubs.map((c) => c.name)), last = STANDINGS.seasons[0]!, gaps: number[] = [];
  for (const s of STANDINGS.seasons) {
    assert.deepEqual([Object.keys(s.first).length, Object.keys(s.second).length], [20, 20]);
    for (const other of STANDINGS.seasons) if (Math.abs(other.year - s.year) === 1) for (const [club, points] of Object.entries(s.second)) if (club in other.first) gaps.push(points - other.first[club]!);
  }
  assert.equal(gaps.length, 16);
  assert.equal(Math.round(gaps.reduce((a, b) => a + b, 0) / gaps.length), DIVISION_GAP);
  // Dos 40 de 2027, só os quatro que subiram da C não estavam nas duas divisões em 2026.
  assert.deepEqual([...names].filter((n) => !(n in last.first) && !(n in last.second)).sort(), ['Ferroviária', 'Inter de Limeira', 'Maringá', 'Santa Cruz']);
  assert.equal(Object.keys(last.first).filter((n) => !names.has(n)).length, 0);
  // Média dos onze melhores de linha, pela soma dos atributos que não são de goleiro.
  const level = (name: string): number => {
    const outfield = ATTRIBUTES.filter((a) => a !== 'goalkeeping');
    const all = pros(REAL.clubs.findIndex((c) => c.name === name)).map((p) => outfield.reduce((n, a) => n + p.attributes[a], 0) / outfield.length).sort((x, y) => y - x).slice(0, 11);
    return all.reduce((x, y) => x + y, 0) / all.length;
  };
  assert.ok(strengthOf('Flamengo') > strengthOf('São Paulo') && strengthOf('São Paulo') > strengthOf('Coritiba') && pointsOf('Botafogo') > pointsOf('Internacional'));
  assert.ok(level('Flamengo') > level('São Paulo') && level('São Paulo') > level('Vila Nova') && level('Vila Nova') > level('Inter de Limeira'));
});

test('Séries C e D: elencos de 2026 de clubes dessas divisões, sem menor conhecido nem pessoa em dois elencos', () => {
  const divisions = new Map(['Série C', 'Série D'].flatMap((d) => entrants('BRA', d, 2027).map((c) => [c.id, c] as const))), countries = new Set(REAL.countries.map((c) => c.code));
  assert.equal(new Set(LOWER.clubs.map((c) => c.id)).size, LOWER.clubs.length);
  for (const c of LOWER.clubs) {
    assert.ok(divisions.has(c.id), c.id);
    assert.ok(/^2026-\d\d-\d\d$/.test(c.squadAsOf) && c.squadAsOf <= LOWER.readOn && /^https:\/\/((pt|en)\.wikipedia\.org\/wiki\/|[a-z0-9.-]+\.com(\.br)?\/|jornalopiniao\.net\/)/.test(c.source), c.id);
    assert.ok(c.players.length >= 5 && new Set(c.players.map((p) => plain(p.name))).size === c.players.length, c.id);
    // Lista esquecida numa página editada há pouco: o Joinville entrou com o elenco de 2019, de 36,6 anos em média.
    const years = c.players.flatMap((p) => p.birth ? [Number(p.birth.slice(0, 4))] : p.yearGuess ? [p.yearGuess] : []);
    assert.ok(!years.length || 2026 - years.reduce((a, b) => a + b, 0) / years.length <= 35, `${c.id}: elenco velho demais`);
    for (const p of c.players) {
      assert.ok(p.name === p.name.trim() && p.name.length > 1 && [...POSITIONS, 'FB', 'W', 'DF', 'MF', 'FW', '?'].includes(p.pos) && countries.has(p.country ?? 'BRA'), p.name);
      assert.ok(!p.birth || /^\d{4}-\d\d-\d\d$/.test(p.birth) && p.birth >= '1980' && p.birth <= '2008-12-29', p.name);
      assert.ok(!p.yearGuess || !p.birth && p.yearGuess >= 1980 && p.yearGuess <= 2007, p.name);
      // Todo nome real tem prova de ser maior de idade: nascimento, ano ou elenco profissional de pelo menos dois anos antes.
      assert.equal([p.birth, p.yearGuess, p.seenPro].filter(Boolean).length, 1, p.name);
      assert.ok(!p.seenPro || /^202[34]-\d\d-\d\d$/.test(p.seenPro), p.name);
      assert.ok((!p.wikidata || !!p.birth) && (!p.byName || !!p.wikidata) && (p.height === undefined || p.height >= 155 && p.height <= 206), p.name);
    }
    // No plano: os nomes e as datas do arquivo, e inventado só quem falta.
    const i = plan.clubs.findIndex((x) => x.name === divisions.get(c.id)!.name), squad = pros(i), real = squad.filter((p) => p.origin === 'public');
    assert.deepEqual(real.map((p) => p.fullName), c.players.map((p) => p.name));
    for (const [n, p] of c.players.entries()) if (p.birth) assert.equal(real[n]!.birthDate, p.birth);
    assert.ok(squad.length >= 24 && squad.filter((p) => p.position === 'GK').length >= 2, c.id);
    assert.ok(squad.length === 24 || squad.length === real.length || real.filter((p) => p.position === 'GK').length < 2, 'só completa o que falta');
    for (const line of [['RB'], ['LB'], ['CB'], ['DM', 'CM', 'AM'], ['RW', 'LW', 'ST']]) assert.ok(squad.some((x) => line.includes(x.position)), `${c.id} sem ${line}`);
  }
  const everyone = [...REAL.clubs, ...LOWER.clubs, ...ABROAD.clubs].flatMap((c) => c.players);
  const items = everyone.flatMap((p) => p.wikidata ?? []), known = everyone.filter((p) => p.birth).map((p) => `${plain(p.name)}|${p.birth}`);
  assert.equal(new Set(items).size, items.length, 'mesmo item da Wikidata em dois atletas');
  assert.equal(new Set(known).size, known.length, 'mesmo nome e nascimento em dois atletas');
});

test('história: uma por clube, com a data de fundação do mesmo ano, fonte e ídolos conferidos', () => {
  const lower = ['Série C', 'Série D'].flatMap((d) => entrants('BRA', d, 2027)), founded = new Map([...REAL.clubs, ...lower].map((c) => [c.name, 'founded' in c ? c.founded : null]));
  assert.deepEqual(STORIES.map((s) => s.club), [...REAL.clubs, ...lower].map((c) => c.name));
  for (const s of STORIES) {
    assert.ok(s.history.length >= 100 && s.history.length <= 400 && s.source.startsWith('https://'), s.club);
    if (s.foundedOn) assert.equal(Number(s.foundedOn.slice(0, 4)), founded.get(s.club), s.club);
    assert.equal(new Set(s.idols.map((p) => plain(p.name))).size, s.idols.length, s.club);
    // Homônimo em outro clube é comum; no mesmo clube, a tela não saberia quem é quem.
    const squad = new Set(REAL.clubs.find((c) => c.name === s.club)?.players.map((p) => plain(p.name)));
    for (const p of s.idols) {
      assert.ok(!squad.has(plain(p.name)), `${s.club}: ${p.name} está no elenco`);
      assert.ok(/^Q\d+$/.test(p.wikidata ?? '') || p.deceased, `${p.name}: só entra vivo quem foi conferido`);
      assert.ok((p.fromYear === undefined) === (p.toYear === undefined) && (p.fromYear ?? 0) <= (p.toYear ?? 0), p.name);
    }
  }
});

test('treinadores: no máximo um por clube, na ordem do arquivo, com fonte e sem repetir pessoa', () => {
  const clubs = [...REAL.clubs, ...['Série C', 'Série D'].flatMap((d) => entrants('BRA', d, 2027))].map((c) => c.name), names = COACHES.map((c) => c.name);
  assert.deepEqual(COACHES.map((c) => c.club), clubs.filter((c) => COACHES.some((x) => x.club === c)));
  assert.deepEqual(clubs.slice(0, 64).filter((c) => !COACHES.some((x) => x.club === c)), ['Athletic'], 'Séries A, B e C completas, menos quem estava sem treinador');
  assert.equal(new Set(names).size, names.length);
  for (const c of COACHES) assert.ok(c.name.trim() === c.name && c.name.length > 2 && c.source.startsWith('https://'), c.club);
});

test('o plano usa os nomes, as cores e as datas do arquivo, e só inventa a base e quem falta', () => {
  for (const [i, c] of REAL.clubs.entries()) {
    const club = plan.clubs[i]!, squad = pros(i), real = squad.filter((p) => p.origin === 'public');
    assert.deepEqual([club.name, club.shortName, club.primaryColor, club.secondaryColor, club.origin], [c.name, c.short, ...c.colours, 'public']);
    assert.deepEqual(real.map((p) => p.fullName), c.players.map((p) => p.name));
    for (const [n, p] of c.players.entries()) {
      if (p.birth) assert.equal(real[n]!.birthDate, p.birth);
      else if (p.yearGuess) assert.equal(real[n]!.birthDate.slice(0, 4), String(p.yearGuess));
      if (p.height) assert.equal(real[n]!.heightCm, p.height);
    }
    assert.ok(squad.length >= 20 && squad.filter((p) => p.position === 'GK').length >= 2, c.name);
    assert.ok(squad.length === real.length || squad.length === 20 || real.filter((p) => p.position === 'GK').length < 2, 'só completa o que falta');
    for (const line of [['RB', 'LB'], ['CB'], ['DM', 'CM', 'AM'], ['RW', 'LW', 'ST']]) assert.ok(squad.filter((x) => line.includes(x.position)).length >= 2, `${c.name} sem ${line}`);
  }
  // Nenhum menor de verdade: na base, real é só quem está no arquivo do sub-20, e nenhum inventado repete o nome de um atleta real.
  const names = new Set([...REAL.clubs, ...REAL_U20, ...LOWER.clubs, ...ABROAD.clubs].flatMap((c) => c.players.map((p) => plain(p.name))));
  assert.ok(plan.players.every((p) => !['men_u17', 'men_u15'].includes(p.category) || p.origin === undefined));
  for (const [i, c] of REAL.clubs.entries()) {
    const youth = plan.players.filter((p) => p.club === i && p.category === 'men_u20'), real = youth.filter((p) => p.origin), file = REAL_U20.find((x) => x.club === c.name)?.players ?? [];
    assert.deepEqual(real.map((p) => [p.fullName, p.birthDate]), file.map((p) => [p.name, p.birth]), c.name);
    assert.ok(youth.length >= 20 && youth.length <= Math.max(20, file.length + 2) && youth.filter((p) => p.position === 'GK').length >= 2, `${c.name}: ${youth.length}`);
  }
  assert.ok(plan.players.every((p) => p.origin === 'public' || !names.has(plain(p.fullName))));
  assert.equal(new Set(plan.players.map((p) => `${p.fullName}|${p.birthDate}`)).size, plan.players.length, 'a chave dos sorteios é única');
  assert.ok(plan.players.every((p) => ATTRIBUTES.every((a) => p.attributes[a] >= 1 && p.attributes[a] <= 99)));
  for (const c of plan.clubs) assert.equal(c.opening.reduce((n, e) => n + e.cents, 0n), 0n);
});

test('mesma semente, mesmo mundo; outra semente muda as estimativas, nunca os clubes nem os nomes', () => {
  assert.deepEqual(realUniverse('07'), plan);
  const other = realUniverse(8), people = (p: typeof plan) => p.players.filter((x) => x.origin).map((x) => x.fullName);
  assert.deepEqual(people(other), people(plan));
  assert.deepEqual(other.clubs.map((c) => c.name), plan.clubs.map((c) => c.name));
  assert.notDeepEqual(other.players.map((p) => p.attributes), plan.players.map((p) => p.attributes));
  for (const s of [-1, 1.5, 'abc', '']) assert.throws(() => realUniverse(s), RangeError);
});

test('nome real sem data recebe uma sorteada que já dá 18 anos no primeiro dia do mundo', () => {
  for (const seed of [3, 4, 9]) assert.deepEqual(realUniverse(seed).players.filter((p) => p.origin === 'public' && p.birthDate > '2009-01-10').map((p) => `${p.fullName} ${p.birthDate}`), [], `semente ${seed}`);
});

test('setor sem posição exata vai para onde falta gente; quem tem posição não muda', () => {
  const p = (pos: string) => ({ name: pos, pos });
  assert.deepEqual(placeSquad([p('DF'), p('CB'), p('RB'), p('DF'), p('GK')]), ['CB', 'CB', 'RB', 'LB', 'GK']);
  // No mesmo setor, o mais alto vai para o centro; ponta e lateral sem lado nunca viram centroavante nem zagueiro.
  const h = (pos: string, height: number) => ({ ...p(pos), height });
  assert.deepEqual(placeSquad([h('FW', 170), h('FW', 192), h('FW', 176)]), ['RW', 'ST', 'LW']);
  assert.deepEqual(placeSquad([h('W', 195), h('W', 190), h('FB', 194), h('FB', 180)]), ['RW', 'LW', 'RB', 'LB']);
  const godts = ABROAD.clubs.flatMap((c) => placeSquad(c.players).filter((_, i) => c.players[i]!.name === 'Mika Godts'));
  assert.deepEqual(godts, ['LW']);
  assert.deepEqual(placeSquad([p('?'), p('FW')]), ['GK', 'RW']);
});

test('o mundo real nasce no banco e anda: origem, cores, vagas de acesso, treinadores e primeira rodada', async (t) => {
  fakeEngine(t);
  const db = await freshDb(t), u = await foundUniverse(db, 'real', 7, { name: 'Brasil' }), one = async (sql: string) => (await db.query<{ n: string }>(sql)).rows.map((r) => r.n);
  assert.deepEqual([u.totals.clubs, u.totals.leagues], [1349, 72]);
  assert.deepEqual(await one(`SELECT DISTINCT content_origin n FROM clubs.club`), ['public']);
  assert.equal(Number((await one(`SELECT count(*) n FROM players.player WHERE content_origin = 'public'`))[0]), [...REAL.clubs, ...REAL_U20, ...LOWER.clubs, ...ABROAD.clubs].reduce((n, c) => n + c.players.length, 0));
  assert.deepEqual(await one(`SELECT name n FROM competitions.competition ORDER BY id`), ['Série A do Brasil', 'Série B do Brasil', 'Série C do Brasil', 'Série D do Brasil', 'Liga Sub-20 do Brasil', 'Liga Sub-20 do Brasil, Segunda Divisão', 'Liga Sub-17 do Brasil', 'Liga Sub-17 do Brasil, Segunda Divisão', 'Liga Sub-15 do Brasil', 'Liga Sub-15 do Brasil, Segunda Divisão', ...NEIGHBOURS.flatMap((n) => [n.title, ...(n.second ? [n.secondTitle!] : [])]), ...EUROPE.flatMap((n) => n.titles), ...chosen(SINGLE, []).flatMap((n) => [n.first.name, ...(n.second ? [n.second.league.name] : [])]), ...chosen(FAR, []).flatMap((n) => [n.first.name, ...(n.second ? [n.second.league.name] : [])]), ...chosen(WORLD, []).flatMap((n) => [n.title, ...(n.second ? [n.secondTitle!] : [])]), 'Recopa Sul-Americana', ...regulations.UEFA.map((r) => r.name), 'Copa Sub-20 do Brasil', 'Copa Sub-17 do Brasil', 'Copa Sub-15 do Brasil', 'Copa do Brasil', 'Supercopa Rei', ...STATES.map((r) => r.name), 'Copa de la Liga AUF', 'Torneio por grupos da Bolívia', ...['POR', 'ESP', 'ITA', 'NED', 'SWE', 'ENG', 'GER', 'FRA', 'KOR', 'NOR'].flatMap((c) => { const e = [...EUROPE, ...WORLD.map((x) => ({ ...x, cups: [] }))].find((x) => x.code === c)!; return [...e.cups.map((x) => x.regulation.name), ...('playoffs' in e ? e.playoffs ?? [] : 'playoff' in e && e.playoff ? [e.playoff] : []).map((p) => p.regulation.name)]; }), 'Copa Libertadores', 'Copa Sul-Americana', ...regulations.NATIONS.map((r) => r.name)]);
  assert.deepEqual(await one(`SELECT c.tier || ' ' || r.name || ' ' || e.entrants n FROM competitions.edition e JOIN competitions.competition c ON c.id = e.competition_id JOIN competitions.regulation r ON r.id = e.regulation_id
    WHERE c.category = 'men_first' AND c.tier IS NOT NULL AND c.name LIKE '% do Brasil' ORDER BY c.tier`), ['1 Série A 20', '2 Série B 20', '3 Série C 24', '4 Série D 96']);
  // Recopa nas datas da Conmebol, com a volta na casa do campeão da Libertadores; são os outros jogos dos dois que mudam de dia.
  assert.deepEqual(await one(`SELECT x.world_day || ' ' || h.name || ' x ' || a.name n FROM calendar.fixture x JOIN competitions.edition e ON e.id = x.edition_id JOIN competitions.competition c ON c.id = e.competition_id
    JOIN clubs.team s ON s.id = x.home_team_id JOIN clubs.club h ON h.id = s.club_id JOIN clubs.team v ON v.id = x.away_team_id JOIN clubs.club a ON a.id = v.club_id WHERE c.name = 'Recopa Sul-Americana' ORDER BY x.world_day`), ['2027-02-18 Boca Juniors x Palmeiras', '2027-02-25 Palmeiras x Boca Juniors']);
  assert.equal((await one('SELECT count(DISTINCT name) n FROM staff.coach'))[0], '1349');
  assert.deepEqual((await db.query(`SELECT c.name club, s.name FROM staff.coach s JOIN clubs.club c ON c.id = s.club_id WHERE s.content_origin = 'public' ORDER BY c.id`)).rows, COACHES.map(({ club, name }) => ({ club, name })));
  assert.deepEqual(await one(`SELECT c.name n FROM staff.coach s JOIN clubs.club c ON c.id = s.club_id WHERE s.content_origin = 'procedural' AND c.name = ANY('{${REAL.clubs.map((c) => `"${c.name}"`).join()}}')`), ['Athletic']);
  const fla = u.clubIds[REAL.clubs.findIndex((c) => c.name === 'Flamengo')]!, about = (await clubProfile(db, fla))!;
  assert.deepEqual([about.city, about.region, about.foundedOn, about.stadium?.name], ['Rio de Janeiro', 'RJ', '1895-11-17', 'Maracanã']);
  assert.match(about.history!.text, /Zico/);
  assert.deepEqual((await idolsOf(db, fla)).map((p) => p.name), STORIES.find((s) => s.club === 'Flamengo')!.idols.map((p) => p.name));
  // A ficha de quem lê: a carreira do atleta real leva aos clubes do mundo; a do inventado é nula.
  const reader = (await one(`INSERT INTO identity.app_user (handle) VALUES ('leitor') RETURNING id n`))[0]!;
  const [real, made] = [(await one(`SELECT id n FROM players.player WHERE full_name = 'Neymar' AND content_origin = 'public'`))[0]!, (await one(`SELECT id n FROM players.player WHERE content_origin = 'procedural' ORDER BY id LIMIT 1`))[0]!];
  const card = await readPlayer(db, reader, real);
  assert.equal(card.career!.clubs.find((c) => c.name === 'Santos' && c.from === 2009)!.clubId, u.clubIds[REAL.clubs.findIndex((c) => c.name === 'Santos')]);
  assert.equal((await readPlayer(db, reader, made)).career, null);
  await runTo(db, u.universeId, '2027-02-03');
  assert.ok(Number((await one(`SELECT count(*) n FROM matches.match WHERE status = 'completed'`))[0]) >= 10);
});

test('atleta inventado de clube real não chega ao nível dos melhores do mundo', () => {
  const best = (a: object): number => Object.entries(a).filter(([k]) => k !== 'goalkeeping').map(([, x]) => x as number).sort((x, y) => y - x).slice(0, 6).reduce((n, x) => n + x, 0) / 6;
  const field = plan.players.filter((p) => p.category === 'men_first' && p.position !== 'GK'), top = (real: boolean): number[] => field.filter((p) => (p.origin === 'public') === real).map((p) => best(p.attributes)).sort((a, b) => b - a);
  assert.ok(top(false)[0]! < top(true)[19]!, `${top(false)[0]} contra ${top(true)[19]}`);
});
