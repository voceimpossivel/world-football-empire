import test from 'node:test';
import assert from 'node:assert/strict';
import { smallUniverse } from '../src/app/universe/generate.ts';
import { ASIDE_AFTER, decisions, partOf } from '../src/app/world/aside.ts';
import { advanceDay, closeDay, openDay, playDay } from '../src/app/world/clock.ts';
import { foundUniverse } from '../src/app/world/found.ts';
import { dayTrouble, paceFailed, setPace } from '../src/modules/world/contract.ts';
import { recordOffer } from '../src/modules/contracts/contract.ts';
import { inTx, type Db } from '../src/platform/db.ts';
import { start } from './api-support.ts';
import { walkTo } from './support.ts';

const config = { ...smallUniverse, countries: 1, confederations: 1, clubsPerDivision: 4 };

/** O que as decisões não escrevem, e que por isso tem de sair igual com ou sem uma delas. */
const rest = async (db: Db, u: string) => (await db.query(`SELECT u.current_day::text "day",
  (SELECT string_agg(concat_ws(':', f.id, m.status, m.home_score, m.away_score), ',' ORDER BY f.id) FROM matches.match m JOIN calendar.fixture f ON f.id = m.fixture_id WHERE f.universe_id = u.id) games
  FROM world.universe u WHERE u.id = $1`, [u])).rows[0];

test('dia travado: cada decisão da IA que falha é desfeita e registrada, e o resto do dia sai igual', async (t) => {
  // Fim de mês (palco de shows e obras) e uma segunda-feira de julho, com a janela aberta e a procura por quem acaba contrato.
  const covered = new Set<string>();
  for (const day of ['2027-05-31', '2027-07-12']) {
    const base = await start(t), { universeId: u } = await foundUniverse(base.db, config, 11);
    await walkTo(base.db, u, day);
    const seen = new Set<string>();
    await advanceDay(base.db, u, { inject: (d) => seen.add(d) });
    const expected = await rest(base.db, u);

    for (const broken of seen) {
      covered.add(broken);
      const x = await start(t), { universeId: id } = await foundUniverse(x.db, config, 11);
      await walkTo(x.db, id, day);
      const clock = await openDay(x.db, id), ran = new Set<string>();
      await playDay(x.db, clock);
      const inject = (d: string) => { ran.add(d); if (d === broken) throw new Error(`falha em ${d}`); };
      await assert.rejects(closeDay(x.db, clock, { inject }), /falha em/, 'sem falhas anteriores, o fechamento cai como antes');
      ran.clear();
      await closeDay(x.db, clock, { inject, aside: true });
      assert.deepEqual([...ran].sort(), [...seen].sort(), `${broken}: as outras rodaram`);
      assert.deepEqual(await rest(x.db, id), expected, broken);
      const log = (await x.db.query(`SELECT DISTINCT detail->>'decision' d FROM platform.audit WHERE action = 'world.decision_skipped' AND target = $1`, [`universe:${id}`])).rows;
      assert.deepEqual(log.map((r) => r.d), [broken]);
      await advanceDay(x.db, id); // e o mundo continua
    }
  }
  for (const d of ['shows', 'works', 'renewals', 'tryouts', 'market', 'pre_contracts']) assert.ok(covered.has(d), d);
});

test('dia travado: o que o banco só recusaria no commit é desfeito junto com a decisão', async (t) => {
  const { db } = await start(t), { universeId: u } = await foundUniverse(db, config, 11);
  const c = (await db.query<{ club: string; player: string; day: string }>(`SELECT c.club_id::text club, c.player_id::text player, w.current_day::text "day" FROM contracts.contract c JOIN world.universe w ON w.id = c.universe_id WHERE c.universe_id = $1 AND c.period @> w.current_day ORDER BY c.id LIMIT 1`, [u])).rows[0]!;
  // Uma proposta aceita que não vira contrato, como a falha que travou o dia: o banco a recusa só no fim da transação.
  await inTx(db, async (tx) => {
    await decisions(tx, { id: u, day: c.day }, { aside: true })('renewals', () => recordOffer(tx, {
      universeId: u, clubId: c.club, playerId: c.player, kind: 'free_agent', madeOn: c.day, attempt: 1, contractId: null, category: 'men_first',
      oldWageCentsMonth: '0', wageCentsMonth: '123000', contractUntil: '2030-01-01', outcome: 'accepted', reason: null, askedWageCentsMonth: null, askedUntil: null,
    }));
  });
  assert.equal((await db.query('SELECT 1 FROM contracts.offer WHERE universe_id = $1', [u])).rowCount, 0);
  assert.equal((await db.query(`SELECT 1 FROM platform.audit WHERE action = 'world.decision_skipped'`)).rowCount, 1);
});

test('dia travado: falha em jogos ou no caixa não é engolida, mesmo depois de várias tentativas', async (t) => {
  const world = async () => { const { db } = await start(t), { universeId: u } = await foundUniverse(db, config, 11); return { db, u }; };
  const stays = async ({ db, u }: { db: Db; u: string }, day: string) => {
    assert.equal((await db.query('SELECT current_day::text d FROM world.universe WHERE id = $1', [u])).rows[0].d, day);
    assert.equal((await db.query(`SELECT 1 FROM platform.audit WHERE action = 'world.decision_skipped'`)).rowCount, 0);
  };
  // Jogos sem placar: o dia tem de continuar parado.
  const a = await world(), { db, u } = a;
  const match = (await db.query<{ d: string }>(`SELECT min(world_day)::text d FROM calendar.fixture WHERE universe_id = $1 AND world_day > (SELECT current_day FROM world.universe WHERE id = $1)`, [u])).rows[0]!.d;
  await walkTo(db, u, match);
  const games = await openDay(db, u);
  await assert.rejects(closeDay(db, games, { aside: true }));
  await stays(a, match);
  // Caixa: o lançamento do fechamento do mês falha no banco.
  const b = await world();
  await walkTo(b.db, b.u, '2027-05-31'); // fim de mês e segunda-feira: fecha as contas e há decisões da IA
  const clock = await openDay(b.db, b.u);
  await playDay(b.db, clock);
  await b.db.query(`CREATE FUNCTION public.boom() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'caixa quebrado'; END $$`);
  await b.db.query('CREATE TRIGGER boom BEFORE INSERT ON finance.transaction FOR EACH ROW EXECUTE FUNCTION public.boom()');
  await assert.rejects(closeDay(b.db, clock, { aside: true }), /caixa quebrado/);
  await stays(b, clock.day);
});

test('dia travado: quando o dia para, o anfitrião vê em palavras o que travou', async (t) => {
  const x = await start(t), { db } = x, { universeId: u } = await foundUniverse(db, config, 11);
  await inTx(db, (tx) => setPace(tx, u, { daySeconds: 3600, lineupSeconds: 0, kickoffSeconds: [60], speed: 8 }));
  // Notícias: parte que não se pula.
  await db.query(`CREATE FUNCTION public.boom() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'imprensa quebrada'; END $$`);
  await db.query('CREATE TRIGGER boom BEFORE INSERT ON press.news FOR EACH ROW EXECUTE FUNCTION public.boom()');
  // Anda até o primeiro dia que tem notícia: é nele que o fechamento para.
  let clock = await openDay(db, u), error: unknown = null;
  for (let n = 0; n < 60 && !error; n++) {
    await playDay(db, clock);
    error = await closeDay(db, clock, { aside: true }).then(() => null, (e: unknown) => e);
    if (!error) clock = await openDay(db, u);
  }
  assert.ok(error, 'nenhum dia com notícia');
  assert.equal(partOf(error), 'news');
  assert.deepEqual(await dayTrouble(db, u, clock.day, ASIDE_AFTER), { trouble: null, stalledOn: null });
  for (let i = 0; i < ASIDE_AFTER; i++) await paceFailed(db, u, (error as Error).message, partOf(error));
  assert.deepEqual(await dayTrouble(db, u, clock.day, ASIDE_AFTER), { trouble: 'stalled', stalledOn: 'news' });
});
