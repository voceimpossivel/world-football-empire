// Estaduais com e sem poupar titulares, sobre um mundo já criado (só lê o banco). WFE_MATCH_RUNNER=... WFE_DATABASE_URL=... node bench/state-lab.ts [--day=2027-02-01] [--regions=SP,RJ] [--samples=4] [--spare=0|1]
// Joga de novo os jogos de fase de grupos ou de liga de cada estadual, com todos descansados e moral normal.
import { cpus } from 'node:os';
import { benches, coachSide } from '../src/app/world/coaches.ts';
import { candidates, toEngine } from '../src/app/world/lineup.ts';
import { simulate, type EngineInput } from '../src/modules/engine/contract.ts';
import { connect } from '../src/platform/db.ts';

const opt = (k: string, d: string): string => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const day = opt('day', '2027-02-01'), samples = Number(opt('samples', '4')), parallel = Number(opt('parallel', String(cpus().length))), rules = { halfSeconds: 2700, maxSubstitutions: 5 };
const db = connect(process.env['WFE_DATABASE_URL']!);
try {
  const games = (await db.query<{ region: string; h: string; a: string }>(`SELECT q.region, f.home_team_id h, f.away_team_id a FROM calendar.fixture f JOIN competitions.edition e ON e.id = f.edition_id JOIN competitions.competition q ON q.id = e.competition_id
    WHERE q.region = ANY($1) AND q.category = 'men_first' AND f.stage IN ('liga', 'grupos') ORDER BY f.world_day, f.id`, [opt('regions', 'SP,RJ').split(',')])).rows, teams = [...new Set(games.flatMap((g) => [g.h, g.a]))];
  const squads = await candidates(db, teams, day), coach = await benches(db as never, teams, day);
  for (const s of squads.values()) for (const c of s) c.condition = 1;
  const tally = new Map<string, { n: number; goals: number; big: number; own: number; won: number; strong: number; spared: number }>();
  const queue = (opt('spare', '') ? [opt('spare', '') === '1'] : [false, true]).flatMap((easy) => games.flatMap((g, i) => Array.from({ length: samples }, (_, k) => ({ ...g, easy, seed: String(1 + i * 100 + k) }))));
  await Promise.all(Array.from({ length: parallel }, async () => {
    for (let g; (g = queue.shift());) {
      const side = (me: string, it: string, home: boolean) => { const b = coach.get(me)!; return coachSide(b.coach!, squads.get(me)!, 12, { reputation: b.public.reputation, home }, coach.get(it)!.public, rules, g.easy)!; };
      const s = [side(g.h, g.a, true), side(g.a, g.h, false)] as const;
      const input: EngineInput = { seed: g.seed, pitchLength: 105, pitchWidth: 68, crowd: 1, halfSeconds: rules.halfSeconds, maxSubs: rules.maxSubstitutions, surface: 'dry_grass', rosters: [s[0].xi.map((c) => toEngine(c)), s[1].xi.map((c) => toEngine(c))],
        commands: s.flatMap((x, team) => x.commands.map((c, n) => ({ ...c, receivedTick: String(c.tick ?? 0), team: team as 0 | 1, seq: n + 1 }))) as EngineInput['commands'] };
      const [x, y] = (await simulate(input)).score!, gap = coach.get(g.h)!.public.reputation - coach.get(g.a)!.public.reputation, key = `${g.region} ${g.easy ? 'poupando' : 'titulares'}`;
      const t = tally.get(key) ?? tally.set(key, { n: 0, goals: 0, big: 0, own: 0, won: 0, strong: 0, spared: 0 }).get(key)!;
      t.n++; t.goals += x + y; t.big += +(Math.abs(x - y) >= 5);
      if (Math.abs(gap) >= 20) { t.strong++; t.won += +(gap > 0 ? x > y : y > x); t.spared += s.reduce((n, p) => n + Number(p.plan.reasons.find((r) => r.code === 'rest')?.['count'] ?? 0), 0); }
    }
  }));
  console.table([...tally].sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, t]) => ({ estadual: k, jogos: t.n, gols: +(t.goals / t.n).toFixed(2), 'goleadas %': +(100 * t.big / t.n).toFixed(1), 'jogos com 20 ou mais de diferença': t.strong, 'favorito vence %': +(100 * t.won / t.strong).toFixed(0), 'poupados por jogo': +(t.spared / t.strong).toFixed(1) })));
} finally { await db.end(); }
