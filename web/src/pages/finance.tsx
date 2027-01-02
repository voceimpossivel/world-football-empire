import type { Routes } from '../api/v1.gen.ts';
import { Link, useUi } from '../app/context.tsx';
import { href } from '../app/paths.ts';
import { usePages } from '../app/data.ts';
import { addDays, cashHistory, monthlyCash, natural, sum } from '../app/game.ts';
import { WORLD_REFRESH } from '../app/me.tsx';
import { Timeline } from '../ui/timeline.tsx';
import { HealthPanel } from './health.tsx';
import { SponsorPanel } from './sponsor.tsx';
import { Bar, Empty, Loaded, More, Panel, TableWrap, Notice } from '../ui/kit.tsx';

type Finance = Routes['getClubFinance']['response'];
type Account = Finance['accounts'][number];
const KINDS = ['asset', 'liability', 'revenue', 'expense', 'equity'] as const;

function Accounts({ kind, list }: { kind: (typeof KINDS)[number]; list: Account[] }) {
  const { i18n } = useUi();
  const { t } = i18n;
  const rows = list.map((a) => ({ code: a.code, cents: natural(kind, a.balanceCents) })).sort((a, b) => (BigInt(b.cents) > BigInt(a.cents) ? 1 : -1));
  const moved = rows.filter((r) => BigInt(r.cents) !== 0n), still = moved.length ? rows.filter((r) => BigInt(r.cents) === 0n) : [];
  const top = rows.reduce((n, r) => (BigInt(r.cents) > n ? BigInt(r.cents) : n), 1n);
  return (
    <Panel title={t(`finance.kind.${kind}`)} aside={<p className="strong num">{i18n.short(sum(rows.map((r) => r.cents)))}</p>}>
      <TableWrap><table>
        <thead className="sr"><tr><th scope="col">{t('finance.account')}</th><th scope="col">{t('finance.amount')}</th></tr></thead>
        <tbody>{(moved.length ? moved : rows).map((r) => <tr key={r.code}><th scope="row">{i18n.code('account.code', r.code)}{rows.length > 1 && BigInt(r.cents) > 0n && <Bar value={Number((BigInt(r.cents) * 1000n) / top) / 10} />}</th><td className="num">{i18n.short(r.cents)}</td></tr>)}</tbody>
      </table></TableWrap>
      {still.length > 0 && <p className="hint">{t('finance.still', { list: still.map((r) => i18n.code('account.code', r.code)).join(', ') })}</p>}
    </Panel>
  );
}

const losing = (list: Finance['transactions'], today: string): boolean => { const m = monthlyCash(list, today); return !!m && m.in < m.out; };

/** O que a pessoa pode fazer com o dinheiro hoje, com o caminho para cada tela. */
function Decide({ clubId, health: h, losing }: { clubId: string; health: Finance['health']; losing: boolean }) {
  const { i18n: { t, short: curto } } = useUi();
  const room = BigInt(h.sustainableWagesCentsMonth) - BigInt(h.wagesCentsMonth);
  return (
    <Panel title={t('finance.decide')}>
      {/* Folha sustentável é conta de um ano inteiro; o mês é o que de fato entrou e saiu. Quando discordam, a tela diz por quê. */}
      <p className="strong">{losing && room >= 0n ? t('finance.roomLosing') : t(room < 0n ? 'finance.over' : 'finance.room', { value: curto(String(room < 0n ? -room : room)) })}</p>
      {losing && room >= 0n && <p className="hint">{t('finance.roomWhy', { value: curto(String(room)) })}</p>}
      <div className="actions">
        <Link className="btn" to={href.club(clubId, 'contracts')}>{t(room < 0n ? 'finance.cut' : 'finance.wages')}</Link>
        <Link className="btn" to={href.club(clubId, 'stadium')}>{t('finance.tickets')}</Link>
        <Link className="btn" to={href.club(clubId, 'transfers')}>{t('finance.sell')}</Link>
      </div>
    </Panel>
  );
}

/** O aviso das parcelas aparece mesmo antes de haver um mês inteiro de contas. */
function Due({ cash, due }: { cash: bigint; due: bigint }) {
  const { i18n: { t, short: curto } } = useUi();
  if (due <= 0n) return null;
  return <Notice kind={due > cash ? 'error' : 'info'}><p>{t(due > cash ? 'finance.dueOver' : 'finance.due', { value: curto(String(due)) })}</p></Notice>;
}

function Transactions({ list }: { list: Finance['transactions'] }) {
  const { i18n } = useUi();
  const { t } = i18n;
  // Um bloco por mês, recolhido, com o total de caixa do mês no título: o número grande sem ocupar a tela.
  const months = new Map<string, Finance['transactions']>();
  for (const x of list) { const k = x.worldDay.slice(0, 7); months.set(k, [...(months.get(k) ?? []), x]); }
  return (
    <div className="months">{[...months].map(([key, rows]) => {
      const total = rows.filter((x) => x.code !== 'opening_balance').reduce((n, x) => n + x.entries.filter((e) => e.account === 'cash').reduce((m, e) => m + BigInt(e.cents), 0n), 0n);
      return (
        <details key={key} className="month-group">
          <summary><span>{i18n.month(`${key}-01`)}</span> <strong className="num">{total === 0n ? '–' : `${total > 0n ? '+' : ''}${i18n.short(total)}`}</strong> <span className="hint">{rows.length} {t('finance.movesWord')}</span></summary>
          <TableWrap><table className="stacked moves" role="table">
            <thead role="rowgroup"><tr role="row"><th scope="col">{t('fixtures.day')}</th><th scope="col">{t('finance.description')}</th><th scope="col" className="num">{t('finance.cashEffect')}</th></tr></thead>
            <tbody role="rowgroup">{rows.map((x) => {
              const cash = sum(x.entries.filter((e) => e.account === 'cash').map((e) => e.cents));
              return (
                <tr key={x.id} role="row">
                  <td className="day" role="cell">{i18n.day(x.worldDay)}</td>
                  <th scope="row" role="rowheader"><details><summary>{i18n.locale === 'pt-BR' ? x.description : i18n.code('transaction', x.code)}</summary>{i18n.locale !== 'pt-BR' && <p className="hint" lang="pt-BR">{x.description}</p>}<ul className="entries">{x.entries.map((e, i) => <li key={i}><span>{i18n.code('account.code', e.account)}</span><span className="num">{t(e.cents.startsWith('-') ? 'finance.credit' : 'finance.debit', { value: i18n.money(e.cents.replace('-', '')) })}</span></li>)}</ul></details></th>
                  <td className="num" role="cell">{cash === '0' ? '–' : `${cash.startsWith('-') ? '' : '+'}${i18n.short(cash)}`}</td>
                </tr>
              );
            })}</tbody>
          </table></TableWrap>
        </details>
      );
    })}</div>
  );
}

/** Os números que decidem tudo: o que há em caixa, o que se deve, e quanto da folha possível já está tomada. */
function Summary({ cash, accounts, health: h }: { cash: Account | undefined; accounts: Account[]; health: Finance['health'] }) {
  const { i18n } = useUi();
  const { t } = i18n;
  const total = (kind: 'revenue' | 'expense' | 'liability') => BigInt(sum(accounts.filter((a) => a.kind === kind).map((a) => natural(kind, a.balanceCents))));
  // Só o que o clube deve de fato, pelo nome.
  const owed = accounts.filter((a) => a.kind === 'liability' && BigInt(a.balanceCents) !== 0n).map((a) => i18n.code('account.code', a.code));
  const { payableCents: payable, receivableCents: receivable } = h.installments;
  if (payable !== '0') owed.push(t('finance.installments'));
  const limit = BigInt(h.sustainableWagesCentsMonth), used = limit > 0n ? Number(BigInt(h.wagesCentsMonth) * 1000n / limit) / 1000 : null;
  return (
    <dl className="pulse sums">
      {/* Caixa e sobra já estão no alto da tela; aqui só o que é novo: dívida, folha e o que ainda vai entrar. */}
      <div><dt>{t('finance.kind.liability')}</dt><dd>{i18n.short(String(total('liability') + BigInt(payable)))}</dd><dd className="hint" data-is={h.status}>{owed.length ? owed.join(', ') : t('finance.noDebt')}</dd></div>
      {receivable !== '0' && <div><dt>{t('finance.receivable')}</dt><dd>{i18n.short(receivable)}</dd><dd className="hint">{t('finance.receivableHint')}</dd></div>}
      {used !== null && <div data-wide data-over={used > 1 || undefined}><dt>{t('finance.payroll')}</dt><dd>{i18n.percent(used)}<Bar value={Math.min(100, used * 100)} /></dd><dd className="hint">{t('finance.payrollHint')}</dd></div>}
    </dl>
  );
}

/** Onde o dinheiro veio e foi no mês: as três maiores entradas e saídas, pelo que de fato mexeu no caixa. */
function Origins({ list, today }: { list: Finance['transactions']; today: string }) {
  const { i18n } = useUi();
  const { t } = i18n;
  const since = addDays(today, -30);
  const byCode = new Map<string, { label: string; cents: bigint }>();
  for (const x of list) {
    if (x.worldDay < since || x.worldDay > today || x.code === 'opening_balance' || x.code === 'loan') continue;
    const cash = x.entries.filter((e) => e.account === 'cash').reduce((n, e) => n + BigInt(e.cents), 0n);
    if (cash === 0n) continue;
    const label = i18n.locale === 'pt-BR' ? x.description : i18n.code('transaction', x.code);
    const cur = byCode.get(x.code) ?? { label, cents: 0n };
    byCode.set(x.code, { label, cents: cur.cents + cash });
  }
  const all = [...byCode.values()];
  const ins = all.filter((r) => r.cents > 0n).sort((a, b) => (b.cents > a.cents ? 1 : -1)).slice(0, 3);
  const outs = all.filter((r) => r.cents < 0n).sort((a, b) => (a.cents > b.cents ? 1 : -1)).slice(0, 3);
  if (!ins.length && !outs.length) return null;
  const row = (r: { label: string; cents: bigint }) => <li key={r.label}><span>{r.label}</span> <strong>{r.cents > 0n ? '+' : ''}{i18n.short(r.cents)}</strong></li>;
  return (
    <div className="origins">
      <div><h3>{t('finance.from')}</h3>{ins.length ? <ul>{ins.map(row)}</ul> : <p className="hint">{t('finance.noFrom')}</p>}</div>
      <div><h3>{t('finance.to')}</h3>{outs.length ? <ul>{outs.map(row)}</ul> : <p className="hint">{t('finance.noTo')}</p>}</div>
    </div>
  );
}

/** A conta do mês, no alto: o caixa de hoje em destaque, o que entra e sai numa escala, a sobra e o quanto cabe em reforço. */
function Month({ cash, list, today, health: h }: { cash: string; list: Finance['transactions']; today: string; health: Finance['health'] }) {
  const { i18n, i18n: { t, short: curto, day } } = useUi();
  const m = monthlyCash(list, today);
  const room = BigInt(h.sustainableWagesCentsMonth) - BigInt(h.wagesCentsMonth);
  const due = BigInt(h.installments.dueYearCents), free = BigInt(cash) > due ? BigInt(cash) - due : 0n;
  const head = (
    <div className="cash-now"><span>{t('finance.cashNow')}</span><strong title={i18n.money(cash)}>{curto(BigInt(cash))}</strong><span className="hint" data-is={h.status}>{t(`dash.health.${h.status}`)}</span></div>
  );
  if (!m) return <Panel title={t('finance.month')}>{head}<p className="hint">{t('finance.monthShort')}</p></Panel>;
  const net = m.in - m.out, months = net < 0n ? free / -net : null;
  const regular = net - m.once, over = BigInt(h.wagesCentsMonth) - BigInt(h.sustainableWagesCentsMonth);
  const before = monthlyCash(list, today, addDays(today, -30));
  const nowRate = regular, beforeRate = before ? before.in - before.out - before.once : null;
  const falling = beforeRate !== null && beforeRate > 0n && nowRate >= 0n && nowRate * 2n < beforeRate;
  const why = m.out - (before?.out ?? 0n) > m.in - (before?.in ?? 0n) ? t('finance.why.costs') : t('finance.why.income');
  // Uma frase só: o veredito e, se falta dinheiro, quanto tempo o caixa aguenta nesse ritmo.
  const verdict = h.status !== 'normal' ? t('finance.verdict.debt')
    : net < 0n ? (months !== null && months >= 1n ? t('finance.verdict.badRun', { value: curto(-net), n: Number(months) }) : t('finance.verdict.badNow', { value: curto(-net) }))
      : over > 0n ? t(regular < 0n ? 'finance.verdict.wagesLucky' : 'finance.verdict.wages', { value: curto(over) })
        : regular < 0n ? t('finance.verdict.lucky', { value: curto(-regular) })
          : falling ? t('finance.verdict.falling', { from: curto(beforeRate!), now: curto(nowRate), why }) : t('finance.verdict.ok');
  const end = `${today.slice(0, 4)}-12-31`, left = BigInt(Math.round((Date.parse(end) - Date.parse(today)) / 86_400_000));
  const at = BigInt(cash) - BigInt(h.installments.dueByDecemberCents) + net * left / 30n;
  // Depois do veredito de falta, o ano não é repetido: o caixa que acaba já diz tudo.
  const year = net < 0n || left <= 0n ? null : at >= 0n ? t('finance.yearCovered', { left: curto(at) }) : t('finance.yearShort', { day: day(addDays(today, BigInt(cash) > 0n ? Number(BigInt(cash) * 30n / -net) : 0)), gap: curto(-at) });
  const total = m.in > m.out ? m.in : m.out, pct = (v: bigint) => (total > 0n ? Number((v * 1000n) / total) / 10 : 0);
  return (
    <Panel title={t('finance.month')}>
      {head}
      {/* Entra e sai numa mesma escala; a saída fica vermelha quando passa da entrada. */}
      <div className="flow" role="img" aria-label={`${t('finance.monthIn')} ${curto(m.in)} · ${t('finance.monthOut')} ${curto(m.out)}`}>
        <div className="flow-row" data-kind="in"><span>{t('finance.monthIn')}</span><Bar value={pct(m.in)} /><strong>{curto(m.in)}</strong></div>
        <div className="flow-row" data-kind="out" data-over={m.out > m.in || undefined}><span>{t('finance.monthOut')}</span><Bar value={pct(m.out)} /><strong>{curto(m.out)}</strong></div>
      </div>
      <p className="month-net" data-over={net < 0n || undefined}><span>{t(net < 0n ? 'finance.monthShortfall' : 'finance.monthLeft')}</span> <strong>{curto(net < 0n ? -net : net)}</strong></p>
      <p className="verdict"><strong>{verdict}</strong>{year && <> {year}</>}</p>
      <div className="reinforce-box">
        <p className="reinforce"><span>{t('finance.reinforceBuy')}</span> <strong>{free > 0n ? curto(free) : t('finance.noFreeCash')}</strong></p>
        <p className="reinforce"><span>{t('finance.reinforceWage')}</span> <strong>{room > 0n ? `${curto(room)} ${t('finance.perMonth')}` : t('finance.noRoom')}</strong></p>
      </div>
      <Origins list={list} today={today} />
      <p className="hint">{t('finance.monthHint', { n: m.days })}</p>
    </Panel>
  );
}

export function FinanceSection({ clubId, today }: { clubId: string; today: string }) {
  const { i18n } = useUi();
  const { t } = i18n;
  const list = usePages('getClubFinance', { params: { clubId }, query: { limit: '50' } }, WORLD_REFRESH);
  return (
    <Loaded query={list.first}>{({ accounts, health }) => {
      const cash = accounts.find((a) => a.code === 'cash');
      const history = cash ? cashHistory(cash.balanceCents, list.pages.flatMap((p) => p.transactions)) : [];
      return (
        <div className="stack">
          {cash && <Month cash={cash.balanceCents} list={list.pages.flatMap((p) => p.transactions)} today={today} health={health} />}
          <Due cash={BigInt(cash?.balanceCents ?? 0)} due={BigInt(health.installments.dueYearCents)} />
          <Summary cash={cash} accounts={accounts} health={health} />
          <p className="hint">{t('finance.unit')}</p>
          <SponsorPanel clubId={clubId} />
          <Decide clubId={clubId} health={health} losing={losing(list.pages.flatMap((p) => p.transactions), today)} />
          <HealthPanel health={health} inFinance />
          {history.length > 1 && <Panel title={t('finance.history')}><Timeline label={t('finance.history')} points={history} until={today} text={(p) => i18n.short(p.cents!)} />{list.next && <p className="hint">{t('finance.historyHint')}</p>}</Panel>}
          <details className="more"><summary>{t('finance.books')}</summary><div className="books">{KINDS.map((k) => { const of = accounts.filter((a) => a.kind === k); return of.length > 0 && <Accounts key={k} kind={k} list={of} />; })}</div></details>
          <Panel title={t('finance.transactions')}>
            {list.pages.some((p) => p.transactions.length) ? <Transactions list={list.pages.flatMap((p) => p.transactions)} /> : <Empty title={t('finance.empty')}><p>{t('finance.emptyHint')}</p></Empty>}
            <More list={list} />
          </Panel>
        </div>
      );
    }}</Loaded>
  );
}
