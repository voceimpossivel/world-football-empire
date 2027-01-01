/**
 * Em quantos anos cada obra se paga, num mundo real recém-criado, por divisão do Brasil.
 * Uso: WFE_TEST_DATABASE_URL=... (ou PostgreSQL no caminho) node bench/works-return.ts [--clubs=Brusque,Flamengo]
 */
import type { TestContext } from 'node:test';
import { seatYear } from '../src/app/world/stadium-rules.ts';
import { foundUniverse } from '../src/app/world/found.ts';
import { economy } from '../src/app/world/finance.ts';
import { biggestWork, evolutionReturn, betterDrainage, expansion, moreServices, newPitch, refit, STADIUM, type Evolution } from '../src/app/world/stadium-rules.ts';
import { fanBase } from '../src/app/world/economy.ts';
import { homeGamesOf } from '../src/app/world/works.ts';
import { connect, inTx, migrate } from '../src/platform/db.ts';
import { cluster } from '../test/cluster.ts';

const cleanups: (() => unknown)[] = [];
const server = await cluster({ after: (f: () => unknown) => { cleanups.unshift(f); } } as unknown as TestContext);
const db = connect(server.url);
await migrate(db);
const u = (await foundUniverse(db, 'real', 1)).universeId;
const named = (process.argv.find((a) => a.startsWith('--clubs='))?.slice(8) ?? 'Brusque,Flamengo').split(',');

await inTx(db, async (tx) => {
  const day = (await tx.query<{ d: string }>('SELECT current_day::text d FROM world.universe WHERE id = $1', [u])).rows[0]!.d;
  const { clubs, grounds: g } = await economy(tx, u, day, false);
  const code = (await tx.query<{ id: string }>("SELECT id FROM world.country WHERE universe_id = $1 AND code = 'BRA'", [u])).rows[0]!.id;
  const owned = [...g.homes.values()].filter((h) => h.tenure === 'owner' || named.includes(clubs.get(h.clubId)!.name)).map((h) => ({ h, c: clubs.get(h.clubId)! })).filter((x) => x.c.countryId === code && x.c.capacity);
  const games = await homeGamesOf(tx, owned.map((x) => x.c));
  const rows = owned.map(({ h, c }) => {
    const n = c.capacity!, wanted = Math.round(Math.min(Math.max(STADIUM.minWork, n * .25), biggestWork(n, c.reputation)) / 100) * 100;
    const years = (e: Evolution | null) => { if (!e) return null; const r = evolutionReturn(c, e, games(c.id)); return r > 0 ? Number(e.costCents) / 100 / r : Infinity; };
    const exp = wanted >= STADIUM.minWork ? expansion(n, wanted, c.market, seatYear(c, 19)) : null;
    return { name: c.name, tier: c.tier, rep: c.reputation, capacity: n, fans: Math.round(fanBase(c.reputation)), games: games(c.id), owner: h.tenure === 'owner',
      seats: exp?.seats ?? 0, costMi: exp ? Number(exp.costCents) / 1e8 : null, gainMi: exp ? evolutionReturn(c, exp, games(c.id)) / 1e6 : null,
      expand: years(exp), services: years(moreServices(n, c.services ?? 0, c.market)), boxes: years(refit(n, null, { popular: 200, premium: 120, box: 30 }, c.market)),
      small: ([['bares', moreServices(n, c.services ?? 0, c.market)], ['camarotes', refit(n, null, { popular: 200, premium: 80, box: 40 }, c.market)], ['sintetico', newPitch(n, 'synthetic', c.market)], ['drenagem', betterDrainage(n, g.stadiums.get(h.stadiumId)!.drainage, c.market)]] as const)
        .map(([k, e]) => e && { k, cost: Number(e.costCents) / 100, year: evolutionReturn(c, e, games(c.id)) }) };
  });
  const median = (v: (number | null)[]) => { const s = v.filter((x): x is number => x !== null).sort((a, b) => a - b); return s.length ? s[Math.floor(s.length / 2)]! : null; };
  const show = (x: number | null) => (x === null ? '-' : x > 100 ? '>100' : x.toFixed(x < 10 ? 1 : 0));
  for (const tier of [1, 2, 3, 4]) {
    const of = rows.filter((r) => r.tier === tier && r.owner), full = of.filter((r) => r.fans > r.capacity * 1.3), slack = of.filter((r) => r.fans <= r.capacity);
    console.log(`Série ${'ABCD'[tier - 1]}: ${of.length} donos; capacidade mediana ${median(of.map((r) => r.capacity))}; custo mediano ${show(median(of.map((r) => r.costMi)))} mi, ganho ${show(median(of.map((r) => r.gainMi)))} mi/ano`);
    console.log(`  ampliar: todos ${show(median(of.map((r) => r.expand)))} anos; casa pequena para a torcida (${full.length}) ${show(median(full.map((r) => r.expand)))}; casa sobrando (${slack.length}) ${show(median(slack.map((r) => r.expand)))}; serviços ${show(median(of.map((r) => r.services)))}; camarotes ${show(median(of.map((r) => r.boxes)))}`);
  }
  for (const tier of [1, 2, 3, 4]) for (const k of ['bares', 'camarotes', 'sintetico', 'drenagem']) {
    const v = rows.filter((r) => r.tier === tier && r.owner).map((r) => ({ games: r.games, x: r.small.find((s) => s?.k === k) })).filter((r) => r.x);
    console.log(`Série ${'ABCD'[tier - 1]} ${k} (${v.length}): custo ${show(median(v.map((r) => r.x!.cost / 1e6)))} mi; ganho por jogo ${median(v.map((r) => Math.round(r.x!.year / r.games)))}; temporadas ${show(median(v.map((r) => (r.x!.year > 0 ? r.x!.cost / r.x!.year : Infinity))))}`);
  }
  for (const r of rows.filter((x) => named.includes(x.name))) console.log(JSON.stringify(r));
});
await db.end();
for (const f of cleanups) await f();
