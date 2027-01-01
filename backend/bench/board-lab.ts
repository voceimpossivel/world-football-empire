import { writeFileSync } from 'node:fs';
/**
 * Quantos clubes a diretoria cobraria e demitiria se todos fossem de pessoa: anda temporadas com o motor real e, em cada fim de mês,
 * julga cada clube com liga, como se quem o dirige tivesse chegado no primeiro dia. Mede a régua de src/modules/board/rules.ts.
 * Uso: WFE_MATCH_RUNNER=... node bench/board-lab.ts --seed=1 --seasons=2 --clubs=20
 */
import type { TestContext } from 'node:test';
import { BOARD, fallStep, judge, relegatedNow, type Goal, type Verdict } from '../src/modules/board/contract.ts';
const hist = new Array<number>(10).fill(0);
let unfair = 0;
import { defaultUniverse } from '../src/app/universe/generate.ts';
import { onTarget, standingOf, tooEarly } from '../src/app/world/board.ts';
import { advanceDay } from '../src/app/world/clock.ts';
import { foundUniverse } from '../src/app/world/found.ts';
import { connect, inTx, migrate } from '../src/platform/db.ts';
import { cluster } from '../test/cluster.ts';

const opt = (k: string, d: string): string => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const seed = Number(opt('seed', '1')), seasons = Number(opt('seasons', '2'));
const cleanups: (() => unknown)[] = [];
const server = await cluster({ after: (f: () => unknown) => { cleanups.unshift(f); } } as unknown as TestContext);
const db = connect(server.url);
await migrate(db);
await db.query('ALTER SYSTEM SET synchronous_commit = off');
await db.query('SELECT pg_reload_conf()');
const u = (await foundUniverse(db, { ...defaultUniverse, countries: 1, confederations: 1, clubsPerDivision: Number(opt('clubs', '20')) }, seed)).universeId;

interface Club { id: string; verdict: Verdict; goal?: Goal; warned: number; sacked: number; low: number; reviews: number; sackYear?: string; last?: Record<string, unknown> }
const clubs: Club[] = (await db.query<{ id: string }>(`SELECT c.id FROM clubs.club c WHERE universe_id = $1 ORDER BY id`, [u])).rows.map((r) => ({ id: r.id, verdict: 'ok', warned: 0, sacked: 0, low: 0, reviews: 0 }));
for (let year = 0; year < seasons;) {
  const { closedDay, day } = await advanceDay(db, u, { parallel: 4 });
  if (!day.endsWith('-01')) continue;
  await inTx(db, async (tx) => {
    for (const c of clubs) {
      const now = await standingOf(tx, c.id, closedDay);
      if (!now) continue;
      { const i = Math.min(9, Math.max(0, Math.floor(now.confidence / 10))); hist[i] = (hist[i] ?? 0) + 1; }
      let next = judge(c.verdict, now.confidence, tooEarly(now.played, now.teams) || onTarget(now));
      if (relegatedNow(now.goal, now.position, now.target, now.played, now.teams)) next = fallStep(c.verdict);
      // As travas da demissão: ninguém da metade de cima, e uma por clube por ano.
      if (next === 'dismissed' && (now.position === null || now.position <= Math.ceil(now.teams / 2) || c.sackYear === closedDay.slice(0, 4))) next = 'ultimatum';
      c.last = { day: closedDay, position: now.position, teams: now.teams, played: now.played, goal: now.goal, target: now.target, confidence: now.confidence, verdict: next };
      c.goal = now.goal; c.reviews++; if (now.confidence < BOARD.angry) c.low++;
      if (next === 'warning' && c.verdict === 'ok') c.warned++;
      if (next === 'dismissed') { c.sacked++; c.sackYear = closedDay.slice(0, 4); if (now.position !== null && now.position <= now.target + 2) unfair++; }
      // Quem cai começa de novo, como um sucessor no mesmo clube.
      c.verdict = next === 'dismissed' ? 'ok' : next;
    }
  });
  console.error(`${closedDay} fechado`);
  if (closedDay.endsWith('-12-31')) year++;
}
const judged = clubs.filter((c) => c.reviews), by = (f: (c: Club) => number) => judged.reduce((n, c) => n + f(c), 0);
const goals: Goal[] = ['title', 'top', 'promotion', 'upper_half', 'survive'];
writeFileSync('/tmp/cases.json', JSON.stringify(clubs.map((c) => ({ id: c.id, sacked: c.sacked, last: c.last })), null, 1));
console.log(JSON.stringify({ confidenceHist: hist, sackedWithinTargetPlus2: unfair,
  seed, seasons, clubs: judged.length, warnedPerClubSeason: +(by((c) => c.warned) / judged.length / seasons).toFixed(3), sackedPerClubSeason: +(by((c) => c.sacked) / judged.length / seasons).toFixed(3),
  lowMonths: +(by((c) => c.low) / by((c) => c.reviews)).toFixed(3),
  byGoal: Object.fromEntries(goals.map((g) => { const of = judged.filter((c) => c.goal === g); return [g, { clubs: of.length, sacked: of.reduce((n, c) => n + c.sacked, 0) }]; })),
}));
await db.end();
for (const f of cleanups) await f();
