import type { Routes } from '../api/v1.gen.ts';
import { ASKS, SPENT, legs, onPitch, scoreOf, type Live } from '../app/broadcast.ts';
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
/** event nulo: o aviso é de atletas sem fôlego. */
export function CoachCall({ match, events, stats, event, mine, stopped, hold, go, close, open }: { match: Match; events: Live['events']; stats: Live['stats']; event: Live['events'][number] | null; mine: readonly Side[]; /** O relógio está parado à espera de quem decide. */ stopped: boolean; hold?: number | undefined; go: () => void; close: () => void; open: (sheet: 'swap' | 'tactics') => void }) {
  const { i18n: { t, ...i18n } } = useUi();
  const decide = (sheet: 'swap' | 'tactics') => { close(); open(sheet); };
  const name = (side: Side, i: number) => shirtName(match[side].lineup.find((p) => p.rosterIndex === i)?.name ?? String(i), 18);
  const pause = event !== null && event.side === null;
  const tired = legs(stats, events, mine, (s) => match[s].lineup.map((p) => p.rosterIndex));
  const listed = (list: typeof tired) => list.map((p) => `${name(p.side, p.player)} ${p.energy}%`).join(', ');
  const held = stats ? stats.possession[0]! + stats.possession[1]! : 0, share = held ? Math.round((100 * stats!.possession[0]!) / held) : null;
  const before = events.filter((e) => !event || e.tick <= event.tick), score = scoreOf(before), numbers = countEvents(before);
  // Amarelos de quem olha, ainda em campo: é quem pode deixar o time com um a menos.
  const booked = mine.flatMap((s) => {
    const { playing } = onPitch(before, s, match[s].lineup.map((p) => p.rosterIndex));
    return before.filter((e) => e.type === 'yellow_card' && e.side === s).map((e) => parseDetail(e.detail)('player')).filter((i): i is number => i !== null && playing.includes(i)).map((i) => name(s, i));
  });
  const player = !event || pause ? null : parseDetail(event.detail)('player');
  const kind = event?.type ?? 'tired';
  return (
    <section className="coach-call" data-kind={kind} role="status" aria-label={t(pause ? 'coach.break' : 'coach.attention')}>
      <h2>{event && !pause && <LanceMark type={event.type} />}{pause ? t('coach.break') : !event ? t('coach.tired') : `${i18n.code('event', event.type)}${player === null ? '' : `: ${name(event.side!, player)}`}`}</h2>
      {pause ? (
        <>
          <table>
            <thead><tr><th scope="col">{match.home.name}</th><th className="num">{score.home}–{score.away}</th><th scope="col">{match.away.name}</th></tr></thead>
            <tbody>{share !== null && <tr><td className="num">{share}%</td><th scope="row">{t('coach.possession')}</th><td className="num">{100 - share}%</td></tr>}{NUMBERS.map((type) => { const r = numbers.find((n) => n.type === type); return <tr key={type}><td className="num">{r?.home ?? 0}</td><th scope="row">{t(`match.count.${type}`)}</th><td className="num">{r?.away ?? 0}</td></tr>; })}</tbody>
          </table>
          {stopped && <p className="hint">{t('coach.stopped')}</p>}
          {hold ? <p className="hint">{t('coach.held', { seconds: hold })}</p> : null}
          {tired[0] && tired[0].energy < 100 && <p className="hint">{t('coach.legs', { names: listed(tired.filter((p) => p.energy < 100).slice(0, 3)) })}</p>}
          {booked.length > 0 && <p className="hint">{t('coach.booked', { names: booked.join(', ') })}</p>}
        </>
      ) : <p className="hint">{event ? t(`coach.${event.type as (typeof ASKS)[number]}`) : listed(tired.filter((p) => p.energy < SPENT))}</p>}
      <div className="acts">
        {kind !== 'red_card' && <Button kind="primary" onClick={() => decide('swap')}>{t('live.bar.swap')}</Button>}
        <Button kind={kind === 'red_card' ? 'primary' : 'plain'} onClick={() => decide('tactics')}>{t('live.bar.tactics')}</Button>
        <Button onClick={go}>{t('coach.go')}</Button>
      </div>
    </section>
  );
}
