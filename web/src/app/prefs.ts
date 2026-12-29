export interface Prefs { theme: 'system' | 'light' | 'dark'; contrast: boolean; scale: number; motion: boolean; keys: boolean; notify: boolean; /** Campo em 3D nas partidas ao vivo. */ pitch: boolean; /** Som na partida em 3D. */ sound: boolean }
export const SCALES = [90, 100, 115, 130, 150, 200];
const KEY = 'wfe.prefs';
const defaults: Prefs = { theme: 'dark', contrast: false, scale: 100, motion: false, keys: true, notify: false, pitch: true, sound: false };

/** Preferências deste aparelho. Valor estranho no armazenamento volta ao padrão, campo a campo. */
export function parsePrefs(raw: string | null): Prefs {
  let v: Partial<Record<keyof Prefs, unknown>> = {};
  try { const j: unknown = JSON.parse(raw ?? '{}'); if (j && typeof j === 'object') v = j; } catch { /* padrão */ }
  const bool = (k: 'contrast' | 'motion' | 'keys' | 'notify' | 'pitch' | 'sound') => (typeof v[k] === 'boolean' ? (v[k] as boolean) : defaults[k]);
  return {
    theme: v.theme === 'light' || v.theme === 'dark' || v.theme === 'system' ? v.theme : defaults.theme,
    scale: SCALES.includes(v.scale as number) ? (v.scale as number) : defaults.scale,
    contrast: bool('contrast'), motion: bool('motion'), keys: bool('keys'), notify: bool('notify'), pitch: bool('pitch'), sound: bool('sound'),
  };
}

export const loadPrefs = (): Prefs => parsePrefs(localStorage.getItem(KEY));
export const savePrefs = (p: Prefs): void => localStorage.setItem(KEY, JSON.stringify(p));

export function applyPrefs(p: Prefs, root: HTMLElement = document.documentElement): void {
  root.dataset['theme'] = p.theme;
  root.dataset['contrast'] = p.contrast ? 'high' : 'normal';
  root.dataset['motion'] = p.motion ? 'reduced' : 'normal';
  root.style.setProperty('--scale', String(p.scale / 100));
}
