import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFile } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { promisify } from 'node:util';
import { ATTRIBUTES, CATEGORIES, POSITIONS, PROFILES, defaultUniverse, generateUniverse, smallUniverse, type PlayerPlan, type UniversePlan } from '../src/app/universe/generate.ts';
import { isBlocked, plain } from '../src/app/universe/names.ts';
import { saveUniverse } from '../src/app/universe/save.ts';
import { freshDb, seed } from './support.ts';

const hash = (p: UniversePlan) => createHash('sha256').update(JSON.stringify(p, (_, v: unknown) => (typeof v === 'bigint' ? `${v}n` : v))).digest('hex');
const mean = (l: number[]) => l.reduce((a, b) => a + b, 0) / l.length;
const correlation = (x: number[], y: number[]) => {
  const [mx, my] = [mean(x), mean(y)], s = (f: (i: number) => number) => x.reduce((n, _, i) => n + f(i), 0);
  return s((i) => (x[i]! - mx) * (y[i]! - my)) / Math.sqrt(s((i) => (x[i]! - mx) ** 2) * s((i) => (y[i]! - my) ** 2));
};
const top = (l: string[]) => { const n = new Map<string, number>(); for (const v of l) n.set(v, (n.get(v) ?? 0) + 1); return { distinct: n.size, most: Math.max(...n.values()) }; };
const outfield = (p: PlayerPlan) => mean(ATTRIBUTES.filter((a) => a !== 'goalkeeping').map((a) => p.attributes[a]));
const big = generateUniverse(defaultUniverse, 2027);

test('mesma semente, mesmo plano; outra semente, outro mundo', () => {
  const a = generateUniverse(smallUniverse, 1);
  // Valor fixo: também denuncia diferença entre processos, máquinas e versões. Mude só junto com o gerador.
  assert.equal(hash(a), '7b628724cd50c7c05a5d0306b7f4018cf5de08e24587c04ee84138cad49efae5');
  assert.equal(hash(generateUniverse(structuredClone(smallUniverse), '01')), hash(a));
  const worlds = [1, 2, 3, 4, 5].map((s) => generateUniverse(smallUniverse, s));
  assert.equal(new Set(worlds.map(hash)).size, 5);
  const names = new Set(a.players.map((p) => p.fullName)), cities = new Set(a.clubs.map((c) => c.city));
  for (const w of worlds.slice(1)) {
    assert.ok(w.players.filter((p) => names.has(p.fullName)).length < w.players.length * .02);
    assert.ok(w.clubs.filter((c) => cities.has(c.city)).length <= 1);
  }
});

test('configuração ou semente inválida é recusada', () => {
  for (const c of [{ countries: 0 }, { countries: 2.5 }, { confederations: 3 }, { divisions: 5 }, { clubsPerDivision: 1 }, { startDay: '2027-02-30' }, { startDay: 'x' }, { squads: { men_first: 10, men_u20: 20, men_u17: 20 } }])
    assert.throws(() => generateUniverse({ ...smallUniverse, ...c }, 1), RangeError, JSON.stringify(c));
  for (const s of [-1, 1.5, NaN, 'abc', '']) assert.throws(() => generateUniverse(smallUniverse, s), RangeError);
  const wide = generateUniverse({ ...smallUniverse, countries: 24, divisions: 4, clubsPerDivision: 6, squads: { men_first: 16, men_u20: 16, men_u17: 16 } }, 9);
  assert.equal(new Set(wide.countries.map((c) => c.code)).size, 24);
  assert.equal(new Set(wide.clubs.map((c) => c.shortName)).size, 576);
  assert.equal(generateUniverse({ ...smallUniverse, countries: 1, confederations: 1, divisions: 1, clubsPerDivision: 2 }, 3).clubs.length, 2);
});

test('nomes: únicos, variados e longe dos reais', () => {
  assert.equal(big.players.length, 6 * 28 * 82);
  assert.equal(new Set(big.players.map((p) => plain(p.fullName))).size, big.players.length);
  const [given, family] = [top(big.players.map((p) => p.fullName.split(' ')[0]!)), top(big.players.map((p) => p.fullName.split(' ')[1]!))];
  assert.ok(given.distinct > 1000 && given.most < big.players.length * .004, JSON.stringify(given));
  assert.ok(family.distinct > 3000 && family.most < big.players.length * .0025, JSON.stringify(family));
  for (const key of ['name', 'shortName', 'stadium'] as const) assert.equal(new Set(big.clubs.map((c) => plain(c[key]!))).size, big.clubs.length, key);
  // A lista funciona: sem ela, os mesmos sons produzem lugares e craques reais.
  for (const real of ['Verona', 'Dinamarca', 'Zé Ronaldo', 'Moscou', 'Pelé', 'São Bélgica', 'Novobarcelona']) assert.ok(isBlocked(real), real);
  for (let s = 0; s < 12; s++) {
    const w = generateUniverse(smallUniverse, s);
    for (const n of [...w.players.map((p) => p.fullName), ...w.countries.map((c) => c.name)]) assert.ok(!isBlocked(n), n);
  }
});

test('geografia: países da mesma confederação trocam mais atletas; menores não mudam de país', () => {
  assert.deepEqual([big.confederations.length, big.countries.length, big.clubs.length], [2, 6, 168]);
  const cityOwner = new Map<string, number>();
  for (const c of big.clubs) {
    assert.equal(cityOwner.get(c.city!) ?? c.country, c.country);
    cityOwner.set(c.city!, c.country);
  }
  assert.ok(cityOwner.size < big.clubs.length, 'há clássicos locais');
  const abroad = big.players.filter((p) => p.country !== big.clubs[p.club]!.country);
  const share = abroad.length / big.players.filter((p) => p.category === 'men_first').length;
  assert.ok(share > .05 && share < .2, String(share));
  assert.ok(abroad.every((p) => p.category !== 'men_u17' && Number(p.birthDate.slice(0, 4)) <= 2009));
  const near = abroad.filter((p) => big.countries[p.country]!.confederation === big.countries[big.clubs[p.club]!.country]!.confederation).length;
  assert.ok(near > abroad.length * .55); // dois vizinhos contra três distantes: ao acaso seria 40%
});

test('elencos: posições, idades, alturas e atributos coerentes', () => {
  for (const [i] of big.clubs.entries()) for (const category of CATEGORIES) {
    const squad = big.players.filter((p) => p.club === i && p.category === category);
    assert.equal(squad.length, big.config.squads[category]);
    assert.equal(squad.filter((p) => p.position === 'GK').length, category === 'men_first' ? 3 : 2);
    for (const position of POSITIONS) assert.ok(squad.some((p) => p.position === position));
    for (const p of squad) {
      const age = 2027 - Number(p.birthDate.slice(0, 4));
      assert.ok({ men_first: age >= 18 && age <= 39, men_u20: age >= 17 && age <= 20, men_u17: age >= 15 && age <= 17, men_u15: age >= 14 && age <= 15 }[category]);
    }
  }
  const pro = big.players.filter((p) => p.category === 'men_first');
  const avg = (f: (p: PlayerPlan) => boolean, g: (p: PlayerPlan) => number) => mean(pro.filter(f).map(g));
  for (const p of big.players) {
    if (p.position === 'GK') assert.ok(p.attributes.goalkeeping > p.attributes.finishing && p.secondary.length === 0);
    else assert.ok(p.attributes.goalkeeping <= 18 && !p.secondary.includes(p.position) && !p.secondary.includes('GK'));
  }
  assert.ok(avg((p) => p.position === 'GK', (p) => p.heightCm) > avg((p) => p.position === 'RW', (p) => p.heightCm) + 10);
  assert.ok(avg((p) => p.position === 'ST', (p) => p.attributes.finishing) > avg((p) => p.position === 'CB', (p) => p.attributes.finishing) + 20);
  assert.ok(avg((p) => p.position === 'LW', (p) => p.attributes.pace) > avg((p) => p.position === 'CB', (p) => p.attributes.pace) + 8);
  assert.ok(avg((p) => p.birthDate < '1995', (p) => p.attributes.pace) < avg((p) => p.birthDate > '1998' && p.birthDate < '2003', (p) => p.attributes.pace) - 3);
  assert.equal(new Set(big.players.map((p) => ATTRIBUTES.map((a) => p.attributes[a]).join())).size, big.players.length, 'nenhum perfil de atributos repetido');
  const strength = (c: (typeof CATEGORIES)[number]) => mean(big.players.filter((p) => p.category === c).map(outfield));
  assert.ok(strength('men_first') > strength('men_u20') + 5 && strength('men_u20') > strength('men_u17') + 5);
});

test('clubes melhores têm elencos melhores, sem que todo atleta deles seja melhor', () => {
  const pros = big.clubs.map((_, i) => big.players.filter((p) => p.club === i && p.category === 'men_first' && p.position !== 'GK').map(outfield));
  const r = correlation(big.clubs.map((c) => c.reputation), pros.map(mean));
  assert.ok(r > .85 && r < .999, `correlação ${r}`);
  for (const [i] of big.countries.entries()) {
    const [first, second] = [1, 2].map((tier) => big.leagues.find((l) => l.country === i && l.tier === tier && l.category === 'men_first')!.clubs.flatMap((c) => pros[c]!)) as [number[], number[]];
    assert.ok(mean(first) > mean(second) + 4);
    const cut = mean(first), better = second.filter((v) => v > cut).length / second.length;
    assert.ok(better > .02 && better < .3, `sobreposição ${better}`);
  }
  assert.deepEqual([...new Set(big.clubs.map((c) => c.profile))].sort(), [...PROFILES].sort());
  assert.ok(correlation(big.clubs.map((c) => c.reputation), big.clubs.map((c) => c.foundedYear!)) < -.4, 'clubes grandes tendem a ser antigos');
  assert.ok(correlation(big.clubs.map((c) => c.reputation), big.clubs.map((c) => c.capacity!)) > .8);
});

test('contratos, folha e abertura contábil fazem sentido', () => {
  const day = big.config.startDay;
  for (const [i, c] of big.clubs.entries()) {
    const squad = big.players.filter((p) => p.club === i);
    for (const { contract: k, birthDate, category } of squad) {
      assert.ok(k.from <= day && k.until > day && k.wageCents > 0n);
      assert.ok(Number(k.from.slice(0, 4)) >= c.foundedYear! && Number(k.from.slice(0, 4)) - Number(birthDate.slice(0, 4)) >= (category === 'men_first' ? 16 : 14));
    }
    const payroll = squad.reduce((n, p) => n + p.contract.wageCents, 0n);
    const cash = c.opening.find((e) => e.account === 'cash')!.cents;
    assert.equal(c.opening.reduce((n, e) => n + e.cents, 0n), 0n);
    assert.ok(cash >= payroll * 2n && cash <= payroll * 12n, 'caixa entre dois e doze meses de folha');
  }
  const pro = big.players.filter((p) => p.category === 'men_first' && p.position !== 'GK');
  assert.ok(correlation(pro.map(outfield), pro.map((p) => Number(p.contract.wageCents))) > .6);
  assert.ok(big.players.some((p) => p.contract.until.startsWith('2028')) && big.players.some((p) => p.contract.until.startsWith('2031')));
});

test('estimativa de potencial é faixa com erro, só para a base; não há valor verdadeiro em lugar nenhum', () => {
  for (const p of big.players) {
    assert.equal(p.estimate === undefined, p.category === 'men_first');
    if (p.estimate) assert.ok(p.estimate.low >= 1 && p.estimate.high <= 99 && p.estimate.high - p.estimate.low >= 8 && p.estimate.confidence > 0 && p.estimate.confidence < 1);
    assert.ok(!Object.keys(p).some((k) => /potential|level|ceiling/i.test(k)));
  }
  const confidence = (c: string) => mean(big.players.flatMap((p) => (p.category === c ? [p.estimate!.confidence] : [])));
  assert.ok(confidence('men_u20') > confidence('men_u17'), 'quanto mais novo, menos certeza');
});

test('dois universos no mesmo banco: completos, elegíveis, equilibrados e separados', async (t) => {
  const db = await freshDb(t);
  const plans = [generateUniverse(smallUniverse, 1), generateUniverse(smallUniverse, 1)] as const;
  const saved = await Promise.all(plans.map((p, i) => saveUniverse(db, p, { name: `U${i}`, kind: 'custom' })));
  const [a] = saved;
  assert.deepEqual(a!.totals, { confederations: 2, countries: 2, clubs: 16, teams: 48, players: 800, contracts: 800, leagues: 12, estimates: 512 });
  const n = async (sql: string, args: unknown[] = []) => Number((await db.query<{ n: string }>(`SELECT count(*) n FROM (${sql}) x`, args)).rows[0]!.n);
  assert.notEqual(a!.universeId, saved[1]!.universeId);
  for (const s of saved) {
    const u = [s.universeId];
    // O que está no banco é exatamente o plano, atleta por atleta.
    const { rows } = await db.query<{ row: string }>(
      `SELECT concat_ws('|', p.full_name, p.birth_date, p.position, array_to_string(p.secondary_positions, ','), p.height_cm, p.preferred_foot, c.name, t.category, k.wage_cents_month, k.period, h.pace, h.goalkeeping, h.composure, o.code, e.low, e.high) row
       FROM players.player p JOIN players.attribute_history h ON h.player_id = p.id JOIN world.country o ON o.id = p.country_id JOIN contracts.contract k ON k.player_id = p.id JOIN clubs.club c ON c.id = k.club_id
       JOIN academy.squad_member s ON s.player_id = p.id JOIN clubs.team t ON t.id = s.team_id AND t.club_id = c.id LEFT JOIN academy.potential_estimate e ON e.player_id = p.id AND e.club_id = c.id
       WHERE p.universe_id = $1 ORDER BY p.id`, u);
    assert.deepEqual(rows.map((r) => r.row), plans[0].players.map((p) => [p.fullName, p.birthDate, p.position, p.secondary.join(','), p.heightCm, p.foot, plans[0].clubs[p.club]!.name, p.category, p.contract.wageCents,
      `[${p.contract.from},${p.contract.until})`, p.attributes.pace, p.attributes.goalkeeping, p.attributes.composure, plans[0].countries[p.country]!.code, ...(p.estimate ? [p.estimate.low, p.estimate.high] : [])].join('|')));
    assert.equal(await n(`SELECT p.id FROM players.player p JOIN world.universe u ON u.id = p.universe_id LEFT JOIN contracts.contract k ON k.player_id = p.id AND k.period @> u.current_day WHERE u.id = $1 GROUP BY p.id HAVING count(k.id) <> 1`, u), 0);
    // Cada liga devolvida tem as equipes certas: da categoria, do país e da divisão.
    for (const l of s.leagues) {
      assert.equal(await n(`SELECT 1 FROM competitions.edition e JOIN competitions.competition c ON c.id = e.competition_id JOIN clubs.team t ON t.id = ANY($3) AND t.category = c.category JOIN clubs.club b ON b.id = t.club_id AND b.country_id = c.country_id
        JOIN competitions.rule_set r ON r.id = e.rule_set_id AND r.half_seconds = $4 WHERE e.id = $2 AND c.id = $1 AND c.format = 'league' AND c.tier = $5 AND e.season = '2027'`, [l.competitionId, l.editionId, l.teamIds, l.category === 'men_u17' ? 2400 : 2700, l.tier]), 4);
    }
  }
  assert.equal(await n('SELECT club_id FROM finance.entry GROUP BY club_id HAVING sum(amount_cents) = 0 AND count(*) >= 3'), 32);
  assert.equal(await n(`SELECT DISTINCT data->>'clubId' FROM platform.event WHERE type = 'finance.transaction_posted'`), 32);
  assert.equal(await n('SELECT 1 FROM competitions.rule_set'), 3); // catálogo comum
  // As poucas ligações que o banco não prende por universo_id.
  assert.equal(await n('SELECT 1 FROM academy.potential_estimate e JOIN players.player p ON p.id = e.player_id JOIN clubs.club c ON c.id = e.club_id WHERE c.universe_id <> p.universe_id'), 0);
  // Todo sub-17 passa pelo gatilho real de escalação.
  await db.query(`WITH f AS (INSERT INTO calendar.fixture (universe_id, home_team_id, away_team_id, world_day)
      SELECT t.universe_id, t.id, (SELECT min(x.id) FROM clubs.team x WHERE x.universe_id = t.universe_id AND x.category = 'men_u17' AND x.id <> t.id), DATE '2027-02-01' + (row_number() OVER ())::int FROM clubs.team t WHERE t.category = 'men_u17' RETURNING id)
    INSERT INTO matches.match (fixture_id, engine_rules_version, seed, half_seconds, max_substitutions, pitch_length_m, pitch_width_m, surface) SELECT id, 1, 1, 2400, 9, 100, 64, 'dry_grass' FROM f`);
  const lined = await db.query(`INSERT INTO matches.lineup SELECT m.id, 0, row_number() OVER (PARTITION BY m.id ORDER BY s.player_id), s.player_id, 7, 4, .5
    FROM matches.match m JOIN calendar.fixture f ON f.id = m.fixture_id JOIN academy.squad_member s ON s.team_id = f.home_team_id AND s.period @> f.world_day`);
  assert.equal(lined.rowCount, 2 * 16 * 16);
});

test('gravação é tudo ou nada', async (t) => {
  const db = await freshDb(t);
  const tiny = generateUniverse({ ...smallUniverse, countries: 1, confederations: 1, divisions: 1, clubsPerDivision: 2 }, 5);
  const rows = async () => (await db.query<{ n: number }>('SELECT (SELECT count(*) FROM world.universe)::int + (SELECT count(*) FROM players.player)::int + (SELECT count(*) FROM finance.entry)::int n')).rows[0]!.n;
  const unbalanced = structuredClone(tiny);
  unbalanced.clubs[1]!.opening[0]!.cents += 1n; // só o gatilho do commit percebe
  await assert.rejects(saveUniverse(db, unbalanced), /not balanced/);
  assert.equal(await rows(), 0);
  await saveUniverse(db, tiny);
  const other = structuredClone(tiny);
  other.ruleSets[2]!.halfSeconds = 1800;
  const before = await rows();
  await assert.rejects(saveUniverse(db, other), /outros valores/);
  assert.equal(await rows(), before);
});

test('migração 0008 preserva o que existia e recusa perfis inválidos', async (t) => {
  const db = await freshDb(t);
  await db.query(`ALTER TABLE players.player DROP COLUMN position CASCADE, DROP COLUMN secondary_positions CASCADE;
    ALTER TABLE clubs.club DROP COLUMN reputation, DROP COLUMN profile, DROP COLUMN primary_color CASCADE, DROP COLUMN secondary_color CASCADE, DROP COLUMN city, DROP COLUMN founded_year, DROP COLUMN stadium_name CASCADE, DROP COLUMN stadium_capacity CASCADE;
    ALTER TABLE competitions.competition DROP COLUMN tier CASCADE, DROP COLUMN format CASCADE; DROP INDEX academy.squad_member_team`);
  const s = await seed(db);
  await db.query(`INSERT INTO competitions.competition (universe_id, name, category) VALUES ($1,'Antiga','men_first')`, [s.universe]);
  await db.query(await readFile(new URL('../migrations/0008_universe_profile.sql', import.meta.url), 'utf8'));
  const old = await db.query(`SELECT count(*)::int n, min(position) p FROM players.player WHERE secondary_positions = '{}'`);
  assert.deepEqual(old.rows, [{ n: 32, p: 'CM' }]);
  assert.deepEqual((await db.query('SELECT DISTINCT reputation, city, founded_year, stadium_name FROM clubs.club')).rows, [{ reputation: 50, city: null, founded_year: null, stadium_name: null }]);
  assert.deepEqual((await db.query('SELECT tier, format FROM competitions.competition')).rows, [{ tier: null, format: 'league' }]);
  const bad = (sql: string) => assert.rejects(db.query(sql), (e) => { assert.equal((e as { code?: string }).code, '23514', sql); return true; });
  for (const v of [`position = 'SW'`, `secondary_positions = '{CM}'`, `secondary_positions = '{GK}'`, `secondary_positions = '{XX}'`, `secondary_positions = '{NULL}'`, `secondary_positions = '{RB,LB,CB,ST}'`, `position = 'GK', secondary_positions = '{CB}'`])
    await bad(`UPDATE players.player SET ${v}`);
  for (const v of ['reputation = 0', 'reputation = 101', `profile = 'x'`, `primary_color = 'red'`, 'secondary_color = primary_color', `stadium_name = 'X'`]) await bad(`UPDATE clubs.club SET ${v}`);
  await bad(`UPDATE competitions.competition SET format = 'cup', tier = 1`);
  await db.query(`UPDATE players.player SET position = 'LB', secondary_positions = '{CB,LW}'`);
  await db.query(`INSERT INTO competitions.competition (universe_id, name, category, format) VALUES ($1,'Taça','men_first','cup')`, [s.universe]);
});

test('linha de comando cria o universo e explica o erro', async (t) => {
  const db = await freshDb(t);
  const url = new URL(process.env['WFE_TEST_DATABASE_URL']!);
  url.pathname = `/${(await db.query<{ d: string }>('SELECT current_database() d')).rows[0]!.d}`;
  const run = (...args: string[]) => promisify(execFile)(process.execPath, [new URL('../src/app/universe/create.ts', import.meta.url).pathname, ...args], { env: { ...process.env, WFE_DATABASE_URL: url.href } });
  const { stdout } = await run('--name', 'Aurora', '--seed', '7', '--countries', '1', '--divisions', '1', '--clubs', '2');
  assert.match(stdout, /"Aurora" criado com a semente 7/);
  assert.match(stdout, /players\D+164/);
  await assert.rejects(run('--name', 'X', '--seed', '7', '--countries', '99'), (e) => { assert.match((e as { stderr: string }).stderr, /countries deve ser/); return true; });
  assert.deepEqual((await db.query('SELECT name FROM world.universe')).rows, [{ name: 'Aurora' }]);
});
