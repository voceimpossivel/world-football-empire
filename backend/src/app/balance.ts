// Laboratório de equilíbrio: mede um universo ao longo do tempo a partir do próprio histórico. Só leitura; não corrige nada.
// Uso: WFE_DATABASE_URL=... node src/app/balance.ts <universo> <ano inicial> <ano final> [--json]
//      node src/app/balance.ts compare <antes.json> <depois.json>
// Cada ano é medido em 31 de dezembro, com o que valia naquele dia. Sem dado, o indicador fica nulo, nunca "bom".
import { readFileSync } from 'node:fs';
import { connect, inTx, type Db, type Tx } from '../platform/db.ts';

export interface Year {
  year: number;
  /** Atletas não aposentados com atributos conhecidos. Nível: média dos 10 atributos de linha ou o de goleiro, o maior. */
  players: number; meanAge: number | null; under21: number | null; over32: number | null;
  level: { mean: number; p95: number; max: number } | null;
  /** Quanto o nível dos até 21 anos mudou em relação ao ano anterior, na média de quem tem os dois. */
  youthGrowth: number | null;
  clubs: number;
  /** Parte dos 5% melhores atletas sob contrato que está nos 10% dos clubes que mais os têm. */
  talentShare: number | null;
  wages: { totalCents: number; medianCents: number; gini: number } | null;
  /** Dinheiro em caixa no mundo e quantos clubes estão no vermelho. */
  /** Caixa menos contas em atraso: o caixa em si nunca fica negativo. */
  cash: { totalCents: number; negativeClubs: number; gini: number } | null;
  /** Receita e despesa lançadas no ano. */
  flow: { revenueCents: number; expenseCents: number; revenueGini: number } | null;
  /** Transferências concluídas no ano. Compra e venda de atletas ficam fora de flow: o dinheiro só troca de clube. netGini: concentração do que se gastou além do que se vendeu. */
  transfers: { count: number; totalCents: number; medianCents: number; netSpenders: number; netGini: number } | null;
  /** Primeiras divisões do profissional com dez edições encerradas, contando este ano: parte dos dez últimos títulos do clube que mais ganhou, na média delas, e campeões diferentes. */
  titles: { competitions: number; topShare: number; champions: number } | null;
}
export interface Report { universeId: string; name: string; rulesVersion: number; years: Year[]; signals: Signal[]; missing: string[] }
export interface Signal { rule: string; year: number; value: number; threshold: number; detail: string }

/** PROVISÓRIOS. As metas de verdade serão escolhidas depois da primeira linha de base; até lá são só alarmes grosseiros. */
export const THRESHOLDS = {
  moneyGrowthPerYear: 0.15, insolventClubs: 0.1, cashGini: 0.8, talentShare: 0.6,
  under21Min: 0.1, over32Max: 0.3, levelDriftPerYear: 1, wageOverRevenue: 1, titleShare: 0.6,
} as const;

/** 0: todos iguais; perto de 1: tudo com um só. Valor negativo conta como zero. */
export function gini(values: readonly number[]): number {
  const v = values.map((x) => Math.max(0, x)).sort((a, b) => a - b), n = v.length, sum = v.reduce((a, b) => a + b, 0);
  return n && sum ? Math.max(0, (2 * v.reduce((a, x, i) => a + (i + 1) * x, 0)) / (n * sum) - (n + 1) / n) : 0;
}

const LEVEL = `greatest(goalkeeping, (pace + acceleration + stamina + strength + passing + dribbling + finishing + tackling + positioning + composure) / 10.0)::float8`;
/** Nível de cada atleta em uma data: a última linha do histórico até ela. */
const levels = (day: string): string => `SELECT p.id, p.birth_date, h.level FROM players.player p CROSS JOIN LATERAL (SELECT ${LEVEL} level FROM players.attribute_history a
  WHERE a.player_id = p.id AND a.effective_on <= ${day} ORDER BY effective_on DESC LIMIT 1) h WHERE p.universe_id = $1 AND (p.retired_on IS NULL OR p.retired_on > ${day})`;

async function measure(tx: Tx, universeId: string, year: number): Promise<Year> {
  const day = `${year}-12-31`, one = async <T>(sql: string, args: unknown[] = [universeId, day]): Promise<T> => (await tx.query(sql, args)).rows[0] as T;
  const p = await one<{ n: number; age: number | null; young: number | null; old: number | null; mean: number | null; p95: number; max: number }>(
    `SELECT count(*)::int n, avg(age)::float8 age, avg((age <= 21)::int)::float8 young, avg((age >= 32)::int)::float8 old, avg(level) mean, percentile_cont(0.95) WITHIN GROUP (ORDER BY level) p95, max(level) max
     FROM (SELECT level, extract(year FROM age($2::date, birth_date)) age FROM (${levels('$2::date')}) l) x`);
  const g = await one<{ d: number | null }>(
    `SELECT avg(b.level - a.level) d FROM (${levels(`($2::date - interval '1 year')::date`)}) a JOIN (${levels('$2::date')}) b USING (id) WHERE age($2::date, b.birth_date) < interval '22 years'`);
  const clubs = (await tx.query<{ top: number; wage: number; cash: number | null; revenue: number | null; expense: number | null }>(
    `WITH lv AS MATERIALIZED (${levels('$2::date')}),
       signed AS (SELECT c.club_id, c.wage_cents_month wage, lv.level FROM contracts.contract c LEFT JOIN lv ON lv.id = c.player_id WHERE c.universe_id = $1 AND c.period @> $2::date),
       best AS (SELECT club_id FROM signed WHERE level IS NOT NULL ORDER BY level DESC LIMIT (SELECT ceil(count(level) * 0.05) FROM signed))
     SELECT (SELECT count(*)::int FROM best WHERE club_id = b.id) top, (SELECT coalesce(sum(wage), 0)::float8 FROM signed WHERE club_id = b.id) wage, m.*
     FROM clubs.club b CROSS JOIN LATERAL (
       SELECT sum(e.amount_cents) FILTER (WHERE a.code IN ('cash', 'payables'))::float8 cash, -sum(e.amount_cents) FILTER (WHERE a.kind = 'revenue' AND a.code NOT IN ('player_sales', 'debt_relief') AND t.world_day > $2::date - interval '1 year')::float8 revenue,
              sum(e.amount_cents) FILTER (WHERE a.kind = 'expense' AND a.code <> 'player_purchases' AND t.world_day > $2::date - interval '1 year')::float8 expense
       FROM finance.account a JOIN finance.entry e ON e.account_id = a.id JOIN finance.transaction t ON t.id = e.transaction_id WHERE a.club_id = b.id AND t.world_day <= $2::date) m
     WHERE b.universe_id = $1 ORDER BY b.id`, [universeId, day])).rows;
  const deals = (await tx.query<{ seller: string; buyer: string; fee: number }>(
    `SELECT from_club_id seller, to_club_id buyer, fee_cents::float8 fee FROM transfers.transfer WHERE universe_id = $1 AND season = extract(year FROM $2::date) ORDER BY fee_cents, negotiation_id`, [universeId, day])).rows;
  const titles = (await tx.query<{ top: number; champions: number }>(
    `SELECT max(n)::int top, count(*)::int champions FROM (
       SELECT competition_id, club_id, count(*) n FROM (
         SELECT e.competition_id, t.club_id, row_number() OVER (PARTITION BY e.competition_id ORDER BY e.season DESC) back
         FROM competitions.edition e JOIN competitions.competition c ON c.id = e.competition_id JOIN clubs.team t ON t.id = e.champion_team_id
         WHERE e.universe_id = $1 AND c.tier = 1 AND t.category = 'men_first' AND left(e.season, 4) <= left($2::date::text, 4)) x
       WHERE back <= 10 GROUP BY 1, 2) y GROUP BY competition_id HAVING sum(n) = 10 ORDER BY competition_id`, [universeId, day])).rows;
  const net = new Map<string, number>();
  for (const d of deals) { net.set(d.buyer, (net.get(d.buyer) ?? 0) + d.fee); net.set(d.seller, (net.get(d.seller) ?? 0) - d.fee); }
  const spent = [...net.values()].filter((v) => v > 0), everyone = [...spent, ...Array.from({ length: clubs.length - spent.length }, () => 0)];
  const sum = (v: number[]) => v.reduce((a, b) => a + b, 0), of = (k: 'cash' | 'revenue' | 'expense') => clubs.map((c) => c[k]).filter((x) => x !== null);
  const top = clubs.map((c) => c.top).sort((a, b) => b - a), best = sum(top), wages = clubs.map((c) => c.wage).sort((a, b) => a - b), cash = of('cash').length ? clubs.map((c) => c.cash ?? 0) : [];
  return {
    year, players: p.n, meanAge: p.age, under21: p.young, over32: p.old, level: p.mean === null ? null : { mean: p.mean, p95: p.p95, max: p.max }, youthGrowth: g.d,
    clubs: clubs.length, talentShare: best ? sum(top.slice(0, Math.ceil(clubs.length / 10))) / best : null,
    wages: sum(wages) ? { totalCents: sum(wages), medianCents: (wages[Math.floor((wages.length - 1) / 2)]! + wages[Math.floor(wages.length / 2)]!) / 2, gini: gini(wages) } : null,
    cash: cash.length ? { totalCents: sum(cash), negativeClubs: cash.filter((c) => c < 0).length, gini: gini(cash) } : null,
    flow: of('revenue').length || of('expense').length ? { revenueCents: sum(of('revenue')), expenseCents: sum(of('expense')), revenueGini: gini(clubs.map((c) => c.revenue ?? 0)) } : null,
    transfers: deals.length ? { count: deals.length, totalCents: sum(deals.map((d) => d.fee)), medianCents: (deals[Math.floor((deals.length - 1) / 2)]!.fee + deals[Math.floor(deals.length / 2)]!.fee) / 2, netSpenders: spent.length, netGini: gini(everyone) } : null,
    titles: titles.length ? { competitions: titles.length, topShare: sum(titles.map((x) => x.top)) / (10 * titles.length), champions: sum(titles.map((x) => x.champions)) / titles.length } : null,
  };
}

export function findSignals(years: readonly Year[], t: Record<keyof typeof THRESHOLDS, number> = THRESHOLDS): Signal[] {
  const out: Signal[] = [];
  for (const [i, y] of years.entries()) {
    const prev = years[i - 1], add = (rule: string, value: number | null | undefined, threshold: number, detail: string, below = false): void => {
      if (value !== null && value !== undefined && (below ? value < threshold : value > threshold)) out.push({ rule, year: y.year, value: Math.round(value * 1000) / 1000, threshold, detail });
    };
    if (prev?.cash && y.cash && prev.cash.totalCents > 0) add('money_growth', y.cash.totalCents / prev.cash.totalCents - 1, t.moneyGrowthPerYear, 'dinheiro em caixa no mundo cresceu demais em um ano');
    if (y.cash) add('insolvency', y.cash.negativeClubs / y.clubs, t.insolventClubs, `${y.cash.negativeClubs} de ${y.clubs} clubes devendo mais do que têm em caixa`);
    if (y.cash && y.clubs > 1) add('wealth_inequality', y.cash.gini, t.cashGini, 'caixa concentrado em poucos clubes');
    if (y.clubs >= 10) add('talent_concentration', y.talentShare, t.talentShare, 'os melhores atletas estão em poucos clubes'); // com menos clubes, 10% é um só
    if (y.players) { add('no_renewal', y.under21, t.under21Min, 'poucos atletas até 21 anos', true); add('aging', y.over32, t.over32Max, 'atletas de 32 anos ou mais demais'); }
    if (prev?.level && y.level) add('level_drift', Math.abs(y.level.mean - prev.level.mean), t.levelDriftPerYear, `nível médio foi de ${prev.level.mean.toFixed(1)} para ${y.level.mean.toFixed(1)}`);
    if (y.titles) add('title_dominance', y.titles.topShare, t.titleShare, 'um só clube ganha a maior parte dos títulos da primeira divisão');
    // Sem receita nenhuma, a folha inteira é excesso: conta como se a receita fosse de um centavo.
    if (y.flow && y.wages) add('wages_over_revenue', y.wages.totalCents * 12 / Math.max(1, y.flow.revenueCents), t.wageOverRevenue, 'folha anual maior que a receita do ano');
  }
  return out;
}

/** O que o pedido quer saber e ainda não existe para medir. Sai no relatório para ninguém ler silêncio como equilíbrio. */
const NOT_MEASURED = ['receitas por origem (transmissão, patrocínio, premiação): existem no razão, mas este relatório ainda não separa', 'dívidas e juros: existem no razão, mas este relatório ainda não separa'];

export function report(db: Db, universeId: string, from: number, to: number): Promise<Report> {
  return inTx(db, async (tx) => {
    await tx.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY');
    const u = (await tx.query<{ name: string; version: number; today: string }>('SELECT name, version, current_day::text today FROM world.universe JOIN world.universe_version ON universe_id = id WHERE id = $1', [universeId])).rows[0];
    if (!u) throw new Error(`universo ${universeId} não existe`);
    if (`${to}-12-31` > u.today) throw new Error(`o universo está em ${u.today}; só anos completos podem ser medidos`);
    const years: Year[] = [];
    for (let y = from; y <= to; y++) years.push(await measure(tx, universeId, y));
    const empty = ([['atributos', 'level'], ['contratos', 'wages'], ['caixa', 'cash'], ['receitas e despesas', 'flow'], ['transferências', 'transfers'], ['títulos em dez temporadas', 'titles']] as const).filter(([, k]) => years.every((y) => y[k] === null)).map(([n]) => `${n}: nenhum dado neste universo`);
    return { universeId, name: u.name, rulesVersion: u.version, years, signals: findSignals(years), missing: [...empty, ...NOT_MEASURED] };
  });
}

/** Mesmo mundo, duas versões das regras: o que mudou no último ano comum e que alarmes apareceram ou sumiram. */
export function compareReports(a: Report, b: Report) {
  const year = Math.min(a.years.at(-1)?.year ?? 0, b.years.at(-1)?.year ?? 0), at = (r: Report) => r.years.find((y) => y.year === year);
  const [x, y] = [at(a), at(b)];
  if (!x || !y) throw new Error('os relatórios não têm ano em comum');
  const flat = (o: object, prefix = ''): [string, number | null][] => Object.entries(o).flatMap(([k, v]) => (v !== null && typeof v === 'object' ? flat(v as object, `${prefix}${k}.`) : [[prefix + k, v as number | null]]));
  const [before, after] = [new Map(flat(x)), new Map(flat(y))];
  const rules = (r: Report) => new Set(r.signals.filter((s) => s.year <= year).map((s) => s.rule));
  const [ra, rb] = [rules(a), rules(b)];
  return {
    year, versions: [a.rulesVersion, b.rulesVersion],
    changes: [...new Set([...before.keys(), ...after.keys()])].filter((k) => k !== 'year').map((k) => ({ indicator: k, before: before.get(k) ?? null, after: after.get(k) ?? null })).filter((c) => c.before !== c.after),
    newSignals: [...rb].filter((s) => !ra.has(s)), goneSignals: [...ra].filter((s) => !rb.has(s)),
  };
}

const n = (v: number | null | undefined, digits = 1, scale = 1): string => (v === null || v === undefined ? '—' : (v * scale).toFixed(digits));
function print(r: Report): string {
  const head = ['ano', 'atletas', 'idade', '≤21 %', '≥32 %', 'nível', 'evol. jovens', 'talento %', 'caixa total', 'no vermelho', 'folha/mês', 'transferências', 'preço mediano', 'títulos do maior %'];
  const money = (c: number | null | undefined) => n(c, 0, 0.01);
  const rows = r.years.map((y) => [y.year, y.players, n(y.meanAge), n(y.under21, 0, 100), n(y.over32, 0, 100), n(y.level?.mean), n(y.youthGrowth), n(y.talentShare, 0, 100), money(y.cash?.totalCents), y.cash?.negativeClubs ?? '—', money(y.wages?.totalCents), y.transfers?.count ?? 0, money(y.transfers?.medianCents), n(y.titles?.topShare, 0, 100)].join('\t'));
  return [`${r.name} (${r.universeId}), regras do mundo ${r.rulesVersion}`, head.join('\t'), ...rows, '', `Alarmes, com limites provisórios: ${r.signals.length || 'nenhum'}`, ...r.signals.map((s) => `  ${s.year} ${s.rule}: ${s.value} (limite ${s.threshold}); ${s.detail}`), '', 'Não medido:', ...r.missing.map((m) => `  ${m}`), ''].join('\n');
}

if (import.meta.main) {
  const args = process.argv.slice(2), json = args.includes('--json'), [a, b, c] = args.filter((x) => x !== '--json'), url = process.env['WFE_DATABASE_URL'];
  if (a === 'compare' && b && c) console.log(JSON.stringify(compareReports(JSON.parse(readFileSync(b, 'utf8')) as Report, JSON.parse(readFileSync(c, 'utf8')) as Report), null, 2));
  else if (!url || !/^\d+$/.test(a ?? '') || !(Number(b) <= Number(c)) || Number(c) - Number(b) > 500) { console.error('uso: WFE_DATABASE_URL=... node src/app/balance.ts <universo> <ano inicial> <ano final> [--json] | compare <antes.json> <depois.json>'); process.exitCode = 2; } else {
    const db = connect(url);
    try { const r = await report(db, a!, Number(b), Number(c)); process.stdout.write(json ? `${JSON.stringify(r, null, 2)}\n` : print(r)); } catch (e) { console.error((e as Error).message); process.exitCode = 1; } finally { await db.end(); }
  }
}
