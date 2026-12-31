import { useState } from 'react';
import type { Routes } from '../api/v1.gen.ts';
import { useUi } from '../app/context.tsx';
import { useAction, useQuery } from '../app/data.ts';
import { addDays } from '../app/game.ts';
import { WORLD_REFRESH } from '../app/me.tsx';
import { Button, Confirm, Loaded, Notice, Panel } from '../ui/kit.tsx';
import '../ui/academy.css';

type Crew = Routes['getCrew']['response'];
type Job = Crew['jobs'][number];
type Hired = Job['terms'][number];
type Candidate = Job['candidates'][number];
const LEVELS = [1, 2, 3, 4, 5];
/** As mesmas contas de academy/condition.ts para um atleta comum: o jogo cansa 35% e cada noite leva 26% do cansaço. */
const nightsToNinety = (extra: number) => Math.ceil(Math.log(10 / 35) / Math.log(1 - (26 + extra) / 100));

/** O que a pessoa muda no jogo. O número vem do servidor e tem um sentido por função. */
function useEffectText(): (job: Job['job'], effect: number) => string {
  const { i18n } = useUi();
  return (job, effect) => i18n.t(`crew.effect.${job}`, { n: job === 'fitness_coach' ? i18n.number(effect) : i18n.percent(job === 'physio' ? effect : effect - 1) });
}

function Level({ n }: { n: number }) {
  const { i18n: { t } } = useUi();
  return <span className="crew-level"><span className="levels-steps" aria-hidden="true">{LEVELS.map((x) => <i key={x} data-fill={x <= n || undefined} />)}</span>{t('crew.level', { n })}</span>;
}

function JobCard({ clubId, today, j, cash, canManage, reload }: { clubId: string; today: string; j: Job; cash: string | undefined; canManage: boolean; reload: () => Promise<void> }) {
  const { i18n, say } = useUi();
  const { t } = i18n;
  const effect = useEffectText(), [doing, set] = useState<{ kind: 'hire'; name: string } | { kind: 'end'; term: Hired } | null>(null), { busy, error, run, clear } = useAction();
  const open = j.terms.some((x) => x.endsOn === null), starts = addDays(j.terms.at(-1)?.endsOn ?? today, 1), name = t(`crew.job.${j.job}`);
  // Com o diálogo aberto, o salário mostrado e enviado é sempre o da última leitura.
  // Para comparar: o que rende mais primeiro, com o mais barato marcado.
  const ranked = [...j.candidates].sort((a, b) => b.level - a.level || Number(a.wageCentsMonth) - Number(b.wageCentsMonth)), cheapest = [...ranked].sort((a, b) => Number(a.wageCentsMonth) - Number(b.wageCentsMonth))[0];
  const chosen: Candidate | undefined = doing?.kind === 'hire' ? j.candidates.find((c) => c.name === doing.name) : undefined;
  const close = () => { set(null); clear(); };
  const send = async () => {
    let said = '';
    const ok = await run(async (call) => {
      try {
        if (doing!.kind === 'end') { const { term } = await call('endCrewMember', { params: { clubId, termId: doing!.term.id } }); said = t('posts.ended', { who: term.name, day: i18n.day(term.endsOn!) }); }
        else { const { term } = await call('hireCrewMember', { params: { clubId }, body: { job: j.job, name: chosen!.name, wageCentsMonth: chosen!.wageCentsMonth } }); said = t('crew.hired', { who: term.name, day: i18n.day(term.startsOn) }); }
      } finally { await reload(); }
    });
    if (ok) { say(said); close(); }
  };
  return (
    <li className="crew-job">
      <h3>{name}</h3>
      <p className="hint">{t(`crew.about.${j.job}`)}</p>
      {!j.terms.length && <p>{t('crew.vacant')}</p>}
      {j.terms.map((x) => (
        <div key={x.id} className="crew-row" data-on>
          <div><strong>{x.name}</strong><Level n={x.level} /><p>{effect(j.job, x.effect)}</p><p className="hint">{x.startsOn > today && `${t('posts.from', { day: i18n.day(x.startsOn) })} `}{x.endsOn && `${t('posts.until', { day: i18n.day(x.endsOn) })} `}{t('posts.wage', { value: i18n.money(x.wageCentsMonth) })}</p></div>
          {canManage && !x.endsOn && <Button aria-label={t('crew.endOne', { who: x.name })} onClick={() => { clear(); set({ kind: 'end', term: x }); }}>{t('posts.end')}</Button>}
        </div>
      ))}
      {!open && (j.candidates.length > 0 ? <details className="more"><summary>{t('crew.candidates', { n: ranked.length })} <span className="hint">{t('crew.range', { from: i18n.money(cheapest!.wageCentsMonth), effect: effect(j.job, ranked[0]!.effect) })}</span></summary>{ranked.map((c) => (
        <div key={c.name} className="crew-row">
          <div><strong>{c.name}</strong>{ranked.length > 1 && (c === ranked[0] || c === cheapest) && <span className="crew-tags">{c === ranked[0] && <em>{t('crew.best')}</em>}{c === cheapest && <em>{t('crew.cheapest')}</em>}</span>}<Level n={c.level} /><p>{effect(j.job, c.effect)}</p><p className="hint">{t('posts.wage', { value: i18n.money(c.wageCentsMonth) })}</p></div>
          {canManage && <Button aria-label={t('crew.hireOne', { who: c.name })} onClick={() => { clear(); set({ kind: 'hire', name: c.name }); }}>{t('crew.hire')}</Button>}
        </div>
      ))}</details> : <p className="hint">{t('crew.nobody')}</p>)}
      {chosen && <Confirm title={t('crew.hireTitle', { who: chosen.name })} action={t('crew.hire')} busy={busy} error={error} onConfirm={() => void send()} onClose={close}><p>{name}. {effect(j.job, chosen.effect)}</p>{j.job === 'fitness_coach' && <p>{t('crew.nights', { with: nightsToNinety(chosen.effect), without: nightsToNinety(0) })}</p>}<p>{t('posts.callHint', { day: i18n.day(starts), value: i18n.price(chosen.wageCentsMonth) })}</p><p>{t('crew.year', { value: i18n.money(String(BigInt(chosen.wageCentsMonth) * 12n)) })}{cash && BigInt(cash) > 0n && ` ${t('crew.ofCash', { share: i18n.percent(Number(BigInt(chosen.wageCentsMonth) * 12_000n / BigInt(cash)) / 1000) })}`}</p></Confirm>}
      {doing?.kind === 'hire' && !chosen && <Confirm title={t('crew.hireTitle', { who: doing.name })} action={t('app.close')} busy={false} error={error} onConfirm={close} onClose={close}><p>{t('error.candidate_gone')}</p></Confirm>}
      {doing?.kind === 'end' && <Confirm danger title={t('crew.endTitle', { who: doing.term.name })} action={t('posts.end')} busy={busy} error={error} onConfirm={() => void send()} onClose={close}><p>{t('crew.endHint')}</p></Confirm>}
    </li>
  );
}

/** Quem cuida do corpo e da evolução dos atletas. São pessoas inventadas, contratadas por mês, e valem para o clube todo. */
export function CrewPanel({ clubId, today }: { clubId: string; today: string }) {
  const { i18n: { t } } = useUi();
  const query = useQuery('getCrew', { params: { clubId } }, WORLD_REFRESH);
  // Quem não pode ver as finanças fica sem a comparação com o caixa.
  const cash = useQuery('getClubFinance', { params: { clubId }, query: { limit: '1' } }, WORLD_REFRESH).data?.accounts.find((a) => a.code === 'cash')?.balanceCents;
  return (
    <Panel title={t('crew.title')}>
      <p className="hint">{t('crew.hint')}</p>
      <Loaded query={query}>{(d) => (
        <>
          {!d.canManage && <Notice kind="info"><p>{t('crew.readOnly')}</p></Notice>}
          <ul className="crew">{d.jobs.map((j) => <JobCard key={j.job} clubId={clubId} today={today} j={j} cash={cash} canManage={d.canManage} reload={query.reload} />)}</ul>
        </>
      )}</Loaded>
    </Panel>
  );
}
