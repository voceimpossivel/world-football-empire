import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { exportUniverse, importUniverse } from '../src/app/universe-transfer.ts';
import { checkIntegrity } from '../src/app/integrity.ts';
import { universeTables } from '../src/app/universe-catalog.ts';
import { approveStep } from '../src/app/universe-version.ts';
import type { UniverseStep } from '../src/modules/world/contract.ts';
import { postTransaction } from '../src/modules/finance/contract.ts';
import { completeMatch, submitCommand, verifyReplay } from '../src/modules/matches/contract.ts';
import { inTx, type Db } from '../src/platform/db.ts';
import { compare, fingerprint } from '../src/platform/fingerprint.ts';
import { freshDb, seed } from './support.ts';

const folder = (t: TestContext) => { const d = mkdtempSync(join(tmpdir(), 'wfe-un-')); t.after(() => rmSync(d, { recursive: true, force: true })); return join(d, 'universo'); };
const one = async (db: Db, sql: string, args: unknown[] = []): Promise<string> => (await db.query<{ id: string }>(sql, args)).rows[0]!.id;
const print = (db: Db) => inTx(db, fingerprint);
const post = (db: Db, clubId: string, key: string) => inTx(db, (tx) => postTransaction(tx, { clubId, worldDay: '2027-01-10', description: 'Bilheteria', idempotencyKey: key, entries: [{ account: 'cash', cents: 9007199254740993n }, { account: 'tickets', cents: -9007199254740993n }] }));
const STEP: UniverseStep = { to: 2, name: 'só do teste', mode: 'assisted', summary: 'nada', apply: async () => {} };

/** Universo com ao menos uma linha em cada tabela exportada, incluindo partida concluída, anulada e com trecho desfeito. */
async function rich(db: Db) {
  const s = await seed(db), [home, away] = s.users as [string, string], [p0, p1] = [s.squads[0]![0]!, s.squads[1]![0]!];
  const order = (side: 0 | 1, a: number, tick: number) => submitCommand(db, { matchId: s.match, userId: side ? away : home, side, clientKey: randomUUID(), type: 1, a }, tick);
  await order(0, 70, 500);
  await order(1, 30, 700);
  await order(0, 55, 2600); // será desfeita
  const undo = await one(db, `INSERT INTO matches.rollback (match_id, from_tick, to_tick, reason, note, actor_user_id) VALUES ($1,2700,2500,'agreement','combinado',$2) RETURNING id`, [s.match, away]);
  await db.query('INSERT INTO matches.command_void VALUES ($1,0,2,$2)', [s.match, undo]);
  await db.query(`INSERT INTO matches.control_change (match_id, side, tick, control) VALUES ($1,1,10,'autopilot')`, [s.match]);
  await completeMatch(db, s.match);
  const conf = await one(db, `INSERT INTO world.confederation (universe_id, name) VALUES ($1,'União\u2028"Austral"\\n') RETURNING id`, [s.universe]);
  await db.query('UPDATE world.country SET confederation_id = $1 WHERE id = $2', [conf, s.country]);
  const rules = await one(db, `INSERT INTO competitions.rule_set (name, version, half_seconds, max_substitutions, pitch_length_m, pitch_width_m) VALUES ('liga',1,2700,5,105.1,68) RETURNING id`);
  const comp = await one(db, `INSERT INTO competitions.competition (universe_id, name, category) VALUES ($1,'Liga','men_first') RETURNING id`, [s.universe]);
  const edition = await one(db, `INSERT INTO competitions.edition (universe_id, competition_id, category, season, rule_set_id) VALUES ($1,$2,'men_first','2027',$3) RETURNING id`, [s.universe, comp, rules]);
  const fixture = await one(db, `INSERT INTO calendar.fixture (universe_id, edition_id, category, home_team_id, away_team_id, world_day) VALUES ($1,$2,'men_first',$3,$4,'2027-02-01') RETURNING id`, [s.universe, edition, s.teams[1], s.teams[0]]);
  await db.query(`INSERT INTO matches.match (fixture_id, status, engine_rules_version, seed, half_seconds, max_substitutions, pitch_length_m, pitch_width_m, surface) VALUES ($1,'void',1,9223372036854775807,60,5,105,68,'dry_grass')`, [fixture]);
  await db.query(`INSERT INTO contracts.contract (universe_id, club_id, player_id, period, wage_cents_month) VALUES ($1,$2,$3,'[2027-01-01,2028-01-01)',100000)`, [s.universe, s.clubs[0], p0]);
  await db.query('INSERT INTO players.attribute_history VALUES ($1,$2,50,50,50,50,50,50,50,50,50,50,50)', [p0, '2027-01-01']);
  await db.query(`INSERT INTO academy.squad_member (universe_id, team_id, player_id, period) VALUES ($1,$2,$3,'[2027-01-01,)')`, [s.universe, s.teams[1], p1]);
  await db.query(`INSERT INTO academy.potential_estimate VALUES ($1,$2,'2027-01-01',50,80,0.7)`, [p1, s.clubs[0]]);
  await db.query(`INSERT INTO academy.training_session (team_id, world_day, focus, intensity) VALUES ($1,'2027-01-02','passe',60)`, [s.teams[0]]);
  await post(db, s.clubs[0]!, 'jogo:1');
  await approveStep(db, s.universe, { version: 2, userId: home, note: 'aprovado no teste' }, [STEP]);
  return s;
}

test('universo vai e volta idêntico, sem pessoas, e os replays conferem', async (t) => {
  const db = await freshDb(t), s = await rich(db), dir = folder(t);
  const m = await exportUniverse(db, s.universe, dir);
  assert.deepEqual(Object.entries(m.tables).filter(([, f]) => !f.rows).map(([n]) => n), [], 'tabela exportada sem nenhuma linha neste teste: acrescente uma em rich()');
  assert.deepEqual([m.users, m.universe], [2, { name: 'Teste', version: 2 }]);

  assert.equal(statSync(dir).mode & 0o077, 0);
  assert.equal(existsSync(`${dir}.partial`), false);
  assert.deepEqual(Object.keys(m.tables).filter((n) => /^(identity|permissions|multiplayer|platform|public)\./.test(n)), []);
  assert.doesNotMatch(readdirSync(dir).map((f) => readFileSync(join(dir, f), 'utf8')).join(''), /coach[01]/);

  // Destino com outro universo: todos os ids mudam. E o próprio banco de origem, ao lado do original.
  const other = await freshDb(t);
  await seed(other);
  for (const target of [other, db]) {
    const before = Number((await target.query('SELECT count(*) n FROM identity.app_user')).rows[0].n);
    const { universeId } = await importUniverse(target, dir, [STEP]);
    assert.notEqual(universeId, s.universe);
    const matches = (await target.query<{ id: string; status: string }>('SELECT m.id, status FROM matches.match m JOIN calendar.fixture f ON f.id = fixture_id WHERE universe_id = $1 ORDER BY m.id', [universeId])).rows;
    assert.deepEqual(matches.map((x) => x.status), ['completed', 'void']);
    assert.notEqual(matches[0]!.id, s.match);
    assert.deepEqual(await verifyReplay(target, matches[0]!.id), await verifyReplay(db, s.match));
    assert.equal((await verifyReplay(target, matches[0]!.id)).ok, true);

    // Pessoas viram contas anônimas e encerradas, sem cargo.
    assert.deepEqual((await checkIntegrity(target)).flatMap((c) => c.problems.map((x) => `${c.name} ${x.id}`)), [], 'a importação não parece adulteração');
    const users = (await target.query('SELECT handle, deleted_at FROM identity.app_user ORDER BY id')).rows.slice(before);
    assert.equal(users.length, 2);
    for (const u of users) { assert.match(u.handle, /^apagado-/); assert.ok(u.deleted_at); }
    const club = await one(target, `SELECT id FROM clubs.club WHERE universe_id = $1 AND name = 'Atlético Farol'`, [universeId]);
    assert.equal((await target.query('SELECT 1 FROM permissions.club_role WHERE club_id = $1', [club])).rowCount, 0);

    // O mundo continua: a chave antiga não engole um lançamento novo e as travas seguem ligadas.
    const again = folder(t);
    assert.deepEqual((await exportUniverse(target, universeId, again)).tables, m.tables);
    assert.equal((await post(target, club, 'jogo:1')).replayed, false);
    await assert.rejects(target.query(`UPDATE matches.match SET final_hash = '0' WHERE id = $1`, [matches[0]!.id]), /closed/);
    await assert.rejects(target.query('DELETE FROM finance.entry'), /append-only/);
  }
  assert.equal((await other.query('SELECT 1 FROM competitions.rule_set')).rowCount, 1);
  assert.equal((await db.query('SELECT 1 FROM competitions.rule_set')).rowCount, 1, 'regulamento igual é reaproveitado');
});

test('exportação recusa partida em andamento, mistura de universos e universo inexistente', async (t) => {
  const db = await freshDb(t), s = await seed(db);
  await assert.rejects(exportUniverse(db, s.universe, folder(t)), /1 partida\(s\) em andamento/);
  await assert.rejects(exportUniverse(db, '999', folder(t)), /universo 999 não existe/);
  await completeMatch(db, s.match);
  const o = await one(db, `INSERT INTO world.universe (name, kind, current_day) VALUES ('Outro','custom','2027-01-01') RETURNING id`);
  const c = await one(db, `INSERT INTO world.country (universe_id, code, name) VALUES ($1,'X','X') RETURNING id`, [o]);
  const p = await one(db, `INSERT INTO players.player (universe_id, country_id, full_name, birth_date, gender, preferred_foot, height_cm) VALUES ($1,$2,'P','2008-01-01','men','left',170) RETURNING id`, [o, c]);
  await exportUniverse(db, s.universe, folder(t));
  await db.query(`INSERT INTO academy.potential_estimate VALUES ($1,$2,'2027-01-01',50,80,0.7)`, [p, s.clubs[0]]); // nenhuma chave do banco impede isto
  const dir = folder(t);
  for (const u of [s.universe, o]) await assert.rejects(exportUniverse(db, u, dir), /potential_estimate tem linha que aponta para outro universo/);
  assert.equal(existsSync(dir), false);
});

test('importação recusa pasta adulterada, outro esquema e versão desconhecida, sem deixar nada', async (t) => {
  const db = await freshDb(t), s = await rich(db), dir = folder(t), target = await freshDb(t);
  await exportUniverse(db, s.universe, dir);
  const before = await print(target), mf = join(dir, 'manifest.json'), good = readFileSync(mf, 'utf8');
  const manifest = (f: (m: any) => void) => { const m = JSON.parse(good); f(m); writeFileSync(mf, JSON.stringify(m)); };
  /** Troca o conteúdo e refaz a soma: simula quem adultera sabendo o formato. */
  const forge = async (table: string, f: (s: string) => string, error: RegExp) => {
    const file = join(dir, `${table}.jsonl`), old = readFileSync(file, 'utf8'), text = f(old);
    assert.notEqual(text, old);
    writeFileSync(file, text);
    await assert.rejects(importUniverse(target, dir, [STEP]), /exportação corrompida/);
    manifest((m) => { m.tables[table] = { rows: text.split('\n').length - 1, sha256: createHash('sha256').update(text).digest('hex') }; });
    await assert.rejects(importUniverse(target, dir, [STEP]), error);
    writeFileSync(file, old);
    writeFileSync(mf, good);
  };
  await forge('finance.entry', (x) => x.replace('-9007199254740993', '-9007199254740992'), /not balanced/);
  await forge('players.player', (x) => x.replace('2008-05-01', '1980-05-01').replace('"men"', '"women"'), /not eligible/);
  await forge('clubs.team', (x) => x.replace('"club_id": 1', '"club_id": 77'), /null value in column "club_id"/);
  await forge('world.country', (x) => x.replace('"confederation_id": 1', '"confederation_id": 77'), /divergente em: world\.country/);
  await forge('world.universe', (x) => x + x.replace('"id": 1', '"id": 2'), /exatamente um universo/);

  await assert.rejects(importUniverse(target, dir, []), /versão 2, e este código só conhece até a 1/);
  manifest((m) => { m.users = 3; });
  await assert.rejects(importUniverse(target, dir, [STEP]), /divergente em: usuários/);
  manifest((m) => { m.migrations.pop(); });
  await assert.rejects(importUniverse(target, dir, [STEP]), /outras migrações/);
  manifest((m) => { m.format = 2; });
  await assert.rejects(importUniverse(target, dir, [STEP]), /formato de exportação desconhecido/);
  assert.deepEqual(compare(before, await print(target)), []);
  writeFileSync(mf, good);
  await importUniverse(target, dir, [STEP]);
});

test('toda tabela do banco está classificada, e uma nova sem classificação é recusada', async (t) => {
  const db = await freshDb(t);
  const names = async () => (await inTx(db, universeTables)).map((x) => x.name);
  const base = await names();
  assert.ok(base.includes('matches.match'));
  // Ligada ao universo por chave estrangeira: entra sozinha.
  await db.query('CREATE TABLE world.weather (country_id bigint REFERENCES world.country, day date, rain int, PRIMARY KEY (country_id, day))');
  assert.deepEqual((await names()).filter((n) => !base.includes(n)), ['world.weather']);
  const refused = async (ddl: string, error: RegExp) => { await db.query(`DROP TABLE IF EXISTS world.x; CREATE TABLE world.x ${ddl}`); await assert.rejects(names(), error); };
  await refused('(name text)', /world\.x: tabela não classificada/);
  await refused('(universe_id bigint REFERENCES world.universe, seen_by bigint)', /world\.x\.seen_by: pode guardar uma referência/);
  await refused('(universe_id bigint REFERENCES world.universe, extra jsonb)', /world\.x\.extra: pode guardar uma referência/);
  await refused('(universe_id bigint REFERENCES world.universe, code text UNIQUE)', /é única entre universos/);
  await refused('(universe_id bigint REFERENCES world.universe, s uuid REFERENCES identity.session)', /depende de identity\.session, que não é exportada/);
});

test('volume: universo sintético com dezenas de milhares de linhas', async (t) => {
  const db = await freshDb(t), dir = folder(t), target = await freshDb(t);
  const u = await synthetic(db, 1000, 60);
  const m = await exportUniverse(db, u, dir);
  const rows = Object.values(m.tables).reduce((n, f) => n + f.rows, 0);
  assert.ok(rows > 50_000, String(rows));
  const { universeId } = await importUniverse(target, dir);
  assert.deepEqual((await exportUniverse(target, universeId, folder(t))).tables, m.tables);
});

/** Só dados de teste: atletas com evolução, contratos e lançamentos balanceados. */
export async function synthetic(db: Db, players: number, history: number): Promise<string> {
  const u = await one(db, `INSERT INTO world.universe (name, kind, current_day) VALUES ('Sintético','custom','2027-01-01') RETURNING id`);
  const c = await one(db, `INSERT INTO world.country (universe_id, code, name) VALUES ($1,'S','S') RETURNING id`, [u]);
  await db.query(`INSERT INTO clubs.club (universe_id, country_id, name, short_name, control, content_origin) SELECT $1, $2, 'Clube ' || n, 'CL', 'ai', 'procedural' FROM generate_series(1, 20) n`, [u, c]);
  await db.query(`INSERT INTO finance.account (club_id, code, kind) SELECT id, code, kind FROM clubs.club, (VALUES ('cash','asset'),('tickets','revenue')) a(code, kind) WHERE universe_id = $1`, [u]);
  await db.query(`INSERT INTO players.player (universe_id, country_id, full_name, birth_date, gender, preferred_foot, height_cm) SELECT $1, $2, 'Atleta ' || n, date '2000-01-01' + n % 3000, 'men', 'right', 160 + n % 40 FROM generate_series(1, $3::int) n`, [u, c, players]);
  await db.query(`INSERT INTO players.attribute_history SELECT id, date '2017-01-01' + n * 30, 1 + n % 99, 50, 50, 50, 50, 50, 50, 50, 50, 50, 50 FROM players.player, generate_series(1, $2::int) n WHERE universe_id = $1`, [u, history]);
  await db.query(`INSERT INTO contracts.contract (universe_id, club_id, player_id, period, wage_cents_month) SELECT $1, (SELECT min(id) FROM clubs.club WHERE universe_id = $1) + id % 20, id, daterange('2027-01-01', '2028-01-01'), 1000 * (id % 500) FROM players.player WHERE universe_id = $1`, [u]);
  await db.query(`WITH t AS (INSERT INTO finance.transaction (club_id, world_day, description, idempotency_key) SELECT id, date '2020-01-01' + n, 'x', 's' || n FROM clubs.club, generate_series(1, $2::int / 10) n WHERE universe_id = $1 RETURNING id, club_id)
    INSERT INTO finance.entry (club_id, transaction_id, account_id, amount_cents) SELECT t.club_id, t.id, a.id, CASE a.code WHEN 'cash' THEN 100 ELSE -100 END * (1 + t.id % 1000) FROM t JOIN finance.account a USING (club_id)`, [u, players]);
  return u;
}
