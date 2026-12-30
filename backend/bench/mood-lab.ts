/**
 * Resultado contra diferença de reputação no mundo real, com o motor real, e a fase de equipe que sai disso. Joga até o dia e guarda cada jogo, para experimentar
 * contas de moral sem jogar de novo.
 * Uso: WFE_MATCH_RUNNER=... node bench/mood-lab.ts <arquivo.json> [--until=2027-08-01] [--seed=31]; se o arquivo já existe, só refaz a conta.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import type { TestContext } from 'node:test';
import type { Regulation } from '../src/modules/competitions/contract.ts';
import { advanceDay } from '../src/app/world/clock.ts';
import { foundUniverse } from '../src/app/world/found.ts';
import { MORALE, teamMorale, type PlayedGame } from '../src/app/world/morale.ts';
import { connect, migrate } from '../src/platform/db.ts';
import { cluster } from '../test/cluster.ts';

type Row = { day: string; team: string; club: string; reputation: number; gap: number; home: boolean; diff: number; edition: string | null; format: string | null; neutral: boolean; knockout: boolean };
const opt = (k: string, d: string): string => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d, file = process.argv[2]!, until = opt('until', '2027-08-01');
if (!existsSync(file)) {
  const cleanups: (() => unknown)[] = [], server = await cluster({ after: (f: () => unknown) => { cleanups.unshift(f); } } as unknown as TestContext), db = connect(server.url);
  try {
    await migrate(db);
    await db.query('ALTER SYSTEM SET synchronous_commit = off');
    await db.query('SELECT pg_reload_conf()');
    const { universeId: u } = await foundUniverse(db, 'real', Number(opt('seed', '31')));
    for (let day = ''; day < until;) { day = (await advanceDay(db, u)).day; if (day.endsWith('-01')) console.error(day, Math.round(performance.now() / 1000)); }
    const { rows } = await db.query<Omit<Row, 'neutral' | 'knockout'> & { stage: string | null; regulation: Regulation | null }>(
      `SELECT f.world_day::text "day", t.id team, c.name club, c.reputation, c.reputation - r.reputation gap, f.home_team_id = t.id home, CASE f.home_team_id WHEN t.id THEN m.home_score - m.away_score ELSE m.away_score - m.home_score END diff,
         f.edition_id edition, k.format, f.stage, b.body regulation
       FROM calendar.fixture f JOIN matches.match m ON m.fixture_id = f.id AND m.home_score IS NOT NULL JOIN clubs.team t ON t.id IN (f.home_team_id, f.away_team_id) AND t.category = 'men_first' JOIN clubs.club c ON c.id = t.club_id
       JOIN clubs.team o ON o.id = CASE f.home_team_id WHEN t.id THEN f.away_team_id ELSE f.home_team_id END JOIN clubs.club r ON r.id = o.club_id
       LEFT JOIN competitions.edition e ON e.id = f.edition_id LEFT JOIN competitions.competition k ON k.id = e.competition_id LEFT JOIN competitions.regulation b ON b.id = e.regulation_id ORDER BY f.world_day, f.id`);
    writeFileSync(file, JSON.stringify(rows.map(({ stage, regulation, ...r }): Row => { const s = regulation?.stages.find((x) => x.key === stage); return { ...r, neutral: !!s?.neutral, knockout: r.format === 'cup' || s?.kind === 'knockout' }; })));
  } finally { await db.end(); for (const c of cleanups) await c(); }
}
const rows = JSON.parse(readFileSync(file, 'utf8')) as Row[], mean = (l: number[]): number => Math.round(1000 * l.reduce((a, b) => a + b, 0) / l.length) / 1000;
const played = rows.map((r) => ({ ...r, game: { result: r.diff > 0 ? 1 : r.diff < 0 ? 0 : .5, gap: r.gap, home: r.neutral ? 0 : r.home ? 1 : -1, weight: MORALE.weight[r.edition === null ? 'friendly' : r.knockout ? 'knockout' : 'league'], diff: r.diff } as PlayedGame }));
const real = played.filter((r) => r.edition !== null), expected = (g: PlayedGame): number => 1 / (1 + Math.exp(-(g.gap + MORALE.home * g.home) / MORALE.scale));
console.table([-99, -20, -12, -6, 0, 6, 12, 20].map((from, i, l) => { const g = real.filter((r) => r.gap >= from && r.gap < (l[i + 1] ?? 999)); return { 'diferença a partir de': from, jogos: g.length, resultado: mean(g.map((r) => r.game.result)), 'o que a moral espera': mean(g.map((r) => expected(r.game))) }; }));
// Escala e mando que melhor explicam os resultados.
let best = [Infinity, 0, 0];
for (let scale = 6; scale <= 60; scale++) for (let home = 0; home <= 12; home++) { const e = real.reduce((n, r) => n + (r.game.result - 1 / (1 + Math.exp(-(r.gap + home * r.game.home) / scale))) ** 2, 0); if (e < best[0]!) best = [e, scale, home]; }
console.log(`melhor escala ${best[1]}, mando ${best[2]}`);
const moods: { reputation: number; mood: number }[] = [];
for (const team of new Set(played.map((r) => r.team))) {
  const own = played.filter((r) => r.team === team).reverse();
  for (let i = 0; i + MORALE.games <= own.length; i++) moods.push({ reputation: own[i]!.reputation, mood: teamMorale(own.slice(i, i + MORALE.games).map((r) => r.game)) });
}
moods.sort((a, b) => a.reputation - b.reputation);
console.table([0, 1, 2, 3].map((q) => { const g = moods.slice(q * moods.length / 4, (q + 1) * moods.length / 4).map((m) => m.mood), m = mean(g); return { 'quarto de reputação': q + 1, fase: m, desvio: Math.sqrt(mean(g.map((x) => (x - m) ** 2))).toFixed(3), 'em baixa': mean(g.map((x) => +(x < -.1))), 'em alta': mean(g.map((x) => +(x > .1))) }; }));
