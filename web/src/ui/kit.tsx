import { useEffect, useId, useLayoutEffect, useRef, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode } from 'react';
import { ApiError } from '../api/client.ts';
import { LoginError } from '../api/login.ts';
import { useUi } from '../app/context.tsx';
import type { Query } from '../app/data.ts';

const ICONS = {
  home: 'M3 11 12 4l9 7M5.5 9.5V20h13V9.5M10 20v-6h4v6', club: 'M12 3 4.5 5.5V12c0 4.5 3.2 7.4 7.5 9 4.3-1.6 7.5-4.5 7.5-9V5.5zM12 3v18',
  account: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4.5 20.5c.8-4 3.700-6 7.500-6s6.700 2 7.500 6', preferences: 'M4 7h9M17 7h3M4 17h3M11 17h9M15 4.500v5M9 14.500v5',
  search: 'M10.500 17a6.500 6.500 0 1 0 0-13 6.500 6.500 0 0 0 0 13zM15.500 15.500 21 21', menu: 'M4 6h16M4 12h16M4 18h16', signOut: 'M14 4H5v16h9M10 12h11M17.500 8.500 21 12l-3.500 3.500',
  alert: 'M12 3.500 2.500 20h19zM12 10v4.500M12 17v.5', check: 'M4.500 12.500 10 18 20 7',
};
export type IconName = keyof typeof ICONS;
export const Icon = ({ name }: { name: IconName }) => <svg className="icon" viewBox="0 0 24 24" aria-hidden="true"><path d={ICONS[name]} /></svg>;

/** Bandeira quadriculada do assistente: a marca do produto. */
export const Flag = () => <span className="flag" aria-hidden="true"><i /><i /><i /><i /></span>;

export function Button({ kind = 'plain', busy, children, className = '', ...rest }: { kind?: 'primary' | 'plain' | 'danger' | 'quiet'; busy?: boolean } & ButtonHTMLAttributes<HTMLButtonElement>) {
  // aria-disabled em vez de disabled: o foco do teclado não se perde durante o envio.
  return <button type="button" {...rest} className={`btn ${kind} ${className}`} aria-disabled={busy || undefined} onClick={(e) => { if (busy) e.preventDefault(); else rest.onClick?.(e); }}>{children}</button>;
}

export function Field({ label, hint, error, ...rest }: { label: string; hint?: string | undefined; error?: string | undefined } & InputHTMLAttributes<HTMLInputElement>) {
  const id = useId();
  const described = [hint && `${id}h`, error && `${id}e`].filter(Boolean).join(' ') || undefined;
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <input {...rest} id={id} aria-describedby={described} aria-invalid={error ? true : undefined} />
      {hint && <p className="hint" id={`${id}h`}>{hint}</p>}
      {error && <p className="field-error" id={`${id}e`}><Icon name="alert" />{error}</p>}
    </div>
  );
}

export function Select<T extends string>({ label, hint, value, options, onChange, hideLabel }: { label: string; hint?: string; value: T; options: readonly (readonly [T, string])[]; onChange: (v: T) => void; hideLabel?: boolean }) {
  const id = useId();
  return (
    <div className="field">
      <label htmlFor={id} className={hideLabel ? 'sr' : undefined}>{label}</label>
      <select id={id} value={value} aria-describedby={hint ? `${id}h` : undefined} onChange={(e) => onChange(e.target.value as T)}>
        {options.map(([v, text]) => <option key={v} value={v}>{text}</option>)}
      </select>
      {hint && <p className="hint" id={`${id}h`}>{hint}</p>}
    </div>
  );
}

export function Check({ label, hint, checked, onChange }: { label: string; hint?: string; checked: boolean; onChange: (v: boolean) => void }) {
  const id = useId();
  return (
    <div className="check">
      <input id={id} type="checkbox" checked={checked} aria-describedby={hint ? `${id}h` : undefined} onChange={(e) => onChange(e.target.checked)} />
      <label htmlFor={id}>{label}</label>
      {hint && <p className="hint" id={`${id}h`}>{hint}</p>}
    </div>
  );
}

export function Panel({ title, children, aside }: { title: string; children: ReactNode; aside?: ReactNode }) {
  const id = useId();
  return <section className="panel" aria-labelledby={id}><header><h2 id={id}>{title}</h2>{aside}</header>{children}</section>;
}

export function Notice({ kind, children }: { kind: 'error' | 'info'; children: ReactNode }) {
  return <div className={`notice ${kind}`} role={kind === 'error' ? 'alert' : 'status'}><Icon name={kind === 'error' ? 'alert' : 'check'} /><div>{children}</div></div>;
}

export function useErrorText(): (e: unknown) => string {
  const { i18n: { t } } = useUi();
  return (e) => t(e instanceof LoginError ? `login.error.${e.code}` : e instanceof ApiError ? `error.${e.code}` : 'error.bad_response');
}

export function Failure({ error, retry }: { error: unknown; retry?: () => unknown }) {
  const { i18n: { t } } = useUi();
  const text = useErrorText();
  if (!error) return null;
  return (
    <Notice kind="error">
      <p>{text(error)}</p>
      {error instanceof ApiError && error.requestId && <p className="hint">{t('app.requestId', { id: error.requestId })}</p>}
      {retry && <Button onClick={() => void retry()}>{t('app.retry')}</Button>}
    </Notice>
  );
}

/** Carregando, erro, dado velho e dado atual tratados do mesmo jeito em todas as telas. */
export function Loaded<T>({ query, children }: { query: Query<T>; children: (data: NonNullable<T>) => ReactNode }) {
  const { i18n } = useUi();
  if (query.data === undefined || query.data === null) {
    return query.error ? <Failure error={query.error} retry={query.reload} /> : <p className="loading" role="status">{i18n.t('app.loading')}</p>;
  }
  return <>{query.error && <Notice kind="error"><p>{i18n.t('app.stale', { time: i18n.time(query.at) })}</p></Notice>}{children(query.data)}</>;
}

export function Empty({ title, children }: { title: string; children: ReactNode }) {
  return <div className="empty"><p className="empty-title">{title}</p><div>{children}</div></div>;
}

export function Dialog({ title, onClose, children, className = '' }: { title: string; onClose: () => void; children: ReactNode; className?: string }) {
  const { i18n: { t } } = useUi();
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  // Antes da pintura: o foco nunca passa por um instante perdido ao abrir ou fechar.
  useLayoutEffect(() => {
    const d = ref.current!, back = document.activeElement as HTMLElement | null;
    d.showModal();
    d.querySelector<HTMLElement>('[data-autofocus]')?.focus();
    return () => { d.close(); back?.focus(); };
  }, []);
  return (
    <dialog ref={ref} className={className} aria-labelledby={id} onCancel={(e) => { e.preventDefault(); onClose(); }} onClick={(e) => { if (e.target === ref.current) onClose(); }}>
      <div className="dialog-body"><header><h2 id={id}>{title}</h2><Button kind="quiet" onClick={onClose}>{t('app.close')}</Button></header>{children}</div>
    </dialog>
  );
}

export function PageTitle({ children, sub }: { children: string; sub?: ReactNode }) {
  const { i18n: { t } } = useUi();
  useEffect(() => { document.title = `${children} · ${t('app.name')}`; }, [children, t]);
  return <div className="page-title"><h1 tabIndex={-1}>{children}</h1>{sub}</div>;
}
