import { chosen } from '../src/app/universe/leagues.ts';
import { regulations } from '../src/modules/competitions/contract.ts';
import { STATES } from '../src/modules/competitions/states.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import { entrants } from '../src/app/universe/clubs/index.ts';
import { ABROAD, COACHES, FILLED, LOWER, REAL, REAL_U20, SOUTH, STORIES } from '../src/app/universe/real.ts';
import { EUROPE, SINGLE } from '../src/app/universe/real-europe.ts';
import { NEIGHBOURS } from '../src/app/universe/real-neighbours.ts';
import { FAR, WORLD } from '../src/app/universe/real-world.ts';
import { clubProfile } from '../src/modules/clubs/contract.ts';
import { idolsOf } from '../src/modules/staff/contract.ts';
import { player as readPlayer } from '../src/app/reads.ts';
import { foundUniverse } from '../src/app/world/found.ts';
import { freshDb } from './support.ts';
import { fakeEngine, runTo } from './world-support.ts';

// O mundo real criado no banco. Fica separado de real.test.ts para os dois caberem no tempo do GitHub.
test('o mundo real nasce no banco e anda: origem, cores, vagas de acesso, treinadores e primeira rodada', async (t) => {
  fakeEngine(t);
  const db = await freshDb(t), u = await foundUniverse(db, 'real', 7, { name: 'Brasil' }), one = async (sql: string) => (await db.query<{ n: string }>(sql)).rows.map((r) => r.n);
  assert.deepEqual([u.totals.clubs, u.totals.leagues], [1994, 112]);
  assert.deepEqual(await one(`SELECT DISTINCT content_origin n FROM clubs.club`), ['public']);
  // Mundo novo já tem quem contratar de graça: sem estes, a lista de atletas sem clube nascia vazia.
  assert.equal((await one(`SELECT count(*) n FROM players.player p WHERE NOT p.outside AND p.birth_date < '2009-01-01' AND NOT EXISTS (SELECT 1 FROM contracts.contract c WHERE c.player_id = p.id)`))[0], '320');
  assert.equal(Number((await one(`SELECT count(*) n FROM players.player WHERE content_origin = 'public'`))[0]), [...REAL.clubs, ...REAL_U20, ...LOWER.clubs, ...ABROAD.clubs, ...SOUTH.clubs, ...FILLED.clubs].reduce((n, c) => n + c.players.length, 0));
  assert.deepEqual(await one(`SELECT name n FROM competitions.competition ORDER BY id`), ['Série A do Brasil', 'Série B do Brasil', 'Série C do Brasil', 'Série D do Brasil', 'Liga Sub-20 do Brasil', 'Liga Sub-20 do Brasil, Segunda Divisão', 'Liga Sub-17 do Brasil', 'Liga Sub-17 do Brasil, Segunda Divisão', 'Liga Sub-15 do Brasil', 'Liga Sub-15 do Brasil, Segunda Divisão', ...NEIGHBOURS.flatMap((n) => [n.title, ...(n.second ? [n.secondTitle!] : [])]), ...EUROPE.flatMap((n) => n.titles), ...chosen(SINGLE, []).flatMap((n) => [n.first.name, ...(n.second ? [n.second.league.name] : [])]), ...chosen(FAR, []).flatMap((n) => [n.first.name, ...(n.second ? [n.second.league.name] : [])]), ...chosen(WORLD, []).flatMap((n) => [n.title, ...(n.second ? [n.secondTitle!] : [])]), /* as divisões que entram do catálogo para todo clube de copa ter liga */ 'Campeonato Tocantinense', 'Campeonato Rondoniense', 'Campeonato Mato-Grossense', 'National League', 'National 1', 'National 1 (FRA)', 'National 1 (FRA, 2)', 'National 2', 'National 2 (FRA)', 'National 2 (FRA, 2)', 'National 2 (FRA, 3)', 'National 2 (FRA, 4)', 'Tweede Divisie', 'Derde Divisie', 'Derde Divisie (NED)', 'Kategoria Superiore', 'Primeira Divisão', 'Premier Liga', 'Premier Liga (AZE)', 'Premijer Liga', 'Primeira Liga', 'Primeira Divisão (CYP)', 'Veikkausliiga', 'Erovnuli Liga', 'Football League', 'Ligat ha’Al', 'Premier Liga (KAZ)', 'TOPLYGA', 'Virslīga', 'Primeira Liga (SVK)', 'PrvaLiga', 'Recopa Sul-Americana', ...regulations.UEFA.map((r) => r.name), 'Copa Sub-20 do Brasil', 'Copa Sub-17 do Brasil', 'Copa Sub-15 do Brasil', 'Copa do Brasil', 'Supercopa Rei', ...STATES.map((r) => r.name), 'Copa de la Liga AUF', 'Torneio por grupos da Bolívia', ...['POR', 'ESP', 'ITA', 'NED', 'SWE', 'ENG', 'GER', 'FRA', 'KOR', 'NOR'].flatMap((c) => { const e = [...EUROPE, ...WORLD.map((x) => ({ ...x, cups: [] }))].find((x) => x.code === c)!; return [...e.cups.map((x) => x.regulation.name), ...('playoffs' in e ? e.playoffs ?? [] : ['playoff' in e ? e.playoff : undefined, 'lower' in e ? e.lower?.playoff : undefined].flatMap((p) => (p ? [p] : []))).map((p) => p.regulation.name)]; }), 'Copa da Rússia', 'Repescagem da Premier Liga da Rússia A', 'Repescagem da Premier Liga da Rússia B', 'Copa Libertadores', 'Copa Sul-Americana', ...regulations.NATIONS.map((r) => r.name)]);
  assert.deepEqual(await one(`SELECT c.tier || ' ' || r.name || ' ' || e.entrants n FROM competitions.edition e JOIN competitions.competition c ON c.id = e.competition_id JOIN competitions.regulation r ON r.id = e.regulation_id
    WHERE c.category = 'men_first' AND c.tier IS NOT NULL AND c.name LIKE '% do Brasil' ORDER BY c.tier`), ['1 Série A 20', '2 Série B 20', '3 Série C 24', '4 Série D 96']);
  // Recopa nas datas da Conmebol, com a volta na casa do campeão da Libertadores; são os outros jogos dos dois que mudam de dia.
  assert.deepEqual(await one(`SELECT x.world_day || ' ' || h.name || ' x ' || a.name n FROM calendar.fixture x JOIN competitions.edition e ON e.id = x.edition_id JOIN competitions.competition c ON c.id = e.competition_id
    JOIN clubs.team s ON s.id = x.home_team_id JOIN clubs.club h ON h.id = s.club_id JOIN clubs.team v ON v.id = x.away_team_id JOIN clubs.club a ON a.id = v.club_id WHERE c.name = 'Recopa Sul-Americana' ORDER BY x.world_day`), ['2027-02-18 Boca Juniors x Palmeiras', '2027-02-25 Palmeiras x Boca Juniors']);
  assert.equal((await one('SELECT count(DISTINCT name) n FROM staff.coach'))[0], '1994');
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
  // Uma semana de jogos basta para ver o mundo andar; o mês inteiro deixava o arquivo no limite de tempo do GitHub.
  await runTo(db, u.universeId, '2027-01-18');
  assert.ok(Number((await one(`SELECT count(*) n FROM matches.match WHERE status = 'completed'`))[0]) >= 10);
});

test('mundo real: quase nenhum clube sem jogo nos primeiros 30 dias, ninguém com menos de três dias de descanso, nenhum dia duplo', async (t) => {
  fakeEngine(t);
  const db = await freshDb(t);
  await foundUniverse(db, 'real', 7, { name: 'Brasil' });
  const { rows: [idle] } = await db.query<{ n: string }>(`SELECT count(*) n FROM clubs.team tm WHERE tm.club_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM calendar.fixture f WHERE f.universe_id = tm.universe_id AND (f.home_team_id = tm.id OR f.away_team_id = tm.id) AND f.world_day BETWEEN '2027-01-10' AND '2027-02-08')`);
  assert.ok(Number(idle!.n) <= 2, `${idle!.n} clubes sem jogo nos primeiros 30 dias`);
  const { rows: tight } = await db.query(`SELECT 1 FROM (SELECT world_day - lag(world_day) OVER (PARTITION BY team_id ORDER BY world_day) gap FROM calendar.team_day) x WHERE gap < 3`);
  assert.equal(tight.length, 0);
  const { rows: double } = await db.query(`SELECT 1 FROM (SELECT team_id, world_day FROM calendar.team_day GROUP BY 1, 2 HAVING count(*) > 1) x`);
  assert.equal(double.length, 0);
});
