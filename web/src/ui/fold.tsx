import { useState, type ReactNode } from 'react';
import { useUi } from '../app/context.tsx';

export interface Flag { kind: 'injury' | 'warning' | 'advice' | 'ending'; text: string }
/** Ficha de lista longa: no celular começa numa linha com o essencial e os avisos, e o toque abre tudo. No computador aparece inteira. */
export function Fold({ name, head, line, flags, children }: { name: string; head: ReactNode; line: ReactNode; flags: readonly (Flag | false | null | undefined)[]; children: ReactNode }) {
  const { i18n: { t } } = useUi();
  const [open, set] = useState(false), toggle = () => set((v) => !v);
  return (
    <li className="prospect fold" data-open={open} onClick={(e) => { if (!(e.target as HTMLElement).closest('a, button, summary, dialog, .fold-rest')) toggle(); }}>
      <div className="fold-head">{head}<button type="button" className="fold-toggle" aria-expanded={open} aria-label={t('squad.attributesOf', { name })} onClick={toggle} /></div>
      <p className="fold-line">{line}{flags.map((f) => !!f && <span key={f.text} className="fold-tag" data-flag={f.kind}>{f.text}</span>)}</p>
      <div className="fold-rest">{children}</div>
    </li>
  );
}
