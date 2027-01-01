import { useState, type ReactNode } from 'react';
import { Link, useUi } from '../app/context.tsx';
import { lineOf, type ClubLook } from '../app/identity.ts';
import { href } from '../app/paths.ts';
import { Jersey } from '../ui/athlete.tsx';
import { Position } from '../ui/club.tsx';
import { Bar, Select } from '../ui/kit.tsx';

interface OnMarket { id: string; name: string; age: number; position: string; country?: string | undefined; level: { low: number; high: number };
  /** O que o distingue de outro da mesma faixa. */
  preferredFoot: 'left' | 'right' | 'both'; heightCm: number; secondaryPositions: string[]; year: { matches: number; goals: number; assists: number } }

/** O ano dele por clubes, só com o que aconteceu neste mundo. Goleiro não é medido por gol. */
function Year({ year: y, keeper }: { year: OnMarket['year']; keeper: boolean }) {
  const { i18n: { t } } = useUi();
  if (!y.matches) return <p className="hint">{t('transfers.noGames')}</p>;
  const figures = [['matches', y.matches], ...(keeper ? [] : [['goals', y.goals], ['assists', y.assists]])] as ['matches' | 'goals' | 'assists', number][];
  return <dl className="card-year" aria-label={t('transfers.thisYear')}>{figures.map(([k, n]) => <div key={k}><dt>{t(`stats.${k}`)}</dt><dd>{n}</dd></div>)}</dl>;
}

/** Ficha de um atleta à venda ou livre. O nível é sempre a faixa que os observadores enxergam, nunca um número exato. */
export function MarketCard({ player: p, club, from, price, note, weight, action, row }: { player: OnMarket; club: ClubLook; from: ReactNode; price: readonly [string, string]; /** O que o atleta responderia, em uma frase. */ note?: { good: boolean; text: string; /** O resto, ao tocar. */ more?: string | undefined } | undefined; /** Que parte do caixa ele leva. */ weight?: string | null | undefined; action: ReactNode; /** No celular vira uma linha da lista, que abre ao toque. */ row?: boolean }) {
  const { i18n } = useUi();
  const { t } = i18n;
  const [open, setOpen] = useState(false);
  return (
    <li className="card" data-line={lineOf(p.position)} data-row={row ? (open ? 'open' : 'closed') : undefined}>
      <div className="card-top"><Jersey id={p.id} name={p.name} club={club} keeper={p.position === 'GK'} /><div className="card-level"><span className="hint">{t('transfers.level')}</span><strong>{row && <span className="card-word">{t('market.levelWord')} </span>}{t('player.between', { low: p.level.low, high: p.level.high })}</strong><Bar value={p.level.high} low={p.level.low} />{row && <span className="card-ref">{t('transfers.worth', { value: price[1] })}</span>}</div></div>
      <div className="card-who"><h3><Link to={href.player(p.id)}>{p.name}</Link></h3><p><Position code={p.position} />{p.secondaryPositions.length > 0 && <span className="hint"> {t('market.also', { positions: p.secondaryPositions.map((x) => i18n.code('position.short', x)).join(', ') })}</span>} {t('transfers.years', { n: p.age })}{p.country && <span className="card-country">, {p.country}</span>}</p><p className="hint">{t(`transfers.foot.${p.preferredFoot}`)}, {t('player.cm', { n: p.heightCm })}</p><p className="card-from">{from}</p><Year year={p.year} keeper={p.position === 'GK'} />{note && (note.more ? <details className="card-note" data-good={note.good || undefined}><summary>{note.text}</summary><p>{note.more}</p></details> : <p className="card-note" data-good={note.good || undefined}>{note.text}</p>)}</div>
      <div className="card-price"><span className="hint">{price[0]}</span><strong>{price[1]}</strong>{weight && <span className="hint">{t('transfers.ofCash', { share: weight })}</span>}</div>
      {action}
      {row && <button type="button" className="card-open" aria-expanded={open} aria-label={t('transfers.openCard', { player: p.name })} onClick={() => setOpen(!open)} />}
    </li>
  );
}

/** A ordem vale na lista inteira, no servidor: cada escolha é o campo e o sentido que interessam a quem compra. */
export const SORTS = { '': {}, level: { sort: 'level', direction: 'desc' }, value: { sort: 'value', direction: 'asc' }, wage: { sort: 'wage', direction: 'asc' }, age: { sort: 'age', direction: 'asc' } } as const;
export type Sort = keyof typeof SORTS;
export function SortBy({ options, value, onChange }: { options: readonly Sort[]; value: Sort; onChange: (v: Sort) => void }) {
  const { i18n: { t } } = useUi();
  return <Select label={t('market.sort')} value={value} options={options.map((o) => [o, t(o ? `market.sort.${o}` : 'market.sort.default')] as const)} onChange={onChange} />;
}
