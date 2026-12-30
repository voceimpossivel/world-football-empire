import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { connect, inTx, migrate } from '../src/platform/db.ts';
import { completeMatch, verifyReplay } from '../src/modules/matches/contract.ts';
import { postTransaction } from '../src/modules/finance/contract.ts';
import { cluster } from './cluster.ts';
import { seed } from './support.ts';
import { RULES } from './rules.ts';

test('queda do banco ou do servidor no meio da gravação: nada confirmado se perde, nada fica pela metade', async (t) => {
  const pg = await cluster(t);
  const db = connect(pg.url);
  t.after(() => db.end());
  await migrate(db);
  const s = await seed(db);
  const club = s.clubs[0]!;
  // Mais partidas prontas para serem concluídas durante as quedas.
  const extra = await db.query<{ id: string }>(
    `WITH f AS (INSERT INTO calendar.fixture (universe_id, home_team_id, away_team_id, world_day) SELECT $1, $2, $3, date '2027-01-10' + n FROM generate_series(1, 40) n RETURNING id)
     INSERT INTO matches.match (fixture_id, engine_rules_version, seed, half_seconds, max_substitutions, pitch_length_m, pitch_width_m, surface)
     SELECT id, ${RULES}, id, 60, 5, 105, 68, 'dry_grass' FROM f RETURNING id`, [s.universe, s.teams[0], s.teams[1]]);
  await db.query(`INSERT INTO matches.lineup SELECT m.id, l.side, l.roster_index, l.player_id, l.max_speed, l.accel, l.stamina
    FROM matches.match m, matches.lineup l WHERE l.match_id = $1 AND m.id <> $1`, [s.match]);
  let pending = extra.rows.map((r) => r.id);
  let interrupted = 0, confirmed = 0;

  for (const [round, victim] of ['banco', 'servidor', 'banco', 'servidor', 'banco'].entries()) {
    const w = spawn(process.execPath, [new URL('./crash-worker.ts', import.meta.url).pathname, club, `r${round}`, ...pending], { env: { ...process.env, WFE_DATABASE_URL: pg.url }, stdio: ['ignore', 'pipe', 'inherit'] });
    let out = '';
    w.stdout.setEncoding('utf8').on('data', (d: string) => { out += d; });
    const closed = once(w, 'close');
    while (!out.includes('match ')) { assert.equal(w.exitCode, null); await new Promise((r) => setTimeout(r, 5)); }
    await new Promise((r) => setTimeout(r, 40 + round * 37));
    if (victim === 'banco') await pg.kill(); else w.kill('SIGKILL');
    const [code, signal] = await closed;
    assert.ok(victim === 'banco' ? code === 3 : signal === 'SIGKILL', `${victim}: ${code} ${signal}`);
    if (victim === 'banco') pg.start(); // recuperação pelo registro do próprio PostgreSQL

    const lines = out.slice(0, out.lastIndexOf('\n')).split('\n');
    const words = (k: string) => lines.filter((l) => l.startsWith(`${k} `)).map((l) => l.slice(k.length + 1));
    const [tried, ok, played] = [words('try'), new Set(words('ok')), words('match')];
    const saved = new Set((await db.query<{ k: string }>(`SELECT idempotency_key k FROM finance.transaction WHERE idempotency_key LIKE $1`, [`r${round}-%`])).rows.map((r) => r.k));
    for (const k of ok) assert.ok(saved.has(k), `confirmado e perdido: ${k}`);
    for (const m of played) assert.equal((await db.query('SELECT status FROM matches.match WHERE id = $1', [m])).rows[0].status, 'completed');

    // Repetir tudo que ficou em dúvida, com a mesma chave.
    const doubt = tried.filter((k) => !ok.has(k));
    interrupted += doubt.length;
    confirmed += ok.size;
    for (const k of doubt) await inTx(db, (tx) => postTransaction(tx, { clubId: club, worldDay: '2027-01-10', description: 'x', idempotencyKey: k, entries: [{ account: 'cash', cents: 3n }, { account: 'tickets', cents: -3n }] }));
    const total = await db.query(`SELECT count(DISTINCT t.id)::int tx, count(e.id)::int entries, coalesce(sum(e.amount_cents),0)::int sum,
      (SELECT count(*)::int FROM platform.event WHERE type = 'finance.transaction_posted') events, (SELECT count(*)::int FROM finance.transaction) all_tx
      FROM finance.transaction t JOIN finance.entry e ON e.transaction_id = t.id WHERE t.idempotency_key LIKE $1`, [`r${round}-%`]);
    const r = total.rows[0];
    assert.deepEqual([r.tx, r.entries, r.sum, r.events], [tried.length, tried.length * 2, 0, r.all_tx]);

    // Partida: ou inteira, ou intocada.
    const broken = await db.query(`SELECT m.id FROM matches.match m WHERE (m.status = 'completed') <> (EXISTS (SELECT 1 FROM matches.match_event e WHERE e.match_id = m.id)
      AND EXISTS (SELECT 1 FROM matches.state_track k WHERE k.match_id = m.id) AND EXISTS (SELECT 1 FROM platform.event v WHERE v.dedupe_key = 'match-completed:' || m.id))`);
    assert.equal(broken.rowCount, 0);
    pending = (await db.query<{ id: string }>(`SELECT id FROM matches.match WHERE status = 'live' ORDER BY id`)).rows.map((x) => x.id);
    assert.ok(pending.length > 1, 'acabaram as partidas: o teste não interrompeu nada');
  }
  assert.ok(confirmed > 50 && interrupted >= 5, `pouca pressão: ${confirmed} confirmados, ${interrupted} interrompidos`);
  t.diagnostic(`${confirmed} lançamentos confirmados, ${interrupted} interrompidos e refeitos`);
  await completeMatch(db, pending[0]!);
  const done = await db.query<{ id: string }>(`SELECT id FROM matches.match WHERE status = 'completed'`);
  for (const { id } of done.rows) assert.equal((await verifyReplay(db, id)).ok, true);
  t.diagnostic(`${done.rowCount} partidas concluídas, todas conferidas por replay`);
});
