/**
 * As duas janelas do primeiro ano do mundo real, sem jogar as partidas: só o fechamento dos meses e o mercado. Mede preços e quem compra.
 * Com --year segue até a virada, com os pré-contratos do segundo semestre, e mede quem se nega a renovar e quem fica sem clube.
 * Uso: node bench/window-lab.ts [--seed=7] [--year] [--from=2027-06-20]: --from pula o começo do ano, para conferir depressa o segundo semestre
 */
import type { TestContext } from 'node:test';
import { foundUniverse } from '../src/app/world/found.ts';
import { marketClubs, marketDay, openMarket } from '../src/app/world/market.ts';
import * as M from '../src/app/world/market-rules.ts';
import { closeMonth, financialHealth } from '../src/app/world/finance.ts';
import { merit } from '../src/app/world/ambition.ts';
import { preContractDay } from '../src/app/world/pre-contracts.ts';
import { turnSeason } from '../src/app/world/season.ts';
import { levelOf } from '../src/app/world/season-plan.ts';
import { ATTRIBUTES } from '../src/modules/players/contract.ts';
import { connect, inTx, migrate } from '../src/platform/db.ts';
import { cluster } from '../test/cluster.ts';

const whole = process.argv.includes('--year'), sought = { approaches: 0, signed: 0, stayed: 0 };
const cleanup: (() => unknown)[] = [], seed = process.argv.find((a) => a.startsWith('--seed='))?.slice(7) ?? '7';
const server = await cluster({ after: (f: () => unknown) => { cleanup.unshift(f); } } as unknown as TestContext), db = connect(server.url);
try {
  await migrate(db);
  const u = (await foundUniverse(db, 'real', seed)).universeId, info = (await db.query<{ seed: string; day: string }>('SELECT seed::text, current_day::text "day" FROM world.universe WHERE id = $1', [u])).rows[0]!;
  const after: { window: string; health: Awaited<ReturnType<typeof financialHealth>>; spent: Map<string, { name: string; reputation: number; sum: number; top: number }> }[] = [];
  const from = process.argv.find((a) => a.startsWith('--from='))?.slice(7);
  for (let t = Date.parse(info.day); from && t < Date.parse(from); t += 864e5) await db.query('UPDATE world.universe SET current_day = current_day + 1 WHERE id = $1', [u]);
  for (let t = Date.parse(from ?? info.day); t <= Date.parse(whole ? '2027-12-31' : '2027-09-05'); t += 864e5) {
    const day = new Date(t).toISOString().slice(0, 10), last = new Date(t + 864e5).getUTCDate() === 1;
    if (/-(01-12|07-02)$/.test(day) && process.argv.includes('--why')) await inTx(db, async (tx) => {
      // Por que cada clube grande não acha ninguém neste dia.
      const m = await openMarket(tx, { id: u, day, seed: info.seed }, { open: true } as never, await marketClubs(tx, u, false)), top = [...m.clubs.values()].sort((a, b) => b.reputation - a.reputation).slice(0, 24);
      const h = await financialHealth(tx, top.map((c) => c.id)), shelves = M.shelve(m.players.values()), M1 = 1e8;
      console.log(day); console.table(top.map((club) => {
        const x = h.get(club.id)!, money = { cash: Number(x.cashCents), loans: Number(x.loansCents), payables: Number(x.payablesCents), payroll: Number(x.payrollCents), suggested: Number(x.suggestedPayrollCents) };
        const b = { club, squad: m.squads.get(club.id)!, money, rate: m.rate, seed: m.seed, year: m.year }, a = M.appraiser(b);
        let n = 0, best: M.Interest | null = null; for (const p of a.within(shelves)) { const i = a(p, m.clubs.get(p.clubId)!); if (i) { n++; if (!best || M.compareInterest(i, best) < 0) best = i; } }
        return { clube: club.name, perfil: club.profile, elenco: b.squad.filter((p) => p.category === 'men_first').length, quer: M.wantedSize(club), caixa: +(money.cash / M1).toFixed(0), emprestimo: +(money.loans / M1).toFixed(0), bolso: +(M.purse(b) / M1).toFixed(0), folha: +(money.payroll / M1).toFixed(1), sugerida: +(money.suggested / M1).toFixed(1), servem: n, melhor: best ? `${best.player.name} ${best.player.level.toFixed(0)} ${(best.max / M1).toFixed(0)}` : '' };
      }));
    });
    await inTx(db, async (tx) => { await marketDay(tx, { id: u, day, seed: info.seed }); if (whole) { const x = await preContractDay(tx, { id: u, day, seed: info.seed }); for (const k of ['approaches', 'signed', 'stayed'] as const) sought[k] += x[k]; } if (last) await closeMonth(tx, u, day); if (day.endsWith('-12-31')) { const s = await turnSeason(tx, u, day); console.log('virada', JSON.stringify(s.decisions), 'livres', s.freeAgents); } await tx.query('UPDATE world.universe SET current_day = $2::date + 1 WHERE id = $1', [u, day]); });
    if (/-(01-31|07-31)$/.test(day)) await inTx(db, async (tx) => {
      const rows = (await tx.query<{ id: string; name: string; reputation: number; sum: string; top: string }>(`SELECT c.id, c.name, c.reputation::float8 reputation, sum(x.fee_cents)::text sum, max(x.fee_cents)::text top
        FROM transfers.transfer x JOIN clubs.club c ON c.id = x.to_club_id WHERE x.universe_id = $1 AND x.completed_on > $2::date - 31 AND x.completed_on <= $2::date + 1 GROUP BY 1`, [u, day])).rows;
      after.push({ window: day.slice(5, 7) === '01' ? 'janeiro' : 'julho', health: await financialHealth(tx, rows.map((r) => r.id)), spent: new Map(rows.map((r) => [r.id, { name: r.name, reputation: r.reputation, sum: Number(r.sum), top: Number(r.top) }])) });
    });
  }
  // Quanto cada comprador gastou diante da receita de um ano, por tamanho de clube, e o que sobrou em caixa no fim da janela, em folhas.
  const weight = after.flatMap(({ window, health, spent }) => [...spent].map(([id, x]) => ({ window, id, ...x, revenue: Number(health.get(id)!.baseCents), months: Number(health.get(id)!.cashCents) / Math.max(1, Number(health.get(id)!.payrollCents)) })));
  const mid = (xs: number[], q: number): number => [...xs].sort((a, b) => a - b)[Math.min(xs.length - 1, Math.floor(xs.length * q))] ?? 0;
  console.log('gasto da janela sobre a receita do ano, e caixa que sobrou em folhas');
  console.table([[85, 101], [70, 85], [55, 70], [40, 55], [0, 40]].map(([lo, hi]) => { const g = weight.filter((x) => x.reputation >= lo! && x.reputation < hi!); return { reputacao: `${lo} a ${hi! - 1}`, compradores: g.length,
    'mediana %': Math.round(100 * mid(g.map((x) => x.sum / x.revenue), .5)), '90% até %': Math.round(100 * mid(g.map((x) => x.sum / x.revenue), .9)), 'maior compra %': Math.round(100 * Math.max(0, ...g.map((x) => x.top / x.revenue))),
    'acima de 30%': g.filter((x) => x.top / x.revenue > .3).length, 'folhas em caixa': +mid(g.map((x) => x.months), .5).toFixed(1), '10% com até': +mid(g.map((x) => x.months), .1).toFixed(1) }; }));
  console.table(weight.sort((a, b) => b.top / b.revenue - a.top / a.revenue).slice(0, 12).map((x) => ({ clube: x.name, reputacao: Math.round(x.reputation), janela: x.window, maior: +(x.top / 1e8).toFixed(1), soma: +(x.sum / 1e8).toFixed(1), receita: +(x.revenue / 1e8).toFixed(1), folhas: +x.months.toFixed(1) })));
  const show = async (title: string, sql: string) => { console.log(title); console.table((await db.query(sql, [u])).rows); };
  await show('por janela, em milhões', `SELECT CASE WHEN completed_on < '2027-05-01' THEN 'janeiro' ELSE 'julho' END janela, count(*)::int n, count(*) FILTER (WHERE fee_cents >= 2e9)::int "20+", (sum(fee_cents)/1e8)::int soma, (max(fee_cents)/1e8)::int maior FROM transfers.transfer WHERE universe_id = $1 GROUP BY 1`);
  await show('compradores', `SELECT k.code, count(*)::int n, (sum(x.fee_cents)/1e8)::int soma, (max(x.fee_cents)/1e8)::int maior FROM transfers.transfer x JOIN clubs.club c ON c.id = x.to_club_id JOIN world.country k ON k.id = c.country_id WHERE x.universe_id = $1 GROUP BY 1 ORDER BY 3 DESC LIMIT 10`);
  await show('maiores', `SELECT p.full_name atleta, 2027 - extract(year FROM p.birth_date)::int idade, a.name de, b.name para, (x.fee_cents/1e8)::int milhoes FROM transfers.transfer x JOIN players.player p ON p.id = x.player_id JOIN clubs.club a ON a.id = x.from_club_id JOIN clubs.club b ON b.id = x.to_club_id WHERE x.universe_id = $1 ORDER BY x.fee_cents DESC LIMIT 15`);
  await show('idade de quem custou 10 milhões ou mais', `SELECT CASE WHEN a <= 23 THEN 'até 23' WHEN a <= 28 THEN '24 a 28' WHEN a <= 31 THEN '29 a 31' ELSE '32 ou mais' END idade, count(*)::int n FROM (SELECT 2027 - extract(year FROM p.birth_date)::int a FROM transfers.transfer x JOIN players.player p ON p.id = x.player_id WHERE x.universe_id = $1 AND x.fee_cents >= 1e9) z GROUP BY 1 ORDER BY 1`);
  await show('os 40 clubes de maior reputação', `WITH g AS (SELECT id FROM clubs.club WHERE universe_id = $1 ORDER BY reputation DESC, name LIMIT 40) SELECT count(*) FILTER (WHERE x.to_club_id IN (SELECT id FROM g))::int compras, count(DISTINCT x.to_club_id) FILTER (WHERE x.to_club_id IN (SELECT id FROM g))::int compradores, count(*) FILTER (WHERE x.from_club_id IN (SELECT id FROM g))::int vendas FROM transfers.transfer x WHERE x.universe_id = $1`);
  // Reputação de hoje dos dois clubes: sem virada de ano, ela não mudou desde a transferência.
  const moves = `SELECT p.full_name, a.name de, b.name para, a.reputation de_rep, b.reputation para_rep, x.fee_cents, x.old_wage_cents_month, x.completed_on
    FROM transfers.transfer x JOIN players.player p ON p.id = x.player_id JOIN clubs.club a ON a.id = x.from_club_id JOIN clubs.club b ON b.id = x.to_club_id WHERE x.universe_id = $1`;
  await show('descidas de 15 pontos de reputação ou mais, e preço em salários mensais', `SELECT CASE WHEN completed_on < '2027-05-01' THEN 'janeiro' ELSE 'julho' END janela, count(*)::int n, count(*) FILTER (WHERE de_rep - para_rep >= 15)::int descidas,
    round(100.0 * count(*) FILTER (WHERE de_rep - para_rep >= 15) / count(*))::int "%", round((percentile_cont(.5) WITHIN GROUP (ORDER BY fee_cents::float8 / nullif(old_wage_cents_month, 0)))::numeric, 1)::float8 salarios FROM (${moves}) m GROUP BY 1 ORDER BY 1`);
  await show('quem saiu de clube de reputação 85 ou mais descendo 15 ou mais', `SELECT full_name atleta, de, de_rep::int, para, para_rep::int, round(fee_cents / 1e8, 1)::float8 milhoes, round(old_wage_cents_month / 1e8, 2)::float8 salario FROM (${moves}) m WHERE de_rep >= 85 AND de_rep - para_rep >= 15 ORDER BY old_wage_cents_month DESC LIMIT 15`);
  await show('recusas', `SELECT coalesce(close_reason, state) motivo, count(*)::int n FROM transfers.negotiation WHERE universe_id = $1 GROUP BY 1 ORDER BY 2 DESC LIMIT 7`);
  await show('em aperto', `SELECT count(*)::int clubes FROM finance.distress d JOIN clubs.club c ON c.id = d.club_id WHERE c.universe_id = $1 AND d.until IS NULL`);
  if (whole) {
    console.log('pré-contratos', sought);
    await show('pré-contratos por diferença de reputação', `SELECT CASE WHEN d >= 10 THEN 'sobe 10+' WHEN d >= 3 THEN 'sobe 3 a 9' WHEN d > -3 THEN 'igual' WHEN d > -10 THEN 'desce 3 a 9' ELSE 'desce 10+' END passo, count(*)::int n FROM (SELECT b.reputation - a.reputation d FROM transfers.pre_contract x JOIN clubs.club a ON a.id = x.from_club_id JOIN clubs.club b ON b.id = x.to_club_id WHERE x.universe_id = $1) z GROUP BY 1 ORDER BY 2 DESC`);
    await show('pré-contratos com clube de 85 ou mais', `SELECT p.full_name atleta, 2027 - extract(year FROM p.birth_date)::int idade, a.name de, a.reputation::int, b.name para, b.reputation::int rep FROM transfers.pre_contract x JOIN players.player p ON p.id = x.player_id JOIN clubs.club a ON a.id = x.from_club_id JOIN clubs.club b ON b.id = x.to_club_id WHERE x.universe_id = $1 AND greatest(a.reputation, b.reputation) >= 85 ORDER BY b.reputation DESC, p.full_name LIMIT 25`);
    await show('saídas na virada', `SELECT kind, reason, count(*)::int n FROM contracts.season_decision WHERE universe_id = $1 AND from_category = 'men_first' AND kind = 'not_renewed' GROUP BY 1, 2 ORDER BY 3 DESC`);
    const { rows } = await db.query(`SELECT p.full_name, p.position, 2027 - extract(year FROM p.birth_date)::int idade, a.name de, a.reputation::float8 rep, b.name para, b.reputation::float8 rep2, p.retired_on IS NOT NULL parou, ${ATTRIBUTES.map((x) => `h.${x}`).join(', ')} FROM contracts.season_decision d
      JOIN players.player p ON p.id = d.player_id JOIN clubs.club a ON a.id = d.club_id LEFT JOIN contracts.contract k ON k.player_id = p.id AND k.period @> '2028-01-01'::date LEFT JOIN clubs.club b ON b.id = k.club_id
      JOIN LATERAL (SELECT * FROM players.attribute_history h WHERE h.player_id = p.id ORDER BY effective_on DESC LIMIT 1) h ON true WHERE d.universe_id = $1 AND d.kind = 'not_renewed' AND d.reason = 'player_choice'`, [u]);
    const men = rows.map((r) => ({ atleta: r.full_name, idade: r.idade, nivel: Math.round(levelOf(r, r.position)), merece: Math.round(merit(levelOf(r, r.position))), de: r.de, rep: Math.round(r.rep), para: r.para, rep2: r.rep2 && Math.round(r.rep2), parou: r.parou })).sort((a, b) => b.nivel - a.nivel);
    console.log('negaram-se a renovar e saíram:', men.length, 'sem clube:', men.filter((x) => !x.para && !x.parou).length, 'pararam:', men.filter((x) => x.parou).length); console.table(men.slice(0, 25));
  }
} finally { await db.end(); for (const f of cleanup) await f(); }
