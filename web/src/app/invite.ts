/** O código de um convite aberto sem estar logado. Fica no aparelho até a pessoa entrar: confirmar o e-mail abre o site em outra aba, sem o endereço. */
const KEY = 'wfe.invite';
const CODE = /^\/join\/([0-9A-Za-z-]{1,20})\/?$/;
export const inviteIn = (path: string): string | null => CODE.exec(path)?.[1] ?? null;
export function keepInvite(code: string): void { try { localStorage.setItem(KEY, code); } catch { /* sem armazenamento, vale o endereço */ } }
export function keptInvite(): string | null { try { return localStorage.getItem(KEY); } catch { return null; } }
export function dropInvite(): void { try { localStorage.removeItem(KEY); } catch { /* nada foi guardado */ } }
