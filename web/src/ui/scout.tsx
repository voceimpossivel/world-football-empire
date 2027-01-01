import type { Routes } from '../api/v1.gen.ts';
import { useUi } from '../app/context.tsx';
import { useAction } from '../app/data.ts';
import { useMe } from '../app/me.tsx';
import { Button, Notice, Panel, useErrorText } from './kit.tsx';

type Watch = NonNullable<Routes['getPlayer']['response']['watch']>;

/** Observação de um atleta de base de outro clube: pede o relatório, mostra a faixa e quando chega. */
export function Scout({ playerId, universeId, watch, reload }: { playerId: string; universeId: string; watch: Watch; reload: () => Promise<void> }) {
  const { i18n } = useUi();
  const { t } = i18n;
  const errorText = useErrorText();
  const mine = useMe().clubs.find((c) => c.universeId === universeId);
  const act = useAction();
  const watching = watch.watchingUntil !== null;
  const blocked = watch.blocked;
  const ask = async () => {
    if (!mine) return;
    const ok = await act.run((call) => call('watchPotential', { params: { clubId: mine.id, playerId }, body: { costCents: watch.costCents } }));
    if (ok) await reload();
  };
  return (
    <Panel title={t('scout.title')}>
      <p className="hint">{t('scout.hint')}</p>
      {watching ? (
        <p><strong>{t('scout.watching', { day: i18n.day(watch.watchingUntil!) })}</strong></p>
      ) : (
        <>
          <p className="hint">{t('scout.cost', { value: i18n.money(watch.costCents), days: watch.periodDays })}</p>
          {blocked && <p className="hint">{t(`scout.blocked.${blocked}`)}</p>}
          <Button kind="primary" disabled={!mine || blocked !== null || act.busy} onClick={() => void ask()}>{t('scout.ask')}</Button>
        </>
      )}
      {act.error !== null && act.error !== undefined && <Notice kind="error">{errorText(act.error)}</Notice>}
      {watch.low !== null && watch.high !== null && (
        <p className="num">{t('scout.range', { low: watch.low, high: watch.high, initialLow: watch.initialLow ?? watch.low, initialHigh: watch.initialHigh ?? watch.high })}</p>
      )}
      {watch.narrowsBy !== null && watch.narrowsBy > 0 && <p className="hint">{t('scout.narrows', { n: watch.narrowsBy })}</p>}
      {watch.lastReportOn && <p className="hint">{t('scout.lastReport', { day: i18n.day(watch.lastReportOn) })}</p>}
      {watch.attributes && (
        <dl className="scout-attrs" aria-label={t('scout.attributes')}>
          {watch.attributes.map((x) => <div key={x.attribute}><dt>{t(`attribute.${x.attribute}`)}</dt><dd className="num">{x.low} a {x.high}</dd></div>)}
        </dl>
      )}
    </Panel>
  );
}
