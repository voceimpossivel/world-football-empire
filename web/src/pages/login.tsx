import type { Routes } from '../api/v1.gen.ts';
import { setTitle } from '../app/title.ts';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import type { EmailReturn, LoginProvider } from '../api/login.ts';
import { useAction } from '../app/data.ts';
import { inviteIn } from '../app/invite.ts';
import { keepSignUp, takeSignUp } from '../app/signup.ts';
import { useSession, useUi } from '../app/context.tsx';
import { LOCALES, localeCodes } from '../i18n/index.ts';
import { Button, Check, Failure, Field, Flag, Notice, Select } from '../ui/kit.tsx';

type Mode = 'signIn' | 'create' | 'reset' | 'newPassword';

/** Quem chamou e para qual mundo. Sem resposta do servidor, fica o aviso genérico. */
function Invited({ code }: { code: string }) {
  const { i18n: { t } } = useUi();
  const [card, setCard] = useState<Routes['getWorldInviteCard']['response'] | null>(null);
  useEffect(() => {
    void fetch(`/v1/world-invite-cards/${encodeURIComponent(code)}`).then(async (r) => { if (r.ok) setCard(await r.json() as Routes['getWorldInviteCard']['response']); }).catch(() => {});
  }, [code]);
  return <Notice kind="info"><p>{card ? t('login.invitedBy', card) : t('login.invited')}</p></Notice>;
}

export function Login({ provider, arrival, onDone }: { provider: LoginProvider; arrival: EmailReturn | null; onDone: () => void }) {
  const { i18n: { t, locale }, setLocale } = useUi();
  const session = useSession();
  // Quem chega por um convite quase sempre ainda não tem conta.
  const [mode, setMode] = useState<Mode>(arrival?.kind === 'reset' ? 'newPassword' : !arrival && !session.notice && inviteIn(location.pathname) ? 'create' : 'signIn');
  const [resetToken] = useState(arrival?.kind === 'reset' ? arrival.token : '');
  const [info, setInfo] = useState(arrival?.kind === 'confirmed' ? t('login.confirmed') : '');
  const [warn, setWarn] = useState(arrival?.kind === 'expired' ? t('login.linkExpired') : session.notice ? t(`login.${session.notice}`) : '');
  // O aviso pode chegar depois da tela: sair responde na hora e confirma com o servidor em seguida.
  useEffect(() => { if (session.notice) setWarn(t(`login.${session.notice}`)); }, [session.notice, t]);
  const [email, setEmail] = useState(arrival?.kind === 'confirmed' ? arrival.email ?? '' : '');
  const [password, setPassword] = useState('');
  const [show, setShow] = useState(false);
  const [remember, setRemember] = useState(false);
  const { busy, error, run, clear } = useAction();
  const title = { signIn: t('login.title'), create: t('login.createTitle'), reset: t('login.resetTitle'), newPassword: t('login.newTitle') }[mode];
  useEffect(() => { setTitle(`${title} · ${t('app.name')}`); }, [title, t]);

  const heading = useRef<HTMLHeadingElement>(null);
  const go = (m: Mode) => { setMode(m); setInfo(''); setWarn(''); setPassword(''); clear(); heading.current?.focus(); if (m === 'signIn') onDone(); };
  const enter = async (loginToken: string, keep = remember) => {
    await session.signIn(loginToken, keep);
    void provider.discard(loginToken);
  };
  // Link de confirmação aberto no mesmo navegador do cadastro: entra sem pedir a senha de novo.
  const tried = useRef(false);
  useEffect(() => {
    if (tried.current || arrival?.kind !== 'confirmed') return;
    tried.current = true;
    const mine = takeSignUp(arrival.email);
    if (mine) void run(() => enter(arrival.token, mine.remember));
  });
  const submit = (e: FormEvent) => {
    e.preventDefault();
    setInfo(''); setWarn('');
    void run(async () => {
      if (mode === 'signIn') return enter(await provider.signIn(email, password));
      if (mode === 'create') {
        const code = inviteIn(location.pathname);
        // Quem abre o link do e-mail em outro navegador volta para o convite, não só para a tela de entrar.
        const token = await provider.signUp(email, password, code ? `/join/${code}` : '/');
        if (token) return enter(token);
        keepSignUp(email, remember);
        // A senha fica: depois de abrir o link do e-mail, é só tocar em Entrar.
        go('signIn'); setPassword(password); setInfo(t('login.checkEmail', { email }));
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
    <div className="login night art">
      <header className="login-top"><p className="wordmark"><Flag /><span>{t('app.name')}</span></p></header>
      <main className="login-main" id="main">
        <div className="login-box">
          <h1 ref={heading} tabIndex={-1}>{title}</h1>
          {mode === 'signIn' && <p className="lede">{t('login.intro')}</p>}
          {inviteIn(location.pathname) && <Invited code={inviteIn(location.pathname)!} />}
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
