import { useState } from 'react';
import type { Routes } from '../api/v1.gen.ts';
import { useUi } from '../app/context.tsx';
import { useAction } from '../app/data.ts';
import { Button, Confirm, Notice, Panel } from '../ui/kit.tsx';

type Ground = NonNullable<Routes['getAcademy']['response']['ground']>;

/** Um campo visto de cima. Só enfeita: a quantidade está escrita ao lado. */
const Pitch = ({ kind }: { kind: 'ready' | 'work' }) => (
  <svg viewBox="0 0 68 105" data-kind={kind}><rect className="turf" width="68" height="105" rx="2" />{kind === 'ready' && [0, 2, 4].map((n) => <rect key={n} className="mown" y={n * 17.5} width="68" height="17.5" />)}
    <path className="chalk" d="M5 5h58v95H5zM5 52.5h58M18 5v14h32V5M18 100V86h32v14M43 52.5a9 9 0 1 1-18 0 9 9 0 1 1 18 0" /></svg>
);

/** O centro de treinamento da base: o que se sabe dele, o que é suposto e a obra de mais um campo. Preço, prazo e efeito são do servidor. */
export function GroundPanel({ clubId, ground: g, canInvest, reload }: { clubId: string; ground: Ground; canInvest: boolean; reload: () => Promise<void> }) {
  const { i18n, say } = useUi();
  const { t } = i18n;
  const [asked, ask] = useState(false), { busy, error, run, clear } = useAction();
  const effect = (growth: number) => `${i18n.signed(Math.round((growth - 1) * 1000) / 10)}%`, close = () => { ask(false); clear(); };
  const next = g.next;
  const confirm = async () => {
    // Preço ou campos podem ter mudado com a tela aberta: a leitura nova entra no próprio diálogo.
    const ok = await run(async (call) => { try { await call('buildPitch', { params: { clubId }, body: { pitches: g.pitches, costCents: next!.costCents } }); } finally { await reload(); } });
    if (ok) { say(t('ground.saved')); close(); }
  };
  return (
    <Panel title={t('ground.title')}>
      <div className="ground">
        <div className="ground-plan" aria-hidden="true">{Array.from({ length: g.pitches }, (_, i) => <Pitch key={i} kind="ready" />)}{g.work && <Pitch kind="work" />}</div>
        <div className="stack">
          <div><h3>{g.name ?? t('ground.unnamed')}</h3>
            {(g.city || g.openedYear !== null) && <p className="hint">{[g.city, g.openedYear !== null && t('ground.opened', { year: g.openedYear })].filter(Boolean).join(', ')}</p>}</div>
          <dl className="facts"><div><dt>{t('ground.pitches')}</dt><dd>{i18n.number(g.pitches)}</dd></div><div><dt>{t('ground.effect')}</dt><dd>{effect(g.growth)}</dd></div></dl>
          {g.estimated && <p className="hint">{t('ground.estimated')}</p>}
          {g.source && <p className="hint"><a href={g.source} target="_blank" rel="noreferrer">{t('ground.source')}</a></p>}
        </div>
      </div>
      {g.work && <Notice kind="info"><p>{t('ground.work', { day: i18n.day(g.work.readyOn) })}</p></Notice>}
      {!g.work && next === null && <p className="hint">{t('ground.most')}</p>}
      {!g.work && next && <div className="ground-next"><p>{t('ground.next', { price: i18n.money(next.costCents), days: next.days, from: effect(g.growth), to: effect(next.growth) })}</p>{canInvest && <Button onClick={() => ask(true)}>{t('ground.build')}</Button>}</div>}
      {asked && next && !g.work && <Confirm title={t('ground.ask')} action={t('ground.build')} busy={busy} error={error} onConfirm={() => void confirm()} onClose={close}><p>{t('ground.explain', { price: i18n.price(next.costCents), days: next.days })}</p></Confirm>}
    </Panel>
  );
}
