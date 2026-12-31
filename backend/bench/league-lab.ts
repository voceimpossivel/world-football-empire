// O campeonato real sai com placares de futebol? Precisa de WFE_MATCH_RUNNER e WFE_TEST_DATABASE_URL: node bench/league-lab.ts [--seed=7] [--rounds=1] [--sample=250] [--league='Premier League'] [--surface=synthetic|wet_grass]
// Turno e returno da ${league} com os elencos reais, todos descansados e com moral normal: gols, goleadas, tabela e quanto a força explica os pontos.
import { cpus } from 'node:os';
import type { TestContext } from 'node:test';
import { freshDb } from '../test/support.ts';
import { foundUniverse } from '../src/app/world/found.ts';
import { benches, coachSide } from '../src/app/world/coaches.ts';
import { candidates, FORMATION_SLOTS, rating, toEngine } from '../src/app/world/lineup.ts';
import { simulate, type EngineInput } from '../src/modules/engine/contract.ts';

const opt = (k: string, d: number): number => Number(process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d);
const seed = opt('seed', 7), rounds = opt('rounds', 1), parallel = opt('parallel', cpus().length), sample = opt('sample', 1e9), day = '2027-02-01', surface = (process.argv.find((a) => a.startsWith('--surface='))?.slice(10) ?? 'dry_grass') as 'dry_grass' | 'wet_grass' | 'synthetic';
const league = process.argv.find((a) => a.startsWith('--league='))?.slice(9) ?? 'Série A do Brasil';
const cleanups: (() => unknown)[] = [], ctx = { after: (f: () => unknown) => { cleanups.unshift(f); } } as unknown as TestContext;
try {
  const db = await freshDb(ctx), u = (await foundUniverse(db, 'real', seed)).universeId;
  const teams = (await db.query<{ id: string; name: string; reputation: number }>(`SELECT t.id, c.name, c.reputation FROM clubs.team t JOIN clubs.club c ON c.id = t.club_id JOIN calendar.fixture f ON f.home_team_id = t.id JOIN competitions.edition e ON e.id = f.edition_id JOIN competitions.competition k ON k.id = e.competition_id
    WHERE t.universe_id = $1 AND t.category = 'men_first' AND k.name = $2 GROUP BY 1, 2, 3 ORDER BY 1`, [u, league])).rows;
  if (teams.length < 10) throw new Error(`${league} com ${teams.length} times: ${teams.map((t) => t.name).join(', ')}`);
  const squads = await candidates(db, teams.map((t) => t.id), day), coach = await benches(db as never, teams.map((t) => t.id), day);
  for (const s of squads.values()) for (const c of s) c.condition = 1;
  const strength = (id: string): number => FORMATION_SLOTS['4-4-2'].reduce((n, s) => n + Math.max(...squads.get(id)!.map((c) => rating(c, s))), 0) / 11;
  const table = new Map(teams.map((t) => [t.id, { time: t.name, 'força': +strength(t.id).toFixed(1), pontos: 0, gp: 0, gc: 0 }]));
  const queue = Array.from({ length: rounds }, (_, r) => teams.flatMap((h, i) => teams.flatMap((a, j) => (i === j ? [] : [{ h, a, seed: String(1 + r * 400 + i * 20 + j) }])))).flat().filter((_, i, all) => sample >= all.length || (i * sample) % all.length < sample), played: { h: string; a: string; x: number; y: number }[] = [];
  const count: Record<string, number> = {}, from = performance.now(), rules = { halfSeconds: 2700, maxSubstitutions: 5 };
  await Promise.all(Array.from({ length: parallel }, async () => {
    for (let g; (g = queue.shift());) {
      const side = (me: string, it: string, home: boolean) => { const b = coach.get(me)!; return coachSide(b.coach!, squads.get(me)!, 12, { reputation: b.public.reputation, home }, coach.get(it)!.public, rules)!; };
      const s = [side(g.h.id, g.a.id, true), side(g.a.id, g.h.id, false)] as const;
      const input: EngineInput = { seed: g.seed, pitchLength: 105, pitchWidth: 68, crowd: 1, halfSeconds: rules.halfSeconds, maxSubs: rules.maxSubstitutions, surface, rosters: [s[0].xi.map((c) => toEngine(c)), s[1].xi.map((c) => toEngine(c))],
        commands: s.flatMap((x, team) => x.commands.map((c, n) => ({ ...c, receivedTick: String(c.tick ?? 0), team: team as 0 | 1, seq: n + 1 }))) as EngineInput['commands'] };
      const r = await simulate(input), [x, y] = r.score!, h = table.get(g.h.id)!, a = table.get(g.a.id)!;
      for (const e of r.events) count[e.type] = (count[e.type] ?? 0) + 1;
      h.pontos += x > y ? 3 : +(x === y); a.pontos += y > x ? 3 : +(x === y); h.gp += x; h.gc += y; a.gp += y; a.gc += x;
      played.push({ h: g.h.id, a: g.a.id, x, y });
    }
  }));
  const n = played.length, share = (f: (p: (typeof played)[number]) => boolean): string => `${(100 * played.filter(f).length / n).toFixed(1)}%`;
  const upset = played.filter((p) => Math.abs(table.get(p.h)!['força'] - table.get(p.a)!['força']) >= 6), weak = (p: (typeof played)[number]): boolean => (table.get(p.h)!['força'] < table.get(p.a)!['força'] ? p.x > p.y : p.y > p.x);
  console.log(`== ${n} partidas em ${Math.round((performance.now() - from) / 1000)} s: ${(played.reduce((m, p) => m + p.x + p.y, 0) / n).toFixed(2)} gols por jogo; mandante ${share((p) => p.x > p.y)}, empate ${share((p) => p.x === p.y)}, visitante ${share((p) => p.x < p.y)}; 5 ou mais de diferença ${share((p) => Math.abs(p.x - p.y) >= 5)}; 7 ou mais gols de um lado ${share((p) => Math.max(p.x, p.y) >= 7)}`);
  console.log(`zebra com 6 ou mais de força a menos: ${(100 * upset.filter(weak).length / upset.length).toFixed(0)}% de ${upset.length}`);
  console.log(['shot', 'penalty', 'offside', 'foul', 'yellow_card', 'red_card', 'corner', 'injury'].map((k) => `${k} ${((count[k] ?? 0) / n).toFixed(2)}`).join(' | '));
  console.table([...table.values()].sort((a, b) => b.pontos - a.pontos || b.gp - b.gc - a.gp + a.gc));
} finally { for (const f of cleanups) await f(); }
