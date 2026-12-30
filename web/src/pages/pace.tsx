import type { Routes } from '../api/v1.gen.ts';
import { useUi } from '../app/context.tsx';
import { useNow } from '../app/data.ts';
import { Panel } from '../ui/kit.tsx';

type Pace = NonNullable<Routes['getClub']['response']['pace']>;

/** Quando o servidor fecha escalações, começa os jogos ao vivo e passa o dia. Todas as horas são dele. */
export function WorldClock({ pace, today }: { pace: Pace; today: string }) {
  const { i18n } = useUi();
  const { t } = i18n;
  const now = useNow();
  if (pace.byHand) return <Panel title={t('pace.title')}><p>{t('pace.byHand')}</p></Panel>;
  if (pace.paused) return <Panel title={t('pace.title')}><p>{t('pace.paused')}</p></Panel>;
  const when = (iso: string) => (Date.parse(iso) > now ? `${i18n.at(iso, now)} (${i18n.left(iso, now)})` : t('pace.any'));
  const facts: [string, string][] = [
    ...(pace.lineups.closeAt ? [[t('pace.lineups', { day: i18n.day(pace.lineups.day) }), when(pace.lineups.closeAt)] as [string, string]] : []),
    [t('pace.kickoffs', { day: i18n.day(today) }), pace.kickoffsAt.map((k) => i18n.at(k, now)).join(', ') || t('app.none')],
    ...(pace.nextCloseAt ? [[t('pace.closes', { day: i18n.day(today) }), when(pace.nextCloseAt)] as [string, string]] : []),
  ];
  return <Panel title={t('pace.title')}><dl className="facts">{facts.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl><p className="hint">{t('pace.hint', { n: Math.round(pace.daySeconds / 60), speed: pace.speed })}</p></Panel>;
}
