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
  // Cada atleta conta uma vez só, na posição dele; volantes e meias são do meio.
  const own = (p: SquadPlayer) => (p.position === 'DM' || p.position === 'AM' ? 'CM' : p.position);
  const rows = [...new Set<string>(SLOTS)].map((slot) => {
    const need = SLOTS.filter((s) => s === slot).length;
    const natural = fit.filter((p) => own(p) === slot).sort((a, b) => level(b) - level(a));
    const cover = fit.filter((p) => own(p) !== slot && alsoPlays(p, slot)).sort((a, b) => level(b) - level(a));
    return { slot, natural, cover, gap: natural.length < need ? 'starter' as const : natural.length === need ? 'backup' as const : null };
  });
  const list = (gap: 'starter' | 'backup') => rows.filter((r) => r.gap === gap).map((r) => i18n.code('position', r.slot).toLocaleLowerCase()).join(', ');
  const name = (p: SquadPlayer) => <span key={p.id}><Link to={href.player(p.id)}>{p.name}</Link> <strong>{Math.round(level(p))}</strong></span>;
  const gaps = rows.some((r) => r.gap);
  return (
    <Panel title={t('depth.title')}>
      {list('starter') && <p className="depth-short">{t('depth.missing', { positions: list('starter') })}</p>}
      {list('backup') && <p>{t('depth.noBackup', { positions: list('backup') })}</p>}
      {gaps ? <p><Link to={href.club(clubId, 'transfers')}>{t('unfit.market')}</Link></p> : <p>{t('depth.full')}</p>}
      <details>
        <summary>{t('advice.best')}</summary>
        <dl className="bests">{rows.map((r) => (
          <div key={r.slot}><dt>{i18n.code('position', r.slot)}{r.gap && <strong className="depth-short"> · {t(r.gap === 'backup' ? 'depth.noCover' : 'depth.nobody')}</strong>}</dt>
            <dd>{r.natural.map(name)}{r.cover.length > 0 && <span className="hint">{t('depth.cover', { names: r.cover.slice(0, 2).map((p) => `${p.name} ${Math.round(level(p))}`).join(', ') })}</span>}</dd></div>
        ))}</dl>
      </details>
    </Panel>
  );
}
