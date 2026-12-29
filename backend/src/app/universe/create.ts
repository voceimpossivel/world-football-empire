// Uso: WFE_DATABASE_URL=... node src/app/universe/create.ts --name X --seed N [--countries N] [--confederations N] [--divisions N] [--clubs N] [--kind official|custom|competitive]
import { parseArgs } from 'node:util';
import { connect, migrate } from '../../platform/db.ts';
import { defaultUniverse, generateUniverse } from './generate.ts';
import { saveUniverse } from './save.ts';

const kinds = ['official', 'custom', 'competitive'] as const;
let db: ReturnType<typeof connect> | undefined;
try {
  const s = { type: 'string' } as const;
  const { values: v } = parseArgs({ options: { name: s, seed: s, countries: s, confederations: s, divisions: s, clubs: s, kind: s } });
  const url = process.env['WFE_DATABASE_URL'];
  if (!url || !v.name || !v.seed) throw new Error('uso: WFE_DATABASE_URL=... node src/app/universe/create.ts --name X --seed N [--countries N] [--confederations N] [--divisions N] [--clubs N] [--kind official|custom|competitive]');
  const kind = kinds.find((k) => k === (v.kind ?? 'official'));
  if (!kind) throw new Error(`tipo de universo desconhecido: ${v.kind}`);
  const countries = Number(v.countries ?? defaultUniverse.countries);
  const config = {
    ...defaultUniverse, countries, confederations: Number(v.confederations ?? Math.min(defaultUniverse.confederations, countries)),
    divisions: Number(v.divisions ?? defaultUniverse.divisions), clubsPerDivision: Number(v.clubs ?? defaultUniverse.clubsPerDivision),
  };
  const t0 = performance.now(), plan = generateUniverse(config, v.seed), t1 = performance.now();
  db = connect(url);
  await migrate(db);
  const t2 = performance.now(), saved = await saveUniverse(db, plan, { name: v.name, kind });
  console.log(`universo ${saved.universeId} "${v.name}" criado com a semente ${plan.seed}: gerado em ${Math.round(t1 - t0)} ms, gravado em ${Math.round(performance.now() - t2)} ms`);
  console.table(saved.totals);
} catch (e) {
  console.error((e as Error).message);
  process.exitCode = 1;
} finally {
  await db?.end();
}
