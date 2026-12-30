import { useUi } from '../app/context.tsx';

/** Régua de 0 a 100: o nível de hoje, a faixa em que a comissão acha que ele chega e a média do profissional na posição. Os números estão sempre escritos. */
export function Reach({ level, range, bar }: { level: number | null; range?: { low: number; high: number } | null; bar?: number | null }) {
  const { i18n: { t } } = useUi();
  if (level === null) return <p className="hint">{t('academy.noLevel')}</p>;
  return (
    <div className="reach">
      <p><strong>{Math.round(level)}</strong> <span>{t('academy.today')}</span></p>
      {range && <p className="reach-may"><strong>{t('academy.between', { low: range.low, high: range.high })}</strong> <span>{t('academy.may')}</span></p>}
      <div className="reach-rule" aria-hidden="true">
        {range && <i className="reach-range" style={{ left: `${range.low}%`, width: `${range.high - range.low}%` }} />}
        <i className="reach-level" style={{ width: `${level}%` }} />
        {bar != null && <i className="reach-bar" style={{ left: `${bar}%` }} />}
      </div>
      {bar != null && <p className="reach-first">{t('academy.firstMean', { n: Math.round(bar) })}</p>}
    </div>
  );
}
