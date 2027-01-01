import { ahead, nextStep, type Notes } from '../app/academy.ts';
import { useUi } from '../app/context.tsx';

interface Span { low: number; high: number }
const box = (s: Span) => ({ left: `${s.low}%`, width: `${s.high - s.low}%` });
/** Régua de 0 a 100: o nível de hoje (ou a faixa que um observador enxergou), a faixa em que a comissão acha que ele chega e a média do profissional na posição. Os números estão sempre escritos. */
export function Reach({ level, seen, range, bar, brief }: { level: number | null; seen?: Span; range?: Span | null; bar?: number | null; /** A lista explica o risco uma vez só, no alto. */ brief?: boolean }) {
  const { i18n: { t } } = useUi();
  if (level === null && !seen) return <p className="hint">{t('academy.noLevel')}</p>;
  const may = range && ahead(range, seen?.low ?? level!);
  return (
    <div className="reach">
      <p><strong>{seen ? t('academy.between', { low: seen.low, high: seen.high }) : Math.round(level!)}</strong> <span>{t('academy.today')}</span></p>
      {range && <p className="reach-may">{may ? <><span>{t('academy.may')}</span> <strong>{t('academy.between', { low: may.low, high: may.high })}</strong></> : <span>{t('academy.reached')}</span>}</p>}
      <div className="reach-rule" aria-hidden="true">
        {may && <i className="reach-range" style={box(may)} />}
        <i className="reach-level" style={seen ? box(seen) : { width: `${level}%` }} />
        {bar != null && <i className="reach-bar" style={{ left: `${bar}%` }} />}
      </div>
      {bar != null && !brief && <p className="reach-first">{t('academy.firstMean', { n: Math.round(bar) })}</p>}
    </div>
  );
}

const upper = (s: string, locale: string) => s.charAt(0).toLocaleUpperCase(locale) + s.slice(1);
/** O conselho da comissão, com os motivos. */
export function Counsel({ notes }: { notes: Notes }) {
  const { i18n } = useUi();
  const { t } = i18n, advice = notes.advice;
  if (!advice) return null;
  return <p className="advice" data-action={advice.action}><strong>{t(`academy.advice.${advice.action}`, { team: i18n.code('academy.step', nextStep(notes.category) ?? notes.category) })}</strong>{advice.reasons.length > 0 && <span> {upper(i18n.names(advice.reasons.map((r) => t(`academy.reason.${r}`))), i18n.locale)}.</span>}</p>;
}
