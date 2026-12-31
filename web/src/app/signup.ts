/**
 * O cadastro pedido neste navegador e ainda sem confirmar. É o que permite entrar direto pelo link do e-mail sem que um link
 * de outra pessoa abra sessão: só vale o link cuja conta tem o mesmo e-mail que foi digitado aqui. A senha não é guardada.
 */
const KEY = 'wfe.signup', VALID_MS = 24 * 3600 * 1000;
export function keepSignUp(email: string, remember: boolean, now = Date.now()): void {
  try { localStorage.setItem(KEY, JSON.stringify({ email, remember, at: now })); } catch { /* sem armazenamento, a pessoa entra com a senha */ }
}
/** Se o link é deste cadastro, devolve a escolha de continuar conectado e esquece o cadastro: vale uma vez. */
export function takeSignUp(email: string | null, now = Date.now()): { remember: boolean } | null {
  try {
    const p = JSON.parse(localStorage.getItem(KEY) ?? 'null') as { email?: unknown; remember?: unknown; at?: unknown } | null;
    if (!email || typeof p?.email !== 'string' || typeof p.at !== 'number' || p.email.trim().toLowerCase() !== email.toLowerCase() || now - p.at > VALID_MS) return null;
    localStorage.removeItem(KEY);
    return { remember: p.remember === true };
  } catch { return null; }
}
