/** Provedor de login de mentira para testes e para experimentar sem internet. Só atende a própria máquina e não confere e-mail. */
import { generateKeyPairSync, randomUUID, sign } from 'node:crypto';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';

const body = async (req: IncomingMessage): Promise<Buffer> => { const c: Buffer[] = []; for await (const x of req) c.push(x as Buffer); return Buffer.concat(c); };

/** Mesmas rotas e respostas do serviço de login do Supabase usadas pela interface. */
export function loginService({ confirmsEmail = true } = {}) {
  const keys = generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const users = new Map<string, { sub: string; password: string }>();
  const discarded: string[] = [], recovered: string[] = [];
  const b64 = (v: unknown) => Buffer.from(JSON.stringify(v)).toString('base64url');
  const issue = (sub: string, email?: string): string => {
    const now = Math.floor(Date.now() / 1000);
    const head = `${b64({ alg: 'ES256', kid: 'k1' })}.${b64({ iss: 'test', aud: 'authenticated', sub, ...(email && { email }), iat: now, exp: now + 3600, jti: randomUUID() })}`;
    return `${head}.${sign('sha256', Buffer.from(head), { key: keys.privateKey, dsaEncoding: 'ieee-p1363' }).toString('base64url')}`;
  };
  const subOf = (t: string) => (JSON.parse(Buffer.from(t.split('.')[1]!, 'base64url').toString()) as { sub: string }).sub;
  const handle = async (req: IncomingMessage, res: ServerResponse, path: string) => {
    const send = (status: number, v?: unknown) => res.writeHead(status, { 'content-type': 'application/json' }).end(v === undefined ? '' : JSON.stringify(v));
    if (path === '/.well-known/jwks.json') return send(200, { keys: [{ ...keys.publicKey.export({ format: 'jwk' }), kid: 'k1', alg: 'ES256' }] });
    if (req.headers['apikey'] !== 'chave-publica') return send(401, { error_code: 'no_authorization' });
    const raw = (await body(req)).toString();
    const b = (raw ? JSON.parse(raw) : {}) as { email?: string; password?: string };
    const bearer = req.headers.authorization?.slice(7) ?? '';
    const u = users.get(b.email ?? '');
    switch (path) {
      case '/token': return u && u.password === b.password ? send(200, { access_token: issue(u.sub, b.email) }) : send(400, { code: 400, error_code: 'invalid_credentials' });
      case '/signup': {
        if (!u) users.set(b.email!, { sub: `novo-${b.email}`, password: b.password! });
        // Sem confirmação por e-mail, o Supabase já devolve a sessão; conta que existe com outra senha não entra.
        const now = users.get(b.email!)!;
        return !confirmsEmail && now.password === b.password ? send(200, { access_token: issue(now.sub) }) : send(200, { id: randomUUID() });
      }
      case '/recover': recovered.push(b.email!); return send(200, {});
      case '/user': for (const x of users.values()) if (x.sub === subOf(bearer)) x.password = b.password!; return send(200, {});
      case '/logout': discarded.push(bearer); return send(204);
      default: return send(404, {});
    }
  };
  return { users, discarded, recovered, issue, handle };
}

// scripts/play.sh local: as contas somem ao fechar, mas criar de novo com o mesmo e-mail volta ao mesmo clube.
if (import.meta.main) {
  const login = loginService({ confirmsEmail: false });
  createServer((req, res) => {
    const path = new URL(req.url!, 'http://x').pathname;
    if (!path.startsWith('/login/auth/v1')) return void res.writeHead(404).end();
    login.handle(req, res, path.slice('/login/auth/v1'.length)).catch(() => res.destroy());
  }).listen(Number(process.argv[2]), '127.0.0.1');
}
