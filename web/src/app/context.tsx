import { createContext, use, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type AnchorHTMLAttributes, type ReactNode } from 'react';
import { dropPush } from './push.ts';
import { ApiError, createClient, watchMatch, type Call, type LiveMessage } from '../api/client.ts';
import { createI18n, pickLocale, type I18n, type Locale } from '../i18n/index.ts';
import { applyPrefs, loadPrefs, savePrefs, type Prefs } from './prefs.ts';
import { deviceName, readToken, writeToken } from './token.ts';

// ----- navegação -----
const NAV_EVENT = 'wfe:navigate';
export function navigate(to: string): void {
  if (to !== location.pathname) history.pushState(null, '', to);
  dispatchEvent(new Event(NAV_EVENT));
}
export function usePath(): string {
  const [path, set] = useState(location.pathname);
  useEffect(() => {
    const on = () => set(location.pathname);
    addEventListener('popstate', on);
    addEventListener(NAV_EVENT, on);
    return () => { removeEventListener('popstate', on); removeEventListener(NAV_EVENT, on); };
  }, []);
  return path;
}
export function Link({ to, onClick, ...rest }: { to: string } & Omit<AnchorHTMLAttributes<HTMLAnchorElement>, 'href'>) {
  return <a {...rest} href={to} onClick={(e) => {
    onClick?.(e);
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    navigate(to);
  }} />;
}

// ----- idioma e preferências -----
interface Ui { i18n: I18n; setLocale: (l: Locale) => void; prefs: Prefs; setPrefs: (p: Partial<Prefs>) => void; say: (text: string) => void }
const UiContext = createContext<Ui | null>(null);
export function useUi(): Ui { const c = use(UiContext); if (!c) throw new Error('fora do UiProvider'); return c; }

const LOCALE_KEY = 'wfe.locale';
export function UiProvider({ children }: { children: ReactNode }) {
  const [locale, setLocaleState] = useState<Locale>(() => pickLocale([localStorage.getItem(LOCALE_KEY), ...navigator.languages]));
  const [prefs, setPrefsState] = useState(loadPrefs);
  const [said, setSaid] = useState({ text: '', n: 0 });
  const i18n = useMemo(() => createI18n(locale), [locale]);
  useLayoutEffect(() => { document.documentElement.lang = locale; }, [locale]);
  useLayoutEffect(() => applyPrefs(prefs), [prefs]);
  useEffect(() => {
    if (!said.text) return;
    const t = setTimeout(() => setSaid((s) => ({ ...s, text: '' })), 6000);
    return () => clearTimeout(t);
  }, [said.text, said.n]);
  const setLocale = useCallback((l: Locale) => { localStorage.setItem(LOCALE_KEY, l); setLocaleState(l); }, []);
  const setPrefs = useCallback((p: Partial<Prefs>) => setPrefsState((old) => { const next = { ...old, ...p }; savePrefs(next); return next; }), []);
  const say = useCallback((text: string) => setSaid((s) => ({ text, n: s.n + 1 })), []);
  return (
    <UiContext value={{ i18n, setLocale, prefs, setPrefs, say }}>
      {children}
      <div className="toast" role="status" aria-live="polite">{said.text && <p key={said.n}>{said.text}</p>}</div>
    </UiContext>
  );
}

// ----- sessão -----
export type Notice = 'sessionEnded' | 'accountDeleted' | 'stillOpen' | null;
type Watch = (o: { matchId: string; since: string | null; signal: AbortSignal; onMessage: (m: LiveMessage, id: string | null) => void }) => Promise<void>;
interface SessionState { call: Call; watch: Watch; token: string | null; notice: Notice; signIn: (loginToken: string, remember: boolean) => Promise<void>; signOut: () => Promise<void>; forget: (n: Notice) => void }
const SessionContext = createContext<SessionState | null>(null);
export function useSession(): SessionState { const c = use(SessionContext); if (!c) throw new Error('fora do SessionProvider'); return c; }

export function SessionProvider({ children }: { children: ReactNode }) {
  const { i18n: { locale, t }, say } = useUi();
  const [token, setToken] = useState(readToken);
  const [notice, setNotice] = useState<Notice>(null);
  const current = useRef(token);
  const put = useCallback((t: string | null, remember: boolean, n: Notice) => { current.current = t; writeToken(t, remember); setToken(t); setNotice(n); }, []);
  const forget = useCallback((n: Notice) => put(null, false, n), [put]);
  // Uma resposta atrasada da sessão anterior não pode derrubar a nova.
  const onUnauthenticated = useCallback((t: string) => { if (t === current.current) forget('sessionEnded'); }, [forget]);
  const call = useMemo(() => createClient({ token: () => current.current, onUnauthenticated }), [onUnauthenticated]);
  const watch = useCallback<Watch>((o) => watchMatch({ ...o, token: current.current, onUnauthenticated }), [onUnauthenticated]);
  useEffect(() => {
    // Sair ou entrar em outra aba com "continuar conectado" vale para todas.
    const on = (e: StorageEvent) => { if (e.storageArea === localStorage && e.key === 'wfe.session') { current.current = readToken(); setToken(current.current); } };
    addEventListener('storage', on);
    return () => removeEventListener('storage', on);
  }, []);
  const value = useMemo<SessionState>(() => ({
    call, watch, token, notice, forget,
    async signIn(loginToken, remember) {
      const s = await call('createSession', { body: { loginToken, device: deviceName(navigator.userAgent) } });
      // O idioma escolhido vai antes de abrir a tela, que segue o da conta.
      if (s.created) await createClient({ token: () => s.token, onUnauthenticated: () => {} })('updateMe', { body: { locale } }).catch(() => {});
      put(s.token, remember, null);
    },
    async signOut() {
      // Este aparelho esquece na hora; o servidor encerra em seguida, e a pessoa fica sabendo se ele não conseguir.
      const leaving = current.current;
      forget(null);
      dropPush();
      const old = createClient({ token: () => leaving, onUnauthenticated: () => {} });
      try { await old('deleteSession', { params: { sessionId: (await old('listSessions', {})).currentId } }); }
      catch (e) {
        if (e instanceof ApiError && e.code === 'unauthenticated') return;
        if (current.current === null) setNotice('stillOpen'); else say(t('login.stillOpen'));
      }
    },
  }), [call, watch, token, notice, forget, put, locale, say, t]);
  return <SessionContext value={value}>{children}</SessionContext>;
}
