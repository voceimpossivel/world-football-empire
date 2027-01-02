import type { I18n } from '../i18n/index.ts';

/** O que a ficha e o elenco dizem sobre uma vaga prometida: o estado, o texto e a cor. */
export interface PlaceView { pl: { state: 'waiting' | 'kept' | 'broken'; starts: number; games: number; rate: number; until: string }; }

export function placeLine(i18n: I18n, pl: PlaceView['pl']): { tone: 'ok' | 'risk' | 'broken'; text: string } {
  const t = i18n.t as (key: string, params?: Record<string, string | number>) => string;
  const need = Math.ceil(pl.games / 2), missing = Math.max(0, need - pl.starts), until = i18n.day(pl.until);
  const jogos = pl.games === 1 ? t('place.game.one') : t('place.game.many');
  const base = { starts: pl.starts, games: pl.games, jogos, until };
  if (pl.state === 'kept') return { tone: 'ok', text: t('place.kept', base) };
  if (pl.state === 'broken') return { tone: 'broken', text: t('place.broken', base) };
  if (pl.games === 0) return { tone: 'ok', text: t('place.none', { until }) };
  if (missing === 0) return { tone: 'ok', text: t('place.onTrack', { ...base }) };
  const risk = pl.rate < 0.5 && pl.games >= 4;
  return { tone: risk ? 'risk' : 'ok', text: t(risk ? 'place.atRisk' : 'place.waiting', { ...base, missing, need }) };
}
