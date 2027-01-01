import { useUi } from '../app/context.tsx';
import { useQuery } from '../app/data.ts';
import { WORLD_REFRESH } from '../app/me.tsx';

const SHOWN = 4;

/** Como o time jogou no ano, para a pessoa ligar o resultado ao que decidiu. Descreve: não diz que uma escolha causou nada. */
export function SeasonReview({ teamId, season }: { teamId: string; season: string }) {
  const { i18n } = useUi();
  const { t } = i18n;
  // Só quem treina a equipe recebe: para os outros a rota recusa e a parte não aparece.
  const r = useQuery('getSeasonReview', { params: { teamId }, query: { season } }, WORLD_REFRESH).data;
  if (!r?.matches) return null;
  const n = (v: number) => v.toLocaleString(i18n.locale, { maximumFractionDigits: 1 });
  const { condition: c, injuries: hurt, substitutions: subs } = r;
  const setups = [...r.setups].sort((a, b) => b.played - a.played);
  const games = (v: number) => t(v === 1 ? 'summary.games.one' : 'summary.games', { n: v });
  return (
    <section className="career-part review">
      <h3>{t('review.title', { games: games(r.matches) })}</h3>
      <ul className="campaigns">{setups.slice(0, SHOWN).map((s) => (
        <li key={`${s.formation}-${s.width}`}>
          <strong>{t('review.setup', { formation: s.formation, width: t(`review.width.${s.width}`) })}</strong>
          <span className="hint">{t('review.record', { games: games(s.played), won: s.won, drawn: s.drawn, lost: s.lost, for: s.goalsFor, against: s.goalsAgainst })}</span>
        </li>
      ))}</ul>
      <dl className="summary-facts">
        {c.average !== null && <div><dt>{t('review.condition')}</dt><dd>{i18n.percent(c.average)}
          <span className="hint">{c.tired.matches === 0 || c.tired.pointsPerMatch === null ? t('review.neverTired', { limit: i18n.percent(c.freshFrom) })
            : c.fresh.pointsPerMatch === null ? t('review.alwaysTired', { limit: i18n.percent(c.freshFrom), n: n(c.tired.pointsPerMatch) })
            : t('review.freshTired', { limit: i18n.percent(c.freshFrom), fresh: n(c.fresh.pointsPerMatch), freshGames: games(c.fresh.matches), tired: n(c.tired.pointsPerMatch), tiredGames: games(c.tired.matches) })}</span></dd></div>}
        <div><dt>{t('review.injuries')}</dt><dd>{t('review.injuryCount', { match: hurt.match.count, training: hurt.training.count })}
          <span className="hint">{r.from && r.to && `${t('review.period', { from: i18n.day(r.from), to: i18n.day(r.to) })} `}{t('review.injuryDays', { match: hurt.match.daysOut, training: hurt.training.daysOut })}{r.trainingIntensity !== null && ` ${t('review.intensity', { n: r.trainingIntensity })}`}</span></dd></div>
        {subs.ours !== null && subs.opponents !== null && <div><dt>{t('review.subs')}</dt><dd>{n(subs.ours)}<span className="hint">{t('review.subsOpponents', { n: n(subs.opponents) })}</span></dd></div>}
      </dl>
      <p className="hint">{t('review.note')}</p>
    </section>
  );
}
