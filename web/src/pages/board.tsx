import { useState } from 'react';
import type { Routes } from '../api/v1.gen.ts';
import { Link, useUi } from '../app/context.tsx';
import { useAction, useQuery } from '../app/data.ts';
import { useMe, WORLD_REFRESH } from '../app/me.tsx';
import { href } from '../app/paths.ts';
import { Button, Confirm, Failure, Notice, Panel } from '../ui/kit.tsx';

type Board = Routes['getClubBoard']['response'];
type Offer = Routes['getMyCareer']['response']['offers'][number];

/** A mesma régua do servidor, em palavras. */
const mood = (confidence: number): 'happy' | 'ok' | 'worried' | 'angry' => (confidence >= 75 ? 'happy' : confidence >= 45 ? 'ok' : confidence >= 30 ? 'worried' : 'angry');

const signed = (n: number): string => (n > 0 ? `+${n}` : `${n}`);

/** A meta da temporada, quanto a diretoria confia e o que ela disse nas últimas reuniões. */
export function BoardPanel({ clubId }: { clubId: string }) {
  const { i18n } = useUi();
  const { t } = i18n;
  const d: Board | undefined = useQuery('getClubBoard', { params: { clubId } }, WORLD_REFRESH).data;
  if (!d?.standing) return null;
  const s = d.standing;
  return (
    <Panel title={t('board.title')}>
      {d.verdict !== 'ok' && d.verdict !== 'dismissed' && <Notice kind={d.verdict === 'ultimatum' && d.canLose ? 'error' : 'info'}><p>{t(d.canLose ? `board.verdict.${d.verdict}` : 'board.verdict.watch')}</p>{d.reviews[0] && <p className="hint">{t('board.lastMeeting', { day: i18n.day(d.reviews[0].day), confidence: d.reviews[0].confidence })}</p>}</Notice>}
      <p><strong>{t(`board.goal.${s.goal}`)}</strong> <span className="hint">{t('board.target', { n: s.target, competition: s.competition })}</span></p>
      <p>{s.position === null ? t('board.notStarted') : t('board.position', { n: s.position, total: s.teams })}</p>
      <p><label>{t('board.confidence')} <meter min={0} max={100} low={30} high={74} optimum={100} value={s.confidence} /></label> {s.confidence}% <span className="hint">{t(`board.mood.${mood(s.confidence)}`)}</span></p>
      {s.played === 0 ? <p className="hint">{t('board.noGames')}</p> : <p className="hint">{t('board.why', { table: signed(s.parts.table), form: signed(s.parts.form), money: signed(s.parts.money) })}</p>}
      <p className="hint">{t(d.canLose ? 'board.rule' : 'board.ruleWatch')}</p>
      {d.reviews.length > 0 && <details><summary>{t('board.reviews')}</summary><ul className="campaigns">{d.reviews.map((r) => (
        <li key={r.day}><strong>{i18n.day(r.day)}</strong> <span className="hint">{r.confidence}%. {t(`board.said.${r.verdict}`)}</span></li>
      ))}</ul></details>}
    </Panel>
  );
}

/** Os convites e os clubes por onde a pessoa já passou. */
export function CareerPanel() {
  const { i18n, say } = useUi();
  const { t } = i18n;
  const { reloadClubs } = useMe();
  const query = useQuery('getMyCareer', {}, WORLD_REFRESH);
  const [asking, ask] = useState<Offer | null>(null);
  const { busy, error, run, clear } = useAction();
  const d = query.data;
  if (!d) return null;
  const [last] = d.spells, sacked = last?.ended === 'dismissed' && !d.spells.some((x) => x.to === null && x.universeId === last.universeId) ? last : null;
  // Quem só tem o clube de agora ainda não tem história para contar.
  if (!d.offers.length && !sacked && d.spells.length < 2) return null;
  const answer = async (o: Offer, accept: boolean) => {
    const ok = await run(async (call) => { try { await call('answerJobOffer', { params: { offerId: o.id }, body: { accept } }); } finally { await Promise.all([query.reload(), reloadClubs()]); } });
    if (ok) { ask(null); if (accept) say(t('claim.done', { club: o.club.name })); }
  };
  return (
    <Panel title={t('career.mine')}>
      {sacked && <Notice kind="info"><p>{t('board.sacked', { club: sacked.club.name, day: i18n.day(sacked.to!) })}</p></Notice>}
      {!asking && <Failure error={error} />}
      {d.offers.map((o) => (
        <div key={o.id}>
          <p>{t(o.reason === 'dismissed' ? 'board.offerAfter' : 'board.offerGood', { club: o.club.name, day: i18n.day(o.expiresOn) })} <Link to={href.club(o.club.id)}>{t('board.offerSee')}</Link></p>
          <div className="actions"><Button kind="primary" aria-label={t('board.acceptOne', { club: o.club.name })} onClick={() => { clear(); ask(o); }}>{t('board.accept')}</Button><Button aria-label={t('board.declineOne', { club: o.club.name })} busy={busy} onClick={() => void answer(o, false)}>{t('board.decline')}</Button></div>
        </div>
      ))}
      {d.spells.length > 0 && <details><summary>{t('career.clubs')}</summary><ul className="campaigns">{d.spells.map((x) => (
        <li key={`${x.universeId}-${x.club.id}-${x.from}`}>
          <Link to={href.club(x.club.id)}>{x.club.name}</Link>
          <span className="hint">{x.to === null ? t('career.since', { day: i18n.day(x.from) }) : `${i18n.day(x.from)} – ${i18n.day(x.to)}, ${t(`career.ended.${x.ended!}`)}`}. {t('career.record', { won: x.won, drawn: x.drawn, lost: x.lost })}</span>
        </li>
      ))}</ul></details>}
      {asking && <Confirm title={t('board.acceptOne', { club: asking.club.name })} action={t('board.accept')} busy={busy} error={error} onConfirm={() => void answer(asking, true)} onClose={() => { ask(null); clear(); }}><p>{t('board.acceptExplain')}</p></Confirm>}
    </Panel>
  );
}
