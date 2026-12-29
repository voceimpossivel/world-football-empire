import { setTitle } from '../app/title.ts';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import type { EmailReturn, LoginProvider } from '../api/login.ts';
import { useAction } from '../app/data.ts';
import { useSession, useUi } from '../app/context.tsx';
import { LOCALES, localeCodes } from '../i18n/index.ts';
import { Button, Check, Failure, Field, Flag, Notice, Select } from '../ui/kit.tsx';

type Mode = 'signIn' | 'create' | 'reset' | 'newPassword';

export function Login({ provider, arrival, onDone }: { provider: LoginProvider; arrival: EmailReturn | null; onDone: () => void }) {
  const { i18n: { t, locale }, setLocale } = useUi();
  const session = useSession();
  const [mode, setMode] = useState<Mode>(arrival?.kind === 'reset' ? 'newPassword' : 'signIn');
  const [resetToken] = useState(arrival?.kind === 'reset' ? arrival.token : '');
  const [info, setInfo] = useState(arrival?.kind === 'confirmed' ? t('login.confirmed') : '');
  const [warn, setWarn] = useState(arrival?.kind === 'expired' ? t('login.linkExpired') : session.notice ? t(`login.${session.notice}`) : '');
  // O aviso pode chegar depois da tela: sair responde na hora e confirma com o servidor em seguida.
  useEffect(() => { if (session.notice) setWarn(t(`login.${session.notice}`)); }, [session.notice, t]);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [show, setShow] = useState(false);
  const [remember, setRemember] = useState(false);
  const { busy, error, run, clear } = useAction();
  const title = { signIn: t('login.title'), create: t('login.createTitle'), reset: t('login.resetTitle'), newPassword: t('login.newTitle') }[mode];
  useEffect(() => { setTitle(`${title} · ${t('app.name')}`); }, [title, t]);

  const heading = useRef<HTMLHeadingElement>(null);
  const go = (m: Mode) => { setMode(m); setInfo(''); setWarn(''); setPassword(''); clear(); heading.current?.focus(); if (m === 'signIn') onDone(); };
  const enter = async (loginToken: string) => {
    await session.signIn(loginToken, remember);
    void provider.discard(loginToken);
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    setInfo(''); setWarn('');
    void run(async () => {
      if (mode === 'signIn') return enter(await provider.signIn(email, password));
      if (mode === 'create') {
        const token = await provider.signUp(email, password);
        if (token) return enter(token);
        go('signIn'); setInfo(t('login.checkEmail', { email }));
      } else if (mode === 'reset') {
        await provider.requestReset(email);
        go('signIn'); setInfo(t('login.resetSent', { email }));
      } else {
        await provider.setPassword(resetToken, password);
        void provider.discard(resetToken);
        // Com sessão aberta, a tela do clube esconderia a confirmação, e a senha nova nunca seria usada.
        if (session.token) await session.signOut();
        go('signIn'); setInfo(t('login.passwordChanged'));
      }
    });
  };

  return (
    <div className="login">
      <header className="login-side">
        <div className="brand"><Flag /><span>{t('app.name')}</span></div>
        <svg className="pitch" viewBox="0 0 400 600" preserveAspectRatio="xMidYMax slice" aria-hidden="true">
          <path className="grass" d="M0 330h400v270H0z" /><path className="mown" d="M80 330h55L70 600H-60zM190 330h55l25 270H140zM300 330h55l125 270H345z" />
          <path className="light" d="M70 150 250 600H-120zM330 150 520 600H150z" />
          <path className="tower" d="M70 330V170M330 330V170M35 170h70M295 170h70" />
          {[42, 56, 70, 84, 98, 302, 316, 330, 344, 358].map((x) => <g key={x}><circle cx={x} cy="142" r="5" /><circle cx={x} cy="157" r="5" /></g>)}
          <path d="M0 330h400M200 330v270M60 465a140 48 0 1 0 280 0a140 48 0 1 0-280 0" />
        </svg>
      </header>
      <main className="login-main" id="main">
        <div className="login-box">
          <h1 ref={heading} tabIndex={-1}>{title}</h1>
          {mode === 'signIn' && <p className="lede">{t('login.intro')}</p>}
          {info && <Notice kind="info"><p>{info}</p></Notice>}
          {warn && <Notice kind="error"><p>{warn}</p></Notice>}
          <Failure error={error} />
          <form onSubmit={submit}>
            {mode !== 'newPassword' && <Field label={t('login.email')} type="email" name="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} />}
            {mode !== 'reset' && <>
              <Field label={t(mode === 'newPassword' ? 'login.newPassword' : 'login.password')} type={show ? 'text' : 'password'} name="password" required value={password}
                autoComplete={mode === 'signIn' ? 'current-password' : 'new-password'} minLength={mode === 'signIn' ? undefined : 8}
                hint={mode === 'signIn' ? undefined : t('login.passwordHint')} onChange={(e) => setPassword(e.target.value)} />
              <Check label={t('login.showPassword')} checked={show} onChange={setShow} />
            </>}
            {(mode === 'signIn' || mode === 'create') && <Check label={t('login.remember')} checked={remember} onChange={setRemember} />}
            <Button type="submit" kind="primary" busy={busy}>{t({ signIn: 'login.submit', create: 'login.createSubmit', reset: 'login.resetSubmit', newPassword: 'login.newSubmit' }[mode] as 'login.submit')}</Button>
          </form>
          <p className="login-links">
            {mode === 'signIn' && <><Button kind="quiet" onClick={() => go('create')}>{t('login.toCreate')}</Button><Button kind="quiet" onClick={() => go('reset')}>{t('login.toReset')}</Button></>}
            {mode !== 'signIn' && <Button kind="quiet" onClick={() => go('signIn')}>{t('login.toSignIn')}</Button>}
          </p>
        </div>
        <Select label={t('prefs.language')} value={locale} options={localeCodes.map((l) => [l, LOCALES[l].name])} onChange={setLocale} />
      </main>
    </div>
  );
}
