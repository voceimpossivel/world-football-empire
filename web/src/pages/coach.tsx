import { useState } from 'react';
import type { Routes } from '../api/v1.gen.ts';
import { ASKS, callKey, coachCall, onPitch, scoreOf, type Live } from '../app/broadcast.ts';
import { useUi } from '../app/context.tsx';
import { countEvents, parseDetail } from '../app/game.ts';
import { shirtName } from '../app/identity.ts';
import { LanceMark } from '../ui/lance.tsx';
import { Button } from '../ui/kit.tsx';

type Match = Routes['getMatch']['response'];
type Side = 'home' | 'away';

const NUMBERS = ['shot', 'corner', 'foul', 'yellow_card'] as const;

/**
 * O que pede o treinador agora: o intervalo, com os números até ali, ou um atleta machucado ou expulso do time dele.
 * O jogo não para: o cartão fica até a pessoa seguir, e as decisões abrem as mesmas ordens da barra.
 */
export function CoachCall({ match, live, mine, open }: { match: Match; live: Live; mine: readonly Side[]; open: (sheet: 'swap' | 'tactics') => void }) {
  const { i18n: { t, ...i18n } } = useUi();
  const [done, setDone] = useState<ReadonlySet<string>>(new Set());
  const events = live.events, event = coachCall(events, live.tick, mine, done);
  if (!event) return null;
  const close = () => setDone(new Set([...done, callKey(event)]));
  const decide = (sheet: 'swap' | 'tactics') => { close(); open(sheet); };
  const name = (side: Side, i: number) => shirtName(match[side].lineup.find((p) => p.rosterIndex === i)?.name ?? String(i), 18);
  const pause = event.side === null;
  const before = events.filter((e) => e.tick <= event.tick), score = scoreOf(before), numbers = countEvents(before);
  // Amarelos de quem olha, ainda em campo: é quem pode deixar o time com um a menos.
  const booked = mine.flatMap((s) => {
    const { playing } = onPitch(before, s, match[s].lineup.map((p) => p.rosterIndex));
    return before.filter((e) => e.type === 'yellow_card' && e.side === s).map((e) => parseDetail(e.detail)('player')).filter((i): i is number => i !== null && playing.includes(i)).map((i) => name(s, i));
  });
  const player = pause ? null : parseDetail(event.detail)('player');
  return (
    <section className="coach-call" data-kind={event.type} role="status" aria-label={t(pause ? 'coach.break' : 'coach.attention')}>
      <h2>{!pause && <LanceMark type={event.type} />}{pause ? t('coach.break') : `${i18n.code('event', event.type)}${player === null ? '' : `: ${name(event.side!, player)}`}`}</h2>
      {pause ? (
        <>
          <table>
            <thead><tr><th scope="col">{match.home.shortName}</th><th className="num">{score.home}–{score.away}</th><th scope="col">{match.away.shortName}</th></tr></thead>
            <tbody>{NUMBERS.map((type) => { const r = numbers.find((n) => n.type === type); return <tr key={type}><td className="num">{r?.home ?? 0}</td><th scope="row">{t(`match.count.${type}`)}</th><td className="num">{r?.away ?? 0}</td></tr>; })}</tbody>
          </table>
          {booked.length > 0 && <p className="hint">{t('coach.booked', { names: booked.join(', ') })}</p>}
        </>
      ) : <p className="hint">{t(`coach.${event.type as (typeof ASKS)[number]}`)}</p>}
      <div className="acts">
        {event.type !== 'red_card' && <Button kind="primary" onClick={() => decide('swap')}>{t('live.bar.swap')}</Button>}
        <Button kind={event.type === 'red_card' ? 'primary' : 'plain'} onClick={() => decide('tactics')}>{t('live.bar.tactics')}</Button>
        <Button onClick={close}>{t('coach.go')}</Button>
      </div>
    </section>
  );
}
