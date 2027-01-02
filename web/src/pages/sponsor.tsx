import { useState } from 'react';
import type { Routes } from '../api/v1.gen.ts';
import { useUi } from '../app/context.tsx';
import { useAction, useQuery } from '../app/data.ts';
import { WORLD_REFRESH } from '../app/me.tsx';
import { Button, Confirm, Failure, Notice, Panel } from '../ui/kit.tsx';

type Option = Routes['getSponsorship']['response']['options'][number];

/** O contrato de patrocínio da temporada: três ofertas até o começo da liga, ou o que foi assinado. */
export function SponsorPanel({ clubId }: { clubId: string }) {
  const { i18n, say } = useUi();
  const { t } = i18n;
  const query = useQuery('getSponsorship', { params: { clubId } }, WORLD_REFRESH);
  const [asking, ask] = useState<Option | null>(null);
  const { busy, error, run, clear } = useAction();
  const d = query.data;
  if (!d || (!d.open && !d.chosen && !d.last)) return null;
  const terms = (o: { need: number | null; bonusCents: string }): string =>
    o.need === null ? t('sponsor.noBonus') : t(o.need === 1 ? 'sponsor.bonusTitle' : 'sponsor.bonus', { money: i18n.short(o.bonusCents), n: o.need });
  const sign = async () => {
    const ok = await run(async (call) => { try { await call('putSponsorship', { params: { clubId }, body: { plan: asking!.plan } }); } finally { await query.reload(); } });
    if (ok) { say(t('sponsor.signed')); ask(null); }
  };
  return (
    <Panel title={t('sponsor.title')}>
      {d.last && <Notice kind="info"><p>{t(d.last.won ? 'sponsor.won' : 'sponsor.lost', { year: d.last.year, money: i18n.short(d.last.bonusCents) })}</p></Notice>}
      {d.chosen && <p><strong>{t(`sponsor.plan.${d.chosen.plan}`)}</strong> <span className="hint">{terms(d.chosen)}</span></p>}
      {d.open && <>
        <p className="hint">{t(d.canChoose ? 'sponsor.choose' : 'sponsor.wait')}</p>
        <ul className="campaigns">{d.options.map((o) => (
          <li key={o.plan}>
            <strong>{t(`sponsor.plan.${o.plan}`)}</strong> <span className="hint">{t('sponsor.monthly', { money: i18n.short(o.monthlyCents) })} {terms(o)}</span>
            {d.canChoose && <div className="actions"><Button aria-label={t('sponsor.signOne', { plan: t(`sponsor.plan.${o.plan}`) })} onClick={() => { clear(); ask(o); }}>{t('sponsor.sign')}</Button></div>}
          </li>
        ))}</ul>
      </>}
      {!asking && <Failure error={error} />}
      {asking && <Confirm title={t('sponsor.confirm', { plan: t(`sponsor.plan.${asking.plan}`) })} action={t('sponsor.sign')} busy={busy} error={error} onConfirm={() => void sign()} onClose={() => { ask(null); clear(); }}><p>{t('sponsor.confirmText')}</p></Confirm>}
    </Panel>
  );
}
