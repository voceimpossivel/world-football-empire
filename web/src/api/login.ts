/** Provedor de login. O backend só conhece OpenID Connect; o que é próprio do Supabase fica neste arquivo. */
export type LoginFailure = 'invalid_credentials' | 'email_not_confirmed' | 'weak_password' | 'same_password' | 'signup_disabled' | 'too_many' | 'link_expired' | 'unavailable' | 'failed';

export class LoginError extends Error {
  readonly code: LoginFailure;
  constructor(code: LoginFailure) { super(code); this.code = code; }
}

export interface LoginProvider {
  signIn(email: string, password: string): Promise<string>;
  /** Devolve o token se o provedor não exigir confirmação; null se um e-mail foi enviado. `to`: onde o link do e-mail deve abrir. */
  signUp(email: string, password: string, to?: string): Promise<string | null>;
  requestReset(email: string): Promise<void>;
  setPassword(resetToken: string, password: string): Promise<void>;
  /** A sessão do jogo é nossa; a do provedor é encerrada assim que cumpre o papel. */
  discard(token: string): Promise<void>;
}

export interface Config { login: { kind: 'supabase'; url: string; publishableKey: string } }

export function parseConfig(v: unknown): Config {
  const l = (v as Partial<Config> | null)?.login;
  if (l?.kind !== 'supabase' || typeof l.publishableKey !== 'string' || !URL.canParse(l.url)) throw new Error('config.json inválido');
  return { login: { kind: l.kind, url: l.url.replace(/\/+$/, ''), publishableKey: l.publishableKey } };
}

const CODES: Record<string, LoginFailure> = {
  invalid_credentials: 'invalid_credentials', email_not_confirmed: 'email_not_confirmed', weak_password: 'weak_password', same_password: 'same_password',
  signup_disabled: 'signup_disabled', email_provider_disabled: 'signup_disabled', over_request_rate_limit: 'too_many', over_email_send_rate_limit: 'too_many',
  bad_jwt: 'link_expired', session_not_found: 'link_expired', session_expired: 'link_expired', otp_expired: 'link_expired',
};

export function supabaseLogin(c: Config['login'], origin: string, send: typeof fetch = (...a) => fetch(...a)): LoginProvider {
  const call = async (method: string, path: string, body: unknown, token?: string): Promise<Record<string, unknown>> => {
    let r: Response;
    try {
      r = await send(`${c.url}/auth/v1/${path}`, {
        method, credentials: 'omit', signal: AbortSignal.timeout(15_000),
        headers: { apikey: c.publishableKey, 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
    } catch { throw new LoginError('unavailable'); }
    const j = (await r.json().catch(() => ({}))) as Record<string, unknown>;
    if (r.ok) return j;
    const code = String(j['error_code'] ?? j['code'] ?? '');
    throw new LoginError(CODES[code] ?? (r.status === 429 ? 'too_many' : r.status >= 500 ? 'unavailable' : 'failed'));
  };
  const back = `redirect_to=${encodeURIComponent(`${origin}/`)}`;
  const tokenOf = (j: Record<string, unknown>) => (typeof j['access_token'] === 'string' ? j['access_token'] : null);
  return {
    async signIn(email, password) {
      const t = tokenOf(await call('POST', 'token?grant_type=password', { email, password }));
      if (!t) throw new LoginError('failed');
      return t;
    },
    // O endereço só é aceito pelo Supabase se estiver na lista de retornos dele; fora dela, o link abre o endereço principal.
    signUp: async (email, password, to = '/') => tokenOf(await call('POST', `signup?redirect_to=${encodeURIComponent(`${origin}${to}`)}`, { email, password })),
    requestReset: async (email) => { await call('POST', `recover?${back}`, { email }); },
    setPassword: async (token, password) => { await call('PUT', 'user', { password }, token); },
    discard: async (token) => { await call('POST', 'logout?scope=local', undefined, token).catch(() => {}); },
  };
}

export type EmailReturn = { kind: 'reset'; token: string } | { kind: 'confirmed'; token: string; email: string | null } | { kind: 'expired' };

/** O e-mail escrito no token, sem conferir a assinatura: quem confere é o servidor, quando o token é usado. */
function emailIn(token: string): string | null {
  try {
    const email = (JSON.parse(atob(token.split('.')[1]!.replace(/-/g, '+').replace(/_/g, '/'))) as { email?: unknown }).email;
    return typeof email === 'string' ? email : null;
  } catch { return null; }
}

/**
 * Lê o que o link do e-mail trouxe no fragmento do endereço. Um link de confirmação só abre sessão sozinho no navegador
 * que pediu aquele cadastro (app/signup.ts): senão, quem recebe um link de terceiros entraria, sem perceber, na conta de quem o enviou.
 */
export function readEmailReturn(hash: string): EmailReturn | null {
  const p = new URLSearchParams(hash.replace(/^#/, ''));
  if (p.has('error') || p.has('error_code')) return { kind: 'expired' };
  const token = p.get('access_token');
  if (!token) return null;
  return p.get('type') === 'recovery' ? { kind: 'reset', token } : { kind: 'confirmed', token, email: emailIn(token) };
}
