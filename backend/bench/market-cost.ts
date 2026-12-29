// Custo do mercado por dia no universo padrão (168 clubes), só a parte do mercado na transação que fecha o dia.
// Uso: WFE_LAB_DATABASE_URL=postgresql://.../postgres node bench/market-cost.ts
import { randomBytes } from 'node:crypto';
import { connect, inTx, migrate } from '../src/platform/db.ts';
import { foundUniverse } from '../src/app/world/found.ts';
import { marketDay } from '../src/app/world/market.ts';
import { lockUniverse, nextDay } from '../src/modules/world/contract.ts';
import { defaultUniverse } from '../src/app/universe/generate.ts';

const admin = process.env['WFE_LAB_DATABASE_URL'];
if (!admin) throw new Error('falta WFE_LAB_DATABASE_URL');
const name = `lab_${randomBytes(6).toString('hex')}`, root = connect(admin), url = new URL(admin);
await root.query(`CREATE DATABASE ${name}`);
url.pathname = `/${name}`;
const db = connect(url.href);
try {
  await migrate(db);
  const { universeId: u } = await foundUniverse(db, defaultUniverse, 7), open: number[] = [], shut: number[] = [];
  let transfers = 0, offers = 0;
  for (let i = 0; i < 35; i++) await inTx(db, async (tx) => {
    const c = await lockUniverse(tx, u), t0 = performance.now(), r = await marketDay(tx, c);
    (r.open ? open : shut).push(performance.now() - t0);
    transfers += r.transfers; offers += r.offers;
    await nextDay(tx, u, c.day);
  });
  const show = (l: number[]) => { const s = l.sort((a, b) => a - b); return `${s.length} dias, mediana ${s[s.length >> 1]!.toFixed(1)} ms, pior ${s.at(-1)!.toFixed(1)} ms`; };
  console.log(`com janela: ${show(open)}; sem janela: ${show(shut)}; ${offers} propostas, ${transfers} transferências`);
} finally {
  await db.end();
  await root.query(`DROP DATABASE ${name} WITH (FORCE)`);
  await root.end();
}
