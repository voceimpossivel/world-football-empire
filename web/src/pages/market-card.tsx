import type { ReactNode } from 'react';
import { Link, useUi } from '../app/context.tsx';
import { lineOf, type ClubLook } from '../app/identity.ts';
import { href } from '../app/paths.ts';
import { Jersey } from '../ui/athlete.tsx';
import { Position } from '../ui/club.tsx';
import { Bar } from '../ui/kit.tsx';

interface OnMarket { id: string; name: string; age: number; position: string; country?: string | undefined; level: { low: number; high: number } }

/** Ficha de um atleta à venda ou livre. O nível é sempre a faixa que os observadores enxergam, nunca um número exato. */
export function MarketCard({ player: p, club, from, price, note, weight, action }: { player: OnMarket; club: ClubLook; from: ReactNode; price: readonly [string, string]; /** O que o atleta responderia, em uma frase. */ note?: { good: boolean; text: string } | undefined; /** Que parte do caixa ele leva. */ weight?: string | null | undefined; action: ReactNode }) {
  const { i18n } = useUi();
  const { t } = i18n;
  return (
    <li className="card" data-line={lineOf(p.position)}>
      <div className="card-top"><Jersey id={p.id} name={p.name} club={club} keeper={p.position === 'GK'} /><div className="card-level"><span className="hint">{t('transfers.level')}</span><strong>{t('player.between', { low: p.level.low, high: p.level.high })}</strong><Bar value={p.level.high} low={p.level.low} /></div></div>
      <div className="card-who"><h3><Link to={href.player(p.id)}>{p.name}</Link></h3><p><Position code={p.position} /> {t('transfers.years', { n: p.age })}{p.country && `, ${p.country}`}</p><p className="card-from">{from}</p>{note && <p className="card-note" data-good={note.good || undefined}>{note.text}</p>}</div>
      <div className="card-price"><span className="hint">{price[0]}</span><strong>{price[1]}</strong>{weight && <span className="hint">{t('transfers.ofCash', { share: weight })}</span>}</div>
      {action}
    </li>
  );
}
