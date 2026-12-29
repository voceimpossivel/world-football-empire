// Os estilos dos treinadores se equilibram? Precisa de WFE_MATCH_RUNNER e WFE_TEST_DATABASE_URL: node bench/coach-lab.ts [--worlds=4] [--days=60] [--games=1200] [--seed=7]
// 1) Cada universo de um país vive `days` dias de campeonato com o motor real: distribuição do que os treinadores escolheram.
// 3) Em dois terços das partidas só um dos lados reage ao placar e às expulsões: quanto vale reagir.
// 2) Os mesmos elencos jogam `games` partidas com estilos sorteados por partida: pontos por estilo, descontados mando e força dos onze.
import { cpus } from 'node:os';
import type { TestContext } from 'node:test';
import { freshDb } from '../test/support.ts';
import { smallUniverse } from '../src/app/universe/generate.ts';
import { Rng } from '../src/app/universe/rng.ts';
import { foundUniverse } from '../src/app/world/found.ts';
import { advanceDay } from '../src/app/world/clock.ts';
import { coachSide } from '../src/app/world/coaches.ts';
import { candidates, FORMATION_SLOTS, rating, toEngine } from '../src/app/world/lineup.ts';
import { simulate, type EngineInput } from '../src/modules/engine/contract.ts';
import { STYLES, type Style } from '../src/modules/staff/contract.ts';

const opt = (k: string, d: number): number => Number(process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d);
const days = opt('days', 60), games = opt('games', 1200), worlds = opt('worlds', 4), seed = opt('seed', 7), parallel = opt('parallel', Math.max(1, cpus().length - 1));
const cleanups: (() => unknown)[] = [], ctx = { after: (f: () => unknown) => { cleanups.unshift(f); } } as unknown as TestContext;
const mean = (v: number[]): number => v.reduce((a, b) => a + b, 0) / v.length;

try {
  const db = await freshDb(ctx), universes: string[] = [];
  for (let w = 0; w < worlds; w++) {
    const u = (await foundUniverse(db, { ...smallUniverse, countries: 1, confederations: 1 }, seed + w)).universeId;
    universes.push(u);
    await db.query(`DO $$ BEGIN WHILE (SELECT current_day FROM world.universe WHERE id = ${BigInt(u)}) < '2027-02-01' LOOP UPDATE world.universe SET current_day = current_day + 1 WHERE id = ${BigInt(u)}; END LOOP; END $$`);
    for (let i = 0; i < days; i++) await advanceDay(db, u, { parallel });
  }
  console.log(`== ${worlds} universos de um país, ${days} dias, motor real`);
  console.table((await db.query(`SELECT c.style, count(DISTINCT c.id)::int clubes, count(*)::int planos, count(*) FILTER (WHERE formation = 0)::int "4-4-2", count(*) FILTER (WHERE formation = 1)::int "4-3-3", count(*) FILTER (WHERE formation = 2)::int "3-5-2",
      min(line) || '-' || max(line) linha, min(width) || '-' || max(width) largura, min(intensity) || '-' || max(intensity) intensidade, round(avg(line), 1)::float8 "linha média", round(avg(intensity), 1)::float8 "intensidade média"
    FROM staff.match_plan p JOIN staff.coach c ON c.id = p.coach_id GROUP BY 1 ORDER BY 1`)).rows);
  console.table((await db.query(`SELECT r->>'code' motivo, count(*)::int n FROM staff.match_plan, jsonb_array_elements(reasons) r GROUP BY 1 ORDER BY 2 DESC`)).rows);
  console.table((await db.query(`SELECT c.type tipo, e.type efeito, e.detail motivo, count(*)::int n FROM matches.command c JOIN matches.match_event e ON (e.match_id, e.side, e.command_seq) = (c.match_id, c.side, c.seq) AND e.type LIKE 'command%' GROUP BY 1, 2, 3 ORDER BY 1, 2`)).rows);

  const day = (await db.query<{ d: string }>('SELECT current_day::text d FROM world.universe WHERE id = $1', [universes[0]])).rows[0]!.d;
  const teams = (await db.query<{ id: string; reputation: number; universe: string }>(`SELECT t.id, c.reputation, t.universe_id universe FROM clubs.team t JOIN clubs.club c ON c.id = t.club_id WHERE t.universe_id = ANY($1::bigint[]) AND t.category = 'men_first' ORDER BY t.id`, [universes])).rows;
  const squads = await candidates(db, teams.map((t) => t.id), day);
  for (const s of squads.values()) for (const c of s) c.condition = 1; // só o estilo e os elencos variam
  const r = new Rng(`coach-lab/${seed}`), queue = Array.from({ length: games }, (_, i) => {
    const h = r.pick(teams), a = r.pick(teams.filter((t) => t.universe === h.universe && t !== h));
    return { i, h, a, styles: [r.pick(STYLES), r.pick(STYLES)] as [Style, Style] };
  });
  const rows: { style: Style; other: Style; home: number; gap: number; points: number; game: number }[] = [], rules = { halfSeconds: 2700, maxSubstitutions: 5 };
  const from = performance.now();
  await Promise.all(Array.from({ length: parallel }, async () => {
    for (let g; (g = queue.shift());) {
      const strength = (id: string) => FORMATION_SLOTS['4-4-2'].reduce((n, s) => n + Math.max(...squads.get(id)!.map((c) => rating(c, s))), 0) / 11;
      const side = (me: typeof g.h, it: typeof g.h, style: Style, home: boolean) => coachSide({ id: '1', clubId: '1', name: '-', style, reputation: 50 }, squads.get(me.id)!, 7, { reputation: me.reputation, home }, { reputation: it.reputation, points: 0, games: 0 }, rules)!;
      const s = [side(g.h, g.a, g.styles[0], true), side(g.a, g.h, g.styles[1], false)] as const;
      const input: EngineInput = { seed: String(1000 + g.i), pitchLength: 105, pitchWidth: 68, halfSeconds: rules.halfSeconds, maxSubs: rules.maxSubstitutions, surface: 'dry_grass', rosters: [s[0].xi.map((c) => toEngine(c)), s[1].xi.map((c) => toEngine(c))],
        commands: s.flatMap((x, team) => x.commands.map((c, n) => ({ receivedTick: String(c.tick ?? 0), team: team as 0 | 1, seq: n + 1, type: c.type, a: c.a, b: c.b, when: c.when ?? 0 })).filter((c) => !c.when || g.i % 3 === 0 || team === g.i % 3 - 1)) };
      const [x, y] = (await simulate(input)).score!, gap = strength(g.h.id) - strength(g.a.id), pts = (p: number, q: number) => (p > q ? 3 : p === q ? 1 : 0);
      rows.push({ style: g.styles[0], other: g.styles[1], home: 1, gap, points: pts(x, y), game: g.i }, { style: g.styles[1], other: g.styles[0], home: 0, gap: -gap, points: pts(y, x), game: g.i });
    }
  }));
  const lone = rows.filter((x) => x.game % 3 && x.home === +(x.game % 3 === 1)), other = rows.filter((x) => x.game % 3 && x.home !== +(x.game % 3 === 1));
  const d = lone.map((x) => x.points - other.find((y) => y.game === x.game)!.points), sd = Math.sqrt(mean(d.map((v) => (v - mean(d)) ** 2)) / d.length);
  console.log(`== reagir contra quem não reage: ${mean(lone.map((x) => x.points)).toFixed(2)} a ${mean(other.map((x) => x.points)).toFixed(2)} ponto por jogo, diferença ${mean(d).toFixed(2)} ± ${(1.96 * sd).toFixed(2)}, ${d.length} partidas`);
  // Mínimos quadrados: pontos ~ estilo + estilo do rival + mando + diferença de força. Cada estilo comparado à média dos cinco; erro agrupado por partida.
  const vec = (x: (typeof rows)[number]): number[] => [1, x.home, x.gap, ...STYLES.slice(1).map((s) => +(x.style === s)), ...STYLES.slice(1).map((s) => +(x.other === s))];
  const X = rows.map(vec), k = X[0]!.length, A = Array.from({ length: k }, (_, i) => Array.from({ length: 2 * k }, (_, j) => (j < k ? X.reduce((n, x) => n + x[i]! * x[j]!, 0) : +(j - k === i))));
  for (let c = 0; c < k; c++) {
    const p = A.slice(c).reduce((b, row, i) => (Math.abs(row[c]!) > Math.abs(A[b]![c]!) ? c + i : b), c);
    [A[c], A[p]] = [A[p]!, A[c]!];
    const d = A[c]![c]!; A[c] = A[c]!.map((v) => v / d);
    for (let i = 0; i < k; i++) if (i !== c) { const f = A[i]![c]!; A[i] = A[i]!.map((v, j) => v - f * A[c]![j]!); }
  }
  const inv = A.map((row) => row.slice(k)), Xy = Array.from({ length: k }, (_, i) => X.reduce((n, x, r) => n + x[i]! * rows[r]!.points, 0)), beta = inv.map((row) => row.reduce((n, v, j) => n + v * Xy[j]!, 0));
  const scores = new Map<number, number[]>();
  X.forEach((x, r) => { const e = rows[r]!.points - x.reduce((n, v, j) => n + v * beta[j]!, 0), s = scores.get(rows[r]!.game) ?? new Array<number>(k).fill(0); scores.set(rows[r]!.game, s.map((v, j) => v + e * x[j]!)); });
  console.log(`== ${games} partidas com estilos sorteados, ${Math.round((performance.now() - from) / 1000)} s; mando vale ${beta[1]!.toFixed(2)} ponto, e cada ponto de força, ${beta[2]!.toFixed(3)}`);
  console.table(STYLES.map((style, i) => {
    const w = new Array<number>(k).fill(0);
    for (let j = 1; j < STYLES.length; j++) w[2 + j] = +(i === j) - 1 / STYLES.length;
    const effect = w.reduce((n, v, j) => n + v * beta[j]!, 0), z = inv.map((row) => row.reduce((n, v, j) => n + v * w[j]!, 0));
    const se = Math.sqrt([...scores.values()].reduce((n, s) => n + s.reduce((m, v, j) => m + v * z[j]!, 0) ** 2, 0)), own = rows.filter((x) => x.style === style);
    return { style, jogos: own.length, 'pontos/jogo': +mean(own.map((x) => x.points)).toFixed(2), 'efeito ajustado': +effect.toFixed(3), 'IC95 de': +(effect - 1.96 * se).toFixed(3), 'IC95 até': +(effect + 1.96 * se).toFixed(3) };
  }));
} finally { for (const f of cleanups) await f(); }
