import { createRemoteJWKSet, errors, jwtVerify } from 'jose';
import { AppError } from '../../platform/errors.ts';

export type LoginVerifier = (token: string) => Promise<{ issuer: string; subject: string }>;
export interface OidcConfig { issuer: string; audience: string; jwksUrl: string }

const MAX_AGE = '10m';

/** Aceita qualquer provedor OpenID Connect com chaves públicas. Só assinatura assimétrica. */
export function oidcVerifier(c: OidcConfig): LoginVerifier {
  const keys = createRemoteJWKSet(new URL(c.jwksUrl), { timeoutDuration: 5000 });
  return async (token) => {
    try {
      const { payload } = await jwtVerify(token, keys, {
        issuer: c.issuer, audience: c.audience, algorithms: ['RS256', 'ES256', 'EdDSA'],
        maxTokenAge: MAX_AGE, clockTolerance: 30, requiredClaims: ['sub', 'exp', 'iat'],
      });
      if (!payload.sub) throw new AppError('login_token_invalid');
      return { issuer: c.issuer, subject: payload.sub };
    } catch (e) {
      if (e instanceof AppError) throw e;
      // Chaves fora do ar não são culpa do token: o cliente deve tentar de novo.
      const invalid = e instanceof errors.JOSEError && !(e instanceof errors.JWKSTimeout) && e.code !== 'ERR_JOSE_GENERIC';
      throw new AppError(invalid ? 'login_token_invalid' : 'login_unavailable');
    }
  };
}
