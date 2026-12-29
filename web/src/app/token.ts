/** Guarda o token da sessão. Sem "continuar conectado", ele some quando a aba fecha. */
const KEY = 'wfe.session';
export const readToken = (): string | null => sessionStorage.getItem(KEY) ?? localStorage.getItem(KEY);
export function writeToken(token: string | null, remember = false): void {
  // Esquecer vale só para a sessão em uso: a guardada por outra aba, talvez de outra conta, fica.
  const from = sessionStorage.getItem(KEY) === null ? localStorage : sessionStorage;
  if (!token) from.removeItem(KEY);
  else if (remember) { sessionStorage.removeItem(KEY); localStorage.setItem(KEY, token); }
  else sessionStorage.setItem(KEY, token);
}

/** Nome mostrado na lista de aparelhos, só com navegador e sistema. */
export function deviceName(ua: string): string {
  const browser = /Edg\//.test(ua) ? 'Edge' : /OPR\//.test(ua) ? 'Opera' : /Firefox\//.test(ua) ? 'Firefox' : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : 'Web';
  const os = /Android/.test(ua) ? 'Android' : /iPhone|iPad/.test(ua) ? 'iOS' : /Windows/.test(ua) ? 'Windows' : /Mac OS X/.test(ua) ? 'macOS' : /Linux/.test(ua) ? 'Linux' : '';
  return os ? `${browser}, ${os}` : browser;
}
