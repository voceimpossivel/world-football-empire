import test from 'node:test';
import assert from 'node:assert/strict';
import { inTx, type Db } from '../src/platform/db.ts';
import { compare, fingerprint } from '../src/platform/fingerprint.ts';
import { plain } from '../src/app/universe/names.ts';
import { defaultUniverse, smallUniverse } from '../src/app/universe/generate.ts';
import type { SavedUniverse } from '../src/app/universe/save.ts';
import { updateEstimates } from '../src/modules/academy/contract.ts';
import { createTableRule, recordResult } from '../src/modules/competitions/contract.ts';
import { scheduleEdition } from '../src/modules/calendar/contract.ts';
import { freshDb, seed, walkTo } from './support.ts';
import { census, develop, liveYear, mean, turn, world } from './season-support.ts';

const n = async (db: Db, sql: string, args: unknown[] = []) => Number((await db.query<{ n: string }>(`SELECT count(*) n FROM (${sql}) x`, args)).rows[0]!.n);
const state = (db: Db) => inTx(db, async (tx) => { await tx.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ'); return fingerprint(tx); });
/** O universo inteiro descrito por nomes, sem ids: dois mundos iguais dão o mesmo texto. */
const story = async (db: Db, universe: string) => (await db.query<{ row: string }>(
  `SELECT concat_ws('|', p.full_name, p.birth_date, p.position, p.height_cm, p.retired_on, k.code,
     (SELECT string_agg(concat_ws(',', c.name, x.period, x.wage_cents_month), ';' ORDER BY x.period) FROM contracts.contract x JOIN clubs.club c ON c.id = x.club_id WHERE x.player_id = p.id),
     (SELECT string_agg(concat_ws(',', c.name, t.category, s.period), ';' ORDER BY s.period) FROM academy.squad_member s JOIN clubs.team t ON t.id = s.team_id JOIN clubs.club c ON c.id = t.club_id WHERE s.player_id = p.id),
     (SELECT string_agg(concat_ws(',', c.name, d.season, d.kind, d.reason, d.control, d.to_category), ';' ORDER BY d.season, c.name) FROM contracts.season_decision d JOIN clubs.club c ON c.id = d.club_id WHERE d.player_id = p.id),
     (SELECT string_agg(concat_ws(',', c.name, e.estimated_on, e.low, e.high), ';' ORDER BY e.estimated_on, c.name) FROM academy.potential_estimate e JOIN clubs.club c ON c.id = e.club_id WHERE e.player_id = p.id),
     (SELECT string_agg(h.effective_on || ':' || h.pace || ',' || h.composure, ';' ORDER BY h.effective_on) FROM players.attribute_history h WHERE h.player_id = p.id), g.seed) "row"
   FROM players.player p JOIN world.country k ON k.id = p.country_id LEFT JOIN academy.growth_profile g ON g.player_id = p.id WHERE p.universe_id = $1 ORDER BY p.full_name COLLATE "C", p.birth_date`, [universe])).rows.map((r) => r.row);

test('vinte viradas: as novas gerações repõem os craques, e os clubes continuam diferentes entre si', async (t) => {
  const db = await freshDb(t), w = await world(db, smallUniverse, 2);
  const sd = (l: number[]): number => Math.sqrt(mean(l.map((x) => (x - mean(l)) ** 2)));
  const look = async (day: string) => {
    const pro = (await census(db, w.universeId, day)).filter((p) => p.category === 'men_first'), clubs = [...new Set(pro.map((p) => p.club))];
    return { best: mean(pro.map((p) => p.level).sort((a, b) => b - a).slice(0, 5)), spread: sd(pro.map((p) => p.level)), clubs: sd(clubs.map((c) => mean(pro.filter((p) => p.club === c).map((p) => p.level)))) };
  };
  const from = await look(smallUniverse.startDay);
  for (let year = 2027; year < 2047; year++) await liveYear(db, w.universeId, year);
  const to = await look('2047-01-01');
  t.diagnostic(JSON.stringify({ from, to }));
  // Com a calibração antiga: cinco melhores 7 pontos abaixo do começo, desvio de 5,3 e 3,5 entre clubes.
  assert.ok(from.best - to.best < 5 && to.spread > 6 && to.clubs > 4.2);
});

test('dez viradas sem jogos: população, elencos, idades, contratos e nível continuam saudáveis', async (t) => {
  const db = await freshDb(t), w = await world(db, smallUniverse, 1), human = w.clubIds[2]!;
  await db.query(`UPDATE clubs.club SET control = 'human' WHERE id = $1`, [human]);
  const start = await census(db, w.universeId, smallUniverse.startDay), level = mean(start.filter((p) => p.category === 'men_first').map((p) => p.level));
  const totals: number[] = [];
  for (let year = 2027; year < 2037; year++) {
    const { summary: s, ms } = await liveYear(db, w.universeId, year), all = await census(db, w.universeId, `${year + 1}-01-01`);
    const teams = new Map<string, typeof all>(), pro = all.filter((p) => p.category === 'men_first');
    for (const p of all) if (p.team) teams.set(p.team, [...(teams.get(p.team) ?? []), p]);
    assert.equal(teams.size, 48);
    for (const l of teams.values()) {
      const c = l[0]!.category!, [lo, hi, oldest] = c === 'men_first' ? [20, 28, 99] : [16, 24, c === 'men_u20' ? 20 : 17];
      const keepers = l.filter((p) => p.position === 'GK').length;
      assert.ok(l.length >= lo && l.length <= hi && keepers >= 2 && l.every((p) => p.age <= oldest && p.wage > 0), `${year} ${l[0]!.club} ${c}: ${l.length} atletas, ${keepers} goleiros`);
    }
    assert.ok(all.every((p) => p.deals === (p.team ? 1 : 0)), 'um contrato para quem tem clube, nenhum para quem está livre');
    assert.equal(new Set(all.map((p) => p.id)).size, all.length, 'ninguém em duas equipes');
    assert.deepEqual([s.players, s.freeAgents, s.replayed], [all.length, all.filter((p) => !p.team).length, false]);
    assert.ok(Math.abs(mean(pro.map((p) => p.level)) - level) < 3, `nível ${mean(pro.map((p) => p.level))} contra ${level}`);
    const share = (lo: number, hi: number) => pro.filter((p) => p.age >= lo && p.age <= hi).length / pro.length;
    assert.ok(share(16, 24) > .25 && share(16, 24) < .6 && share(25, 29) > .2 && share(30, 33) < .35 && share(34, 60) < .15);
    assert.ok(all.every((p) => p.age >= 14 && p.age <= 44));
    totals.push(all.length);
    const d = (c: string) => { const l = all.filter((p) => p.category === c); return `${l.length} (nível ${mean(l.map((p) => p.level)).toFixed(1)}, idade ${mean(l.map((p) => p.age)).toFixed(1)})`; };
    t.diagnostic(`${year + 1}: ${all.length} atletas; pro ${d('men_first')}, sub-20 ${d('men_u20')}, sub-17 ${d('men_u17')}, livres ${s.freeAgents}; saíram ${s.retired}, entraram ${s.newPlayers}; ${ms} ms`);
  }
  assert.ok(Math.max(...totals) / Math.min(...totals) < 1.15, `população entre ${Math.min(...totals)} e ${Math.max(...totals)}`);

  // Nada do passado foi apagado: todo atleta que existiu continua lá, com contrato e elenco de origem.
  assert.equal(await n(db, 'SELECT 1 FROM players.player WHERE id = ANY($1)', [w.playerIds]), 800);
  assert.equal(await n(db, 'SELECT DISTINCT player_id FROM academy.squad_member WHERE player_id = ANY($1)', [w.playerIds]), 800);
  assert.equal(await n(db, `SELECT 1 FROM contracts.contract WHERE player_id = ANY($1) AND period @> DATE '2027-06-01'`, [w.playerIds]), 800);
  assert.equal(await n(db, `SELECT 1 FROM players.player p JOIN contracts.contract c ON c.player_id = p.id WHERE upper(c.period) > p.retired_on`), 0);
  const names = (await db.query<{ full_name: string }>('SELECT full_name FROM players.player')).rows.map((r) => plain(r.full_name));
  assert.equal(new Set(names).size, names.length);
  assert.equal(await n(db, 'SELECT 1 FROM players.player p LEFT JOIN academy.growth_profile g ON g.player_id = p.id WHERE g.player_id IS NULL'), 0);

  // Clube de pessoa: tudo que o jogo fez no lugar dela está escrito, e nenhuma renovação passou do mínimo.
  const mine = (await db.query<{ season: number; kind: string; reason: string; to: string | null; control: string }>('SELECT season, kind, reason, to_category "to", control FROM contracts.season_decision WHERE club_id = $1', [human])).rows;
  assert.ok(mine.length > 100 && mine.every((d) => d.control === 'human'));
  assert.ok(mine.filter((d) => d.kind === 'renewed' || d.kind === 'signed').every((d) => d.reason === 'minimum_squad'));
  assert.ok(mine.some((d) => d.kind === 'not_renewed' && d.reason === 'no_human_decision'));
  assert.equal(await n(db, `SELECT 1 FROM contracts.season_decision WHERE club_id <> $1 AND (control = 'human' OR reason = 'no_human_decision')`, [human]), 0);
  // Todo contrato que nasceu numa virada tem decisão com o mesmo prazo e salário.
  assert.equal(await n(db, `SELECT 1 FROM contracts.contract c LEFT JOIN contracts.season_decision d ON d.player_id = c.player_id AND d.club_id = c.club_id AND make_date(d.season + 1, 1, 1) = lower(c.period)
    AND d.wage_cents_month = c.wage_cents_month WHERE lower(c.period) > '2027-12-31' AND (d.player_id IS NULL OR d.contract_until < upper(c.period))`), 0);
  assert.equal(await n(db, `SELECT 1 FROM contracts.season_decision WHERE (reason IN ('minimum_squad', 'position_need', 'potential') AND kind IN ('not_renewed', 'released')) OR (kind = 'retired') <> (reason = 'career_end')`), 0);
  // Sem gols, nenhuma liga terminou: nada novo foi criado, e o motivo ficou registrado todo ano.
  assert.equal(await n(db, 'SELECT 1 FROM competitions.edition'), 12);
  assert.equal(await n(db, `SELECT 1 FROM competitions.season_hold WHERE waiting_season = '2027' AND reason = 'unfinished_editions'`), 10 * 2 * 3);
});

test('mesma semente, mesma história, mesmo com queda no meio, ids diferentes e outros universos no banco', async (t) => {
  const db = await freshDb(t), a = await world(db, smallUniverse, 5), other = await world(db, smallUniverse, 6), b = await world(db, smallUniverse, 5);
  const others = await story(db, other.universeId);
  for (const year of [2027, 2028]) for (const w of [a, b]) {
    await develop(db, w.universeId, year, 45);
    const day = `${year}-12-31`;
    await inTx(db, (tx) => updateEstimates(tx, w.universeId, `${year}-12-20`, 5));
    await walkTo(db, w.universeId, day);
    if (w === b) {
      const before = await state(db);
      // O servidor corta a conexão depois de todo o trabalho e antes do COMMIT. A repetição usa outros ids.
      await assert.rejects(inTx(db, async (tx) => {
        const { turnSeason } = await import('../src/app/world/season.ts');
        assert.equal((await turnSeason(tx, w.universeId, day)).replayed, false);
        await db.query('SELECT pg_terminate_backend($1, 5000)', [(await tx.query<{ pid: number }>('SELECT pg_backend_pid() pid')).rows[0]!.pid]);
      }));
      assert.deepEqual(compare(before, await state(db)), []);
    }
    // Duas chamadas ao mesmo tempo: uma vira, a outra devolve o mesmo resumo.
    const both = await Promise.all([turn(db, w.universeId, day), turn(db, w.universeId, day)]);
    assert.deepEqual(both.map((r) => r.replayed).sort(), [false, true]);
    assert.deepEqual({ ...both[0], replayed: true }, { ...both[1], replayed: true });
    const once = await state(db);
    assert.equal((await turn(db, w.universeId, day)).replayed, true);
    assert.deepEqual(compare(once, await state(db)), []);
  }
  const [x, y] = [await story(db, a.universeId), await story(db, b.universeId)];
  assert.ok(x.length > 1000);
  assert.deepEqual(x, y);
  assert.deepEqual(await story(db, other.universeId), others, 'o universo que não virou continua intocado');
  assert.equal(await n(db, `SELECT 1 FROM contracts.contract k JOIN clubs.club c ON c.id = k.club_id JOIN players.player p ON p.id = k.player_id WHERE c.universe_id <> p.universe_id`), 0);
});

/** Inscreve e agenda as ligas do primeiro ano, como a fundação do mundo faz. */
async function openLeagues(db: Db, w: SavedUniverse): Promise<void> {
  await inTx(db, async (tx) => {
    for (const l of w.leagues) {
      const pro = l.category === 'men_first', slots = [pro && l.tier > 1 ? 1 : 0, pro && l.tier < 2 ? 1 : 0] as const;
      const rule = await createTableRule(tx, { name: `teste ${slots.join('-')}`, version: 1, pointsWin: 3, pointsDraw: 1, tiebreakers: ['goal_difference'], promotionSlots: slots[0], relegationSlots: slots[1] });
      await tx.query('UPDATE competitions.edition SET table_rule_id = $2, draw_seed = 9 WHERE id = $1', [l.editionId, rule]);
      await tx.query(`INSERT INTO competitions.entry (edition_id, universe_id, category, team_id, seed) SELECT $1, $2, $3, id, k FROM unnest($4::bigint[]) WITH ORDINALITY x(id, k)`, [l.editionId, w.universeId, l.category, l.teamIds]);
      await scheduleEdition(tx, l.editionId, { from: '2027-02-01', to: '2027-11-30' });
    }
  });
}
type Fx = { editionId: string; round: number; slot: number; attempt: 1; homeTeamId: string; awayTeamId: string };
const games = async (db: Db, season: string) => (await db.query<Fx>(`SELECT edition_id "editionId", round, slot, attempt, home_team_id "homeTeamId", away_team_id "awayTeamId" FROM calendar.fixture f
  JOIN competitions.edition e ON e.id = f.edition_id WHERE e.season = $1 ORDER BY edition_id, round, slot`, [season])).rows;
const play = (db: Db, list: Fx[]) => inTx(db, async (tx) => { for (const [i, g] of list.entries()) await recordResult(tx, { ...g, homeScore: i * 7 % 5, awayScore: i * 3 % 4 }); });

test('competições: base acompanha a divisão do profissional, e a edição que não terminou segura só o próprio país e categoria', async (t) => {
  const db = await freshDb(t), w = await world(db, smallUniverse, 3);
  await openLeagues(db, w);
  const stuck = w.leagues.find((l) => l.category === 'men_u17')!, all = await games(db, '2027'), late = all.find((g) => g.editionId === stuck.editionId)!;
  await play(db, all.filter((g) => g !== late));
  await walkTo(db, w.universeId, '2027-12-31');
  const s = await turn(db, w.universeId, '2027-12-31');
  assert.equal(s.editions, 15, 'dez ligas e a primeira copa de cada país e categoria, menos a parada');
  assert.deepEqual(s.held, [{ countryId: stuck.countryId, category: 'men_u17', waitingSeason: '2027', openEditions: 1 }]);
  const clubs = async (season: string, country: string, category: string, tier: number) => (await db.query<{ c: string }>(
    `SELECT t.club_id c FROM competitions.entry n JOIN competitions.edition e ON e.id = n.edition_id JOIN competitions.competition c ON c.id = e.competition_id JOIN clubs.team t ON t.id = n.team_id
     WHERE e.season = $1 AND c.country_id = $2 AND c.category = $3 AND c.tier = $4 ORDER BY t.club_id`, [season, country, category, tier])).rows.map((r) => r.c);
  for (const country of w.countryIds) {
    const top = await clubs('2028', country, 'men_first', 1), before = await clubs('2027', country, 'men_first', 1);
    assert.equal(top.filter((c) => !before.includes(c)).length, 1, 'um clube subiu');
    assert.deepEqual(await clubs('2028', country, 'men_u20', 1), top);
    assert.deepEqual(await clubs('2028', country, 'men_u17', 1), country === stuck.countryId ? [] : top);
  }
  // As ligas das duas divisões e a copa de cada categoria de base têm todos os clubes do país, cada um uma vez.
  for (const [country, category] of w.countryIds.flatMap((c) => [[c, 'men_u20'], [c, 'men_u17']] as const)) if (country !== stuck.countryId || category !== 'men_u17') {
    const all = [...await clubs('2028', country, category, 1), ...await clubs('2028', country, category, 2)];
    assert.equal(new Set(all).size, 8);
    assert.equal(all.length, 8);
    assert.equal(await n(db, `SELECT 1 FROM competitions.entry n JOIN competitions.edition e ON e.id = n.edition_id JOIN competitions.competition c ON c.id = e.competition_id WHERE c.format = 'cup' AND e.season = '2028' AND c.country_id = ${country} AND c.category = '${category}'`), 8);
  }
  const span = (await db.query(`SELECT min(world_day)::text a, max(world_day)::text b FROM calendar.fixture WHERE world_day > '2027-12-31'`)).rows[0];
  assert.deepEqual(span, { a: '2028-02-01', b: '2028-11-30' });
  assert.equal(await n(db, `SELECT 1 FROM (SELECT world_day - lag(world_day) OVER (PARTITION BY team_id ORDER BY world_day) d FROM calendar.team_day) x WHERE d < 3`), 0);
  // Todo mundo tem elenco no dia da estreia, e o banco aceita a escalação de cada equipe.
  await db.query(`INSERT INTO matches.match (fixture_id, engine_rules_version, seed, half_seconds, max_substitutions, pitch_length_m, pitch_width_m, surface)
    SELECT id, 1, 1, 60, 5, 105, 68, 'dry_grass' FROM calendar.fixture WHERE world_day = '2028-02-01'`);
  const lined = await db.query(`INSERT INTO matches.lineup (match_id, side, roster_index, player_id, max_speed, accel, stamina) SELECT m.id, x.side, row_number() OVER (PARTITION BY m.id, x.side ORDER BY s.player_id), s.player_id, 7, 4, .5
    FROM matches.match m JOIN calendar.fixture f ON f.id = m.fixture_id CROSS JOIN LATERAL (VALUES (0, f.home_team_id), (1, f.away_team_id)) x (side, team) JOIN academy.squad_member s ON s.team_id = x.team AND s.period @> f.world_day`);
  assert.ok(lined.rowCount! >= 7 * 4 * 16);
  const event = (await db.query<{ data: Record<string, unknown> }>(`SELECT data FROM platform.event WHERE type = 'world.season_ended'`)).rows;
  assert.equal(event.length, 1);
  const { replayed: _, ...summary } = s;
  assert.deepEqual(event[0]!.data, { universeId: w.universeId, endedOn: '2027-12-31', nextStartsOn: '2028-01-01', ...summary });

  // O jogo que faltava sai no ano seguinte: a categoria parada volta sozinha, já com os clubes certos; as de 2028, sem jogos, esperam.
  await play(db, [late]);
  await walkTo(db, w.universeId, '2028-12-31');
  const second = await turn(db, w.universeId, '2028-12-31');
  assert.equal(second.editions, 3, 'as duas ligas e a copa dela');
  assert.equal(second.held.length, 5);
  assert.equal((await clubs('2029', stuck.countryId, 'men_u17', 1)).length, 4);
});

test('a virada recusa dia errado e universo sem semente, não deixa rastro quando falha, e completa a equipe impossível', async (t) => {
  const db = await freshDb(t), s = await seed(db);
  await assert.rejects(turn(db, s.universe, '2027-12-30'), /invalid_request/);
  await walkTo(db, s.universe, '2027-12-30');
  await db.query('UPDATE world.universe SET seed = 4');
  await assert.rejects(turn(db, s.universe, '2027-12-31'), /is on 2027-12-30/);
  await walkTo(db, s.universe, '2027-12-31');
  const before = await state(db);
  // 32 atletas de linha para duas equipes profissionais: não há goleiro no mundo.
  await db.query(`CREATE FUNCTION public.fail() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'queda no fim da virada'; END $$; CREATE TRIGGER fail BEFORE INSERT ON world.season_turn FOR EACH ROW EXECUTE FUNCTION public.fail()`);
  await assert.rejects(turn(db, s.universe, '2027-12-31'), /queda no fim da virada/);
  await db.query('DROP FUNCTION public.fail() CASCADE');
  assert.deepEqual(compare(before, await state(db)), []);
  await db.query(`INSERT INTO world.universe (name, kind, current_day) VALUES ('Antigo','custom','2027-12-31')`);
  await assert.rejects(turn(db, (await db.query<{ id: string }>(`SELECT id FROM world.universe WHERE name = 'Antigo'`)).rows[0]!.id, '2027-12-31'), /has no seed/);
  await assert.rejects(db.query(`INSERT INTO world.season_turn VALUES ($1, 2026, '2026-12-31', '{}')`, [s.universe]), /not ending today/);
  await assert.rejects(db.query(`INSERT INTO world.season_turn VALUES ($1, 2027, '2028-12-31', '{}')`, [s.universe]), /not ending today/);
  await turn(db, s.universe, '2027-12-31');
  const keepers = await db.query(`SELECT t.id FROM clubs.team t LEFT JOIN academy.squad_member m ON m.team_id = t.id AND m.period @> '2028-01-01'::date LEFT JOIN players.player p ON p.id = m.player_id AND p.position = 'GK'
    WHERE t.universe_id = $1 GROUP BY t.id HAVING count(p.id) < 2`, [s.universe]);
  assert.deepEqual(keepers.rows, [], 'toda equipe tem dois goleiros');
  await assert.rejects(db.query('DELETE FROM world.season_turn'), /append-only/);
});

test('universo padrão, 13,8 mil atletas: uma virada', async (t) => {
  const db = await freshDb(t), w = await world(db, defaultUniverse, 7);
  await walkTo(db, w.universeId, '2027-12-31');
  const from = performance.now(), s = await turn(db, w.universeId, '2027-12-31'), ms = Math.round(performance.now() - from);
  t.diagnostic(`${s.players} atletas em ${ms} ms: ${JSON.stringify(s.decisions)}`);
  // Meta de 5 s em máquina livre, lida no diagnóstico. O teto largo só pega algoritmo que piorou de ordem: aqui outros testes dividem a CPU.
  assert.ok(s.players > 10_000 && ms < 30_000, `${ms} ms`);
});
