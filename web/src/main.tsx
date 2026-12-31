import { dropOldSignUp } from './app/signup.ts';
import { Component, StrictMode, Suspense, use, useState, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource-variable/archivo/wdth.css';
import './ui/style.css';
import { parseConfig, readEmailReturn, supabaseLogin, type LoginProvider } from './api/login.ts';
import { SessionProvider, UiProvider, useSession, useUi } from './app/context.tsx';
import { applyPrefs, loadPrefs } from './app/prefs.ts';
import { inviteIn, keepInvite } from './app/invite.ts';
import { Shell } from './app/shell.tsx';
import { Login } from './pages/login.tsx';
import { Button, Notice } from './ui/kit.tsx';

applyPrefs(loadPrefs());
// O token do e-mail sai do endereço antes de qualquer outra coisa.
dropOldSignUp();
const arrival = readEmailReturn(location.hash);
if (arrival) history.replaceState(null, '', location.pathname);

const invited = inviteIn(location.pathname);
if (invited) keepInvite(invited);

const provider: Promise<LoginProvider | null> = fetch('/config.json', { cache: 'no-cache' })
  .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
  .then((j: unknown) => supabaseLogin(parseConfig(j).login, location.origin))
  .catch((e: unknown) => { console.error('config.json', e); return null; });

function App() {
  const { token } = useSession();
  const { i18n: { t } } = useUi();
  const login = use(provider);
  const [back, setBack] = useState(arrival);
  // Quem chega para trocar a senha vê o formulário mesmo com sessão aberta.
  if (token && back?.kind !== 'reset') return <Shell key={token} />;
  if (!login) return <main className="plain"><Notice kind="error"><p>{t('app.configError')}</p><Button onClick={() => location.reload()}>{t('app.reload')}</Button></Notice></main>;
  return <Login provider={login} arrival={back} onDone={() => setBack(null)} />;
}

class Boundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  override state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  override render() { return this.state.failed ? <Crash /> : this.props.children; }
}
function Crash() {
  const { i18n: { t } } = useUi();
  return <main className="plain"><Notice kind="error"><p>{t('app.crash')}</p><Button onClick={() => location.reload()}>{t('app.reload')}</Button></Notice></main>;
}

createRoot(document.getElementById('root')!).render(
  <StrictMode><UiProvider><Boundary><SessionProvider><Suspense fallback={null}><App /></Suspense></SessionProvider></Boundary></UiProvider></StrictMode>,
);
