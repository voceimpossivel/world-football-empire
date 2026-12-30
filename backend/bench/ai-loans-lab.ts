// Uso: LAB_SEED=7 WFE_TEST_DATABASE_URL=... node bench/ai-loans-lab.ts. Dois mundos iguais: num, os clubes da IA emprestam entre si; no outro, não.
// Compara os MESMOS atletas em 30/11: minutos e quanto o nível subiu. O motor é o de teste. LAB_REAL=1: só o tempo de uma quarta-feira no mundo de clubes verdadeiros.
import test from 'node:test';
import { smallUniverse } from '../src/app/universe/generate.ts';
import { foundUniverse } from '../src/app/world/found.ts';
import { LENDING, lendingDay } from '../src/app/world/lending.ts';
import { rating } from '../src/modules/academy/contract.ts';
import { inTx } from '../src/platform/db.ts';
import { freshDb } from '../test/support.ts';
import { fakeEngine, runTo } from '../test/world-support.ts';

const SEED = Number(process.env['LAB_SEED'] ?? 7);
test('clubes da IA emprestando', async (t) => {
  if (process.env['LAB_REAL']) {
    const db = await freshDb(t), { universeId: u } = await foundUniverse(db, 'real', SEED);
    for (const day of ['2027-01-13', '2027-01-20']) {
      const from = performance.now(), made = await inTx(db, (tx) => lendingDay(tx, { id: u, day }));
      console.log(day, `${made} empréstimos em ${Math.round(performance.now() - from)} ms`);
    }
    return;
  }
  fakeEngine(t);
  const live = async (out: number) => {
    (LENDING as { out: number }).out = out;
    const db = await freshDb(t), { universeId: u } = await foundUniverse(db, { ...smallUniverse, countries: 1, confederations: 1, clubsPerDivision: 10, squads: { men_first: 26, men_u20: 24, men_u17: 20 } }, SEED);
    await runTo(db, u, '2027-11-30');
    const lent = new Set<string>((await db.query('SELECT p.full_name || p.birth_date n FROM transfers.loan l JOIN players.player p ON p.id = l.player_id')).rows.map((r) => r.n));
    const all = new Map<string, { minutes: number; growth: number }>();
    for (const p of (await db.query(`SELECT p.id, p.position, p.full_name || p.birth_date n, (SELECT coalesce(sum(minutes), 0)::int FROM academy.match_minutes m WHERE m.player_id = p.id) minutes FROM players.player p WHERE p.universe_id = $1 AND p.birth_date BETWEEN '2004-01-01' AND '2009-12-31'`, [u])).rows) {
      const h = (await db.query('SELECT * FROM players.attribute_history WHERE player_id = $1 ORDER BY effective_on', [p.id])).rows, r = (v: any) => rating(v, p.position === 'GK');
      all.set(p.n, { minutes: p.minutes, growth: r(h.at(-1)) - r(h[0]) });
    }
    return { lent, all };
  };
  const away = await live(LENDING.out), home = await live(0);
  const mean = (m: typeof away.all, k: 'minutes' | 'growth') => { const v = [...away.lent].filter((n) => away.all.has(n) && home.all.has(n)).map((n) => m.get(n)![k]); return (v.reduce((a, b) => a + b, 0) / v.length).toFixed(2); };
  console.log('semente', SEED, { emprestados: away.lent.size, com: [mean(away.all, 'minutes'), mean(away.all, 'growth')], sem: [mean(home.all, 'minutes'), mean(home.all, 'growth')] });
});
