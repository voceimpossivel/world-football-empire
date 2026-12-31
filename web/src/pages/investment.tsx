import { useState } from 'react';
import type { Routes } from '../api/v1.gen.ts';
import { useUi } from '../app/context.tsx';
import { useAction } from '../app/data.ts';
import { Confirm, Notice, Panel } from '../ui/kit.tsx';

type Investment = Routes['getAcademy']['response']['investment'];
type Option = Investment['options'][number];

/** Quanto o clube gasta com a base por mês e o que cada nível muda. Custo e efeito são do servidor. */
export function InvestmentPanel({ clubId, investment: d, canInvest, reload }: { clubId: string; investment: Investment; canInvest: boolean; reload: () => Promise<void> }) {
  const { i18n, say } = useUi();
  const { t } = i18n;
  const [asked, ask] = useState<Option | null>(null), { busy, error, run, clear } = useAction();
  const set = d.next?.level ?? d.level, close = () => { ask(null); clear(); };
  // O custo pode ter mudado com a tela aberta: o diálogo mostra sempre o da última leitura.
  const chosen = asked && d.options.find((o) => o.level === asked.level)!;
  const confirm = async () => {
    const ok = await run(async (call) => {
      try { await call('putAcademyInvestment', { params: { clubId }, body: { level: chosen!.level, costCentsMonth: chosen!.costCentsMonth } }); } finally { await reload(); }
    });
    if (ok) { say(t('invest.saved')); close(); }
  };
  return (
    <Panel title={t('invest.title')}>
      <p className="hint">{t('invest.hint')}</p>
      <p className="hint">{t('invest.columns')}</p>
      {d.next && <Notice kind="info"><p>{t('invest.next', { name: i18n.code('invest.level', String(d.next.level)), day: i18n.day(d.next.startsOn) })}</p></Notice>}
      {!canInvest && <Notice kind="info"><p>{t('invest.readOnly')}</p></Notice>}
      <ul className="levels">{d.options.map((o) => (
        <li key={o.level} data-on={o.level === set || undefined}>
          <div className="levels-name"><span className="levels-steps" aria-hidden="true">{d.options.map((x) => <i key={x.level} data-fill={x.level <= o.level || undefined} />)}</span><h3>{i18n.code('invest.level', String(o.level))}</h3>{o.level === d.level && <span className="hint">{t('invest.now')}</span>}</div>
          <p><strong>{i18n.money(o.costCentsMonth)}</strong> <span className="hint">{t('invest.month')}</span></p>
          <dl><div><dt>{t('invest.growth')}</dt><dd>{i18n.signed(Math.round((o.growth - 1) * 100))}%</dd></div><div><dt>{t('invest.intake')}</dt><dd>{i18n.signed(o.intake)}</dd></div><div><dt>{t('invest.error')}</dt><dd>±{i18n.number(o.scoutError)}</dd></div></dl>
          {canInvest && o.level !== set && <button type="button" className="btn plain" aria-label={`${t('invest.choose')}: ${i18n.code('invest.level', String(o.level))}`} onClick={() => ask(o)}>{t('invest.choose')}</button>}
        </li>
      ))}</ul>
      {chosen && <Confirm title={t('invest.ask', { name: i18n.code('invest.level', String(chosen.level)) })} action={t('invest.confirm')} busy={busy} error={error} onConfirm={() => void confirm()} onClose={close}><p>{t('invest.explain', { value: i18n.price(chosen.costCentsMonth) })}</p></Confirm>}
    </Panel>
  );
}
