// Uso: node --test bench/world-year-lab.ts (LAB_SEED). Um ano do mundo padrão (clubes reais), só clubes da IA, partida resumida:
// vendas pagas, preço mediano, dinheiro movimentado, clubes no vermelho e o tempo de fechar cada dia.
import test from 'node:test';
import pg from 'pg';
const acc = new Map<string, [number, number, number]>();
const raw = pg.Client.prototype.query as (...a: any[]) => any;
(pg.Client.prototype as any).query = function (this: unknown, ...a: any[]) {
  const text = String(typeof a[0] === 'string' ? a[0] : a[0]?.text).replace(/\s+/g, ' ').slice(0, 220), t0 = performance.now();
  const out = raw.apply(this, a);
  const done = (r?: { rowCount?: number }) => { const e = acc.get(text) ?? [0, 0, 0]; e[0]++; e[1] += performance.now() - t0; e[2] += r?.rowCount ?? 0; acc.set(text, e); };
  if (out && typeof out.then === 'function') out.then(done, () => done());
  return out;
};
import { advanceDay } from '../src/app/world/clock.ts';
import { financialHealth } from '../src/app/world/finance.ts';
import { foundUniverse } from '../src/app/world/found.ts';
import { inTx } from '../src/platform/db.ts';
import { freshDb } from '../test/support.ts';
import { fakeEngine, today } from '../test/world-support.ts';

const SEED = Number(process.env['LAB_SEED'] ?? 7);
test('um ano do mundo padrão', async (t) => {
  fakeEngine(t);
  const db = await freshDb(t), { universeId: u } = await foundUniverse(db, 'real', SEED);
  await db.query('UPDATE world.universe SET summary_matches = true WHERE id = $1', [u]);
  const clubs = (await db.query<{ id: string }>('SELECT id FROM clubs.club WHERE universe_id = $1 ORDER BY id', [u])).rows.map((r) => r.id);
  console.log('START', SEED, clubs.length, await today(db, u));
  for (let year = 2027; year < 2027 + Number(process.env['LAB_SEASONS'] ?? 1); year++) {
  const times: number[] = [], market: number[] = [], slow: [number, string][] = [];
  for (let day = await today(db, u); day < `${process.env['LAB_UNTIL'] ?? `${year + 1}-01-01`}`; day = await today(db, u)) {
    acc.clear(); const cpu = process.cpuUsage(); const t0 = performance.now(), report = await advanceDay(db, u), s = (performance.now() - t0) / 1000;
    times.push(s);
    if (s > 30 || day === '2028-09-28') {
      const c = process.cpuUsage(cpu), top = [...acc].sort((a, b) => b[1][1] - a[1][1]);
      console.log('SLOW', day, s.toFixed(1), 'nodecpu', ((c.user + c.system) / 1e6).toFixed(1), 'sql', (top.reduce((x, y) => x + y[1][1], 0) / 1000).toFixed(1), 'n', top.reduce((x, y) => x + y[1][0], 0));
      for (const [q, [n, ms, rows]] of top.slice(0, 7)) console.log('Q', day, n, (ms / 1000).toFixed(1), rows, q);
    }
    slow.push([s, day]);
    if ((report as { market?: { open: boolean } }).market?.open) market.push(s);
    if (day.endsWith('-01') || day.endsWith('-15')) console.log('AT', SEED, day, times.length, times.reduce((a, b) => a + b, 0).toFixed(0));
  }
  const deals = (await db.query<{ n: number; total: string; mid: string; formed: number }>(
    `SELECT count(*)::int n, coalesce(sum(t.fee_cents), 0)::text total, coalesce(percentile_disc(.5) WITHIN GROUP (ORDER BY t.fee_cents), 0)::text mid,
       count(*) FILTER (WHERE (SELECT c.club_id FROM academy.squad_member s JOIN clubs.team c ON c.id = s.team_id WHERE s.player_id = t.player_id AND c.category <> 'men_first' ORDER BY lower(s.period) NULLS FIRST LIMIT 1) = t.from_club_id)::int formed
     FROM transfers.transfer t WHERE t.universe_id = $1 AND extract(year FROM t.completed_on) = $2`, [u, year])).rows[0]!;
  const health = await inTx(db, (tx) => financialHealth(tx, clubs));
  let red = 0, late = 0, cash = 0;
  for (const h of health.values()) { if (h.cashCents < 0n) red++; if (h.payablesCents > 0n) late++; cash += Number(h.cashCents) / 100; }
  const sorted = [...times].sort((a, b) => a - b), mean = (l: number[]): number => l.reduce((a, b) => a + b, 0) / Math.max(1, l.length);
  console.log('RESULT', SEED, year, JSON.stringify({ lentos: slow.sort((a, b) => b[0] - a[0]).slice(0, 4).map(([t, d]) => `${d}:${t.toFixed(1)}`), vendas: deals.n, formados: deals.formed, medianaMi: Number(deals.mid) / 1e8, movimentadoMi: Math.round(Number(deals.total) / 1e8), vermelho: red, atrasados: late, caixaBi: Math.round(cash / 1e8) / 10,
    dias: times.length, totalMin: +(times.reduce((a, b) => a + b, 0) / 60).toFixed(1), diaMedio: +mean(times).toFixed(2), dia95: +sorted[Math.floor(sorted.length * .95)]!.toFixed(2), diaMax: +sorted.at(-1)!.toFixed(1), diaDeJanela: +mean(market).toFixed(2), diasDeJanela: market.length }));
  }
});
