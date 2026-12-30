// Laboratório do mercado: o mesmo universo pequeno por N temporadas, com e sem janelas de transferência, no relógio de verdade.
// As partidas são do motor de mentira dos testes (placar sorteado pela semente): mede economia e elencos, não futebol.
// Uso: WFE_LAB_DATABASE_URL=postgresql://.../postgres node bench/market-lab.ts [--seed 11] [--seasons 10] [--off] [--json]
import { parseArgs } from 'node:util';
import { randomBytes } from 'node:crypto';
import { connect, migrate } from '../src/platform/db.ts';
import { foundUniverse } from '../src/app/world/found.ts';
import { advanceDay } from '../src/app/world/clock.ts';
import { freePlayers, marketPlayers } from '../src/app/world/market.ts';
import { report } from '../src/app/balance.ts';
import { PROFILES, smallUniverse } from '../src/app/universe/generate.ts';

const s = { type: 'string' } as const, b = { type: 'boolean', default: false } as const;
const { values: v } = parseArgs({ options: { seed: { ...s, default: '11' }, seasons: { ...s, default: '10' }, off: b, json: b } });
const admin = process.env['WFE_LAB_DATABASE_URL'];
if (!admin) throw new Error('falta WFE_LAB_DATABASE_URL');
process.env['WFE_MATCH_RUNNER'] = new URL('../test/fake-engine.mjs', import.meta.url).pathname;
const config = { ...smallUniverse, clubsPerDivision: 6, squads: { men_first: 24, men_u20: 20, men_u17: 20 } }, seasons = Number(v.seasons), first = Number(config.startDay.slice(0, 4));

const name = `lab_${randomBytes(6).toString('hex')}`, root = connect(admin), url = new URL(admin);
await root.query(`CREATE DATABASE ${name}`);
url.pathname = `/${name}`;
const db = connect(url.href);
try {
  await migrate(db);
  const { universeId: u } = await foundUniverse(db, config, v.seed);
  if (v.off) await db.query('DELETE FROM transfers.season_window WHERE universe_id = $1', [u]);
  const strength: { year: number; top: number; low: number; idle: number; signed: number }[] = [];
  for (let day = config.startDay; day <= `${first + seasons - 1}-12-31`;) {
    if (day.endsWith('-12-30')) {
      // Nível médio do profissional no quarto mais rico e no quarto mais modesto, pela reputação.
      const clubs = (await db.query<{ id: string }>('SELECT id FROM clubs.club WHERE universe_id = $1 ORDER BY reputation DESC, name', [u])).rows.map((r) => r.id), q = Math.ceil(clubs.length / 4);
      const all = (await (async () => { const tx = await db.connect(); try { return await marketPlayers(tx, u, day, null); } finally { tx.release(); } })()).filter((p) => p.category === 'men_first');
      const mean = (ids: string[]) => { const l = all.filter((p) => ids.includes(p.clubId)); return l.reduce((n, p) => n + p.level, 0) / l.length; };
      const tx = await db.connect(), avg = all.reduce((n, p) => n + p.level, 0) / all.length;
      try {
        // Livres acima da média dos profissionais que passaram o ano parados, e quantos os clubes contrataram nas janelas.
        const idle = (await freePlayers(tx, u, day, {})).filter((p) => p.level > avg && !p.released).length;
        const signed = (await tx.query<{ n: number }>(`SELECT count(*)::int n FROM contracts.offer WHERE universe_id = $1 AND kind = 'free_agent' AND outcome = 'accepted' AND made_on >= date_trunc('year', $2::date)`, [u, day])).rows[0]!.n;
        strength.push({ year: Number(day.slice(0, 4)), top: mean(clubs.slice(0, q)), low: mean(clubs.slice(-q)), idle, signed });
      } finally { tx.release(); }
    }
    if (day.endsWith('-12-31') && v.json) {
      // Um ano por linha: uma medida longa interrompida não perde o que já rodou.
      const y = Number(day.slice(0, 4)), now = await report(db, u, y, y);
      // Os cinco de maior caixa: sem eles, a soma não diz se o dinheiro parado é de todos ou de poucos.
      const rich = (await db.query(
        `SELECT c.name, c.reputation rep, c.profile, round(a.balance_cents / 1e8, 1)::float8 cash, coalesce((SELECT i.level FROM academy.investment i WHERE i.club_id = c.id AND i.starts_on <= $2 ORDER BY i.starts_on DESC LIMIT 1), 2) academy,
           (SELECT round(sum(k.wage_cents_month) * 12 / 1e8, 1)::float8 FROM contracts.contract k WHERE k.club_id = c.id AND k.period @> $2::date) wages
         FROM clubs.club c JOIN finance.account a ON a.club_id = c.id AND a.code = 'cash' WHERE c.universe_id = $1 ORDER BY a.balance_cents DESC LIMIT 5`, [u, day])).rows;
      console.error(JSON.stringify({ seed: v.seed, rich, seconds: Math.round(performance.now() / 1000), strength: strength.at(-1), year: now.years[0], signals: now.signals.map((x) => x.rule) }));
    }
    day = (await advanceDay(db, u, { parallel: 2 })).day;
  }
  const r = await report(db, u, first, first + seasons - 1), mi = (c: number | undefined) => Math.round((c ?? 0) / 1e7) / 10;
  const profiles = (await db.query(
    `SELECT c.profile, count(DISTINCT c.id)::int clubes, count(t.*) FILTER (WHERE t.to_club_id = c.id)::int compras, count(t.*) FILTER (WHERE t.from_club_id = c.id)::int vendas,
       round((coalesce(sum(t.fee_cents) FILTER (WHERE t.to_club_id = c.id), 0) / 1e8)::numeric, 1)::float8 gastou, round((coalesce(sum(t.fee_cents) FILTER (WHERE t.from_club_id = c.id), 0) / 1e8)::numeric, 1)::float8 recebeu
     FROM clubs.club c LEFT JOIN transfers.transfer t ON c.id IN (t.to_club_id, t.from_club_id) WHERE c.universe_id = $1 GROUP BY 1`, [u])).rows.sort((x, y) => PROFILES.indexOf(x.profile) - PROFILES.indexOf(y.profile));
  // Clube a clube no fim: de quem é o vermelho, e se quem comprou está nele.
  const clubs = (await db.query(
    `SELECT c.name clube, c.reputation "rep.", c.profile perfil, round(sum(a.balance_cents) FILTER (WHERE a.code = 'cash') / 1e8, 1)::float8 caixa, round(coalesce(-sum(a.balance_cents) FILTER (WHERE a.code IN ('payables', 'loans')), 0) / 1e8, 1)::float8 "dívida",
       (SELECT round(sum(k.wage_cents_month) * 12 / 1e8, 1)::float8 FROM contracts.contract k WHERE k.club_id = c.id AND k.period @> $2::date) "folha/ano",
       (SELECT round(coalesce(-sum(e.amount_cents), 0) / 1e8, 1)::float8 FROM finance.entry e JOIN finance.account x ON x.id = e.account_id JOIN finance.transaction n ON n.id = e.transaction_id WHERE x.club_id = c.id AND x.kind = 'revenue' AND x.code <> 'player_sales' AND n.world_day >= $2::date - 364) "receita/ano",
       (SELECT round(coalesce(sum(fee_cents), 0) / 1e8, 1)::float8 FROM transfers.transfer t WHERE t.to_club_id = c.id) gastou, (SELECT round(coalesce(sum(fee_cents), 0) / 1e8, 1)::float8 FROM transfers.transfer t WHERE t.from_club_id = c.id) recebeu
     FROM clubs.club c JOIN finance.account a ON a.club_id = c.id WHERE c.universe_id = $1 GROUP BY c.id ORDER BY 4, 1`, [u, `${first + seasons - 1}-12-31`])).rows;
  const ends = (await db.query(`SELECT state, close_reason, count(*)::int n FROM transfers.negotiation GROUP BY 1, 2 ORDER BY 3 DESC`)).rows;
  if (v.json) console.log(JSON.stringify({ seed: v.seed, market: !v.off, report: r, strength, clubs, profiles, ends }));
  else {
    console.log(`semente ${v.seed}, ${v.off ? 'SEM' : 'COM'} mercado, ${config.countries * config.divisions * config.clubsPerDivision} clubes. Dinheiro em milhões de reais fictícios.`);
    console.table(r.years.map((y, i) => ({
      ano: y.year, 'nível': y.level?.mean.toFixed(1), 'forte': strength[i]?.top.toFixed(1), 'modesto': strength[i]?.low.toFixed(1), 'talento %': Math.round((y.talentShare ?? 0) * 100), 'caixa': mi(y.cash?.totalCents), 'gini caixa': y.cash?.gini.toFixed(2), 'vermelho': y.cash?.negativeClubs,
      'folha/receita %': y.flow && y.wages ? Math.round(y.wages.totalCents * 1200 / y.flow.revenueCents) : null, 'transf.': y.transfers?.count ?? 0, 'total': mi(y.transfers?.totalCents), 'mediana': Math.round((y.transfers?.medianCents ?? 0) / 1e6) / 100, 'gini gasto': y.transfers?.netGini.toFixed(2),
    })));
    console.table(clubs);
    if (!v.off) { console.table(profiles); console.table(ends); }
    console.log('alarmes:', r.signals.map((x) => `${x.year} ${x.rule}`).join(', ') || 'nenhum');
  }
} finally {
  await db.end();
  await root.query(`DROP DATABASE ${name} WITH (FORCE)`);
  await root.end();
}
