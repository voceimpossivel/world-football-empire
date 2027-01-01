import { useUi } from '../app/context.tsx';
import { POSITIONS } from '../app/game.ts';
import '../ui/academy.css';
import '../ui/market.css';

export const MARKET_TABS = ['search', 'free', 'loan', 'offers'] as const;
export type MarketTab = (typeof MARKET_TABS)[number];

/** As quatro coisas que se faz no mercado, cada uma na sua aba: no celular, uma não fica escondida embaixo da outra. */
export function MarketTabs({ tab, open, offers }: { tab: MarketTab; open: (x: MarketTab) => void; /** Negociações em aberto. */ offers: number }) {
  const { i18n: { t } } = useUi();
  return (
    <div className="segments market-tabs" role="group" aria-label={t('section.transfers')}>
      {MARKET_TABS.map((x) => <button key={x} type="button" aria-pressed={tab === x} onClick={() => open(x)}>{t(`market.tab.${x}`)}{x === 'offers' && offers > 0 && <span className="count">{offers}</span>}</button>)}
    </div>
  );
}

/** A posição é o que mais se troca numa busca: fica à vista, a um toque, fora dos filtros. */
export function PositionChips<P extends string>({ label, value, onChange }: { label: string; value: P; onChange: (p: P) => void }) {
  const { i18n } = useUi();
  return (
    <div className="chips" role="group" aria-label={label}>
      {POSITIONS.map((p) => <button key={p} type="button" aria-label={`${i18n.code('position.short', p)}, ${i18n.code('position', p)}`} aria-pressed={value === p} onClick={() => onChange(p as string as P)}>{i18n.code('position.short', p)}</button>)}
    </div>
  );
}

/** Em que pé está uma conversa: proposta, resposta do outro clube, palavra do atleta. */
export function Steps({ done, incoming = false }: { /** Passos já cumpridos. */ done: number; /** Oferta que chegou para o seu clube: a resposta é sua. */ incoming?: boolean }) {
  const { i18n: { t } } = useUi();
  return (
    <ol className="steps">
      {(incoming ? ['offer', 'yours', 'player'] as const : ['sent', 'club', 'player'] as const).map((k, i) => <li key={k} data-done={i < done || undefined} aria-current={i === done ? 'step' : undefined}>{t(`market.step.${k}`)}</li>)}
    </ol>
  );
}
