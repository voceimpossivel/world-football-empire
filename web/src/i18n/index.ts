import { ptBR, type Key, type Messages } from './pt-BR.ts';
import { en } from './en.ts';
import { es } from './es.ts';
import { decimal } from '../app/game.ts';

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
  // O dia do mundo não tem hora nem fuso: é o mesmo para todos.
  const day = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeZone: 'UTC' });
  const weekday = new Intl.DateTimeFormat(locale, { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
  const dayParts = [{ weekday: 'short' }, { day: 'numeric' }, { month: 'short' }] as const;
  const parts = dayParts.map((p) => new Intl.DateTimeFormat(locale, { ...p, timeZone: 'UTC' }));
  const month = new Intl.DateTimeFormat(locale, { month: 'long', year: 'numeric', timeZone: 'UTC' });
  // O jogo negocia em milhares e milhões: centavos só atrapalham a leitura. A conta exata fica no servidor.
  const money = new Intl.NumberFormat(locale, { maximumFractionDigits: 0 });
  const price = new Intl.NumberFormat(locale, { minimumFractionDigits: 2, trailingZeroDisplay: 'stripIfInteger' });
  const hour = new Intl.DateTimeFormat(locale, { timeStyle: 'short' });
  const plain = new Intl.NumberFormat(locale);
  const percent = new Intl.NumberFormat(locale, { style: 'percent' });
  const compact = [1, 2, 3].map((digits) => new Intl.NumberFormat(locale, { notation: 'compact', maximumFractionDigits: digits }));
  const shortNum = new Intl.NumberFormat(locale, { notation: 'compact', maximumFractionDigits: 1 });
  const signed = new Intl.NumberFormat(locale, { signDisplay: 'exceptZero' });
  const list = new Intl.ListFormat(locale, { type: 'conjunction' });
  const relative = new Intl.RelativeTimeFormat(locale, { numeric: 'auto' });
  return {
    locale,
    t: (key: Key, vars: Record<string, string | number> = {}): string => messages[key].replace(/\{(\w+)\}/g, (all, k: string) => (k in vars ? String(vars[k]) : all)),
    /** Texto de um código do servidor. Código novo aparece como veio até ganhar tradução. */
    code: (group: string, value: string): string => (messages as Record<string, string>)[`${group}.${value}`] ?? value,
    day: (d: string) => day.format(new Date(d)),
    weekday: (d: string) => weekday.format(new Date(d)),
    /** Dia da semana, dia e mês, soltos, para a folhinha de cada jogo. */
    dayParts: (d: string) => parts.map((p) => p.format(new Date(d))) as [string, string, string],
    month: (d: string) => month.format(new Date(d)),
    /** Centavos em texto. O jogo não usa moeda real, por isso não há símbolo. */
    money: (cents: string) => money.format(decimal(cents) as Intl.StringNumericLiteral),
    /** Forma curta para leitura rápida: 13,4 mi. O valor cheio fica no título. */
    short: (cents: string | bigint) => shortNum.format(Number(cents) / 100),
    /** Valor cheio, sem os centavos quando são zero: para fichas e destaques. */
    price: (cents: string) => price.format(decimal(cents) as Intl.StringNumericLiteral),
    names: (all: readonly string[]) => list.format(all),
    number: (n: number) => plain.format(n),
    percent: (n: number) => percent.format(n),
    compact: (n: number) => compact[0]!.format(n),
    /** Os números de um eixo, com as casas que bastam para não repetir nenhum. */
    axis: (ticks: readonly number[]): string[] => { const all = compact.map((f) => ticks.map((n) => f.format(n))); return all.find((l) => new Set(l).size === new Set(ticks).size) ?? all.at(-1)!; },
    signed: (n: number) => signed.format(n),
    dateTime: (iso: string | number) => dateTime.format(new Date(iso)),
    date: (iso: string | number) => date.format(new Date(iso)),
    time: (iso: string | number) => time.format(new Date(iso)),
    /** Hora marcada no relógio de quem lê; em outro dia, com a data. */
    at: (iso: string, now = Date.now()) => (new Date(iso).toDateString() === new Date(now).toDateString() ? hour : dateTime).format(new Date(iso)),
    /** Quanto falta: abaixo de um minuto em segundos, para uma espera de 20 s não parecer de um minuto. */
    left(iso: string, now = Date.now()): string {
      const s = Math.max(0, (new Date(iso).getTime() - now) / 1000);
      for (const [unit, size] of STEPS.slice(0, 2)) if (s >= size) return relative.format(Math.floor(s / size), unit);
      return s > 60 ? relative.format(Math.ceil(s / 60), 'minute') : relative.format(Math.max(1, Math.ceil(s)), 'second');
    },
    ago(iso: string, now = Date.now()): string {
      const s = Math.min(0, Math.round((new Date(iso).getTime() - now) / 1000));
      for (const [unit, size] of STEPS) if (-s >= size) return relative.format(Math.trunc(s / size), unit);
      return relative.format(0, 'second');
    },
  };
}
export type I18n = ReturnType<typeof createI18n>;
