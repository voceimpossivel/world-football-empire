import { ptBR, type Key, type Messages } from './pt-BR.ts';
import { en } from './en.ts';
import { es } from './es.ts';

export type { Key };
/** Para acrescentar um idioma: um arquivo novo, uma linha aqui e o código em ProfilePatch no backend. */
export const LOCALES = { 'pt-BR': { name: 'Português', messages: ptBR }, en: { name: 'English', messages: en }, es: { name: 'Español', messages: es } } satisfies Record<string, { name: string; messages: Messages }>;
export type Locale = keyof typeof LOCALES;
export const localeCodes = Object.keys(LOCALES) as Locale[];

export function pickLocale(wanted: readonly (string | null | undefined)[]): Locale {
  for (const w of wanted) {
    if (!w) continue;
    const hit = localeCodes.find((l) => l.toLowerCase() === w.toLowerCase()) ?? localeCodes.find((l) => l.split('-')[0] === w.split('-')[0]!.toLowerCase());
    if (hit) return hit;
  }
  return 'pt-BR';
}

const STEPS: [Intl.RelativeTimeFormatUnit, number][] = [['day', 86_400], ['hour', 3600], ['minute', 60]];

export function createI18n(locale: Locale) {
  const messages: Messages = LOCALES[locale].messages;
  const dateTime = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' });
  const date = new Intl.DateTimeFormat(locale, { dateStyle: 'long' });
  const time = new Intl.DateTimeFormat(locale, { timeStyle: 'medium' });
  const relative = new Intl.RelativeTimeFormat(locale, { numeric: 'auto' });
  return {
    locale,
    t: (key: Key, vars: Record<string, string | number> = {}): string => messages[key].replace(/\{(\w+)\}/g, (all, k: string) => (k in vars ? String(vars[k]) : all)),
    dateTime: (iso: string | number) => dateTime.format(new Date(iso)),
    date: (iso: string | number) => date.format(new Date(iso)),
    time: (iso: string | number) => time.format(new Date(iso)),
    ago(iso: string, now = Date.now()): string {
      const s = Math.min(0, Math.round((new Date(iso).getTime() - now) / 1000));
      for (const [unit, size] of STEPS) if (-s >= size) return relative.format(Math.trunc(s / size), unit);
      return relative.format(0, 'second');
    },
  };
}
export type I18n = ReturnType<typeof createI18n>;
