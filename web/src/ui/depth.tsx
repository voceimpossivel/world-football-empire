import { Link, useUi } from '../app/context.tsx';
import { levelOf } from '../app/academy.ts';
import { SLOTS, alsoPlays, type SquadPlayer } from '../app/game.ts';
import { href } from '../app/paths.ts';
import { Panel } from './kit.tsx';
import './advice.css';

const level = (p: SquadPlayer) => levelOf(p) ?? 0;

/** Por posição do time: o melhor apto, quem vem depois, e onde falta gente para ir ao mercado. */
export function Depth({ clubId, players, away }: { clubId: string; players: readonly SquadPlayer[]; away: ReadonlySet<string> }) {
  const { i18n } = useUi();
  const { t } = i18n;
  const fit = players.filter((p) => !p.injury && !away.has(p.id) && !p.cards.some((c) => c.suspended.length));
  const rows = [...new Set<string>(SLOTS)].map((slot) => {
    const need = SLOTS.filter((s) => s === slot).length;
    // Só conta quem é da posição: improviso não é reserva.
    const own = fit.filter((p) => p.position === slot || alsoPlays(p, slot)).sort((a, b) => level(b) - level(a));
    return { slot, own, short: own.length <= need };
  });
  const short = rows.filter((r) => r.short).length;
  return (
    <Panel title={t('depth.title')}>
      <p>{short ? t('depth.short', { n: short }) : t('depth.full')} {short > 0 && <Link to={href.club(clubId, 'transfers')}>{t('unfit.market')}</Link>}</p>
      <details>
        <summary>{t('advice.best')}</summary>
        <dl className="bests">{rows.map((r) => (
          <div key={r.slot}><dt>{i18n.code('position', r.slot)}{r.short && <strong className="depth-short"> · {t(r.own.length ? 'depth.noCover' : 'depth.nobody')}</strong>}</dt>
            <dd>{r.own.slice(0, 3).map((p) => <span key={p.id}><Link to={href.player(p.id)}>{p.name}</Link> <strong>{Math.round(level(p))}</strong></span>)}</dd></div>
        ))}</dl>
      </details>
    </Panel>
  );
}
