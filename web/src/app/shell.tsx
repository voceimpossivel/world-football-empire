import { useEffect, useRef, useState , type ReactNode } from 'react';
import { localeCodes, type Locale } from '../i18n/index.ts';
import { AccountPage } from '../pages/account.tsx';
import { RoomCount } from '../pages/dashboard.tsx';
import { ClubPage, canOpen } from '../pages/club.tsx';
import { EditionPage } from '../pages/competitions.tsx';
import { HomePage } from '../pages/home.tsx';
import { MatchPage } from '../pages/match.tsx';
import { OperationsAuditPage, OperationsMatchPage, OperationsPage, OperationsWorldsPage } from '../pages/operations.tsx';
import { PlayerPage } from '../pages/player.tsx';
import { PreferencesPage } from '../pages/preferences.tsx';
import { ChampionshipsPage } from '../pages/championships.tsx';
import { NationPage, NationsPage } from '../pages/nations.tsx';
import { UniversesPage } from '../pages/universes.tsx';
import { Crest, colours } from '../ui/club.tsx';
import { Dialog, Flag, Icon, Notice, PageTitle, Select, type IconName } from '../ui/kit.tsx';
import { Link, navigate, usePath, useSession, useUi } from './context.tsx';
import { LiveNow } from './live-now.tsx';
import { HomeDecisions } from '../pages/home.tsx';
import { MeProvider, useMe, type MyClub } from './me.tsx';
import { SECTIONS, href, matchPath, type Section } from './paths.ts';
import { plain } from './game.ts';
import { keptInvite } from './invite.ts';
import { TimeBar } from './time.tsx';
import { WorldsProvider } from './worlds.tsx';
import { JoinPage, NewWorldPage, WorldsPage } from '../pages/worlds.tsx';

interface Destination { to: string; label: string; icon: IconName }
const SECTION_ICON: Record<Section, IconName> = { overview: 'club', squad: 'squad', lineup: 'lineup', daily: 'daily', training: 'training', academy: 'academy', fixtures: 'fixtures', competitions: 'competitions', transfers: 'transfers', contracts: 'contracts', finance: 'finance', stadium: 'stadium', news: 'news', history: 'history', summary: 'competitions' };
/** Um jogo se comanda por assunto, não por uma lista corrida. */
const GROUPS: readonly (readonly ['club' | 'team' | 'season' | 'business', readonly Section[]])[] = [
  ['club', ['overview', 'history']], ['team', ['squad', 'lineup', 'daily', 'training', 'academy']], ['season', ['fixtures', 'competitions', 'news', 'summary']], ['business', ['transfers', 'contracts', 'finance', 'stadium']],
];
/** No celular, o que mais se abre fica ao alcance do polegar; o resto continua no menu. */
const QUICK: readonly Section[] = ['squad', 'lineup', 'fixtures', 'competitions'];
/** Telas de um clube que a pessoa pode abrir. */
function useSections(): (c: MyClub) => Destination[] {
  const { i18n: { t } } = useUi();
  return (c) => SECTIONS.filter((s) => canOpen(c, s)).map((s) => ({ to: href.club(c.id, s), label: t(`section.${s}`), icon: SECTION_ICON[s] }));
}

const BEAT = 20_000;
/** Avisa a presença enquanto a aba está visível. Também é o sinal de que o servidor responde. */
function usePresence(status: 'online' | 'busy'): boolean {
  const { call } = useSession();
  const [lost, setLost] = useState(false);
  // Um aviso por vez: atrasado na rede, o anterior chegaria depois e apagaria a escolha nova.
  const last = useRef<Promise<void>>(Promise.resolve());
  useEffect(() => {
    let alive = true;
    const beat = () => {
      if (document.hidden) return;
      last.current = last.current.then(async () => {
        if (!alive) return;
        const e = await call('setPresence', { body: { status } }).then(() => null, (x: { code?: string }) => x);
        if (alive) setLost(e?.code === 'offline');
      });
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
  const { profile, clubs } = useMe();
  const sections = useSections();
  const all: Destination[] = [
    { to: href.home(), label: t('nav.home'), icon: 'home' },
    ...clubs.flatMap((c) => sections(c).map((d): Destination => ({ ...d, label: d.to === href.club(c.id) ? c.name : `${c.name}: ${d.label}` }))),
    { to: href.worlds(), label: t('worlds.title'), icon: 'world' }, { to: href.championships(), label: t('champs.title'), icon: 'competitions' }, { to: href.nations(), label: t('nations.title'), icon: 'nations' }, { to: href.universes(), label: t('universes.title'), icon: 'club' }, { to: href.account(), label: t('nav.account'), icon: 'account' }, { to: href.preferences(), label: t('nav.preferences'), icon: 'preferences' },
    ...(profile.operator ? [{ to: href.operations(), label: t('ops.title'), icon: 'operations' } as const] : []),
  ];
  const [query, setQuery] = useState('');
  const [at, setAt] = useState(0);
  const found = all.filter((d) => plain(d.label).includes(plain(query)));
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
  const { profile, clubs } = useMe();
  const sections = useSections();
  const path = usePath();
  const route = matchPath(path);
  // Ao abrir um atleta ou uma partida, o menu continua no clube de onde a pessoa veio.
  const lastClub = useRef<string | null>(localStorage.getItem('wfe.lastClub'));
  if (route.page === 'club' && clubs.some((c) => c.id === route.clubId)) lastClub.current = route.clubId;
  // Guardado no aparelho: quem tem clube em dois mundos volta ao último, mesmo depois de recarregar.
  useEffect(() => { if (lastClub.current) localStorage.setItem('wfe.lastClub', lastClub.current); });
  const open = clubs.find((c) => c.id === lastClub.current) ?? clubs[0];
  const item = (d: Destination, on = d.to === path, extra: ReactNode = null) => <li key={d.to}><Link to={d.to} aria-current={on ? 'page' : undefined}><Icon name={d.icon} />{d.label}{extra}</Link></li>;
  const [status, setStatus] = useState<'online' | 'busy'>('online');
  const lost = usePresence(status);
  const [overlay, setOverlay] = useState<'palette' | 'help' | null>(null);
  const [menu, setMenu] = useState(false);
  useShortcuts(setOverlay);
  // No celular o menu cobre a tela: Esc fecha e devolve o foco ao botão.
  const opener = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!menu) return;
    const on = (e: KeyboardEvent) => { if (e.key === 'Escape' && !document.querySelector('dialog[open]')) { setMenu(false); opener.current?.focus(); } };
    addEventListener('keydown', on);
    return () => removeEventListener('keydown', on);
  }, [menu]);

  // O idioma da conta manda, uma vez, ao entrar.
  const synced = useRef(false);
  useEffect(() => {
    if (synced.current) return;
    synced.current = true;
    if (localeCodes.includes(profile.locale as Locale)) setLocale(profile.locale as Locale);
  }, [profile.locale, setLocale]);

  // Quem abriu um convite antes de entrar volta a ele, também depois de confirmar o e-mail em outra aba.
  useEffect(() => { const code = keptInvite(); if (code) navigate(href.join(code)); }, []);

  const last = useRef(path);
  useEffect(() => {
    if (last.current === path) return;
    last.current = path;
    setMenu(false);
    scrollTo(0, 0);
  }, [path]);

  return (
    <div className="shell">
      <a className="skip" href="#main" onClick={(e) => { e.preventDefault(); document.getElementById('main')?.focus(); }}>{t('app.skip')}</a>
      <header className={`side ${menu ? 'open' : ''}`}>
        <div className="side-top">
          <Link to="/" className="brand"><Flag /><span>{t('app.name')}</span></Link>
          <button ref={opener} type="button" className="menu-btn" aria-expanded={menu} aria-controls="side-body" onClick={() => setMenu(!menu)}><Icon name={menu ? 'close' : 'menu'} />{t(menu ? 'nav.close' : 'nav.menu')}{!menu && open && canOpen(open, 'daily') && <RoomCount clubId={open.id} />}</button>
        </div>
        <div className="side-body" id="side-body">
          <button type="button" className="search-btn" aria-keyshortcuts="Control+K Meta+K" onClick={() => setOverlay('palette')}><Icon name="search" />{t('nav.goTo')}<kbd>{modKey} K</kbd></button>
          <nav aria-label={t('nav.label')}>
            <ul>
              {item({ to: href.home(), label: t('nav.home'), icon: 'home' })}
              {clubs.map((c) => (c === open
                ? <li key={c.id} className="nav-club" style={colours(c)}><p className="nav-crest"><Crest club={c} size="m" /><span>{c.name}</span></p><ul>{GROUPS.map(([group, of]) => {
                  const shown = sections(c).filter((d) => of.some((s) => d.to === href.club(c.id, s)));
                  return shown.length ? <li key={group}><p className="nav-group">{t(`nav.group.${group}`)}</p><ul>{shown.map((d) => item(d, d.to === path || (d.to !== href.club(c.id) && path.startsWith(`${d.to}/`)), d.to === href.club(c.id, 'daily') ? <RoomCount clubId={c.id} /> : null))}</ul></li> : null;
                })}</ul></li>
                : item({ to: href.club(c.id), label: c.name, icon: 'club' })))}
              <li><p className="nav-group">{t('nav.group.game')}</p><ul>
                {item({ to: href.worlds(), label: t('worlds.title'), icon: 'world' }, path.startsWith(href.worlds()))}
                {item({ to: href.championships(), label: t('champs.title'), icon: 'competitions' }, path === href.championships() || path.startsWith('/edition/'))}
                {item({ to: href.nations(), label: t('nations.title'), icon: 'nations' }, path === href.nations() || path.startsWith('/nation/'))}
                {item({ to: href.universes(), label: t('universes.title'), icon: 'club' }, path.startsWith(href.universes()))}
                {item({ to: href.account(), label: t('nav.account'), icon: 'account' })}
                {item({ to: href.preferences(), label: t('nav.preferences'), icon: 'preferences' })}
                {profile.operator && item({ to: href.operations(), label: t('ops.title'), icon: 'operations' }, path.startsWith(href.operations()))}
              </ul></li>
            </ul>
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
        <LiveNow />
        {route.page === 'home' && <HomeDecisions />}
        {open && route.page !== 'match' && route.page !== 'worlds' && <TimeBar key={open.universeId} open={open} home={route.page === 'home'} overview={route.page === 'club' && route.section === 'overview'} />}
        {route.page === 'home' && <HomePage />}
        {route.page === 'club' && <ClubPage key={route.clubId} clubId={route.clubId} section={route.section} teamId={route.teamId} />}
        {route.page === 'championships' && <ChampionshipsPage />}
        {route.page === 'nations' && <NationsPage />}
        {route.page === 'nation' && <NationPage key={route.teamId} teamId={route.teamId} />}
        {route.page === 'universes' && <UniversesPage key={route.universeId} at={route.universeId} />}
        {route.page === 'worlds' && <WorldsPage />}
        {route.page === 'newWorld' && <NewWorldPage key={route.mode} mode={route.mode} />}
        {route.page === 'join' && <JoinPage key={route.code} code={route.code} />}
        {route.page === 'player' && <PlayerPage key={route.playerId} playerId={route.playerId} />}
        {route.page === 'edition' && <EditionPage key={route.editionId} editionId={route.editionId} view={route.view} />}
        {route.page === 'match' && <MatchPage key={route.matchId} matchId={route.matchId} />}
        {route.page === 'account' && <AccountPage />}
        {route.page === 'preferences' && <PreferencesPage />}
        {route.page === 'operations' && <OperationsPage />}
        {route.page === 'operationsWorlds' && <OperationsWorldsPage />}
        {route.page === 'operationsAudit' && <OperationsAuditPage />}
        {route.page === 'operationsMatch' && <OperationsMatchPage key={route.matchId} matchId={route.matchId} />}
        {route.page === 'notFound' && <><PageTitle>{t('notFound.title')}</PageTitle><p><Link to="/">{t('notFound.back')}</Link></p></>}
      </main>
      {open && (
        <nav className="tabbar" aria-label={t('nav.quick')}><ul>
          {[{ to: href.home(), label: t('nav.home'), icon: 'home' } as Destination, ...sections(open).filter((d) => QUICK.some((s) => d.to === href.club(open.id, s)))].map((d) => <li key={d.to}><Link to={d.to} aria-current={path === d.to || (d.to !== '/' && path.startsWith(`${d.to}/`)) ? 'page' : undefined}><Icon name={d.icon} /><span>{d.label}</span></Link></li>)}
        </ul></nav>
      )}
      {overlay === 'palette' && <Palette onClose={() => setOverlay(null)} />}
      {overlay === 'help' && <ShortcutHelp onClose={() => setOverlay(null)} />}
    </div>
  );
}

export const Shell = () => <MeProvider><WorldsProvider><Frame /></WorldsProvider></MeProvider>;
