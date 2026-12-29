import { useEffect, useRef, useState } from 'react';
import { localeCodes, type Locale } from '../i18n/index.ts';
import { AccountPage } from '../pages/account.tsx';
import { ClubPage } from '../pages/club.tsx';
import { HomePage } from '../pages/home.tsx';
import { PreferencesPage } from '../pages/preferences.tsx';
import { Dialog, Flag, Icon, Notice, PageTitle, Select, type IconName } from '../ui/kit.tsx';
import { Link, navigate, usePath, useSession, useUi } from './context.tsx';
import { MeProvider, useMe } from './me.tsx';
import { href, matchPath } from './paths.ts';

interface Destination { to: string; label: string; icon: IconName }
function useDestinations(): Destination[] {
  const { i18n: { t } } = useUi();
  const { clubs } = useMe();
  return [
    { to: href.home(), label: t('nav.home'), icon: 'home' },
    ...clubs.map((c): Destination => ({ to: href.club(c.clubId), label: t('home.club', { id: c.clubId }), icon: 'club' })),
    { to: href.account(), label: t('nav.account'), icon: 'account' },
    { to: href.preferences(), label: t('nav.preferences'), icon: 'preferences' },
  ];
}

const BEAT = 20_000;
/** Avisa a presença enquanto a aba está visível. Também é o sinal de que o servidor responde. */
function usePresence(status: 'online' | 'busy'): boolean {
  const { call } = useSession();
  const [lost, setLost] = useState(false);
  useEffect(() => {
    let alive = true;
    const beat = () => {
      if (document.hidden) return;
      call('setPresence', { body: { status } }).then(() => alive && setLost(false), (e: { code?: string }) => alive && setLost(e.code === 'offline'));
    };
    beat();
    const timer = setInterval(beat, BEAT);
    document.addEventListener('visibilitychange', beat);
    return () => { alive = false; clearInterval(timer); document.removeEventListener('visibilitychange', beat); };
  }, [call, status]);
  return lost;
}

function Palette({ onClose }: { onClose: () => void }) {
  const { i18n: { t } } = useUi();
  const all = useDestinations();
  const [query, setQuery] = useState('');
  const [at, setAt] = useState(0);
  const plain = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
  const found = all.filter((d) => plain(d.label).includes(plain(query.trim())));
  const go = (d: Destination | undefined) => { if (d) { onClose(); navigate(d.to); } };
  return (
    <Dialog title={t('palette.title')} onClose={onClose} className="palette">
      <input data-autofocus type="text" role="combobox" aria-expanded="true" aria-controls="palette-list" aria-autocomplete="list" aria-label={t('palette.search')} placeholder={t('palette.search')}
        aria-activedescendant={found[at] ? `palette-${at}` : undefined} value={query}
        onChange={(e) => { setQuery(e.target.value); setAt(0); }}
        onKeyDown={(e) => {
          const step = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0;
          if (step && found.length) { e.preventDefault(); setAt((at + step + found.length) % found.length); }
          if (e.key === 'Enter') { e.preventDefault(); go(found[at]); }
        }} />
      <ul id="palette-list" role="listbox" aria-label={t('palette.title')}>
        {found.map((d, i) => <li key={d.to} id={`palette-${i}`} role="option" aria-selected={i === at} onClick={() => go(d)} onMouseMove={() => setAt(i)}><Icon name={d.icon} />{d.label}</li>)}
      </ul>
      {!found.length && <p className="hint" role="status">{t('palette.empty', { query })}</p>}
    </Dialog>
  );
}

const modKey = /Mac|iPhone|iPad/.test(navigator.userAgent) ? '⌘' : 'Ctrl';
function ShortcutHelp({ onClose }: { onClose: () => void }) {
  const { i18n: { t }, prefs } = useUi();
  const then = t('shortcuts.then');
  const rows: [string[], string, string][] = [
    [[modKey, 'K'], '+', t('shortcuts.palette')],
    ...(prefs.keys ? [[['?'], '', t('shortcuts.help')], [['G', 'I'], then, t('shortcuts.home')], [['G', 'C'], then, t('shortcuts.account')], [['G', 'P'], then, t('shortcuts.preferences')]] as [string[], string, string][] : []),
  ];
  return (
    <Dialog title={t('shortcuts.title')} onClose={onClose}>
      <dl className="shortcuts">{rows.map(([keys, sep, text]) => <div key={text}><dt>{text}</dt><dd>{keys.map((k, i) => <span key={k}>{i > 0 && ` ${sep} `}<kbd>{k}</kbd></span>)}</dd></div>)}</dl>
    </Dialog>
  );
}

function useShortcuts(open: (what: 'palette' | 'help') => void): void {
  const { prefs: { keys } } = useUi();
  useEffect(() => {
    let g = 0;
    const on = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'k') { e.preventDefault(); if (!document.querySelector('dialog[open]')) open('palette'); return; }
      const el = e.target as HTMLElement;
      if (!keys || e.ctrlKey || e.metaKey || e.altKey || document.querySelector('dialog[open]') || el.closest('input, select, textarea, [contenteditable]')) return;
      const k = e.key.toLowerCase();
      if (k === '?') { e.preventDefault(); open('help'); }
      else if (k === 'g') { g = Date.now(); return; }
      else if (Date.now() - g < 1500) {
        const to = ({ i: href.home(), c: href.account(), p: href.preferences() } as Record<string, string>)[k];
        if (to) { e.preventDefault(); navigate(to); }
      }
      g = 0;
    };
    addEventListener('keydown', on);
    return () => removeEventListener('keydown', on);
  }, [keys, open]);
}

function Frame() {
  const { i18n: { t }, setLocale } = useUi();
  const { signOut } = useSession();
  const { profile } = useMe();
  const destinations = useDestinations();
  const path = usePath();
  const route = matchPath(path);
  const [status, setStatus] = useState<'online' | 'busy'>('online');
  const lost = usePresence(status);
  const [overlay, setOverlay] = useState<'palette' | 'help' | null>(null);
  const [menu, setMenu] = useState(false);
  useShortcuts(setOverlay);

  // O idioma da conta manda, uma vez, ao entrar.
  const synced = useRef(false);
  useEffect(() => {
    if (synced.current) return;
    synced.current = true;
    if (localeCodes.includes(profile.locale as Locale)) setLocale(profile.locale as Locale);
  }, [profile.locale, setLocale]);

  // Trocar de tela leva o foco ao título, como um carregamento de página faria.
  const last = useRef(path);
  useEffect(() => {
    if (last.current === path) return;
    last.current = path;
    setMenu(false);
    scrollTo(0, 0);
    document.querySelector<HTMLElement>('main h1')?.focus({ preventScroll: true });
  }, [path]);

  return (
    <div className="shell">
      <a className="skip" href="#main" onClick={(e) => { e.preventDefault(); document.getElementById('main')?.focus(); }}>{t('app.skip')}</a>
      <header className={`side ${menu ? 'open' : ''}`}>
        <div className="side-top">
          <Link to="/" className="brand"><Flag /><span>{t('app.name')}</span></Link>
          <button type="button" className="menu-btn" aria-expanded={menu} aria-controls="side-body" onClick={() => setMenu(!menu)}><Icon name="menu" />{t('nav.menu')}</button>
        </div>
        <div className="side-body" id="side-body">
          <button type="button" className="search-btn" aria-keyshortcuts="Control+K Meta+K" onClick={() => setOverlay('palette')}><Icon name="search" />{t('nav.goTo')}<kbd>{modKey} K</kbd></button>
          <nav aria-label={t('nav.label')}>
            <ul>{destinations.map((d) => <li key={d.to}><Link to={d.to} aria-current={d.to === path ? 'page' : undefined}><Icon name={d.icon} />{d.label}</Link></li>)}</ul>
          </nav>
          <div className="me">
            <p className="me-name">{profile.handle}</p>
            <Select label={t('presence.yours')} value={status} options={[['online', t('presence.online')], ['busy', t('presence.busy')]]} onChange={setStatus} />
            <button type="button" className="side-link" onClick={() => void signOut()}><Icon name="signOut" />{t('nav.signOut')}</button>
          </div>
        </div>
      </header>
      <main id="main" tabIndex={-1}>
        {lost && <Notice kind="error"><p>{t('app.offline')}</p></Notice>}
        {route.page === 'home' && <HomePage />}
        {route.page === 'club' && <ClubPage key={route.clubId} clubId={route.clubId} />}
        {route.page === 'account' && <AccountPage />}
        {route.page === 'preferences' && <PreferencesPage />}
        {route.page === 'notFound' && <><PageTitle>{t('notFound.title')}</PageTitle><p><Link to="/">{t('notFound.back')}</Link></p></>}
      </main>
      {overlay === 'palette' && <Palette onClose={() => setOverlay(null)} />}
      {overlay === 'help' && <ShortcutHelp onClose={() => setOverlay(null)} />}
    </div>
  );
}

export const Shell = () => <MeProvider><Frame /></MeProvider>;
