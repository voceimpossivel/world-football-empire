import { useState } from 'react';
import { useUi } from '../app/context.tsx';
import { niceTicks, type Point } from '../app/game.ts';

/** Uma série no tempo, em degraus: o valor vale até a próxima mudança. Quem usa mostra também a tabela com os mesmos números. */
export function Timeline({ label, points, until, text, tick, least }: { label: string; points: readonly Point[]; until: string; text: (p: Point) => string; tick: (n: number) => string; least?: number }) {
  const { i18n } = useUi();
  const [at, setAt] = useState<number | null>(null);
  const start = Date.parse(points[0]!.day), span = Math.max(1, Date.parse(until) - start);
  const values = points.map((p) => p.value), ticks = niceTicks(Math.min(...values), Math.max(...values), least);
  const low = ticks[0]!, high = ticks.at(-1)!;
  const x = (day: string) => ((Date.parse(day) - start) / span) * 100, y = (v: number) => 100 - ((v - low) / (high - low)) * 100;
  const path = points.map((p, i) => (i ? `H${x(p.day)}V${y(p.value)}` : `M0 ${y(p.value)}`)).join('') + 'H100';
  const last = points.at(-1)!, shown = at === null ? null : points[at]!;
  const pick = (clientX: number, box: DOMRect) => {
    const day = ((clientX - box.left) / box.width) * 100;
    // O ponto em vigor no dia apontado, não o mais próximo: a linha é em degraus.
    const i = points.findLastIndex((p) => x(p.day) <= day);
    setAt(Math.max(0, i));
  };
  return (
    <figure className="timeline">
      <figcaption className="sr">{label}</figcaption>
      <div className="timeline-y" aria-hidden="true">{ticks.map((n) => <span key={n} style={{ top: `${y(n)}%` }}>{tick(n)}</span>)}</div>
      <div className="timeline-plot" role="img" tabIndex={0} aria-label={i18n.t('timeline.summary', { label, from: i18n.day(points[0]!.day), first: text(points[0]!), last: text(last) })}
        onPointerMove={(e) => pick(e.clientX, e.currentTarget.getBoundingClientRect())} onPointerLeave={() => setAt(null)} onBlur={() => setAt(null)} onFocus={() => setAt((n) => n ?? points.length - 1)}
        onKeyDown={(e) => {
          const to = { ArrowLeft: (at ?? points.length) - 1, ArrowRight: (at ?? -1) + 1, Home: 0, End: points.length - 1 }[e.key];
          if (to === undefined) return;
          e.preventDefault();
          setAt(Math.min(points.length - 1, Math.max(0, to)));
        }}>
        {ticks.map((n) => <hr key={n} style={{ top: `${y(n)}%` }} />)}
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><path d={path} /></svg>
        {shown && <><i className="cross" style={{ left: `${x(shown.day)}%` }} /><i className="dot" style={{ left: `${x(shown.day)}%`, top: `${y(shown.value)}%` }} /></>}
        {!shown && <i className="dot" style={{ left: '100%', top: `${y(last.value)}%` }} />}
      </div>
      <div className="timeline-x" aria-hidden="true"><span>{i18n.day(points[0]!.day)}</span><span>{i18n.day(until)}</span></div>
      <p className="timeline-now" role="status">{shown ? <><strong>{text(shown)}</strong> {i18n.day(shown.day)}</> : <><strong>{text(last)}</strong> {i18n.t('timeline.today')}</>}</p>
    </figure>
  );
}
