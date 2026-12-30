import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { smallUniverse, type UniverseConfig } from '../src/app/universe/generate.ts';
import { foundUniverse } from '../src/app/world/found.ts';
import { attendance, openSeats, closeBooks, postWage, ticketPrice, type ClubEconomy } from '../src/app/world/economy.ts';
import { advanceDay } from '../src/app/world/clock.ts';
import { appointIdol, clubPosts, endPost } from '../src/app/posts.ts';
import { balanceDrift, postTransaction } from '../src/modules/finance/contract.ts';
import { inTx, type Db } from '../src/platform/db.ts';
import { AppError } from '../src/platform/errors.ts';
import { start } from './api-support.ts';
import { fakeEngine, runTo, story } from './world-support.ts';

const CONFIG: UniverseConfig = { ...smallUniverse, countries: 1, confederations: 1, clubsPerDivision: 4, squads: { men_first: 24, men_u20: 20, men_u17: 20 } };
const code = (c: string, ...fields: string[]) => (e: unknown) => { assert.ok(e instanceof AppError, String(e)); assert.deepEqual([e.code, e.fields], [c, fields]); return true; };

async function setup(t: TestContext) {
  const x = await start(t), { db } = x, { universeId: u } = await foundUniverse(db, CONFIG, 7);
  const clubs = (await db.query<{ id: string; name: string }>('SELECT id, name FROM clubs.club WHERE universe_id = $1 ORDER BY reputation DESC, id', [u])).rows, mine = clubs[0]!.id;
  const token = await x.login('dono'), me = (await x.call('GET', '/v1/me', { token })).body['id'] as string;
  assert.equal((await x.call('POST', `/v1/clubs/${mine}/claim`, { token })).status, 200);
  const idol = async (club: string, name: string, deceased = false): Promise<string> =>
    (await db.query(`INSERT INTO staff.idol (universe_id, club_id, name, line, deceased, content_origin) VALUES ($1,$2,$3,'FW',$4,'procedural') RETURNING id`, [u, club, name, deceased])).rows[0].id;
  await inTx(db, (tx) => postTransaction(tx, { clubId: mine, worldDay: '2027-01-10', description: 'aporte', idempotencyKey: 'aporte', entries: [{ account: 'cash', cents: 50_000_000_000n }, { account: 'equity', cents: -50_000_000_000n }] }));
  const wages = async () => Object.fromEntries((await clubPosts(db, me, mine)).posts.map((p) => [p.post, p.wageCentsMonth])) as Record<string, string>;
  return { ...x, u, clubs, mine, token, me, idol, wages };
}

test('embaixador: nada muda sem ele, os lugares abertos são o teto e o salário passa do ganho comum', () => {
  for (const reputation of [20, 45, 70, 95]) for (const capacity of [3000, 20_000, 70_000]) for (const tier of [1, 2]) {
    const home: ClubEconomy = { reputation, profile: 'buyer', capacity, tier, market: 1 }, gate = { home, awayReputation: reputation, homeForm: null, awayForm: null, friendly: false, luck: .5 };
    assert.equal(attendance({ ...gate, crowd: 1 }), attendance(gate));
    const gain = (attendance({ ...gate, crowd: 1.03 }) - attendance(gate)) * ticketPrice(home) * 22 / 12;
    assert.ok(gain > 0 && postWage('ambassador', home, 22, 1.03) > gain, `${reputation} ${capacity} ${tier}`);
    assert.equal(attendance({ ...gate, homeForm: 1, awayForm: 1, awayReputation: 100, luck: .999, crowd: 9 }), openSeats(home));
    assert.ok(postWage('youth_coordinator', home, 22, 1.05) >= 2000);
  }
  const m = { label: '2027-01', tv: 500n, sponsorship: 0n, wages: 100n, stadium: 0n, academy: 0n, operations: 0n, prizes: [], creditLimit: 0n }, b = { cash: 0n, loans: 0n, payables: 0n };
  assert.deepEqual(closeBooks(b, { ...m, posts: 0n }), closeBooks(b, m));
  assert.deepEqual(closeBooks(b, { ...m, posts: 30n }).filter((d) => d.key.endsWith(':posts')), [{ key: 'month:2027-01:posts', description: 'Ídolos em cargos do clube', entries: [{ account: 'wages', cents: 30n }, { account: 'cash', cents: -30n }] }]);
});

test('chamar e encerrar: quem pode, quem não pode ser chamado e o mês inteiro', async (t) => {
  fakeEngine(t);
  const x = await setup(t), { db, u, me, mine, clubs, token } = x, theirs = clubs[1]!.id;
  const [a, b, dead, foreign, twin] = [await x.idol(mine, 'Ana'), await x.idol(mine, 'Bia'), await x.idol(mine, 'Célio', true), await x.idol(theirs, 'Davi'), await x.idol(theirs, 'Ana')];
  const w = await x.wages(), call = (post: 'ambassador' | 'youth_coordinator', idolId: string, wage = w[post]!) => appointIdol(db, me, mine, { post, idolId, wageCentsMonth: wage });
  await assert.rejects(call('ambassador', dead), code('idol_unavailable', 'deceased'));
  await assert.rejects(call('ambassador', foreign), code('idol_not_found'));
  await assert.rejects(call('ambassador', a, '1'), code('version_conflict', `wage:${w['ambassador']}`));
  const stranger = (await x.call('GET', '/v1/me', { token: await x.login('outra') })).body['id'] as string;
  await assert.rejects(clubPosts(db, stranger, mine), code('forbidden'));
  await assert.rejects(appointIdol(db, stranger, mine, { post: 'ambassador', idolId: a, wageCentsMonth: w['ambassador']! }), code('forbidden'));

  // Quem treina um clube de verdade não acumula cargo; um treinador inventado de mesmo nome não atrapalha.
  const rename = (origin: string) => db.query(`UPDATE staff.coach SET name = 'Bia', content_origin = $2 WHERE club_id = $1`, [theirs, origin]);
  await rename('public');
  await assert.rejects(call('ambassador', b), code('idol_unavailable', 'other_post'));
  await rename('procedural');
  assert.equal((await clubPosts(db, me, mine)).posts.length, 2);

  const r = await x.call('POST', `/v1/clubs/${mine}/posts`, { token, body: { post: 'ambassador', idolId: a, wageCentsMonth: w['ambassador'] } });
  assert.deepEqual([r.status, r.body['replayed'], r.body['term'].endsOn], [200, false, null]);
  const day = (await db.query<{ d: string }>('SELECT current_day::text d FROM world.universe WHERE id = $1', [u])).rows[0]!.d, first = r.body['term'];
  assert.ok(first.startsOn > day);
  assert.equal((await call('ambassador', a)).replayed, true);
  await assert.rejects(call('ambassador', b), code('post_taken'));
  await assert.rejects(call('youth_coordinator', a), code('idol_unavailable', 'other_post'));
  // A mesma pessoa, ídolo de dois clubes, só trabalha em um: nem direto no banco.
  await assert.rejects(db.query(`INSERT INTO staff.post_term (universe_id, club_id, idol_id, idol_name, post, period, wage_cents_month, content_origin) VALUES ($1,$2,$3,'Ana','ambassador',daterange($4,NULL),1,'procedural')`, [u, theirs, twin, first.startsOn]), /one_post_per_person/);
  await assert.rejects(db.query(`INSERT INTO staff.post_term (universe_id, club_id, idol_id, idol_name, post, period, wage_cents_month, content_origin) VALUES ($1,$2,$3,'Célio','youth_coordinator',daterange($4,NULL),1,'procedural')`, [u, mine, dead, first.startsOn]), /foreign key/);

  const end = await x.call('DELETE', `/v1/clubs/${mine}/posts/${first.id}`, { token }), last = end.body['term'].endsOn as string;
  assert.equal(new Date(Date.parse(last) + 86_400_000).getUTCDate(), 1);
  assert.equal((await endPost(db, me, mine, first.id)).replayed, true);
  await assert.rejects(endPost(db, me, mine, '999999'), code('post_not_found'));
  // O próximo só entra quando o atual sair.
  const second = await call('ambassador', b);
  assert.equal(Date.parse(second.term.startsOn) - Date.parse(last), 86_400_000);
  assert.deepEqual((await clubPosts(db, me, mine)).posts.find((p) => p.post === 'ambassador')!.terms.map((q) => q.name), ['Ana', 'Bia']);

  // Largar o clube encerra tudo, e a IA não chama ninguém.
  assert.equal((await x.call('DELETE', `/v1/clubs/${mine}/claim`, { token })).status, 204);
  assert.equal((await db.query('SELECT 1 FROM staff.post_term WHERE universe_id = $1 AND upper(period) IS NULL', [u])).rowCount, 0);
});

test('dois mundos iguais, um com cargos: só o clube que chamou muda, o mês é cobrado uma vez e uma queda não repete nada', async (t) => {
  fakeEngine(t);
  const lived = async (posts: boolean) => {
    const x = await setup(t), { db, u, me, mine } = x, a = await x.idol(mine, 'Ana'), b = await x.idol(mine, 'Bia'), w = await x.wages();
    if (posts) for (const [post, idolId] of [['ambassador', a], ['youth_coordinator', b]] as const) await appointIdol(db, me, mine, { post, idolId, wageCentsMonth: w[post]! });
    await runTo(db, u, '2027-02-28');
    // Cai com o dia quase fechado: nada do mês fica gravado, e repetir cobra uma vez só.
    await assert.rejects(advanceDay(db, u, { checkpoint: (p) => { if (p === 'closing') throw new Error('queda'); } }), /queda/);
    await runTo(db, u, '2027-06-01');
    const crowds = (await db.query<{ club: string; day: string; n: number; cap: number }>(
      `SELECT h.club_id club, f.world_day::text || h.category "day", a.spectators n, a.capacity cap FROM matches.attendance a JOIN matches.match m ON m.id = a.match_id JOIN calendar.fixture f ON f.id = m.fixture_id JOIN clubs.team h ON h.id = f.home_team_id WHERE f.universe_id = $1 ORDER BY 2, 1`, [u])).rows;
    const growth = (await db.query<{ club: string; k: string; total: number }>(
      `SELECT t.club_id club, p.full_name || p.birth_date k, sum(v.value::int)::int total FROM academy.squad_member s JOIN clubs.team t ON t.id = s.team_id JOIN players.player p ON p.id = s.player_id
       JOIN LATERAL (SELECT * FROM players.attribute_history x WHERE x.player_id = p.id ORDER BY effective_on DESC LIMIT 1) h ON true CROSS JOIN LATERAL jsonb_each_text(to_jsonb(h) - 'player_id' - 'effective_on') v WHERE p.universe_id = $1 AND t.category <> 'men_first' AND upper(s.period) IS NULL GROUP BY 1, 2 ORDER BY 2`, [u])).rows;
    const paid = (await db.query<{ key: string; cents: string }>(`SELECT t.idempotency_key "key", e.amount_cents::text cents FROM finance.transaction t JOIN finance.entry e ON e.transaction_id = t.id JOIN finance.account a ON a.id = e.account_id AND a.code = 'wages' WHERE t.idempotency_key LIKE 'month:%:posts' ORDER BY 1`)).rows;
    assert.deepEqual(await balanceDrift(db), []);
    return { mine, w, crowds, growth, paid, told: await story(db, u) };
  };
  const [plain, busy] = [await lived(false), await lived(true)];
  assert.deepEqual(plain.paid, []);
  const month = String(BigInt(busy.w['ambassador']!) + BigInt(busy.w['youth_coordinator']!));
  assert.deepEqual(busy.paid, ['01', '02', '03', '04', '05'].map((m) => ({ key: `month:2027-${m}:posts`, cents: month })));
  const others = <T extends { club: string }>(r: { mine: string }, rows: T[]) => rows.filter((c) => c.club !== r.mine).map(({ club: _, ...c }) => c), own = <T extends { club: string }>(r: { mine: string }, rows: T[]) => rows.filter((c) => c.club === r.mine);
  assert.deepEqual(others(busy, busy.crowds), others(plain, plain.crowds));
  // A base do clube também vai ao banco do profissional: por uma partida que muda, um ou outro rival cansa ou se machuca diferente. O treino dos outros não muda.
  const [calm, changed] = [others(plain, plain.growth), others(busy, busy.growth)], same = new Map(calm.map((g) => [g.k, g.total]));
  assert.deepEqual(changed.map((g) => g.k), calm.map((g) => g.k));
  const moved = changed.filter((g) => same.get(g.k) !== g.total);
  assert.ok(moved.length <= calm.length * .02, `${moved.length} de ${calm.length} atletas de outros clubes`);
  const [before, after] = [own(plain, plain.crowds), own(busy, busy.crowds)];
  assert.ok(before.length > 0 && before.length === after.length, `${before.length} ${after.length}`);
  for (const [i, c] of after.entries()) assert.ok(c.n >= before[i]!.n && c.n <= Math.min(c.cap, Math.ceil(before[i]!.n * 1.03) + 1), `${before[i]!.n} -> ${c.n} de ${c.cap}`);
  assert.ok(after.some((c, i) => c.n > before[i]!.n));
  const sum = (r: { growth: { club: string; total: number }[]; mine: string }) => own(r, r.growth).reduce((n, g) => n + g.total, 0);
  t.diagnostic(`base do clube: ${sum(plain)} -> ${sum(busy)}; público: ${before.reduce((n, c) => n + c.n, 0)} -> ${after.reduce((n, c) => n + c.n, 0)}`);
  assert.ok(sum(busy) > sum(plain));
});
