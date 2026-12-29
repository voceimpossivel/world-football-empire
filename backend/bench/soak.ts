/**
 * Rodada ao vivo no universo padrão, com o motor real e a queda do servidor no meio.
 * Partidas de clubes de pessoas ao vivo, ordens dos treinadores a cada 10 s, SIGKILL depois de --kill segundos,
 * outro servidor no lugar, e no fim a conferência de integridade. Uso com a máquina livre:
 *   WFE_MATCH_RUNNER=... node bench/soak.ts --clubs=60 --speed=8 --kill=300
 */
import { fork, type ChildProcess } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import type { TestContext } from 'node:test';
import { fileURLToPath } from 'node:url';
import { claimClub } from '../src/app/claims.ts';
import { checkIntegrity } from '../src/app/integrity.ts';
import { defaultUniverse } from '../src/app/universe/generate.ts';
import { advanceDay } from '../src/app/world/clock.ts';
import { foundUniverse } from '../src/app/world/found.ts';
import { LiveMatches } from '../src/modules/matches/contract.ts';
import { setPace } from '../src/modules/world/contract.ts';
import { connect, inTx, LIVE_LIMITS, migrate } from '../src/platform/db.ts';
import { cluster } from '../test/cluster.ts';

const self = fileURLToPath(import.meta.url);
const opt = (k: string, d: number): number => Number(process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** O que o servidor publicado roda: partidas ao vivo aqui e o mundo em um processo próprio. Mais os treinadores, que mandam ordens. */
async function serve(url: string): Promise<void> {
  const db = connect(url, LIVE_LIMITS);
  const live = new LiveMatches(db, { capacity: 100, log: (m, e) => console.log(JSON.stringify({ log: m, e: String(e ?? '') })) });
  live.start();
  fork(new URL('../src/app/world/worker.ts', import.meta.url)).on('message', (m) => console.log(JSON.stringify({ worker: m })));
  const owners = new Map((await db.query<{ team: string; user_id: string }>(`SELECT t.id team, r.user_id FROM permissions.club_role r
    JOIN clubs.team t ON t.club_id = r.club_id AND t.category = 'men_first' WHERE r.role = 'owner'`)).rows.map((r) => [r.team, r.user_id]));
  const matches = new Map<string, { users: [string | undefined, string | undefined]; kickoff: number }>();
  const acks: number[] = [];
  let refused = 0;
  setInterval(async () => {
    for (const [id, m] of live.running) {
      if (!matches.has(id)) {
        const f = (await db.query<{ h: string; a: string; at: Date }>(`SELECT f.home_team_id h, f.away_team_id a, k.kickoff_at at FROM matches.match m
          JOIN calendar.fixture f ON f.id = m.fixture_id JOIN matches.kickoff k ON k.match_id = m.id WHERE m.id = $1`, [id])).rows[0]!;
        matches.set(id, { users: [owners.get(f.h), owners.get(f.a)], kickoff: f.at.getTime() });
      }
      for (const side of [0, 1] as const) {
        const userId = matches.get(id)!.users[side], t = performance.now();
        if (!userId) continue;
        m.submit({ matchId: id, userId, side, clientKey: randomUUID(), type: 1 + Math.floor(Math.random() * 3), a: Math.floor(Math.random() * 101) })
          .then(() => acks.push(performance.now() - t), () => { refused++; });
      }
    }
  }, 10_000);
  setInterval(() => {
    const late = [...live.running].filter(([id, m]) => matches.has(id) && !m.finished)
      .map(([id, m]) => Math.round(Date.now() - matches.get(id)!.kickoff - (m.head * 20) / m.speed)).sort((a, b) => a - b);
    acks.sort((a, b) => a - b);
    const at = (q: number) => Math.round((acks[Math.floor(acks.length * q)] ?? 0) * 10) / 10;
    console.log(JSON.stringify({ running: live.running.size, lateMs: { p50: late[late.length >> 1], max: late.at(-1) }, orders: acks.length, refused, orderMs: { p50: at(0.5), p99: at(0.99) } }));
  }, 5000);
}

async function main(): Promise<void> {
  const cleanups: (() => unknown)[] = [];
  const pg = await cluster({ after: (f: () => unknown) => { cleanups.unshift(f); } } as unknown as TestContext);
  const db = connect(pg.url), t0 = performance.now();
  const say = (...a: unknown[]) => console.log(((performance.now() - t0) / 1000).toFixed(1), ...a);
  await migrate(db);
  const u = (await foundUniverse(db, defaultUniverse, opt('seed', 11))).universeId;
  const day = (await db.query<{ d: string }>('SELECT min(world_day)::text d FROM calendar.fixture WHERE universe_id = $1', [u])).rows[0]!.d;
  const today = async () => (await db.query<{ d: string }>('SELECT current_day::text d FROM world.universe WHERE id = $1', [u])).rows[0]!.d;
  while (await today() < day) await advanceDay(db, u);

  const clubs = (await db.query<{ id: string }>(`SELECT DISTINCT t.club_id id FROM calendar.fixture f JOIN clubs.team t ON t.id IN (f.home_team_id, f.away_team_id)
    WHERE f.universe_id = $1 AND f.world_day = $2 AND t.category = 'men_first' ORDER BY 1 LIMIT $3`, [u, day, opt('clubs', 60)])).rows;
  for (const [i, k] of clubs.entries()) {
    const user = (await db.query<{ id: string }>('INSERT INTO identity.app_user (handle) VALUES ($1) RETURNING id', [`p${i}`])).rows[0]!.id;
    await claimClub(db, user, k.id);
  }
  const speed = opt('speed', 8) as 1 | 2 | 4 | 8, playing = (105 * 60) / speed;
  await inTx(db, (tx) => setPace(tx, u, { daySeconds: Math.min(86_400, Math.round(playing) + 120), lineupSeconds: 5, kickoffSeconds: [60], speed }));
  const start = (): ChildProcess => fork(self, ['--serve'], { env: { ...process.env, WFE_DATABASE_URL: pg.url } });
  let server = start();
  cleanups.unshift(() => server.kill('SIGKILL'));
  say('dia', day, 'servidor no ar com', clubs.length, 'clubes de pessoas');
  await sleep(opt('kill', 300) * 1000);
  server.kill('SIGKILL');
  say('servidor morto');
  await sleep(1000);
  server = start();
  say('outro servidor no ar');

  const limit = performance.now() + (playing + 600) * 1000;
  while (await today() === day && performance.now() < limit) {
    await sleep(Math.min(20_000, playing * 100));
    say(JSON.stringify((await db.query(`SELECT m.status, k.match_id IS NOT NULL live, count(*)::int n FROM matches.match m JOIN calendar.fixture f ON f.id = m.fixture_id
      LEFT JOIN matches.kickoff k ON k.match_id = m.id WHERE f.world_day = $1 GROUP BY 1, 2 ORDER BY 2, 1`, [day])).rows));
  }
  const closed = await today() !== day;
  server.kill('SIGTERM');
  await sleep(1500);
  const checks = await checkIntegrity(db, 40);
  say(closed ? 'dia fechado' : 'O DIA NÃO FECHOU', JSON.stringify(checks.map((c) => ({ name: c.name, checked: c.checked, problems: c.problems.length }))));
  if (!closed || checks.some((c) => c.problems.length)) process.exitCode = 1;
  await db.end();
  for (const f of cleanups) await f();
}

if (process.argv.includes('--serve')) await serve(process.env['WFE_DATABASE_URL']!);
else await main();
