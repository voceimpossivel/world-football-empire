import { setTitle } from '../app/title.ts';
import { useEffect, useId, useLayoutEffect, useRef, useState, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode } from 'react';
import { ApiError } from '../api/client.ts';
import { LoginError } from '../api/login.ts';
import { usePath, useUi } from '../app/context.tsx';
import type { ClubLook } from '../app/identity.ts';
import { Hero } from './club.tsx';
import type { Query } from '../app/data.ts';

const ICONS = {
  home: 'M3 11 12 4l9 7M5.5 9.5V20h13V9.5M10 20v-6h4v6', club: 'M12 3 4.5 5.5V12c0 4.5 3.2 7.4 7.5 9 4.3-1.6 7.5-4.5 7.5-9V5.5zM12 3v18',
  account: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4.5 20.5c.8-4 3.700-6 7.500-6s6.700 2 7.500 6', preferences: 'M4 7h9M17 7h3M4 17h3M11 17h9M15 4.500v5M9 14.500v5',
  search: 'M10.500 17a6.500 6.500 0 1 0 0-13 6.500 6.500 0 0 0 0 13zM15.500 15.500 21 21', menu: 'M4 6h16M4 12h16M4 18h16', signOut: 'M14 4H5v16h9M10 12h11M17.500 8.500 21 12l-3.500 3.500',
  squad: 'M9 11a3.500 3.500 0 1 0 0-7 3.500 3.500 0 0 0 0 7zM2.500 20c.6-3.700 3-5.500 6.500-5.500s5.900 1.800 6.500 5.500M16 4.500a3.500 3.500 0 0 1 0 6.200M18 14.800c1.900.8 3.100 2.500 3.500 5.200', lineup: 'M4 4h16v16H4zM4 12h16M12 14.500a2.500 2.500 0 1 0 0-5 2.500 2.500 0 0 0 0 5M9 4v3h6V4M9 20v-3h6v3',
  training: 'M12 4 6 20h12zM9.200 11.500h5.600M8 15.500h8', fixtures: 'M4 6h16v14H4zM4 10.500h16M8.500 3.500v4M15.500 3.500v4', nations: 'M5 21V3.500M5 4.500c5-2.500 9 2.500 14 0v9c-5 2.500-9-2.500-14 0', competitions: 'M7 4h10v6a5 5 0 0 1-10 0zM7 6H3.500v1.500A3.500 3.500 0 0 0 7 11M17 6h3.500v1.500A3.500 3.500 0 0 1 17 11M12 15v5M8 20h8',
  daily: 'M4 4.500h16v11H11l-4.500 4v-4H4zM7.500 10h2l1.500-2.500 2 5 1.500-2.500h2',
  academy: 'M3 20.5h6v-5h6v-5h6M14 3.5h6.500V10M20.500 3.500 12 12',
  operations: 'M3 12.500h4l3-8 4 15 3-7h4',
  contracts: 'M6 3h8l4 4v14H6zM14 3v4h4M9 12h6M9 16h3',
  history: 'M5 5.500A2.500 2.500 0 0 1 7.500 3H19v18H7.500A2.500 2.500 0 0 1 5 18.500zM5 18.500A2.500 2.500 0 0 1 7.500 16H19M9 7.500h6',
  news: 'M4 5h13v14H6a2 2 0 0 1-2-2zM17 9h3v8a2 2 0 0 1-2 2M7 9h7M7 13h7M7 16h4',
  transfers: 'M4 8h15M15 4l4 4-4 4M20 16H5M9 12l-4 4 4 4',
  stadium: 'M12 20c5.500 0 9-2 9-5V9c0-3-3.500-5-9-5S3 6 3 9v6c0 3 3.500 5 9 5zM3 9c0 3 3.500 5 9 5s9-2 9-5M9 13.800V20M15 13.800V20',
  finance: 'M4 20V10M9.300 20V4M14.700 20v-8M20 20V7', world: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM3 12h18M12 3c5 5 5 13 0 18M12 3c-5 5-5 13 0 18',
  close: 'M5 5l14 14M19 5 5 19',
  info: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 11v5.500M12 7.500v.5', alert: 'M12 3.500 2.500 20h19zM12 10v4.500M12 17v.5',
};
export type IconName = keyof typeof ICONS;
export const Icon = ({ name }: { name: IconName }) => <svg className="icon" viewBox="0 0 24 24" aria-hidden="true"><path d={ICONS[name]} /></svg>;

/** Tabela que rola de lado quando não cabe. Só então entra na ordem do Tab, para rolar pelas setas, e esmaece a borda com colunas escondidas. */
export function TableWrap({ children }: { children: ReactNode }) {
  const { i18n } = useUi();
  const box = useRef<HTMLDivElement>(null);
  const [scroll, setScroll] = useState({ overflows: false, more: false });
  useLayoutEffect(() => {
    const el = box.current!;
    const measure = () => {
      const hidden = el.scrollWidth - el.clientWidth;
      const next = { overflows: hidden > 1, more: hidden - el.scrollLeft > 1 };
      setScroll((was) => (was.overflows === next.overflows && was.more === next.more ? was : next));
    };
    const watch = new ResizeObserver(measure);
    watch.observe(el);
    watch.observe(el.firstElementChild!);
    el.addEventListener('scroll', measure, { passive: true });
    measure();
    return () => { watch.disconnect(); el.removeEventListener('scroll', measure); };
  }, []);
  return <div ref={box} className="table-wrap" data-more={scroll.more || undefined} {...(scroll.overflows && { role: 'group', tabIndex: 0, 'aria-label': i18n.t('table.scrolls') })}>{children}</div>;
}

/** Cabeçalhos de número de uma classificação: por extenso, ou em sigla quando a tela é estreita. */
export function StandingHeads({ of }: { of: readonly ('points' | 'played' | 'won' | 'drawn' | 'lost' | 'goalsFor' | 'goalsAgainst' | 'difference' | 'brought')[] }) {
  const { i18n: { t } } = useUi();
  return of.map((c) => <th key={c} scope="col" className={c.startsWith('goals') ? 'num goals' : 'num'}><span className="sr">{t(`table.${c}`)}</span><span className="wide" aria-hidden="true">{t(`table.${c}`)}</span><span className="tight" aria-hidden="true">{t(`table.short.${c}`)}</span></th>);
}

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

export function Select<T extends string>({ label, hint, value, options, groups, onChange, hideLabel, disabled }: { label: string; hint?: string; value: T; options: readonly (readonly [T, string])[]; /** Opções juntas sob um título, depois das soltas. */ groups?: readonly (readonly [string, readonly (readonly [T, string])[]])[]; onChange: (v: T) => void; hideLabel?: boolean; disabled?: boolean }) {
  const id = useId();
  return (
    <div className="field">
      <label htmlFor={id} className={hideLabel ? 'sr' : undefined}>{label}</label>
      <select id={id} value={value} aria-describedby={hint ? `${id}h` : undefined} disabled={disabled} onChange={(e) => onChange(e.target.value as T)}>
        {options.map(([v, text]) => <option key={v} value={v}>{text}</option>)}
        {groups?.map(([title, list]) => <optgroup key={title} label={title}>{list.map(([v, text]) => <option key={v} value={v}>{text}</option>)}</optgroup>)}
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
  return <div className={`notice ${kind}`} role={kind === 'error' ? 'alert' : 'status'}><Icon name={kind === 'error' ? 'alert' : 'info'} /><div>{children}</div></div>;
}

export function useErrorText(): (e: unknown) => string {
  const { i18n: { t, code, price: money, day } } = useUi();
  return (e) => {
    const text = t(e instanceof LoginError ? `login.error.${e.code}` : e instanceof ApiError ? `error.${e.code}` : 'error.bad_response');
    // Nestes dois, o motivo exato vem nos campos.
    const why = e instanceof ApiError && (e.code === 'squad_limit' || e.code === 'player_not_transferable' || e.code === 'tryout_closed' || e.code === 'loan_refused' || e.code === 'venue_unavailable' || e.code === 'work_unavailable') ? e.fields.filter((f) => !f.includes(':')).map((f) => code('error.why', e.code === 'loan_refused' && f === 'too_late' ? 'loan_late' : f)) : [];
    if (e instanceof ApiError && e.code === 'insufficient_funds' && e.fields.includes('debt_agreement')) why.push(code('error.why', 'debt_agreement'));
    if (e instanceof ApiError && e.code === 'price_out_of_range') {
      const limit = (k: string) => e.fields.find((f) => f.startsWith(`${k}:`))?.slice(k.length + 1);
      const min = limit('minimum'), max = limit('maximum');
      // Mínimo de um centavo é o mesmo que não ter mínimo.
      if (max) why.push(min && min !== '1' ? t('error.why.between', { min: money(min), max: money(max) }) : t('error.why.upTo', { max: money(max) }));
    }
    if (e instanceof ApiError) {
      const field = (k: string) => e.fields.find((f) => f.startsWith(`${k}:`))?.slice(k.length + 1), again = field('retry_on'), most = field('maximum');
      const wage = field('wage');
      if (wage) why.push(t('error.why.wage', { value: money(wage) }));
      if (e.code === 'idol_unavailable') why.push(...e.fields.map((f) => code('error.why', f)));
      const until = field('until');
      if (until) why.push(t('error.why.until', { day: day(until) }));
      if (again) why.push(t('error.why.retryOn', { day: day(again) }));
      if (e.code === 'wage_limit' && most) why.push(t('error.why.upTo', { max: money(most) }));
      if (e.code === 'pair_limit' && most) why.push(t('error.why.pairs', { n: Number(most) }));
    }
    return [text, ...why].join(' ');
  };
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

let focusedPath = location.pathname;
/** Trocar de tela leva o foco ao título, como um carregamento de página faria, mesmo quando o título só chega depois dos dados. */
/** Com clube, vira o cabeçalho dele: escudo e cores. */
export function PageTitle({ children, sub, club, small, art, scene }: { children: string; sub?: ReactNode; club?: ClubLook | undefined; small?: boolean; art?: ReactNode; /** Título sobre a cena do estádio, em página que não é de um clube. */ scene?: boolean }) {
  const { i18n: { t } } = useUi();
  const path = usePath();
  const ref = useRef<HTMLHeadingElement>(null);
  useEffect(() => { setTitle(`${children} · ${t('app.name')}`); }, [children, t]);
  useLayoutEffect(() => {
    if (focusedPath === path) return;
    focusedPath = path;
    ref.current!.focus({ preventScroll: true });
  }, [path]);
  const text = <div className="page-title"><h1 ref={ref} tabIndex={-1}>{children}</h1>{sub}</div>;
  if (club !== undefined) return <Hero club={club} small={small ?? false} art={art}>{text}</Hero>;
  if (scene) return <div className="hero small">{text}</div>;
  return text;
}

/** Cabeçalho de coluna que ordena. */
export function SortHead<K extends string>({ by, sort, onSort, children, title, num }: { by: K; sort: { by: K; down: boolean }; onSort: (s: { by: K; down: boolean }) => void; children: ReactNode; title?: string; num?: boolean }) {
  const on = sort.by === by;
  return <th scope="col" className={num ? 'num' : undefined} aria-sort={on ? (sort.down ? 'descending' : 'ascending') : undefined}><button type="button" className="sort" title={title} onClick={() => onSort({ by, down: on ? !sort.down : sort.down })}>{children}{title && <span className="sr">, {title}</span>}<span aria-hidden="true">{on ? (sort.down ? '↓' : '↑') : ''}</span></button></th>;
}

/** Barra de 0 a 100 ao lado do número, que sempre aparece: a barra só ajuda a comparar. */
export const Bar = ({ value, low = 0 }: { value: number; low?: number }) => <span className="bar" aria-hidden="true"><i style={{ marginLeft: `${low}%`, width: `${value - low}%` }} /></span>;

export function Range({ label, hint, value, onChange, disabled }: { label: string; hint?: string; value: number; onChange: (v: number) => void; disabled?: boolean }) {
  const id = useId();
  return (
    <div className="field range">
      <label htmlFor={id}>{label}</label>
      <div><input id={id} type="range" min={0} max={100} step={5} value={value} disabled={disabled} aria-describedby={hint ? `${id}h` : undefined} onChange={(e) => onChange(Number(e.target.value))} /><output htmlFor={id}>{value}</output></div>
      {hint && <p className="hint" id={`${id}h`}>{hint}</p>}
    </div>
  );
}

/** Confirmação de algo difícil de desfazer. */
export function Confirm({ title, children, action, danger, off, busy, error, onConfirm, onClose }: { title: string; children: ReactNode; action: string; danger?: boolean; /** Não dá para confirmar; o motivo está no texto. */ off?: boolean; busy: boolean; error: unknown; onConfirm: () => void; onClose: () => void }) {
  const { i18n: { t } } = useUi();
  return (
    <Dialog title={title} onClose={onClose}>
      <div className="stack">{children}</div>
      <Failure error={error} />
      <div className="actions"><Button kind={danger ? 'danger' : 'primary'} busy={busy} disabled={off} onClick={onConfirm}>{action}</Button><Button onClick={onClose}>{t('app.cancel')}</Button></div>
    </Dialog>
  );
}

/** Botão de próxima página, com o erro da última tentativa. */
/** Filtros de uma lista. No celular ficam recolhidos num botão que diz o que está valendo. */
export function Filters({ active, children }: { active: readonly (string | false | null | undefined)[]; children: ReactNode }) {
  const { i18n: { t } } = useUi();
  const [open, setOpen] = useState(false), id = useId(), said = active.filter(Boolean).join(', ');
  return (
    <div className="filter-box" data-open={open || undefined}>
      <button type="button" className="filter-toggle" aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)}><span><strong>{t('filters.title')}</strong> {said || t('filters.none')}</span></button>
      <div className="filters" id={id}>{children}</div>
    </div>
  );
}
export function More({ list }: { list: { next: (() => Promise<boolean>) | null; busy: boolean; error: unknown } }) {
  const { i18n: { t } } = useUi();
  return <><Failure error={list.error} />{list.next && <div className="actions"><Button busy={list.busy} onClick={() => void list.next!()}>{t('app.more')}</Button></div>}</>;
}
