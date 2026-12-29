// Uso: WFE_DATABASE_URL=... WFE_MATCH_RUNNER=... [WFE_VERBOSE=1] node src/app/world/run.ts --universe ID --days N
import { parseArgs } from 'node:util';
import { availableParallelism } from 'node:os';
import { connect, migrate } from '../../platform/db.ts';
import { paceOf } from '../../modules/world/contract.ts';
import { advanceDay } from './clock.ts';

const s = { type: 'string' } as const;
const { values: v } = parseArgs({ options: { universe: s, days: s } });
const url = process.env['WFE_DATABASE_URL'];
if (!url || !v.universe || !v.days) throw new Error('uso: --universe ID --days N');
const db = connect(url);
try {
  await migrate(db);
  // O servidor já anda com ele, e as pessoas contam com os horários.
  if ((await paceOf(db, [v.universe])).get(v.universe)?.paused === false) throw new Error('este universo tem ritmo: pause antes, com src/app/world/pace.ts --universe ID --pause');
  const t = performance.now();
  let played = 0, withoutScore = 0, last = '';
  for (let i = 0; i < Number(v.days); i++) {
    const t0 = performance.now(), r = await advanceDay(db, v.universe, { parallel: availableParallelism() });
    played += r.played; withoutScore += r.withoutScore; last = r.day;
    if (process.env['WFE_VERBOSE']) console.log(`${r.closedDay} ${r.played} jogos ${Math.round(performance.now() - t0)} ms`);
  }
  if (last) console.log(`hoje é ${last}: ${played} partidas, ${withoutScore} sem placar, em ${((performance.now() - t) / 1000).toFixed(1)} s`);
} finally { await db.end(); }
