import type { Routes } from '../api/v1.gen.ts';
import { Link, useUi } from '../app/context.tsx';
import { href } from '../app/paths.ts';
import { usePages } from '../app/data.ts';
import { cashHistory, monthlyCash, natural, sum } from '../app/game.ts';
import { WORLD_REFRESH } from '../app/me.tsx';
import { Timeline } from '../ui/timeline.tsx';
import { HealthPanel } from './health.tsx';
import { Bar, Empty, Loaded, More, Panel, TableWrap } from '../ui/kit.tsx';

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
    <Panel title={t(`finance.kind.${kind}`)} aside={<p className="strong num">{i18n.money(sum(rows.map((r) => r.cents)))}</p>}>
      <TableWrap><table>
        <thead className="sr"><tr><th scope="col">{t('finance.account')}</th><th scope="col">{t('finance.amount')}</th></tr></thead>
        <tbody>{(moved.length ? moved : rows).map((r) => <tr key={r.code}><th scope="row">{i18n.code('account.code', r.code)}{rows.length > 1 && BigInt(r.cents) > 0n && <Bar value={Number((BigInt(r.cents) * 1000n) / top) / 10} />}</th><td className="num">{i18n.money(r.cents)}</td></tr>)}</tbody>
      </table></TableWrap>
      {still.length > 0 && <p className="hint">{t('finance.still', { list: still.map((r) => i18n.code('account.code', r.code)).join(', ') })}</p>}
    </Panel>
  );
}

/** O que a pessoa pode fazer com o dinheiro hoje, com o caminho para cada tela. */
function Decide({ clubId, health: h }: { clubId: string; health: Finance['health'] }) {
  const { i18n: { t, money } } = useUi();
  const room = BigInt(h.sustainableWagesCentsMonth) - BigInt(h.wagesCentsMonth);
  return (
    <Panel title={t('finance.decide')}>
      <p className="strong">{t(room < 0n ? 'finance.over' : 'finance.room', { value: money(String(room < 0n ? -room : room)) })}</p>
      <div className="actions">
        <Link className="btn" to={href.club(clubId, 'contracts')}>{t(room < 0n ? 'finance.cut' : 'finance.wages')}</Link>
        <Link className="btn" to={href.club(clubId, 'stadium')}>{t('finance.tickets')}</Link>
        <Link className="btn" to={href.club(clubId, 'transfers')}>{t('finance.sell')}</Link>
      </div>
    </Panel>
  );
}

function Transactions({ list }: { list: Finance['transactions'] }) {
  const { i18n } = useUi();
  const { t } = i18n;
  return (
    <TableWrap><table className="stacked moves" role="table">
      <thead role="rowgroup"><tr role="row"><th scope="col">{t('fixtures.day')}</th><th scope="col">{t('finance.description')}</th><th scope="col" className="num">{t('finance.cashEffect')}</th></tr></thead>
      <tbody role="rowgroup">{list.map((x) => {
        const cash = sum(x.entries.filter((e) => e.account === 'cash').map((e) => e.cents));
        return (
          <tr key={x.id} role="row">
            <td className="day" role="cell">{i18n.day(x.worldDay)}</td>
            <th scope="row" role="rowheader"><details><summary>{i18n.locale === 'pt-BR' ? x.description : i18n.code('transaction', x.code)}</summary>{i18n.locale !== 'pt-BR' && <p className="hint" lang="pt-BR">{x.description}</p>}<ul className="entries">{x.entries.map((e, i) => <li key={i}><span>{i18n.code('account.code', e.account)}</span><span className="num">{t(e.cents.startsWith('-') ? 'finance.credit' : 'finance.debit', { value: i18n.money(e.cents.replace('-', '')) })}</span></li>)}</ul></details></th>
            <td className="num" role="cell">{cash === '0' ? '–' : `${cash.startsWith('-') ? '' : '+'}${i18n.money(cash)}`}</td>
          </tr>
        );
      })}</tbody>
    </table></TableWrap>
  );
}

/** Os números que decidem tudo: o que há em caixa, o que se deve, e quanto da folha possível já está tomada. */
function Summary({ cash, accounts, health: h }: { cash: Account | undefined; accounts: Account[]; health: Finance['health'] }) {
  const { i18n } = useUi();
  const { t } = i18n;
  const total = (kind: 'revenue' | 'expense' | 'liability') => BigInt(sum(accounts.filter((a) => a.kind === kind).map((a) => natural(kind, a.balanceCents))));
  // Só o que o clube deve de fato, pelo nome.
  const owed = accounts.filter((a) => a.kind === 'liability' && BigInt(a.balanceCents) !== 0n).map((a) => i18n.code('account.code', a.code));
  const result = total('revenue') - total('expense'), limit = BigInt(h.sustainableWagesCentsMonth), used = limit > 0n ? Number(BigInt(h.wagesCentsMonth) * 1000n / limit) / 1000 : null;
  return (
    <dl className="pulse sums">
      {cash && <div className="figure"><dt>{t('finance.cash')}</dt><dd><strong>{i18n.money(cash.balanceCents)}</strong></dd><dd className="hint" data-is={h.status}>{t(`dash.health.${h.status}`)}</dd></div>}
      <div><dt>{t('finance.result')}</dt><dd>{result > 0n && '+'}{i18n.money(String(result))}</dd><dd className="hint">{t('finance.resultHint')}</dd></div>
      <div><dt>{t('finance.kind.liability')}</dt><dd>{i18n.money(String(total('liability')))}</dd><dd className="hint">{owed.length ? owed.join(', ') : t('finance.noDebt')}</dd></div>
      {used !== null && <div data-over={used > 1 || undefined}><dt>{t('finance.payroll')}</dt><dd>{i18n.percent(used)}<Bar value={Math.min(100, used * 100)} /></dd><dd className="hint">{t('finance.payrollHint')}</dd></div>}
    </dl>
  );
}

/** A conta do mês, no alto: quanto entra, quanto sai, o que sobra e por quanto tempo o caixa aguenta nesse ritmo. */
function Month({ cash, list, today, health: h }: { cash: string; list: Finance['transactions']; today: string; health: Finance['health'] }) {
  const { i18n: { t, money, day } } = useUi();
  const m = monthlyCash(list, today);
  if (!m) return <Panel title={t('finance.month')}><p className="hint">{t('finance.monthShort')}</p></Panel>;
  const net = m.in - m.out, months = net < 0n ? BigInt(cash) / -net : null;
  // Um veredito só, que junta o mês com a regra de folha do servidor: senão a tela diz que sobra e, logo abaixo, que a folha não cabe.
  const regular = net - m.once, over = BigInt(h.wagesCentsMonth) - BigInt(h.sustainableWagesCentsMonth);
  const verdict = h.status !== 'normal' ? t('finance.verdict.debt')
    : months !== null ? `${t('finance.verdict.bad', { value: money(String(-net)) })} ${months < 1n ? t('finance.runwayNow') : t('finance.runway', { n: Number(months) })}`
      : over > 0n ? t(regular < 0n ? 'finance.verdict.wagesLucky' : 'finance.verdict.wages', { value: money(String(over)) })
        : regular < 0n ? t('finance.verdict.lucky', { value: money(String(-regular)) }) : t('finance.verdict.ok');
  // O que já está contratado até o fim do ano: a folha de hoje pelos dias que faltam. Receita não entra, porque pode parar com o calendário.
  const end = `${today.slice(0, 4)}-12-31`, left = BigInt(Math.round((Date.parse(end) - Date.parse(today)) / 86_400_000));
  const due = BigInt(h.wagesCentsMonth) * left * 12n / 365n, gap = due - BigInt(cash);
  return (
    <Panel title={t('finance.month')}>
      <dl className="month-sums">
        <div><dt>{t('finance.monthIn')}</dt><dd>{money(String(m.in))}</dd></div>
        <div><dt>{t('finance.monthOut')}</dt><dd>{money(String(m.out))}</dd></div>
        <div data-over={net < 0n || undefined}><dt>{t(net < 0n ? 'finance.monthShortfall' : 'finance.monthLeft')}</dt><dd>{money(String(net < 0n ? -net : net))}</dd></div>
      </dl>
      <p className="strong">{verdict}</p>
      {due > 0n && <p data-short={gap > 0n || undefined}>{t(gap > 0n ? 'finance.yearShort' : 'finance.yearCovered', { day: day(end), due: money(String(due)), gap: money(String(gap > 0n ? gap : -gap)) })}</p>}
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
          <Summary cash={cash} accounts={accounts} health={health} />
          <p className="hint">{t('finance.unit')}</p>
          <Decide clubId={clubId} health={health} />
          <HealthPanel health={health} />
          {history.length > 1 && <Panel title={t('finance.history')}><Timeline label={t('finance.history')} points={history} until={today} text={(p) => i18n.money(p.cents!)} />{list.next && <p className="hint">{t('finance.historyHint')}</p>}</Panel>}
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
