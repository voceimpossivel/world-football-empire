// Laboratório da saúde financeira: um universo pequeno por N temporadas no relógio de verdade, medido clube a clube no fim de cada ano.
// As partidas são do motor de mentira dos testes (placar sorteado pela semente, sem olhar a força): mede economia e reputação, não futebol.
// Uso: WFE_LAB_DATABASE_URL=postgresql://.../postgres node bench/health-lab.ts [--seed 11] [--seasons 15] [--clubs 6] [--json]
import { parseArgs } from 'node:util';
import { randomBytes } from 'node:crypto';
import { connect, migrate } from '../src/platform/db.ts';
import { foundUniverse } from '../src/app/world/found.ts';
import { advanceDay } from '../src/app/world/clock.ts';
import { gini } from '../src/app/balance.ts';
import { smallUniverse } from '../src/app/universe/generate.ts';

const s = { type: 'string' } as const;
const { values: v } = parseArgs({ options: { seed: { ...s, default: '11' }, seasons: { ...s, default: '15' }, clubs: { ...s, default: '6' }, json: { type: 'boolean', default: false } } });
const admin = process.env['WFE_LAB_DATABASE_URL'];
if (!admin) throw new Error('falta WFE_LAB_DATABASE_URL');
process.env['WFE_MATCH_RUNNER'] = new URL('../test/fake-engine.mjs', import.meta.url).pathname;
const config = { ...smallUniverse, clubsPerDivision: Number(v.clubs), squads: { men_first: 24, men_u20: 20, men_u17: 20 } }, seasons = Number(v.seasons), first = Number(config.startDay.slice(0, 4));

const name = `lab_${randomBytes(6).toString('hex')}`, root = connect(admin), url = new URL(admin);
await root.query(`CREATE DATABASE ${name}`);
url.pathname = `/${name}`;
const db = connect(url.href);
interface Row { name: string; profile: string; reputation: number; tier: number; cash: number; loans: number; payables: number; interest: number; revenue: number; wages: number; discount: number; troubled: boolean }
try {
  await migrate(db);
  const { universeId: u } = await foundUniverse(db, config, v.seed);
  // O mesmo laboratório mede versões do código sem acordos.
  const deals = (await db.query(`SELECT to_regclass('finance.recovery') r`)).rows[0].r !== null;
  const reputations = async () => (await db.query<{ r: number }>('SELECT reputation r FROM clubs.club WHERE universe_id = $1 ORDER BY 1', [u])).rows.map((r) => r.r);
  const spread = [{ year: first - 1, list: await reputations() }], years = [], worst: Row[] = [];
  for (let day = config.startDay; day <= `${first + seasons - 1}-12-31`;) {
    const closed = day;
    day = (await advanceDay(db, u, { parallel: 2 })).day;
    if (!closed.endsWith('-12-31')) continue;
    const year = Number(closed.slice(0, 4));
    const { rows } = await db.query<Row>(
      `SELECT c.name, c.profile, c.reputation, k.tier, m.*, EXISTS (SELECT 1 FROM finance.distress d WHERE d.club_id = c.id AND d.since <= $2 AND coalesce(d.until, $2) >= date_trunc('year', $2::date)) troubled
       FROM clubs.club c JOIN clubs.team t ON t.club_id = c.id AND t.category = 'men_first' JOIN competitions.entry e ON e.team_id = t.id AND e.league_season = $3 JOIN competitions.edition d ON d.id = e.edition_id JOIN competitions.competition k ON k.id = d.competition_id
       CROSS JOIN LATERAL (SELECT max(balance_cents) FILTER (WHERE code = 'cash')::float8 / 1e8 cash, -min(balance_cents) FILTER (WHERE code = 'loans')::float8 / 1e8 loans,
         (-coalesce(sum(balance_cents) FILTER (WHERE code IN ('payables', 'settlement')), 0))::float8 / 1e8 payables FROM finance.account WHERE club_id = c.id) b
       CROSS JOIN LATERAL (SELECT b.*, coalesce(sum(x.amount_cents) FILTER (WHERE a.code = 'interest'), 0)::float8 / 1e8 interest, coalesce(sum(x.amount_cents) FILTER (WHERE a.code = 'wages'), 0)::float8 / 1e8 wages,
         -coalesce(sum(x.amount_cents) FILTER (WHERE a.kind = 'revenue' AND a.code NOT IN ('player_sales', 'debt_relief')), 0)::float8 / 1e8 revenue, -coalesce(sum(x.amount_cents) FILTER (WHERE a.code = 'debt_relief'), 0)::float8 / 1e8 discount
         FROM finance.transaction n JOIN finance.entry x ON x.transaction_id = n.id JOIN finance.account a ON a.id = x.account_id WHERE n.club_id = c.id AND n.world_day BETWEEN date_trunc('year', $2::date) AND $2) m
       WHERE c.universe_id = $1 ORDER BY c.name`, [u, closed, String(year)]);
    const sum = (f: (r: Row) => number) => rows.reduce((n, r) => n + f(r), 0), one = (n: number) => Math.round(n * 10) / 10;
    const d = deals ? (await db.query<{ opened: number; running: number; met: number; broken: number }>(
      `SELECT count(*) FILTER (WHERE extract(year FROM since) = $2)::int opened, count(*) FILTER (WHERE ended_on IS NULL)::int running,
         count(*) FILTER (WHERE outcome = 'completed' AND extract(year FROM ended_on) = $2)::int met, count(*) FILTER (WHERE outcome = 'broken' AND extract(year FROM ended_on) = $2)::int broken
       FROM finance.recovery JOIN clubs.club c ON c.id = club_id WHERE c.universe_id = $1`, [u, year])).rows[0]! : { opened: 0, running: 0, met: 0, broken: 0 };
    const moved = (await db.query<{ up: number; down: number }>(`SELECT count(*) FILTER (WHERE outcome = 'promoted')::int up, count(*) FILTER (WHERE outcome = 'relegated')::int down
      FROM competitions.final_standing s JOIN competitions.edition e ON e.id = s.edition_id WHERE e.universe_id = $1 AND e.season = $2 AND e.category = 'men_first'`, [u, String(year)])).rows[0]!;
    years.push({
      ano: year, receita: one(sum((r) => r.revenue)), folha: one(sum((r) => r.wages)), juros: one(sum((r) => r.interest)), caixa: one(sum((r) => r.cash)), 'empréstimos': one(sum((r) => r.loans)), atrasos: one(sum((r) => r.payables)),
      'em aperto': rows.filter((r) => r.troubled).length, 'pior atraso/receita': one(Math.max(...rows.map((r) => r.payables / r.revenue))), 'gini caixa': Math.round(gini(rows.map((r) => r.cash)) * 100) / 100,
      acordos: d.opened, 'em curso': d.running, cumpridos: d.met, rompidos: d.broken, desconto: one(sum((r) => r.discount)), sobem: moved.up, caem: moved.down,
    });
    spread.push({ year, list: await reputations() });
    if (year === first + seasons - 1) worst.push(...[...rows].sort((a, b) => b.payables + b.loans - a.payables - a.loans).slice(0, 6));
    if (process.env['WFE_VERBOSE']) console.error(v.seed, JSON.stringify(years.at(-1)));
  }
  const q = (l: number[], p: number) => l[Math.round(p * (l.length - 1))]!;
  const shape = [0, 5, 10, 15, 20, 30, 40, 50].filter((n) => n <= seasons).map((n) => {
    const l = spread[n]!.list, mean = l.reduce((a, b) => a + b, 0) / l.length;
    return { 'depois de': `${n} anos`, min: l[0], p25: q(l, .25), mediana: q(l, .5), p75: q(l, .75), max: l.at(-1), 'média': Math.round(mean * 10) / 10, desvio: Math.round(Math.sqrt(l.reduce((a, b) => a + (b - mean) ** 2, 0) / l.length) * 10) / 10 };
  });
  if (v.json) console.log(JSON.stringify({ seed: v.seed, years, shape, worst }));
  else { console.log(`semente ${v.seed}, ${2 * 2 * config.clubsPerDivision} clubes. Dinheiro em milhões de reais fictícios.`); console.table(years); console.table(shape); console.table(worst); }
} finally {
  await db.end();
  await root.query(`DROP DATABASE ${name} WITH (FORCE)`);
  await root.end();
}
