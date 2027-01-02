import { useState, type FormEvent } from 'react';
import type { Call } from '../api/client.ts';
import type { Routes } from '../api/v1.gen.ts';
import { useUi } from '../app/context.tsx';
import { useAction } from '../app/data.ts';
import { centsOf } from '../app/game.ts';
import { Button, Dialog, Failure, Notice, Select } from '../ui/kit.tsx';
import { MoneyField, SEASONS, whole } from './transfers.tsx';
import { PayrollAfter } from '../ui/payroll-after.tsx';

type Full = Routes['renewContract']['response'];
/** O que as propostas a um atleta têm em comum: renovação, contratação de livre e pré-contrato. */
export type Answer = Pick<Full, 'outcome' | 'asks' | 'offersLeft' | 'contractEndsOn'> & { reason: Full['reason'] | 'synthetic_pitch'; reasons?: Full['reasons']; levers?: Full['levers'] };
export interface Terms { wageCentsMonth: string; seasons: number }

/** Proposta direta ao atleta, sem outro clube no meio. Ele responde na hora, e uma recusa diz o que assinaria hoje. */
export function Deal({ title, wage: first, seasons: from, offersLeft, seasonsHint, submitLabel, payroll, send, extra, opening, onClose, onSigned, sell }: { /** Pôr o atleta à venda, quando a recusa é de ambição sem alavanca. */ sell?: () => void; title: string; wage: string; seasons: number; seasonsHint?: string; submitLabel?: string; payroll?: { clubId: string; replaces?: string }; offersLeft: number | null; send: (call: Call, terms: Terms) => Promise<Answer>; extra?: React.ReactNode; /** Frase sobre o que ele pede hoje: sai depois de uma recusa, que passa a dizer o que vale. */ opening?: React.ReactNode; onClose: () => void; onSigned: (a: Answer) => void }) {
  const { i18n } = useUi();
  const { t } = i18n;
  const [wage, setWage] = useState(whole(first));
  // Salário atual ou pedido pelo atleta pode ter centavos: campo não mexido vale o valor exato.
  const [exact, setExact] = useState(first);
  const [seasons, setSeasons] = useState(String(from) as (typeof SEASONS)[number]);
  const [answer, setAnswer] = useState<Answer | null>(null);
  const { busy, error, run } = useAction();
  const wageCentsMonth = wage === whole(exact) ? exact : centsOf(wage), left = answer?.offersLeft ?? offersLeft;
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!wageCentsMonth) return;
    let got: Answer | null = null;
    if (!(await run(async (call) => { got = await send(call, { wageCentsMonth, seasons: Number(seasons) }); }))) return;
    const a = got! as Answer;
    if (a.outcome === 'accepted') onSigned(a); else setAnswer(a);
  };
  return (
    <Dialog title={title} onClose={onClose}>
      <form className="stack" onSubmit={(e) => void submit(e)}>
        {answer && <Notice kind="info">
          {answer.reasons?.length ? <>
            {/* A causa é dita uma vez: na linha da recusa, ou só o prazo do prestígio quando é ambição sem alavanca. */}
            <p>{t('deal.refused', { reason: answer.reason ? i18n.code('deal.reason', answer.reason) : '–' })}{answer.reasons[0] === 'ambition' && !answer.levers?.includes('place_promise') ? <> {t('deal.why.ambitionOut')}</> : null}</p>
            {answer.asks && <p>{t('deal.asks', { wage: i18n.compact(Number(answer.asks.wageCentsMonth) / 100), day: i18n.day(answer.asks.contractEndsOn) })}</p>}
            {!answer.asks && <p>{t('deal.noAsks')}</p>}
            {answer.asks && answer.levers && answer.levers.length > 0 && <div className="actions levers">{answer.levers.map((l) => <Button key={l} onClick={() => { setExact(answer.asks!.wageCentsMonth); setWage(whole(answer.asks!.wageCentsMonth)); setSeasons(String(answer.asks!.seasons) as typeof seasons); }}>{t((`deal.lever.${l}`) as 'deal.lever.wage')}</Button>)}</div>}
            {sell && answer.reasons[0] === 'ambition' && !answer.levers?.includes('place_promise') && <Button onClick={sell}>{t('deal.sellNow')}</Button>}
          </> : <>
          <p>{t('deal.refused', { reason: answer.reason ? i18n.code('deal.reason', answer.reason) : '–' })} {answer.asks ? t('deal.asks', { wage: i18n.price(answer.asks.wageCentsMonth), day: i18n.day(answer.asks.contractEndsOn) }) : t('deal.noAsks')}</p>
          {answer.asks && <Button onClick={() => { setExact(answer.asks!.wageCentsMonth); setWage(whole(answer.asks!.wageCentsMonth)); setSeasons(String(answer.asks!.seasons) as typeof seasons); }}>{t('deal.useAsks')}</Button>}
          </>}
        </Notice>}
        <MoneyField label={t('transfers.wage')} value={wage} onChange={setWage} />
        <Select label={t('transfers.seasons')} hint={seasonsHint ?? t('transfers.seasonsHint')} value={seasons} options={SEASONS.map((n) => [n, n] as const)} onChange={setSeasons} />
        {extra}
        {!answer && opening}
        {payroll && <PayrollAfter clubId={payroll.clubId} oldWage={payroll.replaces ?? '0'} newWage={wageCentsMonth} refused={!!answer && !!answer.asks && BigInt(wageCentsMonth || '0') < BigInt(answer.asks.wageCentsMonth)} />}
        {left !== null && <p className="hint">{t('deal.left', { n: left })}</p>}
        <Failure error={error} />
        <div className="actions"><Button type="submit" kind="primary" busy={busy} disabled={!wageCentsMonth || left === 0}>{submitLabel ?? t('transfers.send')}</Button><Button onClick={onClose}>{t('app.cancel')}</Button></div>
      </form>
    </Dialog>
  );
}
