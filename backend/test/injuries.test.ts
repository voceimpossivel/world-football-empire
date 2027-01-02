import { FRIENDLY } from '../src/modules/medical/risk.ts';
import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { smallUniverse } from '../src/app/universe/generate.ts';
import { foundUniverse } from '../src/app/world/found.ts';
import { advanceDay } from '../src/app/world/clock.ts';
import { candidates } from '../src/app/world/lineup.ts';
import { reinforce } from '../src/app/world/shortage.ts';
import { chosenLineups } from '../src/app/management.ts';
import { checkIntegrity } from '../src/app/integrity.ts';
import { conditionsOf, processDay, processWeek } from '../src/modules/academy/contract.ts';
import { DAYS, daysOut, processInjuries } from '../src/modules/medical/contract.ts';
import { baseRisk, diagnose, maxRisk, pastFactor, RELAPSE } from '../src/modules/medical/risk.ts';
import { minutesPlayed, savePreferred } from '../src/modules/matches/contract.ts';
import { inTx, type Db, type Tx } from '../src/platform/db.ts';
import { seedOf } from '../src/platform/seed.ts';
import { start } from './api-support.ts';
import { freshDb, walkTo } from './support.ts';
import { fakeEngine, runTo, story, today } from './world-support.ts';
import { RULES } from './rules.ts';

const TINY = { ...smallUniverse, countries: 1, confederations: 1 };
const col = async (db: Db | Tx, sql: string, args: unknown[] = []): Promise<string[]> => (await db.query<{ id: string }>(sql, args)).rows.map((r) => r.id);
/** Lesões postas à mão, por nome de atleta quando o teste escolhe quem. */
const hurt = (db: Db | Tx, ids: readonly string[], on: string, days: number, back = false) => db.query(
  `INSERT INTO medical.injury (universe_id, player_id, origin, type, severity, recurrence, injured_on, expected_from, expected_to, heals_on, returned_on)
   SELECT universe_id, id, 'training', 'muscle_strain', 'moderate', false, $2::date, $2::date + 2, $2::date + 2 + $3::int, $2::date + 1 + $3::int, CASE WHEN $4 THEN $2::date + 1 + $3::int END
   FROM players.player WHERE id = ANY($1::bigint[]) ORDER BY id`, [ids, on, days, back]);
const teamsOf = async (db: Db, clubOfTeam: string) => Object.fromEntries((await db.query<{ c: string; id: string }>(
  'SELECT category c, id FROM clubs.team WHERE club_id = (SELECT club_id FROM clubs.team WHERE id = $1)', [clubOfTeam])).rows.map((r) => [r.c, r.id])) as Record<'men_first' | 'men_u20' | 'men_u17', string>;
const squadOf = (db: Db, team: string) => col(db, 'SELECT player_id id FROM academy.squad_member WHERE team_id = $1 ORDER BY player_id', [team]);

test('modelo: o risco cresce com carga, cansaço, idade e passado, e os prazos respeitam a gravidade', () => {
  const day = { minutes: 0, intensity: 50, fatigue: 1200, ageDays: 25 * 365 }, risk = (x = {}) => baseRisk({ ...day, ...x });
  assert.equal(risk({ intensity: 0 }), 0);
  for (const more of [{ intensity: 90 }, { fatigue: 5000 }, { ageDays: 34 * 365 }, { minutes: 90 }]) assert.ok(risk(more) > risk(), JSON.stringify(more));
  assert.ok(risk({ minutes: 90 }) > 2 * risk({ minutes: 30 }) && risk({ minutes: 90, intensity: 90 }) === risk({ minutes: 90 }), 'quem jogou não treinou');
  for (const m of [0, 45, 90]) for (const x of [{ intensity: 100 }, { fatigue: 10_000 }, { ageDays: 45 * 365 }]) assert.ok(maxRisk(m) >= risk({ minutes: m, ...x }));
  const back = (days: number) => pastFactor({ recent: 1, lastReturn: { days, type: 'muscle_strain' } });
  assert.ok(back(0) > back(30) && back(30) > back(RELAPSE.days) && back(RELAPSE.days) === back(300) && back(300) > pastFactor({ recent: 0, lastReturn: null }));

  const seen = { inside: 0, again: 0, days: 0 }, severity = new Map<string, number>(), n = 20_000;
  for (let i = 0; i < n; i++) {
    const d = diagnose('match', { recent: 1, lastReturn: { days: 10, type: 'ankle_sprain' } }, (k) => seedOf('modelo', i, k) / 2 ** 53), [lo, hi] = DAYS[d.severity];
    assert.ok(d.daysOut >= lo && d.daysOut <= hi && d.expected[0] >= 1 && d.expected[0] <= d.expected[1]);
    assert.equal(d.recurrence, d.type === 'ankle_sprain');
    severity.set(d.severity, (severity.get(d.severity) ?? 0) + 1);
    seen.again += Number(d.recurrence); seen.days += d.daysOut; seen.inside += Number(d.daysOut >= d.expected[0] && d.daysOut <= d.expected[1]);
  }
  assert.ok(seen.again / n > .5 && seen.again / n < .65, 'reincidência');
  assert.ok(seen.inside / n > .7 && seen.inside / n < .9, `a previsão erra às vezes: ${seen.inside / n}`);
  assert.ok(severity.get('mild')! > severity.get('severe')! && severity.get('severe')! > severity.get('long_term')!);
});

test('banco: uma lesão aberta por vez, volta só na hora, histórico intocável e ninguém lesionado na escalação', async (t) => {
  const { db, s } = await start(t), [a, b] = s.squads[0] as [string, string];
  await db.query(`UPDATE matches.match SET status = 'void'`);
  await hurt(db, [a], '2027-01-05', 20);
  const refuse = (sql: string, why: RegExp) => assert.rejects(db.query(sql), why);
  await assert.rejects(hurt(db, [a], '2027-01-15', 3), /exclusion/);
  await assert.rejects(hurt(db, [a], '2027-01-02', 9, true), /exclusion/, 'nem por cima da que já existe');
  await refuse(`UPDATE medical.injury SET returned_on = '2027-01-12'`, /check/);
  await refuse(`UPDATE medical.injury SET severity = 'mild'`, /history/);
  await refuse('DELETE FROM medical.injury', /history/);
  await refuse('TRUNCATE medical.injury', /append-only/);
  const fixture = (await col(db, `INSERT INTO calendar.fixture (universe_id, home_team_id, away_team_id, world_day) VALUES ($1,$2,$3,'2027-01-20') RETURNING id`, [s.universe, s.teams[0], s.teams[1]]))[0];
  const match = (await col(db, `INSERT INTO matches.match (fixture_id, engine_rules_version, seed, half_seconds, max_substitutions, pitch_length_m, pitch_width_m, surface) VALUES ($1,${RULES},1,60,5,105,68,'dry_grass') RETURNING id`, [fixture]))[0];
  const field = (p: string) => db.query('INSERT INTO matches.lineup VALUES ($1,0,$2,$3,7,4,0.5)', [match, Number(p) % 100, p]);
  await assert.rejects(field(a), /is injured/);
  await field(b);
  await db.query('UPDATE medical.injury SET returned_on = heals_on');
  await refuse('UPDATE medical.injury SET returned_on = NULL', /history/);
  await hurt(db, [a], '2027-01-26', 4); // no próprio dia da volta já pode se machucar de novo
});

test('dia: parado perde condição e físico, não se machuca de novo, volta na data e repetir não muda nada', async (t) => {
  const db = await freshDb(t), u = await foundUniverse(db, TINY, 4), id = u.universeId;
  const [out, twin, brief] = await col(db, `SELECT p.id FROM players.player p JOIN academy.squad_member s ON s.player_id = p.id JOIN clubs.team t ON t.id = s.team_id WHERE category = 'men_first' ORDER BY p.id LIMIT 3`) as [string, string, string];
  // Mesmos fatores e atributos: a diferença entre os dois é só a lesão.
  await db.query(`ALTER TABLE academy.growth_profile DISABLE TRIGGER append_only`);
  await db.query(`UPDATE academy.growth_profile g SET (seed, goalkeeper, maturation_days, learning_days, physical, technical, mental, longevity) = (SELECT seed, goalkeeper, maturation_days, learning_days, physical, technical, mental, longevity FROM academy.growth_profile WHERE player_id = $1) WHERE player_id = $2`, [out, twin]);
  await db.query(`UPDATE players.player SET birth_date = '2001-05-05' WHERE id = ANY($1)`, [[out, twin]]);
  await db.query(`UPDATE players.attribute_history SET (pace, acceleration, stamina, strength) = (60, 60, 60, 60) WHERE player_id = ANY($1)`, [[out, twin]]);
  await hurt(db, [out], '2027-01-10', 150);
  await hurt(db, [brief], '2027-01-10', 4);
  const seed = '4', days = Array.from({ length: 7 * 12 }, (_, i) => new Date(Date.UTC(2027, 0, 11 + i)).toISOString().slice(0, 10));
  await inTx(db, async (tx) => {
    let total = 0;
    for (const day of days) {
      const r = await processInjuries(tx, { id, day, seed }), again = await processInjuries(tx, { id, day, seed });
      assert.deepEqual([again.injured, again.returned, again.absent], [0, 0, r.absent], day);
      assert.ok(r.absent.includes(out));
      if (day <= '2027-01-17') assert.equal(r.absent.includes(brief), day < '2027-01-15'); // depois da volta pode se machucar de novo
      total += r.injured;
      await processDay(tx, id, day, r.absent);
      if (day === '2027-01-14') { const c = await conditionsOf(tx, [out, twin]); assert.ok(c.get(out)! < c.get(twin)! - .05, 'perde ritmo'); }
      if (new Date(day).getUTCDay() === 0) {
        const monday = new Date(Date.parse(day) - 6 * 86_400_000).toISOString().slice(0, 10), missed = await daysOut(tx, id, monday, day);
        assert.deepEqual([missed.get(out), monday === '2027-01-11' ? missed.get(brief) : 4], [7, 4]);
        await processWeek(tx, id, monday, { daysOutByPlayer: missed });
      }
    }
    assert.ok(total > 10, `${total} lesões em doze semanas`);
    await assert.rejects(processWeek(tx, id, '2027-04-05', { daysOutByPlayer: new Map([[out, 8]]) }), /not over|invalid/);
  });
  const { rows } = await db.query<{ n: number }>(`SELECT (SELECT pace + acceleration + stamina + strength FROM players.attribute_history h WHERE h.player_id = p.id ORDER BY effective_on DESC LIMIT 1)::int n FROM players.player p WHERE id = ANY($1) ORDER BY id`, [[out, twin]]);
  assert.ok(rows[0]!.n <= rows[1]!.n - 3 && rows[0]!.n >= 240 - 16, `físico depois de 12 semanas: ${rows[0]!.n} parado, ${rows[1]!.n} treinando`);
  const events = await col(db, `SELECT type || ':' || count(*) id FROM platform.event WHERE type LIKE 'medical.%' GROUP BY type ORDER BY type`);
  const [open, closed] = await col(db, 'SELECT count(*) id FROM medical.injury GROUP BY returned_on IS NULL ORDER BY returned_on IS NULL DESC');
  assert.deepEqual(events, [`medical.player_injured:${Number(open) + Number(closed) - 2}`, `medical.player_returned:${closed}`]);
});

test('machucou depois de salvar a escalação: o substituto entra e, na volta, a escolha da pessoa vale de novo', async (t) => {
  fakeEngine(t);
  const db = await freshDb(t), u = await foundUniverse(db, TINY, 8);
  await walkTo(db, u.universeId, '2027-02-01');
  const team = (await col(db, `SELECT home_team_id id FROM calendar.fixture WHERE world_day = '2027-02-01' AND category = 'men_first' ORDER BY id LIMIT 1`))[0]!;
  const user = (await col(db, `INSERT INTO identity.app_user (handle) VALUES ('tecnico') RETURNING id`))[0]!;
  const squad = (await candidates(db, [team], '2027-02-01')).get(team)!, keeper = squad.find((c) => c.position === 'GK')!, field = squad.filter((c) => c.position !== 'GK').slice(0, 10);
  const mine = [keeper, ...field].map((c) => c.playerId);
  await inTx(db, (tx) => savePreferred(tx, { teamId: team, universeId: u.universeId, version: 0, playerIds: mine, orders: { formation: null, line: null, width: null, intensity: null }, userId: user }));
  await hurt(db, [mine[4]!], '2027-01-31', 3);
  const chosen = (day: string) => inTx(db, async (tx) => (await chosenLineups(tx, [team], day)).get(team)!.playerIds);
  assert.deepEqual(await chosen('2027-02-01'), mine.map((p, i) => (i === 4 ? null : p)));
  await assert.rejects(advanceDay(db, u.universeId, { checkpoint: () => { throw new Error('queda'); } }), /queda/);
  const line = await col(db, `SELECT l.player_id id FROM matches.lineup l JOIN matches.match m ON m.id = l.match_id JOIN calendar.fixture f ON f.id = m.fixture_id WHERE f.home_team_id = $1 AND l.side = 0 ORDER BY roster_index`, [team]);
  assert.deepEqual(line.slice(0, 11).filter((_, i) => i !== 4), mine.filter((_, i) => i !== 4));
  assert.ok(!line.includes(mine[4]!) && line.length === 16, `${line.length} na súmula: 17 sadios menos o terceiro goleiro`);
  await db.query('UPDATE medical.injury SET returned_on = heals_on');
  assert.deepEqual(await chosen('2027-02-04'), mine);
});

/** Machuca elencos de um clube na véspera da estreia e joga o dia, com uma queda no meio. */
async function epidemic(t: TestContext, pick: (squads: Record<'men_first' | 'men_u20' | 'men_u17', string[]>) => string[], first = 0) {
  const db = await freshDb(t);
  for (let i = 0; i < first; i++) await foundUniverse(db, { ...TINY, clubsPerDivision: 2 }, 50 + i, { name: `ids ${i}` });
  const u = await foundUniverse(db, TINY, 8), id = u.universeId;
  await walkTo(db, id, '2027-02-01');
  const team = (await col(db, `SELECT home_team_id id FROM calendar.fixture WHERE universe_id = $1 AND world_day = '2027-02-01' AND category = 'men_first' ORDER BY id LIMIT 1`, [id]))[0]!;
  const teams = await teamsOf(db, team), squads = { men_first: await squadOf(db, teams.men_first), men_u20: await squadOf(db, teams.men_u20), men_u17: await squadOf(db, teams.men_u17) };
  await hurt(db, pick(squads), '2027-01-31', 40);
  // As três equipes do clube jogam no mesmo dia: ninguém pode ser contado duas vezes.
  const rival = (await col(db, `SELECT id FROM clubs.team WHERE universe_id = $1 AND category = 'men_first' AND id <> $2 ORDER BY id DESC LIMIT 1`, [id, team]))[0]!, others = await teamsOf(db, rival);
  for (const c of ['men_first', 'men_u20', 'men_u17'] as const) await db.query(
    `INSERT INTO calendar.fixture (universe_id, home_team_id, away_team_id, world_day) SELECT $1, $2, $3, '2027-02-02' WHERE NOT EXISTS (SELECT 1 FROM calendar.fixture WHERE world_day = '2027-02-02' AND (home_team_id IN ($2, $3) OR away_team_id IN ($2, $3)))`, [id, teams[c], others[c]]);
  await walkTo(db, id, '2027-02-02');
  await assert.rejects(advanceDay(db, id, { checkpoint: (p) => { if (p === 'closing') throw new Error('queda'); } }), /queda/);
  const r = await advanceDay(db, id);
  assert.equal(r.closedDay, '2027-02-02');
  const line = async (c: 'men_first' | 'men_u20' | 'men_u17') => col(db, `SELECT l.player_id id FROM matches.lineup l JOIN matches.match m ON m.id = l.match_id JOIN calendar.fixture f ON f.id = m.fixture_id
    WHERE f.world_day = '2027-02-02' AND CASE l.side WHEN 0 THEN f.home_team_id ELSE f.away_team_id END = $1 ORDER BY l.roster_index`, [teams[c]]);
  const lines = { men_first: await line('men_first'), men_u20: await line('men_u20'), men_u17: await line('men_u17') }, all = Object.values(lines).flat();
  for (const l of Object.values(lines)) assert.ok(l.length >= 11, `${l.length} em campo`);
  assert.equal(new Set(all).size, all.length, 'cada um joga por uma equipe só');
  assert.equal((await db.query('SELECT 1 FROM medical.injury WHERE player_id = ANY($1) AND injured_on < $2', [all, '2027-02-02'])).rowCount, 0);
  const tooOld = async (l: string[], limit: number) => (await db.query(`SELECT 1 FROM players.player WHERE id = ANY($1) AND 2027 - extract(year FROM birth_date) > $2`, [l, limit])).rowCount;
  assert.deepEqual([await tooOld(lines.men_u20, 20), await tooOld(lines.men_u17, 17)], [0, 0]);
  return { db, id, lines, squads, teams };
}

test('elenco dizimado: a base completa o profissional, sem desfalcar quem também joga no dia', async (t) => {
  fakeEngine(t);
  const x = await epidemic(t, (s) => s.men_first.slice(0, 12)), young = [...x.squads.men_u20, ...x.squads.men_u17];
  assert.equal(x.lines.men_first.length, 16, 'só o necessário para chegar a 16 livres: onze e cinco reservas');
  assert.equal(x.lines.men_first.filter((p) => young.includes(p)).length, 10);
  assert.equal((await x.db.query(`SELECT 1 FROM platform.event WHERE type = 'players.player_created'`)).rowCount, 0, 'havia gente: ninguém é criado');
  // A chamada vale um dia: ninguém mudou de equipe.
  assert.deepEqual(await squadOf(x.db, x.teams.men_u20), x.squads.men_u20);
});

test('banco: o profissional sem desfalque grave completa os reservas com a base, que só cede quem sobra no jogo dela', async (t) => {
  const db = await freshDb(t), u = await foundUniverse(db, TINY, 8), id = u.universeId;
  const team = (await col(db, `SELECT id FROM clubs.team WHERE universe_id = $1 AND category = 'men_first' ORDER BY id LIMIT 1`, [id]))[0]!, day = '2027-02-01';
  await inTx(db, async (tx) => {
    const all = (await candidates(tx, [team], day)).get(team)!, first = all.find((c) => c.position === 'GK')!;
    const own = [first, ...all.filter((c) => c.position !== 'GK').slice(0, 14)], clock = { id, day, seed: '8' };
    const call = (bench: number, playing: Parameters<typeof reinforce>[6]) => reinforce(tx, clock, team, own, bench, new Set(), playing);
    const idle = await call(12, () => null);
    // Só o necessário para 16 livres, mais o goleiro reserva.
    assert.equal(idle.length, 17);
    assert.deepEqual(idle.slice(0, own.length), own, 'quem já estava continua');
    assert.ok(idle.filter((c) => c.position === 'GK').length >= 2, 'goleiro reserva');
    assert.equal(new Set(idle.map((c) => c.playerId)).size, idle.length);
    assert.equal((await call(4, () => null)).length, 17, 'com banco de quatro: o que falta para 16 e o goleiro reserva');
    const base = await candidates(tx, [...new Set(idle.slice(own.length).map((c) => (c as unknown as { homeTeamId: string }).homeTeamId))], day);
    const short = (n: number) => (x: string) => (base.get(x) ?? []).slice(0, n);
    assert.equal((await call(12, short(18))).length, 16, 'a base joga hoje: completa até 16 livres, e sem goleiro na base não há reserva');
  });
});

test('caso extremo: o clube inteiro lesionado ainda joga nas três categorias, igual em outro banco e depois de quedas', async (t) => {
  fakeEngine(t);
  const all = (s: Record<string, string[]>) => Object.values(s).flat();
  const [a, b] = await Promise.all([epidemic(t, all), epidemic(t, all, 1)]);
  assert.deepEqual(await story(a.db, a.id), await story(b.db, b.id));
  const made = await col(a.db, `SELECT data->>'playerId' id FROM platform.event WHERE type = 'players.player_created' ORDER BY position`);
  assert.equal(made.length, 33);
  assert.deepEqual([...Object.values(a.lines).flat()].sort(), [...made].sort());
  // Garotos com contrato, equipe e ritmo de evolução: o mundo segue com eles, fecha a semana e o mês.
  assert.equal((await a.db.query(`SELECT 1 FROM contracts.contract k JOIN academy.squad_member s USING (player_id) JOIN academy.growth_profile g USING (player_id) WHERE k.player_id = ANY($1) AND s.team_id = $2`, [made, a.teams.men_u17])).rowCount, 33);
  await runTo(a.db, a.id, '2027-03-02');
  assert.equal(await today(a.db, a.id), '2027-03-02');
  assert.deepEqual((await checkIntegrity(a.db, 2)).flatMap((c) => c.problems), []);
});

test('quem se machuca em campo sai da partida direto para o departamento médico; expulso conta só o que jogou', async (t) => {
  fakeEngine(t, { cards: true });
  const db = await freshDb(t), u = await foundUniverse(db, TINY, 8);
  await runTo(db, u.universeId, '2027-07-01');
  const { rows } = await db.query<{ match: string; type: string; player: string; day: string; id: string | null; again: boolean }>(
    `SELECT e.match_id "match", e.type, l.player_id player, f.world_day::text "day", i.id,
       EXISTS (SELECT 1 FROM medical.injury o WHERE o.player_id = l.player_id AND o.injured_on < f.world_day AND o.heals_on > f.world_day) again
     FROM matches.match_event e JOIN matches.match m ON m.id = e.match_id JOIN calendar.fixture f ON f.id = m.fixture_id
     JOIN matches.lineup l ON l.match_id = e.match_id AND l.side = e.side AND l.roster_index = substring(e.detail FROM 'player=([0-9]+)')::int
     LEFT JOIN medical.injury i ON i.player_id = l.player_id AND i.injured_on = f.world_day AND i.origin = 'match' AND i.match_id = e.match_id
     WHERE e.type IN ('injury', 'red_card')`);
  const hurtIn = rows.filter((r) => r.type === 'injury'), red = rows.find((r) => r.type === 'red_card')!;
  assert.ok(hurtIn.length >= 5, `${hurtIn.length}`);
  // Nem toda queda vira ausência: parte é pancada e o atleta treina no dia seguinte.
  for (const r of hurtIn) assert.ok(!r.again, `${r.player} em ${r.day}`);
  const out = hurtIn.filter((r) => r.id).length;
  assert.ok(out > 0 && out < hurtIn.length, `${out} de ${hurtIn.length}`);
  const minutes = await inTx(db, (tx) => minutesPlayed(tx, [red.match]));
  assert.equal(minutes.get(red.match)!.find((x) => x.playerId === red.player)!.minutes, 1);
  assert.deepEqual((await checkIntegrity(db)).flatMap((c) => c.problems), []);
});

test('API: elenco mostra lesão e previsão, histórico só para o clube, escalação recusa', async (t) => {
  const { db, s, call, login } = await start(t), squad = s.squads[0]!, [now, old] = [squad[2]!, squad[3]!];
  await db.query(`INSERT INTO academy.squad_member (universe_id, team_id, player_id, period) SELECT $1, $2, x, '[2026-07-01,)' FROM unnest($3::bigint[]) x`, [s.universe, s.teams[0], squad]);
  await db.query(`INSERT INTO contracts.contract (universe_id, club_id, player_id, period, wage_cents_month) SELECT $1, $2, x, '[2026-07-01,2029-07-01)', 100 FROM unnest($3::bigint[]) x`, [s.universe, s.clubs[0], squad]);
  await db.query(`UPDATE players.player SET position = 'GK' WHERE id = $1`, [squad[0]]);
  await hurt(db, [now], '2027-01-04', 12);
  await hurt(db, [now, old], '2026-10-01', 5, true);
  await hurt(db, [squad[5]!], '2027-01-10', 5); // machucou-se hoje: ainda não é notícia
  const [mine, rival, nobody] = [await login('coach0'), await login('coach1'), await login('visitante')];
  const get = async (path: string, token = mine) => (await call('GET', path, { token })).body;
  const injury = { type: 'muscle_strain', severity: 'moderate', origin: 'training', recurrence: false, injuredOn: '2027-01-04', expectedFrom: '2027-01-06', expectedTo: '2027-01-18' };
  const players = new Map((await get(`/v1/teams/${s.teams[0]}/squad`))['players'].map((p: { id: string; injury: unknown }) => [p.id, p.injury]));
  assert.deepEqual(squad.map((p) => players.get(p)), squad.map((p) => (p === now ? injury : null)));
  assert.equal((await get(`/v1/teams/${s.teams[0]}/squad`, rival))['code'], 'forbidden');
  const history = await get(`/v1/players/${now}`);
  assert.deepEqual(history['injuries'], [{ ...injury, matchId: null, returnedOn: null },
    { ...injury, injuredOn: '2026-10-01', expectedFrom: '2026-10-03', expectedTo: '2026-10-08', matchId: null, returnedOn: '2026-10-07' }]);
  assert.doesNotMatch(JSON.stringify([history, [...players]]), /heals|2027-01-17/, 'a data verdadeira da cura é segredo');
  // Para os outros não há diferença entre quem está bem e quem está fora.
  for (const token of [rival, nobody]) for (const p of [now, squad[1]!]) assert.equal((await get(`/v1/players/${p}`, token))['injuries'], null);
  const put = async (starters: string[]) => (await call('PUT', `/v1/teams/${s.teams[0]}/lineup`, { token: mine, body: { version: 0, starters, bench: [squad[11]] } })).body;
  assert.deepEqual((await put(squad.slice(0, 11)))['fields'], ['starters.2.injured']);
  assert.equal((await put(squad.slice(0, 11).map((p) => (p === now ? squad[12]! : p))))['version'], 1);
  await hurt(db, [squad[7]!], '2027-01-09', 9);
  assert.deepEqual((await get(`/v1/teams/${s.teams[0]}/lineup`))['starters'].flatMap((p: { problem: string | null }, i: number) => (p.problem ? [[i, p.problem]] : [])), [[7, 'injured']]);
});

test('amistoso: gravidade de lesão no máximo moderada, em qualquer sorteio', () => {
  const past = { recent: 1, lastReturn: { days: 10, type: 'ankle_sprain' } } as Parameters<typeof diagnose>[1];
  const seen = new Set<string>();
  for (let i = 0; i < 2000; i++) {
    const d = diagnose('match', past, (k) => seedOf('amistoso', i, k) / 2 ** 53, 0, FRIENDLY.maxSeverity);
    seen.add(d.severity);
  }
  assert.ok(seen.size > 0 && [...seen].every((s) => s === 'mild' || s === 'moderate'), [...seen].join(','));
});
