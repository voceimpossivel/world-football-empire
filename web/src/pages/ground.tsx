import { useState, type ReactNode } from 'react';
import type { Routes } from '../api/v1.gen.ts';
import { useUi } from '../app/context.tsx';
import { useAction, useQuery } from '../app/data.ts';
import { WORLD_REFRESH } from '../app/me.tsx';
import { Button, Confirm, Notice, Panel } from '../ui/kit.tsx';

type Ground = NonNullable<Routes['getAcademy']['response']['ground']>;

/** Um campo visto de cima. Só enfeita: a quantidade está escrita ao lado. */
const Pitch = ({ kind }: { kind: 'ready' | 'work' }) => (
  <svg viewBox="0 0 68 105" data-kind={kind}><rect className="turf" width="68" height="105" rx="2" />{kind === 'ready' && [0, 2, 4].map((n) => <rect key={n} className="mown" y={n * 17.5} width="68" height="17.5" />)}
    <path className="chalk" d="M5 5h58v95H5zM5 52.5h58M18 5v14h32V5M18 100V86h32v14M43 52.5a9 9 0 1 1-18 0 9 9 0 1 1 18 0" /></svg>
);

/** O caixa do clube, para quem pode vê-lo. */
function Cash({ clubId, children }: { clubId: string; children: (cents: string | undefined) => ReactNode }) {
  return children(useQuery('getClubFinance', { params: { clubId }, query: { limit: '1' } }, WORLD_REFRESH).data?.accounts.find((a) => a.code === 'cash')?.balanceCents);
}

/** O centro de treinamento da base: o que se sabe dele, o que é suposto e a obra de mais um campo. Preço, prazo e efeito são do servidor. */
export function GroundPanel({ clubId, ground: g, canInvest, seesCash, reload }: { clubId: string; ground: Ground; canInvest: boolean; seesCash: boolean; reload: () => Promise<void> }) {
  const { i18n, say } = useUi();
  const { t } = i18n;
  const [asked, ask] = useState(false), { busy, error, run, clear } = useAction();
  const pace = (growth: number) => { const n = Math.round((growth - 1) * 10_000) / 100; return n === 0 ? t('ground.same') : t(n > 0 ? 'ground.faster' : 'ground.slower', { n: i18n.number(Math.abs(n)) }); }, close = () => { ask(false); clear(); };
  const next = g.next;
  const confirm = async () => {
    // Preço ou campos podem ter mudado com a tela aberta: a leitura nova entra no próprio diálogo.
    const ok = await run(async (call) => { try { await call('buildPitch', { params: { clubId }, body: { pitches: g.pitches, costCents: next!.costCents } }); } finally { await reload(); } });
    if (ok) { say(t('ground.saved')); close(); }
  };
  const offer = (cash: string | undefined) => {
    const short = cash !== undefined && BigInt(cash) < BigInt(next!.costCents);
    return (
      <div className="ground-next">
        <div><p>{t('ground.next', { price: i18n.money(next!.costCents), days: next!.days, to: pace(next!.growth) })}</p>{cash !== undefined && <p className={short ? 'hint out' : 'hint'}>{t(short ? 'ground.short' : 'ground.cash', { cash: i18n.money(cash) })}</p>}</div>
        {canInvest && <Button disabled={short} onClick={() => ask(true)}>{t('ground.build')}</Button>}
      </div>
    );
  };
  return (
    <Panel title={t('ground.title')}>
      <div className="ground">
        <div className="ground-plan" aria-hidden="true">{Array.from({ length: g.pitches }, (_, i) => <Pitch key={i} kind="ready" />)}{g.work && <Pitch kind="work" />}</div>
        <div className="stack">
          <div><h3>{g.name ?? t('ground.unnamed')}</h3>
            {(g.city || g.openedYear !== null) && <p className="hint">{[g.city, g.openedYear !== null && t('ground.opened', { year: g.openedYear })].filter(Boolean).join(', ')}</p>}</div>
          <dl className="facts"><div><dt>{t('ground.pitches')}</dt><dd>{i18n.number(g.pitches)}</dd></div><div><dt>{t('ground.effect')}</dt><dd>{pace(g.growth)}</dd></div></dl>
          <p className="hint">{t('ground.effectHint')}</p>
          {g.estimated && <p className="hint">{t('ground.estimated')}</p>}
          {g.source && <p className="hint"><a href={g.source} target="_blank" rel="noreferrer">{t('ground.source')}</a></p>}
        </div>
      </div>
      {g.work && <Notice kind="info"><p>{t('ground.work', { day: i18n.day(g.work.readyOn) })}</p></Notice>}
      {!g.work && next === null && <p className="hint">{t('ground.most')}</p>}
      {!g.work && next && (seesCash ? <Cash clubId={clubId}>{offer}</Cash> : offer(undefined))}
      {asked && next && !g.work && <Confirm title={t('ground.ask')} action={t('ground.build')} busy={busy} error={error} onConfirm={() => void confirm()} onClose={close}><p>{t('ground.explain', { price: i18n.price(next.costCents), days: next.days })}</p></Confirm>}
    </Panel>
  );
}
